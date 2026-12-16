import "server-only";
import { z } from "zod";
import type {
  CreateTaskBody,
  Item,
  ItemDetail,
  ItemsData,
  Notes,
  PatchState,
  PatchTaskBody,
  StateResult,
  SuggestedSlots,
} from "@/shared/contracts/planning";
import { rankFocus, suggestedSessionMinutes } from "@/shared/domain/focus";
import { checkNotesDoc } from "@/shared/domain/notes";
import { findFreeSlots } from "@/shared/domain/slots";
import { applyCoupling, type Status } from "@/shared/domain/status";
import type { Session } from "../auth/session";
import type { Database, Json } from "../db/database.types";
import { AppError, fromDbError, notFound } from "../http/errors";
import { enrolledCourses, resolveSemester, type EnrolledCourse } from "./semester-scope";

type StateRow = Database["public"]["Tables"]["assignment_states"]["Row"];
type AssignmentRow = Database["public"]["Tables"]["assignments"]["Row"];
type TaskRow = Database["public"]["Tables"]["custom_tasks"]["Row"];
type Ref = { kind: "assignment" | "task"; id: string };

const RECENT_MS = 72 * 3600_000;
const REMOVED_VISIBLE_MS = 14 * 86_400_000;
const STATE_COLUMNS = "id, assignment_id, task_id, status, progress, version, notes_version, archived_at";

const recent = (iso: string | null, now: number) => (iso ? now - new Date(iso).getTime() < RECENT_MS : false);
const minutesBetween = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000);

function courseRef(c: EnrolledCourse | undefined) {
  return c ? { id: c.id, number: c.number, nameHe: c.nameHe, nameEn: c.nameEn, colorIndex: c.colorIndex } : null;
}

/** Parses `If-Match: "3"` / `W/"3"` / `3`. */
export function parseIfMatch(header: string | null): number | null {
  if (!header) return null;
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(header.trim());
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------
// Items (sidebar): assignments of enrolled courses + custom tasks
// ---------------------------------------------------------------------------

export async function listItems(session: Session, semesterParam?: string): Promise<ItemsData> {
  const semester = await resolveSemester(session, semesterParam);
  if (!semester) return { items: [], focus: [] };
  const db = session.db;
  const courses = await enrolledCourses(session, semester);
  const byCourse = new Map(courses.map((c) => [c.id, c]));
  const courseIds = courses.map((c) => c.id);
  const now = Date.now();

  const [assignmentsRes, tasksRes, overridesRes, statesRes, estimatesRes, blocksRes] = await Promise.all([
    courseIds.length
      ? db
          .from("assignments")
          .select("*")
          .in("course_id", courseIds)
          .or(`removed_at.is.null,removed_at.gt.${new Date(now - REMOVED_VISIBLE_MS).toISOString()}`)
      : Promise.resolve({ data: [] as AssignmentRow[], error: null }),
    db.from("custom_tasks").select("*").eq("user_id", session.userId).is("deleted_at", null),
    db.from("user_assignment_overrides").select("assignment_id, due_at").eq("user_id", session.userId),
    db.from("assignment_states").select(STATE_COLUMNS).eq("owner_user_id", session.userId).is("archived_at", null),
    db.from("personal_estimates").select("assignment_id, hours").eq("user_id", session.userId),
    db.from("work_blocks").select("assignment_id, task_id, starts_at, ends_at").eq("user_id", session.userId),
  ]);
  for (const r of [assignmentsRes, tasksRes, overridesRes, statesRes, estimatesRes, blocksRes]) {
    if (r.error) throw fromDbError(r.error);
  }

  const overrides = new Map((overridesRes.data ?? []).map((o) => [o.assignment_id, o.due_at]));
  const estimates = new Map((estimatesRes.data ?? []).map((e) => [e.assignment_id, Number(e.hours)]));
  const states = new Map<string, Pick<StateRow, "status" | "progress" | "version">>();
  for (const s of statesRes.data ?? []) states.set((s.assignment_id ?? s.task_id) as string, s);
  const planned = new Map<string, number>();
  for (const b of blocksRes.data ?? []) {
    const key = (b.assignment_id ?? b.task_id) as string;
    planned.set(key, (planned.get(key) ?? 0) + minutesBetween(b.starts_at, b.ends_at));
  }

  const items: Item[] = [];
  for (const a of assignmentsRes.data ?? []) {
    const st = states.get(a.id);
    const personal = overrides.get(a.id) ?? null;
    items.push({
      kind: "assignment",
      id: a.id,
      title: a.title,
      course: courseRef(byCourse.get(a.course_id)),
      source: a.source,
      dueAt: personal ?? a.due_at,
      canonicalDueAt: a.due_at,
      extended: personal !== null && personal !== a.due_at,
      opensAt: a.opens_at,
      url: a.url,
      status: (st?.status ?? "not_started") as Status,
      progress: st?.progress ?? 0,
      version: st?.version ?? 0,
      isNew: recent(a.first_seen_at, now),
      movedAt: recent(a.due_changed_at, now) ? a.due_changed_at : null,
      removed: a.removed_at !== null,
      plannedMinutes: planned.get(a.id) ?? 0,
      estimateHours: estimates.get(a.id) ?? null,
    });
  }
  for (const t of tasksRes.data ?? []) {
    const course = t.course_id ? byCourse.get(t.course_id) : undefined;
    if (t.course_id && !course) continue; // a task for a course in another semester (or hidden)
    const st = states.get(t.id);
    items.push(taskItem(t, course, st, planned.get(t.id) ?? 0, now));
  }
  items.sort((x, y) => (x.dueAt ?? "9999").localeCompare(y.dueAt ?? "9999"));

  const focus = rankFocus(
    items
      .filter((i) => !i.removed)
      .map((i) => ({ id: i.id, status: i.status, progress: i.progress, dueAt: i.dueAt ? new Date(i.dueAt) : null, estimateHours: i.estimateHours })),
    new Date(now),
  );
  return { items, focus };
}

function taskItem(
  t: TaskRow,
  course: EnrolledCourse | undefined,
  st: Pick<StateRow, "status" | "progress" | "version"> | undefined,
  plannedMinutes: number,
  now: number,
): Item {
  return {
    kind: "task",
    id: t.id,
    title: t.title,
    course: courseRef(course),
    source: "task",
    dueAt: t.due_at,
    canonicalDueAt: t.due_at,
    extended: false,
    opensAt: null,
    url: null,
    status: (st?.status ?? "not_started") as Status,
    progress: st?.progress ?? 0,
    version: st?.version ?? 0,
    isNew: recent(t.created_at, now),
    movedAt: null,
    removed: false,
    plannedMinutes,
    estimateHours: t.estimate_hours === null ? null : Number(t.estimate_hours),
  };
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

async function loadState(session: Session, ref: Ref): Promise<StateRow | null> {
  const { data, error } = await session.db
    .from("assignment_states")
    .select("*")
    .eq(ref.kind === "assignment" ? "assignment_id" : "task_id", ref.id)
    .eq("owner_user_id", session.userId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw fromDbError(error);
  return data;
}

async function loadAssignment(session: Session, id: string): Promise<AssignmentRow> {
  const { data, error } = await session.db.from("assignments").select("*").eq("id", id).maybeSingle();
  if (error) throw fromDbError(error, "Assignment");
  if (!data) throw notFound("Assignment");
  return data;
}

async function loadTask(session: Session, id: string): Promise<TaskRow> {
  const { data, error } = await session.db
    .from("custom_tasks")
    .select("*")
    .eq("id", id)
    .eq("user_id", session.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw fromDbError(error, "Task");
  if (!data) throw notFound("Task");
  return data;
}

async function courseById(session: Session, courseId: string | null): Promise<EnrolledCourse | undefined> {
  if (!courseId) return undefined;
  const { data } = await session.db
    .from("enrollments")
    .select("hidden, color_override, courses!inner(id, number, name_he, name_en, color_index)")
    .eq("user_id", session.userId)
    .eq("course_id", courseId)
    .maybeSingle();
  if (!data) return undefined;
  return {
    id: data.courses.id,
    number: data.courses.number,
    nameHe: data.courses.name_he,
    nameEn: data.courses.name_en,
    colorIndex: data.color_override ?? data.courses.color_index,
    hidden: data.hidden,
  };
}

export async function getItem(session: Session, ref: Ref): Promise<ItemDetail> {
  const db = session.db;
  const now = Date.now();
  const [state, blocksRes] = await Promise.all([
    loadState(session, ref),
    db
      .from("work_blocks")
      .select("id, assignment_id, task_id, starts_at, ends_at, note, done")
      .eq("user_id", session.userId)
      .eq(ref.kind === "assignment" ? "assignment_id" : "task_id", ref.id)
      .order("starts_at"),
  ]);
  if (blocksRes.error) throw fromDbError(blocksRes.error);
  const blocks = (blocksRes.data ?? []).map((b) => ({
    id: b.id,
    assignmentId: b.assignment_id,
    taskId: b.task_id,
    startsAt: b.starts_at,
    endsAt: b.ends_at,
    note: b.note,
    done: b.done,
  }));
  const plannedMinutes = blocks.reduce((n, b) => n + minutesBetween(b.startsAt, b.endsAt), 0);

  if (ref.kind === "task") {
    const t = await loadTask(session, ref.id);
    const base = taskItem(t, await courseById(session, t.course_id), state ?? undefined, plannedMinutes, now);
    return {
      ...base,
      descriptionHtml: null,
      versions: [],
      blocks,
      notesVersion: state?.notes_version ?? 0,
      suggestedSessionMinutes: suggestedSessionMinutes(null, base.estimateHours),
      pulse: null,
    };
  }

  const a = await loadAssignment(session, ref.id);
  const [course, overrideRes, estimateRes, versionsRes, pulseRes] = await Promise.all([
    courseById(session, a.course_id),
    db.from("user_assignment_overrides").select("due_at").eq("user_id", session.userId).eq("assignment_id", a.id).maybeSingle(),
    db.from("personal_estimates").select("hours").eq("user_id", session.userId).eq("assignment_id", a.id).maybeSingle(),
    db.from("assignment_versions").select("field, old_value, new_value, detected_at").eq("assignment_id", a.id).order("detected_at", { ascending: false }).limit(50),
    db.rpc("assignment_pulse", { p_assignment_id: a.id }),
  ]);
  if (!course) throw notFound("Assignment"); // enrolled but hidden, or not enrolled
  const personal = overrideRes.data?.due_at ?? null;
  const estimate = estimateRes.data ? Number(estimateRes.data.hours) : null;
  const pulse = (pulseRes.data ?? null) as Record<string, unknown> | null;
  const crowdMedian = typeof pulse?.hoursMedian === "number" ? pulse.hoursMedian : null;
  return {
    kind: "assignment",
    id: a.id,
    title: a.title,
    course: courseRef(course),
    source: a.source,
    dueAt: personal ?? a.due_at,
    canonicalDueAt: a.due_at,
    extended: personal !== null && personal !== a.due_at,
    opensAt: a.opens_at,
    url: a.url,
    status: (state?.status ?? "not_started") as Status,
    progress: state?.progress ?? 0,
    version: state?.version ?? 0,
    isNew: recent(a.first_seen_at, now),
    movedAt: recent(a.due_changed_at, now) ? a.due_changed_at : null,
    removed: a.removed_at !== null,
    plannedMinutes,
    estimateHours: estimate,
    descriptionHtml: a.description_html,
    versions: (versionsRes.data ?? []).map((v) => ({ field: v.field, oldValue: v.old_value, newValue: v.new_value, detectedAt: v.detected_at })),
    blocks,
    notesVersion: state?.notes_version ?? 0,
    suggestedSessionMinutes: suggestedSessionMinutes(crowdMedian, estimate),
    pulse,
  };
}

/** Throws 404 unless the user can see this assignment / owns this task. */
export async function assertVisible(session: Session, ref: Ref): Promise<void> {
  if (ref.kind === "task") await loadTask(session, ref.id);
  else {
    const a = await loadAssignment(session, ref.id);
    if (!(await courseById(session, a.course_id))) throw notFound("Assignment");
  }
}

// ---------------------------------------------------------------------------
// State (status, progress, estimate) with optimistic concurrency
// ---------------------------------------------------------------------------

async function writeState(
  session: Session,
  ref: Ref,
  current: StateRow | null,
  patch: Partial<Pick<StateRow, "status" | "progress" | "notes" | "notes_version" | "manual_override" | "status_source">>,
): Promise<StateRow> {
  const db = session.db;
  if (!current) {
    const insert: Database["public"]["Tables"]["assignment_states"]["Insert"] = {
      assignment_id: ref.kind === "assignment" ? ref.id : null,
      task_id: ref.kind === "task" ? ref.id : null,
      owner_user_id: session.userId,
      updated_by: session.userId,
      version: 1,
      ...patch,
    };
    const { data, error } = await db.from("assignment_states").insert(insert).select("*").single();
    if (error?.code === "23505") throw new AppError("version_conflict");
    if (error) throw fromDbError(error);
    return data;
  }
  const { data, error } = await db
    .from("assignment_states")
    .update({ ...patch, version: current.version + 1, updated_by: session.userId, updated_at: new Date().toISOString() })
    .eq("id", current.id)
    .eq("version", current.version)
    .select("*")
    .maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) throw new AppError("version_conflict");
  return data;
}

export async function patchState(session: Session, ref: Ref, patch: PatchState, ifMatch: number | null): Promise<StateResult> {
  await assertVisible(session, ref);
  const current = await loadState(session, ref);
  const currentVersion = current?.version ?? 0;
  if (ifMatch !== null && ifMatch !== currentVersion) throw new AppError("version_conflict");

  let estimateHours: number | null = null;
  if (patch.estimateHours !== undefined) estimateHours = await setEstimate(session, ref, patch.estimateHours);
  else estimateHours = await getEstimate(session, ref);

  const base = { status: (current?.status ?? "not_started") as Status, progress: current?.progress ?? 0 };
  if (patch.status === undefined && patch.progress === undefined) {
    return { ...base, version: currentVersion, coupled: [], suggestions: [], estimateHours };
  }
  const result = applyCoupling(base, { status: patch.status, progress: patch.progress });
  // Changing a state the Moodle poll set means "you got it wrong": the poll leaves it alone from now on.
  const overridesAuto = current?.status_source === "auto_moodle" || current?.status_source === "manual_over_auto";
  const row = await writeState(session, ref, current, {
    status: result.status,
    progress: result.progress,
    manual_override: true,
    ...(overridesAuto ? { status_source: "manual_over_auto" } : {}),
  });
  return {
    status: row.status as Status,
    progress: row.progress,
    version: row.version,
    coupled: result.coupled,
    suggestions: result.suggestions,
    estimateHours,
  };
}

async function getEstimate(session: Session, ref: Ref): Promise<number | null> {
  if (ref.kind === "task") {
    const t = await loadTask(session, ref.id);
    return t.estimate_hours === null ? null : Number(t.estimate_hours);
  }
  const { data } = await session.db.from("personal_estimates").select("hours").eq("user_id", session.userId).eq("assignment_id", ref.id).maybeSingle();
  return data ? Number(data.hours) : null;
}

async function setEstimate(session: Session, ref: Ref, hours: number | null): Promise<number | null> {
  const db = session.db;
  const rounded = hours === null ? null : Math.round(hours * 2) / 2;
  if (ref.kind === "task") {
    const { error } = await db.from("custom_tasks").update({ estimate_hours: rounded }).eq("id", ref.id).eq("user_id", session.userId);
    if (error) throw fromDbError(error);
    return rounded;
  }
  if (rounded === null) {
    const { error } = await db.from("personal_estimates").delete().eq("user_id", session.userId).eq("assignment_id", ref.id);
    if (error) throw fromDbError(error);
    return null;
  }
  const { error } = await db
    .from("personal_estimates")
    .upsert({ user_id: session.userId, assignment_id: ref.id, hours: rounded, updated_at: new Date().toISOString() }, { onConflict: "user_id,assignment_id" });
  if (error) throw fromDbError(error);
  return rounded;
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export async function getNotes(session: Session, ref: Ref): Promise<Notes> {
  await assertVisible(session, ref);
  const state = await loadState(session, ref);
  return { doc: state?.notes ?? null, version: state?.notes_version ?? 0 };
}

export async function putNotes(session: Session, ref: Ref, doc: unknown, version: number): Promise<Notes> {
  await assertVisible(session, ref);
  const check = checkNotesDoc(doc);
  if (!check.ok) {
    throw check.reason === "too large" ? new AppError("payload_too_large", "Notes are too long") : new AppError("validation_failed", `Notes: ${check.reason}`);
  }
  const current = await loadState(session, ref);
  if ((current?.notes_version ?? 0) !== version) throw new AppError("version_conflict", "Notes changed in another tab");
  const row = await writeState(session, ref, current, { notes: doc as Json, notes_version: version + 1 });
  return { doc: row.notes, version: row.notes_version };
}

// ---------------------------------------------------------------------------
// Custom tasks
// ---------------------------------------------------------------------------

async function assertCourseEnrolled(session: Session, courseId: string | null | undefined): Promise<void> {
  if (!courseId) return;
  if (!(await courseById(session, courseId))) throw new AppError("validation_failed", "Unknown course", { fieldErrors: { courseId: ["unknown"] } });
}

export async function createTask(session: Session, body: z.infer<typeof CreateTaskBody>): Promise<Item> {
  await assertCourseEnrolled(session, body.courseId);
  const { data, error } = await session.db
    .from("custom_tasks")
    .insert({
      user_id: session.userId,
      title: body.title,
      course_id: body.courseId ?? null,
      due_at: body.dueAt ?? null,
      estimate_hours: body.estimateHours ?? null,
    })
    .select("*")
    .single();
  if (error) throw fromDbError(error, "Task");
  return taskItem(data, await courseById(session, data.course_id), undefined, 0, Date.now());
}

export async function patchTask(session: Session, id: string, body: z.infer<typeof PatchTaskBody>): Promise<Item> {
  await loadTask(session, id);
  if (body.courseId !== undefined) await assertCourseEnrolled(session, body.courseId);
  const update: Database["public"]["Tables"]["custom_tasks"]["Update"] = {};
  if (body.title !== undefined) update.title = body.title;
  if (body.courseId !== undefined) update.course_id = body.courseId;
  if (body.dueAt !== undefined) update.due_at = body.dueAt;
  if (body.estimateHours !== undefined) update.estimate_hours = body.estimateHours;
  const { data, error } = await session.db.from("custom_tasks").update(update).eq("id", id).eq("user_id", session.userId).select("*").single();
  if (error) throw fromDbError(error, "Task");
  const state = await loadState(session, { kind: "task", id });
  return taskItem(data, await courseById(session, data.course_id), state ?? undefined, 0, Date.now());
}

export async function deleteTask(session: Session, id: string): Promise<void> {
  await loadTask(session, id);
  const { error } = await session.db.from("custom_tasks").delete().eq("id", id).eq("user_id", session.userId);
  if (error) throw fromDbError(error, "Task");
}

/** "Keep as personal task" for an assignment that disappeared from Moodle. */
export async function keepAsTask(session: Session, assignmentId: string): Promise<Item> {
  const a = await loadAssignment(session, assignmentId);
  const personal = await session.db.from("user_assignment_overrides").select("due_at").eq("user_id", session.userId).eq("assignment_id", a.id).maybeSingle();
  return createTask(session, { title: a.title, courseId: a.course_id, dueAt: personal.data?.due_at ?? a.due_at });
}

// ---------------------------------------------------------------------------
// Suggested slots
// ---------------------------------------------------------------------------

export async function suggestSlots(session: Session, ref: Ref): Promise<SuggestedSlots> {
  const item = await getItem(session, ref);
  const now = new Date();
  const deadline = item.dueAt ? new Date(item.dueAt) : null;
  const until = deadline && deadline > now ? deadline : new Date(now.getTime() + 14 * 86_400_000);
  const [events, blocks] = await Promise.all([
    session.db
      .from("calendar_events")
      .select("starts_at, ends_at, all_day, kind")
      .eq("user_id", session.userId)
      .lt("starts_at", until.toISOString())
      .gt("ends_at", now.toISOString()),
    session.db.from("work_blocks").select("starts_at, ends_at").eq("user_id", session.userId).lt("starts_at", until.toISOString()).gt("ends_at", now.toISOString()),
  ]);
  const busy = [
    ...(events.data ?? []).filter((e) => !e.all_day).map((e) => ({ start: new Date(e.starts_at), end: new Date(e.ends_at) })),
    ...(blocks.data ?? []).map((b) => ({ start: new Date(b.starts_at), end: new Date(b.ends_at) })),
  ];
  const minutes = item.suggestedSessionMinutes;
  const slots = findFreeSlots({ now, deadline: deadline && deadline > now ? deadline : null, minutes, busy, bufferMinutes: 15 });
  return { minutes, slots: slots.map((s) => ({ startsAt: s.start.toISOString(), endsAt: s.end.toISOString() })) };
}
