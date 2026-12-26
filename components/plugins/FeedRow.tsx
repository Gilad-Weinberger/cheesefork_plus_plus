"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import type { Feed } from "@/shared/contracts/feeds";
import { feedProblem } from "@/shared/domain/plugins";
import { FeedStatus } from "./plugin-style";

const ERROR_CLASSES: string[] = ["auth", "network", "upstream", "parse", "host_drift"];

/** One connection: what it is, its health, the masked link and the last sync. */
export function FeedRow({ feed, title, actions }: { feed: Feed; title: string; actions?: ReactNode }) {
  const t = useTranslations("settings");
  const locale = useLocale();
  const waiting = feedProblem(feed) === "waiting";
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{title}</span>
        <FeedStatus status={waiting ? "waiting" : feed.status} />
      </div>
      <p className="mt-1 text-meta break-all text-muted">
        <bdi dir="ltr">{feed.mask}</bdi>
      </p>
      <p className="mt-0.5 text-meta text-muted">
        {feed.lastOkAt ? t("lastSync", { when: formatDateTime(feed.lastOkAt, locale) }) : t("neverSynced")}
        {feed.lastErrorClass && ` · ${t(`errorClass.${ERROR_CLASSES.includes(feed.lastErrorClass) ? feed.lastErrorClass : "other"}`)}`}
      </p>
      {waiting && <p className="mt-2 rounded-tile bg-sky p-3 text-meta text-sky-ink">{t("waitingNote")}</p>}
      {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
    </li>
  );
}

/** Disconnect asks once more before it acts. */
export function DisconnectButton({ label, note, busy = false, onConfirm }: { label: string; note?: string; busy?: boolean; onConfirm: () => void }) {
  const t = useTranslations("settings");
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="inline-flex h-9 items-center rounded-pill px-3 text-meta font-semibold text-overdue-ink hover:bg-overdue-tint">
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={label} className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={onConfirm} className="h-9 rounded-pill bg-overdue-tint px-4 text-meta font-semibold text-overdue-ink disabled:opacity-50">
          {t("confirmDisconnect")}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="h-9 rounded-pill px-3 text-meta text-muted hover:bg-paper">
          {t("cancel")}
        </button>
      </div>
      {note && <p className="text-meta text-muted">{note}</p>}
    </div>
  );
}
