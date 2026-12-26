/**
 * The page side of the companion extension (docs/adr/0004). Chrome exposes
 * `chrome.runtime.sendMessage(extensionId, …)` to our origin only when an installed
 * extension lists it in `externally_connectable`, and only our extension answers.
 *
 * The captured Moodle link is returned to the caller once. It is never stored or logged here.
 */

import { EXTENSION_IDS } from "@/shared/extension-ids";

export { EXTENSION_IDS, LOCAL_EXTENSION_ID } from "@/shared/extension-ids";

/** The Chrome Web Store listing, once it exists. Until then the install guide explains loading it unpacked. */
export const EXTENSION_STORE_URL = process.env.NEXT_PUBLIC_BUTTERKNIFE_EXTENSION_STORE_URL || null;

/** The ID that answered the last ping (both a store and a local copy may be installed). */
let activeId: string | null = null;

const PING_TIMEOUT_MS = 1500;
const CALL_TIMEOUT_MS = 5000;
const POLL_EVERY_MS = 1500;
/** gradescope.list answers after it opened the course list, which can be slow. */
const GRADESCOPE_START_MS = 20_000;

type SendMessage = (extensionId: string, message: unknown, callback: (response: unknown) => void) => void;
interface ChromeLike {
  runtime?: { sendMessage?: SendMessage; lastError?: { message?: string } };
}

function chromeRuntime(): ChromeLike["runtime"] | null {
  const c = (globalThis as { chrome?: ChromeLike }).chrome;
  return c?.runtime?.sendMessage ? c.runtime : null;
}

/** Desktop Chromium (Chrome, Edge, Brave, Arc): the browsers the extension can run in. */
export function canUseExtension(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  const brands = (navigator as { userAgentData?: { brands?: Array<{ brand: string }> } }).userAgentData?.brands;
  if (brands?.some((b) => /Chromium/i.test(b.brand))) return true;
  return /Chrome\//.test(ua) && !/Firefox\//.test(ua);
}

export class ExtensionError extends Error {
  constructor(readonly code: "not_installed" | "timeout" | "bad_launch_url" | "forbidden" | "internal" | "bad_request") {
    super(code);
    this.name = "ExtensionError";
  }
}

function call<T>(id: string, message: unknown, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
  const runtime = chromeRuntime();
  if (!runtime?.sendMessage) return Promise.reject(new ExtensionError("not_installed"));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ExtensionError("timeout")), timeoutMs);
    try {
      runtime.sendMessage!(id, message, (response) => {
        clearTimeout(timer);
        // Reading lastError marks it handled ("Could not establish connection" = not installed).
        if (runtime.lastError || response === undefined) return reject(new ExtensionError("not_installed"));
        const r = response as { ok?: boolean; error?: ExtensionError["code"] };
        if (r.ok === false) return reject(new ExtensionError(r.error ?? "internal"));
        resolve(response as T);
      });
    } catch {
      clearTimeout(timer);
      reject(new ExtensionError("not_installed"));
    }
  });
}

/** The installed extension's version, or null when it isn't installed (or can't be reached). */
export async function detectExtension(): Promise<string | null> {
  const ping = (id: string) => call<{ version: string }>(id, { type: "ping" }, PING_TIMEOUT_MS);
  const answers = await Promise.all(
    EXTENSION_IDS.map((id) =>
      // No answer in time isn't "not installed": Chrome may still be waking the extension up. Ask again.
      ping(id).catch((e: unknown) => (e instanceof ExtensionError && e.code === "timeout" ? ping(id) : Promise.reject(e))).then(
        (r) => (typeof r.version === "string" ? { id, version: r.version } : null),
        () => null,
      ),
    ),
  );
  // The first listed ID wins (the store copy before the local one).
  const hit = answers.find((a) => a !== null) ?? null;
  activeId = hit?.id ?? null;
  return hit?.version ?? null;
}

export type CaptureOutcome = { kind: "link"; link: string } | { kind: "data"; data: unknown } | { kind: "timeout" } | { kind: "closed" };

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });

/** Starts an attempt on the installed extension, then polls until it has a result. Aborting closes its tab. */
async function runAttempt(start: unknown, signal?: AbortSignal, startTimeoutMs = CALL_TIMEOUT_MS): Promise<CaptureOutcome> {
  if (!activeId) await detectExtension();
  const id = activeId;
  if (!id) throw new ExtensionError("not_installed");
  const { attemptId } = await call<{ attemptId: string }>(id, start, startTimeoutMs);
  const cancel = () => void call(id, { type: "capture.cancel", attemptId }).catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      await sleep(POLL_EVERY_MS, signal);
      const r = await call<{ state: string; link?: string; data?: unknown }>(id, { type: "capture.poll", attemptId });
      if (r.state === "pending") continue;
      if (r.state === "link" && typeof r.link === "string") return { kind: "link", link: r.link };
      if (r.state === "data") return { kind: "data", data: r.data };
      if (r.state === "timeout") return { kind: "timeout" };
      return { kind: "closed" };
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

/**
 * Opens the Moodle sign-in link in a new tab through the extension and waits until the
 * extension reads the moodlemobile:// link (the student signs in), the tab is closed, or the
 * attempt times out. Aborting closes the tab.
 */
export function captureMoodleToken(launchUrl: string, signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "capture.start", launchUrl }, signal);
}

/**
 * Opens GR++ in a new tab through the extension. The student signs in and opens Settings →
 * Auto-update; the extension reads the calendar link at the bottom of that page and closes the
 * tab. Needs extension 0.2.0 or later (older ones answer bad_request).
 */
export function captureGrppLink(signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "grpp.start" }, signal);
}

/**
 * Opens CheeseFork in a new tab through the extension, which reads the semester's calendar link
 * from its Export window and closes the tab (the student only signs in, if they weren't). Without
 * a link the outcome is data `{ reason }`: "empty" (no schedule), "other_semester" or "failed".
 * Needs extension 0.9.0 or later (older ones answer bad_request).
 */
export function captureCheeseforkLink(semester: string, signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "cheesefork.start", semester }, signal);
}

/**
 * Has the extension open each Moodle LTI activity with the student's own session and read
 * WebWork's set lists. Resolves with the sets per course (nothing is kept by the extension).
 * Needs extension 0.2.0 or later.
 */
export function fetchWebworkSets(tools: ReadonlyArray<{ launchUrl: string; courseNumber: string; courseName: string }>, signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "webwork.start", tools }, signal);
}

/**
 * Has the extension read the student's Gradescope course list. Signed out: with `signIn` it opens
 * Gradescope's sign-in in a tab and waits, otherwise it just says so. Needs extension 0.7.0.
 */
export function listGradescope(signIn: boolean, signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "gradescope.list", signIn }, signal, GRADESCOPE_START_MS);
}

/** Has the extension read these Gradescope course pages, one at a time. */
export function readGradescope(courses: readonly string[], signal?: AbortSignal): Promise<CaptureOutcome> {
  return runAttempt({ type: "gradescope.read", courses }, signal);
}

const OPEN_TIMEOUT_MS = 3000;

/**
 * Has the extension open an assignment's own page in a new tab, with the session the student already
 * has in this browser: grades.cs's homework page, or a WeBWorK set. False when it isn't installed
 * or is older than 0.8.0: the caller opens the plain link.
 */
export async function openThroughExtension(target: { type: "grpp.open"; url: string } | { type: "webwork.open"; launchUrl: string; setName: string }): Promise<boolean> {
  if (!activeId) await detectExtension();
  if (!activeId) return false;
  return call(activeId, target, OPEN_TIMEOUT_MS).then(
    () => true,
    () => false,
  );
}
