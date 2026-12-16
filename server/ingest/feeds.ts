import "server-only";
import type { CreatedFeed, Feed, FeedInput, FeedPreview } from "@/shared/contracts/feeds";
import { adminDb } from "../db/admin";
import type { Database } from "../db/database.types";
import type { Db } from "../db/user-client";
import { isDev } from "../env";
import { AppError, fromDbError, notFound } from "../http/errors";
import { getConfig } from "../services/config.service";
import { parseCheeseForkEvents } from "./cheesefork";
import { checkFeedUrl } from "./feed-url";
import { FeedFetchError, fetchFeed } from "./fetcher";
import { IcsParseError, parseIcs } from "./ics";
import { parseMoodleEvents } from "./moodle";
import { processFeed } from "./run";

/**
 * Feed lifecycle (PRD FR-FEED, plan C6). Users can read their own feeds through
 * RLS; creating, reconnecting and deleting go through the service role, because
 * the URL is a secret that lives only in Vault.
 */

type FeedRow = Database["public"]["Tables"]["feeds"]["Row"];
const MAX_FEEDS_PER_USER = 12;
const PREVIEW_TIMEOUT_MS = 5_000;

export function toFeed(r: FeedRow): Feed {
  return {
    id: r.id,
    kind: r.kind,
    semester: r.semester,
    mask: r.display_mask,
    host: r.host,
    status: r.status,
    lastOkAt: r.last_ok_at,
    lastPolledAt: r.last_polled_at,
    lastErrorClass: r.last_error_class,
    nextPollAt: r.next_poll_at,
    createdAt: r.created_at,
  };
}

export async function listFeeds(db: Db, userId: string): Promise<Feed[]> {
  const { data, error } = await db.from("feeds").select("*").eq("user_id", userId).order("created_at");
  if (error) throw fromDbError(error, "Feed");
  return data.map(toFeed);
}

async function checked(input: FeedInput) {
  const allow = await getConfig<Record<string, string[]>>("allowed_hosts", {});
  const res = checkFeedUrl(input.kind, input.url, allow, { allowDevFixtures: isDev() });
  if (!res.ok) throw new AppError(res.error);
  return { ...res.value, allow };
}

function mapFetchError(e: unknown): AppError {
  if (e instanceof FeedFetchError) {
    if (e.errorClass === "auth") return new AppError("feed_auth_failed", "The calendar link didn't work. It may have expired.");
    if (e.errorClass === "parse") return new AppError("feed_not_ics", "This link doesn't return a calendar file.");
    if (e.errorClass === "host_drift") return new AppError("feed_unreachable", "Moodle moved to a new address. Export a new link.");
    return new AppError("feed_unreachable", "We couldn't reach this calendar. Try again in a minute.");
  }
  if (e instanceof IcsParseError) return new AppError("feed_not_ics", "This link doesn't return a calendar file.");
  return e instanceof AppError ? e : new AppError("feed_unreachable");
}

/** Fetches and parses a link without storing anything (onboarding "Found N events in M courses"). */
export async function previewFeed(db: Db, input: FeedInput): Promise<FeedPreview> {
  const { url, allow } = await checked(input);
  let text: string;
  try {
    const res = await fetchFeed(url, { kind: input.kind, allowList: allow, allowDevFixtures: isDev(), timeoutMs: PREVIEW_TIMEOUT_MS });
    if (res.notModified) throw new FeedFetchError("upstream", "unexpected 304");
    text = res.text;
  } catch (e) {
    throw mapFetchError(e);
  }
  const { data: sem } = await db.from("semesters").select("starts_on, ends_on").eq("code", input.semester).maybeSingle();
  if (!sem) throw new AppError("validation_failed", "Unknown semester");
  let events;
  try {
    events = parseIcs(text, { from: new Date(`${sem.starts_on}T00:00:00Z`), to: new Date(`${sem.ends_on}T23:59:59Z`) });
  } catch (e) {
    throw mapFetchError(e);
  }

  let courses: Array<{ number: string | null; name: string }>;
  let assignments = 0;
  if (input.kind === "moodle") {
    const parsed = parseMoodleEvents(events);
    assignments = parsed.items.length;
    courses = [...parsed.courses.entries()].map(([number, name]) => ({ number, name }));
  } else if (input.kind === "cheesefork") {
    const seen = new Map<string, { number: string | null; name: string }>();
    for (const i of parseCheeseForkEvents(events)) {
      const key = i.course_number ?? i.course_name ?? "";
      if (key && !seen.has(key)) seen.set(key, { number: i.course_number, name: i.course_name ?? key });
    }
    courses = [...seen.values()];
  } else {
    courses = [];
  }

  const numbers = courses.map((c) => c.number).filter((n): n is string => Boolean(n));
  const names = courses.filter((c) => !c.number).map((c) => c.name);
  const known = new Set<string>();
  if (numbers.length) {
    const { data } = await db.from("courses").select("number").eq("semester", input.semester).in("number", numbers);
    for (const c of data ?? []) known.add(c.number);
  }
  if (names.length) {
    const { data } = await db.from("courses").select("name_he").eq("semester", input.semester).in("name_he", names);
    for (const c of data ?? []) known.add(c.name_he);
  }
  return {
    events: events.length,
    assignments,
    courses: courses.map((c) => ({ ...c, known: known.has(c.number ?? c.name) })),
  };
}

/**
 * Adds a feed, or reconnects the existing one of the same kind and semester
 * (a fresh link replaces the old secret). Polls it right away.
 */
export async function createFeed(userId: string, input: FeedInput): Promise<CreatedFeed> {
  const { url, host, mask } = await checked(input);
  const db = adminDb();
  const { data: sem } = await db.from("semesters").select("code").eq("code", input.semester).maybeSingle();
  if (!sem) throw new AppError("validation_failed", "Unknown semester");

  const { data: existing, error: listErr } = await db
    .from("feeds")
    .select("id, kind, semester")
    .eq("user_id", userId);
  if (listErr) throw fromDbError(listErr, "Feed");
  const same = existing.find((f) => f.kind === input.kind && f.semester === input.semester);

  let feedId: string;
  if (same) {
    const { error } = await db.rpc("replace_feed_secret", { p_feed_id: same.id, p_secret: url.toString(), p_display_mask: mask, p_host: host });
    if (error) throw fromDbError(error, "Feed");
    feedId = same.id;
  } else {
    if (existing.length >= MAX_FEEDS_PER_USER) throw new AppError("conflict", "Too many calendars connected");
    const { data, error } = await db.rpc("create_feed", {
      p_user_id: userId,
      p_kind: input.kind,
      p_semester: input.semester,
      p_secret: url.toString(),
      p_display_mask: mask,
      p_host: host,
    });
    if (error || !data) throw fromDbError(error, "Feed");
    feedId = data;
  }

  const { data: row, error } = await db.from("feeds").select("*").eq("id", feedId).single();
  if (error) throw fromDbError(error, "Feed");
  const outcome = await processFeed(row, { force: true });
  const { data: fresh } = await db.from("feeds").select("*").eq("id", feedId).single();
  return {
    feed: toFeed(fresh ?? row),
    firstSync: { result: outcome.result, items: outcome.items, errorClass: outcome.errorClass },
  };
}

async function ownFeed(userId: string, feedId: string): Promise<FeedRow> {
  const { data, error } = await adminDb().from("feeds").select("*").eq("id", feedId).eq("user_id", userId).maybeSingle();
  if (error) throw fromDbError(error, "Feed");
  if (!data) throw notFound("Feed");
  return data;
}

/** Deletes a feed; the Vault secret goes with it (trigger), and its calendar layer cascades. */
export async function deleteFeed(userId: string, feedId: string): Promise<void> {
  const feed = await ownFeed(userId, feedId);
  const { error } = await adminDb().from("feeds").delete().eq("id", feedId).eq("user_id", userId);
  if (error) throw fromDbError(error, "Feed");
  if (feed.kind === "moodle_ws") {
    // Submitted tracking: record the disconnect (never the token).
    await adminDb()
      .from("audit_log")
      .insert({ actor_id: userId, action: "moodle_status.disconnect", target_type: "feed", target_id: feedId, meta: { mask: feed.display_mask } });
  }
}

export async function refreshFeed(userId: string, feedId: string): Promise<Feed> {
  const feed = await ownFeed(userId, feedId);
  if (feed.status === "broken" || feed.status === "expired") {
    throw new AppError("feed_auth_failed", "Reconnect this calendar with a new link.");
  }
  await processFeed(feed, { force: true });
  return toFeed(await ownFeed(userId, feedId));
}
