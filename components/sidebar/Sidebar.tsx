"use client";
import { AlertTriangle, ChevronDown, ChevronRight, PanelLeftClose, Search, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { AssignmentCard } from "@/components/cards/AssignmentCard";
import { resumeStep } from "@/components/onboarding/steps";
import { CourseDot } from "@/components/ui/CourseDot";
import { RefreshProgress } from "./RefreshProgress";
import { RefreshSources } from "./RefreshSources";
import { FILTERS, filterCounts, groupOpen, ignoredItems, isOpen, matches, recentDone, searchMatches } from "./sidebar-model";
import { useActiveSemester, useFeeds, useItems, useMe } from "@/lib/api-client/queries";
import { useRefresh } from "@/lib/stores/refresh";
import { useUi, type SidebarFilter } from "@/lib/stores/ui";
import { connectedPlugins, feedProblem, fixHref, selectedTools } from "@/shared/domain/plugins";
import type { Item } from "@/shared/contracts/planning";

const DONE_PREVIEW = 5;
/** Pills that only show while they hold something. */
const CONDITIONAL: ReadonlySet<SidebarFilter> = new Set(["overdue", "ignored"]);

export function Sidebar() {
  const t = useTranslations("sidebar");
  const locale = useLocale();
  const items = useItems();
  const { filter: chosen, setFilter, collapsed, toggleGroup, setSidebarCollapsed } = useUi();
  const [q, setQ] = useState("");
  const [allDone, setAllDone] = useState(false);
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [now] = useState(() => Date.now());
  const refreshing = useRefresh((s) => s.phase !== "idle");
  useSearchShortcut(searchRef);

  const all = items.data?.items ?? [];
  const counts = filterCounts(all, now);
  // Overdue and Ignored only show while they hold something; if the active one empties, fall back to All.
  const filter: SidebarFilter = CONDITIONAL.has(chosen) && counts[chosen] === 0 ? "all" : chosen;
  const query = q.trim();
  const searching = query.length > 0;
  const found = (i: Item) => searchMatches(i, query);

  // A search covers everything, whatever the filter; otherwise the filter picks the items.
  const openVisible = all.filter((i) => isOpen(i) && (searching ? found(i) : matches(i, filter, now)));
  const groups = groupOpen(openVisible, { locale, personalName: t("personal") });
  const doneAll = searching ? recentDone(all.filter(found)) : filter === "all" ? recentDone(all) : [];
  const doneShown = searching || allDone ? doneAll : doneAll.slice(0, DONE_PREVIEW);
  const ignored = searching ? ignoredItems(all.filter(found), locale) : filter === "all" || filter === "ignored" ? ignoredItems(all, locale) : [];
  const nothing = !items.isPending && openVisible.length === 0 && filter !== "ignored" && (!searching || doneAll.length + ignored.length === 0);

  const showAll = () => {
    setFilter("all");
    setQ("");
  };

  return (
    <aside aria-label={t("label")} className="bk-scroll flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto rounded-card bg-surface p-3 shadow-sm">
      <header className="flex items-center gap-1">
        {/* While a reload runs, its progress takes the title's place: there is no room for both. */}
        <div className={refreshing ? "sr-only" : "min-w-0 flex-1 px-1"}>
          <h2 className="truncate font-display text-title font-black tracking-tight uppercase">{t("title")}</h2>
          <p className="text-meta text-muted">{t("openCount", { count: counts.all })}</p>
        </div>
        {refreshing && <RefreshProgress />}
        <RefreshSources />
        {/* Desktop only: the tablet drawer and the mobile tab have their own way out. */}
        <button
          type="button"
          onClick={() => setSidebarCollapsed(true)}
          aria-label={t("collapse")}
          title={`${t("collapse")} ([)`}
          className="hidden size-8 shrink-0 place-items-center rounded-pill text-muted hover:bg-paper hover:text-ink focus-visible:shadow-(--focus-ring) focus-visible:outline-none lg:grid"
        >
          <PanelLeftClose className="size-4 rtl:-scale-x-100" aria-hidden />
        </button>
      </header>

      <SetupChecklist />
      <FeedHealthBanner />

      <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label={t("filters")}>
        {FILTERS.filter((f) => !CONDITIONAL.has(f) || counts[f] > 0).map((f) => {
          const label = t(`filter.${f}`);
          const empty = counts[f] === 0;
          const pressed = !searching && filter === f;
          const tone =
            f === "overdue"
              ? "bg-overdue-tint text-overdue-ink aria-pressed:bg-overdue-ink aria-pressed:text-bg"
              : `bg-paper text-muted aria-pressed:bg-ink aria-pressed:text-bg`;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={pressed}
              aria-disabled={searching || undefined}
              aria-label={t("filterCount", { label, count: counts[f] })}
              title={searching ? t("filtersOffWhileSearching") : undefined}
              onClick={() => !searching && setFilter(f)}
              className={`inline-flex items-center gap-1.5 rounded-pill px-3 py-1 text-meta ${empty ? "font-normal" : "font-semibold"} transition-opacity ${tone} ${searching ? "cursor-default opacity-50" : ""}`}
            >
              <span aria-hidden>{label}</span>
              <span aria-hidden className="font-mono text-[0.6875rem]">
                {counts[f]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 rounded-pill bg-paper px-3 ring-within">
        <Search className="size-4 text-muted" aria-hidden />
        <label htmlFor={searchId} className="sr-only">
          {t("search")}
        </label>
        <input
          id={searchId}
          ref={searchRef}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && q) {
              e.stopPropagation();
              setQ("");
            }
          }}
          placeholder={t("search")}
          className="h-9 w-full min-w-0 bg-transparent text-body outline-none"
        />
        {q ? (
          <button type="button" onClick={() => setQ("")} aria-label={t("clear")}>
            <X className="size-4 text-muted" />
          </button>
        ) : (
          <kbd aria-hidden className="rounded-[6px] bg-surface px-1.5 font-mono text-[0.6875rem] text-muted">
            /
          </kbd>
        )}
      </div>

      {items.isError && (
        <p role="alert" className="rounded-tile bg-overdue-tint p-3 text-meta text-overdue-ink">
          {t("loadError")}{" "}
          <button type="button" className="underline" onClick={() => items.refetch()}>
            {t("retry")}
          </button>
        </p>
      )}

      {items.isPending && <SkeletonCards n={3} />}

      {groups.map((g) => {
        const isCollapsed = !searching && (collapsed[g.id] ?? false);
        return (
          <section key={g.id} aria-labelledby={`g-${g.id}`}>
            <h3 id={`g-${g.id}`}>
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => toggleGroup(g.id)}
                className="flex w-full items-center gap-2 rounded-tile px-1 py-1.5 text-start text-meta font-bold text-muted hover:text-ink"
              >
                <CourseDot index={g.color} />
                {g.number && <span className="shrink-0 font-mono font-medium text-muted">{g.number}</span>}
                <span className="flex-1 truncate">{g.name}</span>
                <span className="font-mono">{g.items.length}</span>
                <ChevronDown className={`size-4 transition-transform ${isCollapsed ? "-rotate-90 rtl:rotate-90" : ""}`} aria-hidden />
              </button>
            </h3>
            {!isCollapsed && (
              <div className="mt-1 grid grid-cols-1 gap-2">
                {g.items.map((i) => (
                  <AssignmentCard key={i.id} item={i} />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {nothing && (
        <div className="grid justify-items-center gap-2 px-1 py-4 text-center text-meta text-muted">
          <p>{t(searching ? "noSearchMatches" : filter !== "all" ? "noMatches" : "empty")}</p>
          {(searching || filter !== "all") && (
            <button type="button" onClick={showAll} className="rounded-pill bg-paper px-3 py-1 font-semibold text-ink hover:bg-line">
              {t("showAll")}
            </button>
          )}
        </div>
      )}

      {doneAll.length > 0 && (
        <StatusGroup id="done" title={t("doneGroup")} count={doneAll.length} forceOpen={searching}>
          {doneShown.map((i) => (
            <AssignmentCard key={i.id} item={i} />
          ))}
          {!searching && doneAll.length > DONE_PREVIEW && (
            <button type="button" onClick={() => setAllDone((v) => !v)} className="justify-self-start px-1 text-meta font-semibold text-muted underline-offset-2 hover:text-ink hover:underline">
              {allDone ? t("showLessDone") : t("showAllDone", { count: doneAll.length })}
            </button>
          )}
        </StatusGroup>
      )}

      {ignored.length > 0 && (
        <StatusGroup id="ignored" title={t("ignoredGroup")} count={ignored.length} forceOpen={searching || filter === "ignored"} hint={t("ignoredHint")}>
          {ignored.map((i) => (
            <AssignmentCard key={i.id} item={i} />
          ))}
        </StatusGroup>
      )}
    </aside>
  );
}

/** A bottom group (Done, Ignored): collapsed by default, the state persists. */
function StatusGroup({ id, title, count, forceOpen, hint, children }: { id: string; title: string; count: number; forceOpen: boolean; hint?: string; children: ReactNode }) {
  const isOpenGroup = useUi((s) => forceOpen || !(s.collapsed[id] ?? true));
  const setGroupCollapsed = useUi((s) => s.setGroupCollapsed);
  return (
    <section aria-labelledby={`g-${id}`}>
      <h3 id={`g-${id}`}>
        <button
          type="button"
          aria-expanded={isOpenGroup}
          onClick={() => !forceOpen && setGroupCollapsed(id, isOpenGroup)}
          className="flex w-full items-center gap-2 px-1 py-1.5 text-start text-meta font-bold tracking-wide text-muted uppercase hover:text-ink"
        >
          <span className="flex-1">{title}</span>
          <span className="font-mono">{count}</span>
          <ChevronDown className={`size-4 transition-transform ${isOpenGroup ? "" : "-rotate-90 rtl:rotate-90"}`} aria-hidden />
        </button>
      </h3>
      {isOpenGroup && (
        <div className="mt-1 grid grid-cols-1 gap-2">
          {hint && <p className="px-1 text-meta text-muted">{hint}</p>}
          {children}
        </div>
      )}
    </section>
  );
}

/** "/" focuses the search (opening the tablet drawer first), unless typing or a dialog is open. */
function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  const setSidebarOpen = useUi((s) => s.setSidebarOpen);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const { peek, scheduleFor } = useUi.getState();
      if (peek || scheduleFor) return;
      e.preventDefault();
      setSidebarOpen(true);
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref, setSidebarOpen]);
}

function SkeletonCards({ n }: { n: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-tile bg-paper" />
      ))}
    </>
  );
}

/** With at most one tool connected: back to onboarding. After that: the main tools still missing. */
function SetupChecklist() {
  const t = useTranslations("sidebar");
  const me = useMe();
  const feeds = useFeeds();
  const semester = useActiveSemester();
  if (!me.data || !feeds.data || !semester || me.data.prefs.dismissedSetupChecklist) return null;
  if (connectedPlugins(feeds.data, semester).length <= 1) {
    return (
      <Link
        href={`/app/onboarding/${resumeStep(me.data)}`}
        className="flex shrink-0 items-center justify-between gap-2 rounded-tile bg-sky p-3 font-semibold text-sky-ink outline-none hover:underline focus-visible:shadow-(--focus-ring)"
      >
        {t("continueOnboarding")}
        <ChevronRight className="rtl-flip size-4 shrink-0" aria-hidden />
      </Link>
    );
  }
  const has = (k: string) => feeds.data.some((f) => f.kind === k);
  // Only what the student picked in onboarding (both, until they pick).
  const tools = selectedTools(me.data.prefs.onboardingTools, me.data.faculties);
  const steps = (["moodle", "cheesefork"] as const).filter((id) => tools.includes(id)).map((id) => ({ id, done: has(id) }));
  if (steps.every((s) => s.done)) return null;
  return (
    <section aria-labelledby="setup-title" className="rounded-tile bg-sky p-3 text-sky-ink">
      <h2 id="setup-title" className="text-meta font-bold uppercase">
        {t("setupTitle")}
      </h2>
      <ul className="mt-2 grid gap-1">
        {steps.map((s) => (
          <li key={s.id}>
            {s.done ? (
              <span className="text-meta line-through opacity-70">✓ {t(`setup.${s.id}`)}</span>
            ) : (
              <Link href={`/app/settings#plugins/${s.id}`} className="text-meta font-semibold underline-offset-2 hover:underline">
                ○ {t(`setup.${s.id}`)}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FeedHealthBanner() {
  const t = useTranslations("sidebar");
  const semester = useActiveSemester();
  const feeds = useFeeds();
  // A site our server can't reach right now needs nothing from the student: no alarm for that.
  const bad = (feeds.data ?? []).filter((f) => f.status !== "disabled" && ["reconnect", "trouble"].includes(feedProblem(f) ?? ""));
  if (bad.length === 0) return null;
  const broken = bad.some((f) => f.status !== "degraded");
  return (
    <div role="alert" className="flex items-start gap-2 rounded-tile bg-overdue-tint p-3 text-meta text-overdue-ink">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        {broken ? t("feedBroken") : t("feedDegraded")}{" "}
        <Link href={fixHref(bad, semester)} className="font-bold underline">
          {t("fixFeed")}
        </Link>
      </p>
    </div>
  );
}
