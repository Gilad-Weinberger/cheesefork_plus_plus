import { z } from "zod";
import { SEMESTER_CODE_RE } from "../domain/semester";
import { FeedSchema } from "./feeds";

/**
 * Submitted tracking (Phase B). The student signs in to Moodle's mobile sign-in page and
 * pastes back the link it ends on. Only the web-service token inside it is kept (in Vault).
 */
export const MoodleStatusStartBody = z
  .object({
    semester: z.string().regex(SEMESTER_CODE_RE).optional(),
    /** Only a new calendar link (deadlines): the access key is used for that once and never stored. */
    calendarOnly: z.boolean().optional(),
  })
  .strict();

export const MoodleStatusStartSchema = z.object({
  /** Moodle's mobile sign-in page for this attempt. */
  launchUrl: z.url(),
  host: z.string(),
});
export type MoodleStatusStart = z.infer<typeof MoodleStatusStartSchema>;

export const MoodleStatusFinishBody = z
  .object({
    /** The copied link, or all the copied response headers: the server finds the link. */
    pasted: z.string().min(10).max(20_000),
  })
  .strict();

export const MoodleStatusFinishSchema = z.object({
  /** The connection made: submitted tracking, or the calendar when only that was asked for. */
  feed: FeedSchema,
  /** True when this connection also set up the student's Moodle calendar (deadlines). */
  calendarCreated: z.boolean(),
  assignments: z.number().int(),
  submitted: z.number().int(),
});
export type MoodleStatusFinish = z.infer<typeof MoodleStatusFinishSchema>;
