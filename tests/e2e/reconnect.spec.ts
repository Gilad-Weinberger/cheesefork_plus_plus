import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Reconnect in Settings → Plugins, and what a site we can't reach looks like, as dev user john. The
 * extension and every answer about connections are faked in the browser: nothing is opened or saved.
 */
const m = (l: string) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8"));
const EXTENSION = "ilidipjekbndnjeodfdabdailikhdlhf";
const LINKS: Record<string, string> = { capture: "moodlemobile://token=ZmFrZQ==", cheesefork: "https://files.cheesefork.cf/u/202601.ics", grpp: "https://grades.cs.technion.ac.il/cal/u/p" };

async function setup(page: Page, o: { locale: string; feeds: Array<Record<string, unknown>>; extension?: "works" | "closed" }) {
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  if (o.extension) {
    await page.addInitScript(
      ({ id, links, mode }) => {
        const w = window as unknown as { chrome: unknown; asked: string[] };
        w.asked = [];
        const answer = (msg: { type: string; attemptId?: string }) => {
          if (msg.type === "ping") return { ok: true, version: "0.10.0" };
          if (msg.type.endsWith(".start")) {
            w.asked.push(msg.type);
            return { ok: true, attemptId: msg.type.split(".")[0] };
          }
          return mode === "closed" ? { ok: true, state: "closed" } : { ok: true, state: "link", link: links[msg.attemptId!] };
        };
        const runtime = { sendMessage: (to: string, msg: { type: string }, cb: (r: unknown) => void) => setTimeout(() => cb(to === id ? answer(msg) : undefined), 0) };
        Object.defineProperty(window, "chrome", { value: { runtime }, configurable: true });
      },
      { id: EXTENSION, links: LINKS, mode: o.extension },
    );
  }
  await page.goto("/api/auth/dev-login?as=john");
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: o.locale, url: new URL(page.url()).origin }]);
  const semester = (await (await page.request.get("/api/v1/semesters")).json()).data.current as string;
  const base = { semester, mask: "masked", host: "example.org", lastOkAt: new Date(Date.now() - 3600_000).toISOString(), lastPolledAt: null, lastErrorClass: null, nextPollAt: new Date().toISOString(), createdAt: "2026-12-01T00:00:00.000Z" };
  const feeds = o.feeds.map((f, i) => ({ ...base, id: `00000000-0000-4000-8000-00000000000${i}`, ...f }));
  const data = (d: unknown, status = 200) => ({ status, json: { data: d, meta: { requestId: "e2e" } } });
  await page.route("**/api/v1/feeds", (r) => {
    if (r.request().method() === "GET") return r.fulfill(data(feeds));
    const body = r.request().postDataJSON();
    sent.push({ path: "feeds", body });
    return r.fulfill(data({ feed: { ...feeds[0], kind: body.kind, status: "ok" }, firstSync: { result: "ok", items: 1 } }, 201));
  });
  await page.route("**/api/v1/moodle-status/*", (r) => {
    const path = r.request().url().split("/").pop()!;
    sent.push({ path, body: r.request().postDataJSON() });
    return r.fulfill(path === "start" ? data({ launchUrl: "https://moodle26.technion.ac.il/x", host: "moodle26.technion.ac.il" }) : data({ feed: { ...feeds[0], status: "ok" }, calendarCreated: true, assignments: 1, submitted: 0 }, 201));
  });
  return { sent, asked: () => page.evaluate(() => (window as unknown as { asked: string[] }).asked) };
}
const reconnect = (page: Page, l: string) => page.locator("#plugins").getByRole("button", { name: m(l).settings.reconnect, exact: true }).click();
const broken = (kind: string) => ({ kind, status: "broken", lastErrorClass: "auth" });

test.beforeEach(() => test.slow()); // the database is far away

for (const c of [
  { plugin: "moodle", kind: "moodle", asked: "capture.start", locale: "he" },
  { plugin: "moodle", kind: "moodle_ws", asked: "capture.start", locale: "en" },
  { plugin: "cheesefork", kind: "cheesefork", asked: "cheesefork.start", locale: "he" },
  { plugin: "grpp", kind: "grpp", asked: "grpp.start", locale: "en" },
]) {
  test(`with the extension, one click reconnects ${c.kind}`, async ({ page }) => {
    const s = await setup(page, { locale: c.locale, feeds: [broken(c.kind)], extension: "works" });
    await page.goto(`/app/settings#plugins/${c.plugin}`);
    await expect(page.locator("#plugins-title")).toBeVisible();
    expect(await s.asked()).toEqual([]); // nothing opens before the click
    await reconnect(page, c.locale);
    const last = c.plugin === "moodle" ? "finish" : "feeds";
    await expect.poll(() => s.sent.map((x) => x.path), { timeout: 15_000 }).toContain(last);
    expect(await s.asked()).toEqual([c.asked]);
    if (c.plugin === "moodle") expect(s.sent[0]!.body.calendarOnly ?? false).toBe(c.kind === "moodle");
    else expect(s.sent[0]!.body).toMatchObject({ kind: c.kind, url: LINKS[c.kind] });
    await expect(page.locator("#plugins textarea, #plugins input[inputmode=url]")).toHaveCount(0);
  });

  test(`${c.kind}: when the automatic way fails, by hand is one click away`, async ({ page }) => {
    await setup(page, { locale: c.locale, feeds: [broken(c.kind)], extension: "closed" });
    await page.goto(`/app/settings#plugins/${c.plugin}`);
    await reconnect(page, c.locale);
    await expect(page.locator("#plugins [role=alert]").first()).toBeVisible({ timeout: 15_000 });
    const auto = m(c.locale).onboarding.moodle.auto;
    await expect(page.locator("#plugins").getByRole("button", { name: auto.retry })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).include("#plugins").analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    await page.locator("#plugins").getByRole("button", { name: auto.manual }).click();
    await expect(page.locator("#plugins textarea, #plugins input[inputmode=url]").first()).toBeVisible();
  });

  test(`${c.kind}: without the extension, Reconnect shows the form`, async ({ page }) => {
    const s = await setup(page, { locale: c.locale, feeds: [broken(c.kind)] });
    await page.goto(`/app/settings#plugins/${c.plugin}`);
    await reconnect(page, c.locale);
    await expect(page.locator("#plugins textarea, #plugins input[inputmode=url]").first()).toBeVisible({ timeout: 15_000 });
    expect(s.sent.filter((x) => x.path !== "start")).toEqual([]);
  });
}

for (const locale of ["he", "en"]) {
  test(`a site we can't reach isn't shown as a broken connection (${locale})`, async ({ page }, info) => {
    const down = { kind: "moodle", status: "degraded", lastErrorClass: "network" };
    await setup(page, { locale, feeds: [down] });
    await page.goto("/app/settings#plugins/moodle");
    const t = m(locale);
    await expect(page.getByText(t.settings.waitingNote)).toBeVisible();
    await expect(page.locator("#plugins").getByRole("button", { name: t.settings.syncNow })).toBeVisible();
    await page.screenshot({ path: info.outputPath("waiting.png") });
    await page.goto("/app");
    await expect(page.getByRole("button", { name: t.sidebar.refreshSources })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(t.sidebar.feedDegraded)).toHaveCount(0);
  });
}

test("after a day without a sync the sidebar does say so", async ({ page }) => {
  await setup(page, { locale: "en", feeds: [{ kind: "moodle", status: "degraded", lastErrorClass: "network", lastOkAt: new Date(Date.now() - 25 * 3600_000).toISOString() }] });
  await page.goto("/app");
  await expect(page.getByText(m("en").sidebar.feedDegraded)).toBeVisible({ timeout: 20_000 });
});
