/**
 * The API envelope, error codes and pagination (PRD §10.3). Imported by Route
 * Handlers (validation) and by the client (types, dev-time response checks).
 */
import { z } from "zod";

export const ERROR_STATUS = {
  invalid_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  verification_required: 403,
  csrf: 403,
  not_found: 404,
  method_not_allowed: 405,
  version_conflict: 409,
  conflict: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  validation_failed: 422,
  host_not_allowed: 422,
  invalid_feed_url: 422,
  feed_unreachable: 422,
  feed_auth_failed: 422,
  feed_not_ics: 422,
  past_semester: 422,
  moodle_link_invalid: 422,
  moodle_attempt_expired: 422,
  rate_limited: 429,
  internal: 500,
  upstream_error: 502,
  maintenance: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const MetaSchema = z.object({
  requestId: z.string(),
  partial: z.array(z.string()).optional(),
  nextCursor: z.string().nullable().optional(),
});
export type Meta = z.infer<typeof MetaSchema>;

export const ErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
  meta: z.object({ requestId: z.string() }),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

export function envelope<T extends z.ZodType>(data: T) {
  return z.object({ data, meta: MetaSchema });
}

export const PaginationQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const Uuid = z.uuid();
export const IsoDateTime = z.iso.datetime({ offset: true });
export const IsoDate = z.iso.date();

/** The custom header every mutation must carry (CSRF defense, PRD §10.6). */
export const CSRF_HEADER = "x-cfpp";
export const CSRF_VALUE = "1";
export const IDEMPOTENCY_HEADER = "idempotency-key";
