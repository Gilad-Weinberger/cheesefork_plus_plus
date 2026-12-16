import "server-only";
import { createHash } from "node:crypto";

/**
 * Structured JSON logs with an allow-list mindset: anything that looks like a
 * secret, URL with credentials, token or email is redacted (PRD §10.6, §12.8).
 */
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const REDACT_KEY = /(url|token|secret|password|passwd|authorization|cookie|email|key|verifier|code)$/i;
const SAFE_KEYS = new Set(["requestId", "route", "status", "durationMs", "errorCode", "method", "kind", "count", "feedId", "runId", "host"]);
const JWT_LIKE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const SB_KEY_LIKE = /sb_(secret|publishable)_[A-Za-z0-9_-]+/g;
const AUTHTOKEN_PARAM = /(authtoken|token|password|key)=([^&\s"]+)/gi;
// Moodle session cookies and form keys, e.g. in pasted response headers.
const MOODLE_SESSION = /(MoodleSession\w*|sesskey)=([^;&\s"]+)/gi;
const EMAIL_LIKE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function redactString(value: string): string {
  return value
    .replace(JWT_LIKE, "[jwt]")
    .replace(SB_KEY_LIKE, "[key]")
    .replace(AUTHTOKEN_PARAM, "$1=[redacted]")
    .replace(MOODLE_SESSION, "$1=[redacted]")
    .replace(EMAIL_LIKE, "[email]");
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth]";
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = !SAFE_KEYS.has(k) && REDACT_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Stable, non-reversible id for logs and analytics (never the raw user id). */
export function hashId(id: string): string {
  return createHash("sha256").update(`cfpp:${id}`).digest("hex").slice(0, 16);
}

function write(level: Level, message: string, fields: Fields): void {
  const line = JSON.stringify({ level, time: new Date().toISOString(), message: redactString(message), ...(redact(fields) as Fields) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else if (process.env.NODE_ENV !== "test") console.log(line);
}

export interface Logger {
  debug(message: string, fields?: Fields): void;
  info(message: string, fields?: Fields): void;
  warn(message: string, fields?: Fields): void;
  error(message: string, fields?: Fields): void;
  child(fields: Fields): Logger;
}

export function createLogger(base: Fields = {}): Logger {
  return {
    debug: (m, f = {}) => {
      if (process.env.NODE_ENV === "development") write("debug", m, { ...base, ...f });
    },
    info: (m, f = {}) => write("info", m, { ...base, ...f }),
    warn: (m, f = {}) => write("warn", m, { ...base, ...f }),
    error: (m, f = {}) => write("error", m, { ...base, ...f }),
    child: (f) => createLogger({ ...base, ...f }),
  };
}

export const logger = createLogger();
