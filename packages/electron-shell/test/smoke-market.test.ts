// MK-6 — smoke:market's pure half (testing/smoke-market.ts): the run's fixture as the stager hands
// it (`VF_MARKET_FIXTURE`), the rows a run runs, and each judge the rows hold the popup and
// fieldd's doors to — since PK-9 (2026-12-16) the popup's one page of mats, its band, a pack's page and its card. The rows
// themselves are held in the product: `pnpm smoke:market`, five launches over a plugin list of the run's own (desk-gates
// row 37); here every expression they send the window is compiled.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PluginRegistrySnapshot, PluginsCatalog } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  expectedCatalogState,
  judgeAbsent,
  judgeCard,
  judgeCarry,
  judgeInsideWords,
  judgeListedRow,
  judgeRead,
  judgeRefused,
  judgeRemoveAsk,
  judgeSearch,
  judgeShelf,
  MARKET_FIXTURE_ENV,
  MARKET_READS,
  MARKET_ROWS,
  MARKET_ROWS_ENV,
  MARKET_RUNS,
  type MarketFixture,
  type MarketRun,
  marketFixture,
  marketRows,
  marketRowsLine,
  NO_LIST_WORDS,
  packOfMat,
  READY_FOOT,
  refusalOf,
  type ShelfSeen,
} from "../src/testing/smoke-market";

const CLOCK = "vibefield.example.desk-clock";
const DIAL = "acme.desk-dial";

function fixture(run: MarketRun): MarketFixture {
  return {
    run,
    list: "file:///tmp/vf-market-fixture-x/listed/index.json",
    vibefield: {
      id: CLOCK,
      title: "Desk clock",
      version: "0.1.0",
      objects: [{ type: CLOCK, label: "Clock" }],
    },
    community: {
      id: DIAL,
      title: "Desk dial",
      version: "1.0.0",
      objects: [{ type: DIAL, label: "Dial" }],
    },
    featured: [CLOCK],
    next:
      run === "update"
        ? {
            version: "0.2.0",
            asks: ["canvas.write"],
            index: "/tmp/vf-market-fixture-x/update/next/index.json",
            signature: "/tmp/vf-market-fixture-x/update/next/index.json.sig",
            into: "/tmp/vf-market-fixture-x/update/index.json",
            intoSignature: "/tmp/vf-market-fixture-x/update/index.json.sig",
          }
        : null,
  };
}

const release = {
  version: "0.1.0",
  artifactUrl: "artifacts/x.vfplugin",
  sha256: `sha256:${"a".repeat(64)}`,
  minApp: ">=0.0.0",
  minContracts: "^0.1.0",
  publishedAt: 1,
};

function catalog(over: Partial<PluginsCatalog> = {}): PluginsCatalog {
  return {
    state: "ready",
    checkedAt: 1_700_000_000_000,
    plugins: [
      { id: CLOCK, listedAs: "vibefield", latest: release, compatible: true },
      { id: DIAL, listedAs: "community", latest: release, compatible: true },
    ],
    featured: [CLOCK],
    updates: 0,
    ...over,
  } as PluginsCatalog;
}

const seen = (line: string) => ({ line, all: `Essential pack Always installed ${line}` });

type Row = PluginRegistrySnapshot["plugins"][number];
const row = (id: string, over: Partial<Row> = {}): Row =>
  ({
    id,
    version: "0.1.0",
    title: id,
    source: "registry",
    state: "enabled",
    enabled: true,
    ...over,
  }) as Row;
const snapshot = (plugins: Row[]): PluginRegistrySnapshot => ({
  generation: 1,
  plugins,
  problems: [],
});

/** a refusal as the window's fieldd client raises one (fieldd-client's FielddRpcError's fields) */
function raised(kind: string, details: Record<string, unknown>): Error {
  return Object.assign(new Error("registry unreachable: ENOENT /tmp/x/index.json"), {
    kind,
    details,
  });
}

describe("the fixture the stager hands the run", () => {
  it("is read whole, or the run says why it has none", () => {
    expect(marketFixture({})).toEqual({ problem: expect.stringContaining(MARKET_FIXTURE_ENV) });
    expect(marketFixture({ [MARKET_FIXTURE_ENV]: "{" })).toEqual({
      problem: `${MARKET_FIXTURE_ENV} is not JSON`,
    });
    expect(marketFixture({ [MARKET_FIXTURE_ENV]: "null" })).toHaveProperty("problem");
    const bad = (over: Record<string, unknown>) =>
      marketFixture({ [MARKET_FIXTURE_ENV]: JSON.stringify({ ...fixture("listed"), ...over }) });
    expect(bad({ run: "melted" })).toHaveProperty("problem");
    expect(bad({ list: 7 })).toHaveProperty("problem");
    expect(bad({ vibefield: { ...fixture("listed").vibefield, objects: [] } })).toHaveProperty(
      "problem",
    );
    expect(bad({ featured: [1] })).toHaveProperty("problem");
    for (const run of MARKET_RUNS) {
      expect(marketFixture({ [MARKET_FIXTURE_ENV]: JSON.stringify(fixture(run)) })).toEqual({
        fixture: fixture(run),
      });
    }
  });

  it("holds an update run to its second list, and every other run to none", () => {
    const update = fixture("update");
    expect(
      marketFixture({ [MARKET_FIXTURE_ENV]: JSON.stringify({ ...update, next: null }) }),
    ).toHaveProperty("problem");
    expect(
      marketFixture({
        [MARKET_FIXTURE_ENV]: JSON.stringify({ ...fixture("listed"), next: update.next }),
      }),
    ).toHaveProperty("problem");
  });
});

describe("the rows a run runs", () => {
  it("are the run's own, the rows on the lane's code first in each run", () => {
    expect(marketRows("forged", {}).rows).toEqual(MARKET_ROWS.forged);
    for (const run of MARKET_RUNS) {
      const rows = MARKET_ROWS[run];
      const firstWaiting = rows.findIndex((r) => r.needs !== null);
      const after = firstWaiting < 0 ? [] : rows.slice(firstWaiting);
      expect(
        after.every((r) => r.needs !== null),
        run,
      ).toBe(true);
    }
    expect(MARKET_ROWS.forged.every((r) => r.needs === null)).toBe(true);
    expect(MARKET_ROWS.offline.every((r) => r.needs === null)).toBe(true);
  });

  it("narrow to the names VF_MARKET_ROWS gives, and say a name no run has", () => {
    const narrowed = marketRows("listed", { [MARKET_ROWS_ENV]: " READ,DOOR ,NOPE" });
    expect(narrowed.rows.map((r) => r.name)).toEqual(["READ", "DOOR"]);
    expect(narrowed.unknown).toEqual(["NOPE"]);
    expect(narrowed.parked).toEqual([]);
    // one list for every run: a run runs those of its own it names, and another run's are no error
    expect(marketRows("update", { [MARKET_ROWS_ENV]: "READ,COUNT" })).toEqual({
      rows: [{ name: "COUNT", needs: null }],
      parked: [],
      unknown: [],
    });
  });

  it("park none, wait on none, and run LAY after INSTALL and CARRY after LAY (PK-9; it was RISE, C36)", () => {
    const listed = marketRows("listed", {});
    // CARRY reads the clock's pack on the board, which hangs it only while the clock INSTALL took is installed, until
    // REMOVE; LAY took RISE's place, and PICTURES moved to smoke:canvas's rows (smoke-more.ts)
    expect(listed.rows.map((r) => r.name)).toEqual([
      "READ",
      "COMMUNITY-CLOSED",
      "DOOR",
      "SHELF",
      "INSTALL",
      "LAY",
      "CARRY",
      "REMOVE",
      "COMMUNITY",
    ]);
    for (const run of MARKET_RUNS) {
      expect(marketRows(run, {}), run).toEqual({ rows: MARKET_ROWS[run], parked: [], unknown: [] });
      for (const row of MARKET_ROWS[run]) {
        expect(row.needs, `${run} ${row.name}`).toBeNull();
        expect(row.parked, `${run} ${row.name}`).toBeUndefined();
      }
    }
    // the names the tabs' rows had are no row's now
    expect(marketRows("listed", { [MARKET_ROWS_ENV]: "RISE,PICTURES" }).unknown).toEqual([
      "RISE",
      "PICTURES",
    ]);
  });

  it("say each run's rows on its SMOKE_MARKET_ROWS line, and an empty parked (C36)", () => {
    const said = (run: MarketRun, env: NodeJS.ProcessEnv = {}) => {
      const line = marketRowsLine(run, marketRows(run, env));
      expect(line.startsWith("SMOKE_MARKET_ROWS {")).toBe(true);
      return JSON.parse(line.slice("SMOKE_MARKET_ROWS ".length)) as {
        run: string;
        rows: string[];
        parked: Record<string, string>;
      };
    };
    const listed = said("listed");
    expect(listed.run).toBe("listed");
    expect(listed.rows).toEqual(marketRows("listed", {}).rows.map((r) => r.name));
    expect(listed.parked).toEqual({});
    expect(said("listed", { [MARKET_ROWS_ENV]: "CARRY" }).parked).toEqual({});
    expect(said("forged").parked).toEqual({});
  });
});

describe("READ — the read on open", () => {
  it("wants ready on listed, tampered and update; refused when forged; unreachable offline", () => {
    expect(MARKET_RUNS.map(expectedCatalogState)).toEqual([
      "ready",
      "ready",
      "refused",
      "unreachable",
      "ready",
    ]);
  });

  it("passes a ready list with both entries as listed, the pick, and the list's line with its time", () => {
    const line = "2 plugins, 2 objects · checked 14:02";
    expect(judgeRead(fixture("listed"), catalog(), seen(line))).toEqual([]);
    expect(READY_FOOT.test("1 plugin, 1 object · checked Nov 6, 14:02")).toBe(true);
    expect(READY_FOOT.test("2 plugins, 2 objects · checked 14:02 · community off")).toBe(true);
    expect(READY_FOOT.test("Reading the plugin list… · showing the list from 14:02")).toBe(false);
  });

  it("names a community entry read as VibeField's, a missing pick, a line with no time", () => {
    const flipped = catalog({
      plugins: [
        { id: CLOCK, listedAs: "vibefield", latest: release, compatible: true },
        { id: DIAL, listedAs: "vibefield", latest: release, compatible: true },
      ] as PluginsCatalog["plugins"],
      featured: [],
    });
    expect(judgeRead(fixture("listed"), flipped, seen("2 plugins, 2 objects"))).toEqual([
      `${DIAL} is listed as vibefield, not community`,
      `the pick is [], not ["${CLOCK}"]`,
      'the list\'s line says "2 plugins, 2 objects", not "N plugins, N objects · checked HH:MM"',
    ]);
  });

  it("holds a forged and an offline run to the words for no list, on the list's line", () => {
    const refused = catalog({ state: "refused", checkedAt: null, plugins: [] });
    const words = NO_LIST_WORDS.refused;
    expect(judgeRead(fixture("forged"), refused, seen(words))).toEqual([]);
    const offline = catalog({ state: "unreachable", checkedAt: null, plugins: [] });
    expect(judgeRead(fixture("offline"), offline, seen(words))).toEqual([
      `the list's line says "${words}", not "${NO_LIST_WORDS.unreachable}"`,
    ]);
    expect(judgeRead(fixture("forged"), catalog(), seen(words))).toEqual([
      "fieldd's list is ready, not refused",
      "a list is held from a run that read none",
    ]);
  });
});

describe("WORDS — no inside of VibeField's on screen", () => {
  it("passes the popup's own words", () => {
    const words =
      "Essential pack Always installed Desk clock Install Community plugins Off until you turn them on Note A sticky note. Tap it and write. Put one on the desk ↵ On the pegboard Details Offline · no plugin list yet";
    expect(judgeInsideWords(words, [CLOCK])).toEqual([]);
  });

  it("names an inside word, an address and an id, each once with what stood around it", () => {
    const problems = judgeInsideWords(
      `The registry's signature didn't verify · ${CLOCK} from https://example.test/x`,
      [CLOCK],
    );
    expect(problems).toHaveLength(4);
    expect(problems[0]).toMatch(/^the popup says "signature"/u);
    expect(problems[1]).toMatch(/^the popup says "registry"/u);
    expect(problems[2]).toMatch(/^the popup shows an address/u);
    expect(problems[3]?.startsWith(`the popup shows ${CLOCK} (`)).toBe(true);
  });
});

describe("the doors' refusals", () => {
  it("reads a refusal's kind and its data, nested or not", () => {
    expect(
      refusalOf(raised("PRECONDITION_FAILED", { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" })),
    ).toEqual({
      kind: "PRECONDITION_FAILED",
      pluginKind: "PLUGIN_ARTIFACT_MISMATCH",
      reasonCode: null,
    });
    expect(
      refusalOf(
        raised("PRECONDITION_FAILED", { details: { reasonCode: "COMMUNITY_SWITCH_CLOSED" } }),
      )?.reasonCode,
    ).toBe("COMMUNITY_SWITCH_CLOSED");
    expect(refusalOf("no")).toBeNull();
  });

  it("names an answer where a refusal was owed, and a refusal of the wrong kind, never its message", () => {
    expect(judgeRefused("DOOR", null, { kind: "UNAVAILABLE" })).toEqual([
      "DOOR: answered, not refused",
    ]);
    const problems = judgeRefused(
      "DOOR",
      raised("UNAVAILABLE", { pluginKind: "PLUGIN_SOURCE_UNAVAILABLE" }),
      { kind: "PRECONDITION_FAILED", pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
    );
    expect(problems).toEqual([
      "DOOR: refused with kind UNAVAILABLE, not PRECONDITION_FAILED",
      "DOOR: refused with pluginKind PLUGIN_SOURCE_UNAVAILABLE, not PLUGIN_ARTIFACT_MISMATCH",
    ]);
    expect(problems.join(" ")).not.toContain("/tmp/x");
    expect(
      judgeRefused(
        "COMMUNITY-CLOSED",
        raised("PRECONDITION_FAILED", {
          pluginKind: "PLUGIN_CAPABILITY_DENIED",
          reasonCode: "COMMUNITY_SWITCH_CLOSED",
        }),
        {
          kind: "PRECONDITION_FAILED",
          pluginKind: "PLUGIN_CAPABILITY_DENIED",
          reasonCode: "COMMUNITY_SWITCH_CLOSED",
        },
      ),
    ).toEqual([]);
  });
});

describe("fieldd's rows", () => {
  it("holds an installed plugin to its row: from the list, on, at its version", () => {
    expect(judgeListedRow(snapshot([row(CLOCK)]), CLOCK, "0.1.0")).toEqual([]);
    expect(judgeListedRow(snapshot([]), CLOCK, "0.1.0")).toEqual([`${CLOCK}: no row`]);
    expect(
      judgeListedRow(
        snapshot([row(CLOCK, { source: "dev-linked", state: "disabled", enabled: false })]),
        CLOCK,
        "0.2.0",
      ),
    ).toEqual([
      `${CLOCK}: its row is dev-linked, not registry`,
      `${CLOCK}: disabled, not enabled`,
      `${CLOCK}: at 0.1.0, not 0.2.0`,
    ]);
  });

  it("holds a refused install to no row at all", () => {
    expect(judgeAbsent(snapshot([row(DIAL)]), CLOCK)).toEqual([]);
    expect(judgeAbsent(snapshot([row(CLOCK)]), CLOCK)).toEqual([
      `${CLOCK}: a row stands, installed`,
    ]);
  });
});

describe("SHELF — the mats in their order, the community tile last", () => {
  const mat = (name: string, pill: string | null = null, dim = false) => ({ name, pill, dim });
  const shelf = (mats: ShelfSeen["mats"], at = mats.length): ShelfSeen => ({
    mats,
    communityTile: at,
    tiles: mats.length + 1,
  });
  const off = shelf([
    mat("Essential pack"),
    mat("Browser"),
    mat("Desk clock, not installed", "Install"),
  ]);

  it("reads a mat's name back into its pack and whether you have it", () => {
    expect(packOfMat("Desk clock, not installed")).toEqual({
      title: "Desk clock",
      installed: false,
    });
    expect(packOfMat("Essential pack")).toEqual({ title: "Essential pack", installed: true });
  });

  it("passes the Essential pack first, the ones you have first, the clock with Install, the tile last", () => {
    expect(judgeShelf(fixture("listed"), off, false)).toEqual([]);
    const on = shelf([...off.mats, mat("Desk dial, not installed", "Install")]);
    expect(judgeShelf(fixture("listed"), on, true)).toEqual([]);
  });

  it("names the Essential pack out of first place, one you don't have before one you do, and the clock's pill", () => {
    const wrong = shelf([
      mat("Desk clock, not installed", "Update"),
      mat("Essential pack"),
      mat("Browser"),
    ]);
    expect(judgeShelf(fixture("listed"), wrong, false)).toEqual([
      "the first mat is Desk clock, not the Essential pack",
      "Desk clock, which you don't have, stands before Browser, which you do",
      'Desk clock\'s pill says "Update", not Install',
    ]);
    expect(
      judgeShelf(fixture("listed"), shelf([mat("Essential pack"), mat("Desk clock")]), false),
    ).toEqual(["Desk clock stands installed", "Desk clock's pill says null, not Install"]);
    expect(judgeShelf(fixture("listed"), shelf([mat("Essential pack")]), false)).toEqual([
      "Desk clock has no mat",
    ]);
  });

  it("names a community pack while off, none while on, one before VibeField's, the tile out of place", () => {
    const dial = mat("Desk dial, not installed", "Install");
    expect(judgeShelf(fixture("listed"), shelf([...off.mats, dial], 0), false)).toEqual([
      "Desk dial has a mat while community plugins are off",
      '"Community plugins" stands at 0 of 5, not at the end',
    ]);
    expect(judgeShelf(fixture("listed"), off, true)).toEqual([
      "Desk dial has no mat with community plugins on",
    ]);
    const before = shelf([
      mat("Essential pack"),
      dial,
      mat("Desk clock, not installed", "Install"),
    ]);
    expect(judgeShelf(fixture("listed"), before, true)).toEqual([
      "a community pack stands before VibeField's",
    ]);
  });

  it("holds a search by an object's name to that object picked and its pack's mat undimmed", () => {
    const clock = fixture("listed").vibefield;
    const searched = shelf([
      mat("Essential pack", null, true),
      mat("Desk clock, not installed", "Install"),
    ]);
    expect(judgeSearch(clock, "Clock", searched)).toEqual([]);
    expect(
      judgeSearch(clock, "Note", shelf([mat("Desk clock, not installed", "Install", true)])),
    ).toEqual(['"Clock" picked "Note", not Clock', '"Clock" dimmed Desk clock\'s mat']);
    expect(judgeSearch(clock, null, shelf([]))).toEqual([
      '"Clock" picked null, not Clock',
      '"Clock" left Desk clock no mat',
    ]);
  });
});

describe("INSTALL, CARRY and REMOVE — the card, the pick from the board, the question", () => {
  const clock = fixture("listed").vibefield;

  it("holds the card to the pack's objects, nothing beyond drawing them, and where it installs", () => {
    const card =
      "Install Desk clock? It adds 1 object to your pegboard: Clock It can: Nothing beyond drawing its own objects It installs on this Mac. Cancel Install ↵";
    expect(judgeCard(clock, card)).toEqual([]);
    expect(judgeCard(clock, "Install Desk clock? It installs everywhere.")).toEqual([
      'the card does not say "Clock"',
      'the card does not say "Nothing beyond drawing its own objects"',
      "the card does not say where it installs",
    ]);
  });

  it("holds the question to the pack, this one desktop, and the ones on your desks drawing as missing", () => {
    const asked =
      "Remove Desk clock? It goes from this Mac. The ones on your desks stay, and draw as missing until you install it again. Cancel Remove";
    expect(judgeRemoveAsk("Desk clock", asked)).toEqual([]);
    expect(judgeRemoveAsk("Desk clock", "Remove it? It goes from all your desktops.")).toEqual([
      'the question does not ask "Remove Desk clock?"',
      "the question does not say it goes from this desktop alone",
      "the question does not say the ones on your desks draw as missing",
    ]);
  });

  it("holds More in Plugins… from the board on a pack to that pack's object picked, the board folded", () => {
    expect(
      judgeCarry({ band: "Clock", pressed: "Desk clock", folded: true }, "Desk clock", "Clock"),
    ).toEqual([]);
    expect(
      judgeCarry({ band: "Note", pressed: "Essential pack", folded: false }, "Desk clock", "Clock"),
    ).toEqual([
      'Plugins opened from Desk clock with the band on "Note", not Clock',
      "Plugins opened from Desk clock with Essential pack picked",
      "the board did not fold as More in Plugins opened Plugins",
    ]);
  });
});

describe("the reads the rows send the window", () => {
  it("each compiles as JavaScript", () => {
    for (const [name, expression] of Object.entries(MARKET_READS))
      expect(() => new Function(`return (${expression});`), name).not.toThrow();
  });
});

// Held in the source, as ES-6's row is (smoke-chat-night.test.ts): the script at both package
// roots, its place in the landing gate, and its row in desk-gates.
describe("smoke:market's row", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const read = (path: string): string => readFileSync(join(root, path), "utf8");

  it("names the script at both package roots, the desktop's staging the list first", () => {
    const desktop = JSON.parse(read("apps/desktop/package.json")) as {
      scripts: Record<string, string>;
    };
    const rootPackage = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(desktop.scripts["smoke:market"]).toMatch(
      /node packaging\/stage-market-fixture\.mjs -- node packaging\/run-smoke\.mjs --smoke-canvas --market$/u,
    );
    expect(rootPackage.scripts["smoke:market"]).toBe(
      "pnpm --filter @vibefield/desktop smoke:market",
    );
  });

  it("runs at the landing, after smoke:bundled", () => {
    const gate = read("scripts/gate-landing.mjs");
    const bundled = gate.indexOf('name: "smoke:bundled"');
    const market = gate.indexOf('name: "smoke:market"');
    expect(bundled).toBeGreaterThan(0);
    expect(market).toBeGreaterThan(bundled);
  });

  it("prints its rows line after the name check, before the GPU's and the desk's reds", () => {
    // a run red before its desk is revealed still says its parked rows (VF-PM, 2026-11-14 07:31Z)
    const smoke = read("packages/electron-shell/src/testing/smoke.ts");
    const call = "console.log(marketRowsLine(";
    const from = smoke.indexOf("const picked = marketRows(");
    const at = (text: string): number => smoke.indexOf(text, from);
    expect(from).toBeGreaterThan(0);
    expect(smoke.split(call)).toHaveLength(2);
    expect(at("no market row is named")).toBeGreaterThan(from);
    expect(at(call)).toBeGreaterThan(at("no market row is named"));
    expect(at(call)).toBeLessThan(at("the market's rows need the GPU"));
    expect(at(call)).toBeLessThan(at("the market's desk revealed"));
  });

  it("has its row in desk-gates, and its doors", () => {
    const gates = read("docs/desk-gates.md");
    expect(gates).toMatch(/\| 37 \| smoke:market \| `pnpm smoke:market`/u);
    expect(gates).toContain(`| \`${MARKET_FIXTURE_ENV}\` |`);
    expect(gates).toContain(`| \`${MARKET_ROWS_ENV}\` |`);
  });

  it("says in row 37 that no row is parked, and what LAY, SHELF and CARRY read now (C36; PK-9)", () => {
    const lines = read("docs/desk-gates.md").split("\n");
    const row37 = lines.find((line) => line.startsWith("| 37 | smoke:market |")) ?? "";
    expect(MARKET_RUNS.flatMap((run) => marketRows(run, {}).parked)).toEqual([]);
    expect(row37).toContain("**No row is parked**");
    for (const name of ["LAY", "SHELF", "CARRY", "INSTALL", "REMOVE", "COMMUNITY", "UPDATE"])
      expect(row37, name).toContain(`**${name}**`);
    expect(row37).not.toContain("**RISE**");
    // the doors' table says the same of an unset VF_MARKET_ROWS
    const door = lines.find((line) => line.startsWith(`| \`${MARKET_ROWS_ENV}\` |`)) ?? "";
    expect(door).toContain("unset, every row of the run (none is parked since PK-9)");
    // and where a parked row would be said: each run's rows line, and the stager's last line, which the landing gate's
    // verdict quotes
    expect(row37).toContain("`SMOKE_MARKET_ROWS {run, rows, parked}`");
    expect(row37).toContain("`MARKET_FIXTURE_DONE {runs, parked}`");
  });
});
