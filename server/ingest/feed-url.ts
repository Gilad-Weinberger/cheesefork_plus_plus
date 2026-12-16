/**
 * Feed URL rules (PRD FR-FEED, §10.6 SSRF): which URLs a user may register,
 * how they are shown (masked), and the host check used before every fetch.
 * Pure, so it is unit-tested.
 */

export type FeedKind = "moodle" | "cheesefork" | "ics" | "grpp" | "extension" | "moodle_ws";

export type FeedUrlError =
  | "invalid_feed_url" // not a URL / not https / has credentials
  | "host_not_allowed"; // host outside the allow-list for this kind

export interface CheckedFeedUrl {
  url: URL;
  host: string;
  mask: string;
}

export const DEV_FIXTURE_ORIGIN = "http://localhost:4010";

export function hostAllowed(host: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => {
    try {
      return new RegExp(p, "i").test(host);
    } catch {
      return false;
    }
  });
}

const tail = (s: string | null | undefined, n = 4) => (s && s.length >= n ? s.slice(-n) : "????");

/** "moodle26 · user 12345 · ••••a91f": enough to recognize a link, never enough to use it. */
export function maskFeedUrl(kind: FeedKind, url: URL): string {
  const short = url.hostname.split(".")[0] ?? url.hostname;
  if (kind === "moodle") {
    const user = url.searchParams.get("userid");
    const token = url.searchParams.get("authtoken");
    return [short, user ? `user ${user.slice(0, 12)}` : null, `••••${tail(token)}`].filter(Boolean).join(" · ");
  }
  const secretish = url.searchParams.toString() || url.pathname;
  return `${short} · ••••${tail(secretish.replace(/[^A-Za-z0-9]/g, ""))}`;
}

/**
 * Validates a user-supplied feed URL. `webcal://` is accepted and read as https.
 * In development, the local fixture server (http://localhost:4010) is allowed.
 */
export function checkFeedUrl(
  kind: FeedKind,
  raw: string,
  allowList: Record<string, readonly string[]>,
  opts: { allowDevFixtures: boolean },
): { ok: true; value: CheckedFeedUrl } | { ok: false; error: FeedUrlError } {
  let url: URL;
  try {
    url = new URL(raw.trim().replace(/^webcals?:\/\//i, "https://"));
  } catch {
    return { ok: false, error: "invalid_feed_url" };
  }
  if (url.username || url.password) return { ok: false, error: "invalid_feed_url" };
  url.hash = "";
  if (opts.allowDevFixtures && url.origin === DEV_FIXTURE_ORIGIN) {
    return { ok: true, value: { url, host: url.host, mask: maskFeedUrl(kind, url) } };
  }
  if (url.protocol !== "https:" || (url.port && url.port !== "443")) return { ok: false, error: "invalid_feed_url" };
  const host = url.hostname.toLowerCase();
  const patterns = allowList[kind] ?? [];
  // Generic ICS has an empty allow-list: any public host (private IPs are blocked at connect time).
  if (kind !== "ics" && !hostAllowed(host, patterns)) return { ok: false, error: "host_not_allowed" };
  if (kind === "moodle" && (!url.searchParams.get("authtoken") || !url.searchParams.get("userid"))) {
    return { ok: false, error: "invalid_feed_url" };
  }
  if (kind === "moodle") {
    // Whatever the student picked on Moodle's export form, read every event in the
    // "recent and upcoming" window (PRD §FR-FEED): a narrower export misses assignments.
    url.searchParams.set("preset_what", "all");
    url.searchParams.set("preset_time", "recentupcoming");
  }
  return { ok: true, value: { url, host, mask: maskFeedUrl(kind, url) } };
}

/** Every Moodle host is moodleNN.technion.ac.il; a redirect to another one is "host drift". */
export function isMoodleHost(host: string): boolean {
  return /^moodle\d{2}\.technion\.ac\.il$/i.test(host);
}
