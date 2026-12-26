import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, FormData, fetch as undiciFetch } from "undici";
import { looksLikeHtml, looksLikeIcs } from "./ics";
import { DEV_FIXTURE_ORIGIN, hostAllowed, isMoodleHost, type FeedKind } from "./feed-url";

/**
 * The only way the server fetches a user-supplied URL (PRD §10.6, FR-FEED):
 * - private, loopback, link-local and other special ranges are refused at
 *   connect time, after DNS resolution, so DNS rebinding can't slip through
 * - redirects are followed by hand (max 3) and re-checked against the allow-list
 * - 10 s timeout (4 s to connect, tried twice), 2 MB body cap, conditional requests (ETag / Last-Modified)
 * - an HTML body (a login page) counts as an auth failure
 */

export const FETCH_TIMEOUT_MS = 10_000;
/** Short, so a second try still fits in FETCH_TIMEOUT_MS: an address that answers at all opens in well under a second. */
const CONNECT_TIMEOUT_MS = 4_000;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const USER_AGENT = "Butterknife/1.0 (+student planner; contact via app)";

export type FetchErrorClass = "auth" | "network" | "upstream" | "parse" | "host_drift";

export class FeedFetchError extends Error {
  constructor(
    readonly errorClass: FetchErrorClass,
    message: string,
    readonly status?: number,
    /** Moodle's own error code, when it answered with one. */
    readonly code?: string,
  ) {
    super(message);
    this.name = "FeedFetchError";
  }
}

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["64:ff9b::", 96],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped?.[1]) return blocked.check(mapped[1], "ipv4");
    return blocked.check(address, "ipv6");
  }
  return blocked.check(address, "ipv4");
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(hostname: string, options: object, callback: LookupCb): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      const e = new Error(`blocked address for ${hostname}`) as NodeJS.ErrnoException;
      e.code = "EBLOCKED";
      return callback(e, "");
    }
    const wantsAll = (options as { all?: boolean }).all;
    if (wantsAll) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

const safeAgent = new Agent({
  connect: { lookup: guardedLookup as never, timeout: CONNECT_TIMEOUT_MS },
  headersTimeout: FETCH_TIMEOUT_MS,
  bodyTimeout: FETCH_TIMEOUT_MS,
});
const devAgent = new Agent({ headersTimeout: FETCH_TIMEOUT_MS, bodyTimeout: FETCH_TIMEOUT_MS });

/** Moodle can take a while to take or send a file. */
const SLOW_TIMEOUT_MS = 45_000;
const slowAgent = new Agent({
  connect: { lookup: guardedLookup as never, timeout: CONNECT_TIMEOUT_MS },
  headersTimeout: SLOW_TIMEOUT_MS,
  bodyTimeout: SLOW_TIMEOUT_MS,
});

/** System errors that, while connecting, mean the other side was never reached. */
const UNREACHABLE = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT"]);

/** The connection never opened, so nothing was sent. Anything unclear (a reset, our own timeout) is not that. */
export function neverConnected(e: unknown): boolean {
  const cause = (e instanceof Error ? (e.cause ?? e) : null) as { code?: unknown; syscall?: unknown } | null;
  if (typeof cause?.code !== "string") return false;
  return cause.code === "UND_ERR_CONNECT_TIMEOUT" || (cause.syscall === "connect" && UNREACHABLE.has(cause.code));
}

/**
 * One request, tried once more on a new connection when the first never opened. Never after something
 * may have been sent: this also uploads and submits homework.
 */
async function send(url: URL, init: NonNullable<Parameters<typeof undiciFetch>[1]> & { signal: AbortSignal }) {
  let failed: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await undiciFetch(url, init);
    } catch (e) {
      const msg = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
      if (/EBLOCKED|blocked address/.test(msg)) throw new FeedFetchError("auth", "address not allowed");
      // Out of time during the second try: what went wrong is still that it couldn't connect.
      if (!init.signal.aborted || !failed) failed = e;
      if (init.signal.aborted || !neverConnected(e)) break;
    }
  }
  if (neverConnected(failed)) throw new FeedFetchError("network", "could not connect");
  throw new FeedFetchError("network", init.signal.aborted ? "timeout waiting for the answer" : "network error");
}

export interface FetchOptions {
  kind: FeedKind;
  allowList: Record<string, readonly string[]>;
  allowDevFixtures: boolean;
  etag?: string | null;
  lastModified?: string | null;
  timeoutMs?: number;
}

export type FetchResult =
  | { notModified: true; finalHost: string }
  | { notModified: false; text: string; etag: string | null; lastModified: string | null; finalHost: string };

function hostOk(url: URL, opts: FetchOptions): boolean {
  if (opts.allowDevFixtures && url.origin === DEV_FIXTURE_ORIGIN) return true;
  if (url.protocol !== "https:") return false;
  if (opts.kind === "ics") return true;
  return hostAllowed(url.hostname.toLowerCase(), opts.allowList[opts.kind] ?? []);
}

async function readCapped(body: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new FeedFetchError("parse", "feed is larger than 2 MB");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

export async function fetchFeed(start: URL, opts: FetchOptions): Promise<FetchResult> {
  let url = new URL(start);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!hostOk(url, opts)) {
        if (opts.kind === "moodle" && isMoodleHost(url.hostname) && hop > 0) {
          throw new FeedFetchError("host_drift", `redirected to ${url.hostname}`);
        }
        throw new FeedFetchError(hop > 0 ? "upstream" : "auth", "host not allowed");
      }
      const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "text/calendar, text/plain;q=0.8, */*;q=0.1" };
      if (hop === 0 && opts.etag) headers["if-none-match"] = opts.etag;
      if (hop === 0 && opts.lastModified) headers["if-modified-since"] = opts.lastModified;
      const dispatcher = opts.allowDevFixtures && url.origin === DEV_FIXTURE_ORIGIN ? devAgent : safeAgent;

      const res = await send(url, { headers, redirect: "manual", signal: controller.signal, dispatcher });

      if (res.status >= 300 && res.status < 400 && res.status !== 304) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) throw new FeedFetchError("upstream", "redirect without location", res.status);
        url = new URL(loc, url);
        continue;
      }
      if (res.status === 304) return { notModified: true, finalHost: url.hostname };
      if (res.status === 401 || res.status === 403) {
        await res.body?.cancel();
        throw new FeedFetchError("auth", "access denied", res.status);
      }
      if (res.status === 404 || res.status === 410) {
        await res.body?.cancel();
        throw new FeedFetchError("auth", "feed not found", res.status);
      }
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel();
        throw new FeedFetchError("upstream", `upstream ${res.status}`, res.status);
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new FeedFetchError("upstream", `unexpected ${res.status}`, res.status);
      }
      const declared = Number(res.headers.get("content-length") ?? "0");
      if (declared > MAX_BODY_BYTES) {
        await res.body?.cancel();
        throw new FeedFetchError("parse", "feed is larger than 2 MB");
      }
      const text = await readCapped(res.body as ReadableStream<Uint8Array> | null);
      if (!looksLikeIcs(text)) {
        if (looksLikeHtml(text) || text.trim().length === 0) throw new FeedFetchError("auth", "not a calendar (login page?)");
        throw new FeedFetchError("parse", "not an iCalendar file");
      }
      return {
        notModified: false,
        text,
        etag: res.headers.get("etag"),
        lastModified: res.headers.get("last-modified"),
        finalHost: url.hostname,
      };
    }
    throw new FeedFetchError("upstream", "too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

export interface MoodleRequestOptions {
  allowList: Record<string, readonly string[]>;
  allowDevFixtures: boolean;
  /** Longer than usual, up to SLOW_TIMEOUT_MS. */
  timeoutMs?: number;
}

/**
 * One POST to the student's Moodle through the same SSRF-safe agent and host allow-list as feed
 * fetches. The token travels in the body, never in the address. Redirects are refused: these
 * endpoints never redirect, so one means a moved site. The timer covers the headers; `read` runs
 * under it too, unless it hands the body on.
 */
async function moodlePost<T>(url: URL, body: string | FormData, opts: MoodleRequestOptions, read: (res: Response) => Promise<T>): Promise<T> {
  const fetchOpts: FetchOptions = { kind: "moodle_ws", allowList: opts.allowList, allowDevFixtures: opts.allowDevFixtures };
  if (!hostOk(url, fetchOpts)) throw new FeedFetchError("auth", "host not allowed");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    const dispatcher = opts.allowDevFixtures && url.origin === DEV_FIXTURE_ORIGIN ? devAgent : opts.timeoutMs ? slowAgent : safeAgent;
    const headers: Record<string, string> = { "user-agent": USER_AGENT };
    if (typeof body === "string") headers["content-type"] = "application/x-www-form-urlencoded";
    const res = await send(url, { method: "POST", headers, body, redirect: "manual", signal: controller.signal, dispatcher });
    if (!res.ok) await res.body?.cancel();
    if (res.status >= 300 && res.status < 400) throw new FeedFetchError("host_drift", "web service redirected", res.status);
    if (res.status === 401 || res.status === 403) throw new FeedFetchError("auth", "access denied", res.status);
    if (!res.ok) throw new FeedFetchError("upstream", `upstream ${res.status}`, res.status);
    try {
      return await read(res as unknown as Response);
    } catch (e) {
      if (e instanceof FeedFetchError) throw e;
      throw new FeedFetchError("network", "the answer was cut off");
    }
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(res: Response): Promise<unknown> {
  const text = await readCapped(res.body);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new FeedFetchError(looksLikeHtml(text) ? "auth" : "parse", "web service answered without JSON");
  }
}

/** Calls the web service (`<wwwroot>/webservice/rest/server.php`). */
export function postMoodleWs(wwwroot: URL, fields: ReadonlyArray<readonly [string, string]>, opts: MoodleRequestOptions): Promise<unknown> {
  return moodlePost(new URL("/webservice/rest/server.php", wwwroot), new URLSearchParams(fields.map(([k, v]) => [k, v])).toString(), opts, readJson);
}

/** Puts one file in the student's own upload area on Moodle (`itemid` 0 starts a new one). Nothing is submitted by this. */
export function uploadToMoodle(wwwroot: URL, token: string, itemid: number, file: { name: string; bytes: Uint8Array }, opts: MoodleRequestOptions): Promise<unknown> {
  const form = new FormData();
  form.set("token", token);
  form.set("filearea", "draft");
  form.set("itemid", String(itemid));
  form.set("file_1", new Blob([file.bytes as BlobPart]), file.name);
  return moodlePost(new URL("/webservice/upload.php", wwwroot), form, { ...opts, timeoutMs: SLOW_TIMEOUT_MS }, readJson);
}

const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

/** A course file as a stream, up to 50 MB. `file` must be a Moodle file address on this same site. */
export function downloadFromMoodle(wwwroot: URL, token: string, file: URL, opts: MoodleRequestOptions): Promise<{ type: string; body: ReadableStream<Uint8Array> }> {
  if (file.origin !== wwwroot.origin || !file.pathname.startsWith("/webservice/pluginfile.php/")) throw new FeedFetchError("auth", "not a Moodle file");
  return moodlePost(file, new URLSearchParams({ token }).toString(), { ...opts, timeoutMs: SLOW_TIMEOUT_MS }, async (res) => {
    if (!res.body) throw new FeedFetchError("upstream", "empty answer");
    if (Number(res.headers.get("content-length") ?? "0") > MAX_DOWNLOAD_BYTES) {
      await res.body.cancel();
      throw new FeedFetchError("upstream", "the file is too large");
    }
    let size = 0;
    const cap = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        size += chunk.byteLength;
        if (size > MAX_DOWNLOAD_BYTES) c.error(new Error("the file is too large"));
        else c.enqueue(chunk);
      },
    });
    return { type: (res.headers.get("content-type") ?? "").toLowerCase(), body: res.body.pipeThrough(cap) };
  });
}
