"use client";
import { useQueryClient } from "@tanstack/react-query";
import { AppWindow, CornerDownLeft, Loader2, LogIn, Play, Puzzle, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cheeseforkProblem, useCheeseforkConnect } from "@/components/connect/use-cheesefork-connect";
import { ConnectNotice } from "@/components/connect/ConnectNotice";
import { GrppAutoConnect } from "@/components/connect/GrppAutoConnect";
import { GrppPath } from "@/components/connect/GrppPath";
import { GradescopeCoursePicker } from "@/components/connect/GradescopeCoursePicker";
import { gradescopeError, useGradescopeConnect } from "@/components/connect/use-gradescope-connect";
import { useStartOnce } from "@/components/connect/use-start-once";
import { Button } from "@/components/ui/Button";
import { qk, useActiveSemester, useFeeds, useMe, usePatchMe } from "@/lib/api-client/queries";
import { EXTENSION_STORE_URL } from "@/lib/extension/bridge";
import { useExtension } from "@/lib/extension/use-extension";
import { useWebworkSwitch } from "@/lib/extension/use-webwork-switch";
import { syncWebwork, type WebworkSyncResult } from "@/lib/extension/webwork-sync";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import type { PluginId } from "@/shared/domain/plugins";
import { MoodleAutoConnect } from "./MoodleAutoConnect";
import { OnboardingFrame } from "./OnboardingFrame";
import { TaskList, TaskRow, type TaskState } from "./TaskList";
import { nextStep } from "./steps";
import { useOnboardingFlow } from "./use-path";

type Attempt = "idle" | "failed";
type WebworkState = WebworkSyncResult | "running" | null;

/**
 * The "with the extension" path, one thing at a time: get the extension → what will happen, and
 * Connect → "what to do now" over the list of tools → a summary. Nothing opens until the
 * student clicks Connect. Then, in order and only for the tools they picked: CheeseFork
 * (its Export window, or a sign-in first) → Moodle (one sign-in) → WebWork (in the
 * background) → GR++ (sign in, then Settings → Auto-update) → Gradescope (in the background, or one
 * sign-in; it has no by-hand version, so a failure only points to Settings). Each tab closes by itself and the
 * extension brings this tab back. Whatever doesn't connect here gets its manual step next (see steps.ts).
 */
export function ExtensionStep() {
  const t = useTranslations("onboarding.extension");
  const to = useTranslations("onboarding");
  const tgs = useTranslations("plugins.gradescope");
  const tp = useTranslations("plugins");
  const tcf = useTranslations("onboarding.cheesefork.auto");
  const router = useRouter();
  const qc = useQueryClient();
  const semester = useActiveSemester();
  const me = useMe();
  const feeds = useFeeds();
  const patch = usePatchMe();
  const flow = useOnboardingFlow();
  const { tools } = flow;
  const ext = useExtension(2000);
  const webworkSwitch = useWebworkSwitch();
  const [moodleDone, setMoodleDone] = useState<MoodleStatusFinish | null>(null);
  const [moodle, setMoodle] = useState<Attempt>("idle");
  const [webworkRun, setWebwork] = useState<WebworkState>(null);
  const [grpp, setGrpp] = useState<Attempt>("idle");
  const cheesefork = useCheeseforkConnect(semester);
  const gradescope = useGradescopeConnect(semester);
  // Nothing opens until the student asks: the tabs then open one after another.
  const [started, setStarted] = useState(false);
  // Next keeps a left step mounted, hidden: coming back (maybe with other tools) asks again.
  // One tool tried again after coming back: the list has to stay, without starting the others.
  const [retried, setRetried] = useState(false);
  const open = started || retried;
  useEffect(
    () => () => {
      setStarted(false);
      setRetried(false);
    },
    [],
  );
  const again = (run: () => unknown) => {
    setRetried(true);
    void run();
  };

  const live = (kind: string) => Boolean(feeds.data?.some((f) => f.kind === kind && f.semester === semester && f.status !== "broken" && f.status !== "expired"));
  // A tool the student didn't pick has no row, never runs, and nothing waits for it.
  const picked = (id: PluginId) => tools.includes(id);
  const lastPicked = (["gradescope", "grpp", "webwork", "moodle", "cheesefork"] as const).find(picked);
  const cfConnected = cheesefork.state === "ok" || (cheesefork.state === null && live("cheesefork"));
  const cfProblem = cheeseforkProblem(cheesefork.state);
  const cfFinished = !picked("cheesefork") || cfConnected || cfProblem !== null;
  const moodleConnected = Boolean(moodleDone) || live("moodle_ws");
  const grppConnected = live("grpp");
  const grppSkipped = (me.data?.prefs.skippedOnboardingSteps ?? []).includes("grpp");
  const gsSkipped = (me.data?.prefs.skippedOnboardingSteps ?? []).includes("gradescope");
  const ready = Boolean(ext.installed && semester && feeds.data && me.data);

  // Without Moodle there is nothing to read WebWork with: that counts as finished.
  const webwork: WebworkState = webworkRun ?? (moodle === "failed" && !moodleConnected ? { status: "no-moodle" } : null);
  const moodleFinished = !picked("moodle") || moodleConnected || moodle === "failed";
  const webworkFinished = !picked("webwork") || (webwork !== null && webwork !== "running");
  const grppFinished = !picked("grpp") || grppConnected || grppSkipped || grpp === "failed";
  const gsRun = gradescope.state;
  const gsConnected = (gsRun !== null && gsRun !== "running" && gsRun.status === "ok") || (gsRun === null && live("gradescope"));
  const gsError = gradescopeError(gsRun);
  const gsFinished = !picked("gradescope") || gsConnected || (gsSkipped && gsRun !== "running") || gsError !== null;
  const allFinished = cfFinished && moodleFinished && webworkFinished && grppFinished && gsFinished;
  // The feeds list catches up a moment after connecting: what connected here isn't missing.
  const connectedHere: Partial<Record<PluginId, boolean>> = { cheesefork: cfConnected, moodle: moodleConnected, grpp: grppConnected };
  const needs = flow.needs.filter((id) => !connectedHere[id]);
  const missing = needs.map((id) => tp(`${id}.name`));
  // Didn't work, and there is no by-hand step for it.
  const later = [
    cfProblem === "empty" ? "cheesefork" : null,
    picked("webwork") && webworkRun !== null && webworkRun !== "running" && (webworkRun.status === "failed" || webworkRun.status === "timeout") ? "webwork" : null,
    picked("gradescope") && gsError && !gsConnected ? "gradescope" : null,
  ].filter((id) => id !== null) as PluginId[];

  const skipStep = async (step: "cheesefork" | "grpp" | "gradescope") => {
    const skipped = new Set(me.data?.prefs.skippedOnboardingSteps ?? []);
    skipped.add(step);
    await patch.mutateAsync({ prefs: { skippedOnboardingSteps: [...skipped] } }).catch(() => undefined);
  };

  // 1. CheeseFork: first, so its courses are there for the rest. An empty schedule has nothing to
  // connect by hand either, so it counts as skipped.
  const runCheesefork = async () => {
    if ((await cheesefork.run()) === "empty") await skipStep("cheesefork");
  };
  useStartOnce(started && ready && picked("cheesefork") && !live("cheesefork"), () => void runCheesefork());

  // 3. WebWork: as soon as Moodle is connected; without Moodle there is nothing to read it with.
  const runWebwork = async () => {
    if (!semester) return;
    setWebwork("running");
    try {
      await webworkSwitch.setOff(false);
      const r = await syncWebwork(semester);
      setWebwork(r);
      if (r.status === "ok") void qc.invalidateQueries({ queryKey: qk.items });
    } catch {
      setWebwork({ status: "failed" });
    }
  };
  useStartOnce(started && ready && picked("webwork") && cfFinished && moodleConnected, () => void runWebwork());

  // 5. Gradescope: last, so the courses from CheeseFork and Moodle are there to match with.
  useStartOnce(started && ready && picked("gradescope") && cfFinished && moodleFinished && webworkFinished && grppFinished && !gsSkipped && !live("gradescope"), () => void gradescope.run());

  const next = () => router.push(`/app/onboarding/${nextStep("extension", { ...flow, needs, path: "with" })}`);
  const withoutIt = async () => {
    await patch.mutateAsync({ prefs: { onboardingPath: "without" } }).catch(() => undefined);
    router.push(`/app/onboarding/${nextStep("method", { ...flow, path: "without" })}`);
  };
  const skipGrpp = () => skipStep("grpp");
  const skipGradescope = () => {
    gradescope.cancel();
    void skipStep("gradescope");
  };

  const tm = useTranslations("onboarding.moodle.status");
  const moodleSummary = moodleDone
    ? [moodleDone.calendarCreated ? tm("doneCalendar", { count: moodleDone.assignments }) : null, tm("doneSubmitted", { count: moodleDone.submitted })].filter(Boolean).join(" ")
    : t("alreadyConnected");
  const cfState: TaskState = cfConnected ? "done" : cheesefork.state === "running" ? "active" : cfProblem ? "failed" : "pending";
  const moodleState: TaskState = moodleConnected ? "done" : !started || !ready || !cfFinished ? "pending" : moodle === "failed" ? "failed" : "active";
  const webworkState: TaskState =
    webwork === "running"
      ? "active"
      : webwork === null
        ? "pending"
        : webwork.status === "ok" || webwork.status === "none"
          ? "done"
          : webwork.status === "no-moodle"
            ? "skipped"
            : "failed";
  const grppState: TaskState = grppConnected
    ? "done"
    : grppSkipped
      ? "skipped"
      : !started || !ready || !cfFinished || !moodleFinished || !webworkFinished
        ? "pending"
        : grpp === "failed"
          ? "failed"
          : "active";

  const gsState: TaskState = gsConnected ? "done" : gsRun === "running" ? "active" : gsSkipped ? "skipped" : gsError ? "failed" : "pending";
  const gsAsk = gsRun !== null && gsRun !== "running" && gsRun.status === "ok" ? gsRun.ask.filter((a) => !a.otherTerm) : [];

  // What the student should do now: the one tool that is running, and what didn't work so far.
  const states: Array<[PluginId, TaskState]> = [
    ["cheesefork", cfState],
    ["moodle", moodleState],
    ["webwork", webworkState],
    ["grpp", grppState],
    ["gradescope", gsState],
  ];
  const now = states.find(([id, state]) => picked(id) && state === "active")?.[0] ?? null;
  const failed = states.filter(([id, state]) => picked(id) && state === "failed").map(([id]) => tp(`${id}.name`));
  const left = states.filter(([id, state]) => picked(id) && state !== "done" && state !== "skipped").map(([id]) => tp(`${id}.name`));

  const explain = (
    <div className="grid gap-5">
      <section aria-labelledby="explain-title" className="rounded-tile bg-paper p-5">
        <h2 id="explain-title" className="font-semibold">
          {t("explain.title")}
        </h2>
        <ol className="mt-4 grid gap-4">
          {(
            [
              ["tabs", AppWindow],
              ["signIn", LogIn],
              ["back", CornerDownLeft],
            ] as const
          ).map(([key, Icon]) => (
            <li key={key} className="flex items-start gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-pill bg-surface">
                <Icon className="size-4" />
              </span>
              <span className="pt-1.5">{t(`explain.${key}`)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-meta text-muted">{t("explain.tools", { tools: left.join(", ") })}</p>
      </section>
      {picked("moodle") && !moodleConnected && <ConnectNotice kind="moodle" />}
      {picked("gradescope") && !gsConnected && <ConnectNotice kind="gradescope" />}
      <Button onClick={() => setStarted(true)} disabled={!ready} className="w-full">
        <Play className="size-4" aria-hidden />
        {t("start")}
      </Button>
    </div>
  );

  return (
    <OnboardingFrame
      step="extension"
      title={t("title")}
      subtitle={t("sub")}
      footer={
        allFinished ? (
          <Button onClick={next}>{to("continue")}</Button>
        ) : !ext.installed ? (
          <Button variant="ghost" onClick={withoutIt} disabled={patch.isPending}>
            {t("without")}
          </Button>
        ) : (
          <Button variant="ghost" onClick={next}>
            {t("finishLater")}
          </Button>
        )
      }
    >
      {/* Once started, the list stays mounted whatever the extension answers: its rows run the connections. */}
      {!open && !allFinished && (ext.installed ? explain : <InstallCard />)}
      {open && !allFinished && <WhatNow tool={now} failed={failed} missingExtension={ext.installed === false} />}

      {(open || allFinished) && (
        <TaskList>
          {picked("cheesefork") && (
            <TaskRow
              last={lastPicked === "cheesefork"}
              state={cfState}
              title={tp("cheesefork.name")}
              status={
                cfState === "done"
                  ? t("cheesefork.connected")
                  : cfState === "active"
                    ? tcf("running")
                    : cfProblem
                      ? `${tcf(`error.${cfProblem}`)}${cfProblem === "empty" ? "" : ` ${t("laterByHand")}`}`
                      : t("plan.cheesefork")
              }
              extra={
                cfState === "active" ? (
                  <button type="button" onClick={cheesefork.cancel} className="text-meta text-muted underline">
                    {tcf("cancel")}
                  </button>
                ) : cfState === "failed" ? (
                  <button type="button" onClick={() => again(runCheesefork)} className="inline-flex items-center gap-1 text-meta font-semibold underline">
                    <RotateCcw className="size-3.5" aria-hidden />
                    {t("webwork.retry")}
                  </button>
                ) : undefined
              }
            />
          )}

          {picked("moodle") && (
            <TaskRow
              last={lastPicked === "moodle"}
              state={moodleState}
              title={t("moodleTitle")}
              status={moodleState === "done" ? moodleSummary : moodleState === "pending" ? t("plan.moodle") : moodleState === "failed" ? t("laterByHand") : undefined}
              details={
                moodleState === "active" || moodleState === "failed" ? (
                  <MoodleAutoConnect semester={semester ?? undefined} autoStart compact manual={false} onDone={setMoodleDone} onFailed={() => setMoodle("failed")} />
                ) : undefined
              }
            />
          )}

          {picked("webwork") && (
            <TaskRow
              last={lastPicked === "webwork"}
              state={webworkState}
              title={t("webworkTitle")}
              status={webworkState === "pending" ? t("plan.webwork") : <WebworkStatus state={webwork} />}
              extra={
                webworkState === "failed" ? (
                  <button type="button" onClick={() => again(runWebwork)} className="inline-flex items-center gap-1 text-meta font-semibold underline">
                    <RotateCcw className="size-3.5" aria-hidden />
                    {t("webwork.retry")}
                  </button>
                ) : undefined
              }
            />
          )}

          {picked("grpp") && (
            <TaskRow
              last={lastPicked === "grpp"}
              state={grppState}
              title={t("grppTitle")}
              status={
                grppState === "done"
                  ? t("grppConnected")
                  : grppState === "skipped"
                    ? t("grppSkipped")
                    : grppState === "pending"
                      ? t("plan.grpp")
                      : grppState === "failed"
                        ? t("laterByHand")
                        : undefined
              }
              extra={
                grppState === "pending" ? (
                  <div className="mt-2 grid justify-items-start gap-2">
                    <GrppPath />
                    <button type="button" onClick={skipGrpp} className="text-meta text-muted underline">
                      {to("skipForNow")}
                    </button>
                  </div>
                ) : undefined
              }
              details={
                grppState === "active" || grppState === "failed" ? (
                  <GrppAutoConnect semester={semester} onFailed={() => setGrpp("failed")} onSkip={skipGrpp} />
                ) : undefined
              }
            />
          )}

          {picked("gradescope") && (
            <TaskRow
              last={lastPicked === "gradescope"}
              state={gsState}
              title="Gradescope"
              status={
                gsState === "done"
                  ? gsRun !== null && gsRun !== "running" && gsRun.status === "ok" && gsRun.courses > 0
                    ? t("gradescope.ok", { assignments: gsRun.assignments, courses: gsRun.courses })
                    : t("gradescope.connected")
                  : gsState === "active"
                    ? t("gradescope.running")
                    : gsState === "skipped"
                      ? t("gradescope.skipped")
                      : gsState === "failed"
                        ? `${tgs(`error.${gsError ?? "failed"}`)} ${t("gradescope.later")}`
                        : t("plan.gradescope")
              }
              extra={
                gsState === "done" ? undefined : (
                  <span className="flex flex-wrap items-center gap-3">
                    {gsState === "failed" && (
                      <button type="button" onClick={() => again(gradescope.run)} className="inline-flex items-center gap-1 text-meta font-semibold underline">
                        <RotateCcw className="size-3.5" aria-hidden />
                        {t("webwork.retry")}
                      </button>
                    )}
                    {gsState !== "skipped" && gsState !== "failed" && (
                      <button type="button" onClick={skipGradescope} className="text-meta text-muted underline">
                        {t("gradescope.notMine")}
                      </button>
                    )}
                  </span>
                )
              }
              details={
                gsState === "done" && gsAsk.length > 0 && semester ? (
                  <div className="grid gap-3">
                    <p className="text-meta">{tgs("match.body")}</p>
                    <GradescopeCoursePicker courses={gsAsk} semester={semester} onSaved={() => again(gradescope.run)} />
                  </div>
                ) : undefined
              }
            />
          )}
        </TaskList>
      )}

      {allFinished && (
        <p className="mt-6 rounded-tile bg-paper p-3 text-meta" role="status">
          {missing.length ? t("summary.next", { items: missing.join(", ") }) : later.length ? t("summary.later", { items: later.map((id) => tp(`${id}.name`)).join(", ") }) : t("summary.all")}
        </p>
      )}
    </OnboardingFrame>
  );
}

/** Nothing else is on the page until the extension is there. */
function InstallCard() {
  const t = useTranslations("onboarding.extension");
  return (
    <section aria-labelledby="install-title" className="grid justify-items-start gap-3 rounded-tile bg-paper p-5">
      <h2 id="install-title" className="font-semibold">
        {t("installTitle")}
      </h2>
      <p className="text-meta text-muted">{t("installBody")}</p>
      <a
        href={EXTENSION_STORE_URL ?? "/app/extension"}
        target="_blank"
        rel={EXTENSION_STORE_URL ? "noopener noreferrer" : "noopener"}
        className="inline-flex h-11 items-center gap-2 rounded-pill bg-ink px-5 font-semibold text-bg outline-none hover:opacity-90 focus-visible:shadow-(--focus-ring)"
      >
        <Puzzle className="size-4" aria-hidden />
        {t("get")}
      </a>
      <span className="inline-flex items-center gap-2 text-meta text-muted" role="status">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        {t("waitingInstall")}
      </span>
    </section>
  );
}

/** The one instruction that matters at this moment, over the list. Read aloud when it changes. */
function WhatNow({ tool, failed, missingExtension }: { tool: PluginId | null; failed: string[]; missingExtension: boolean }) {
  const t = useTranslations("onboarding.extension");
  return (
    <section aria-labelledby="now-title" aria-live="polite" className="mb-6 rounded-tile bg-sky p-5 text-sky-ink">
      <h2 id="now-title" className="text-meta font-bold">
        {t("now.title")}
      </h2>
      <p className="mt-1 text-title font-semibold">{missingExtension ? t("now.noExtension") : t(`now.${tool ?? "between"}`)}</p>
      {failed.length > 0 && <p className="mt-2 text-meta">{t("now.failed", { items: failed.join(", ") })}</p>}
    </section>
  );
}

function WebworkStatus({ state }: { state: WebworkState }) {
  const t = useTranslations("onboarding.extension.webwork");
  if (state === null || state === "running") return <>{t("running")}</>;
  if (state.status === "ok") return <>{t("ok", { sets: state.sets, courses: state.courses })}</>;
  if (state.status === "none") return <>{t("none")}</>;
  if (state.status === "no-moodle") return <>{t("noMoodle")}</>;
  return <>{state.status === "timeout" ? t("timeout") : t("failed")}</>;
}
