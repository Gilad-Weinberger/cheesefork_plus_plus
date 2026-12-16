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
- 10 s timeout, 2 MB cap, `If-None-Match` / `If-Modified-Since`.
- An HTML body (Moodle's login page) or 401/403/404/410 counts as an **auth** failure: the export link was reset.
- Feed URLs are stored only in Vault. The API returns a masked form, e.g. `moodle26 · user 12345 · ••••a91f`.

## Parsing

- **ICS (`ics.ts`)**: line unfolding, text unescaping, `TZID` and floating times read as Asia/Jerusalem, all-day dates, `RRULE` expansion in wall-clock time (so DST changes keep 10:30 at 10:30), `EXDATE`, `RDATE`, `RECURRENCE-ID` overrides. Expansion is limited to the semester window.
- **Moodle (`moodle.ts`)**: the external id is the UID before `@`. An "opens" event is paired with its due event by course + title stem (Hebrew and English patterns). The course number is the first 6- or 8-digit number in `CATEGORIES`/`SUMMARY`. 8-digit numbers are normalized (`02340114` → `234114`). Descriptions become sanitized HTML (escaped text, https links only).
- **CheeseFork (`cheesefork.ts`)**: `SUMMARY` is `<type + group> - <course name>`. Exams (`מועד א'`, …) become kind `exam`. The course is matched by number when present, else by exact Hebrew name in that semester's catalog.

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
| Network / 5xx error | 2, 4, 8 … min, capped at 120; `degraded` after 3 |
| Parse error or host drift | 60 min, `degraded` |
| Auth error | 30 min; `broken` after 3 in a row (the user must reconnect) |

All intervals get ±20 % jitter.

## Submitted tracking (`moodle_ws`, optional)

The Moodle export (ICS) has deadlines but not whether the student submitted. Students who pick "Deadlines + what I've submitted" in onboarding (or later in Settings → Submitted tracking) give us a Moodle mobile web-service token, stored as a `moodle_ws` feed.

**Connect** (`server/services/moodle-status.service.ts`, `POST /api/v1/moodle-status/{start,finish}`):

1. `start` builds Moodle's mobile sign-in address (`/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=…&urlscheme=moodlemobile`) with a random passport. The passport, user id, Moodle origin and semester go into the `cfpp_mws` cookie: httpOnly, SameSite=Lax, path `/api/v1/moodle-status`, 10 minutes, HMAC-signed with a key derived from the server secret.
2. The student signs in, lands on a blank page and pastes back the `moodlemobile://token=…` link, or all the copied response headers.
3. `finish` clears the cookie first (single use), checks it, and parses the paste in memory (`parseLaunchLink`):
   - the signature must equal `md5(wwwroot + passport)`;
   - the private token is dropped;
   - the token is checked with `core_webservice_get_site_info`.
4. The token goes to Vault through `create_feed` (or `replace_feed_secret` on reconnect). The row has only a mask (`moodle26 · ••••abcd`).
5. If the student has no `moodle` feed for the semester, one is created from `core_calendar_get_calendar_export_token`, so option B includes A.
6. One `audit_log` row is written, without the token, and the first status poll runs.

The finish route takes no Idempotency-Key, so its body and reply are never stored. Errors never echo the paste.

**Poll** (`moodle-ws.ts`, the `moodle_ws` branch of `processFeed`). Only the allow-listed read-only functions in `READ_ONLY_FUNCTIONS` are called, by POST (the token never goes in a URL), through the fetcher's SSRF guards, to `allowed_hosts.moodle_ws` only.

- An `assign` due event missing from `core_calendar_get_action_events_by_timesort` is submitted.
- A `quiz` close event missing from it is submitted only with a finished attempt (`mod_quiz_get_user_attempts`).
- If the action list is empty while 3 or more assignments lie ahead (a teacher's view), the poll is ignored.
- `ingest_apply_moodle_status` (service role only) writes `assignment_states` with `status_source = 'auto_moodle'`:
  - it never overrides a state the student changed after (`manual_over_auto`, set by `patchState`);
  - it reverts only states it set itself;
  - it writes no `assignment_versions`, because those are shared course-wide.
- The poll runs every 10 minutes while something open is due within 24 h, otherwise every 30.
- `invalidtoken` → `auth` → the feed goes `broken`, and Settings offers Reconnect.

**Kept vs dropped.**

| Kept | Dropped |
|---|---|
| the token (Vault) | the paste |
| the mask | the private token |
| the outcome (`assignment_states`) | Moodle's replies (name, email, events) |
| connect/disconnect audit rows | the passport, once used |

The logger also redacts `MoodleSession*` and `sesskey`.

**Dev.** With `MOODLE_WS_FIXTURE=1` and `npm run fixtures`, the fixture server plays Moodle (`dev/fixture-server/moodle-ws.ts`):
- the "blank page" shows the link as text;
- 900101 and 900106 are submitted, quiz 900103 was attempted, and 900105 is pending.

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
- `supabase/scripts/cleanup-dev-data.sql` removes all dev users, their feeds and orphaned fixture courses. Run it only with the owner's approval.
