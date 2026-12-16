/**
 * Which Moodle activities the student has already submitted, from two Moodle web-service
 * answers. Moodle builds the dashboard timeline ("action events") from each activity's
 * own callback, and an assignment drops out of it once it is submitted. So:
 *
 * - an event still in the action list          → pending
 * - an assignment due event not in the list     → submitted
 * - a quiz close event not in the list          → ask mod_quiz_get_user_attempts (a closed
 *                                                 quiz leaves the list whether or not it was
 *                                                 attempted)
 * - anything else (teacher events, forums, …)  → no opinion
 *
 * Teachers get no action events in their courses. If the action list is empty while several
 * assignments are still ahead, the answer is not trustworthy, so nothing is reported.
 * Pure, shared with the unit tests.
 */

export interface MoodleCalendarEvent {
  id: number;
  modulename?: string | null;
  eventtype?: string | null;
  instance?: number | null;
  timesort?: number | null;
  timestart?: number | null;
}

export interface QuizCheck {
  eventId: string;
  quizId: number;
}

export interface SubmissionClassification {
  submitted: string[];
  pending: string[];
  quizChecks: QuizCheck[];
  /** True when the answer looked like a teacher's view and was ignored. */
  untrusted: boolean;
}

/** Upcoming assignments that must be missing from an empty action list before we distrust it. */
export const UNTRUSTED_EMPTY_MIN = 3;

export function classifySubmissions(events: readonly MoodleCalendarEvent[], actionIds: ReadonlySet<number>, nowSec: number): SubmissionClassification {
  const out: SubmissionClassification = { submitted: [], pending: [], quizChecks: [], untrusted: false };
  const relevant = events.filter((e) => (e.modulename === "assign" && e.eventtype === "due") || (e.modulename === "quiz" && e.eventtype === "close"));

  const ahead = relevant.filter((e) => e.modulename === "assign" && (e.timesort ?? e.timestart ?? 0) > nowSec).length;
  if (actionIds.size === 0 && ahead >= UNTRUSTED_EMPTY_MIN) return { ...out, untrusted: true };

  for (const e of relevant) {
    const id = String(e.id);
    if (actionIds.has(e.id)) out.pending.push(id);
    else if (e.modulename === "assign") out.submitted.push(id);
    else if (e.instance) out.quizChecks.push({ eventId: id, quizId: e.instance });
  }
  return out;
}

/** The poll interval: tighter when one of the student's open Moodle items is due within a day. */
export function statusIntervalMinutes(pendingDueTimesSec: readonly number[], nowSec: number): number {
  return pendingDueTimesSec.some((t) => t > nowSec && t - nowSec < 24 * 3600) ? 10 : 30;
}
