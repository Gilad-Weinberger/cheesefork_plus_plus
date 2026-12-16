import "server-only";
import { createHash } from "node:crypto";
import { avoidCollision } from "@/shared/domain/course-color";
import { adminDb } from "../db/admin";
import type { Database, Json } from "../db/database.types";
import { isDev } from "../env";
import { logger } from "../observability/logger";
import { getConfig } from "../services/config.service";
import { parseCheeseForkEvents, parseGenericEvents, type CalendarEventItem } from "./cheesefork";
import { FeedFetchError, fetchFeed, type FetchErrorClass } from "./fetcher";
import type { FeedKind } from "./feed-url";
import { IcsParseError, parseIcs } from "./ics";
import { parseMoodleEvents } from "./moodle";
import { parseWsSecret, pollSubmissions } from "./moodle-ws";
import { statusIntervalMinutes } from "@/shared/domain/moodle-status";

type FeedRow = Database["public"]["Tables"]["feeds"]["Row"];

const SLOW_INTERVAL_MIN = 6 * 60;
const MAX_PER_HOST = 4;
const AUTH_FAILURES_TO_BREAK = 3;

export interface FeedOutcome {
  feedId: string;
  result: "ok" | "skipped" | "not_modified" | "unchanged" | "failed";
  errorClass?: FetchErrorClass;
  items?: number;
  stats?: Record<string, unknown>;
}

export function jitter(minutes: number, rand = Math.random()): number {
  return Math.round(minutes * (0.8 + 0.4 * rand));
}

/** Network/upstream backoff: 2, 4, 8 … capped at 120 minutes. */
export function backoffMinutes(consecutiveFailures: number): number {
  return Math.min(120, 2 ** Math.max(1, consecutiveFailures));
}

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

async function allowList(): Promise<Record<string, string[]>> {
  return getConfig<Record<string, string[]>>("allowed_hosts", {});
}

async function semesterWindow(code: string | null): Promise<{ from: Date; to: Date }> {
  const fallback = { from: new Date(Date.now() - 30 * 86_400_000), to: new Date(Date.now() + 180 * 86_400_000) };
  if (!code) return fallback;
  const { data } = await adminDb().from("semesters").select("starts_on, ends_on").eq("code", code).maybeSingle();
  if (!data) return fallback;
  return { from: new Date(`${data.starts_on}T00:00:00Z`), to: new Date(`${data.ends_on}T23:59:59Z`) };
}

async function enroll(userId: string, courseIds: readonly string[], source: "moodle" | "cheesefork"): Promise<void> {
  const unique = [...new Set(courseIds)];
  if (unique.length === 0) return;
  const db = adminDb();
  // Only new enrollments get a color; existing ones keep the user's choice.
  const { data: existing } = await db
    .from("enrollments")
    .select("course_id, color_override, courses!inner(color_index, semester)")
    .eq("user_id", userId);
  const have = new Set((existing ?? []).map((e) => e.course_id));
  const fresh = unique.filter((id) => !have.has(id));
  if (fresh.length === 0) return;
  const { data: courses } = await db.from("courses").select("id, color_index, semester").in("id", fresh);
  const used = new Map<string, number[]>(); // per semester
  for (const e of existing ?? []) {
    const list = used.get(e.courses.semester) ?? [];
    list.push(e.color_override ?? e.courses.color_index);
    used.set(e.courses.semester, list);
  }
  const rows = (courses ?? []).map((c) => {
    const list = used.get(c.semester) ?? [];
    const color = avoidCollision(c.color_index, list);
    list.push(color);
    used.set(c.semester, list);
    return { user_id: userId, course_id: c.id, source, color_override: color === c.color_index ? null : color };
  });
  const { error } = await db.from("enrollments").upsert(rows, { onConflict: "user_id,course_id", ignoreDuplicates: true });
  if (error) logger.warn("ingest.enroll_failed", { code: error.code });
}

/** Parses a feed body and writes it. Returns the number of items applied. */
async function applyBody(feed: FeedRow, text: string): Promise<{ items: number; stats: Record<string, unknown> }> {
  const db = adminDb();
  const window = await semesterWindow(feed.semester);
  const events = parseIcs(text, window);
  if (feed.kind === "moodle") {
    const parsed = parseMoodleEvents(events);
    const { data, error } = await db.rpc("ingest_apply_assignments", { p_feed_id: feed.id, p_items: parsed.items as unknown as Json });
    if (error) throw new Error(`ingest_apply_assignments: ${error.code} ${error.message}`);
    const numbers = [...parsed.courses.keys()];
    if (numbers.length && feed.semester) {
      const { data: courses } = await db.from("courses").select("id").eq("semester", feed.semester).in("number", numbers);
      await enroll(feed.user_id, (courses ?? []).map((c) => c.id), "moodle");
    }
    return { items: parsed.items.length, stats: { ...(data as Record<string, unknown>), skippedNoCourse: parsed.skippedNoCourse } };
  }
  const items: CalendarEventItem[] = feed.kind === "cheesefork" ? parseCheeseForkEvents(events) : parseGenericEvents(events);
  const { data, error } = await db.rpc("ingest_replace_calendar_events", { p_feed_id: feed.id, p_events: items as unknown as Json });
  if (error) throw new Error(`ingest_replace_calendar_events: ${error.code} ${error.message}`);
  if (feed.kind === "cheesefork") {
    const { data: rows } = await db.from("calendar_events").select("course_id").eq("feed_id", feed.id).not("course_id", "is", null);
    await enroll(feed.user_id, (rows ?? []).map((r) => r.course_id as string), "cheesefork");
  }
  return { items: items.length, stats: { inserted: data } };
}

async function markFailure(feed: FeedRow, errorClass: FetchErrorClass): Promise<void> {
  const failures = feed.consecutive_failures + 1;
  const authFailures = errorClass === "auth" ? feed.consecutive_auth_failures + 1 : 0;
  let status: FeedRow["status"] = feed.status;
  let next = backoffMinutes(failures);
  if (errorClass === "auth") {
    status = authFailures >= AUTH_FAILURES_TO_BREAK ? "broken" : "degraded";
    next = 30;
  } else if (errorClass === "parse" || errorClass === "host_drift") {
    status = "degraded";
    next = 60;
  } else if (failures >= 3) {
    status = "degraded";
  }
  await adminDb()
    .from("feeds")
    .update({
      status,
      last_polled_at: new Date().toISOString(),
      last_error_at: new Date().toISOString(),
      last_error_class: errorClass,
      consecutive_failures: failures,
      consecutive_auth_failures: authFailures,
      next_poll_at: inMinutes(next),
      lease_until: null,
    })
    .eq("id", feed.id);
}

async function markOk(feed: FeedRow, patch: Partial<FeedRow>, intervalMin: number): Promise<void> {
  const now = new Date().toISOString();
  await adminDb()
    .from("feeds")
    .update({
      ...patch,
      status: "ok",
      last_ok_at: now,
      last_polled_at: now,
      last_error_class: null,
      consecutive_failures: 0,
      consecutive_auth_failures: 0,
      next_poll_at: inMinutes(jitter(intervalMin)),
      lease_until: null,
    })
    .eq("id", feed.id);
}

/** Polls one feed end to end. Never throws: failures are recorded on the feed. */
export async function processFeed(feed: FeedRow, opts: { force?: boolean } = {}): Promise<FeedOutcome> {
  const db = adminDb();
  const log = logger.child({ feed: feed.id.slice(0, 8), kind: feed.kind });
  if (feed.kind === "moodle_ws") return processStatusFeed(feed, log);
  try {
    let intervalMin = 60;
    if (feed.kind === "moodle") {
      const { data: cov } = await db.rpc("feed_coverage", { p_feed_id: feed.id });
      const row = Array.isArray(cov) ? cov[0] : null;
      intervalMin = row?.interval_minutes ?? 60;
      if (!opts.force && row?.covered && feed.last_ok_at) {
        await db.from("feeds").update({ next_poll_at: inMinutes(jitter(SLOW_INTERVAL_MIN)), lease_until: null }).eq("id", feed.id);
        return { feedId: feed.id, result: "skipped" };
      }
    } else {
      intervalMin = 6 * 60; // schedules change rarely
    }

    const { data: secret, error: secretErr } = await db.rpc("read_feed_secret", { p_feed_id: feed.id });
    if (secretErr || !secret) throw new FeedFetchError("auth", "secret missing");

    const res = await fetchFeed(new URL(secret), {
      kind: feed.kind as FeedKind,
      allowList: await allowList(),
      allowDevFixtures: isDev(),
      etag: opts.force ? null : feed.etag,
      lastModified: opts.force ? null : feed.last_modified,
    });
    if (res.notModified) {
      await markOk(feed, {}, intervalMin);
      return { feedId: feed.id, result: "not_modified" };
    }
    const hash = createHash("sha256").update(res.text).digest("hex");
    if (!opts.force && hash === feed.last_hash) {
      await markOk(feed, { etag: res.etag, last_modified: res.lastModified }, intervalMin);
      return { feedId: feed.id, result: "unchanged" };
    }
    const { items, stats } = await applyBody(feed, res.text);
    await markOk(feed, { last_hash: hash, etag: res.etag, last_modified: res.lastModified }, intervalMin);
    log.info("ingest.feed_ok", { items, ...stats });
    return { feedId: feed.id, result: "ok", items, stats };
  } catch (e) {
    const errorClass: FetchErrorClass = e instanceof FeedFetchError ? e.errorClass : e instanceof IcsParseError ? "parse" : "upstream";
    log.warn("ingest.feed_failed", { errorClass, message: e instanceof Error ? e.message : String(e) });
    await markFailure(feed, errorClass).catch(() => undefined);
    return { feedId: feed.id, result: "failed", errorClass };
  }
}

/**
 * Submission status (Phase B): asks Moodle which of the student's activities are submitted
 * and applies that to their own assignment states. Only the outcome is written; Moodle's
 * answers stay in memory. Never throws: failures are recorded on the feed.
 */
async function processStatusFeed(feed: FeedRow, log: ReturnType<typeof logger.child>): Promise<FeedOutcome> {
  const db = adminDb();
  try {
    const { data: secret, error: secretErr } = await db.rpc("read_feed_secret", { p_feed_id: feed.id });
    if (secretErr || !secret) throw new FeedFetchError("auth", "secret missing");
    const { wwwroot, token } = parseWsSecret(secret);
    const window = await semesterWindow(feed.semester);
    const to = new Date(window.to.getTime() + 30 * 86_400_000);
    const poll = await pollSubmissions({ wwwroot, token, allowList: await allowList(), allowDevFixtures: isDev() }, { from: window.from, to });
    let stats: Record<string, unknown> = { untrusted: poll.untrusted };
    if (!poll.untrusted) {
      const { data, error } = await db.rpc("ingest_apply_moodle_status", { p_feed_id: feed.id, p_submitted: poll.submitted, p_pending: poll.pending });
      if (error) throw new Error(`ingest_apply_moodle_status: ${error.code} ${error.message}`);
      stats = (data as Record<string, unknown>) ?? {};
    }
    await markOk(feed, {}, statusIntervalMinutes(poll.pendingDue, Math.floor(Date.now() / 1000)));
    log.info("ingest.status_ok", stats);
    return { feedId: feed.id, result: "ok", items: poll.submitted.length, stats };
  } catch (e) {
    const errorClass: FetchErrorClass = e instanceof FeedFetchError ? e.errorClass : "upstream";
    log.warn("ingest.status_failed", { errorClass, message: e instanceof Error ? e.message : String(e) });
    await markFailure(feed, errorClass).catch(() => undefined);
    return { feedId: feed.id, result: "failed", errorClass };
  }
}

/** Runs tasks with at most `perHost` in flight for the same host. */
async function runLimited<T>(feeds: FeedRow[], perHost: number, task: (f: FeedRow) => Promise<T>): Promise<T[]> {
  const byHost = new Map<string, FeedRow[]>();
  for (const f of feeds) (byHost.get(f.host) ?? byHost.set(f.host, []).get(f.host)!).push(f);
  const results: T[] = [];
  await Promise.all(
    [...byHost.values()].map(async (queue) => {
      const workers = Array.from({ length: Math.min(perHost, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) results.push(await task(f));
      });
      await Promise.all(workers);
    }),
  );
  return results;
}

export interface IngestRunSummary {
  paused: boolean;
  claimed: number;
  ok: number;
  skipped: number;
  failed: number;
  items: number;
}

/** One cron tick: claim due feeds, poll them, record an ingest_runs row. */
export async function runIngest(limit = 40): Promise<IngestRunSummary> {
  const db = adminDb();
  if (await getConfig<boolean>("ingest_paused", false)) {
    return { paused: true, claimed: 0, ok: 0, skipped: 0, failed: 0, items: 0 };
  }
  const { data: run } = await db.from("ingest_runs").insert({}).select("id").single();
  const { data: feeds, error } = await db.rpc("claim_due_feeds", { p_limit: limit });
  if (error) throw new Error(`claim_due_feeds: ${error.code}`);
  const outcomes = await runLimited(feeds ?? [], MAX_PER_HOST, (f) => processFeed(f));
  const summary: IngestRunSummary = {
    paused: false,
    claimed: outcomes.length,
    ok: outcomes.filter((o) => o.result === "ok" || o.result === "not_modified" || o.result === "unchanged").length,
    skipped: outcomes.filter((o) => o.result === "skipped").length,
    failed: outcomes.filter((o) => o.result === "failed").length,
    items: outcomes.reduce((n, o) => n + (o.items ?? 0), 0),
  };
  if (run) {
    await db
      .from("ingest_runs")
      .update({
        finished_at: new Date().toISOString(),
        feeds_claimed: summary.claimed,
        feeds_ok: summary.ok,
        feeds_skipped: summary.skipped,
        feeds_failed: summary.failed,
        items_upserted: summary.items,
        errors: outcomes.filter((o) => o.errorClass).map((o) => ({ feed: o.feedId.slice(0, 8), class: o.errorClass })) as NonNullable<Json>,
      })
      .eq("id", run.id);
  }
  return summary;
}

/**
 * Refresh on open: polls this user's feeds that are due, after the response that
 * listed their items (best effort, via next/server `after`). The cron tick does the
 * same for everyone; this only makes an open app fresher. Each feed is claimed with a
 * conditional lease update, so it never races the cron tick or another tab, and its
 * own next_poll_at keeps polls at its normal interval.
 */
export async function refreshDueFeedsForUser(userId: string): Promise<number> {
  const db = adminDb();
  if (await getConfig<boolean>("ingest_paused", false)) return 0;
  const now = new Date().toISOString();
  const { data: due } = await db
    .from("feeds")
    .select("id")
    .eq("user_id", userId)
    .in("status", ["ok", "degraded"])
    .lte("next_poll_at", now)
    .or(`lease_until.is.null,lease_until.lt.${now}`);
  if (!due?.length) return 0;
  const lease = new Date(Date.now() + 2 * 60_000).toISOString();
  const { data: claimed } = await db
    .from("feeds")
    .update({ lease_until: lease })
    .in("id", due.map((f) => f.id))
    .lte("next_poll_at", now)
    .or(`lease_until.is.null,lease_until.lt.${now}`)
    .select("*");
  const outcomes = await runLimited(claimed ?? [], MAX_PER_HOST, (f) => processFeed(f));
  return outcomes.length;
}
