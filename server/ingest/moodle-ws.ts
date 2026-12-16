import "server-only";
import { createHash } from "node:crypto";
import { classifySubmissions, type MoodleCalendarEvent } from "@/shared/domain/moodle-status";
import { FeedFetchError, postMoodleWs } from "./fetcher";

/**
 * Moodle mobile web service (Phase B: submission status). See
 * docs/ingestion.md "Submitted tracking" for the data rules: the token lives only in
 * Vault; the pasted text, the private token and every Moodle answer stay in memory.
 */

/** The only functions this code may call. All read-only. */
export const READ_ONLY_FUNCTIONS = new Set([
  "core_webservice_get_site_info",
  "core_calendar_get_calendar_export_token",
  "core_enrol_get_users_courses",
  "core_calendar_get_calendar_events",
  "core_calendar_get_action_events_by_timesort",
  "mod_quiz_get_user_attempts",
]);

const TOKEN_RE = /^[0-9a-f]{32}$/;
const MAX_ACTION_PAGES = 10;
const MAX_QUIZ_CHECKS = 15;

export type LaunchLinkError = "not_a_link" | "wrong_attempt" | "no_token";

export class MoodleLinkError extends Error {
  constructor(readonly code: LaunchLinkError) {
    super(code);
    this.name = "MoodleLinkError";
  }
}

/**
 * Finds `moodlemobile://token=BASE64(md5(wwwroot + passport):::token[:::privatetoken])` in
 * whatever the student pasted (the bare link or all the copied response headers) and
 * returns only the web-service token. The signature must match this sign-in attempt's
 * passport, so a link made for any other attempt is refused. The private token is dropped.
 */
export function parseLaunchLink(pasted: string, wwwroot: string, passport: string): string {
  const text = pasted.slice(0, 20_000);
  let decodedText = text;
  try {
    decodedText = decodeURIComponent(text);
  } catch {
    // keep the raw text
  }
  const m = /moodlemobile:\/\/token=([A-Za-z0-9+/=_-]+)/.exec(decodedText);
  if (!m?.[1]) throw new MoodleLinkError("not_a_link");
  let decoded: string;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    decoded = Buffer.from(b64 + "=".repeat((4 - (b64.length % 4)) % 4), "base64").toString("utf8");
  } catch {
    throw new MoodleLinkError("not_a_link");
  }
  const parts = decoded.split(":::");
  if (parts.length < 2) throw new MoodleLinkError("not_a_link");
  const [signature, token] = parts as [string, string];
  const expected = createHash("md5").update(wwwroot + passport).digest("hex");
  if (signature !== expected) throw new MoodleLinkError("wrong_attempt");
  if (!TOKEN_RE.test(token)) throw new MoodleLinkError("no_token");
  return token;
}

/** The Vault secret's format: the endpoint with the token as a query value (parsed here, never fetched as is). */
export function wsSecret(wwwroot: string, token: string): string {
  const u = new URL("/webservice/rest/server.php", wwwroot);
  u.searchParams.set("wstoken", token);
  return u.toString();
}

export function parseWsSecret(secret: string): { wwwroot: URL; token: string } {
  const u = new URL(secret);
  const token = u.searchParams.get("wstoken") ?? "";
  if (!TOKEN_RE.test(token)) throw new FeedFetchError("auth", "stored token is malformed");
  return { wwwroot: new URL(u.origin), token };
}

/** "moodle26 · ••••abcd": enough to recognize, never enough to use. */
export function maskWs(wwwroot: URL, token: string): string {
  return `${wwwroot.hostname.split(".")[0] ?? wwwroot.hostname} · ••••${token.slice(-4)}`;
}

/** Moodle's REST encoding for nested params: a[b][0]=1. */
export function flattenParams(value: unknown, prefix = ""): Array<[string, string]> {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap((v, i) => flattenParams(v, `${prefix}[${i}]`));
  if (typeof value === "object") return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => flattenParams(v, prefix ? `${prefix}[${k}]` : k));
  if (typeof value === "boolean") return [[prefix, value ? "1" : "0"]];
  return [[prefix, String(value)]];
}

export interface WsContext {
  wwwroot: URL;
  token: string;
  allowList: Record<string, readonly string[]>;
  allowDevFixtures: boolean;
}

/** Calls one allow-listed function. Token errors become `auth`; everything else `upstream`. */
export async function wsCall<T>(ctx: WsContext, fn: string, params: Record<string, unknown> = {}): Promise<T> {
  if (!READ_ONLY_FUNCTIONS.has(fn)) throw new Error(`refusing to call ${fn}: not on the read-only allow-list`);
  const fields: Array<[string, string]> = [["wstoken", ctx.token], ["wsfunction", fn], ["moodlewsrestformat", "json"], ...flattenParams(params)];
  const res = await postMoodleWs(ctx.wwwroot, fields, { allowList: ctx.allowList, allowDevFixtures: ctx.allowDevFixtures });
  if (res && typeof res === "object" && "exception" in res) {
    const code = String((res as { errorcode?: unknown }).errorcode ?? "");
    if (["invalidtoken", "invalidlogin", "usernotfullysetup", "accessexception"].includes(code)) throw new FeedFetchError("auth", `moodle: ${code}`);
    throw new FeedFetchError("upstream", `moodle: ${fn}: ${code}`);
  }
  return res as T;
}

export interface SiteInfo {
  userid: number;
}

export async function siteInfo(ctx: WsContext): Promise<SiteInfo> {
  const info = await wsCall<{ userid?: number }>(ctx, "core_webservice_get_site_info");
  if (!info.userid) throw new FeedFetchError("auth", "moodle: no user");
  return { userid: info.userid };
}

/** The student's own calendar export link, made from the token (so they never paste one). */
export async function calendarExportUrl(ctx: WsContext, userid: number): Promise<string> {
  const { token } = await wsCall<{ token?: string }>(ctx, "core_calendar_get_calendar_export_token");
  if (!token) throw new FeedFetchError("upstream", "moodle: no export token");
  const u = new URL("/calendar/export_execute.php", ctx.wwwroot);
  u.searchParams.set("userid", String(userid));
  u.searchParams.set("authtoken", token);
  u.searchParams.set("preset_what", "all");
  u.searchParams.set("preset_time", "recentupcoming");
  return u.toString();
}

export interface StatusPoll {
  submitted: string[];
  pending: string[];
  /** Due times (seconds) of what is still pending, for the next interval. */
  pendingDue: number[];
  untrusted: boolean;
}

/** One status poll: which of the student's Moodle events are submitted. Nothing here is stored. */
export async function pollSubmissions(ctx: WsContext, window: { from: Date; to: Date }, nowSec = Math.floor(Date.now() / 1000)): Promise<StatusPoll> {
  const { userid } = await siteInfo(ctx);
  const courses = await wsCall<Array<{ id: number }>>(ctx, "core_enrol_get_users_courses", { userid });
  const courseids = (Array.isArray(courses) ? courses : []).map((c) => c.id);
  const from = Math.floor(window.from.getTime() / 1000);
  const to = Math.floor(window.to.getTime() / 1000);

  const events: MoodleCalendarEvent[] = courseids.length
    ? ((
        await wsCall<{ events?: MoodleCalendarEvent[] }>(ctx, "core_calendar_get_calendar_events", {
          events: { courseids },
          options: { userevents: false, siteevents: false, timestart: from, timeend: to, ignorehidden: true },
        })
      ).events ?? [])
    : [];

  const action = new Map<number, MoodleCalendarEvent>();
  let after = 0;
  for (let page = 0; page < MAX_ACTION_PAGES; page++) {
    const res = await wsCall<{ events?: MoodleCalendarEvent[]; lastid?: number }>(ctx, "core_calendar_get_action_events_by_timesort", {
      timesortfrom: from,
      timesortto: to,
      limitnum: 50,
      limittononsuspendedevents: true,
      ...(after ? { aftereventid: after } : {}),
    });
    const list = res.events ?? [];
    for (const e of list) action.set(e.id, e);
    if (list.length < 50) break;
    after = res.lastid ?? list[list.length - 1]!.id;
  }

  const c = classifySubmissions(events, new Set(action.keys()), nowSec);
  const submitted = [...c.submitted];
  for (const q of c.quizChecks.slice(0, MAX_QUIZ_CHECKS)) {
    const res = await wsCall<{ attempts?: unknown[] }>(ctx, "mod_quiz_get_user_attempts", { quizid: q.quizId, status: "finished", includepreviews: false });
    if ((res.attempts ?? []).length > 0) submitted.push(q.eventId);
  }
  const pendingDue = c.pending.map((id) => {
    const e = action.get(Number(id));
    return e?.timesort ?? e?.timestart ?? 0;
  });
  return { submitted, pending: c.pending, pendingDue, untrusted: c.untrusted };
}
