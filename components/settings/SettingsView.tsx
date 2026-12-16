"use client";
import { ArrowLeft, BookOpen, CalendarSync, CircleCheck, Download, RefreshCw, Shield, Trash2, UserRound, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { CourseListEditor, type DraftCourse } from "@/components/onboarding/CourseListEditor";
import { MoodleStatusConnect, MoodleStatusDone } from "@/components/onboarding/MoodleStatusConnect";
import { Button } from "@/components/ui/Button";
import { Toaster } from "@/components/ui/Toaster";
import { api, ApiError } from "@/lib/api-client/fetcher";
import { useActiveSemester, useDeleteFeed, useEnrollments, useFeeds, useMe, usePatchMe, usePutEnrollments, useRefreshFeed } from "@/lib/api-client/queries";
import { formatDateTime } from "@/lib/format";
import { announce, toast, toastError } from "@/lib/stores/toast";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import { applyTheme } from "@/lib/theme";

const ERROR_CLASSES: string[] = ["auth", "network", "upstream", "parse", "host_drift"];

const SECTIONS = [
  { id: "account", icon: UserRound },
  { id: "feeds", icon: CalendarSync },
  { id: "status", icon: CircleCheck },
  { id: "courses", icon: BookOpen },
  { id: "privacy", icon: Shield },
] as const satisfies ReadonlyArray<{ id: string; icon: LucideIcon }>;
type SectionId = (typeof SECTIONS)[number]["id"];

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => window.location.hash.slice(1);

/** The section in the URL hash (so /app/settings#feeds deep-links), else Account. */
function useActiveSection(): SectionId {
  const hash = useSyncExternalStore(subscribeHash, readHash, () => "");
  return SECTIONS.find((s) => s.id === hash)?.id ?? "account";
}

/** Settings (PRD §5.6): one section at a time, picked from a floating rail on the inline-start edge. */
export function SettingsView() {
  const t = useTranslations("settings");
  const active = useActiveSection();
  return (
    <div className="w-full self-start pb-24 sm:pb-10 sm:ps-20">
      <div className="mx-auto grid w-full max-w-2xl gap-4">
        <Link href="/app" className="inline-flex w-fit items-center gap-1.5 rounded-pill px-3 py-1.5 text-meta font-semibold text-muted hover:bg-surface">
          <ArrowLeft className="rtl-flip size-4" aria-hidden /> {t("back")}
        </Link>
        <h1 className="font-display text-display font-black">{t("title")}</h1>
        {active === "account" && <Account />}
        {active === "feeds" && <Feeds />}
        {active === "status" && <SubmittedTracking />}
        {active === "courses" && <Courses />}
        {active === "privacy" && <Privacy />}
      </div>
      <SettingsRail active={active} />
      <Toaster />
    </div>
  );
}

/**
 * A thin floating rail, fixed to the inline-start edge: the right edge in Hebrew, as the owner asked.
 * Icons only; the label slides out on hover or keyboard focus. On phones it is a bottom bar.
 */
function SettingsRail({ active }: { active: SectionId }) {
  const t = useTranslations("settings");
  return (
    <nav
      aria-label={t("sections")}
      className="fixed inset-x-3 bottom-3 z-30 flex justify-around gap-1 rounded-card bg-surface p-1.5 shadow-md sm:inset-x-auto sm:start-3 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:flex-col sm:justify-start"
    >
      {SECTIONS.map(({ id, icon: Icon }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={active === id ? "page" : undefined}
          className="group/rail relative grid size-11 place-items-center rounded-tile text-muted outline-none hover:bg-paper hover:text-ink focus-visible:shadow-(--focus-ring) aria-[current=page]:bg-ink aria-[current=page]:text-bg"
        >
          <Icon className="size-5" aria-hidden />
          <span className="sr-only sm:not-sr-only sm:pointer-events-none sm:absolute sm:top-1/2 sm:start-full sm:ms-2 sm:-translate-y-1/2 sm:rounded-pill sm:bg-ink sm:px-3 sm:py-1 sm:text-meta sm:font-semibold sm:whitespace-nowrap sm:text-bg sm:opacity-0 sm:shadow-md sm:transition-opacity sm:duration-(--dur-fast) sm:group-hover/rail:opacity-100 sm:group-focus-visible/rail:opacity-100">
            {t(id)}
          </span>
        </a>
      ))}
    </nav>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 rounded-card bg-surface p-6 shadow-sm">
      <h2 id={`${id}-title`} className="font-display text-title font-black">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="text-meta font-semibold text-muted">{label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className="rounded-pill bg-paper px-4 py-1.5 text-meta font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Account() {
  const t = useTranslations("settings");
  const ts = useTranslations("shell.theme");
  const me = useMe();
  const patch = usePatchMe();
  if (!me.data) return <div className="h-48 animate-pulse rounded-card bg-surface" />;
  return (
    <Section id="account" title={t("account")}>
      <div className="grid gap-5">
        <Choice
          label={t("language")}
          value={me.data.locale}
          options={[
            { value: "he", label: "עברית" },
            { value: "en", label: "English" },
          ]}
          onChange={async (l) => {
            await patch.mutateAsync({ locale: l });
            window.location.reload();
          }}
        />
        <Choice
          label={t("theme")}
          value={me.data.theme}
          options={(["light", "dark", "system"] as const).map((v) => ({ value: v, label: ts(v) }))}
          onChange={(th) => {
            applyTheme(th);
            patch.mutate({ theme: th });
          }}
        />
        <Choice
          label={t("gender")}
          value={me.data.grammaticalGender}
          options={(["f", "m", "plural"] as const).map((v) => ({ value: v, label: t(`genderOption.${v}`) }))}
          onChange={(g) => patch.mutate({ grammaticalGender: g })}
        />
        <p className="text-meta text-muted">{t("genderHint")}</p>
      </div>
    </Section>
  );
}

function Feeds() {
  const t = useTranslations("settings");
  const locale = useLocale();
  const feeds = useFeeds();
  const del = useDeleteFeed();
  const refresh = useRefreshFeed();
  const [confirm, setConfirm] = useState<string | null>(null);
  // Submitted tracking has its own section.
  const calendars = (feeds.data ?? []).filter((f) => f.kind !== "moodle_ws");
  return (
    <Section id="feeds" title={t("feeds")}>
      {feeds.isPending ? (
        <div className="h-20 animate-pulse rounded-tile bg-paper" />
      ) : calendars.length === 0 ? (
        <p className="text-muted">{t("noFeeds")}</p>
      ) : (
        <ul className="grid gap-2">
          {calendars.map((f) => {
            const bad = f.status === "broken" || f.status === "expired";
            return (
              <li key={f.id} className="rounded-tile bg-paper p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t(`kind.${f.kind}`)}</span>
                  <span className={`rounded-pill px-2 py-0.5 text-meta font-semibold ${f.status === "ok" ? "bg-(--status-final-bg) text-(--status-final-ink)" : "bg-overdue-tint text-overdue-ink"}`}>{t(`feedStatus.${f.status}`)}</span>
                  <span className="text-meta text-muted" dir="ltr">
                    {f.mask}
                  </span>
                </div>
                <p className="mt-1 text-meta text-muted">
                  {f.lastOkAt ? t("lastSync", { when: formatDateTime(f.lastOkAt, locale) }) : t("neverSynced")}
                  {f.lastErrorClass && ` · ${t(`errorClass.${ERROR_CLASSES.includes(f.lastErrorClass) ? f.lastErrorClass : "other"}`)}`}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {bad || f.status === "degraded" ? (
                    <Link href={`/app/onboarding/${f.kind === "cheesefork" ? "cheesefork" : "moodle"}`} className="rounded-pill bg-ink px-4 py-1.5 text-meta font-semibold text-bg">
                      {t("reconnect")}
                    </Link>
                  ) : null}
                  {!bad && (
                    <button
                      type="button"
                      disabled={refresh.isPending}
                      onClick={() => refresh.mutate(f.id, { onSuccess: () => announce(t("synced")), onError: () => toastError(t("syncFailed")) })}
                      className="flex items-center gap-1.5 rounded-pill bg-surface px-4 py-1.5 text-meta font-semibold"
                    >
                      <RefreshCw className={`size-4 ${refresh.isPending ? "animate-spin" : ""}`} aria-hidden /> {t("syncNow")}
                    </button>
                  )}
                  {confirm === f.id ? (
                    <>
                      <button type="button" onClick={() => del.mutate(f.id, { onSuccess: () => toast(t("feedDeleted")) })} className="rounded-pill bg-overdue-tint px-4 py-1.5 text-meta font-semibold text-overdue-ink">
                        {t("confirmDisconnect")}
                      </button>
                      <button type="button" onClick={() => setConfirm(null)} className="rounded-pill px-3 py-1.5 text-meta text-muted">
                        {t("cancel")}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirm(f.id)} className="ms-auto flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-meta font-semibold text-overdue-ink hover:bg-overdue-tint">
                      <Trash2 className="size-4" aria-hidden /> {t("disconnect")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/app/onboarding/moodle" className="rounded-pill bg-paper px-4 py-1.5 text-meta font-semibold">
          {t("addMoodle")}
        </Link>
        <Link href="/app/onboarding/cheesefork" className="rounded-pill bg-paper px-4 py-1.5 text-meta font-semibold">
          {t("addCheesefork")}
        </Link>
      </div>
    </Section>
  );
}

/** Submitted tracking (Moodle web-service token): status, connect or reconnect, disconnect. */
function SubmittedTracking() {
  const t = useTranslations("settings.statusSection");
  const ts = useTranslations("settings");
  const locale = useLocale();
  const semester = useActiveSemester();
  const feeds = useFeeds();
  const del = useDeleteFeed();
  const [connecting, setConnecting] = useState(false);
  const [done, setDone] = useState<MoodleStatusFinish | null>(null);
  const [confirm, setConfirm] = useState(false);
  const feed = feeds.data?.find((f) => f.kind === "moodle_ws" && f.semester === semester);
  const bad = feed && (feed.status === "broken" || feed.status === "expired");
  return (
    <Section id="status" title={ts("status")}>
      {feeds.isPending ? (
        <div className="h-20 animate-pulse rounded-tile bg-paper" />
      ) : (
        <div className="grid gap-4">
          {feed ? (
            <div className="rounded-tile bg-paper p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t("on")}</span>
                <span className={`rounded-pill px-2 py-0.5 text-meta font-semibold ${feed.status === "ok" ? "bg-(--status-final-bg) text-(--status-final-ink)" : "bg-overdue-tint text-overdue-ink"}`}>{ts(`feedStatus.${feed.status}`)}</span>
                <span className="text-meta text-muted" dir="ltr">
                  {feed.mask}
                </span>
              </div>
              <p className="mt-1 text-meta text-muted">{feed.lastOkAt ? t("lastCheck", { when: formatDateTime(feed.lastOkAt, locale) }) : ts("neverSynced")}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {!connecting && (
                  <button type="button" onClick={() => (setConnecting(true), setDone(null))} className={`rounded-pill px-4 py-1.5 text-meta font-semibold ${bad ? "bg-ink text-bg" : "bg-surface"}`}>
                    {ts("reconnect")}
                  </button>
                )}
                {confirm ? (
                  <>
                    <button
                      type="button"
                      onClick={() => del.mutate(feed.id, { onSuccess: () => (setConfirm(false), toast(t("disconnected"))) })}
                      className="rounded-pill bg-overdue-tint px-4 py-1.5 text-meta font-semibold text-overdue-ink"
                    >
                      {ts("confirmDisconnect")}
                    </button>
                    <button type="button" onClick={() => setConfirm(false)} className="rounded-pill px-3 py-1.5 text-meta text-muted">
                      {ts("cancel")}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirm(true)} className="ms-auto flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-meta font-semibold text-overdue-ink hover:bg-overdue-tint">
                    <Trash2 className="size-4" aria-hidden /> {ts("disconnect")}
                  </button>
                )}
              </div>
              {confirm && <p className="mt-2 text-meta text-muted">{t("disconnectNote")}</p>}
            </div>
          ) : (
            !connecting && (
              <div className="grid gap-3">
                <p className="text-muted">{t("off")}</p>
                <Button className="w-fit" onClick={() => (setConnecting(true), setDone(null))}>
                  {t("add")}
                </Button>
              </div>
            )
          )}
          {done && <MoodleStatusDone result={done} />}
          {connecting && (
            <div className="rounded-tile bg-paper p-4">
              <MoodleStatusConnect semester={semester ?? undefined} onDone={(r) => (setDone(r), setConnecting(false))} />
              <button type="button" onClick={() => setConnecting(false)} className="mt-4 text-meta text-muted underline">
                {ts("cancel")}
              </button>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function Courses() {
  const t = useTranslations("settings");
  const semester = useActiveSemester();
  const enrollments = useEnrollments(semester);
  const put = usePutEnrollments();
  const [draft, setDraft] = useState<DraftCourse[] | null>(null);
  const current = draft ?? (enrollments.data ?? []).map((e) => ({ course: e.course, colorIndex: e.colorIndex, source: e.source, on: !e.hidden }));
  return (
    <Section id="courses" title={t("courses")}>
      {!semester || enrollments.isPending ? (
        <div className="h-24 animate-pulse rounded-tile bg-paper" />
      ) : (
        <>
          <CourseListEditor semester={semester} draft={current} onChange={setDraft} />
          {draft && (
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDraft(null)}>
                {t("cancel")}
              </Button>
              <Button
                disabled={put.isPending}
                onClick={() =>
                  put.mutate(
                    { semester, courses: current.filter((d) => d.on).map((d) => ({ courseId: d.course.id })) },
                    { onSuccess: () => (setDraft(null), announce(t("saved"))), onError: () => toastError(t("saveFailed")) },
                  )
                }
              >
                {t("save")}
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function Privacy() {
  const t = useTranslations("settings");
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<0 | 1>(0);
  const [busy, setBusy] = useState(false);
  const word = t("deleteWord");
  return (
    <Section id="privacy" title={t("privacy")}>
      <p className="text-body text-muted">{t("exportBody")}</p>
      <a href="/api/v1/me/export" className="mt-3 inline-flex items-center gap-2 rounded-pill bg-paper px-4 py-2 text-meta font-semibold" download>
        <Download className="size-4" aria-hidden /> {t("export")}
      </a>
      <hr className="my-6 border-line" />
      <h3 className="font-semibold text-overdue-ink">{t("deleteTitle")}</h3>
      <p className="mt-1 text-body text-muted">{t("deleteBody")}</p>
      {step === 0 ? (
        <Button variant="danger" className="mt-3" onClick={() => setStep(1)}>
          {t("deleteStart")}
        </Button>
      ) : (
        <div className="mt-3 grid gap-2 rounded-tile bg-overdue-tint p-4 text-overdue-ink">
          <label className="text-meta font-semibold">
            {t("deleteConfirm", { word })}
            <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1 h-10 w-full rounded-input bg-surface px-3 text-ink outline-none focus:shadow-(--focus-ring)" autoComplete="off" />
          </label>
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="bg-overdue-ink! text-off-white!"
              disabled={typed.trim() !== word || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api("/api/v1/me", null, { method: "DELETE", body: { confirm: "DELETE" } });
                  window.location.assign("/");
                } catch (e) {
                  toastError(e instanceof ApiError ? e.message : t("deleteFailed"));
                  setBusy(false);
                }
              }}
            >
              {t("deleteFinal")}
            </Button>
            <Button variant="ghost" onClick={() => (setStep(0), setTyped(""))}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}
