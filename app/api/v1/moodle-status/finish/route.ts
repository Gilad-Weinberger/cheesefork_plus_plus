import { MoodleStatusFinishBody } from "@/shared/contracts/moodle-status";
import { route } from "@/server/http/route";
import { reply } from "@/server/http/respond";
import { track } from "@/server/observability/analytics";
import { finishMoodleStatus } from "@/server/services/moodle-status.service";

/**
 * POST /api/v1/moodle-status/finish: connect submitted tracking from the pasted sign-in link.
 * No idempotency key on purpose: the request carries a secret, and its reply is never stored.
 */
export const POST = route(
  { body: MoodleStatusFinishBody, rateLimit: { name: "moodle_status.finish", max: 10, windowSeconds: 600 } },
  async ({ request, session, body, setCookie }) => {
    const done = await finishMoodleStatus(session, body.pasted, request.headers.get("cookie"), setCookie);
    track(session, "feed_connected", { kind: done.feed.kind, first_sync: done.feed.status });
    if (done.calendarCreated && done.feed.kind === "moodle_ws") track(session, "feed_connected", { kind: "moodle", first_sync: "ok" });
    return reply(done, { status: 201 });
  },
);
