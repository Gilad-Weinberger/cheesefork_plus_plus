"use client";
import { Check, Copy, ExternalLink, Laptop, Loader2, RotateCcw, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ConnectNotice } from "@/components/connect/ConnectNotice";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api-client/fetcher";
import { useFinishMoodleStatus, useStartMoodleStatus } from "@/lib/api-client/queries";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";

const FAILS_BEFORE_FALLBACK = 3;

/**
 * Submitted tracking, the guided part. The student opens a one-time Moodle sign-in link and
 * signs in, opens the Network panel in that tab, then opens the same link there again (now
 * signed in, Moodle answers straight away and the panel records the redirect that carries
 * the token) and copies that request's response headers back.
 * The pasted text goes to the server once and is cleared from the box right after,
 * whatever the answer. No idempotency key, so nothing about it is cached.
 */
export function MoodleStatusConnect({
  semester,
  onDone,
  onFallback,
}: {
  semester: string | undefined;
  onDone: (result: MoodleStatusFinish) => void;
  /** Offered after a few failed tries: switch to the calendar-link-only way. */
  onFallback?: () => void;
}) {
  const t = useTranslations("onboarding.moodle.status");
  const to = useTranslations("onboarding");
  const pasteId = useId();
  const start = useStartMoodleStatus();
  const finish = useFinishMoodleStatus();
  const [launchUrl, setLaunchUrl] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fails, setFails] = useState(0);
  const [copied, setCopied] = useState(false);

  const errorText = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : "generic";
    if (code === "moodle_link_invalid") return t("errors.linkInvalid");
    if (code === "moodle_attempt_expired") return t("errors.expired");
    if (code === "feed_auth_failed") return t("errors.auth");
    if (code === "feed_unreachable" || code === "rate_limited") return to(`errors.${code}`);
    return to("errors.generic");
  };

  const getLink = async () => {
    setError(null);
    setCopied(false);
    try {
      setLaunchUrl((await start.mutateAsync({ semester })).launchUrl);
    } catch (e) {
      setError(errorText(e));
    }
  };

  // The link is made as soon as this guide shows (once, also under Strict Mode's double effects).
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void getLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyLink = async () => {
    if (!launchUrl) return;
    try {
      await navigator.clipboard.writeText(launchUrl);
      setCopied(true);
    } catch {
      // Clipboard blocked: the link stays selectable in the box.
    }
  };

  const connect = async () => {
    setError(null);
    const value = pasted;
    setPasted("");
    try {
      onDone(await finish.mutateAsync(value));
    } catch (e) {
      setFails((n) => n + 1);
      setError(errorText(e));
      // Every attempt is single use (the server clears it on finish), so make a fresh link.
      setLaunchUrl(null);
      void getLink().then(() => setError(errorText(e)));
    }
  };

  const b = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>;
  const code = (chunks: ReactNode) => (
    <code dir="ltr" className="rounded bg-surface px-1 font-mono text-meta">
      {chunks}
    </code>
  );

  return (
    <div className="grid gap-4">
      <ConnectNotice kind="moodle" />
      <p className="flex items-start gap-2 rounded-tile bg-paper p-3 text-meta sm:hidden">
        <Laptop className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t("mobile")}
      </p>

      <ol className="grid list-none gap-4">
        <Step n={1}>
          <p>{t.rich("s1", { b })}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            {launchUrl ? (
              <a
                href={launchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-pill bg-ink px-5 font-semibold text-bg outline-none hover:opacity-90 focus-visible:shadow-(--focus-ring)"
              >
                <ExternalLink className="size-4" aria-hidden />
                {t("open")}
              </a>
            ) : (
              <span className="inline-flex h-10 items-center gap-2 text-meta text-muted">
                {start.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {start.isPending ? t("preparing") : null}
              </span>
            )}
            {!start.isPending && (
              <button type="button" onClick={getLink} className="inline-flex items-center gap-1 text-meta text-muted underline">
                <RotateCcw className="size-3.5" aria-hidden />
                {t("newLink")}
              </button>
            )}
          </div>
          <p className="mt-1 text-meta text-muted">{t.rich("s1tip", { b })}</p>
        </Step>
        <Step n={2}>
          <p>{t.rich("s2", { b })}</p>
          <p className="mt-1 text-meta text-muted">{t.rich("s2tip", { b })}</p>
        </Step>
        <Step n={3}>
          <p>{t.rich("s3", { b })}</p>
          {launchUrl && (
            <div className="mt-2 flex items-center gap-2">
              <input
                readOnly
                dir="ltr"
                value={launchUrl}
                aria-label={t("linkLabel")}
                onFocus={(e) => e.currentTarget.select()}
                className="h-10 min-w-0 flex-1 truncate rounded-input bg-paper px-3 font-mono text-meta outline-none focus-visible:shadow-(--focus-ring)"
              />
              <Button onClick={copyLink}>
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? t("copied") : t("copy")}
              </Button>
            </div>
          )}
          <p className="mt-1 text-meta text-muted">{t.rich("s3tip", { b })}</p>
        </Step>
        <Step n={4}>
          <p>{t.rich("s4", { b, code })}</p>
          <p className="mt-1 text-meta text-muted">{t.rich("s4tip", { b })}</p>
        </Step>
        <Step n={5}>
          <label htmlFor={pasteId}>{t.rich("s5", { b })}</label>
          <textarea
            id={pasteId}
            dir="ltr"
            rows={5}
            autoComplete="off"
            spellCheck={false}
            value={pasted}
            onChange={(e) => {
              setPasted(e.target.value);
              setError(null);
            }}
            placeholder={t("placeholder")}
            className="mt-2 block w-full resize-y rounded-input bg-paper p-3 font-mono text-meta outline-none focus-visible:shadow-(--focus-ring)"
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button onClick={connect} disabled={pasted.trim().length < 10 || finish.isPending || !launchUrl}>
              {finish.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {finish.isPending ? t("connecting") : t("connect")}
            </Button>
          </div>
        </Step>
      </ol>

      <p className="flex items-start gap-2 text-meta text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t("privacy")}
      </p>

      {error && (
        <p role="alert" className="rounded-tile bg-overdue-tint p-3 text-overdue-ink">
          {error}
        </p>
      )}

      {onFallback && fails >= FAILS_BEFORE_FALLBACK && (
        <div className="flex flex-wrap items-center gap-3 rounded-tile bg-sky p-4 text-sky-ink" role="status">
          <p className="flex-1">{t("fallback")}</p>
          <Button variant="ghost" onClick={onFallback}>
            {t("fallbackCta")}
          </Button>
        </div>
      )}
    </div>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-pill bg-ink text-meta font-bold text-bg">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

/** The plain-language summary after connecting. */
export function MoodleStatusDone({ result }: { result: MoodleStatusFinish }) {
  const t = useTranslations("onboarding.moodle.status");
  return (
    <div className="rounded-tile bg-sky p-4 text-sky-ink" role="status">
      <p className="font-semibold">{t("doneTitle")}</p>
      {result.calendarCreated && <p className="mt-1 text-meta">{t("doneCalendar", { count: result.assignments })}</p>}
      <p className="mt-1 text-meta">{t("doneSubmitted", { count: result.submitted })}</p>
    </div>
  );
}
