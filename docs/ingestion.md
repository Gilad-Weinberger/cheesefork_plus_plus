# Ingestion: Moodle and CheeseFork feeds

How a student's calendar export URL turns into assignments, lessons and exams. Code: `server/ingest/*`, SQL: `supabase/migrations/*_functions.sql` (sections 3–5).

## Pipeline

```
cron (/api/cron/ingest, Bearer CRON_SECRET)
  → claim_due_feeds(limit)            lease rows with SKIP LOCKED
  → processFeed(feed)                 server/ingest/run.ts, ≤ 4 concurrent per host
      1. coverage check               feed_coverage(): skip if other feeds already cover every course
      2. read the secret URL          Vault, via read_feed_secret (service role only)
      3. fetchFeed                    server/ingest/fetcher.ts
      4. sha256(body) == last_hash?   stop: nothing changed
      5. parse                        ics.ts → moodle.ts | cheesefork.ts
      6. apply in one transaction     ingest_apply_assignments | ingest_replace_calendar_events
      7. markOk / markFailure         next_poll_at, status, error class
  → one ingest_runs row per run
```

`app_config.ingest_paused = true` stops everything. Creating a feed and "Sync now" call `processFeed(feed, { force: true })` directly. Production ticks come from pg_cron every 5 min (ADR-0003); on top of that, loading the sidebar (`GET /api/v1/assignments`) polls the user's own due feeds after the response (`refreshDueFeedsForUser`).

## Fetching safely (`fetcher.ts`, `feed-url.ts`)

- Allowed hosts per kind come from `app_config` (`moodle2\d.technion.ac.il`, `files.cheesefork.cf`). Kind `ics` takes any public https host.
- https on port 443 only; no credentials in the URL; `webcal://` is read as https. Moodle URLs need `userid` and `authtoken`.
- Moodle URLs are rewritten to `preset_what=all&preset_time=recentupcoming`, whatever the student picked on Moodle's export form.
- The undici `connect.lookup` rejects private, loopback, link-local and other reserved addresses at connect time, so DNS rebinding can't slip past a pre-check.
- Redirects are followed by hand (max 3) and re-checked against the allow-list. A Moodle redirect to another `moodle2x` host is recorded as `host_drift`.
- 10 s timeout, of which 4 s to connect. A connection that never opened is tried once more; a request that may have been sent never is. 2 MB cap, `If-None-Match` / `If-Modified-Since`.
- An HTML body (Moodle's login page) or 401/403/404/410 counts as an **auth** failure: the export link was reset.
- Feed URLs are stored only in Vault. The API returns a masked form, e.g. `moodle26 · user 12345 · ••••a91f`.

## Parsing

- **ICS (`ics.ts`)**: line unfolding, text unescaping, `TZID` and floating times read as Asia/Jerusalem, all-day dates, `RRULE` expansion in wall-clock time (so DST changes keep 10:30 at 10:30), `EXDATE`, `RDATE`, `RECURRENCE-ID` overrides. Expansion is limited to the semester window.
- **Moodle (`moodle.ts`)**: the external id is the UID before `@`. An "opens" event is paired with its due event by course + title stem (Hebrew and English patterns; Hebrew Moodle puts "נפתח ב", "תאריך הגשה" or "יש להגיש את" in front of the name). The course number is the first 6- or 8-digit number in `CATEGORIES`/`SUMMARY`. 8-digit numbers are normalized (`02340114` → `234114`). Descriptions become sanitized HTML (escaped text, https links only).
- **CheeseFork (`cheesefork.ts`)**: `SUMMARY` is `<type + group> - <course name>`. Exams (`מועד א'`, …) become kind `exam`. The course is matched by number when present, else by exact Hebrew name in that semester's catalog. With the companion extension the link is fetched for the student (docs/adr/0004, "CheeseFork"). CheeseFork rewrites the file only when Export is opened, so polling alone does not see later schedule changes.
- **Midterms (`shared/domain/course-exams.ts`)**: CheeseFork exports only the finals. Midterms (`בוחן מועד א`, …) come from the SAP catalog import, are stored in `courses.midterms`, and the calendar adds them for the student's own visible courses. They are titled `בוחן אמצע`, plus the moed when the course has more than one. Without published hours they are all-day.

A course the catalog doesn't know yet becomes a stub (`courses.origin = 'feed'`), which the next catalog import upgrades. Courses in a feed are auto-enrolled with a color that avoids the user's other courses.

## One deadline for the course, personal extensions per student (C5)

Many students' feeds report the same assignment. Each feed's latest value is a row in `feed_observations`.

- The course-wide `due_at` changes only when **at least 2 healthy feeds** report the new value and no healthy feed polled since still reports the old one. A course seen by a single feed follows that feed.
- Any other difference is that student's **personal override** (`user_assignment_overrides`, origin `feed`): their extension. Only they see "Extended".
- The first sighting of a different value asks up to 2 other feeds to re-poll now, so a real move lands within minutes.
- Every course-wide change writes `assignment_versions`. The UI shows MOVED for 72 h and the history on the item page.
- **Removal** needs every healthy feed to have missed the item twice, and only inside the export window, because Moodle drops past items from its "recent and upcoming" export by itself. Removed items stay visible for 14 days and can be kept as a personal task.

## Polling schedule

| Situation | Next poll |
|---|---|
| A course in the feed has a deadline in the next 72 h | 15 min |
| Otherwise | 60 min |
| Every course already refreshed by another healthy feed within its interval | 6 h (coverage skip) |
| CheeseFork / generic ICS (schedules rarely change) | 6 h |
| Site can't be reached (`network`) | 2, 4, 8, then 15 min; `degraded` after 3 |
| 5xx error (`upstream`) | 2, 4, 8 … min, capped at 120; `degraded` after 3 |
| Parse error or host drift | 60 min, `degraded` |
| Auth error | 30 min; `broken` after 3 in a row (the user must reconnect) |

Successful polls get ±20 % jitter.

**When Technion can't be reached.** In 2026-12 every failure of a real connection was `network`: Moodle and grades.cs together, for hours, while another instance of our server reached them at the same moment. The likely cause is that some of Vercel's changing outgoing addresses are blocked. The links and keys stay good, so `feedProblem` (`shared/domain/plugins.ts`) calls this `waiting`: no alarm in the sidebar and no push to reconnect, until a day passes without a sync. Sync log lines carry `instance` and `region`, and the reason says "could not connect" or "timeout waiting for the answer", to check this.

## Submitted tracking (`moodle_ws`, optional)

The Moodle export (ICS) has deadlines but not whether the student submitted. Students who pick "Deadlines + what I've submitted" in onboarding (or later in Settings → Plugins → Moodle) give us a Moodle mobile web-service token, stored as a `moodle_ws` feed.

**Connect** (`server/services/moodle-status.service.ts`, `POST /api/v1/moodle-status/{start,finish}`):

1. `start` builds Moodle's mobile sign-in address (`/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=…&urlscheme=moodlemobile`) with a random passport. The passport, user id, Moodle origin and semester go into the `bk_mws` cookie: httpOnly, SameSite=Lax, path `/api/v1/moodle-status`, 10 minutes, HMAC-signed with a key derived from the server secret.
2. The student signs in, lands on a blank page and pastes back the `moodlemobile://token=…` link, or all the copied response headers. **With the companion extension** (docs/adr/0004), the extension opens the launch link, reads the link from `launch.php`'s `Location` header and hands it to the page, which sends it to `finish` the same way. Nothing to copy.
3. `finish` clears the cookie first (single use), checks it, and parses the paste in memory (`parseLaunchLink`):
   - the signature must equal `md5(wwwroot + passport)`;
   - the private token is dropped;
   - the token is checked with `core_webservice_get_site_info`.
4. The token is locked with our own secret (`key-lock.ts`, docs/adr/0008) and goes to Vault through `create_feed` (or `replace_feed_secret` on reconnect). Without `MOODLE_KEY_SECRET`, `start` and `finish` answer `maintenance`. The row has only a mask (`moodle26 · ••••abcd`).
5. If the student has no `moodle` feed for the semester, one is created from `core_calendar_get_calendar_export_token`, so option B includes A.
6. One `audit_log` row is written, without the token, and the first status poll runs.

**Calendar only.** Reconnecting just the deadlines with the extension uses the same sign-in with `calendarOnly` (kept in the signed cookie). `finish` then asks Moodle for a new export link, replaces the `moodle` feed's link, and drops the token without storing it: a student who didn't choose submitted tracking doesn't get it.

The finish route takes no Idempotency-Key, so its body and reply are never stored. Errors never echo the paste.

**Poll** (`moodle-ws.ts`, the `moodle_ws` branch of `processFeed`). Only the allow-listed read-only functions in `READ_ONLY_FUNCTIONS` are called, by POST (the token never goes in a URL), through the fetcher's SSRF guards, to `allowed_hosts.moodle_ws` only. Opening a file and submitting homework use the same key, outside the poll: docs/adr/0007.

- An `assign` due event missing from `core_calendar_get_action_events_by_timesort` is submitted.
- A `quiz` close event missing from it is submitted only with a finished attempt (`mod_quiz_get_user_attempts`).
- If the action list is empty while 3 or more assignments lie ahead (a teacher's view), the poll is ignored.
- `ingest_apply_moodle_status` (service role only) writes `assignment_states` with `status_source = 'auto_moodle'`:
  - it never overrides a state the student changed after (`manual_over_auto`, set by `patchState`);
  - it reverts only states it set itself;
  - it writes no `assignment_versions`, because those are shared course-wide.
- Links: the Moodle calendar export has none, so a Moodle item first links to its day in the Moodle calendar (`/calendar/view.php?view=day&course=1&time=…#event_{id}`, the page Technion++ reads the activity link from). The poll then stores each activity's own page (`/mod/{module}/view.php?id=…`, same Moodle origin only) from the action events' `url` (so only events still to do get one). A calendar link never replaces an activity link.
- **Assignment files** (`assignment-files.ts`): next to the status check, the poll finds which course files belong to each assignment and saves the list in `assignment_files` (name, size, Moodle address; never the file).
  - A first sync and every "Sync now" look at all homework due from 14 days ago on, and a background poll at what was last looked at over 6 hours ago. Homework that was never looked up is included every time, however old.
  - When a calendar poll brings changes, homework without a list is looked up right away.
  - The page loads all lists together with the assignments (`GET /api/v1/assignments/files`, which never asks Moodle). If some are missing, it asks once for all of them (`POST`), so a popup has its files before it opens.
  - An assignment Moodle no longer has gets an empty list without a course page.
  - At most 4 courses at a time, and after 25 seconds the rest waits for the next time. A problem here never fails the poll.
- The poll runs every 10 minutes while something open is due within 24 h, otherwise every 30.
- A key this server can't open (another lock secret) is skipped, and the feed's health doesn't change. On the live site, a sync also locks keys saved before the lock existed.
- `invalidtoken` → `auth` → the feed goes `broken`, and Settings → Plugins → Moodle offers Reconnect.

**Kept vs dropped.**

| Kept | Dropped |
|---|---|
| the token (locked, in Vault) | the paste |
| the mask | the private token |
| the outcome (`assignment_states`) | Moodle's replies (name, email, events) |
| connect/disconnect audit rows | the passport, once used |

The logger also redacts `MoodleSession*` and `sesskey`.

**Dev.** With `MOODLE_WS_FIXTURE=1` and `npm run fixtures`, the fixture server plays Moodle (`dev/fixture-server/moodle-ws.ts`):
- `launch.php` answers `303` with `Location: moodlemobile://token=…`, like real Moodle (the body also shows the link as text). `npm run ext:build:dev` builds an extension that accepts this fixture;
- 900101 and 900106 are submitted, quiz 900103 was attempted, and 900105 is pending.

## GR++ (`grpp`, grades.cs)

The student's GR++ calendar, `https://grades.cs.technion.ac.il/cal/{uid}/{calendar password}`, is a feed like Moodle's: the link lives only in Vault and shows as `grades · uid ••123 · ••••`. Onboarding builds it from the user ID and calendar password (or takes the pasted link). Code: `server/ingest/grpp.ts`.

- The homework id comes from the UID (`HW3` → external id `{course}:HW3`). The course number comes from CATEGORIES, SUMMARY, DESCRIPTION or the UID.
- A UID with `.PHW` marks a homework as submitted. It isn't an assignment. Each poll applies the markers with `ingest_apply_grpp_status`: the student's state becomes Submitted / 100 % (`status_source = auto_grpp`). When a marker disappears, a Submitted this sync set goes back to Final touches / 90 %. Only homework present in the poll can be reverted, so an empty feed never un-submits. A state the student changed by hand (`manual_over_auto`) is left alone. The sidebar's refresh button polls GR++ right away (`POST /api/v1/feeds/:id/refresh`).
- Date-only events are due at 23:59 Asia/Jerusalem. Titles matching `app_config.grpp_ban_list` are dropped.
- `icspasswordexpired` in the body sets the feed `expired`.
- Polled every 60 minutes.
- Offered on CS courses (234xxx / 236xxx) only, minus the ones that do not use GR++ in a semester (`NO_GRPP` in `shared/domain/source-choice.ts`: 234114 and 234117 in 202601). There it is not offered in the course list, and its assignments are not shown.
- Links are built when items are read (`grppCourseUrl`), not taken from the feed: the course's login page, `/{8-digit course}/{semester}/`. The homework page needs the student's session in its address, so only the extension opens it (docs/adr/0004, "Opening an assignment").

The parser follows the PRD. Check it against one real export before relying on it.

With the companion extension, the student doesn't copy the link: the extension opens GR++, the student signs in and opens Settings → Auto-update, and the extension's GR++ page script (`extension/entrypoints/grpp.content.ts`) reads the link from the bottom of the page and closes the tab.

## WebWork (through the companion extension)

WebWork has no calendar export, and it is reached only through Moodle's LTI launch. Code: `server/ingest/webwork.ts`, `extension/lib/webwork.ts`, `lib/extension/webwork-sync.ts`.

1. `GET /api/v1/webwork/tools`: with the student's Moodle token (`moodle_ws`), the server lists the LTI activities in their courses (`mod_lti_get_ltis_by_courses`; WebWork-named ones first, at most 12) as `…/mod/lti/launch.php?id=…` links with course numbers. The server never opens them.
2. The extension opens each one with the student's own signed-in browser (cookies), follows the launch form to WebWork, and reads `#set-list-container`: each link is a set, the dates after it (`22.12.2026 @ 23:59`) its open/due times. Only Technion hosts are visited, one activity at a time. Activities without a set list are not WebWork and are skipped.
3. The extension also opens the course's Grades page (WebWork's own nav link, else `/webwork2/{course}/grades/`) and reads each set's score: a `NN%` cell, else score / out of. Sets are matched by name (case, underscores and spacing ignored); a set it can't read gets `progress: null`.
4. `POST /api/v1/webwork/import`: the sets (Israel wall-clock times, with their score). They become `source = webwork` assignments (external id `ww:{set name}`) on the student's `extension` feed, created on first use and never polled by the server. `ingest_apply_webwork_progress` then sets the student's progress from the score, and status from it the way the slider does (0 not started, 1-89 in progress, 90-99 final touches, 100 submitted; `status_source = auto_extension`). These sets are read-only in the app: the API rejects status and progress changes (`progressSynced`). Sets before their open time are hidden from the sidebar and calendar until they open.

When it runs:

- In the extension onboarding step, right after Moodle connects.
- Quietly when the app opens, at most every 10 minutes (`WebworkAutoSync`).
- From the sidebar's refresh button, which also polls GR++.
- Never by itself: since 0.10.0 the extension has no timers, so nothing is read while the app is closed (docs/adr/0004). The import routes accept only the app's own origin.

**Disconnecting** (Settings → Plugins → WeBWorK) deletes the `extension` feed and sets `prefs.disabledPlugins = ["webwork"]`. While it is set, `tools` answers with an empty list and `import` stores nothing, so a sync from another open tab can't bring the feed back. Connecting again (there or in onboarding) clears it.

The set-list and Grades parsers follow the PRD's description of the pages. Check them against a real WebWork page.

## Gradescope (through the companion extension)

**Switched off for now:** `GRADESCOPE_ENABLED` in `shared/gradescope-switch.ts` (docs/adr/0004). What follows is how it works when on.

Why and how carefully: docs/adr/0004. Code: `server/ingest/gradescope.ts`, `shared/domain/gradescope-match.ts`, `extension/lib/gradescope.ts`, `lib/extension/gradescope-sync.ts`.

1. The extension reads `/account`: the student's courses, with their terms. Signed out: it says so, or (when the student clicked Connect) opens Gradescope's sign-in in a tab and closes it once `/account` is readable.
2. `POST /api/v1/gradescope/courses`: the server answers `read` (a course number the student is enrolled in, and a term that fits the semester) and `ask` (everything else). The student's answers are kept in `prefs.gradescopeCourses`: Gradescope course id → course number, or `null` for "don't import".
3. The extension reads the `read` course pages: at most 12, one at a time, 1 s apart.
4. `POST /api/v1/gradescope/import`: titles, dates and submitted or not, never grades. The matching is checked again. They become `source = gradescope` assignments (external id `gs:{course}:{assignment}`) on the student's own `gradescope` feed, which the server never polls. Assignments without a due date, or due outside the semester (plus 30 days for exams), are skipped. A course whose page couldn't be read keeps what it had.

**One homework, several parts.** After each import, every Gradescope assignment looks for its Moodle homework: same course, same homework number ("HW 3 Q1", "תרגיל בית 3"), deadlines within 48 hours, the same dry/wet, and exactly one candidate. Attached parts are hidden from the lists and appear as `parts` on the Moodle item, whose deadline becomes the next unsubmitted part's. "Part of…" and "Separate" on the item page (`PUT /api/v1/assignments/{id}/part-of`) override the matching (`origin = manual`) until "Join again" (`"auto"`).

**Without a Moodle card** the questions of one homework join each other: same course on both sites, same homework number, same dry/wet and exactly the same deadline (`joinQuestions` in `shared/domain/item-parts.ts`). This happens when items are read and nothing is stored: the card uses the id of the question seen first, and its status comes from all of them. A status set on the card is written to the questions not yet submitted.

Both kinds of joining have a switch under Settings → Plugins → Moodle (`prefs.joinMoodleTwins`, `prefs.joinGradescopeQuestions`; missing means on). With the first one off, the Moodle card shows Moodle's own deadline again, but its status still follows the Gradescope parts.

**Status** (`ingest_apply_gradescope_status`, `status_source = auto_extension`): all parts in → Submitted; some → In progress with their share; none → undoes only what this sync set. It never lowers a status set by the student or by Moodle, and never touches Ignored.

When it runs: when connecting, when the app opens (at most every 6 hours), and from the sidebar's refresh button. Disconnecting deletes the feed, and `gradescope_items` with it.

**Dev.** `WXT_GRADESCOPE_FIXTURE=1 npm run ext:build:dev` builds an extension that reads the fixture server's Gradescope (`dev/fixture-server/gradescope.ts`) instead of gradescope.com.

The parsers follow an open-source client's description of the pages. Check them against real Gradescope pages.

## Local development

No Docker here, so dev data lives in the shared Supabase project, tagged `@dev.cfpp.local`. Fixtures use **fake** course numbers (`99xxxx`, names prefixed `בדיקה:`) so they never touch real courses' shared assignments.

```
npm run fixtures     # http://localhost:4010 serves tests/fixtures/ics/*.tmpl
npm run dev          # ALLOW_DEV_LOGIN=1 in .env.local
npm run cron:local   # polls /api/cron/ingest every 30 s
```

- Templates render dates relative to now: `{{D+3 18:00}}` (UTC), `{{LD+1 10:30}}` (local), `{{DATE+2}}`.
- `/login-page.ics` returns HTML (an auth failure); `/status/503.ics` returns that status.
- Only `http://localhost:4010` is allowed over http, and only when `APP_ENV=development`.
- In onboarding, paste for example `http://localhost:4010/moodle-noa.ics?userid=1&authtoken=dev` and `http://localhost:4010/cheesefork.ics`.
- CheeseFork through the extension: build it with `WXT_CHEESEFORK_FIXTURE=1 npm run ext:build:dev`, and it opens the fake page at `http://localhost:4010/cheesefork` (`/cheesefork/logout`, `/cheesefork/mode/empty`).
- `supabase/scripts/cleanup-dev-data.sql` removes all dev users, their feeds and orphaned fixture courses. Run it only with the owner's approval.
