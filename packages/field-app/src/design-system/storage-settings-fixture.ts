import type { StorageUsageResult } from "@vibefield/contracts";

const measuredAt = Date.UTC(2026, 10, 24, 18);
export const STORAGE_SETTINGS_FIXTURE: StorageUsageResult = {
  measuredAt,
  volumes: [
    {
      holds: "profile",
      capacity: { total: 500_000_000_000, free: 260_000_000_000, low: false },
      name: "Macintosh HD",
    },
    {
      holds: "vault",
      capacity: { total: 1_000_000_000_000, free: 750_000_000, low: true },
      name: "Studio SSD",
    },
  ],
  profile: {
    bytes: 78_000_000,
    partial: false,
    basis: "allocated",
    comparedAt: null,
    change: null,
    categories: [
      { kind: "browser-caches", bytes: 70_000_000, partial: false, change: null },
      { kind: "controls", bytes: 8_000_000, partial: false, change: null },
    ],
  },
  vault: {
    bytes: 52_000_000_000,
    partial: false,
    basis: "allocated",
    comparedAt: measuredAt - 3600_000,
    change: 2_000_000_000,
    categories: [
      { kind: "history", bytes: 36_000_000_000, partial: false, change: 2_000_000_000 },
      { kind: "publications", bytes: 15_000_000_000, partial: false, change: 0 },
      { kind: "boards", bytes: 700_000_000, partial: false, change: 0 },
      { kind: "app-data", bytes: 250_000_000, partial: false, change: 0 },
      { kind: "sparks", bytes: 48_000_000, partial: false, change: 0 },
      { kind: "plugins", bytes: 2_000_000, partial: false, change: 0 },
    ],
  },
};
