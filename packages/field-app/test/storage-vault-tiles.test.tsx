// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ComposeSparksHistoryResult,
  IndexBulksResult,
  type SparkSummary,
  StorageDetailResult,
  StorageUsageResult,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DROP_OLDER_TIMEOUT_MS,
  StorageHistoryTile,
  StorageSparksTile,
  useOlderVersions,
} from "../src/panels/StorageVaultTiles";
import { StoragePartPageView } from "../src/panels/storage/StoragePartPage";
import { NO_NAMES, sparkRowsOf, tileRowsOf } from "../src/panels/storage/storage-detail";
import { storageModelOf } from "../src/panels/storage/storage-model";
import { freesWords, historyTileOf } from "../src/panels/storage/storage-vault-tiles";
import { HistoryTileView } from "../src/panels/storage/VaultTiles";

// The Vault's History and Sparks tiles (DESIGN.md §8 "Settings → Storage", the Vault's tiles, 2026-12-19): History by
// agent, a tick on each row that can be cleared, what the ticked rows free and one Clear that runs History's own clear
// for each, with its refusal words; Sparks by spark, with Settings → Sparks' own clear and its question; Published
// apps and pages' versions old enough, removed app by app after one question; Boards by their own size.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = dirname(fileURLToPath(import.meta.url));
const json = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const BULKS = IndexBulksResult.parse(json("history-bulks.valid"));
const CATALOG = json("agent-catalog.valid") as {
  catalog: { id: string; label: string }[];
};
const LABELS = new Map(CATALOG.catalog.map((row) => [row.id, row.label] as const));
const VAULT = StorageDetailResult.parse(json("storage-detail.vault"));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (node: ReactElement) => act(async () => root.render(node));
const text = () => container.textContent ?? "";
const row = (key: string) => container.querySelector(`[data-row="${key}"]`);
function button(label: string) {
  const hit = Array.from(container.querySelectorAll("button")).find(
    (node) => node.textContent === label,
  );
  if (!hit) throw new Error(`Missing ${label}`);
  return hit;
}
const tick = (key: string) => row(key)?.querySelector<HTMLButtonElement>('[role="checkbox"]');

describe("History's tile, its model", () => {
  it("lists by agent in the catalog's order, then each Agent Profile, then the sparks' sessions, untickable", () => {
    const tile = historyTileOf(BULKS, LABELS);
    if (tile.kind !== "rows") throw new Error(tile.kind);
    expect(tile.rows.map((each) => [each.name, each.line, each.bytes, each.tick !== null])).toEqual(
      [
        ["Claude Code", "Run in VibeField · 312 sessions", 1_288_490_188, true],
        ["Claude Code", "Brought in from before VibeField · 1,842 sessions", 4_402_341_478, true],
        ["Work", "Agent Profile · Claude Code and Codex · 88 sessions", 440_401_920, true],
        [
          "Your sparks’ sessions",
          "212 sessions · they clear with their sparks",
          671_088_640,
          false,
        ],
      ],
    );
    // Codex waits to be brought in: it keeps nothing in History, so it is no row
    expect(tile.rows.some((each) => each.key === "out:codex")).toBe(false);
    expect(tile.rows.at(-1)?.sparks).toBe(true);
  });

  it("names what History cannot say yet, and ticks only what it measured and holds sessions", () => {
    const reading = IndexBulksResult.parse({
      ...BULKS,
      bulks: [
        { ...BULKS.bulks[0], state: "reading", readBytes: 52_000_000 },
        { ...BULKS.bulks[1], state: "clearing" },
        { ...BULKS.bulks[3], state: "unavailable" },
        { ...BULKS.bulks[4], sessions: 0 },
      ],
    });
    const tile = historyTileOf(reading, LABELS);
    if (tile.kind !== "rows") throw new Error(tile.kind);
    expect(tile.rows.map((each) => [each.line, each.tick])).toEqual([
      ["Run in VibeField · Importing · 52 MB read", null],
      // a clear finishing: its figures stand, nothing is offered on it
      ["Brought in from before VibeField · 1,842 sessions", null],
      ["Agent Profile · Claude Code and Codex · Not available right now.", null],
    ]);
    expect(historyTileOf("looking", LABELS)).toEqual({ kind: "counting" });
    expect(historyTileOf(null, LABELS)).toEqual({ kind: "unavailable" });
    expect(historyTileOf(IndexBulksResult.parse({ ...BULKS, bulks: [] }), LABELS)).toEqual({
      kind: "none",
    });
  });

  it("says what the ticked rows free, a floor where one is not sized", () => {
    const tile = historyTileOf(BULKS, LABELS);
    if (tile.kind !== "rows") throw new Error(tile.kind);
    expect(freesWords([])).toBe("Tick what to clear");
    expect(freesWords(tile.rows.slice(0, 2))).toBe("Frees about 5.7 GB");
    expect(freesWords([{ ...tile.rows[0]!, bytes: null }, tile.rows[2]!])).toBe(
      "Frees at least 440.4 MB",
    );
  });
});

describe("History's tile, drawn", () => {
  it("draws each row's tick, name, line, bar and size; the foot follows the ticks; Sparks picks the sparks' tile", async () => {
    const onOpenSparks = vi.fn();
    const onClear = vi.fn();
    const draw = (ticked: ReadonlySet<string>) =>
      render(
        createElement(HistoryTileView, {
          tile: historyTileOf(BULKS, LABELS),
          ticked,
          onTick: () => undefined,
          clearing: false,
          refused: null,
          onClear,
          onOpenSparks,
        }),
      );
    await draw(new Set());
    expect(row("ran:claude-code")?.textContent).toBe(
      "Claude CodeRun in VibeField · 312 sessions1.3 GB",
    );
    expect(row("ran:claude-code")?.querySelector(".vf-storage-panel__row-bar > i")).not.toBeNull();
    expect(tick("sparks")).toBeNull();
    expect(text()).toContain(
      "Clearing takes those sessions out of History for good. The agents’ own files stay, and a session you run again comes back.",
    );
    expect(text()).toContain("Tick what to clear");
    expect(button("Clear").disabled).toBe(true);
    // no By age: History's tile lists by agent alone
    expect(text()).not.toContain("By age");
    await act(async () => button("Sparks").click());
    expect(onOpenSparks).toHaveBeenCalledOnce();

    await draw(new Set(["out:claude-code"]));
    expect(tick("out:claude-code")?.getAttribute("aria-checked")).toBe("true");
    expect(text()).toContain("Frees about 4.4 GB");
    await act(async () => button("Clear 1").click());
    expect(onClear).toHaveBeenCalledOnce();
  });
});

/** fieldd as the tiles ask it. */
function fieldd(opts: { clear?: (params: unknown) => unknown; sparksClear?: () => unknown }) {
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async () => {
      throw new Error("no subscriptions here");
    }),
    request: vi.fn(async (method: string, params: unknown) => {
      if (method === "index.bulks") return BULKS;
      if (method === "agent.catalog") return CATALOG;
      if (method === "index.bulks.clear")
        return (opts.clear ?? (() => ({ cleared: { sessions: 1, bytes: 1 } })))(params);
      if (method === "compose.sparks.history") return SPARKS_HISTORY;
      if (method === "compose.sparks.list") return { sparks: SPARKS };
      if (method === "compose.sparks.history.clear")
        return (opts.sparksClear ?? (() => ({ cleared: { sessions: 1, bytes: 1 } })))();
      throw new Error(`unexpected request: ${method}`);
    }),
  } as unknown as FielddClient & { request: ReturnType<typeof vi.fn> };
}

describe("History's tile, wired", () => {
  it("clears each ticked row through History's own door, one after another, then reads and measures again", async () => {
    const client = fieldd({});
    const remeasure = vi.fn();
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageHistoryTile, { onOpenSparks: () => undefined, remeasure }),
      ),
    );
    expect(client.request).toHaveBeenCalledWith("index.bulks", {});
    await act(async () => tick("ran:claude-code")?.click());
    await act(async () => tick("profile:work")?.click());
    expect(text()).toContain("Frees about 1.7 GB");
    await act(async () => button("Clear 2").click());
    const clears = client.request.mock.calls.filter(([method]) => method === "index.bulks.clear");
    expect(clears.map(([, params]) => params)).toEqual([
      { bulk: "ran:claude-code" },
      { bulk: "profile:work" },
    ]);
    expect(remeasure).toHaveBeenCalledOnce();
    // the ticks go with the clear
    expect(text()).toContain("Tick what to clear");
  });

  it("says History's refusal words and clears nothing more for that row", async () => {
    const stale = Object.assign(new Error("stale"), {
      kind: "PRECONDITION_FAILED",
      details: { reason: "stale-confirmation" },
    });
    const running = Object.assign(new Error("running"), {
      kind: "UNAVAILABLE",
      details: { state: "sessions-running", remaining: 2 },
    });
    const client = fieldd({
      clear: (params) => {
        throw (params as { bulk: string }).bulk === "ran:claude-code" ? running : stale;
      },
    });
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageHistoryTile, { onOpenSparks: () => undefined, remeasure: vi.fn() }),
      ),
    );
    await act(async () => tick("ran:claude-code")?.click());
    await act(async () => tick("out:claude-code")?.click());
    await act(async () => button("Clear 2").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "2 sessions are still running here. Stop them, then clear. History changed. Review it again before clearing.",
    );
  });

  it("asks for a proof on a vault's History: a row ticked without one is reviewed again, never cleared", async () => {
    const client = fieldd({});
    const vaulted = IndexBulksResult.parse({
      ...BULKS,
      vaultSpace: { free: 100, total: 200, low: false },
      bulks: BULKS.bulks.map((bulk) =>
        bulk.id === "profile:work" ? { ...bulk, clearToken: "a".repeat(64) } : bulk,
      ),
    });
    client.request.mockImplementation(async (method: string) =>
      method === "index.bulks"
        ? vaulted
        : method === "agent.catalog"
          ? CATALOG
          : { cleared: { sessions: 1, bytes: 1 } },
    );
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageHistoryTile, { onOpenSparks: () => undefined, remeasure: vi.fn() }),
      ),
    );
    await act(async () => tick("ran:claude-code")?.click());
    await act(async () => tick("profile:work")?.click());
    await act(async () => button("Clear 2").click());
    const clears = client.request.mock.calls.filter(([method]) => method === "index.bulks.clear");
    expect(clears.map(([, params]) => params)).toEqual([
      { bulk: "profile:work", clearToken: "a".repeat(64) },
    ]);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "History changed. Review it again before clearing.",
    );
  });
});

const summary = (id: string, name: string): SparkSummary =>
  ({
    id,
    name,
    face: { seed: 1000 + id.length },
    agent: "claude",
    profiles: ["native"],
    thinksUnder: "native",
    folder: `/Users/you/sparks/${name.toLowerCase()}`,
    createdAt: "2026-10-29T11:02:10.118Z",
    updatedAt: "2026-10-29T11:02:10.118Z",
  }) as SparkSummary;
const SPARK_IDS = VAULT.part === "vault" ? (VAULT.sparks ?? []).map((row) => row.sparkId) : [];
const SPARKS = [summary(SPARK_IDS[0]!, "Scraper"), summary(SPARK_IDS[1]!, "Planner")];
const SPARKS_HISTORY = ComposeSparksHistoryResult.parse({
  state: "kept",
  sparks: [
    { id: SPARK_IDS[0], conversations: 48, lastActiveAt: null, bytes: 20_000_000 },
    { id: SPARK_IDS[1], conversations: 1, lastActiveAt: null, bytes: 1_000_000 },
  ],
  deleted: { sparks: 0, conversations: 0, bytes: null },
  total: { sparks: 2, conversations: 49, bytes: 21_000_000 },
  clearedAt: null,
});

describe("the Sparks tile", () => {
  it("lists each spark's space in the vault, named, with the conversations History keeps for it", () => {
    const named = new Map([
      [SPARK_IDS[0]!, { name: "Scraper", conversations: 48 }],
      [SPARK_IDS[1]!, { name: "Planner", conversations: null }],
    ]);
    expect(sparkRowsOf(VAULT, named)).toEqual([
      { key: SPARK_IDS[0], name: "Scraper", line: "48 conversations", bytes: 31_000_000 },
      { key: SPARK_IDS[1], name: "Planner", line: "", bytes: 17_000_000 },
    ]);
    expect(sparkRowsOf(null, named)).toBe("counting");
    expect(sparkRowsOf("unmeasured", named)).toBe("unmeasured");
    expect(sparkRowsOf(StorageDetailResult.parse({ ...VAULT, sparks: null }), named)).toBe(
      "unmeasured",
    );
  });

  it("clears every spark's conversations through Settings → Sparks' own door, after its question", async () => {
    const client = fieldd({});
    const remeasure = vi.fn();
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSparksTile, { detail: VAULT, remeasure }),
      ),
    );
    expect(row(SPARK_IDS[0]!)?.textContent).toBe("Scraper48 conversations31 MB");
    expect(text()).toContain(
      "Clearing spark history keeps every spark, its crew and its folder. Their conversations go.",
    );
    expect(text()).toContain("2 sparks · 49 conversations · 21 MB");
    await act(async () => button("Clear spark history…").click());
    expect(text()).toContain("Clear every spark's conversations?");
    expect(client.request).not.toHaveBeenCalledWith("compose.sparks.history.clear", {});
    await act(async () => button("Clear spark history").click());
    expect(client.request).toHaveBeenCalledWith("compose.sparks.history.clear", {});
    expect(remeasure).toHaveBeenCalledOnce();
  });
});

const USAGE = storageModelOf(StorageUsageResult.parse(json("storage-usage.valid")), false);

/** the vault's page over a detail, its older-versions row wired */
function Published({
  detail,
  remeasure,
}: {
  detail: StorageDetailResult;
  remeasure: () => void;
}): ReactElement {
  const older = useOlderVersions(detail, remeasure);
  return createElement(StoragePartPageView, {
    part: "vault",
    model: USAGE,
    picked: "published",
    onPick: () => undefined,
    rows: tileRowsOf("vault", detail, NO_NAMES),
    older,
  });
}

/** the same page while its detail comes and goes */
function Reread({ detail }: { detail: StorageDetailResult | "unmeasured" | null }): ReactElement {
  const older = useOlderVersions(detail, () => undefined);
  return createElement(StoragePartPageView, {
    part: "vault",
    model: USAGE,
    picked: "published",
    onPick: () => undefined,
    rows: {},
    older,
  });
}

const appsOf = (detail: StorageDetailResult) =>
  detail.part === "vault" ? (detail.apps ?? []) : [];

describe("Published apps and pages: the versions old enough, wired", () => {
  const both = StorageDetailResult.parse({
    ...VAULT,
    apps: appsOf(VAULT).map((app, index) => ({ ...app, oldVersions: index + 3 })),
  });

  it("counts the apps that keep one, asks once, then removes them app by app and measures again, no size before", async () => {
    const client = fieldd({});
    client.request.mockResolvedValue({ dropped: 3 });
    const remeasure = vi.fn();
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(Published, { detail: both, remeasure }),
      ),
    );
    expect(row("older")?.textContent).toBe(
      "Versions older than 30 daysIn 2 apps. Each keeps the version on show.Remove…",
    );
    await act(async () => button("Remove…").click());
    expect(client.request).not.toHaveBeenCalled();
    expect(text()).toContain("From 2 apps and pages.");
    await act(async () => button("Remove").click());
    expect(client.request.mock.calls).toEqual([
      [
        "artifact.version.dropOlder",
        { artifactId: "01JF8Z3K7M2Q4R6T8V0W1X3Y5Z" },
        { timeoutMs: DROP_OLDER_TIMEOUT_MS },
      ],
      [
        "artifact.version.dropOlder",
        { artifactId: "01JF8Z3K7M2Q4R6T8V0W1X3Y60" },
        { timeoutMs: DROP_OLDER_TIMEOUT_MS },
      ],
    ]);
    expect(remeasure).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("waits as long as a removal's collection takes, Removing… standing, and calls a time-out still running, never failed", async () => {
    const client = fieldd({});
    const answers: ((value: unknown) => void)[] = [];
    client.request.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const remeasure = vi.fn();
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(Published, { detail: both, remeasure }),
      ),
    );
    await act(async () => button("Remove…").click());
    await act(async () => button("Remove").click());
    // the call's bound covers the collection that frees the files (up to five minutes on a slow drive)
    expect(client.request).toHaveBeenCalledWith(
      "artifact.version.dropOlder",
      { artifactId: "01JF8Z3K7M2Q4R6T8V0W1X3Y5Z" },
      { timeoutMs: DROP_OLDER_TIMEOUT_MS },
    );
    expect(DROP_OLDER_TIMEOUT_MS).toBeGreaterThanOrEqual(5 * 60_000);
    // the long answer: Removing… stands, nothing is measured yet
    expect(button("Removing…").disabled).toBe(true);
    expect(remeasure).not.toHaveBeenCalled();
    await act(async () => answers[0]?.({ dropped: 12 }));
    expect(button("Removing…").disabled).toBe(true);
    await act(async () => answers[1]?.({ dropped: 3 }));
    expect(remeasure).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();

    // past the bound the client says time-out: the removal is still running in fieldd, never failed
    client.request.mockImplementation(async () => {
      throw Object.assign(new Error("no answer in time"), {
        kind: "UNAVAILABLE",
        details: { service: "fieldd", state: "timeout", timeoutMs: DROP_OLDER_TIMEOUT_MS },
      });
    });
    await act(async () => button("Remove…").click());
    await act(async () => button("Remove").click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[data-row="older"] [role="status"]')?.textContent).toBe(
      "Still removing the old versions of 2 apps. Look again in a moment.",
    );
  });

  it("an app no longer published has nothing to remove; any other refusal says how many apps kept theirs", async () => {
    const client = fieldd({});
    client.request.mockImplementation(async (_method: string, params: { artifactId: string }) => {
      throw Object.assign(new Error("no"), {
        kind: params.artifactId.endsWith("5Z") ? "NOT_FOUND" : "UNAVAILABLE",
      });
    });
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(Published, { detail: both, remeasure: vi.fn() }),
      ),
    );
    await act(async () => button("Remove…").click());
    await act(async () => button("Remove").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn’t remove the old versions of 1 app now.",
    );
  });

  it("keeps its count only while the detail is read again, with Remove… off, and never a count past a failed reading", async () => {
    const client = fieldd({});
    const view = (detail: StorageDetailResult | "unmeasured" | null) =>
      createElement(FielddProvider, { client }, createElement(Reread, { detail }));
    await render(view(both));
    await act(async () => button("Remove…").click());
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
    // the detail is asked again (another tile's clear): the count stands, Remove… is off, the question closes
    await render(view(null));
    expect(row("older")?.textContent).toContain("In 2 apps.");
    expect(button("Remove…").disabled).toBe(true);
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    // the reading failed: no count is kept, no row
    await render(view("unmeasured"));
    expect(row("older")).toBeNull();
    expect(client.request).not.toHaveBeenCalled();
  });

  it("draws no row when no app keeps a version old enough", async () => {
    const none = StorageDetailResult.parse({
      ...VAULT,
      apps: appsOf(VAULT).map((app) => ({ ...app, oldVersions: 0 })),
    });
    await render(
      createElement(
        FielddProvider,
        { client: fieldd({}) },
        createElement(Published, { detail: none, remeasure: vi.fn() }),
      ),
    );
    expect(row("older")).toBeNull();
  });
});

describe("Boards", () => {
  it("lists each board by its own document, their pictures on one row, then the pictures no board shows", () => {
    const detail = StorageDetailResult.parse({
      ...VAULT,
      boards: (VAULT.part === "vault" ? (VAULT.boards ?? []) : []).map((board, index) => ({
        ...board,
        pictures: index === 0 ? 140 : null,
      })),
      unshownPictures: { count: 31, bytes: 64_000_000 },
    });
    const rows = tileRowsOf("vault", detail, NO_NAMES).boards;
    if (rows === undefined || rows === "counting" || rows === "unmeasured")
      throw new Error("no rows");
    expect(rows.map((each) => [each.name, each.line, each.bytes])).toEqual([
      ["A board", "140 pictures", 5_200_000],
      ["A board", "", 1_800_000],
      [
        "Pictures on your boards",
        "410 pictures, each kept once however many boards show it",
        690_000_000,
      ],
      [
        "Pictures no board shows",
        "Taken off their boards, past any undo, and shown on none of your computers.",
        64_000_000,
      ],
    ]);
  });
});
