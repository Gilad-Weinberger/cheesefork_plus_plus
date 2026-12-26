/**
 * Generates docs/API.md from the shared Zod contracts (`npm run docs:api`).
 * The route table below is the source of truth for the doc; keep it in step
 * with app/api/v1/** when adding a route.
 */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import * as analytics from "../shared/contracts/analytics";
import * as courses from "../shared/contracts/courses";
import * as feedback from "../shared/contracts/feedback";
import * as feeds from "../shared/contracts/feeds";
import * as gradescope from "../shared/contracts/gradescope";
import * as homework from "../shared/contracts/moodle-homework";
import * as moodleStatus from "../shared/contracts/moodle-status";
import * as me from "../shared/contracts/me";
import * as notifications from "../shared/contracts/notifications";
import * as oauth from "../shared/contracts/oauth";
import * as p from "../shared/contracts/planning";
import * as semesters from "../shared/contracts/semesters";
import * as webwork from "../shared/contracts/webwork";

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
  "Usage statistics": [
    { method: "POST", path: "/api/v1/events", summary: "Count a page view or an opened side panel, by name only", body: analytics.AnalyticsEventBody, notes: "Does nothing for a student who turned usage statistics off. Returns 204. See docs/analytics.md." },
  ],
  Feeds: [
    { method: "GET", path: "/api/v1/feeds", summary: "My connected calendars (masked)", response: z.array(feeds.FeedSchema) },
    { method: "POST", path: "/api/v1/feeds/validate", summary: "Preview a feed URL; stores nothing (≤ 5 s)", body: feeds.FeedBody, response: feeds.FeedPreviewSchema, notes: "Errors: `host_not_allowed`, `feed_auth_failed`, `feed_not_ics`, `feed_unreachable`." },
    { method: "POST", path: "/api/v1/feeds", summary: "Connect a feed (or replace the secret of the same kind + semester) and sync once", body: feeds.FeedBody, response: feeds.CreatedFeedSchema, notes: "Idempotency-Key supported. At most 12 feeds." },
    { method: "POST", path: "/api/v1/feeds/{id}/refresh", summary: "Sync now", response: feeds.FeedSchema },
    { method: "DELETE", path: "/api/v1/feeds/{id}", summary: "Disconnect; destroys the stored secret", notes: "Returns 204." },
    { method: "POST", path: "/api/v1/moodle-status/start", summary: "Submitted tracking: a one-time Moodle sign-in address; sets a signed 10-minute attempt cookie", body: moodleStatus.MoodleStatusStartBody, response: moodleStatus.MoodleStatusStartSchema, notes: "`calendarOnly: true` only makes a new Moodle calendar link: the token is used for that once and never stored. Rate limit 10 / 10 min." },
    { method: "POST", path: "/api/v1/moodle-status/finish", summary: "Submitted tracking: connect from the pasted sign-in link; keeps only the token (Vault) and sets up the Moodle calendar if missing", body: moodleStatus.MoodleStatusFinishBody, response: moodleStatus.MoodleStatusFinishSchema, notes: "Errors: `moodle_attempt_expired`, `moodle_link_invalid`, `feed_auth_failed`, `feed_unreachable`. No Idempotency-Key (the body carries a secret). The attempt cookie is single use." },
    { method: "GET", path: "/api/v1/webwork/tools", summary: "WebWork via the companion extension: the LTI activities in the student's Moodle courses (read with their Moodle token), for the extension to open", query: webwork.WebworkToolsQuery, response: webwork.WebworkToolsSchema, notes: "`connected: false` without submitted tracking. At most 12 tools. Rate limit 20 / 10 min." },
    { method: "POST", path: "/api/v1/webwork/import", summary: "WebWork via the companion extension: the sets the extension read, stored as assignments on the student's `extension` feed", body: webwork.WebworkImportBody, response: webwork.WebworkImportResultSchema, notes: "Times are Israel wall-clock (`2026-12-22T23:59`). Rate limit 20 / 10 min." },
    { method: "POST", path: "/api/v1/gradescope/courses", summary: "Gradescope via the companion extension: the student's course list, answered with the courses to read and the ones they must match", body: gradescope.GradescopeCoursesBody, response: gradescope.GradescopeCoursesSchema, notes: "`connect: true` creates the connection; otherwise `connected: false` until it exists. At most 12 courses to read. Rate limit 20 / 10 min." },
    { method: "POST", path: "/api/v1/gradescope/import", summary: "Gradescope via the companion extension: titles, dates and submitted or not, stored on the student's `gradescope` feed", body: gradescope.GradescopeImportBody, response: gradescope.GradescopeImportResultSchema, notes: "No grades. The course matching is checked again on the server. Rate limit 20 / 10 min." },
  ],
  "Connected apps": [
    { method: "GET", path: "/api/v1/oauth/authorizations/{id}", summary: "The app asking for access, for the approval page", response: oauth.OauthRequestSchema, notes: "`redirect` when it was approved before. 403 for an app that may not connect. Rate limit 10 / 10 min, shared with the decision." },
    { method: "POST", path: "/api/v1/oauth/authorizations/{id}/decision", summary: "Allow the app or not", body: oauth.OauthDecisionBody, response: oauth.OauthDecisionSchema, notes: "The app is checked again. A request takes one answer and is good for 10 minutes." },
    { method: "GET", path: "/api/v1/oauth/grants", summary: "The apps I connected", response: z.array(oauth.OauthGrantSchema) },
    { method: "DELETE", path: "/api/v1/oauth/grants/{clientId}", summary: "Disconnect an app, at once", notes: "Returns 204." },
  ],
  Feedback: [
    { method: "GET", path: "/api/v1/feedback/requests", summary: "Published feature requests, and my unpublished ones on the first page", query: feedback.FeedQuery, response: feedback.FeedResponse, notes: "Never says who wrote a request." },
    { method: "POST", path: "/api/v1/feedback/requests", summary: "Suggest a feature", body: feedback.CreateRequestBody, response: feedback.CreatedRequestSchema, notes: "Waits for an admin's approval. Idempotency-Key supported. At most 20 an hour and 50 a day." },
    { method: "DELETE", path: "/api/v1/feedback/requests/{id}", summary: "Delete my request with its votes and comments", notes: "Returns 204." },
    { method: "GET", path: "/api/v1/feedback/requests/{id}", summary: "One published request", response: feedback.FeatureRequestSchema, notes: "Never says who wrote it. 404 unless it is published." },
    { method: "GET", path: "/api/v1/feedback/requests/{id}/comments", summary: "Comments, oldest first, with their writers' names", query: feedback.CommentsQuery, response: feedback.CommentsResponse, notes: "Send `nextAfter` as `after` for the next page. Empty when the request isn't published." },
    { method: "POST", path: "/api/v1/feedback/requests/{id}/comments", summary: "Comment, shown at once with my name", body: feedback.CreateCommentBody, response: feedback.CreatedCommentSchema, notes: "Idempotency-Key supported. 404 unless the request is published. At most 30 in 10 minutes and 200 a day." },
    { method: "DELETE", path: "/api/v1/feedback/comments/{id}", summary: "Delete my comment", notes: "Returns 204." },
    { method: "POST", path: "/api/v1/feedback/images", summary: "Upload a picture for a request or a bug report", response: feedback.UploadedImageSchema, notes: "The body is the picture itself: WebP, JPEG or PNG, up to 3 MB. At most 20 an hour. Deleted after a day if it isn't attached." },
    { method: "GET", path: "/api/v1/feedback/images/{id}", summary: "A picture", notes: "404 unless it is mine, its request is published, or I'm an admin." },
    { method: "GET", path: "/api/v1/feedback/bugs", summary: "My bug reports", response: z.array(feedback.BugSchema) },
    { method: "POST", path: "/api/v1/feedback/bugs", summary: "Report a bug", body: feedback.CreateBugBody, response: feedback.BugSchema, notes: "Seen only by me and admins. Idempotency-Key supported. At most 10 an hour." },
    { method: "DELETE", path: "/api/v1/feedback/bugs/{id}", summary: "Delete my bug report with its pictures", notes: "Returns 204." },
    { method: "PUT", path: "/api/v1/feedback/requests/{id}/vote", summary: "Vote", notes: "One vote per student; repeating it changes nothing. 404 unless the request is open, planned or in progress. Returns 204." },
    { method: "DELETE", path: "/api/v1/feedback/requests/{id}/vote", summary: "Take my vote back", notes: "Returns 204." },
    { method: "GET", path: "/api/v1/feedback/questions", summary: "Open questions I haven't answered or skipped", response: z.array(feedback.QuestionSchema) },
    { method: "POST", path: "/api/v1/feedback/questions/{id}/answer", summary: "Answer or skip a question, once", body: feedback.AnswerBody, notes: "409 the second time, 404 when it is closed, 422 when the answer doesn't fit. Returns 204." },
    { method: "GET", path: "/api/v1/notifications", summary: "The bell: my newest notifications", response: notifications.NotificationsResponse },
    { method: "POST", path: "/api/v1/notifications/read", summary: "Mark some as read, or all up to an id", body: notifications.MarkReadBody, notes: "Returns 204." },
  ],
  "Feedback, admins only": [
    { method: "GET", path: "/api/v1/admin/feedback/summary", summary: "How many requests wait for approval", response: feedback.AdminSummarySchema, notes: "Every route in this group answers 404 to anyone who isn't an admin." },
    { method: "GET", path: "/api/v1/admin/feedback/requests", summary: "Requests with a status, with their authors", query: feedback.AdminRequestsQuery, response: z.array(feedback.AdminRequestSchema) },
    { method: "PATCH", path: "/api/v1/admin/feedback/requests/{id}", summary: "Set a request's status", body: feedback.SetStatusBody, notes: "Notifies its writer, except for `hidden`. Returns 204." },
    { method: "DELETE", path: "/api/v1/admin/feedback/comments/{id}", summary: "Delete anyone's comment", notes: "Returns 204." },
    { method: "GET", path: "/api/v1/admin/feedback/bugs", summary: "Bug reports with a status, with their writers", query: feedback.AdminBugsQuery, response: feedback.AdminBugsResponse },
    { method: "PATCH", path: "/api/v1/admin/feedback/bugs/{id}", summary: "Set a bug report's status", body: feedback.SetBugStatusBody, notes: "Notifies its writer. Returns 204." },
    { method: "GET", path: "/api/v1/admin/feedback/questions", summary: "All questions", response: z.array(feedback.AdminQuestionSchema) },
    { method: "POST", path: "/api/v1/admin/feedback/questions", summary: "Create a draft question", body: feedback.QuestionBody, response: feedback.AdminQuestionSchema },
    { method: "PATCH", path: "/api/v1/admin/feedback/questions/{id}", summary: "Rewrite a draft", body: feedback.QuestionBody, response: feedback.AdminQuestionSchema, notes: "409 once it was opened." },
    { method: "DELETE", path: "/api/v1/admin/feedback/questions/{id}", summary: "Delete a draft", notes: "Returns 204." },
    { method: "POST", path: "/api/v1/admin/feedback/questions/{id}/open", summary: "Open a draft and notify every student", notes: "Can't be undone. 409 if it isn't a draft. Returns 204." },
    { method: "POST", path: "/api/v1/admin/feedback/questions/{id}/close", summary: "Stop taking answers", notes: "Returns 204." },
    { method: "GET", path: "/api/v1/admin/feedback/questions/{id}/results", summary: "Counts per option and text answers, without who gave them", response: feedback.QuestionResultsSchema },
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
    { method: "GET", path: "/api/v1/assignments/files", summary: "The saved file lists of all my Moodle homework", response: homework.SavedFilesSchema, notes: "Never asks Moodle. `missing` is homework not looked up yet." },
    { method: "POST", path: "/api/v1/assignments/files", summary: "Look up the homework that has no file list yet", response: homework.SavedFilesSchema, notes: "At most 10 in 10 minutes." },
    { method: "GET", path: "/api/v1/assignments/{id}/moodle", summary: "What I handed in on Moodle, and whether it can be done from here", response: homework.MoodleHomeworkSchema, notes: "`reason` says why only Moodle itself will do. At most 60 in 10 minutes." },
    { method: "GET", path: "/api/v1/assignments/{id}/moodle/files", summary: "The assignment's own files (questions, guidelines)", query: homework.AssignmentFilesQuery, response: homework.AssignmentFilesSchema, notes: "`all=1` adds every file on the course page, to choose from. At most 60 in 10 minutes." },
    { method: "PUT", path: "/api/v1/assignments/{id}/moodle/files", summary: "Remember which course files belong to it, for me", body: homework.ChooseFilesBody, notes: "`[]` is none of them; `null` forgets the choice. Returns 204." },
    { method: "GET", path: "/api/v1/assignments/{id}/moodle/files/{key}", summary: "One file, straight from Moodle", notes: "PDFs open in the browser, everything else is a download. 303 to Moodle when it can't be read. Never kept." },
    { method: "POST", path: "/api/v1/assignments/{id}/moodle/uploads", summary: "Put one file in my upload area on Moodle", response: homework.UploadReceiptSchema, notes: "The body is the file itself, up to 4 MB; its URI-encoded name goes in `X-BK-File-Name`. Send the receipt of the files before it in `X-BK-Receipt`. Nothing is handed in yet. At most 30 an hour." },
    { method: "POST", path: "/api/v1/assignments/{id}/moodle/submit", summary: "Hand in the uploaded files, then ask Moodle what it has", body: homework.SubmitBody, response: homework.SubmitResultSchema, notes: "Replaces an earlier submission. Never retry after `unconfirmed`: check in Moodle. Idempotency-Key supported. At most 10 an hour." },
    { method: "PUT", path: "/api/v1/assignments/{id}/part-of", summary: "Attach my Gradescope assignment to a Moodle one of the same course, separate it (`null`), or match it automatically again (`\"auto\"`)", body: gradescope.PartOfBody, response: p.ItemDetailSchema, notes: "Later syncs keep the choice. Attaching a joined card attaches all its questions. Answers with the Moodle assignment, or this one." },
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
  "- Same-origin only. Every mutating request needs the header `X-BK: 1` and a same-origin `Origin` (CSRF).",
  "- Session: HttpOnly cookies set by `/api/auth/*`. 401 means sign in again.",
  '- Success: `{ "data": …, "meta": { "requestId": … } }`. Error: `{ "error": { "code", "message", "details"? }, "meta" }`.',
  "- Another user's resource is a 404, never a 403.",
  "- `Idempotency-Key` on creates: a replay returns the first response with `meta.replay = true`.",
  "- State and notes use optimistic concurrency: send the version as `If-Match`; a stale one gets 409.",
  "- `/api/mcp`, for Claude, is not part of this API: see docs/mcp.md.",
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
