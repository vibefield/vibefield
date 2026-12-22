import { SystemShellUpdateChecksParams } from "@vibefield/contracts";
import { expect, test } from "vitest";
import { tellUpdateChecks } from "../src/main/updates/automatic-checks";
import type { UpdateState } from "../src/main/updates/controller";

// 2026-12-22 — every fieldd this shell reaches is told how the update switch stands: its fetch of the prices follows it.

function world(enabled: boolean) {
  const told: string[] = [];
  const pair = (name: string) => ({
    request: async (method: string, params: unknown) => {
      expect(method).toBe("system.shell.updateChecks");
      told.push(`${name} ${SystemShellUpdateChecksParams.parse(params).automatic}`);
      if (name === "gone") throw new Error("the connection closed");
      return {};
    },
  });
  const listeners = new Set<(state: UpdateState) => void>();
  const updates = {
    enabled,
    subscribe: (listener: (state: UpdateState) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const emit = () => {
    for (const listener of listeners) listener({ kind: "idle" });
  };
  return { told, pair, updates, emit, listeners };
}

test("each pair hears the switch at once, a later one when it is reached, and all of them when it turns", () => {
  const { told, pair, updates, emit, listeners } = world(true);
  const word = tellUpdateChecks(updates, () => [pair("a"), pair("gone")]);
  expect(told).toEqual(["a true", "gone true"]);
  word.tell(pair("b"));
  expect(told.slice(2)).toEqual(["b true"]);

  // the updater says much else: a download's progress is no word on the switch
  emit();
  expect(told).toHaveLength(3);
  updates.enabled = false;
  emit();
  emit();
  expect(told.slice(3)).toEqual(["a false", "gone false"]);
  word.tell(pair("c"));
  expect(told.at(-1)).toBe("c false");

  word.dispose();
  expect(listeners.size).toBe(0);
});
