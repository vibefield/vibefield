import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// 2026-12-19 (DESIGN.md §9 "Ejecting the vault's drive") — the built drives addon on this Mac, registering its hook only
// for volume ids no disk has (fresh random UUIDs), so the system never asks it about any real unmount: it holds, the
// hook follows, it lets go. Nothing here lists a drive's files, unmounts or ejects anything.

const ADDON = resolve(
  import.meta.dirname,
  "../../../apps/desktop/build/native/macos/desktop-drives.node",
);

interface Addon {
  watch(heard: (volume: string) => void): boolean;
  hold(volumes: string[]): void;
  unwatch(): void;
  hooked(): string[];
}

const nowhere = () => `macos:${randomBytes(16).toString("hex")}`;

describe.runIf(process.platform === "darwin")(
  "the built drives addon on this Mac (a witness that is asked about no drive)",
  () => {
    it("has no hook while nothing is held, and one for each held volume only, taken back as each is let go", () => {
      expect(
        existsSync(ADDON),
        `${ADDON}: build it with apps/desktop/packaging/build-drives.mjs`,
      ).toBe(true);
      const addon = createRequire(import.meta.url)(ADDON) as Addon;
      const [one, two] = [nowhere(), nowhere()];
      // held before main listens: nothing is registered
      addon.hold([one]);
      expect(addon.hooked()).toEqual([]);
      addon.hold([]);
      expect(addon.watch(() => {})).toBe(true);
      try {
        expect(addon.hooked()).toEqual([]);
        addon.hold([one]);
        expect(addon.hooked()).toEqual([one]);
        addon.hold([one, two]);
        expect(addon.hooked()).toEqual([one, two].sort());
        addon.hold([two]);
        expect(addon.hooked()).toEqual([two]);
        addon.hold([]);
        expect(addon.hooked()).toEqual([]);
        addon.hold([one]);
      } finally {
        addon.unwatch();
      }
      expect(addon.hooked()).toEqual([]);
    });
  },
);
