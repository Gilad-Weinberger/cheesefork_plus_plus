"use client";
import { Loader2, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FeedLinkFields, FeedLinkResult, FeedLinkSubmit, useFeedLinkForm } from "@/components/connect/feed-link-form";
import { GrppAutoConnect } from "@/components/connect/GrppAutoConnect";
import { GrppFields, GrppResult, GrppSubmit, useGrppForm } from "@/components/connect/grpp-form";
import { FormError } from "@/components/connect/ConnectParts";
import { cheeseforkProblem, useCheeseforkConnect } from "@/components/connect/use-cheesefork-connect";
import { useStartOnce } from "@/components/connect/use-start-once";
import { MoodleAutoConnect } from "@/components/onboarding/MoodleAutoConnect";
import { MoodleChoice } from "@/components/onboarding/MoodleChoice";
import { MoodleStatusConnect } from "@/components/onboarding/MoodleStatusConnect";
import { Button } from "@/components/ui/Button";
import { useActiveSemester } from "@/lib/api-client/queries";
import { useExtension } from "@/lib/extension/use-extension";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import type { PluginId } from "@/shared/domain/plugins";
import { GradescopeConnect } from "./GradescopeConnect";
import { WebworkConnect } from "./WebworkConnect";

/** Which Moodle connection to make: "choose" asks (a first connection), the others go straight to it. */
export type MoodleWay = "choose" | "moodle" | "moodle_ws";

/** A plugin's connect form, in place. The same forms as onboarding, without the wizard around them. */
export function PluginConnect({ id, way, onConnected }: { id: PluginId; way: MoodleWay; onConnected: (tracking?: MoodleStatusFinish) => void }) {
  switch (id) {
    case "moodle":
      return <MoodleConnect initial={way} onConnected={onConnected} />;
    case "cheesefork":
      return <LinkConnect kind="cheesefork" onConnected={() => onConnected()} />;
    case "grpp":
      return <GrppConnect onConnected={() => onConnected()} />;
    case "webwork":
      return <WebworkConnect onConnected={() => onConnected()} />;
    case "gradescope":
      return <GradescopeConnect onConnected={() => onConnected()} />;
  }
}

/**
 * Connecting again after the student clicked Reconnect. With the extension it starts right away (the site
 * opens in a tab), and the form by hand is one click away. Without it, only the form.
 */
export function PluginReconnect({ id, way, onConnected }: { id: PluginId; way: MoodleWay; onConnected: (tracking?: MoodleStatusFinish) => void }) {
  const semester = useActiveSemester();
  const extension = useExtension();
  const [byHand, setByHand] = useState(false);
  if (extension.installed === null || !semester) return <div className="h-40 animate-pulse rounded-tile bg-paper" />;
  if (extension.installed && !byHand) {
    const manual = () => setByHand(true);
    if (id === "moodle") {
      return way === "moodle_ws" ? (
        <MoodleAutoConnect semester={semester} autoStart onDone={onConnected} />
      ) : (
        <MoodleAutoConnect semester={semester} autoStart calendarOnly onDone={() => onConnected()} onManual={manual} />
      );
    }
    if (id === "cheesefork") return <CheeseforkReconnect semester={semester} onConnected={() => onConnected()} onManual={manual} />;
    if (id === "grpp") return <GrppAutoConnect semester={semester} onConnected={() => onConnected()} onManual={manual} />;
  }
  return <PluginConnect id={id} way={way} onConnected={onConnected} />;
}

function CheeseforkReconnect({ semester, onConnected, onManual }: { semester: string; onConnected: () => void; onManual: () => void }) {
  const t = useTranslations("onboarding.cheesefork.auto");
  const tm = useTranslations("onboarding.moodle.auto");
  const { state, run, cancel } = useCheeseforkConnect(semester);
  const start = () => void run().then((r) => r === "ok" && onConnected());
  useStartOnce(true, start);
  const problem = cheeseforkProblem(state);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {problem ? (
          <>
            <Button onClick={start}>
              <RotateCcw className="size-4" aria-hidden />
              {tm("retry")}
            </Button>
            <button type="button" onClick={onManual} className="text-meta text-muted underline">
              {tm("manual")}
            </button>
          </>
        ) : (
          <>
            <span className="inline-flex min-h-10 items-center gap-2 font-semibold" role="status">
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
              {t("running")}
            </span>
            <button type="button" onClick={cancel} className="text-meta text-muted underline">
              {t("cancel")}
            </button>
          </>
        )}
      </div>
      <FormError>{problem && t(`error.${problem}`)}</FormError>
    </>
  );
}

function LinkConnect({ kind, onConnected }: { kind: "moodle" | "cheesefork"; onConnected: () => void }) {
  const form = useFeedLinkForm(kind, onConnected);
  return (
    <>
      <FeedLinkFields form={form} />
      <FeedLinkResult form={form} />
      <div className="mt-4">
        <FeedLinkSubmit form={form} />
      </div>
    </>
  );
}

function GrppConnect({ onConnected }: { onConnected: () => void }) {
  const form = useGrppForm(onConnected);
  return (
    <>
      <GrppFields form={form} />
      <GrppResult form={form} />
      <div className="mt-4">
        <GrppSubmit form={form} />
      </div>
    </>
  );
}

function MoodleConnect({ initial, onConnected }: { initial: MoodleWay; onConnected: (tracking?: MoodleStatusFinish) => void }) {
  const t = useTranslations("onboarding.moodle");
  const semester = useActiveSemester();
  const extension = useExtension();
  const [way, setWay] = useState(initial);
  if (way === "choose") {
    return (
      <>
        <p className="mb-4 font-semibold">{t("choice.title")}</p>
        <MoodleChoice onBasic={() => setWay("moodle")} onFull={() => setWay("moodle_ws")} />
      </>
    );
  }
  if (way === "moodle") return <LinkConnect kind="moodle" onConnected={() => onConnected()} />;
  const toCalendar = initial === "choose" ? () => setWay("moodle") : undefined;
  return (
    <>
      {/* Wait for the extension's answer: the by-hand guide asks the server for a sign-in link as soon as it shows. */}
      {extension.installed === null ? (
        <div className="h-40 animate-pulse rounded-tile bg-paper" />
      ) : extension.installed ? (
        <MoodleAutoConnect semester={semester ?? undefined} onDone={onConnected} onFallback={toCalendar} />
      ) : (
        <MoodleStatusConnect semester={semester ?? undefined} onDone={onConnected} onFallback={toCalendar} />
      )}
      {toCalendar && (
        <button type="button" onClick={toCalendar} className="mt-4 text-meta text-muted underline">
          {t("status.changedMind")}
        </button>
      )}
    </>
  );
}
