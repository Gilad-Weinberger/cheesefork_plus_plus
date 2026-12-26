import { MoodleStatusStartBody } from "@/shared/contracts/moodle-status";
import { route } from "@/server/http/route";
import { reply } from "@/server/http/respond";
import { startMoodleStatus } from "@/server/services/moodle-status.service";

/** POST /api/v1/moodle-status/start: a one-time Moodle sign-in address for submitted tracking. */
export const POST = route(
  { body: MoodleStatusStartBody, rateLimit: { name: "moodle_status.start", max: 10, windowSeconds: 600 } },
  async ({ session, body, setCookie }) => reply(await startMoodleStatus(session, body.semester, setCookie, body.calendarOnly)),
);
