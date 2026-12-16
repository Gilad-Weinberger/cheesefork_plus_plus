import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { looksLikeHtml, looksLikeIcs } from "./ics";
import { DEV_FIXTURE_ORIGIN, hostAllowed, isMoodleHost, type FeedKind } from "./feed-url";

/**
 * The only way the server fetches a user-supplied URL (PRD §10.6, FR-FEED):
 * - private, loopback, link-local and other special ranges are refused at
 *   connect time, after DNS resolution, so DNS rebinding can't slip through
 * - redirects are followed by hand (max 3) and re-checked against the allow-list
 * - 10 s timeout, 2 MB body cap, conditional requests (ETag / Last-Modified)
 * - an HTML body (a login page) counts as an auth failure
 */

export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const USER_AGENT = "CheeseforkPlusPlus/1.0 (+calendar sync; read-only; contact via app)";

export type FetchErrorClass = "auth" | "network" | "upstream" | "parse" | "host_drift";

export class FeedFetchError extends Error {
  constructor(
    readonly errorClass: FetchErrorClass,
    message: string,
    readonly status?: number,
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
  connect: { lookup: guardedLookup as never, timeout: FETCH_TIMEOUT_MS },
  headersTimeout: FETCH_TIMEOUT_MS,
  bodyTimeout: FETCH_TIMEOUT_MS,
});
const devAgent = new Agent({ headersTimeout: FETCH_TIMEOUT_MS, bodyTimeout: FETCH_TIMEOUT_MS });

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

      let res;
      try {
        res = await undiciFetch(url, { headers, redirect: "manual", signal: controller.signal, dispatcher });
      } catch (e) {
        const msg = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
        if (/EBLOCKED|blocked address/.test(msg)) throw new FeedFetchError("auth", "address not allowed");
        throw new FeedFetchError("network", controller.signal.aborted ? "timeout" : "network error");
      }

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

/**
 * POSTs to a Moodle web-service endpoint (`<wwwroot>/webservice/rest/server.php`) through the
 * same SSRF-safe agent and host allow-list as feed fetches. The token travels in the form
 * body, never in the URL. Redirects are refused (the endpoint never redirects; a redirect
 * means a moved site), and the answer must be JSON.
 */
export async function postMoodleWs(
  wwwroot: URL,
  fields: ReadonlyArray<readonly [string, string]>,
  opts: { allowList: Record<string, readonly string[]>; allowDevFixtures: boolean; timeoutMs?: number },
): Promise<unknown> {
  const url = new URL("/webservice/rest/server.php", wwwroot);
  const fetchOpts: FetchOptions = { kind: "moodle_ws", allowList: opts.allowList, allowDevFixtures: opts.allowDevFixtures };
  if (!hostOk(url, fetchOpts)) throw new FeedFetchError("auth", "host not allowed");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    const dispatcher = opts.allowDevFixtures && url.origin === DEV_FIXTURE_ORIGIN ? devAgent : safeAgent;
    let res;
    try {
      res = await undiciFetch(url, {
        method: "POST",
        headers: { "user-agent": USER_AGENT, accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields.map(([k, v]) => [k, v])).toString(),
        redirect: "manual",
        signal: controller.signal,
        dispatcher,
      });
    } catch (e) {
      const msg = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
      if (/EBLOCKED|blocked address/.test(msg)) throw new FeedFetchError("auth", "address not allowed");
      throw new FeedFetchError("network", controller.signal.aborted ? "timeout" : "network error");
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      throw new FeedFetchError("host_drift", "web service redirected", res.status);
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      throw new FeedFetchError("auth", "access denied", res.status);
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new FeedFetchError("upstream", `upstream ${res.status}`, res.status);
    }
    const text = await readCapped(res.body as ReadableStream<Uint8Array> | null);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new FeedFetchError(looksLikeHtml(text) ? "auth" : "parse", "web service answered without JSON");
    }
  } finally {
    clearTimeout(timer);
  }
}
