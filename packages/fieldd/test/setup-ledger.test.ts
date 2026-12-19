import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SetupLedger,
  setupStepState,
  setupStorageImported,
  type TutorialState,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SetupLedgerStore, TUTORIAL_REPLACE } from "../src/setup-ledger";
import { expectPrivatePath, privateTempDir } from "./native-fs";

// AO-2 — the Setup Assistant's ledger on disk (design-03 §4.3's `setup.*`): a
// person's answers survive a restart, the same answer is written once, a newer
// build's rows are never erased, a ledger this fieldd cannot read is set aside
// rather than overwritten, and the file is private.

let dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function ledgerPath(): string {
  const dir = privateTempDir(join(tmpdir(), "vf-setup-ledger-"));
  dirs.push(dir);
  return join(dir, "fieldd", "setup.json");
}

const at = (iso: string) => () => new Date(iso);

// EL9 — the golden ledger the contracts test parses, read here from disk by the store
const CONNECT_ASK_GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "contracts",
  "fixtures",
  "setup-ledger-connect-ask.valid.json",
);
const SYNC_QUESTION_GOLDEN = join(
  dirname(CONNECT_ASK_GOLDEN),
  "setup-ledger-sync-question.valid.json",
);

describe("the setup ledger store (AO-2)", () => {
  it("starts empty with no file, and writes nothing until a step is answered", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path });
    expect(store.snapshot()).toEqual({ format: 1, steps: {}, hidden: false });
    expect(existsSync(path)).toBe(false);
  });

  it("records an answer, keeps it across a restart, and writes the same answer once", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path, now: at("2026-10-27T05:41:30.000Z") });
    expect(store.answer("history", "later")).toBe(true);
    expect(store.answer("history", "later")).toBe(false);
    const written = SetupLedger.parse(JSON.parse(readFileSync(path, "utf8")));
    expect(written.steps.history).toEqual({ state: "later", at: "2026-10-27T05:41:30.000Z" });
    // private: the file 0600, its directory 0700
    expectPrivatePath(path, 0o600);
    expectPrivatePath(dirname(path), 0o700);

    const reloaded = new SetupLedgerStore({ path, now: at("2026-10-27T06:00:00.000Z") });
    expect(setupStepState(reloaded.snapshot(), "history")).toBe("later");
    // answering it later moves it; "later" is not "no"
    expect(reloaded.answer("history", "answered")).toBe(true);
    expect(reloaded.snapshot().steps.history).toEqual({
      state: "answered",
      at: "2026-10-27T06:00:00.000Z",
    });
  });

  it("keeps Storage's imported mark as part of its answer, and writes it once (2026-12-19, VS)", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path, now: at("2026-12-19T05:40:51.000Z") });
    expect(store.answer("storage", "answered", true)).toBe(true);
    expect(store.answer("storage", "answered", true)).toBe(false);
    const written = SetupLedger.parse(JSON.parse(readFileSync(path, "utf8")));
    expect(written.steps.storage).toEqual({
      state: "answered",
      at: "2026-12-19T05:40:51.000Z",
      imported: true,
    });
    expect(setupStorageImported(new SetupLedgerStore({ path }).snapshot())).toBe(true);
    // a vault brought in stays brought in: Storage answered again without the mark keeps it
    expect(store.answer("storage", "answered")).toBe(false);
    expect(setupStorageImported(store.snapshot())).toBe(true);
  });

  it("marks Storage answered before as imported once a vault is brought in after it (2026-12-19, VS)", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path, now: at("2026-12-19T05:40:51.000Z") });
    expect(store.answer("storage", "answered")).toBe(true);
    expect(setupStorageImported(store.snapshot())).toBe(false);
    expect(store.answer("storage", "answered", true)).toBe(true);
    expect(store.snapshot().steps.storage).toEqual({
      state: "answered",
      at: "2026-12-19T05:40:51.000Z",
      imported: true,
    });
  });

  it("retires a moment once, beside the steps, and keeps it across a restart (AO-6b)", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path });
    expect(store.moment("limit", "retired")).toBe(true);
    expect(store.moment("limit", "retired")).toBe(false);
    store.answer("history", "answered");
    const again = new SetupLedgerStore({ path });
    expect(again.snapshot()).toMatchObject({
      steps: { history: { state: "answered" } },
      moments: { limit: { state: "retired" } },
    });
  });

  it("writes each saying of an asked moment with its time, and never over a retired one (TS-4)", () => {
    const path = ledgerPath();
    let now = "2026-10-29T01:00:00.000Z";
    const store = new SetupLedgerStore({ path, now: () => new Date(now) });
    expect(store.moment("connect-ask:away", "asked")).toBe(true);
    now = "2026-11-29T01:00:00.000Z";
    // the time is the answer: the same state, said again, is written again
    expect(store.moment("connect-ask:away", "asked")).toBe(true);
    expect(new SetupLedgerStore({ path }).snapshot().moments?.["connect-ask:away"]).toEqual({
      state: "asked",
      at: "2026-11-29T01:00:00.000Z",
    });
    // retired is for good: an ask never brings it back
    expect(store.moment("limit", "retired")).toBe(true);
    expect(store.moment("limit", "asked")).toBe(false);
    expect(store.snapshot().moments?.limit).toMatchObject({ state: "retired" });
    // and a moment that was asked can still be retired
    expect(store.moment("connect-ask:away", "retired")).toBe(true);
  });

  it("reads the golden connect-ask ledger from disk and writes a saying beside AO's rows (EL9)", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    const golden = readFileSync(CONNECT_ASK_GOLDEN, "utf8");
    writeFileSync(path, golden);
    const store = new SetupLedgerStore({ path, now: at("2026-11-27T00:00:00.000Z") });
    expect(store.snapshot()).toEqual(JSON.parse(golden));
    expect(store.moment("connect-ask:approval-wait", "asked")).toBe(true);
    const written = SetupLedger.parse(JSON.parse(readFileSync(path, "utf8")));
    expect(written.moments).toEqual({
      limit: { state: "retired", at: "2026-10-28T16:10:00.000Z" },
      "connect-ask:away": { state: "asked", at: "2026-10-28T22:40:05.000Z" },
      "connect-ask:approval-wait": { state: "asked", at: "2026-11-27T00:00:00.000Z" },
    });
    expect(setupStepState(written, "devices")).toBe("later");
  });

  it("hides Finish setting up, and says each change to its listeners as a snapshot", () => {
    const store = new SetupLedgerStore({ path: ledgerPath() });
    const seen: unknown[] = [];
    const off = store.onChange((ledger) => seen.push(ledger));
    expect(store.hide(true)).toBe(true);
    expect(store.hide(true)).toBe(false);
    store.answer("devices", "later");
    off();
    store.hide(false);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ hidden: true, steps: {} });
    expect(seen[1]).toMatchObject({ hidden: true, steps: { devices: { state: "later" } } });
    // a snapshot is a copy: nothing a listener holds can reach the store
    (seen[1] as { hidden: boolean }).hidden = false;
    expect(store.snapshot().hidden).toBe(false);
  });

  it("carries a newer build's rows and keys through its own writes", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      JSON.stringify({
        format: 1,
        steps: { skills: { state: "later", at: "2026-11-02T09:00:00.000Z" } },
        hidden: false,
        moments: { limit: { state: "retired" } },
      }),
    );
    const store = new SetupLedgerStore({ path });
    store.answer("history", "answered");
    const written = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    expect(written.moments).toEqual({ limit: { state: "retired" } });
    expect((written.steps as Record<string, unknown>).skills).toEqual({
      state: "later",
      at: "2026-11-02T09:00:00.000Z",
    });
  });

  it("sets an unreadable ledger aside and starts empty, never overwriting the bytes", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "{ not json");
    const logger = createNoopLogger();
    const error = vi.spyOn(logger, "error");
    const store = new SetupLedgerStore({ path, logger });
    expect(store.snapshot()).toEqual({ format: 1, steps: {}, hidden: false });
    expect(error).toHaveBeenCalledWith(
      "fieldd.setup.ledger_unreadable",
      expect.any(String),
      undefined,
      expect.objectContaining({ aside: expect.stringContaining("setup.json.unreadable-") }),
    );
    const aside = readdirSync(dirname(path)).filter((name) =>
      name.startsWith("setup.json.unreadable-"),
    );
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dirname(path), aside[0] ?? ""), "utf8")).toBe("{ not json");
    expect(existsSync(path)).toBe(false);
  });
});

describe("TS-6 — a moment fieldd owes (TS-D13)", () => {
  it("owes a moment only where it has no row, and the answer or a saying replaces it", () => {
    const path = ledgerPath();
    const store = new SetupLedgerStore({ path, now: at("2026-10-29T08:03:21.000Z") });
    expect(store.owe("sync-question")).toBe(true);
    expect(store.owe("sync-question")).toBe(false);
    expect(new SetupLedgerStore({ path }).snapshot().moments?.["sync-question"]).toEqual({
      state: "owed",
      at: "2026-10-29T08:03:21.000Z",
    });
    expect(store.moment("sync-question", "retired")).toBe(true);
    // answered is for good: a later link owes nothing
    expect(store.owe("sync-question")).toBe(false);
    expect(store.snapshot().moments?.["sync-question"]).toMatchObject({ state: "retired" });
    // a saying replaces it too, and is never owed over
    expect(store.owe("connect-ask:away")).toBe(true);
    expect(store.moment("connect-ask:away", "asked")).toBe(true);
    expect(store.owe("connect-ask:away")).toBe(false);
  });

  it("never owes over a row it cannot read: a newer build's answer is carried", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    const newer = { state: "snoozed", at: "2026-10-29T08:00:00.000Z" };
    writeFileSync(
      path,
      JSON.stringify({ format: 1, steps: {}, hidden: false, moments: { "sync-question": newer } }),
    );
    const store = new SetupLedgerStore({ path });
    expect(store.owe("sync-question")).toBe(false);
    expect(store.snapshot().moments?.["sync-question"]).toEqual(newer);
  });

  it("reads the golden sync-question ledger from disk and retires it beside the others (EL9)", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    const golden = readFileSync(SYNC_QUESTION_GOLDEN, "utf8");
    writeFileSync(path, golden);
    const store = new SetupLedgerStore({ path, now: at("2026-10-29T08:05:00.000Z") });
    expect(store.snapshot()).toEqual(JSON.parse(golden));
    expect(store.owe("sync-question")).toBe(false);
    expect(store.moment("sync-question", "retired")).toBe(true);
    const written = SetupLedger.parse(JSON.parse(readFileSync(path, "utf8")));
    expect(written.moments).toEqual({
      limit: { state: "retired", at: "2026-10-28T16:10:00.000Z" },
      "connect-ask:away": { state: "asked", at: "2026-10-28T22:40:05.000Z" },
      "sync-question": { state: "retired", at: "2026-10-29T08:05:00.000Z" },
    });
  });
});

const TUTORIALS_GOLDEN = join(dirname(CONNECT_ASK_GOLDEN), "setup-ledger-tutorials.valid.json");

describe("SH-1 — a tutorial chapter's record, beside the moments", () => {
  // the sixteen cells, each said: the row it finds × the answer → written or kept
  const CELLS: ReadonlyArray<readonly [TutorialState, TutorialState, "write" | "keep"]> = [
    ["offered", "offered", "keep"],
    ["offered", "declined", "write"],
    ["offered", "started", "write"],
    ["offered", "finished", "keep"],
    ["declined", "offered", "keep"],
    ["declined", "declined", "keep"],
    ["declined", "started", "write"],
    ["declined", "finished", "keep"],
    ["started", "offered", "keep"],
    ["started", "declined", "keep"],
    ["started", "started", "write"],
    ["started", "finished", "write"],
    ["finished", "offered", "keep"],
    ["finished", "declined", "keep"],
    ["finished", "started", "write"],
    ["finished", "finished", "keep"],
  ];
  const first = (s: TutorialState): [number?, number?] => (s === "started" ? [0, 3] : []);

  it("says all sixteen cells, and the table is exactly them", () => {
    expect(CELLS).toHaveLength(16);
    for (const [held, answer, want] of CELLS)
      expect(TUTORIAL_REPLACE[held][answer], `${held} × ${answer}`).toBe(want);
  });

  it.each(CELLS)("over a %s row, %s is kept or written (%s)", (held, answer, want) => {
    const path = ledgerPath();
    let now = "2026-11-19T10:00:00.000Z";
    const store = new SetupLedgerStore({ path, now: () => new Date(now) });
    expect(store.tutorial("godview", held, ...first(held))).toBe(true);
    now = "2026-11-19T11:00:00.000Z";
    // started over started moves a step here; the same step is the declarative row below
    const [step, steps] = held === "started" && answer === "started" ? [1, 3] : first(answer);
    expect(store.tutorial("godview", answer, step, steps)).toBe(want === "write");
    const tutorials = new SetupLedgerStore({ path }).snapshot().tutorials;
    const row = tutorials?.godview as Record<string, unknown>;
    expect(row.state).toBe(want === "write" ? answer : held);
    expect(row.at).toBe(want === "write" ? "2026-11-19T11:00:00.000Z" : "2026-11-19T10:00:00.000Z");
  });

  it("writes a started row at the same step of the same count once, and Back lowers it", () => {
    const store = new SetupLedgerStore({ path: ledgerPath() });
    expect(store.tutorial("your-desk", "started", 2, 4)).toBe(true);
    expect(store.tutorial("your-desk", "started", 2, 4)).toBe(false);
    expect(store.tutorial("your-desk", "started", 1, 4)).toBe(true);
    expect(store.snapshot().tutorials?.["your-desk"]).toMatchObject({ step: 1, steps: 4 });
  });

  it("over a row a newer build wrote, writes the person's own acts and never an offer", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    const newer = { state: "replayed", at: "2026-11-30T00:00:00.000Z" };
    writeFileSync(
      path,
      JSON.stringify({ format: 1, steps: {}, hidden: false, tutorials: { search: newer } }),
    );
    const store = new SetupLedgerStore({ path });
    expect(store.tutorial("search", "offered")).toBe(false);
    expect(store.snapshot().tutorials?.search).toEqual(newer);
    expect(store.tutorial("search", "started", 0, 2)).toBe(true);
    expect(store.snapshot().tutorials?.search).toMatchObject({ state: "started", step: 0 });
  });

  it("logs the rows it cannot read when it loads, and never throws", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, readFileSync(TUTORIALS_GOLDEN, "utf8"));
    const warn = vi.fn();
    new SetupLedgerStore({ path, logger: { ...createNoopLogger(), warn } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe("fieldd.setup.tutorials_unread");
    expect(warn.mock.calls[0]?.[2]).toEqual({ chapters: ["your-hand"] });
  });

  it("keeps the golden ledger's unread row through its writes, read from disk (EL9)", () => {
    const path = ledgerPath();
    mkdirSync(dirname(path), { recursive: true });
    const golden = readFileSync(TUTORIALS_GOLDEN, "utf8");
    writeFileSync(path, golden);
    const store = new SetupLedgerStore({ path, now: at("2026-11-19T12:00:00.000Z") });
    expect(store.snapshot()).toEqual(JSON.parse(golden));
    expect(store.tutorial("godview", "finished")).toBe(true);
    expect(store.moment("connect-ask:away", "asked")).toBe(true);
    const written = JSON.parse(readFileSync(path, "utf8")) as {
      tutorials: Record<string, unknown>;
    };
    const was = (JSON.parse(golden) as { tutorials: Record<string, unknown> }).tutorials;
    expect(written.tutorials["your-hand"]).toEqual(was["your-hand"]);
    expect(written.tutorials["your-desk"]).toEqual(was["your-desk"]);
    expect(written.tutorials.godview).toEqual({
      state: "finished",
      at: "2026-11-19T12:00:00.000Z",
    });
  });
});
