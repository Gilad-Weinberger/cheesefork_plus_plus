import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { classifySubmissions, statusIntervalMinutes, type MoodleCalendarEvent } from "@/shared/domain/moodle-status";

vi.mock("@/server/env", () => ({
  appOrigin: () => "http://localhost:3000",
  isDev: () => true,
  env: () => ({ SUPABASE_SECRET_KEY: "unit-test-only-".padEnd(40, "x") }),
}));
vi.mock("@/server/db/admin", () => ({ adminDb: () => { throw new Error("no db in unit tests"); } }));

const ws = await import("@/server/ingest/moodle-ws");
const { redactString } = await import("@/server/observability/logger");
const svc = await import("@/server/services/moodle-status.service");
const { AppError } = await import("@/server/http/errors");

const ROOT = "https://moodle26.technion.ac.il";
// Fake values, built in code so secret scanners don't mistake them for real keys.
const PASSPORT = "ab".repeat(16);
const TOKEN = "cd".repeat(16); // 32 hex characters, near-zero entropy
const sig = (root: string, passport: string) => createHash("md5").update(root + passport).digest("hex");
const link = (s: string, rest = `${TOKEN}:::privatetokenvalue`) => `moodlemobile://token=${Buffer.from(`${s}:::${rest}`).toString("base64")}`;

describe("parseLaunchLink", () => {
  it("reads the token from a bare link and drops the private token", () => {
    const token = ws.parseLaunchLink(link(sig(ROOT, PASSPORT)), ROOT, PASSPORT);
    expect(token).toBe(TOKEN);
    expect(token).not.toContain("privatetoken");
  });

  it("finds the link inside all the copied response headers", () => {
    const headers = [
      "HTTP/1.1 303 See Other",
      "set-cookie: MoodleSession=abcdef1234567890; path=/; secure",
      `location: ${link(sig(ROOT, PASSPORT))}`,
      "content-type: text/html",
    ].join("\n");
    expect(ws.parseLaunchLink(headers, ROOT, PASSPORT)).toBe(TOKEN);
  });

  it("refuses a link made for another sign-in attempt or another site", () => {
    expect(() => ws.parseLaunchLink(link(sig(ROOT, "other")), ROOT, PASSPORT)).toThrow(expect.objectContaining({ code: "wrong_attempt" }));
    expect(() => ws.parseLaunchLink(link(sig("https://evil.example", PASSPORT)), ROOT, PASSPORT)).toThrow(expect.objectContaining({ code: "wrong_attempt" }));
  });

  it("refuses text with no link and a link with no token", () => {
    expect(() => ws.parseLaunchLink("hello there, nothing here", ROOT, PASSPORT)).toThrow(expect.objectContaining({ code: "not_a_link" }));
    expect(() => ws.parseLaunchLink(link(sig(ROOT, PASSPORT), "not-a-token"), ROOT, PASSPORT)).toThrow(expect.objectContaining({ code: "no_token" }));
  });

  it("never puts the input into its errors", () => {
    const pasted = `MoodleSession=secretcookie ${link(sig(ROOT, "other"))}`;
    try {
      ws.parseLaunchLink(pasted, ROOT, PASSPORT);
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("secretcookie");
      expect(String((e as Error).message)).not.toContain(TOKEN);
    }
  });
});

describe("web-service guard rails", () => {
  it("refuses any function outside the read-only allow-list", async () => {
    const ctx = { wwwroot: new URL(ROOT), token: TOKEN, allowList: {}, allowDevFixtures: false };
    await expect(ws.wsCall(ctx, "core_user_update_users")).rejects.toThrow(/allow-list/);
    await expect(ws.wsCall(ctx, "mod_assign_save_submission")).rejects.toThrow(/allow-list/);
    for (const fn of ws.READ_ONLY_FUNCTIONS) expect(fn).toMatch(/_get_/);
  });

  it("stores the token as a parseable endpoint and masks it", () => {
    const secret = ws.wsSecret(ROOT, TOKEN);
    expect(ws.parseWsSecret(secret)).toEqual({ wwwroot: new URL(ROOT), token: TOKEN });
    expect(ws.maskWs(new URL(ROOT), TOKEN)).toBe("moodle26 · ••••cdcd");
  });

  it("encodes nested params Moodle's way", () => {
    expect(ws.flattenParams({ events: { courseids: [3, 4] }, options: { userevents: false } })).toEqual([
      ["events[courseids][0]", "3"],
      ["events[courseids][1]", "4"],
      ["options[userevents]", "0"],
    ]);
  });
});

describe("classifySubmissions", () => {
  const now = 1_800_000_000;
  const ev = (id: number, modulename: string, eventtype: string, dueIn: number, instance = id): MoodleCalendarEvent => ({ id, modulename, eventtype, instance, timesort: now + dueIn });

  it("an assignment that left the timeline is submitted, one still in it is pending", () => {
    const c = classifySubmissions([ev(1, "assign", "due", 3600), ev(2, "assign", "due", 7200), ev(3, "forum", "due", 100)], new Set([2]), now);
    expect(c.submitted).toEqual(["1"]);
    expect(c.pending).toEqual(["2"]);
    expect(c.untrusted).toBe(false);
  });

  it("a quiz that left the timeline needs an attempts check", () => {
    const c = classifySubmissions([ev(5, "quiz", "close", -3600, 77), ev(6, "assign", "due", 3600)], new Set([6]), now);
    expect(c.quizChecks).toEqual([{ eventId: "5", quizId: 77 }]);
    expect(c.submitted).toEqual([]);
  });

  it("distrusts an empty timeline while several assignments are ahead (a teacher's view)", () => {
    const c = classifySubmissions([ev(1, "assign", "due", 10), ev(2, "assign", "due", 20), ev(3, "assign", "due", 30)], new Set(), now);
    expect(c.untrusted).toBe(true);
    expect(c.submitted).toEqual([]);
  });

  it("polls faster when something open is due within a day", () => {
    expect(statusIntervalMinutes([now + 3600], now)).toBe(10);
    expect(statusIntervalMinutes([now + 3 * 86400, now - 10], now)).toBe(30);
  });
});

describe("logger redaction of a pasted sign-in", () => {
  it("removes the token, the web-service token and Moodle session cookies", () => {
    const pasted = `set-cookie: MoodleSession=abc123; MoodleSessionTest=xyz\nlocation: ${link(sig(ROOT, PASSPORT))}\n${ROOT}/webservice/rest/server.php?wstoken=${TOKEN}&sesskey=k3y`;
    const out = redactString(pasted);
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("xyz");
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain("k3y");
    expect(out).not.toMatch(/token=[A-Za-z0-9+/]{8,}/);
  });
});

describe("sign-in attempt cookie", () => {
  const user = "11111111-1111-4111-8111-111111111111";
  const attempt = { u: user, p: PASSPORT, w: ROOT, s: "202601", e: Math.floor(Date.now() / 1000) + 600 };

  it("opens only for the same user, unexpired and untampered", () => {
    const sealed = svc.sealAttempt(attempt);
    expect(svc.openAttempt(sealed, user)).toEqual(attempt);
    expect(svc.openAttempt(sealed, "22222222-2222-4222-8222-222222222222")).toBeNull();
    expect(svc.openAttempt(sealed, user, attempt.e + 1)).toBeNull();
    const [payload, mac] = sealed.split(".");
    const forged = Buffer.from(JSON.stringify({ ...attempt, w: "https://evil.example" })).toString("base64url");
    expect(svc.openAttempt(`${forged}.${mac}`, user)).toBeNull();
    expect(svc.openAttempt(`${payload}.x${mac!.slice(1)}`, user)).toBeNull();
    expect(svc.openAttempt(undefined, user)).toBeNull();
  });

  it("finish clears the cookie, and a bad paste gets an error that never echoes it", async () => {
    const cookies: string[] = [];
    const sealed = svc.sealAttempt(attempt);
    const pasted = `MoodleSession=secretcookie ${link(sig(ROOT, "someone-else"))}`;
    const session = { userId: user, db: {} } as never;
    const err = await svc.finishMoodleStatus(session, pasted, `${svc.ATTEMPT_COOKIE}=${encodeURIComponent(sealed)}`, (c) => cookies.push(c)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as InstanceType<typeof AppError>).code).toBe("moodle_link_invalid");
    expect(JSON.stringify({ m: (err as Error).message, d: (err as InstanceType<typeof AppError>).details })).not.toContain("secretcookie");
    expect(cookies[0]).toMatch(new RegExp(`^${svc.ATTEMPT_COOKIE}=;.*Max-Age=0`));
    expect(cookies[0]).toContain(`Path=${svc.ATTEMPT_PATH}`);
  });

  it("finish without a valid attempt says the attempt expired", async () => {
    const session = { userId: user, db: {} } as never;
    const err = await svc.finishMoodleStatus(session, link(sig(ROOT, PASSPORT)), null, () => {}).catch((e: unknown) => e);
    expect((err as InstanceType<typeof AppError>).code).toBe("moodle_attempt_expired");
  });
});
