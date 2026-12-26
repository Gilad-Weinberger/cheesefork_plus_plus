"use client";
import { Loader2, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useCreateFeed } from "@/lib/api-client/queries";
import { ExtensionError, captureGrppLink } from "@/lib/extension/bridge";
import { GrppPath } from "./GrppPath";
import { useStartOnce } from "./use-start-once";

/**
 * GR++ through the extension: GR++ opens by itself; the student signs in and opens Settings → Auto-update.
 * Shared by onboarding (which can skip it) and reconnecting in Settings → Plugins (which can do it by hand).
 */
export function GrppAutoConnect({
  semester,
  onConnected,
  onFailed,
  onSkip,
  onManual,
}: {
  semester: string | null;
  onConnected?: () => void;
  onFailed?: () => void;
  onSkip?: () => void;
  onManual?: () => void;
}) {
  const t = useTranslations("onboarding.extension.grpp");
  const tg = useTranslations("onboarding.grpp");
  const to = useTranslations("onboarding");
  const tm = useTranslations("onboarding.moodle.auto");
  const create = useCreateFeed();
  const [phase, setPhase] = useState<"idle" | "waiting" | "connecting">("idle");
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const fail = (message: string) => {
    setError(message);
    setPhase("idle");
    onFailed?.();
  };

  const run = async () => {
    if (!semester) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    setPhase("waiting");
    try {
      const out = await captureGrppLink(ctrl.signal);
      if (out.kind !== "link") return fail(out.kind === "timeout" ? tg("errors.timeout") : tg("errors.closed"));
      setPhase("connecting");
      const res = await create.mutateAsync({ kind: "grpp", url: out.link, semester });
      if (res.firstSync.result === "failed") {
        // Couldn't reach grades.cs: the link is saved and syncs later. Only a refused link is a bad one.
        const { errorClass } = res.firstSync;
        return fail(errorClass === "network" || errorClass === "upstream" ? to("errors.firstSyncFailed") : tg("errors.auth"));
      }
      setPhase("idle");
      onConnected?.();
    } catch (e) {
      if (ctrl.signal.aborted) return;
      fail(e instanceof ExtensionError && e.code === "bad_request" ? tg("errors.oldExtension") : tg("errors.auth"));
    }
  };
  useStartOnce(true, () => void run());

  return (
    <div className="grid gap-2">
      <GrppPath />
      <div className="flex flex-wrap items-center gap-3">
        {phase === "idle" ? (
          <>
            <Button variant="ghost" onClick={run}>
              <RotateCcw className="size-4" aria-hidden />
              {t("retry")}
            </Button>
            {onSkip && (
              <button type="button" onClick={onSkip} className="text-meta text-muted underline">
                {to("skipForNow")}
              </button>
            )}
            {onManual && (
              <button type="button" onClick={onManual} className="text-meta text-muted underline">
                {tm("manual")}
              </button>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex h-10 items-center gap-2 font-semibold" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {phase === "waiting" ? tg("autoWaiting") : t("connecting")}
            </span>
            {phase === "waiting" && (
              <button
                type="button"
                className="text-meta text-muted underline"
                onClick={() => {
                  abort.current?.abort();
                  fail(tg("errors.closed"));
                }}
              >
                {tg("cancel")}
              </button>
            )}
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-tile bg-overdue-tint p-3 text-meta text-overdue-ink">
          {error}
        </p>
      )}
    </div>
  );
}
