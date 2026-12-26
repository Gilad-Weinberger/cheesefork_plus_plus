import { describe, expect, it } from "vitest";
import { PatchMeBody } from "@/shared/contracts/me";
import { FACULTIES, readFaculties, toggleFaculty } from "@/shared/domain/faculty";
import { availablePlugins, connectedPlugins, defaultTools, feedProblem, fixHref, parsePluginTab, parseSettingsHash, pluginFeeds, pluginOfFeed, pluginState, selectedTools, toggleTool, visiblePlugins } from "@/shared/domain/plugins";
import { GRADESCOPE_ENABLED } from "@/shared/gradescope-switch";

const S = "202601";
const feed = (kind: Parameters<typeof pluginOfFeed>[0]["kind"], status: Parameters<typeof pluginOfFeed>[0]["status"] = "ok", semester: string | null = S) => ({ kind, status, semester });

describe("pluginState", () => {
  it("is available without feeds this semester", () => {
    expect(pluginState("moodle", [], S)).toBe("available");
    expect(pluginState("moodle", [feed("moodle", "ok", "202503"), feed("grpp")], S)).toBe("available");
  });
  it("takes the worst of a plugin's feeds", () => {
    expect(pluginState("moodle", [feed("moodle"), feed("moodle_ws")], S)).toBe("ok");
    expect(pluginState("moodle", [feed("moodle"), feed("moodle_ws", "degraded")], S)).toBe("attention");
    expect(pluginState("moodle", [feed("moodle", "degraded"), feed("moodle_ws", "expired")], S)).toBe("broken");
    expect(pluginState("webwork", [feed("extension", "disabled")], S)).toBe("attention");
  });
  it("groups both Moodle feeds and leaves the rest out", () => {
    const feeds = [feed("moodle"), feed("moodle_ws"), feed("extension"), feed("ics")];
    expect(pluginFeeds("moodle", feeds, S).map((f) => f.kind)).toEqual(["moodle", "moodle_ws"]);
    expect(pluginOfFeed(feed("ics"), S)).toBeNull();
    expect(pluginOfFeed(feed("moodle", "ok", null), S)).toBeNull();
  });
});

describe("feedProblem", () => {
  const NOW = Date.parse("2026-12-26T12:00:00Z");
  const ago = (hours: number) => new Date(NOW - hours * 3600_000).toISOString();
  const down = (lastOkAt: string | null, lastErrorClass = "network", createdAt = ago(500)) => ({ ...feed("moodle", "degraded"), lastOkAt, lastErrorClass, createdAt });

  it("only asks to reconnect when the site refused the link or key", () => {
    expect(feedProblem(feed("moodle", "broken"), NOW)).toBe("reconnect");
    expect(feedProblem({ ...feed("grpp", "expired"), lastErrorClass: "network", lastOkAt: ago(1) }, NOW)).toBe("reconnect");
    expect(feedProblem(feed("moodle"), NOW)).toBeNull();
  });
  it("waits for a site it can't reach, for a day", () => {
    expect(feedProblem(down(ago(1)), NOW)).toBe("waiting");
    expect(feedProblem(down(ago(23.9)), NOW)).toBe("waiting");
    expect(feedProblem(down(ago(24)), NOW)).toBe("trouble");
    expect(feedProblem(down(ago(1), "parse"), NOW)).toBe("trouble");
  });
  it("counts from connecting when nothing was synced yet", () => {
    expect(feedProblem(down(null, "network", ago(1)), NOW)).toBe("waiting");
    expect(feedProblem(down(null), NOW)).toBe("trouble");
  });
  it("never hides a worse problem of the same plugin", () => {
    const ws = (status: "ok" | "degraded" | "broken", lastErrorClass: string | null = null) => ({ ...feed("moodle_ws", status), lastErrorClass, lastOkAt: ago(1) });
    expect(pluginState("moodle", [down(ago(1)), ws("ok")], S, NOW)).toBe("waiting");
    expect(pluginState("moodle", [down(ago(1)), ws("degraded", "parse")], S, NOW)).toBe("attention");
    expect(pluginState("moodle", [down(ago(1)), ws("broken", "auth")], S, NOW)).toBe("broken");
  });
});

describe("connectedPlugins", () => {
  it("counts tools, not feeds, and only this semester's", () => {
    expect(connectedPlugins([], S)).toEqual([]);
    expect(connectedPlugins([feed("moodle"), feed("moodle_ws"), feed("ics"), feed("cheesefork", "ok", "202503")], S)).toEqual(["moodle"]);
    expect(connectedPlugins([feed("moodle", "broken"), feed("cheesefork")], S)).toEqual(["moodle", "cheesefork"]);
  });
});

describe("tools by faculty", () => {
  it("offers grades.cs only to Computer Science", () => {
    for (const f of FACULTIES) expect(availablePlugins([f]).includes("grpp")).toBe(f === "computer_science");
    expect(availablePlugins([])).not.toContain("grpp");
  });
  it("starts with Moodle and CheeseFork, plus grades.cs for Computer Science", () => {
    expect(defaultTools(["physics"])).toEqual(["moodle", "cheesefork"]);
    expect(defaultTools(["computer_science"])).toEqual(["moodle", "cheesefork", "grpp"]);
  });
  it("uses the saved choice, without what the faculty isn't offered", () => {
    expect(selectedTools(undefined, ["physics"])).toEqual(["moodle", "cheesefork"]);
    expect(selectedTools([], ["computer_science"])).toEqual([]);
    expect(selectedTools(["moodle", "grpp"], ["physics"])).toEqual(["moodle"]);
  });
  it("offers grades.cs when any of several faculties is Computer Science", () => {
    expect(availablePlugins(["physics", "computer_science"])).toContain("grpp");
    expect(defaultTools(["mathematics", "physics", "computer_science"])).toContain("grpp");
    expect(visiblePlugins(["physics", "mathematics"], [], S)).not.toContain("grpp");
  });
  it("ties WeBWorK to Moodle", () => {
    expect(toggleTool([], "webwork")).toEqual(["moodle", "webwork"]);
    expect(toggleTool(["moodle", "webwork", "gradescope"], "moodle")).toEqual(["gradescope"]);
    expect(toggleTool(["moodle", "webwork"], "webwork")).toEqual(["moodle"]);
  });
  it("keeps grades.cs in Settings while connected, or while the faculty isn't known", () => {
    expect(visiblePlugins(["physics"], [], S)).not.toContain("grpp");
    expect(visiblePlugins(["physics"], [feed("grpp", "expired")], S)).toContain("grpp");
    expect(visiblePlugins([], [], S)).toContain("grpp");
    expect(visiblePlugins(["computer_science"], [], S)).toContain("grpp");
  });
});

describe("Gradescope while it is switched off", () => {
  it("is never offered, picked or shown, except to disconnect it", () => {
    expect(GRADESCOPE_ENABLED).toBe(false);
    for (const f of [...FACULTIES.map((x) => [x]), []]) {
      expect(availablePlugins(f)).not.toContain("gradescope");
      expect(selectedTools(["moodle", "gradescope"], f)).toEqual(["moodle"]);
      expect(visiblePlugins(f, [], S)).not.toContain("gradescope");
      expect(visiblePlugins(f, [feed("gradescope")], S)).toContain("gradescope");
    }
  });
});

describe("fixHref", () => {
  it("opens the plugin when only one has a problem", () => {
    expect(fixHref([feed("moodle", "broken"), feed("moodle_ws", "expired")], S)).toBe("/app/settings#plugins/moodle");
  });
  it("opens the list for several plugins or a feed outside them", () => {
    expect(fixHref([feed("moodle", "broken"), feed("grpp", "expired")], S)).toBe("/app/settings#plugins");
    expect(fixHref([feed("moodle", "broken", "202503")], S)).toBe("/app/settings#plugins");
  });
});

describe("parsePluginTab", () => {
  it.each([
    ["#plugins/mcp", "mcp"],
    ["#plugins/sites", "sites"],
    ["#plugins", "sites"],
    ["#plugins/claude", "sites"],
    ["", "sites"],
  ])("%s", (hash, tab) => expect(parsePluginTab(hash)).toBe(tab));

  it("both sides are the list, not a plugin's page", () => {
    expect(parseSettingsHash("#plugins/mcp")).toEqual({ section: "plugins", plugin: null });
    expect(parseSettingsHash("#plugins/sites")).toEqual({ section: "plugins", plugin: null });
  });
});

describe("parseSettingsHash", () => {
  it.each([
    ["", "account", null],
    ["#nope", "account", null],
    ["courses", "courses", null],
    ["courses/moodle", "courses", null],
    ["plugins", "plugins", null],
    ["#plugins/grpp", "plugins", "grpp"],
    ["plugins/nope", "plugins", null],
    ["feeds", "plugins", null],
    ["status", "plugins", "moodle"],
  ])("%s → %s, %s", (hash, section, plugin) => {
    expect(parseSettingsHash(hash)).toEqual({ section, plugin });
  });
});

describe("Claude", () => {
  it("has its own settings page", () => {
    expect(parseSettingsHash("#plugins/claude")).toEqual({ section: "plugins", plugin: "claude" });
    expect(parseSettingsHash("#account/claude").plugin).toBeNull();
  });
  it("is never offered in onboarding", () => {
    for (const f of [...FACULTIES.map((x) => [x]), []]) {
      expect(availablePlugins(f)).not.toContain("claude");
      expect(defaultTools(f)).not.toContain("claude");
      expect(visiblePlugins(f, [], S)).not.toContain("claude");
    }
  });
});

describe("faculties", () => {
  it("reads the list, or the single column when older code changed it alone", () => {
    expect(readFaculties([], null)).toEqual([]);
    expect(readFaculties(["physics", "mathematics"], "physics")).toEqual(["physics", "mathematics"]);
    expect(readFaculties(["physics", "mathematics"], "chemistry")).toEqual(["chemistry"]);
    expect(readFaculties([], "chemistry")).toEqual(["chemistry"]);
    expect(readFaculties(["physics"], null)).toEqual(["physics"]);
  });
  it("drops unknown and repeated values", () => {
    expect(readFaculties(["physics", "no_such", "physics"], "physics")).toEqual(["physics"]);
  });
  it("ticks up to three", () => {
    expect(toggleFaculty([], "physics")).toEqual(["physics"]);
    expect(toggleFaculty(["physics", "other"], "physics")).toEqual(["other"]);
    expect(toggleFaculty(["physics", "other", "chemistry"], "biology")).toEqual(["physics", "other", "chemistry"]);
  });
  it("takes 1 to 3 different faculties in a change", () => {
    const ok = (faculties: string[]) => PatchMeBody.safeParse({ faculties }).success;
    expect(ok([])).toBe(false);
    expect(ok(["physics", "other", "chemistry"])).toBe(true);
    expect(ok(["physics", "other", "chemistry", "biology"])).toBe(false);
    expect(ok(["physics", "physics"])).toBe(false);
  });
});
