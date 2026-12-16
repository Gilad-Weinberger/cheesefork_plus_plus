"use client";
import { CheckCircle2, ExternalLink, Link2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api-client/fetcher";
import { previewFeed, useActiveSemester, useCreateFeed, useFeeds, useSemesters } from "@/lib/api-client/queries";
import type { FeedPreview, UserFeedKind } from "@/shared/contracts/feeds";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import { MOODLE_GUIDE } from "./feed-guides";
import { MoodleChoice } from "./MoodleChoice";
import { MoodleStatusConnect, MoodleStatusDone } from "./MoodleStatusConnect";
import { OnboardingFrame } from "./OnboardingFrame";
import { ScreenshotGuide, type GuideStep } from "./ScreenshotGuide";
import { nextStep, type OnboardingStepId } from "./steps";
import { useSkip } from "./use-skip";

type Hint = "notUrl" | "wrongHost" | "pageNotExport" | "otherYear" | null;

const DEV_FIXTURES = process.env.NODE_ENV === "development";

/** Instant, client-side checks for the common mistakes (PRD §5.3 A edge cases). The server re-checks everything. */
export function feedHint(kind: UserFeedKind, raw: string, moodleHost: string | null): Hint {
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.replace(/^webcals?:\/\//i, "https://"));
  } catch {
    return "notUrl";
  }
  if (DEV_FIXTURES && url.origin === "http://localhost:4010") return null;
  if (kind === "moodle") {
    if (!/^moodle\d{2}\.technion\.ac\.il$/i.test(url.hostname)) return "wrongHost";
    if (!url.pathname.includes("export_execute") || !url.searchParams.get("authtoken")) return "pageNotExport";
    if (moodleHost && url.hostname !== moodleHost) return "otherYear";
  }
  if (kind === "cheesefork" && !/cheesefork/i.test(url.hostname)) return "wrongHost";
  return null;
}

export function FeedStep({ kind, step }: { kind: Extract<UserFeedKind, "moodle" | "cheesefork">; step: OnboardingStepId }) {
  const t = useTranslations("onboarding");
  const tf = useTranslations(`onboarding.${kind}`);
  const router = useRouter();
  const inputId = useId();
  const semester = useActiveSemester();
  const sems = useSemesters();
  const feeds = useFeeds();
  const create = useCreateFeed();
  const skip = useSkip(step);
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<FeedPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  // Moodle only: "choose" the way, the plain "calendar" link, or "status" (deadlines + submitted).
  const [mode, setMode] = useState<"choose" | "calendar" | "status">("choose");
  const [statusDone, setStatusDone] = useState<MoodleStatusFinish | null>(null);

  const moodleHost = sems.data?.semesters.find((s) => s.code === semester)?.moodleHost ?? null;
  const hint = feedHint(kind, url, moodleHost);
  const blocking = hint !== null && hint !== "otherYear";
  const existing = feeds.data?.find((f) => f.kind === kind && f.semester === semester);
  const statusFeed = feeds.data?.find((f) => f.kind === "moodle_ws" && f.semester === semester);
  const next = () => router.push(`/app/onboarding/${nextStep(step)}`);

  const errorText = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : "generic";
    const known = ["feed_auth_failed", "feed_not_ics", "feed_unreachable", "host_not_allowed", "invalid_feed_url", "rate_limited"];
    return t(`errors.${known.includes(code) ? code : "generic"}`);
  };

  const check = async () => {
    if (!semester) return;
    setChecking(true);
    setError(null);
    setPreview(null);
    try {
      setPreview(await previewFeed({ kind, url: url.trim(), semester }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  const connect = async () => {
    if (!semester) return;
    setError(null);
    try {
      const res = await create.mutateAsync({ kind, url: url.trim(), semester });
      if (res.firstSync.result === "failed") setError(t("errors.firstSyncFailed"));
      else next();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const showForm = !existing || replace;

  if (kind === "moodle" && !feeds.isPending && (mode === "status" || (mode === "choose" && !existing && !replace))) {
    const ms = (k: "title" | "sub") => (mode === "status" ? tf(`status.${k}`) : tf(`choice.${k}`));
    return (
      <OnboardingFrame
        step={step}
        title={ms("title")}
        subtitle={ms("sub")}
        footer={
          statusDone ? (
            <Button onClick={next}>{t("continue")}</Button>
          ) : (
            <Button variant="ghost" onClick={skip}>
              {t("skipForNow")}
            </Button>
          )
        }
      >
        {mode === "choose" ? (
          <MoodleChoice onBasic={() => setMode("calendar")} onFull={() => setMode("status")} />
        ) : statusDone ? (
          <MoodleStatusDone result={statusDone} />
        ) : (
          <>
            <MoodleStatusConnect semester={semester ?? undefined} onDone={setStatusDone} onFallback={() => setMode("calendar")} />
            <button type="button" onClick={() => setMode("calendar")} className="mt-4 text-meta text-muted underline">
              {tf("status.changedMind")}
            </button>
          </>
        )}
      </OnboardingFrame>
    );
  }

  const b = (chunks: React.ReactNode) => <strong className="font-semibold">{chunks}</strong>;
  const guideSteps: GuideStep[] =
    kind === "moodle"
      ? MOODLE_GUIDE.map((shot, n) => {
          const key = `guide.s${n + 1}` as const;
          return {
            caption: tf.rich(key, { b }),
            alt: tf(`guide.alt${n + 1}` as const),
            shot,
            extra:
              shot === null ? (
                <div className="rounded-input bg-surface p-3">
                  <p className="text-meta text-muted">{tf("guide.urlExampleLabel")}</p>
                  <p dir="ltr" className="mt-1 truncate rounded-input bg-paper px-3 py-2 font-mono text-meta outline-2 outline-dashed outline-lilac">
                    https://{moodleHost ?? "moodle26.technion.ac.il"}/calendar/export_execute.php?userid=…&amp;authtoken=…
                  </p>
                </div>
              ) : undefined,
          };
        })
      : (["step1", "step2", "step3"] as const).map((k) => ({ caption: tf(k), alt: tf(k) }));

  return (
    <OnboardingFrame
      step={step}
      title={tf("title")}
      subtitle={tf("sub")}
      footer={
        <>
          {!existing && (
            <Button variant="ghost" onClick={skip}>
              {kind === "moodle" ? t("skipForNow") : t("skip")}
            </Button>
          )}
          {existing && !replace ? (
            <Button onClick={next}>{t("continue")}</Button>
          ) : preview ? (
            <Button onClick={connect} disabled={create.isPending}>
              {create.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {create.isPending ? t("syncing") : t("connect")}
            </Button>
          ) : (
            <Button onClick={check} disabled={!url.trim() || blocking || checking || !semester}>
              {checking && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t("checkLink")}
            </Button>
          )}
        </>
      }
    >
      {existing && !replace && (
        <div className="flex items-center gap-3 rounded-tile bg-paper p-4">
          <CheckCircle2 className="size-5 text-pickle" aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">{t("connected")}</p>
            <p className="text-meta text-muted" dir="ltr">
              {existing.mask}
            </p>
          </div>
          <Button variant="ghost" onClick={() => setReplace(true)}>
            {t("replaceLink")}
          </Button>
        </div>
      )}
      {kind === "moodle" && existing && !replace && (
        <div className="mt-2 flex items-center gap-3 rounded-tile bg-paper p-4">
          <CheckCircle2 className={`size-5 ${statusFeed ? "text-pickle" : "text-muted"}`} aria-hidden />
          <p className="flex-1 text-meta">{statusFeed ? tf("status.onShort") : tf("status.offShort")}</p>
          {!statusFeed && (
            <Button variant="ghost" onClick={() => setMode("status")}>
              {tf("status.add")}
            </Button>
          )}
        </div>
      )}

      {showForm && (
        <>
          {kind === "moodle" && moodleHost && (
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <a
                href={`https://${moodleHost}/calendar/export.php`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-pill bg-ink px-4 text-body font-semibold text-bg hover:opacity-90"
              >
                <ExternalLink className="size-4" aria-hidden />
                {t("guide.openExport")}
              </a>
              <span className="text-meta text-muted">{t("guide.openExportHint")}</span>
            </div>
          )}
          <ScreenshotGuide steps={guideSteps} />
          <label htmlFor={inputId} className="mt-6 block text-meta font-semibold text-muted">
            {tf("label")}
          </label>
          <div className="mt-1 flex items-center gap-2 rounded-input bg-paper px-3 ring-within">
            <Link2 className="size-4 text-muted" aria-hidden />
            <input
              id={inputId}
              dir="ltr"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setPreview(null);
                setError(null);
              }}
              placeholder={tf("placeholder")}
              aria-invalid={blocking || undefined}
              aria-describedby={`${inputId}-hint`}
              className="h-12 w-full bg-transparent text-body outline-none"
            />
          </div>
          <p id={`${inputId}-hint`} role="status" className={`mt-2 min-h-5 text-meta ${blocking ? "text-overdue-ink" : "text-muted"}`}>
            {hint ? t(`hints.${hint}`) : t("privacy")}
          </p>
        </>
      )}

      {preview && (
        <div className="mt-4 rounded-tile bg-sky p-4 text-sky-ink" role="status">
          <p className="font-semibold">
            {kind === "moodle"
              ? t("foundAssignments", { count: preview.assignments, courses: preview.courses.length })
              : t("foundEvents", { count: preview.events, courses: preview.courses.length })}
          </p>
          {preview.courses.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {preview.courses.map((c) => (
                <li key={`${c.number}-${c.name}`} className="rounded-pill bg-surface/70 px-2.5 py-1 text-meta">
                  {c.number && (
                    <span dir="ltr" className="font-mono">
                      {c.number}{" "}
                    </span>
                  )}
                  {c.name}
                </li>
              ))}
            </ul>
          )}
          {preview.events === 0 && <p className="mt-2 text-meta">{t("emptyCalendar")}</p>}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-tile bg-overdue-tint p-3 text-overdue-ink">
          {error}
        </p>
      )}
    </OnboardingFrame>
  );
}
