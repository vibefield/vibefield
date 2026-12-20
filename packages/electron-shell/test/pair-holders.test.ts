import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DeleteAllResult, type VaultRequest, VaultResult } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  deletionWaits,
  ejectWaits,
  heldByAnother,
  type PairHolders,
  vaultDoorWaits,
} from "../src/main/pair-holders";

// Who holds a person's pair (2026-12-19): a vault operation, an Eject and Delete all data each wait for the other
// two. A pair of refusals for each two of them, and the one rule each door asks in main.

const NOTHING: PairHolders = { vault: false, eject: false, deletion: false };
const held = (act: keyof PairHolders): PairHolders => ({ ...NOTHING, [act]: true });
const ACTS: readonly VaultRequest[] = [
  { action: "place" },
  { action: "move", drive: "d0a1b2" },
  { action: "export", drive: "d0a1b2" },
  { action: "import", source: "s0a1b2", drive: "d0a1b2" },
  { action: "remove-old-copy", copy: "c0a1b2" },
];

describe("the vault door (Move, Export, Import and the rest)", () => {
  for (const holder of ["eject", "deletion"] as const) {
    it(`refuses every act while ${holder === "eject" ? "an Eject" : "Delete all data"} runs, with the one plain reason`, () => {
      for (const request of ACTS) {
        const answer = vaultDoorWaits(request, held(holder));
        expect(answer, request.action).toEqual({
          state: "failed",
          action: request.action,
          reason: "busy",
        });
        // main's answer as the window parses it
        expect(VaultResult.safeParse(answer).success).toBe(true);
      }
      // a list the worker reads is refused too, and names no operation
      for (const action of ["drives", "old-copies"] as const)
        expect(vaultDoorWaits({ action }, held(holder)), action).toEqual({
          state: "failed",
          reason: "busy",
        });
      // where an operation stands is still read, and a shown end still forgotten
      expect(vaultDoorWaits({ action: "status" }, held(holder))).toBeNull();
      expect(vaultDoorWaits({ action: "dismiss" }, held(holder))).toBeNull();
    });
  }
  it("lets its own operation answer for itself, and refuses nothing while nothing else holds the pair", () => {
    for (const request of ACTS) {
      expect(vaultDoorWaits(request, held("vault"))).toBeNull();
      expect(vaultDoorWaits(request, NOTHING)).toBeNull();
    }
  });
});

describe("Eject", () => {
  it("waits while a vault operation runs", () => {
    expect(ejectWaits(held("vault"), false)).toBe(true);
  });
  it("waits while Delete all data runs", () => {
    expect(ejectWaits(held("deletion"), false)).toBe(true);
  });
  // 2026-12-20: a start removes what an earlier deletion left beside it, a vault on a drive among it
  it("waits while a start removes what an earlier deletion left", () => {
    expect(ejectWaits(NOTHING, true)).toBe(true);
    expect(ejectWaits(held("eject"), true)).toBe(true);
  });
  it("is never held up by its own run, nor while nothing else holds the pair", () => {
    expect(ejectWaits(held("eject"), false)).toBe(false);
    expect(ejectWaits(NOTHING, false)).toBe(false);
  });
});

// 2026-12-20: each refusal has its reason, which the sheet says; `cancelled` is the owner check's alone
describe("Delete all data", () => {
  it("is not begun while a vault operation runs, and says it is busy", () => {
    const answer = deletionWaits({ action: "delete" }, held("vault"), false);
    expect(answer).toEqual({ state: "failed", reason: "busy" });
    expect(DeleteAllResult.safeParse(answer).success).toBe(true);
  });
  it("is not begun while an Eject runs, and says it is busy", () => {
    expect(deletionWaits({ action: "delete" }, held("eject"), false)).toEqual({
      state: "failed",
      reason: "busy",
    });
  });
  it("is not begun while a switch of people is under way, and says so", () => {
    const answer = deletionWaits({ action: "delete" }, NOTHING, true);
    expect(answer).toEqual({ state: "failed", reason: "switching" });
    expect(DeleteAllResult.safeParse(answer).success).toBe(true);
  });
  it("always says where it stands, and a deletion that runs is followed, never refused", () => {
    for (const holder of ["vault", "eject"] as const)
      expect(deletionWaits({ action: "status" }, held(holder), true)).toBeNull();
    expect(
      deletionWaits({ action: "delete" }, { ...NOTHING, deletion: true, eject: true }, true),
    ).toBeNull();
    expect(deletionWaits({ action: "delete" }, NOTHING, false)).toBeNull();
  });
});

it("each act waits for exactly the other two", () => {
  for (const act of ["vault", "eject", "deletion"] as const)
    for (const other of ["vault", "eject", "deletion"] as const)
      expect(heldByAnother(act, held(other)), `${act} under ${other}`).toBe(act !== other);
});

it("main asks the one rule at each of the three doors, from what each act says of itself", () => {
  const main = readFileSync(join(import.meta.dirname, "../src/main/index.ts"), "utf8");
  const said = main.match(/const pairHolders = \(\): PairHolders => \(\{([^}]*)\}\);/)?.[1] ?? "";
  expect(said.replace(/\s+/g, " ").trim()).toBe(
    "vault: maintenance.busy, eject: vaultEject?.busy ?? false, deletion: deletion.busy,",
  );
  for (const asked of [
    "vaultDoorWaits(request, pairHolders())",
    "deletionWaits(request, pairHolders(), switching || switchesInFlight.size > 0)",
    "ejectWaits(pairHolders(), startRemovals.running)",
    // a start's vault removal is followed by its own worker call, and Eject says a deletion in words of its own
    "removals: startRemovals,",
    "deleting: () => deletion.busy || startRemovals.running,",
  ])
    expect(main.split(asked).length - 1, asked).toBe(1);
});
