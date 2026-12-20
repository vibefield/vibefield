import { describe, expect, it } from "vitest";
import { DeleteAllPhase, DeleteAllRequest, DeleteAllResult } from "../src/shell";

// Delete all data (2026-12-19): the door a window asks through. It names an act and nothing else: who is deleted is
// main's own attachment, never a value from a page.

describe("the Delete all data door", () => {
  it("asks by name alone: no person, path or confirmation of a page's own crosses", () => {
    expect(DeleteAllRequest.parse({ action: "delete" })).toEqual({ action: "delete" });
    expect(DeleteAllRequest.parse({ action: "status" })).toEqual({ action: "status" });
    for (const bad of [
      {},
      { action: "delete", userId: "01HZX" },
      { action: "delete", profile: "/Users/x/users/2" },
      { action: "delete", confirmed: true },
      { action: "finish" },
    ])
      expect(DeleteAllRequest.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("names its phases in the order they happen", () => {
    expect(DeleteAllPhase.options).toEqual(["confirming", "stopping", "vault", "rest", "opening"]);
  });

  it("answers a fixed state, and a failure by one of three words: never a path, a size or a reason of the system's", () => {
    for (const result of [
      { state: "idle" },
      { state: "idle", appsStay: true },
      { state: "running", phase: "vault" },
      { state: "finished", opened: true },
      { state: "finished", opened: false },
      { state: "cancelled" },
      { state: "unavailable" },
      { state: "failed", reason: "stop" },
      { state: "failed", reason: "drive" },
      { state: "failed", reason: "refused" },
      // 2026-12-20: not begun while the vault is busy, or while people are being switched
      { state: "failed", reason: "busy" },
      { state: "failed", reason: "switching" },
      { state: "failed", reason: "unread" },
    ])
      expect(DeleteAllResult.parse(result)).toEqual(result);
    for (const bad of [
      { state: "failed", reason: "ENOENT" },
      { state: "failed" },
      { state: "running", phase: "writing" },
      { state: "finished", opened: true, path: "/Volumes/Studio SSD/VibeField Vault" },
      // a finished deletion always says whether the welcome opened: the sheet must not guess
      { state: "finished" },
      { state: "idle", drive: "Studio SSD" },
      { state: "idle", appsStay: 3 },
      { state: "idle", apps: ["Trip Planner"] },
      { state: "deleted" },
    ])
      expect(DeleteAllResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});
