/**
 * Generates docs/API.md from the shared Zod contracts (`npm run docs:api`).
 * The route table below is the source of truth for the doc; keep it in step
 * with app/api/v1/** when adding a route.
 */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import * as courses from "../shared/contracts/courses";
import * as feeds from "../shared/contracts/feeds";
import * as moodleStatus from "../shared/contracts/moodle-status";
import * as me from "../shared/contracts/me";
import * as p from "../shared/contracts/planning";
import * as semesters from "../shared/contracts/semesters";

type Route = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  query?: z.ZodType;
  body?: z.ZodType;
  response?: z.ZodType | string;
  notes?: string;
};

const item = (kind: "assignments" | "tasks"): Route[] => [
  { method: "GET", path: `/api/v1/${kind}/{id}`, summary: "Item detail: description, versions, blocks, pulse", response: p.ItemDetailSchema, notes: "Sends an `ETag` (the state version). 404 if not enrolled or not yours." },
  { method: "PATCH", path: `/api/v1/${kind}/{id}/state`, summary: "Status, progress, personal estimate", body: p.PatchStateBody, response: p.StateResultSchema, notes: "Requires `If-Match`. 409 on a stale version. Coupling rules apply on the server; the response says what was coupled." },
  { method: "GET", path: `/api/v1/${kind}/{id}/notes`, summary: "My notes (Tiptap JSON)", response: p.NotesSchema },
  { method: "PUT", path: `/api/v1/${kind}/{id}/notes`, summary: "Save my notes", body: p.PutNotesBody, response: p.NotesSchema, notes: "Requires `If-Match`. At most 200 KB; node/mark/attribute allow-list; links must be http(s) or mailto." },
  { method: "GET", path: `/api/v1/${kind}/{id}/suggested-slots`, summary: "The 3 nearest free slots before the deadline", response: p.SuggestedSlotsSchema },
];

const ROUTES: Record<string, Route[]> = {
  Profile: [
    { method: "GET", path: "/api/v1/me", summary: "My profile and preferences", response: me.MeSchema },
    { method: "PATCH", path: "/api/v1/me", summary: "Update locale, theme, semester, prefs", body: me.PatchMeBody, response: me.MeSchema, notes: "Also sets the `NEXT_LOCALE` cookie." },
    { method: "DELETE", path: "/api/v1/me", summary: "Delete my account now", body: me.DeleteMeBody, notes: "Hard delete (cascades); clears the session cookies. Returns 204." },
    { method: "GET", path: "/api/v1/me/export", summary: "Download my data", response: "application/zip: JSON files + calendar.ics + README" },
    { method: "GET", path: "/api/v1/semesters", summary: "Semesters with the current one marked", response: semesters.SemestersResponse },
  ],
  Feeds: [
    { method: "GET", path: "/api/v1/feeds", summary: "My connected calendars (masked)", response: z.array(feeds.FeedSchema) },
    { method: "POST", path: "/api/v1/feeds/validate", summary: "Preview a feed URL; stores nothing (≤ 5 s)", body: feeds.FeedBody, response: feeds.FeedPreviewSchema, notes: "Errors: `host_not_allowed`, `feed_auth_failed`, `feed_not_ics`, `feed_unreachable`." },
    { method: "POST", path: "/api/v1/feeds", summary: "Connect a feed (or replace the secret of the same kind + semester) and sync once", body: feeds.FeedBody, response: feeds.CreatedFeedSchema, notes: "Idempotency-Key supported. At most 12 feeds." },
    { method: "POST", path: "/api/v1/feeds/{id}/refresh", summary: "Sync now", response: feeds.FeedSchema },
    { method: "DELETE", path: "/api/v1/feeds/{id}", summary: "Disconnect; destroys the stored secret", notes: "Returns 204." },
    { method: "POST", path: "/api/v1/moodle-status/start", summary: "Submitted tracking: a one-time Moodle sign-in address; sets a signed 10-minute attempt cookie", body: moodleStatus.MoodleStatusStartBody, response: moodleStatus.MoodleStatusStartSchema, notes: "Rate limit 10 / 10 min." },
    { method: "POST", path: "/api/v1/moodle-status/finish", summary: "Submitted tracking: connect from the pasted sign-in link; keeps only the token (Vault) and sets up the Moodle calendar if missing", body: moodleStatus.MoodleStatusFinishBody, response: moodleStatus.MoodleStatusFinishSchema, notes: "Errors: `moodle_attempt_expired`, `moodle_link_invalid`, `feed_auth_failed`, `feed_unreachable`. No Idempotency-Key (the body carries a secret). The attempt cookie is single use." },
  ],
  Courses: [
    { method: "GET", path: "/api/v1/courses", summary: "Catalog search (number prefix or name)", query: courses.CourseSearchQuery, response: z.array(courses.CourseSchema) },
    { method: "GET", path: "/api/v1/enrollments", summary: "My courses in a semester", query: courses.EnrollmentsQuery, response: z.array(courses.EnrollmentSchema) },
    { method: "PUT", path: "/api/v1/enrollments", summary: "Set my visible courses (unlisted ones are hidden, not deleted)", body: courses.PutEnrollmentsBody, response: z.array(courses.EnrollmentSchema) },
  ],
  Planning: [
    { method: "GET", path: "/api/v1/assignments", summary: "Sidebar items and Today's focus", query: p.ItemsQuery, response: p.ItemsResponse },
    { method: "GET", path: "/api/v1/calendar", summary: "Lessons, exams, deadlines and work blocks in a range (≤ 62 days)", query: p.CalendarQuery, response: p.CalendarResponse, notes: "`meta.partial` is true when a layer failed." },
    ...item("assignments"),
    { method: "POST", path: "/api/v1/assignments/{id}/keep-as-task", summary: "Copy a removed assignment into a personal task, with notes", response: p.ItemSchema, notes: "Idempotency-Key supported." },
    { method: "POST", path: "/api/v1/tasks", summary: "Create a personal task", body: p.CreateTaskBody, response: p.ItemSchema, notes: "Idempotency-Key supported." },
    { method: "PATCH", path: "/api/v1/tasks/{id}", summary: "Rename or re-date a task", body: p.PatchTaskBody, response: p.ItemSchema },
    { method: "DELETE", path: "/api/v1/tasks/{id}", summary: "Delete a task", notes: "Returns 204." },
    ...item("tasks"),
    { method: "POST", path: "/api/v1/work-blocks", summary: "Plan time for an assignment or task", body: p.CreateBlockBody, response: p.WorkBlockSchema, notes: "Snapped to 15 min; 15 min – 8 h. Idempotency-Key supported." },
    { method: "PATCH", path: "/api/v1/work-blocks/{id}", summary: "Move, resize, note, done", body: p.PatchBlockBody, response: p.WorkBlockSchema },
    { method: "DELETE", path: "/api/v1/work-blocks/{id}", summary: "Delete a block", notes: "Returns 204." },
  ],
};

const schema = (s: z.ZodType) => "```json\n" + JSON.stringify(z.toJSONSchema(s, { unrepresentable: "any", io: "input" }), null, 2) + "\n```";

const out: string[] = [
  "# API reference (`/api/v1`)",
  "",
  "Generated by `npm run docs:api` from `shared/contracts/*`. Do not edit by hand.",
  "",
  "## Conventions",
  "",
  "- Same-origin only. Every mutating request needs the header `X-CFPP: 1` and a same-origin `Origin` (CSRF).",
  "- Session: HttpOnly cookies set by `/api/auth/*`. 401 means sign in again.",
  '- Success: `{ "data": …, "meta": { "requestId": … } }`. Error: `{ "error": { "code", "message", "details"? }, "meta" }`.',
  "- Another user's resource is a 404, never a 403.",
  "- `Idempotency-Key` on creates: a replay returns the first response with `meta.replay = true`.",
  "- State and notes use optimistic concurrency: send the version as `If-Match`; a stale one gets 409.",
  "- Rate limits answer 429 with `Retry-After`.",
  "",
];
for (const [group, routes] of Object.entries(ROUTES)) {
  out.push(`## ${group}`, "", "| Method | Path | What |", "|---|---|---|");
  for (const r of routes) out.push(`| ${r.method} | \`${r.path}\` | ${r.summary} |`);
  out.push("");
  for (const r of routes) {
    out.push(`### ${r.method} \`${r.path}\``, "", r.summary + ".", "");
    if (r.notes) out.push(r.notes, "");
    if (r.query) out.push("Query:", "", schema(r.query), "");
    if (r.body) out.push("Body:", "", schema(r.body), "");
    if (typeof r.response === "string") out.push(`Response: ${r.response}`, "");
    else if (r.response) out.push("Response `data`:", "", schema(r.response), "");
  }
}
writeFileSync(new URL("../docs/API.md", import.meta.url), out.join("\n"));
console.log(`docs/API.md: ${Object.values(ROUTES).flat().length} routes`);
