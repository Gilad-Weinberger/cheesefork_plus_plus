"use client";
import { ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { ConnectNotice } from "@/components/connect/ConnectNotice";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api-client/fetcher";
import { useFinishMoodleStatus, useStartMoodleStatus } from "@/lib/api-client/queries";
import { captureMoodleToken, ExtensionError } from "@/lib/extension/bridge";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import { MoodleStatusConnect } from "./MoodleStatusConnect";

type Phase = "idle" | "signing-in" | "connecting" | "error" | "manual";

/**
 * Moodle connection through the companion extension: the same server flow as
 * MoodleStatusConnect (start → sign in → finish), but the extension catches the link,
 * so the student only signs in. The link goes straight to the server and is never kept.
 */
export function MoodleAutoConnect({
  semester,
  onDone,
  onFallback,
  onFailed,
  autoStart = false,
  manual = true,
  compact = false,
  calendarOnly = false,
  onManual,
}: {
  semester: string | undefined;
  onDone: (result: MoodleStatusFinish) => void;
  onFallback?: () => void;
  /** Called when an attempt fails (timeout, closed tab, Moodle or extension error). */
  onFailed?: () => void;
  /** Open the Moodle sign-in as soon as this shows. */
  autoStart?: boolean;
  /** Offer "connect by hand" right here (off when a later step handles it). */
  manual?: boolean;
  /** Inside a task row: the row already says what happens, so no intro paragraph. */
  compact?: boolean;
  /** Only a new calendar link: the server uses the sign-in once and keeps no access key. */
  calendarOnly?: boolean;
  /** What "connect by hand" opens instead of the submitted-tracking guide. */
  onManual?: () => void;
}) {
  const t = useTranslations("onboarding.moodle.auto");
  const to = useTranslations("onboarding");
  const start = useStartMoodleStatus();
  const finish = useFinishMoodleStatus();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const errorText = (e: unknown) => {
    if (e instanceof ExtensionError) return e.code === "not_installed" ? t("errors.notInstalled") : t("errors.extension");
    const code = e instanceof ApiError ? e.code : "generic";
    if (code === "moodle_link_invalid" || code === "moodle_attempt_expired") return t("errors.expired");
    if (code === "feed_auth_failed") return t("errors.auth");
    if (code === "feed_unreachable" || code === "rate_limited") return to(`errors.${code}`);
    return to("errors.generic");
  };

  const run = async () => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    setPhase("signing-in");
    try {
      const { launchUrl } = await start.mutateAsync({ semester, calendarOnly });
      const outcome = await captureMoodleToken(launchUrl, ctrl.signal);
      if (outcome.kind !== "link") {
        setError(outcome.kind === "timeout" ? t("errors.timeout") : t("errors.closed"));
        setPhase("error");
        onFailed?.();
        return;
      }
      setPhase("connecting");
      onDone(await finish.mutateAsync(outcome.link));
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(errorText(e));
      setPhase("error");
      onFailed?.();
    }
  };

  // Auto start once. The timer makes it survive React's development double mount (the first
  // mount's timer is cleared before it fires).
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    const t = setTimeout(() => {
      started.current = true;
      void run();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  const byHand = () => (onManual ? onManual() : setPhase("manual"));

  if (phase === "manual") return <MoodleStatusConnect semester={semester} onDone={onDone} onFallback={onFallback} />;

  return (
    <div className={compact ? "grid gap-3" : "grid gap-4"}>
      {!compact && <p>{t("body")}</p>}
      {/* With autoStart the screen before this one already showed it. */}
      {!autoStart && <ConnectNotice kind="moodle" />}
      <div className="flex flex-wrap items-center gap-3">
        {phase === "signing-in" || phase === "connecting" ? (
          <>
            <span className="inline-flex h-10 items-center gap-2 font-semibold" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {phase === "signing-in" ? t("waiting") : t("connecting")}
            </span>
            {phase === "signing-in" && (
              <button
                type="button"
                className="text-meta text-muted underline"
                onClick={() => {
                  abort.current?.abort();
                  setPhase("idle");
                }}
              >
                {t("cancel")}
              </button>
            )}
          </>
        ) : (
          <>
            <Button onClick={run}>
              <ExternalLink className="size-4" aria-hidden />
              {phase === "error" ? t("retry") : t("start")}
            </Button>
            {/* It started by itself and was cancelled: the other way stays in reach. */}
            {autoStart && manual && phase === "idle" && (
              <button type="button" onClick={byHand} className="text-meta text-muted underline">
                {t("manual")}
              </button>
            )}
          </>
        )}
      </div>
      {phase === "signing-in" && <p className="text-meta text-muted">{t("waitingTip")}</p>}

      <p className="flex items-start gap-2 text-meta text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t(calendarOnly ? "privacyCalendar" : "privacy")}
      </p>

      {error && (
        <div role="alert" className="grid gap-2 rounded-tile bg-overdue-tint p-3 text-overdue-ink">
          <p>{error}</p>
          {manual && (
            <button type="button" onClick={byHand} className="justify-self-start text-meta underline">
              {t("manual")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
