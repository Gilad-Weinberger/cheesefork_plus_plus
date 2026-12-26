"use client";
import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { CourseSchema, EnrollmentSchema, type Course, type Enrollment, type PutEnrollments } from "@/shared/contracts/courses";
import { CreatedFeedSchema, FeedPreviewSchema, FeedSchema, type CreatedFeed, type Feed, type FeedInput, type FeedPreview } from "@/shared/contracts/feeds";
import { MeSchema, type Me, type PatchMe } from "@/shared/contracts/me";
import { MoodleStatusFinishSchema, MoodleStatusStartSchema, type MoodleStatusFinish, type MoodleStatusStart } from "@/shared/contracts/moodle-status";
import {
  CalendarResponse,
  ItemDetailSchema,
  ItemSchema,
  ItemsResponse,
  NotesSchema,
  StateResultSchema,
  SuggestedSlotsSchema,
  WorkBlockSchema,
  type CalendarItem,
  type Item,
  type ItemDetail,
  type ItemsData,
  type Notes,
  type PatchState,
  type StateResult,
  type SuggestedSlots,
  type WorkBlock,
} from "@/shared/contracts/planning";
import { OauthDecisionSchema, OauthGrantSchema, OauthRequestSchema, type OauthDecision, type OauthGrant, type OauthRequest } from "@/shared/contracts/oauth";
import { SemestersResponse, type SemestersData } from "@/shared/contracts/semesters";
import { forgetGradescopeSync } from "@/lib/extension/gradescope-last-sync";
import { applyCoupling } from "@/shared/domain/status";
import { useGuest } from "@/lib/guest";
import { api } from "./fetcher";

export type ItemKind = "assignment" | "task";
const base = (kind: ItemKind) => (kind === "assignment" ? "/api/v1/assignments" : "/api/v1/tasks");

export const qk = {
  me: ["me"] as const,
  semesters: ["semesters"] as const,
  items: ["items"] as const,
  item: (kind: ItemKind, id: string) => ["item", kind, id] as const,
  notes: (kind: ItemKind, id: string) => ["notes", kind, id] as const,
  slots: (kind: ItemKind, id: string) => ["slots", kind, id] as const,
  calendar: ["calendar"] as const,
  calendarRange: (from: string, to: string) => ["calendar", from, to] as const,
  feeds: ["feeds"] as const,
  grants: ["oauth-grants"] as const,
  enrollments: (semester: string) => ["enrollments", semester] as const,
  courses: (semester: string, q: string) => ["courses", semester, q] as const,
};

/** Everything that shows assignments, tasks or blocks. */
export function invalidatePlanning(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: qk.items });
  void qc.invalidateQueries({ queryKey: qk.calendar });
  void qc.invalidateQueries({ queryKey: ["item"] });
  void qc.invalidateQueries({ queryKey: ["moodle-files"] });
}

export function useMe() {
  const guest = useGuest();
  return useQuery({ queryKey: qk.me, queryFn: ({ signal }) => api<Me>("/api/v1/me", MeSchema, { signal }), enabled: !guest });
}

export function useSemesters() {
  const guest = useGuest();
  return useQuery({
    enabled: !guest,
    queryKey: qk.semesters,
    queryFn: ({ signal }) => api<SemestersData>("/api/v1/semesters", SemestersResponse, { signal }),
    staleTime: 60 * 60_000,
  });
}

/**
 * The semester the app is showing: the profile's choice, else the current one. A choice
 * that has ended gives way to a newer current semester (mirrors server resolveSemester).
 */
export function useActiveSemester(): string | null {
  const me = useMe();
  const sems = useSemesters();
  const chosen = me.data?.currentSemester ?? null;
  const current = sems.data?.current ?? null;
  const past = sems.data?.semesters.find((s) => s.code === chosen)?.isPast ?? false;
  if (chosen && past && current && current > chosen) return current;
  return chosen ?? current;
}

export function usePatchMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: PatchMe) => api<Me>("/api/v1/me", MeSchema, { method: "PATCH", body: patch }),
    onSuccess: (me, patch) => {
      // Themes are saved by useSetTheme: a late answer to another setting must not bring an old one back.
      qc.setQueryData<Me>(qk.me, (old) => ({ ...me, theme: old?.theme ?? me.theme }));
      if (patch.currentSemester) {
        invalidatePlanning(qc);
        void qc.invalidateQueries({ queryKey: ["enrollments"] });
      }
    },
  });
}

// --- items ---------------------------------------------------------------

/** The items query, also for prefetching it before a page needs it. */
export const itemsQuery = queryOptions({
  queryKey: qk.items,
  queryFn: ({ signal }) => api<ItemsData>("/api/v1/assignments", ItemsResponse, { signal }),
});

export function useItems() {
  const guest = useGuest();
  return useQuery({ ...itemsQuery, enabled: !guest });
}

export function useItem(kind: ItemKind, id: string | null) {
  return useQuery({
    queryKey: qk.item(kind, id ?? ""),
    queryFn: ({ signal }) => api<ItemDetail>(`${base(kind)}/${id}`, ItemDetailSchema, { signal }),
    enabled: Boolean(id),
  });
}

/** Status / progress / estimate, optimistic in the sidebar, with the server's coupling result. */
export function usePatchState(kind: ItemKind, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch, version }: { patch: PatchState; version: number }) =>
      api<StateResult>(`${base(kind)}/${id}/state`, StateResultSchema, { method: "PATCH", body: patch, ifMatch: `"${version}"` }),
    onMutate: async ({ patch }) => {
      await qc.cancelQueries({ queryKey: qk.items });
      const prev = qc.getQueryData<ItemsData>(qk.items);
      if (prev) {
        qc.setQueryData<ItemsData>(qk.items, {
          ...prev,
          items: prev.items.map((i) => {
            if (i.id !== id) return i;
            const { status, progress } = applyCoupling(i, { status: patch.status ?? undefined, progress: patch.progress ?? undefined });
            return {
              ...i,
              status,
              progress,
              estimateHours: patch.estimateHours !== undefined ? patch.estimateHours : i.estimateHours,
            };
          }),
        });
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.items, ctx.prev);
    },
    onSettled: () => invalidatePlanning(qc),
  });
}

/** Attach a Gradescope assignment to a Moodle one, separate it (null), or match it automatically again ("auto"). */
export function usePartOf() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, baseId }: { id: string; baseId: string | null }) => api<ItemDetail>(`/api/v1/assignments/${id}/part-of`, ItemDetailSchema, { method: "PUT", body: { baseId } }),
    onSuccess: () => invalidatePlanning(qc),
  });
}

export function useNotes(kind: ItemKind, id: string) {
  return useQuery({
    queryKey: qk.notes(kind, id),
    queryFn: ({ signal }) => api<Notes>(`${base(kind)}/${id}/notes`, NotesSchema, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function fetchNotes(kind: ItemKind, id: string) {
  return api<Notes>(`${base(kind)}/${id}/notes`, NotesSchema);
}

export function saveNotes(kind: ItemKind, id: string, doc: unknown, version: number) {
  return api<Notes>(`${base(kind)}/${id}/notes`, NotesSchema, { method: "PUT", body: { doc, version } });
}

export function useSuggestedSlots(kind: ItemKind, id: string | null, enabled = true) {
  return useQuery({
    queryKey: qk.slots(kind, id ?? ""),
    queryFn: ({ signal }) => api<SuggestedSlots>(`${base(kind)}/${id}/suggested-slots`, SuggestedSlotsSchema, { signal }),
    enabled: Boolean(id) && enabled,
    staleTime: 60_000,
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { title: string; courseId?: string | null; dueAt?: string | null; estimateHours?: number | null }) =>
      api<Item>("/api/v1/tasks", ItemSchema, { method: "POST", body, idempotencyKey: crypto.randomUUID() }),
    onSuccess: () => invalidatePlanning(qc),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/v1/tasks/${id}`, null, { method: "DELETE" }),
    onSuccess: () => invalidatePlanning(qc),
  });
}

export function useKeepAsTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Item>(`/api/v1/assignments/${id}/keep-as-task`, ItemSchema, { method: "POST", idempotencyKey: crypto.randomUUID() }),
    onSuccess: () => invalidatePlanning(qc),
  });
}

// --- calendar & blocks ---------------------------------------------------------

export function useCalendar(from: string | null, to: string | null) {
  const guest = useGuest();
  return useQuery({
    queryKey: qk.calendarRange(from ?? "", to ?? ""),
    queryFn: ({ signal }) => api<{ items: CalendarItem[] }>(`/api/v1/calendar?from=${encodeURIComponent(from!)}&to=${encodeURIComponent(to!)}`, CalendarResponse, { signal }),
    enabled: !guest && Boolean(from && to),
    placeholderData: (prev) => prev,
  });
}

export type NewBlock = { assignmentId?: string; taskId?: string; startsAt: string; endsAt: string; note?: string | null };

export function createBlock(body: NewBlock) {
  return api<WorkBlock>("/api/v1/work-blocks", WorkBlockSchema, { method: "POST", body, idempotencyKey: crypto.randomUUID() });
}
export function patchBlock(id: string, body: { startsAt?: string; endsAt?: string; note?: string | null; done?: boolean }) {
  return api<WorkBlock>(`/api/v1/work-blocks/${id}`, WorkBlockSchema, { method: "PATCH", body });
}
export function deleteBlock(id: string) {
  return api<void>(`/api/v1/work-blocks/${id}`, null, { method: "DELETE" });
}

// --- feeds & courses -------------------------------------------------------------

export function useFeeds() {
  const guest = useGuest();
  return useQuery({ queryKey: qk.feeds, queryFn: ({ signal }) => api<Feed[]>("/api/v1/feeds", z.array(FeedSchema), { signal }), enabled: !guest });
}

export function previewFeed(input: FeedInput) {
  return api<FeedPreview>("/api/v1/feeds/validate", FeedPreviewSchema, { method: "POST", body: input });
}

export function useCreateFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FeedInput) => api<CreatedFeed>("/api/v1/feeds", CreatedFeedSchema, { method: "POST", body: input, idempotencyKey: crypto.randomUUID() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feeds });
      void qc.invalidateQueries({ queryKey: ["enrollments"] });
      invalidatePlanning(qc);
    },
  });
}

export function useDeleteFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/v1/feeds/${id}`, null, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feeds });
      invalidatePlanning(qc);
    },
  });
}

/** Apps the student connected (Claude). */
export function useOauthGrants() {
  const guest = useGuest();
  return useQuery({ queryKey: qk.grants, queryFn: ({ signal }) => api<OauthGrant[]>("/api/v1/oauth/grants", z.array(OauthGrantSchema), { signal }), enabled: !guest });
}

export function useRevokeGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (clientId: string) => api<void>(`/api/v1/oauth/grants/${clientId}`, null, { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.grants }),
  });
}

/** The approval page. A request is good for ten minutes and one answer, so nothing is retried or refetched. */
export function useOauthRequest(id: string | null) {
  return useQuery({
    queryKey: ["oauth-request", id],
    queryFn: ({ signal }) => api<OauthRequest>(`/api/v1/oauth/authorizations/${encodeURIComponent(id ?? "")}`, OauthRequestSchema, { signal }),
    enabled: id !== null,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useOauthDecision() {
  return useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      api<OauthDecision>(`/api/v1/oauth/authorizations/${encodeURIComponent(id)}/decision`, OauthDecisionSchema, { method: "POST", body: { approve } }),
  });
}

/** Submitted tracking, step 1: a one-time Moodle sign-in address (the attempt lives in an httpOnly cookie). */
export function useStartMoodleStatus() {
  return useMutation({
    mutationFn: ({ semester, calendarOnly }: { semester: string | undefined; calendarOnly?: boolean }) =>
      api<MoodleStatusStart>("/api/v1/moodle-status/start", MoodleStatusStartSchema, { method: "POST", body: { ...(semester ? { semester } : {}), ...(calendarOnly ? { calendarOnly } : {}) } }),
  });
}

/** Submitted tracking, step 2: send the pasted link. No idempotency key: the body carries a secret. */
export function useFinishMoodleStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pasted: string) => api<MoodleStatusFinish>("/api/v1/moodle-status/finish", MoodleStatusFinishSchema, { method: "POST", body: { pasted } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feeds });
      void qc.invalidateQueries({ queryKey: ["enrollments"] });
      invalidatePlanning(qc);
    },
  });
}

export function useRefreshFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Feed>(`/api/v1/feeds/${id}/refresh`, FeedSchema, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feeds });
      invalidatePlanning(qc);
    },
  });
}

export function useEnrollments(semester: string | null) {
  return useQuery({
    queryKey: qk.enrollments(semester ?? ""),
    queryFn: ({ signal }) => api<Enrollment[]>(`/api/v1/enrollments?semester=${semester}`, z.array(EnrollmentSchema), { signal }),
    enabled: Boolean(semester),
  });
}

export function usePutEnrollments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PutEnrollments) => api<Enrollment[]>("/api/v1/enrollments", z.array(EnrollmentSchema), { method: "PUT", body }),
    onSuccess: (data, body) => {
      qc.setQueryData(qk.enrollments(body.semester), data);
      forgetGradescopeSync();
      invalidatePlanning(qc);
    },
  });
}

export function useCourseSearch(semester: string | null, q: string) {
  return useQuery({
    queryKey: qk.courses(semester ?? "", q),
    queryFn: ({ signal }) => api<Course[]>(`/api/v1/courses?semester=${semester}&q=${encodeURIComponent(q)}`, z.array(CourseSchema), { signal }),
    enabled: Boolean(semester) && q.trim().length >= 2,
    staleTime: 5 * 60_000,
  });
}
