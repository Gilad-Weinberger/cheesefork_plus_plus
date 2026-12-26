import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Bridge = typeof import("@/lib/extension/bridge");
type Msg = { type: string; attemptId?: string; launchUrl?: string };
type Handler = (msg: Msg, id: string) => unknown;

const LOCAL = "ilidipjekbndnjeodfdabdailikhdlhf";
const STORE = "abcdefghijklmnopabcdefghijklmnop";

/** A fake chrome.runtime: `installed` lists the extension IDs that answer. */
function installChrome(installed: string[], handler: Handler) {
  const runtime: { lastError?: { message: string }; sendMessage: (id: string, msg: Msg, cb: (r: unknown) => void) => void } = {
    sendMessage: (id, msg, cb) => {
      queueMicrotask(() => {
        if (!installed.includes(id)) {
          runtime.lastError = { message: "Could not establish connection. Receiving end does not exist." };
          cb(undefined);
          runtime.lastError = undefined;
          return;
        }
        cb(msg.type === "ping" ? { ok: true, version: `v-${id.slice(0, 4)}` } : handler(msg, id));
      });
    },
  };
  (globalThis as { chrome?: unknown }).chrome = { runtime };
}

async function load(envIds = ""): Promise<Bridge> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUTTERKNIFE_EXTENSION_ID", envIds);
  return import("@/lib/extension/bridge");
}

beforeEach(() => vi.unstubAllEnvs());
afterEach(() => {
  delete (globalThis as { chrome?: unknown }).chrome;
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("extension IDs", () => {
  it("always includes the local build, and adds valid IDs from the env first", async () => {
    expect((await load()).EXTENSION_IDS).toEqual([LOCAL]);
    expect((await load(`${STORE}, not-an-id, ${LOCAL}`)).EXTENSION_IDS).toEqual([STORE, LOCAL]);
  });
});

describe("detectExtension", () => {
  it("returns the version when an extension answers", async () => {
    const b = await load();
    installChrome([LOCAL], () => null);
    await expect(b.detectExtension()).resolves.toBe("v-ilid");
  });
  it("returns null without chrome.runtime or without our extension", async () => {
    const b = await load();
    await expect(b.detectExtension()).resolves.toBeNull();
    installChrome([], () => null);
    await expect(b.detectExtension()).resolves.toBeNull();
  });
  it("prefers the store copy when both are installed, and finds the local one alone", async () => {
    const b = await load(STORE);
    installChrome([LOCAL, STORE], () => null);
    await expect(b.detectExtension()).resolves.toBe("v-abcd");
    installChrome([LOCAL], () => null);
    await expect(b.detectExtension()).resolves.toBe("v-ilid");
  });
});

describe("an extension that is slow to wake up", () => {
  /** Never answers the first `silent` pings. */
  const sleepy = (silent: number) => {
    let pings = 0;
    (globalThis as { chrome?: unknown }).chrome = { runtime: { sendMessage: (_id: string, _m: Msg, cb: (r: unknown) => void) => void (++pings > silent && cb({ ok: true, version: "1" })) } };
    return () => pings;
  };
  it("is asked once more, and no more than that", async () => {
    vi.useFakeTimers();
    const b = await load();
    sleepy(1);
    const found = b.detectExtension();
    await vi.advanceTimersByTimeAsync(1600);
    await expect(found).resolves.toBe("1");
    const pings = sleepy(9);
    const missing = b.detectExtension();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(missing).resolves.toBeNull();
    expect(pings()).toBe(2);
  });
});

describe("captureMoodleToken", () => {
  it("starts an attempt on the installed extension and polls until the link arrives", async () => {
    const b = await load(STORE);
    vi.useFakeTimers();
    let polls = 0;
    const ids = new Set<string>();
    installChrome([LOCAL], (msg, id) => {
      ids.add(id);
      if (msg.type === "capture.start") return { ok: true, attemptId: "a1" };
      return ++polls < 3 ? { ok: true, state: "pending" } : { ok: true, state: "link", link: "moodlemobile://token=abc" };
    });
    const p = b.captureMoodleToken("https://moodle26.technion.ac.il/admin/tool/mobile/launch.php");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toEqual({ kind: "link", link: "moodlemobile://token=abc" });
    expect(polls).toBe(3);
    expect([...ids]).toEqual([LOCAL]);
  });

  it("reports a closed tab and a timeout", async () => {
    const b = await load();
    vi.useFakeTimers();
    installChrome([LOCAL], (msg) => (msg.type === "capture.start" ? { ok: true, attemptId: "a1" } : { ok: true, state: "closed" }));
    const closed = b.captureMoodleToken("x");
    await vi.advanceTimersByTimeAsync(2000);
    await expect(closed).resolves.toEqual({ kind: "closed" });

    installChrome([LOCAL], (msg) => (msg.type === "capture.start" ? { ok: true, attemptId: "a1" } : { ok: true, state: "timeout" }));
    const timeout = b.captureMoodleToken("x");
    await vi.advanceTimersByTimeAsync(2000);
    await expect(timeout).resolves.toEqual({ kind: "timeout" });
  });

  it("fails when no extension is installed, and surfaces a refused link", async () => {
    const b = await load();
    installChrome([], () => null);
    await expect(b.captureMoodleToken("x")).rejects.toMatchObject({ code: "not_installed" });
    installChrome([LOCAL], () => ({ ok: false, error: "bad_launch_url" }));
    await expect(b.captureMoodleToken("https://evil.example")).rejects.toMatchObject({ code: "bad_launch_url" });
    await expect(b.captureMoodleToken("https://evil.example")).rejects.toBeInstanceOf(b.ExtensionError);
  });

  it("cancels the attempt when aborted", async () => {
    const b = await load();
    vi.useFakeTimers();
    const seen: string[] = [];
    installChrome([LOCAL], (msg) => {
      seen.push(msg.type);
      if (msg.type === "capture.start") return { ok: true, attemptId: "a1" };
      return { ok: true, state: msg.type === "capture.cancel" ? "closed" : "pending" };
    });
    const ctrl = new AbortController();
    const settled = b.captureMoodleToken("x", ctrl.signal).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(10);
    expect(await settled).toBeInstanceOf(DOMException);
    expect(seen).toContain("capture.cancel");
  });
});
