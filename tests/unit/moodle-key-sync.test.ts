import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/auth/session";
import type { Database } from "@/server/db/database.types";

/** Saving, reading and syncing a locked Moodle key (docs/adr/0008), with a fake database and a fake Moodle. */
type FeedRow = Database["public"]["Tables"]["feeds"]["Row"];

const A = "a".repeat(44);
const B = "b".repeat(44);
const NOA = "11111111-1111-4111-8111-111111111111";
const FEED = "33333333-3333-4333-8333-333333333333";
const ROOT = "https://moodle26.technion.ac.il";
const TOKEN = "cd".repeat(16);
const PLAIN = `${ROOT}/webservice/rest/server.php?wstoken=${TOKEN}`;

const s = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  vault: "" as string,
  feed: {} as Record<string, unknown>,
  hasFeed: true,
  saved: [] as string[],
  onRead: null as null | (() => void),
  replaceFails: false,
  moodle: vi.fn(),
  createFeed: vi.fn(),
}));

vi.mock("@/server/env", () => ({ env: () => s.env, isDev: () => false, appOrigin: () => "http://localhost:3000" }));
vi.mock("@/server/observability/analytics", () => ({ trackSystem: vi.fn(), track: vi.fn() }));
vi.mock("@/server/services/config.service", () => ({ getConfig: async (_k: string, fallback: unknown) => fallback }));
vi.mock("@/server/services/semester-scope", () => ({ resolveSemester: async () => "202601" }));
vi.mock("@/server/ingest/assignment-files", () => ({ moodleFeed: vi.fn(), syncFiles: async () => 0 }));
vi.mock("@/server/ingest/feeds", () => ({ createFeed: s.createFeed, toFeed: (f: unknown) => f }));
vi.mock("@/server/ingest/fetcher", async (original) => ({ ...(await original<object>()), postMoodleWs: s.moodle }));
vi.mock("@/server/db/admin", () => {
  // What replace_feed_secret does in the database (migration 20261215220321).
  const reset = { status: "ok", consecutive_auth_failures: 0, consecutive_failures: 0, last_error_class: null, next_poll_at: "now", lease_until: null };
  const rpc = async (name: string, args: Record<string, string>) => {
    if (name === "read_feed_secret") {
      const data = s.vault;
      s.onRead?.();
      return { data, error: null };
    }
    if (name === "replace_feed_secret") {
      if (s.replaceFails) return { data: null, error: { code: "XX000" } };
      s.saved.push((s.vault = args.p_secret!));
      Object.assign(s.feed, reset, { display_mask: args.p_display_mask, host: args.p_host });
      return { data: null, error: null };
    }
    if (name === "create_feed") {
      s.saved.push((s.vault = args.p_secret!));
      s.hasFeed = true;
      Object.assign(s.feed, reset, { user_id: args.p_user_id, display_mask: args.p_display_mask });
      return { data: s.feed.id, error: null };
    }
    return { data: {}, error: null };
  };
  const from = (table: string) => {
    const one = async () => ({ data: table === "feeds" && s.hasFeed ? { ...s.feed } : null, error: null });
    const many = () => ({ data: table === "feeds" && s.hasFeed ? [{ ...s.feed }] : [], error: null });
    let patch: Record<string, unknown> | null = null;
    const q: Record<string, unknown> = {
      update: (p: Record<string, unknown>) => ((patch = p), q),
      insert: () => q,
      maybeSingle: one,
      single: one,
      then: (done: (v: unknown) => unknown) => {
        if (patch && table === "feeds") Object.assign(s.feed, patch);
        return Promise.resolve(many()).then(done);
      },
    };
    for (const m of ["select", "eq", "in", "like", "not", "order", "limit"]) q[m] = () => q;
    return q;
  };
  return { adminDb: () => ({ rpc, from }) };
});

const { processFeed } = await import("@/server/ingest/run");
const { wsContext } = await import("@/server/ingest/ws-context");
const { lockKey, openKey } = await import("@/server/ingest/key-lock");
const { FeedFetchError } = await import("@/server/ingest/fetcher");
const svc = await import("@/server/services/moodle-status.service");

const HEALTH = { status: "degraded", consecutive_auth_failures: 1, consecutive_failures: 2, last_error_class: "auth", next_poll_at: "2026-01-01T00:00:00.000Z" };
const health = () => Object.fromEntries(Object.keys(HEALTH).map((k) => [k, s.feed[k]]));
const LOCKED = /^bk1\./;

/** Locked by a server with this secret. */
const lockedWith = (secret: string) => {
  const before = s.env;
  s.env = { ...before, MOODLE_KEY_SECRET: secret };
  const out = lockKey(NOA, PLAIN);
  s.env = before;
  return out;
};
const sync = () => processFeed({ ...s.feed } as FeedRow);

beforeEach(() => {
  s.env = { APP_ENV: "production", MOODLE_KEY_SECRET: A, SUPABASE_SECRET_KEY: "unit-test-only-".padEnd(40, "x") };
  s.feed = { id: FEED, user_id: NOA, kind: "moodle_ws", semester: "202601", host: "moodle26.technion.ac.il", display_mask: "moodle26 · ••••cdcd", last_ok_at: null, lease_until: "2099-01-01T00:00:00.000Z", ...HEALTH };
  s.vault = PLAIN;
  s.hasFeed = true;
  s.saved = [];
  s.onRead = null;
  s.replaceFails = false;
  s.moodle.mockReset();
  s.createFeed.mockReset();
  // Every Moodle function: a signed-in student with no courses.
  s.moodle.mockImplementation(async (_root: URL, fields: Array<[string, string]>) => {
    const fn = fields.find(([k]) => k === "wsfunction")![1];
    if (fn === "core_webservice_get_site_info") return { userid: 7, functions: [] };
    if (fn === "core_calendar_get_calendar_export_token") return { token: "export-token" };
    return fn === "core_enrol_get_users_courses" ? [] : { events: [] };
  });
});

describe("syncing with a key this server can't open", () => {
  it("skips it and leaves the connection's health alone, waiting an hour on the live site", async () => {
    s.vault = lockedWith(B);
    expect(await sync()).toEqual({ feedId: FEED, result: "skipped" });
    const { next_poll_at: next, ...rest } = health();
    expect(rest).toEqual({ status: "degraded", consecutive_auth_failures: 1, consecutive_failures: 2, last_error_class: "auth" });
    expect(Date.parse(String(next)) - Date.now()).toBeGreaterThan(55 * 60_000);
    expect(s.feed.lease_until).toBeNull();
    expect(s.moodle).not.toHaveBeenCalled();
    expect(s.saved).toEqual([]);
  });

  it("doesn't even move the next sync when it isn't the live site", async () => {
    s.vault = lockedWith(B);
    s.env.APP_ENV = "development";
    expect((await sync()).result).toBe("skipped");
    expect(health()).toEqual(HEALTH);
    expect(s.feed.lease_until).toBeNull();
  });

  it("does the same when the secret is missing", async () => {
    s.vault = lockedWith(A);
    delete s.env.MOODLE_KEY_SECRET;
    expect((await sync()).result).toBe("skipped");
    expect(s.feed.status).toBe("degraded");
  });
});

describe("a key saved before the lock", () => {
  it("is locked by a sync on the live site, which goes on as usual", async () => {
    expect((await sync()).result).toBe("ok");
    expect(s.saved).toHaveLength(1);
    expect(s.saved[0]).toMatch(LOCKED);
    expect(openKey(NOA, s.saved[0]!).plain).toBe(PLAIN);
    expect(s.feed.display_mask).toBe("moodle26 · ••••cdcd");
    // Moodle still gets the real key.
    expect(s.moodle.mock.calls[0]![1]).toContainEqual(["wstoken", TOKEN]);
    expect((await sync()).result).toBe("ok");
    expect(s.saved).toHaveLength(1);
  });

  it("has its health and schedule put back", async () => {
    let seen: unknown;
    s.moodle.mockImplementation(async () => {
      seen ??= { ...health(), lease_until: s.feed.lease_until };
      throw new FeedFetchError("network", "down");
    });
    await sync();
    expect(seen).toEqual({ ...HEALTH, lease_until: "2099-01-01T00:00:00.000Z" });
  });

  it("is locked even when Moodle is down, and the failure counts as before", async () => {
    s.moodle.mockRejectedValue(new FeedFetchError("network", "down"));
    expect(await sync()).toMatchObject({ result: "failed", errorClass: "network" });
    expect(s.vault).toMatch(LOCKED);
    expect(s.feed).toMatchObject({ consecutive_failures: 3, last_error_class: "network", lease_until: null });
  });

  it("is only read outside the live site, and without a secret", async () => {
    s.env.APP_ENV = "development";
    expect((await sync()).result).toBe("ok");
    s.env = { ...s.env, APP_ENV: "production", MOODLE_KEY_SECRET: undefined };
    expect((await sync()).result).toBe("ok");
    expect(s.vault).toBe(PLAIN);
  });

  it("never replaces a key the student has just renewed", async () => {
    const renewed = lockedWith(A);
    s.onRead = () => void (s.vault = renewed); // right after the sync read the old one
    expect((await sync()).result).toBe("ok");
    expect(s.vault).toBe(renewed);
    expect(s.saved).toEqual([]);
  });

  it("doesn't fail the sync when it can't be saved", async () => {
    s.replaceFails = true;
    expect((await sync()).result).toBe("ok");
    expect(s.vault).toBe(PLAIN);
  });
});

it("locks a key again after the secret is replaced", async () => {
  s.vault = lockedWith(B);
  s.env.MOODLE_KEY_SECRET_PREVIOUS = B;
  expect((await sync()).result).toBe("ok");
  delete s.env.MOODLE_KEY_SECRET_PREVIOUS;
  expect(openKey(NOA, s.vault)).toEqual({ plain: PLAIN, stale: false });
});

describe("the homework pages", () => {
  it("get the key when it opens, and no connection when it doesn't", async () => {
    s.vault = lockedWith(A);
    expect(await wsContext(NOA, "202601")).toMatchObject({ feedId: FEED, token: TOKEN });
    s.vault = lockedWith(B);
    expect(await wsContext(NOA, "202601")).toBeNull();
    s.vault = "";
    expect(await wsContext(NOA, "202601")).toBeNull();
  });
});

describe("connecting", () => {
  const PASSPORT = "ab".repeat(16);
  const session = { userId: NOA, db: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { moodle_host: "moodle26.technion.ac.il" } }) }) }) }) } } as unknown as Session;
  const signature = createHash("md5").update(ROOT + PASSPORT).digest("hex");
  const pasted = `moodlemobile://token=${Buffer.from(`${signature}:::${TOKEN}:::private`).toString("base64")}`;
  const cookie = (over: { c?: true } = {}) => `${svc.ATTEMPT_COOKIE}=${svc.sealAttempt({ u: NOA, p: PASSPORT, w: ROOT, s: "202601", e: Math.floor(Date.now() / 1000) + 600, ...over })}`;

  describe("the calendar only", () => {
    it("makes a new calendar link and never saves the key", async () => {
      delete s.env.MOODLE_KEY_SECRET; // nothing to lock
      s.createFeed.mockResolvedValue({ feed: { kind: "moodle" }, firstSync: { result: "ok", items: 6 } });
      const done = await svc.finishMoodleStatus(session, pasted, cookie({ c: true }), () => undefined);
      expect(done).toEqual({ feed: { kind: "moodle" }, calendarCreated: true, assignments: 6, submitted: 0 });
      expect(s.createFeed).toHaveBeenCalledTimes(1);
      const [user, input] = s.createFeed.mock.calls[0]!;
      expect([user, input.kind, input.semester]).toEqual([NOA, "moodle", "202601"]);
      expect(input.url).toContain("authtoken=export-token");
      expect(input.url).not.toContain(TOKEN);
      expect(s.saved).toEqual([]);
      expect(s.feed).toMatchObject(HEALTH); // submitted tracking wasn't touched
    });
    it("saves nothing when Moodle gives no link", async () => {
      s.moodle.mockImplementation(async (_r: URL, fields: Array<[string, string]>) => (fields.some(([, v]) => v === "core_webservice_get_site_info") ? { userid: 7 } : {}));
      await expect(svc.finishMoodleStatus(session, pasted, cookie({ c: true }), () => undefined)).rejects.toMatchObject({ code: "feed_unreachable" });
      expect(s.createFeed).not.toHaveBeenCalled();
      expect(s.saved).toEqual([]);
    });
    it("is part of the signed attempt, so finish can't be told otherwise", async () => {
      const set: string[] = [];
      await svc.startMoodleStatus(session, undefined, (c) => set.push(c), true);
      const value = /=([^;]+)/.exec(set[0]!)![1]!;
      expect(svc.openAttempt(decodeURIComponent(value), NOA)?.c).toBe(true);
    });
  });

  for (const again of [false, true]) {
    it(`saves only the locked key ${again ? "when connecting again" : "the first time"}`, async () => {
      s.hasFeed = again;
      s.vault = "";
      await svc.finishMoodleStatus(session, pasted, cookie(), () => undefined);
      expect(s.saved).toHaveLength(1);
      expect(s.saved[0]).toMatch(LOCKED);
      expect(openKey(NOA, s.saved[0]!)).toEqual({ plain: PLAIN, stale: false });
      expect(s.feed.display_mask).toBe("moodle26 · ••••cdcd");
    });
  }

  it("is refused before the sign-in when there is no secret, and saves nothing", async () => {
    await expect(svc.startMoodleStatus(session, undefined, () => undefined)).resolves.toMatchObject({ host: "moodle26.technion.ac.il" });
    delete s.env.MOODLE_KEY_SECRET;
    await expect(svc.startMoodleStatus(session, undefined, () => undefined)).rejects.toMatchObject({ code: "maintenance" });
    await expect(svc.finishMoodleStatus(session, pasted, cookie(), () => undefined)).rejects.toMatchObject({ code: "maintenance" });
    expect(s.saved).toEqual([]);
    expect(s.moodle).not.toHaveBeenCalled();
  });
});
