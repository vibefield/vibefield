import { FielddVaultState } from "@vibefield/contracts";
import { SupervisorError } from "@vibefield/fieldd-supervisor";
import { describe, expect, it, vi } from "vitest";
import {
  FielddCrashLoopError,
  FielddHandleCoordinator,
} from "../src/main/fieldd-handle-coordinator";
import { createQuitLatch, latchedSwitch, QuitRefusalError } from "../src/main/quit-latch";
import { startForSwitch } from "../src/main/switch-start";
import { VaultPaused } from "../src/main/vault-paused";

// A SWITCH TO A PERSON WHOSE VAULT CANNOT BE OPENED (2026-12-19; DESIGN.md §8 "The vault's pause screen"). The switch
// goes on, so the window re-targets and that person's own start says the pause. Before this the switch was refused
// and the window stayed with the person it was leaving.

describe("starting a pair for a switch", () => {
  it("goes on when the pair starts, and says it is up", async () => {
    await expect(startForSwitch(async () => ({}))).resolves.toBe(true);
  });

  it.each(FielddVaultState.options)("goes on to a person paused by %s", async (state) => {
    const start = vi.fn().mockRejectedValue(new SupervisorError(state, "paused"));
    await expect(startForSwitch(start)).resolves.toBe(false);
    expect(start).toHaveBeenCalledTimes(1);
    await expect(
      startForSwitch(async () => {
        throw new VaultPaused(state, "paused", undefined);
      }),
    ).resolves.toBe(false);
  });

  it("refuses the switch for every other failure, as it did", async () => {
    for (const failure of [
      new SupervisorError("child-exit", "crashed"),
      new SupervisorError("readiness-timeout", "slow"),
      new FielddCrashLoopError(3, 1),
      new Error("vault-offline"),
      { kind: "vault-offline" },
    ]) {
      await expect(
        startForSwitch(async () => {
          throw failure;
        }),
      ).rejects.toBe(failure);
    }
  });

  it("re-targets to the paused person through the quit's latch, with their pause kept for their window", async () => {
    const away = {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: false,
      bytes: null,
      checkedAt: null,
    };
    const handles = new FielddHandleCoordinator({
      upstreamEnsure: vi.fn().mockRejectedValue(new VaultPaused("vault-offline", "paused", away)),
    });
    const latch = createQuitLatch();
    const swapped = vi.fn(() => "re-targeted");
    await expect(
      latchedSwitch(
        latch,
        "switch",
        async () => {
          await startForSwitch(() => handles.ensure({ person: true }));
          return handles;
        },
        swapped,
      ),
    ).resolves.toBe("re-targeted");
    expect(swapped).toHaveBeenCalledWith(handles);
    // what the arriving window's own start will be told
    expect(handles.recovery).toEqual({ kind: "vault-paused", state: "vault-offline", vault: away });

    // a quit that began while the paused pair was asked still refuses the swap
    const second = new FielddHandleCoordinator({
      upstreamEnsure: vi.fn(async () => {
        latch.hold();
        throw new VaultPaused("vault-unclean", "paused", undefined);
      }),
    });
    const never = vi.fn();
    await expect(
      latchedSwitch(
        latch,
        "switch",
        () => startForSwitch(() => second.ensure({ person: true })),
        never,
      ),
    ).rejects.toBeInstanceOf(QuitRefusalError);
    expect(never).not.toHaveBeenCalled();
  });
});
