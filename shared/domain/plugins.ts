import { GRADESCOPE_ENABLED } from "../gradescope-switch";
import type { Faculty } from "./faculty";

/**
 * Settings → Plugins: the sites a student can connect. A plugin groups one or more feeds
 * (the API and database keep the word "feed"). Pure, so the list, the detail page and the
 * sidebar agree on what is connected and what needs fixing.
 */
export const PLUGIN_IDS = ["moodle", "cheesefork", "grpp", "webwork", "gradescope"] as const;
export type PluginId = (typeof PLUGIN_IDS)[number];

/**
 * What Settings → Plugins can show. Claude is not in PLUGIN_IDS on purpose: it has no feed, and
 * that list also drives onboarding, where it must not appear.
 */
export const CLAUDE_PLUGIN = "claude";
export type SettingsPluginId = PluginId | typeof CLAUDE_PLUGIN;

type FeedKind = "moodle" | "grpp" | "cheesefork" | "ics" | "extension" | "moodle_ws" | "gradescope";
type FeedStatus = "ok" | "degraded" | "broken" | "expired" | "disabled";
interface FeedLike {
  kind: FeedKind;
  semester: string | null;
  status: FeedStatus;
  lastErrorClass?: string | null;
  lastOkAt?: string | null;
  createdAt?: string;
}

export const PLUGIN_FEED_KINDS: Record<PluginId, readonly FeedKind[]> = {
  moodle: ["moodle", "moodle_ws"],
  cheesefork: ["cheesefork"],
  grpp: ["grpp"],
  webwork: ["extension"],
  gradescope: ["gradescope"],
};

/** Plugins with nothing to paste: only the Chrome extension can connect them. */
export const EXTENSION_ONLY: readonly PluginId[] = ["webwork", "gradescope"];

/** The plugins offered to a student: grades.cs is only for Computer Science, Gradescope only while it is switched on. */
export function availablePlugins(faculties: readonly Faculty[]): PluginId[] {
  return PLUGIN_IDS.filter((id) => (id !== "grpp" || faculties.includes("computer_science")) && (id !== "gradescope" || GRADESCOPE_ENABLED));
}

/**
 * The plugins Settings shows: the offered ones, plus any already connected one (it must stay
 * reachable to disconnect), plus grades.cs while no faculty is known (accounts from before it).
 */
export function visiblePlugins(faculties: readonly Faculty[], feeds: readonly FeedLike[], semester: string | null): PluginId[] {
  const offered = availablePlugins(faculties);
  return PLUGIN_IDS.filter((id) => offered.includes(id) || (id === "grpp" && faculties.length === 0) || pluginFeeds(id, feeds, semester).length > 0);
}

/** Ticked before the student chooses. */
export function defaultTools(faculties: readonly Faculty[]): PluginId[] {
  const offered = availablePlugins(faculties);
  return (["moodle", "cheesefork", "grpp"] as const).filter((id) => offered.includes(id));
}

/** The tools onboarding connects: the saved choice (or the defaults), minus what the faculties aren't offered. */
export function selectedTools(saved: readonly PluginId[] | undefined, faculties: readonly Faculty[]): PluginId[] {
  const offered = availablePlugins(faculties);
  return (saved ?? defaultTools(faculties)).filter((id) => offered.includes(id));
}

/** Ticks or unticks a tool. WeBWorK is read through Moodle, so it can't be picked without it. */
export function toggleTool(tools: readonly PluginId[], id: PluginId): PluginId[] {
  const next = new Set(tools);
  if (next.delete(id)) {
    if (id === "moodle") next.delete("webwork");
  } else {
    next.add(id);
    if (id === "webwork") next.add("moodle");
  }
  return PLUGIN_IDS.filter((p) => next.has(p));
}

export type PluginState = "available" | "ok" | "waiting" | "attention" | "broken";

/** The feed stopped and only a new link or sign-in brings it back. */
export function needsReconnect(status: FeedStatus): boolean {
  return status === "broken" || status === "expired";
}

/** Not reaching a site for this long is worth telling the student about. */
const UNREACHABLE_ALARM_MS = 24 * 3600_000;

/**
 * What is wrong with a feed, if anything:
 * - reconnect: the site refused the link or key
 * - waiting: our server can't reach the site right now. The connection is fine, and reconnecting wouldn't help
 * - trouble: anything else, also a site we couldn't reach for a day
 */
export function feedProblem(feed: Omit<FeedLike, "kind" | "semester">, now = Date.now()): "reconnect" | "waiting" | "trouble" | null {
  if (feed.status === "ok") return null;
  if (needsReconnect(feed.status)) return "reconnect";
  const since = feed.lastOkAt ?? feed.createdAt;
  const recent = since !== undefined && now - Date.parse(since) < UNREACHABLE_ALARM_MS;
  return feed.status === "degraded" && feed.lastErrorClass === "network" && recent ? "waiting" : "trouble";
}

export function pluginFeeds<F extends FeedLike>(id: PluginId, feeds: readonly F[], semester: string | null): F[] {
  return feeds.filter((f) => f.semester === semester && PLUGIN_FEED_KINDS[id].includes(f.kind));
}

/** The plugin's state this semester: its worst feed wins; no feeds means it can be connected. */
export function pluginState(id: PluginId, feeds: readonly FeedLike[], semester: string | null, now = Date.now()): PluginState {
  const own = pluginFeeds(id, feeds, semester);
  if (own.length === 0) return "available";
  const problems = own.map((f) => feedProblem(f, now));
  if (problems.includes("reconnect")) return "broken";
  if (problems.includes("trouble")) return "attention";
  return problems.includes("waiting") ? "waiting" : "ok";
}

/** The plugins connected this semester, also those that need fixing. Claude (MCP) has no feed, so it never counts. */
export function connectedPlugins(feeds: readonly FeedLike[], semester: string | null): PluginId[] {
  return PLUGIN_IDS.filter((id) => pluginState(id, feeds, semester) !== "available");
}

/** The plugin a feed belongs to this semester, or null (another semester, or a generic calendar). */
export function pluginOfFeed(feed: FeedLike, semester: string | null): PluginId | null {
  if (feed.semester !== semester) return null;
  return PLUGIN_IDS.find((id) => PLUGIN_FEED_KINDS[id].includes(feed.kind)) ?? null;
}

/** Where "Fix it" goes: the one plugin with a problem, else the list. */
export function fixHref(badFeeds: readonly FeedLike[], semester: string | null): string {
  const ids = new Set(badFeeds.map((f) => pluginOfFeed(f, semester)));
  const [only] = ids;
  return ids.size === 1 && only ? `/app/settings#plugins/${only}` : "/app/settings#plugins";
}

export const SETTINGS_SECTIONS = ["account", "plugins", "courses", "privacy"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** The two sides of the plugins list: the course sites, and the AI tools that connect over MCP. */
export const PLUGIN_TABS = ["sites", "mcp"] as const;
export type PluginTab = (typeof PLUGIN_TABS)[number];

/** The side of the list in the settings URL hash: `#plugins/mcp`, else the course sites. */
export function parsePluginTab(hash: string): PluginTab {
  return hash.replace(/^#/, "") === "plugins/mcp" ? "mcp" : "sites";
}

/** The section (and plugin) in the settings URL hash. #feeds and #status are the old sections. */
export function parseSettingsHash(hash: string): { section: SettingsSection; plugin: SettingsPluginId | null } {
  const [head = "", sub = ""] = hash.replace(/^#/, "").split("/");
  if (head === "feeds") return { section: "plugins", plugin: null };
  if (head === "status") return { section: "plugins", plugin: "moodle" };
  const section = SETTINGS_SECTIONS.find((s) => s === head) ?? "account";
  if (section === "plugins" && sub === CLAUDE_PLUGIN) return { section, plugin: CLAUDE_PLUGIN };
  return { section, plugin: section === "plugins" ? (PLUGIN_IDS.find((p) => p === sub) ?? null) : null };
}
