import { z } from "zod";
import { SEMESTER_CODE_RE } from "../domain/semester";

/** Feed kinds a user can add in M1 (GR++ and the extension come in M2). */
export const USER_FEED_KINDS = ["moodle", "cheesefork", "ics"] as const;
export type UserFeedKind = (typeof USER_FEED_KINDS)[number];

export const FeedSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["moodle", "grpp", "cheesefork", "ics", "extension", "moodle_ws"]),
  semester: z.string().nullable(),
  mask: z.string(),
  host: z.string(),
  status: z.enum(["ok", "degraded", "broken", "expired", "disabled"]),
  lastOkAt: z.string().nullable(),
  lastPolledAt: z.string().nullable(),
  lastErrorClass: z.string().nullable(),
  nextPollAt: z.string(),
  createdAt: z.string(),
});
export type Feed = z.infer<typeof FeedSchema>;

export const FeedBody = z
  .object({
    kind: z.enum(USER_FEED_KINDS),
    url: z.string().trim().min(10).max(2000),
    semester: z.string().regex(SEMESTER_CODE_RE),
  })
  .strict();
export type FeedInput = z.infer<typeof FeedBody>;

export const FeedPreviewSchema = z.object({
  events: z.number().int(),
  assignments: z.number().int(),
  courses: z.array(z.object({ number: z.string().nullable(), name: z.string(), known: z.boolean() })),
});
export type FeedPreview = z.infer<typeof FeedPreviewSchema>;

export const CreatedFeedSchema = z.object({
  feed: FeedSchema,
  firstSync: z.object({ result: z.string(), items: z.number().int().optional(), errorClass: z.string().optional() }),
});
export type CreatedFeed = z.infer<typeof CreatedFeedSchema>;
