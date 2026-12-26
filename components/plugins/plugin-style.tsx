"use client";
import { Bot, CalendarDays, CodeXml, GraduationCap, PencilLine, Sigma, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Feed } from "@/shared/contracts/feeds";
import type { PluginState, SettingsPluginId } from "@/shared/domain/plugins";

/** Our own glyphs on the theme's tints: never the sites' logos. */
const ICONS: Record<SettingsPluginId, { icon: LucideIcon; tint: string }> = {
  moodle: { icon: GraduationCap, tint: "bg-accent-soft text-accent-ink" },
  cheesefork: { icon: CalendarDays, tint: "bg-sky text-sky-ink" },
  grpp: { icon: CodeXml, tint: "bg-(--status-stuck-bg) text-(--status-stuck-ink)" },
  webwork: { icon: Sigma, tint: "bg-(--status-final-bg) text-(--status-final-ink)" },
  gradescope: { icon: PencilLine, tint: "bg-accent-soft text-accent-ink" },
  claude: { icon: Bot, tint: "bg-sky text-sky-ink" },
};

export function PluginIcon({ id, large = false }: { id: SettingsPluginId; large?: boolean }) {
  const { icon: Icon, tint } = ICONS[id];
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-tile ${large ? "size-14" : "size-10"} ${tint}`}>
      <Icon className={large ? "size-7" : "size-5"} />
    </span>
  );
}

const TONES = { good: "bg-(--status-final-bg) text-(--status-final-ink)", calm: "bg-sky text-sky-ink", bad: "bg-overdue-tint text-overdue-ink" };
const toneOf = (state: string): keyof typeof TONES => (state === "ok" ? "good" : state === "waiting" ? "calm" : "bad");

function Pill({ tone, label }: { tone: keyof typeof TONES; label: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-pill px-2 py-0.5 text-meta font-semibold whitespace-nowrap ${TONES[tone]}`}>
      <span aria-hidden className="size-1.5 rounded-pill bg-current" />
      {label}
    </span>
  );
}

export function PluginStatus({ state }: { state: Exclude<PluginState, "available"> }) {
  const t = useTranslations("plugins.state");
  return <Pill tone={toneOf(state)} label={t(state)} />;
}

export function FeedStatus({ status }: { status: Feed["status"] | "waiting" }) {
  const t = useTranslations("settings.feedStatus");
  return <Pill tone={toneOf(status)} label={t(status)} />;
}
