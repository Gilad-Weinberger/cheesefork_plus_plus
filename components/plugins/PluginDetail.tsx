"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, RefreshCw, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { MoodleStatusDone } from "@/components/onboarding/MoodleStatusConnect";
import { Button } from "@/components/ui/Button";
import { invalidatePlanning, qk, useActiveSemester, useDeleteFeed, useFeeds, useRefreshFeed } from "@/lib/api-client/queries";
import { syncGradescope } from "@/lib/extension/gradescope-sync";
import { useGradescopeReady } from "@/lib/extension/use-gradescope-ready";
import { useWebworkReady } from "@/lib/extension/use-webwork-ready";
import { useWebworkSwitch } from "@/lib/extension/use-webwork-switch";
import { syncWebwork } from "@/lib/extension/webwork-sync";
import { announce, toast, toastError } from "@/lib/stores/toast";
import type { Feed } from "@/shared/contracts/feeds";
import type { MoodleStatusFinish } from "@/shared/contracts/moodle-status";
import { needsReconnect, pluginFeeds, pluginState, type PluginId } from "@/shared/domain/plugins";
import { GRADESCOPE_ENABLED } from "@/shared/gradescope-switch";
import { DisconnectButton, FeedRow } from "./FeedRow";
import { GradescopeCourses } from "./GradescopeConnect";
import { GradescopeJoining } from "./GradescopeJoining";
import { PluginConnect, PluginReconnect, type MoodleWay } from "./PluginConnect";
import { PluginIcon, PluginStatus } from "./plugin-style";

/** One plugin: what it does, its connections, and connecting, syncing or disconnecting it in place. */
export function PluginDetail({ id, headingId }: { id: PluginId; headingId: string }) {
  const t = useTranslations("plugins");
  const ts = useTranslations("settings");
  const qc = useQueryClient();
  const semester = useActiveSemester();
  const query = useFeeds();
  const refresh = useRefreshFeed();
  const del = useDeleteFeed();
  const webwork = useWebworkReady();
  const gradescope = useGradescopeReady();
  const { setOff } = useWebworkSwitch();
  const [way, setWay] = useState<MoodleWay | null>(null);
  // Reconnect was clicked, rather than Add: with the extension it starts by itself.
  const [again, setAgain] = useState(false);
  // The feeds list catches up a moment after connecting: don't show the form again until it does.
  const [justConnected, setJustConnected] = useState(false);
  const [tracking, setTracking] = useState<MoodleStatusFinish | null>(null);
  const [busy, setBusy] = useState<"sync" | "disconnect" | null>(null);

  const name = t(`${id}.name`);
  const loading = query.isPending || !semester;
  const feeds = pluginFeeds(id, query.data ?? [], semester);
  const state = pluginState(id, query.data ?? [], semester);
  // Switched off: no connecting or matching, only disconnecting.
  const paused = id === "gradescope" && !GRADESCOPE_ENABLED;
  const connecting = !paused && !loading && !query.isError && (way !== null || (state === "available" && !justConnected));
  const canSync = id === "webwork" ? webwork.ready && feeds.length > 0 : id === "gradescope" ? gradescope.ready : feeds.some((f) => !needsReconnect(f.status));

  const open = (next: MoodleWay, reconnecting = false) => {
    setTracking(null);
    setAgain(reconnecting);
    setWay(next);
  };

  const sync = async () => {
    setBusy("sync");
    try {
      let ok: boolean;
      if (id === "webwork") {
        const r = semester ? await syncWebwork(semester) : null;
        ok = r?.status === "ok" || r?.status === "none";
        void qc.invalidateQueries({ queryKey: qk.feeds });
        void qc.invalidateQueries({ queryKey: qk.items });
      } else if (id === "gradescope") {
        // The student clicked: a sign-in tab may open.
        const r = semester ? await syncGradescope(semester, { signIn: true }) : null;
        ok = r?.status === "ok";
        void qc.invalidateQueries({ queryKey: qk.feeds });
        void qc.invalidateQueries({ queryKey: ["gradescope-courses"] });
        invalidatePlanning(qc);
      } else {
        const results = await Promise.allSettled(feeds.filter((f) => !needsReconnect(f.status)).map((f) => refresh.mutateAsync(f.id)));
        // A poll that failed still answers with the feed, carrying what went wrong.
        ok = results.every((r) => r.status === "fulfilled" && !r.value.lastErrorClass);
      }
      if (ok) announce(ts("synced"));
      else toastError(ts("syncFailed"));
    } catch {
      toastError(ts("syncFailed"));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (targets: Feed[], label: string) => {
    setBusy("disconnect");
    try {
      if (id === "webwork") await setOff(true);
      for (const f of targets) await del.mutateAsync(f.id);
      setWay(null);
      setTracking(null);
      setJustConnected(false);
      toast(t("disconnected", { name: label }));
    } catch {
      toastError(t("disconnectFailed"));
    } finally {
      setBusy(null);
    }
  };

  const reconnect = (f: Feed) => (
    <button
      type="button"
      onClick={() => open(f.kind === "moodle_ws" ? "moodle_ws" : "moodle", true)}
      className={`h-9 rounded-pill px-4 text-meta font-semibold ${needsReconnect(f.status) ? "bg-ink text-bg" : "bg-paper"}`}
    >
      {ts("reconnect")}
    </button>
  );
  const Connect = again && way !== null ? PluginReconnect : PluginConnect;
  const moodleNote = feeds.some((f) => f.kind === "moodle_ws") ? `${t("moodle.keyNote")} ${t("moodle.webworkNote")}` : undefined;

  return (
    <>
      <a href="#plugins" className="inline-flex w-fit items-center gap-1.5 rounded-pill px-3 py-1.5 text-meta font-semibold text-muted hover:bg-surface">
        <ArrowLeft className="rtl-flip size-4" aria-hidden /> {t("back")}
      </a>

      <Card>
        <div className="flex items-start gap-4">
          <PluginIcon id={id} large />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id={headingId} tabIndex={-1} className="font-display text-title font-black outline-none">
                {name}
              </h2>
              {state !== "available" && <PluginStatus state={state} />}
            </div>
            <p className="mt-1 text-muted">{t(`${id}.about`)}</p>
          </div>
        </div>
        {paused && <p className="mt-4 rounded-tile bg-paper p-3 text-meta">{t("gradescope.paused")}</p>}
        {feeds.length > 0 && (
          <div className="mt-5 flex flex-wrap items-start gap-2">
            {canSync && (
              <Button variant={state === "waiting" || state === "attention" ? "primary" : "secondary"} className="h-9! px-4! text-meta!" onClick={() => void sync()} disabled={busy !== null}>
                <RefreshCw className={`size-4 ${busy === "sync" ? "animate-spin" : ""}`} aria-hidden />
                {ts("syncNow")}
              </Button>
            )}
            <DisconnectButton label={ts("disconnect")} busy={busy !== null} note={id === "moodle" ? moodleNote : undefined} onConfirm={() => void disconnect(feeds, name)} />
          </div>
        )}
      </Card>

      {query.isError && (
        <Card>
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="flex-1">{t("loadError")}</p>
            <button type="button" onClick={() => void query.refetch()} className="font-semibold underline">
              {t("retry")}
            </button>
          </div>
        </Card>
      )}
      {loading && !query.isError && <div className="h-40 animate-pulse rounded-card bg-surface" />}

      {tracking && <MoodleStatusDone result={tracking} />}

      {connecting && (
        <Card title={state === "available" ? t("connectTitle", { name }) : ts("reconnect")}>
          <Connect
            key={way ?? "first"}
            id={id}
            way={way ?? "choose"}
            onConnected={(result) => {
              setTracking(result ?? null);
              setJustConnected(true);
              setWay(null);
              toast(t("connectedToast", { name }));
            }}
          />
          {way && (
            <button type="button" onClick={() => setWay(null)} className="mt-4 block text-meta text-muted underline">
              {ts("cancel")}
            </button>
          )}
        </Card>
      )}

      {feeds.length > 0 && (
        <Card title={t("connection")}>
          <ul className="divide-y divide-line">
            {feeds.map((f) => {
              const title = id === "moodle" ? t(f.kind === "moodle_ws" ? "moodle.tracking" : "moodle.deadlines") : name;
              return (
                <FeedRow
                  key={f.id}
                  feed={f}
                  title={title}
                  actions={
                    id === "webwork" || id === "gradescope" ? undefined : (
                      <>
                        {!way && reconnect(f)}
                        {id === "moodle" && feeds.length > 1 && (
                          <DisconnectButton label={t("turnOff")} busy={busy !== null} note={f.kind === "moodle_ws" ? moodleNote : undefined} onConfirm={() => void disconnect([f], title)} />
                        )}
                      </>
                    )
                  }
                />
              );
            })}
            {id === "moodle" && !feeds.some((f) => f.kind === "moodle_ws") && <MissingRow title={t("moodle.tracking")} body={t("moodle.trackingOff")} action={way ? null : t("add")} onAdd={() => open("moodle_ws")} />}
            {id === "moodle" && !feeds.some((f) => f.kind === "moodle") && <MissingRow title={t("moodle.deadlines")} body={t("moodle.deadlinesOff")} action={way ? null : t("add")} onAdd={() => open("moodle")} />}
          </ul>
          {id === "webwork" && !webwork.ready && <p className="mt-4 text-meta text-muted">{t("webwork.notReady")}</p>}
        </Card>
      )}

      {id === "gradescope" && !paused && feeds.length > 0 && (
        <Card title={t("gradescope.match.title")}>
          <GradescopeCourses />
          <a href="#plugins/moodle" className="mt-4 inline-block text-meta font-semibold underline">
            {t("joining.link")}
          </a>
        </Card>
      )}

      {id === "moodle" && pluginFeeds("gradescope", query.data ?? [], semester).length > 0 && (
        <Card title={t("joining.title")}>
          <GradescopeJoining />
        </Card>
      )}

      <Card title={t("does")}>
        <ul className="grid gap-2">
          {(["f1", "f2"] as const).map((k) => (
            <li key={k} className="flex items-start gap-2">
              <Check className="mt-1 size-4 shrink-0 text-pickle" aria-hidden />
              {t(`${id}.${k}`)}
            </li>
          ))}
        </ul>
        <h3 className="mt-5 font-semibold">{t("data")}</h3>
        <p className="mt-1 flex items-start gap-2 text-meta text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t(`${id}.data`)}
        </p>
      </Card>
    </>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-card bg-surface p-6 shadow-sm">
      {title && <h3 className="mb-4 font-display text-title font-black">{title}</h3>}
      {children}
    </div>
  );
}

/** A part of the plugin that isn't connected yet. */
function MissingRow({ title, body, action, onAdd }: { title: string; body: string; action: string | null; onAdd: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-48 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-meta text-muted">{body}</p>
      </div>
      {action && (
        <button type="button" onClick={onAdd} aria-label={`${action}: ${title}`} className="h-9 rounded-pill bg-ink px-4 text-meta font-semibold text-bg">
          {action}
        </button>
      )}
    </li>
  );
}
