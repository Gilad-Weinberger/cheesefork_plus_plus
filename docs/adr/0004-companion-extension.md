# ADR-0004: The companion Chrome extension

Status: accepted (2026-12)

## Context

Connecting Moodle's submitted tracking means getting the `moodlemobile://token=…` link that Moodle's mobile sign-in (`launch.php`) answers with. A browser can't follow that scheme, so without help the student opens DevTools, reopens the link and copies response headers: 5 steps, and the most common place onboarding fails. WebWork and GR++ need the student's signed-in browser session or a calendar link they have to find. PRD §9.10 planned a companion extension for this.

## Decision

- **Same repo, separate package.** `extension/` is a WXT (Manifest V3, TypeScript) package with its own `package.json`, build and tests. It is excluded from the Next app's `tsconfig`, ESLint and `next build`. Root scripts: `ext:install`, `ext:build` (production), `ext:build:dev` (also talks to the local dev servers and the fixture Moodle), `ext:test`, `ext:typecheck`. Shared code can come from `../shared` (as `@shared/*`), never from `server/**` or `app/**`.
- **Two ways to install, one codebase.**
  - *Local (developers):* `npm run ext:build:dev` → load `extension/.output/chrome-mv3-dev` unpacked. `manifest.key` (public key, in `extension/lib/config.ts`) pins the ID `ilidipjekbndnjeodfdabdailikhdlhf`. The private key is never in the repo.
  - *Chrome Web Store (everyone else):* `npm run ext:zip:store` with `WXT_BUTTERKNIFE_ORIGINS=https://<deployed origin>` (environment or `extension/.env.store`, which is git-ignored) builds a zip with no `key` field, because the store assigns its own ID and refuses one. It only talks to https origins and never accepts the fixture Moodle.
  - The app talks to every ID in `NEXT_PUBLIC_BUTTERKNIFE_EXTENSION_ID` (comma separated: put the store ID there) plus the local ID, which is always included. When both are installed, the first listed (the store copy) wins. `NEXT_PUBLIC_BUTTERKNIFE_EXTENSION_STORE_URL` makes "Get the extension" open the store listing. Without it, the button opens the unpacked-install guide at `/app/extension`.
- **The page talks to the extension, not the reverse.** The app calls `chrome.runtime.sendMessage(EXTENSION_ID, …)` (`lib/extension/bridge.ts`). `externally_connectable` lists only our origins (`WXT_BUTTERKNIFE_ORIGINS` at build time; the local dev servers by default). The worker also checks `sender.origin` against the exact list. Chrome doesn't even expose `chrome.runtime` to other sites.
- **Moodle capture reuses the server flow unchanged.** The page gets the launch link from `POST /api/v1/moodle-status/start` and sends `capture.start {launchUrl}`. The extension accepts only `https://moodleNN.technion.ac.il/admin/tool/mobile/launch.php` with a passport and `urlscheme=moodlemobile`. It opens the link in a tab and observes (never blocks or changes) `webRequest.onHeadersReceived` for that tab. When the `Location` header is a `moodlemobile://token=…` link, it closes the tab. The page polls `capture.poll` every 1.5 s, gets the link once, and posts it to `POST /api/v1/moodle-status/finish` as if pasted. The server still checks the signature against the passport in its cookie, so a link from any other sign-in is refused.
- **MV3 worker lifetime.** The worker stops when idle, so the attempt lives in `chrome.storage.session` (memory only) and the page polls instead of waiting on one long message. An attempt times out after 9 minutes, below the server's 10-minute attempt cookie. If the Technion sign-in lands on Moodle's home page instead of `launch.php`, the extension reopens the launch link (at most twice).
- **What the extension keeps:** nothing. Links and sets are held in session storage until read once, then deleted. It never sends cookies, passwords or pages anywhere: it uses the browser's own Technion session to open Moodle, WebWork and GR++, and returns only the Moodle link, the GR++ link, the CheeseFork link, or the parsed sets to the Butterknife page. Permissions: `webRequest`, `storage`, hosts `https://*.technion.ac.il/*` and `https://www.gradescope.com/*`; content scripts on grades.cs and cheesefork.cf only.
- **Onboarding** asks for the faculty and the tools to connect (`profiles.faculty`, `prefs.onboardingTools`), then "with or without the extension?" (`components/onboarding/steps.ts`, saved in `prefs.onboardingPath`). Both paths connect only the picked tools; "without" is one by-hand step per tool. Settings uses the automatic connect when the extension answers a ping (asked twice if the first gets no answer in time).
- **Reconnect** (Settings → Plugins) starts the extension at once for Moodle, CheeseFork and GR++: the click is the student's go-ahead, and no tab ever opens without one. If it fails or is cancelled, the form by hand is offered. Without the extension, only that form shows. Moodle's deadlines alone reconnect without keeping an access key (docs/ingestion.md, "Calendar only").

## Opening an assignment (0.8.0)

A plain link stops short of the assignment on two sites, because both put the student's session in the address: grades.cs (`…/hw.html?COOKIE=…`) shows its login page, and WebWork (through Moodle) shows the course's set list. Those sessions must never reach our page, server or database, so the page sends only the plain link and the extension finishes the way:

- `grpp.open`: takes the session from an open grades.cs tab (its address, else a link on the page) and opens the course's `hw.html` with it. With no signed-in tab it opens `/{8-digit course}/{semester}/`, the login page for that course. It never opens `hw.html` without a session: grades.cs blocks an address after repeated errors.
- `webwork.open`: follows the Moodle launch, finds the set by name in the set list and opens its page. After 6 s or any failure it opens the Moodle launch itself.

The answer to the page is only `ok`. Without the extension, or with an older one, the page opens the plain link.

## CheeseFork (0.9.0)

CheeseFork keeps a signed-in student's calendar at a fixed address, `https://files.cheesefork.cf/{user}/{semester}.ics`, but writes the file only when they open its Export window. So `cheesefork.start {semester}` opens CheeseFork in a tab, and its page script (`extension/entrypoints/cheesefork.content.ts`) presses Export and reads the link from that window.

- The script does nothing unless the worker confirms the tab belongs to a running attempt. Opening CheeseFork normally never triggers it.
- It waits until the student is signed in and the schedule has loaded. Signed out, Export would download a file instead, and an unloaded schedule would overwrite their calendar with an empty one.
- It never reads CheeseFork's sign-in tokens or browser storage.
- Only a link for the asked semester is accepted. Otherwise the page gets a reason: `empty`, `other_semester` or `failed`.
- A schedule changed later reaches us only after another Export: the student connects again (Settings → Plugins → CheeseFork).
- It depends on CheeseFork's page markup (`#page-loader`, `#top-navbar-logout`, `#top-navbar-export`, `.calendar-link-placeholder`). If that changes, it times out and the by-hand link still works.

## WebWork and GR++ (docs/ingestion.md)

- The "with the extension" onboarding step connects the picked tools once the student clicks "Start connecting", in order: CheeseFork, Moodle (one sign-in), WebWork (nothing to click), GR++ (Computer Science students only; sign in, then Settings → Auto-update), Gradescope. Only what didn't connect gets its manual step afterwards (`stepsFor(flow)` in `components/onboarding/steps.ts`).
- Why WebWork goes through the extension: checked against real Moodle (2026-12), the student's token can list LTI activities (`mod_lti_get_ltis_by_courses`) but `mod_lti_get_tool_launch_data` doesn't answer with JSON, so the server can't launch WebWork itself.
- **WebWork:** the server lists the Moodle LTI activities with the student's WS token; the extension opens them with the student's own session and reads the set lists; the page relays the sets to `POST /api/v1/webwork/import` with its normal session. The extension never talks to our API itself, so it needs no token of its own and no new table. Sync runs in onboarding, when the app opens (at most every 10 minutes) and from the refresh button. **There is no background sync** (removed in 0.10.0): a site is read only when the student is using the app.
- **GR++:** the extension opens GR++ (`grpp.start`); its page script on grades.cs reports the calendar link only to the tab the attempt opened, and the background closes it. The server then polls the ICS like any feed.

## Gradescope (docs/ingestion.md)

**Off since 2026-12-24**, until there is permission (see "Accepted risk" below). `GRADESCOPE_ENABLED` in `shared/gradescope-switch.ts` hides it, stops its syncs, makes its two API routes answer `maintenance`, removes the `gradescope.com` permission from the extension and changes the legal pages. The code stays. A student who connected it before still sees it in Settings, to disconnect it.

Gradescope has no student API or calendar feed that we could find (2026-12; two of its help pages refused automated reading, so this isn't fully ruled out). The extension reads the student's own course list and course pages with their own session, and the page relays titles, dates and submitted or not.

- **Opt-in.** Nothing is read until the student connects Gradescope in onboarding or in Settings → Plugins.
- **Accepted risk: the terms.** Gradescope's terms ban "scraping", access by means it didn't provide or authorize, and automated tools that send requests faster than a person could; its `robots.txt` disallows `/courses/` and `/account`. To keep the footprint small: only the student's own pages, one request at a time with a 1 s pause, at most 12 courses, at most every 6 hours and only when the student opens or refreshes the app. The connect screens and the terms say this openly. No password, cookie, page or grade leaves the browser. **Ask the Technion or Turnitin (Gradescope's owner) for permission before the public launch.**
- **Its own feed.** `ingest_apply_assignments` counts whatever an import leaves out as missed, so sharing WebWork's `extension` feed would make the two syncs remove each other's assignments.
- **Personal visibility and merging.** Assignments are shared course-wide, but which Technion course a Gradescope course is can be the student's own choice. `gradescope_items` records what each student's own account reported, and only they see it. One Moodle homework is often several Gradescope assignments (one per question): they fold into the Moodle card, per student, so a wrong match never affects anyone else.
- **No manual path.** Without the extension there is no Gradescope, and onboarding says so.

## Consequences

- Students on Chrome/Edge desktop connect Moodle with one sign-in. Everyone else keeps the manual flow.
- Until the Chrome Web Store listing exists, the extension is loaded unpacked (`/app/extension` explains how). Publishing is the owner's step.
- The fixture `launch.php` now answers `303` with the `Location` header, like real Moodle.
