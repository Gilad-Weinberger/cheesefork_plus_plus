"use client";
import { CalendarDays, CircleCheck, Clock, Info, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/** The Moodle step's first screen: two plain-language ways to connect, no technical words. */
export function MoodleChoice({ onBasic, onFull }: { onBasic: () => void; onFull: () => void }) {
  const t = useTranslations("onboarding.moodle.choice");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Card icon={CalendarDays} title={t("basic.title")} time={t("basic.time")} onClick={onBasic}>
        <span className="block">{t("basic.body")}</span>
      </Card>
      <Card icon={CircleCheck} title={t("full.title")} time={t("full.time")} onClick={onFull}>
        <span className="block">{t("full.body")}</span>
        <span className="mt-2 block text-muted">{t("full.needs")}</span>
        <span className="mt-3 flex items-start gap-1.5 rounded-input bg-surface p-2.5 text-muted">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t("full.note")}</span>
        </span>
      </Card>
    </div>
  );
}

function Card({ icon: Icon, title, time, onClick, children }: { icon: LucideIcon; title: string; time: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-2 rounded-tile bg-paper p-5 text-start outline-none transition-shadow duration-(--dur-fast) hover:shadow-md focus-visible:shadow-(--focus-ring)"
    >
      <Icon className="size-6" aria-hidden />
      <span className="font-display text-title font-black">{title}</span>
      <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-0.5 text-meta font-semibold text-muted">
        <Clock className="size-3.5" aria-hidden />
        {time}
      </span>
      <span className="block text-meta">{children}</span>
    </button>
  );
}
