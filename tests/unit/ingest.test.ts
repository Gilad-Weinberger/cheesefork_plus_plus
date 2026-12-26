import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderTemplate } from "@/dev/fixture-server/render";
import { parseCheeseForkEvents, splitSummary } from "@/server/ingest/cheesefork";
import { checkFeedUrl, maskFeedUrl } from "@/server/ingest/feed-url";
import { isBlockedAddress } from "@/server/ingest/fetcher";
import { type IcsEvent, IcsParseError, looksLikeHtml, parseIcs, unescapeText, unfold } from "@/server/ingest/ics";
import { descriptionToHtml, moodleEventUrl, parseMoodleEvents, titleDeadline, titleStem } from "@/server/ingest/moodle";
import { backoffMinutes, jitter } from "@/server/ingest/run";

const FIX = path.resolve(__dirname, "../fixtures/ics");
const NOW = new Date("2026-12-16T10:00:00Z"); // Wednesday, 12:00 in Jerusalem
const load = (name: string) => renderTemplate(readFileSync(path.join(FIX, name), "utf8"), NOW);
const WINDOW = { from: new Date("2026-10-28T00:00:00Z"), to: new Date("2027-03-23T23:59:59Z") };

describe("ics basics", () => {
  it("unfolds continuation lines and unescapes text", () => {
    expect(unfold("A:one\r\n two\r\n\tthree\r\nB:x")).toEqual(["A:onetwothree", "B:x"]);
    expect(unescapeText("a\\, b\\; c\\n d\\\\")).toBe("a, b; c\n d\\");
  });

  it("rejects non-calendars and recognizes login pages", () => {
    expect(() => parseIcs("<html></html>")).toThrow(IcsParseError);
    expect(looksLikeHtml(readFileSync(path.join(FIX, "login-page.html"), "utf8"))).toBe(true);
    expect(parseIcs(readFileSync(path.join(FIX, "empty.ics"), "utf8"))).toEqual([]);
  });

  it("reads UTC, TZID and floating times as the same instant in Jerusalem", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT", "UID:a", "DTSTART:20261220T215900Z", "END:VEVENT",
      "BEGIN:VEVENT", "UID:b", "DTSTART;TZID=Asia/Jerusalem:20261220T235900", "END:VEVENT",
      "BEGIN:VEVENT", "UID:c", "DTSTART:20261220T235900", "END:VEVENT",
      "BEGIN:VEVENT", "UID:d", 'DTSTART;TZID="Israel Standard Time":20261220T235900', "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const times = parseIcs(ics).map((e) => e.start.toISOString());
    expect(new Set(times)).toEqual(new Set(["2026-12-20T21:59:00.000Z"]));
  });

  it("keeps the local hour across the DST change when expanding weekly rules", () => {
    const ics = [
      "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:w",
      "DTSTART;TZID=Asia/Jerusalem:20270318T103000", "DTEND;TZID=Asia/Jerusalem:20270318T123000",
      "RRULE:FREQ=WEEKLY;COUNT=3", "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const occ = parseIcs(ics, { from: new Date("2027-03-01Z"), to: new Date("2027-04-30Z") });
    // Israel moves to summer time on Friday 2027-03-26: 08:30Z before, 07:30Z after.
    expect(occ.map((e) => e.start.toISOString())).toEqual([
      "2027-03-18T08:30:00.000Z",
      "2027-03-25T08:30:00.000Z",
      "2027-04-01T07:30:00.000Z",
    ]);
    expect(occ.every((e) => e.end.getTime() - e.start.getTime() === 2 * 3600_000)).toBe(true);
  });
});

describe("moodle deadlines written in titles", () => {
  const ev = (uid: string, summary: string, start: string): IcsEvent => ({
    uid: `${uid}@moodle26.technion.ac.il`,
    summary,
    description: null,
    location: null,
    categories: ["114071 פיסיקה 1מ"],
    url: null,
    start: new Date(start),
    end: new Date(start),
    allDay: false,
    recurrenceStart: new Date(start),
    isRecurring: false,
    raw: {},
  });
  const OPENS = "2026-12-17T11:00:00.000Z";

  it("reads a Hebrew 'opens' prefix", () => {
    expect(titleStem("נפתח ב תרגיל בית 8 - תנע קווי (עד 31/12)")).toEqual({ stem: "תרגיל בית 8 - תנע קווי (עד 31/12)", kind: "opens" });
    expect(titleStem("נפתח: Quiz 2").kind).toBe("opens");
    expect(titleStem("תרגיל בית 8 נפתח").kind).toBe("opens");
    expect(titleStem("נפתחים בהצלחה").kind).toBe("due");
  });

  it("reads a Hebrew 'due' prefix", () => {
    expect(titleStem("תאריך הגשה תרגיל בית 8 - תנע קווי (עד 31/12)")).toEqual({ stem: "תרגיל בית 8 - תנע קווי (עד 31/12)", kind: "due" });
    expect(titleStem("יש להגיש את 'תרגיל 5'")).toEqual({ stem: "תרגיל 5", kind: "due" });
    expect(titleStem("תאריך הגשה: דף הגשה")).toEqual({ stem: "דף הגשה", kind: "due" });
    expect(titleStem("תאריך הגשה").stem).toBe("תאריך הגשה");
    expect(titleStem("הגשת תרגיל בית 3")).toEqual({ stem: "הגשת תרגיל בית 3", kind: "due" });
  });

  it("pairs prefixed 'opens' and 'due' events into one item", () => {
    const { items } = parseMoodleEvents([
      ev("3470", "נפתח ב תרגיל בית 8 - תנע קווי (עד 31/12)", OPENS),
      ev("3501", "תאריך הגשה תרגיל בית 8 - תנע קווי (עד 31/12)", "2026-12-31T21:59:00.000Z"),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ external_id: "3501", title: "תרגיל בית 8 - תנע קווי (עד 31/12)", opens_at: OPENS, due_at: "2026-12-31T21:59:00.000Z" });
  });

  it("parses the deadline, rolling the year forward when needed", () => {
    expect(titleDeadline("HW 8 (עד 31/12)", new Date(OPENS))?.toISOString()).toBe("2026-12-31T21:59:00.000Z");
    expect(titleDeadline("HW 9 עד ה-5.1", new Date(OPENS))?.toISOString()).toBe("2027-01-05T21:59:00.000Z");
    expect(titleDeadline("HW 9 until 5/1/27", new Date(OPENS))?.toISOString()).toBe("2027-01-05T21:59:00.000Z");
    expect(titleDeadline("HW (עד 31/2)", new Date(OPENS))).toBeNull();
    expect(titleDeadline("HW 8", new Date(OPENS))).toBeNull();
    expect(titleDeadline("עדכון 3/4", new Date(OPENS))).toBeNull();
  });

  it("turns an unpaired 'opens' event with a dated title into an item", () => {
    const { items } = parseMoodleEvents([
      ev("1", "נפתח ב תרגיל בית 8 - תנע קווי ומרכז מסה (עד 31/12)", OPENS),
      ev("2", "נפתח ב תרגיל בית 9", OPENS),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      external_id: "1",
      title: "תרגיל בית 8 - תנע קווי ומרכז מסה (עד 31/12)",
      opens_at: OPENS,
      due_at: "2026-12-31T21:59:00.000Z",
    });
  });

  it("still pairs a prefixed 'opens' event with its due twin", () => {
    const { items } = parseMoodleEvents([ev("1", "נפתח ב Quiz 4", OPENS), ev("2", "Quiz 4 closes", "2026-12-20T18:00:00.000Z")]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ external_id: "2", title: "Quiz 4", opens_at: OPENS, due_at: "2026-12-20T18:00:00.000Z" });
  });
});

describe("moodle mapping", () => {
  const events = parseIcs(load("moodle-noa.ics.tmpl"), WINDOW);
  const { items, skippedNoCourse, courses } = parseMoodleEvents(events);
  const byId = Object.fromEntries(items.map((i) => [i.external_id, i]));

  it("skips events without a course and pairs opens with closes", () => {
    expect(skippedNoCourse).toBe(1);
    expect(items.map((i) => i.external_id).sort()).toEqual(["900101", "900103", "900104", "900105", "900106"]);
    expect(byId["900103"]!.title).toBe("Quiz 3");
    expect(byId["900103"]!.opens_at).toBe("2026-12-17T06:00:00.000Z");
    expect(byId["900103"]!.due_at).toBe("2026-12-18T18:00:00.000Z");
  });

  it("links each item to its event on the Moodle calendar", () => {
    const due = Math.floor(Date.parse(byId["900103"]!.due_at) / 1000);
    expect(byId["900103"]!.url).toBe(`https://moodle26.technion.ac.il/calendar/view.php?view=day&time=${due}#event_900103`);
    expect(moodleEventUrl("cf-990114-lecture-10", new Date())).toBeNull();
    expect(moodleEventUrl("12@evil.example.com", new Date())).toBeNull();
  });

  it("strips English and Hebrew suffixes and quotes from titles", () => {
    expect(byId["900101"]!.title).toBe("תרגיל בית 2");
    expect(byId["900105"]!.title).toBe("Wet HW 1");
    expect(byId["900106"]!.title).toBe("תרגיל 4");
    expect(titleStem("Quiz 3 opens")).toEqual({ stem: "Quiz 3", kind: "opens" });
  });

  it("normalizes 8-digit course numbers, detects WeBWorK, keeps course names", () => {
    expect(byId["900104"]!.course_number).toBe("990166");
    expect(byId["900104"]!.source).toBe("webwork");
    expect(courses.get("990114")).toBe("בדיקה: מבוא למדעי המחשב");
    expect(byId["900101"]!.due_at).toBe("2026-12-19T21:59:00.000Z");
  });

  it("escapes descriptions and links URLs, keeping folded text intact", () => {
    const html = byId["900101"]!.description_html!;
    expect(html).toContain('<a href="https://moodle26.technion.ac.il/mod/assign/view.php?id=1,"');
    expect(descriptionToHtml("<script>alert(1)</script>")).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  });
});

describe("cheesefork mapping", () => {
  const items = parseCheeseForkEvents(parseIcs(load("cheesefork.ics.tmpl"), WINDOW));

  it("expands weekly lessons, honors EXDATE and marks exams", () => {
    const lectures = items.filter((i) => i.uid === "cf-990114-lecture-10");
    expect(lectures).toHaveLength(13);
    const exam = items.find((i) => i.uid === "cf-990114-exam-a")!;
    expect(exam.kind).toBe("exam");
    expect(exam.course_name).toBe("בדיקה: מבוא למדעי המחשב");
    expect(items.find((i) => i.uid === "cf-holiday")!.all_day).toBe(true);
  });

  it("recognizes exam titles in Hebrew and English", () => {
    const kind = (summary: string) => parseCheeseForkEvents([{ ...parseIcs(load("cheesefork.ics.tmpl"), WINDOW)[0]!, summary }])[0]!.kind;
    for (const s of ["מועד א' - אלגברה", "בוחן מועד א' - אלגברה", "בוחן", "מבחן - אלגברה", "Quiz 1 - Algebra"]) expect(kind(s)).toBe("exam");
    for (const s of ["הרצאה 10 - אלגברה", "מועדון - אלגברה", "Example - Algebra"]) expect(kind(s)).toBe("lesson");
  });

  it("splits the summary into label and course name", () => {
    expect(splitSummary("הרצאה 10 - מבוא למדעי המחשב מ'")).toEqual({ prefix: "הרצאה 10", name: "מבוא למדעי המחשב מ'" });
  });
});

describe("feed URLs and SSRF guard", () => {
  const allow = { moodle: ["^moodle\\d{2}\\.technion\\.ac\\.il$"], cheesefork: ["^files\\.cheesefork\\.cf$"], ics: [] };
  const moodle = "https://moodle26.technion.ac.il/calendar/export_execute.php?userid=12345&authtoken=abcdef0123a91f&preset_what=all&preset_time=recentupcoming";

  it("accepts a Moodle export link and masks it", () => {
    const r = checkFeedUrl("moodle", moodle, allow, { allowDevFixtures: false });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.mask).toBe("moodle26 · user 12345 · ••••a91f");
  });

  it("reads every recent and upcoming event, whatever was picked on Moodle's form", () => {
    for (const raw of [
      moodle.replace("preset_what=all&preset_time=recentupcoming", "preset_what=groups&preset_time=weeknow"),
      "https://moodle26.technion.ac.il/calendar/export_execute.php?userid=12345&authtoken=abcdef0123a91f",
    ]) {
      const r = checkFeedUrl("moodle", raw, allow, { allowDevFixtures: false });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.value.url.searchParams.get("preset_what")).toBe("all");
      expect(r.value.url.searchParams.get("preset_time")).toBe("recentupcoming");
      expect(r.value.mask).toBe("moodle26 · user 12345 · ••••a91f");
    }
  });

  it("refuses other hosts, http, credentials and missing tokens", () => {
    expect(checkFeedUrl("moodle", moodle.replace("moodle26.technion", "evil"), allow, { allowDevFixtures: false })).toEqual({ ok: false, error: "host_not_allowed" });
    expect(checkFeedUrl("moodle", moodle.replace("https", "http"), allow, { allowDevFixtures: false })).toEqual({ ok: false, error: "invalid_feed_url" });
    expect(checkFeedUrl("ics", "https://u:p@example.com/a.ics", allow, { allowDevFixtures: false })).toEqual({ ok: false, error: "invalid_feed_url" });
    expect(checkFeedUrl("moodle", "https://moodle26.technion.ac.il/calendar/export_execute.php", allow, { allowDevFixtures: false }).ok).toBe(false);
    expect(checkFeedUrl("moodle", "http://localhost:4010/moodle-noa.ics", allow, { allowDevFixtures: false }).ok).toBe(false);
    expect(checkFeedUrl("moodle", "http://localhost:4010/moodle-noa.ics", allow, { allowDevFixtures: true }).ok).toBe(true);
  });

  it("reads webcal:// as https", () => {
    expect(checkFeedUrl("ics", "webcal://example.com/cal.ics", allow, { allowDevFixtures: false }).ok).toBe(true);
    expect(maskFeedUrl("cheesefork", new URL("https://files.cheesefork.cf/abcd1234.ics"))).toBe("files · ••••4ics");
  });

  it("blocks private, loopback, link-local and mapped addresses", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "not-an-ip"]) {
      expect(isBlockedAddress(a), a).toBe(true);
    }
    for (const a of ["132.68.1.1", "8.8.8.8", "2606:4700::1111"]) expect(isBlockedAddress(a), a).toBe(false);
  });
});

describe("scheduling", () => {
  it("backs off exponentially up to two hours and jitters ±20%", () => {
    expect([1, 2, 3, 6, 7, 10].map((n) => backoffMinutes(n, "upstream"))).toEqual([2, 4, 8, 64, 120, 120]);
    expect(jitter(60, 0)).toBe(48);
    expect(jitter(60, 1)).toBe(72);
  });
  it("keeps trying every 15 minutes a site it couldn't reach", () => {
    expect([1, 2, 3, 4, 10].map((n) => backoffMinutes(n, "network"))).toEqual([2, 4, 8, 15, 15]);
  });
});
