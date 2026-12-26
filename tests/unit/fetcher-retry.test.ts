import { beforeEach, describe, expect, it, vi } from "vitest";

/** Trying again only when the connection never opened: these requests also upload and submit homework. */
const net = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("undici", async (original) => ({ ...(await original<object>()), fetch: net.fetch }));

const { fetchFeed, postMoodleWs } = await import("@/server/ingest/fetcher");

const ROOT = new URL("https://moodle26.technion.ac.il");
const allow = { moodle: ["^moodle\\d{2}\\.technion\\.ac\\.il$"], moodle_ws: ["^moodle\\d{2}\\.technion\\.ac\\.il$"] };
const failure = (code: string, syscall?: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code, syscall }) });
const noConnection = () => failure("UND_ERR_CONNECT_TIMEOUT");
const post = (timeoutMs?: number) => postMoodleWs(ROOT, [["wsfunction", "x"]], { allowList: allow, allowDevFixtures: false, timeoutMs });
const get = () => fetchFeed(new URL("/calendar/export_execute.php", ROOT), { kind: "moodle", allowList: allow, allowDevFixtures: false });
const json = () => new Response('{"ok":1}', { status: 200 });

beforeEach(() => void net.fetch.mockReset());

describe("a connection that never opened", () => {
  it("is tried once more, for calendars and for Moodle", async () => {
    net.fetch.mockRejectedValueOnce(noConnection()).mockResolvedValueOnce(json());
    await expect(post()).resolves.toEqual({ ok: 1 });
    net.fetch.mockRejectedValueOnce(failure("ECONNREFUSED", "connect")).mockResolvedValueOnce(new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR", { status: 200 }));
    await expect(get()).resolves.toMatchObject({ notModified: false });
    expect(net.fetch).toHaveBeenCalledTimes(4);
  });
  it("fails after the second try, and says it couldn't connect", async () => {
    net.fetch.mockImplementation(async () => Promise.reject(noConnection()));
    await expect(post()).rejects.toMatchObject({ errorClass: "network", message: "could not connect" });
    expect(net.fetch).toHaveBeenCalledTimes(2);
  });
  it("still counts as not connecting when time runs out during the second try", async () => {
    net.fetch.mockRejectedValueOnce(noConnection()).mockImplementation((_u, init: { signal: AbortSignal }) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))));
    await expect(post(20)).rejects.toMatchObject({ errorClass: "network", message: "could not connect" });
  });
});

describe("a request that may have been sent", () => {
  for (const [code, syscall] of [["ECONNRESET", "read"], ["ETIMEDOUT", "read"], ["UND_ERR_HEADERS_TIMEOUT", undefined], ["UND_ERR_SOCKET", undefined]] as const) {
    it(`is never sent twice (${code})`, async () => {
      net.fetch.mockImplementation(async () => Promise.reject(failure(code, syscall)));
      await expect(post()).rejects.toMatchObject({ errorClass: "network", message: "network error" });
      expect(net.fetch).toHaveBeenCalledTimes(1);
    });
  }
  it("isn't repeated when our own time runs out", async () => {
    net.fetch.mockImplementation((_u, init: { signal: AbortSignal }) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))));
    await expect(post(20)).rejects.toMatchObject({ errorClass: "network", message: "timeout waiting for the answer" });
    expect(net.fetch).toHaveBeenCalledTimes(1);
  });
  it("doesn't retry a blocked address", async () => {
    net.fetch.mockRejectedValue(new TypeError("fetch failed", { cause: Object.assign(new Error("blocked address for x"), { code: "EBLOCKED" }) }));
    await expect(post()).rejects.toMatchObject({ errorClass: "auth" });
    expect(net.fetch).toHaveBeenCalledTimes(1);
  });
});
