/**
 * A fake Moodle for submitted tracking (dev + e2e only; fake 99xxxx courses, fake token).
 *
 *   GET  /admin/tool/mobile/launch.php?passport=…   the "blank page" a real sign-in ends on,
 *        showing the moodlemobile:// link as text (a real browser can't follow that scheme)
 *   POST /webservice/rest/server.php                answers the read-only functions the app calls
 *   GET  /calendar/export_execute.php               the student's calendar (moodle-noa)
 *
 * Event ids match the UIDs in tests/fixtures/ics/moodle-noa.ics.tmpl:
 *   900101 HW 2 (D+3) submitted · 900103 Quiz 3 (D+2) attempted · 900105 Wet HW 1 (D+10) pending
 *   900106 תרגיל 4 (D-2) submitted
 */
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const FIXTURE_WS_TOKEN = "c0ffee00".repeat(4);
const USER_ID = 4242;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (c: string) => {
      data += c;
      if (data.length > 100_000) req.destroy();
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

const json = (res: ServerResponse, body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));

function day(offset: number, h: number, m: number): number {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(h, m, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

function events() {
  return [
    { id: 900101, modulename: "assign", eventtype: "due", instance: 11, timestart: day(3, 23, 59), timesort: day(3, 23, 59) },
    { id: 900103, modulename: "quiz", eventtype: "close", instance: 31, timestart: day(2, 20, 0), timesort: day(2, 20, 0) },
    { id: 900104, modulename: "lti", eventtype: "due", instance: 41, timestart: day(6, 23, 0), timesort: day(6, 23, 0) },
    { id: 900105, modulename: "assign", eventtype: "due", instance: 51, timestart: day(10, 23, 59), timesort: day(10, 23, 59) },
    { id: 900106, modulename: "assign", eventtype: "due", instance: 61, timestart: day(-2, 23, 59), timesort: day(-2, 23, 59) },
  ];
}

/** Handles the fake Moodle paths; returns false for anything else. */
export async function handleMoodle(req: IncomingMessage, res: ServerResponse, url: URL, origin: string): Promise<number | false> {
  if (url.pathname === "/admin/tool/mobile/launch.php") {
    const passport = url.searchParams.get("passport") ?? "";
    const sig = createHash("md5").update(origin + passport).digest("hex");
    const link = `moodlemobile://token=${Buffer.from(`${sig}:::${FIXTURE_WS_TOKEN}:::fixtureprivatetoken`).toString("base64")}`;
    res
      .writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      .end(`<!doctype html><title>Fixture Moodle</title><p>Location: <code id="launch-link">${link}</code></p>`);
    return 200;
  }
  if (url.pathname === "/webservice/rest/server.php" && req.method === "POST") {
    const form = new URLSearchParams(await readBody(req));
    if (form.get("wstoken") !== FIXTURE_WS_TOKEN) {
      json(res, { exception: "moodle_exception", errorcode: "invalidtoken", message: "Invalid token - token not found" });
      return 200;
    }
    switch (form.get("wsfunction")) {
      case "core_webservice_get_site_info":
        json(res, { userid: USER_ID, sitename: "Fixture Moodle" });
        return 200;
      case "core_calendar_get_calendar_export_token":
        json(res, { token: ["fixture", "export"].join("-") });
        return 200;
      case "core_enrol_get_users_courses":
        json(res, [{ id: 114 }, { id: 31 }, { id: 124 }, { id: 141 }]);
        return 200;
      case "core_calendar_get_calendar_events":
        json(res, { events: events(), warnings: [] });
        return 200;
      case "core_calendar_get_action_events_by_timesort": {
        const pending = events().filter((e) => e.id === 900105);
        json(res, { events: pending, firstid: pending[0]?.id ?? 0, lastid: pending.at(-1)?.id ?? 0 });
        return 200;
      }
      case "mod_quiz_get_user_attempts":
        json(res, { attempts: form.get("quizid") === "31" ? [{ id: 1, state: "finished" }] : [], warnings: [] });
        return 200;
      default:
        json(res, { exception: "dml_missing_record_exception", errorcode: "invalidrecord", message: "Can't find data record in database table external_functions." });
        return 200;
    }
  }
  return false;
}
