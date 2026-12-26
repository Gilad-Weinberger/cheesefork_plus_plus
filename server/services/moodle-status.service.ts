import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { MoodleStatusFinish, MoodleStatusStart } from "@/shared/contracts/moodle-status";
import type { Session } from "../auth/session";
import { parseCookies, serializeCookie } from "../auth/cookies";
import { adminDb } from "../db/admin";
import { env, isDev } from "../env";
import { AppError, fromDbError } from "../http/errors";
import { DEV_FIXTURE_ORIGIN } from "../ingest/feed-url";
import { createFeed, toFeed } from "../ingest/feeds";
import { FeedFetchError } from "../ingest/fetcher";
import { canLock, lockKey } from "../ingest/key-lock";
import { MoodleLinkError, calendarExportUrl, maskWs, parseLaunchLink, siteInfo, wsSecret, type WsContext } from "../ingest/moodle-ws";
import { processFeed } from "../ingest/run";
import { logger } from "../observability/logger";
import { getConfig } from "./config.service";
import { resolveSemester } from "./semester-scope";

/**
 * Submitted tracking: connect flow (Phase B). Data rules (docs/ingestion.md):
 * - the passport lives only in a short, signed, single-use, httpOnly cookie
 * - the pasted text is parsed in memory and never stored, logged or echoed
 * - only the web-service token is kept, locked (docs/adr/0008) and then in Vault (create_feed / replace_feed_secret)
 * - the private token and every Moodle answer are dropped
 * - a calendar-only sign-in makes a new calendar link and drops the token too
 */

export const ATTEMPT_COOKIE = "bk_mws";
export const ATTEMPT_PATH = "/api/v1/moodle-status";
const ATTEMPT_TTL_S = 10 * 60;

interface Attempt {
  u: string; // user id
  p: string; // passport
  w: string; // wwwroot
  s: string; // semester
  e: number; // expiry (unix seconds)
  c?: true; // calendar only: the token is never saved
}

function hmacKey(): Buffer {
  const secret = env().SUPABASE_SECRET_KEY;
  if (!secret) throw new AppError("maintenance", "Submitted tracking isn't configured");
  // Keeps the old "cfpp" prefix on purpose: changing it would break Moodle connections in progress.
  return createHash("sha256").update(`cfpp:moodle-attempt:${secret}`).digest();
}

function sign(payload: string): string {
  return createHmac("sha256", hmacKey()).update(payload).digest("base64url");
}

export function sealAttempt(a: Attempt): string {
  const payload = Buffer.from(JSON.stringify(a)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** The attempt in the cookie, if it is ours, unexpired and for this user. */
export function openAttempt(value: string | undefined, userId: string, nowSec = Math.floor(Date.now() / 1000)): Attempt | null {
  if (!value) return null;
  const [payload, mac] = value.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const a = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Attempt;
    return a.u === userId && a.e > nowSec ? a : null;
  } catch {
    return null;
  }
}

/** Dev only (`MOODLE_WS_FIXTURE=1`): the fixture server plays Moodle. */
function fixtureMode(): boolean {
  return isDev() && process.env.MOODLE_WS_FIXTURE === "1";
}

async function moodleRoot(session: Session, semester: string): Promise<string> {
  if (fixtureMode()) return DEV_FIXTURE_ORIGIN;
  const { data } = await session.db.from("semesters").select("moodle_host").eq("code", semester).maybeSingle();
  if (!data?.moodle_host) throw new AppError("validation_failed", "Unknown semester");
  return `https://${data.moodle_host}`;
}

/** Checked before the student signs in: a key is never saved without the lock (docs/adr/0008). */
function assertCanLock(): void {
  if (canLock()) return;
  logger.error("moodle_key.no_secret");
  throw new AppError("maintenance", "Submitted tracking isn't configured");
}

export async function startMoodleStatus(session: Session, explicitSemester: string | undefined, setCookie: (c: string) => void, calendarOnly = false): Promise<MoodleStatusStart> {
  if (!calendarOnly) assertCanLock();
  const semester = await resolveSemester(session, explicitSemester);
  if (!semester) throw new AppError("validation_failed", "No semester");
  const wwwroot = await moodleRoot(session, semester);
  const passport = randomBytes(16).toString("hex");
  const exp = Math.floor(Date.now() / 1000) + ATTEMPT_TTL_S;
  setCookie(serializeCookie(ATTEMPT_COOKIE, sealAttempt({ u: session.userId, p: passport, w: wwwroot, s: semester, e: exp, ...(calendarOnly ? { c: true } : {}) }), { maxAge: ATTEMPT_TTL_S, path: ATTEMPT_PATH }));
  const launch = new URL("/admin/tool/mobile/launch.php", wwwroot);
  launch.searchParams.set("service", "moodle_mobile_app");
  launch.searchParams.set("passport", passport);
  launch.searchParams.set("urlscheme", "moodlemobile");
  return { launchUrl: launch.toString(), host: new URL(wwwroot).host };
}

async function audit(userId: string, action: string, feedId: string, mask: string): Promise<void> {
  const { error } = await adminDb().from("audit_log").insert({ actor_id: userId, action, target_type: "feed", target_id: feedId, meta: { mask } });
  if (error) logger.warn("audit.write_failed", { code: error.code });
}

export async function finishMoodleStatus(session: Session, pasted: string, cookieHeader: string | null, setCookie: (c: string) => void): Promise<MoodleStatusFinish> {
  // Single use: the attempt cookie is cleared whatever happens next.
  setCookie(serializeCookie(ATTEMPT_COOKIE, "", { maxAge: 0, path: ATTEMPT_PATH }));
  const attempt = openAttempt(parseCookies(cookieHeader).get(ATTEMPT_COOKIE), session.userId);
  if (!attempt) throw new AppError("moodle_attempt_expired", "This sign-in attempt expired. Start again.");
  if (!attempt.c) assertCanLock();

  let token: string;
  try {
    token = parseLaunchLink(pasted, attempt.w, attempt.p);
  } catch (e) {
    // The error never carries the input.
    const reason = e instanceof MoodleLinkError ? e.code : "not_a_link";
    throw new AppError("moodle_link_invalid", "That isn't the link from this sign-in.", { reason });
  }

  const wwwroot = new URL(attempt.w);
  const allowList = await getConfig<Record<string, string[]>>("allowed_hosts", {});
  const ctx: WsContext = { wwwroot, token, allowList, allowDevFixtures: isDev() };
  let userid: number;
  let calendarUrl = "";
  try {
    ({ userid } = await siteInfo(ctx));
    if (attempt.c) calendarUrl = await calendarExportUrl(ctx, userid);
  } catch (e) {
    if (e instanceof FeedFetchError && e.errorClass === "auth") throw new AppError("feed_auth_failed", "Moodle didn't accept this sign-in. Try again.");
    throw new AppError("feed_unreachable", "We couldn't reach Moodle. Try again in a minute.");
  }

  if (attempt.c) {
    // Replaces the semester's old link (createFeed). The token ends here: nothing about it is saved.
    const { feed, firstSync } = await createFeed(session.userId, { kind: "moodle", url: calendarUrl, semester: attempt.s });
    return { feed, calendarCreated: true, assignments: firstSync.items ?? 0, submitted: 0 };
  }

  const db = adminDb();
  const secret = lockKey(session.userId, wsSecret(attempt.w, token));
  const mask = maskWs(wwwroot, token);
  const { data: mine, error: listErr } = await db.from("feeds").select("id, kind, semester").eq("user_id", session.userId);
  if (listErr) throw fromDbError(listErr, "Feed");
  const same = mine.find((f) => f.kind === "moodle_ws" && f.semester === attempt.s);
  let feedId: string;
  if (same) {
    // Rotation: the same Vault secret is overwritten, never duplicated.
    const { error } = await db.rpc("replace_feed_secret", { p_feed_id: same.id, p_secret: secret, p_display_mask: mask, p_host: wwwroot.host });
    if (error) throw fromDbError(error, "Feed");
    feedId = same.id;
  } else {
    const { data, error } = await db.rpc("create_feed", { p_user_id: session.userId, p_kind: "moodle_ws", p_semester: attempt.s, p_secret: secret, p_display_mask: mask, p_host: wwwroot.host });
    if (error || !data) throw fromDbError(error, "Feed");
    feedId = data;
  }
  await audit(session.userId, "moodle_status.connect", feedId, mask);

  // Deadlines: set up the student's Moodle calendar from the same sign-in, unless they have one.
  let calendarCreated = false;
  let assignments = 0;
  if (!mine.some((f) => f.kind === "moodle" && f.semester === attempt.s)) {
    try {
      const url = await calendarExportUrl(ctx, userid);
      const created = await createFeed(session.userId, { kind: "moodle", url, semester: attempt.s });
      calendarCreated = true;
      assignments = created.firstSync.items ?? 0;
    } catch (e) {
      logger.warn("moodle_status.calendar_failed", { message: e instanceof Error ? e.message : String(e) });
    }
  }

  const { data: row, error } = await db.from("feeds").select("*").eq("id", feedId).single();
  if (error) throw fromDbError(error, "Feed");
  const outcome = await processFeed(row, { force: true });
  const { data: fresh } = await db.from("feeds").select("*").eq("id", feedId).single();
  return { feed: toFeed(fresh ?? row), calendarCreated, assignments, submitted: Number(outcome.stats?.submitted ?? 0) };
}
