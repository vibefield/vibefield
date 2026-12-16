import {
  PluginRegistrySnapshot,
  PluginRuntimeDiagnosticsSnapshot,
  type PluginRuntimeDoctorIssueCode,
  type PluginsCatalog,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  CATALOG_LISTED,
  PLUGINS_FIXTURE_HELD_SNAPSHOT,
  PLUGINS_FIXTURE_LISTED_SNAPSHOT,
  PLUGINS_FIXTURE_NOT_WORKING_SNAPSHOT,
  PLUGINS_FIXTURE_RUNTIME,
  PLUGINS_FIXTURE_RUNTIME_ERROR,
  PLUGINS_FIXTURE_SNAPSHOT,
} from "../src/design-system/plugins-fixtures";
import { type Pack, packsOf } from "../src/frame/plugins/packs-model";
import { runtimeFailures } from "../src/frame/plugins/plugins-model";
import * as words from "../src/frame/plugins/plugins-words";

// MK-5b — a plugin whose runtime failed, in the Plugins popup's model (DESIGN.md §8 "Plugins — the frame's second
// popup", MK-5b's drawing; "In packs": a pack that isn't working says so in the band, in its row's words): which
// plugins fieldd's runtime read says failed, read by the Doctor's codes and never its words (`runtimeFailures`), and
// the packs that say so, the ones whose Try again mends them, and the line of a pack that can't run. Pure: the band
// over the same fixtures is `plugins-popup.test.tsx`'s.

const failed = runtimeFailures(PLUGINS_FIXTURE_RUNTIME);

describe("which plugins' runtime failed (MK-5b)", () => {
  it("reads fieldd's runtime by the Doctor's codes: a failed service, or a failure in a window still connected", () => {
    // Comment pad's failure is the last report of a window that left, which is not read; whether Desk clock is on
    // is the registry's to say
    expect([...failed].sort()).toEqual([
      "example.desk-clock",
      "example.kv-service",
      "vibefield.simulator",
    ]);
  });

  it("reads a failed behavior generation and a suspended breaker, and no warning or other error", () => {
    const simulators = PLUGINS_FIXTURE_RUNTIME.plugins.find(
      (plugin) => plugin.pluginId === "vibefield.simulator",
    );
    if (simulators === undefined) throw new Error("the fixture holds no iOS Simulator runtime");
    const says = (code: PluginRuntimeDoctorIssueCode, severity: "warning" | "error"): boolean => {
      const issue = {
        code,
        severity,
        face: "behavior",
        participantId: "fixture-window",
        message: "fixture",
      };
      const runtime = PluginRuntimeDiagnosticsSnapshot.parse({
        ...PLUGINS_FIXTURE_RUNTIME,
        plugins: [{ ...simulators, issues: [issue] }],
      });
      return runtimeFailures(runtime).has("vibefield.simulator");
    };
    expect(says("behavior-generation-failed", "error")).toBe(true);
    expect(says("behavior-suspended", "error")).toBe(true);
    expect(says("behavior-blocked", "warning")).toBe(false);
    expect(says("cleanup-errors", "warning")).toBe(false);
    expect(says("scope-non-quiescent", "error")).toBe(false);
    expect(says("target-not-current", "error")).toBe(false);
    expect(says("update-failed", "error")).toBe(false);
  });

  it("reads a window as left by its renderer's own word too, when the Doctor's mark was cut", () => {
    const simulators = PLUGINS_FIXTURE_RUNTIME.plugins.find(
      (plugin) => plugin.pluginId === "vibefield.simulator",
    );
    if (simulators === undefined) throw new Error("the fixture holds no iOS Simulator runtime");
    // its failure is still among the issues, its window's renderer-disconnected mark past the limit
    const left = PluginRuntimeDiagnosticsSnapshot.parse({
      ...PLUGINS_FIXTURE_RUNTIME,
      plugins: [
        {
          ...simulators,
          renderers: simulators.renderers.map((renderer) => ({ ...renderer, connected: false })),
          omittedIssues: 1,
        },
      ],
    });
    expect(simulators.issues.map((issue) => issue.code)).toEqual(["controller-failed"]);
    expect(runtimeFailures(left).has("vibefield.simulator")).toBe(false);
  });
});

/** The packs, with the window's own set of plugins that cannot start here and the plugins whose runtime failed. */
const packsWith = (
  snapshot: PluginRegistrySnapshot,
  catalog: PluginsCatalog | null,
  unstarted: ReadonlySet<string> = new Set<string>(),
  failing: ReadonlySet<string> = failed,
): Pack[] => packsOf({ snapshot, catalog, community: true, unstarted, failed: failing });
const troubleOf = (packs: readonly Pack[], id: string) =>
  packs.find((pack) => pack.id === id)?.trouble ?? null;

describe('the packs that aren\'t working, and their Try again (MK-5b; §8 "In packs")', () => {
  it("says a pack that is on and whose runtime failed isn't working, in its row's words, with Try again turning it off and on", () => {
    const packs = packsWith(PLUGINS_FIXTURE_SNAPSHOT, null);
    expect(troubleOf(packs, "vibefield.simulator")).toEqual({
      line: words.INSTALLED_LINE.broken("iOS Simulator"),
      attention: true,
      retry: "restart",
    });
    // a Sideloaded plugin too: Try again follows the switch (N18, 2026-11-17)
    expect(troubleOf(packs, "example.kv-service")?.retry).toBe("restart");
    // working, or not installed whatever its last report says: nothing is wrong
    expect(troubleOf(packs, "vibefield.essential")).toBeNull();
    const clock = packs.find((pack) => pack.id === "example.desk-clock");
    expect([clock?.installed, clock?.trouble]).toEqual([false, null]);
  });

  it("says it of a plugin that cannot start in this window too (item 476), and of one fieldd stopped, whose Try again turns it on", () => {
    const unstarted = packsWith(
      PLUGINS_FIXTURE_SNAPSHOT,
      null,
      new Set(["vibefield.simulator"]),
      new Set(),
    );
    expect(troubleOf(unstarted, "vibefield.simulator")?.line).toBe(
      words.INSTALLED_LINE.broken("iOS Simulator"),
    );
    const stopped = PluginRegistrySnapshot.parse({
      ...PLUGINS_FIXTURE_SNAPSHOT,
      plugins: PLUGINS_FIXTURE_SNAPSHOT.plugins.map((plugin) =>
        plugin.id === "example.kv-service" ? { ...plugin, service: "quarantined" } : plugin,
      ),
    });
    // a plugin fieldd stopped that also cannot start here keeps the stopped line: likely one fault seen twice
    expect(
      troubleOf(packsWith(stopped, null, new Set(["example.kv-service"])), "example.kv-service"),
    ).toEqual({
      line: words.INSTALLED_LINE.stopped,
      attention: true,
      ink: "attention",
      retry: "start",
    });
  });

  it("never says fieldd's own words for a failure, only the row's", () => {
    const said = packsWith(PLUGINS_FIXTURE_SNAPSHOT, null).map((pack) => pack.trouble?.line ?? "");
    expect(said.join(" ")).not.toContain(PLUGINS_FIXTURE_RUNTIME_ERROR);
  });

  it("offers Try again on a pack from the plugin list too, whose switch stands here", () => {
    const packs = packsWith(
      PLUGINS_FIXTURE_LISTED_SNAPSHOT,
      CATALOG_LISTED,
      new Set(),
      new Set(["acme.kanban"]),
    );
    expect(troubleOf(packs, "acme.kanban")?.retry).toBe("restart");
  });

  it("says a line of its own for a pack that can't run, with nothing a press mends", () => {
    const packs = packsWith(PLUGINS_FIXTURE_NOT_WORKING_SNAPSHOT, null);
    const gauge = packs.find(
      (pack) => pack.trouble?.line === words.INSTALLED_LINE.cantRun("Gauge"),
    );
    expect(gauge?.trouble).toEqual({
      line: words.INSTALLED_LINE.cantRun("Gauge"),
      attention: true,
      retry: null,
    });
    expect(gauge?.runs).toBe(false);
  });

  it("says a held pack's line, held while community plugins are off, installed and off, with no Try again", () => {
    const packs = packsWith(
      PLUGINS_FIXTURE_HELD_SNAPSHOT,
      CATALOG_LISTED,
      new Set(),
      new Set(["acme.kanban"]),
    );
    const kanban = packs.find((pack) => pack.id === "acme.kanban");
    expect(kanban?.installed).toBe(true);
    expect(kanban?.trouble?.line.startsWith(words.HELD_LINE.bare)).toBe(true);
    expect(kanban?.trouble?.retry).toBeNull();
  });
});
