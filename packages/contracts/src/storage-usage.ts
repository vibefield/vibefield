import { z } from "zod";

// Only the desktop can request this report. No paths, account identifiers,
// mount identifiers or dataset names cross the control connection.
const count = z.number().int().safe().nonnegative();
export const StorageCategory = z.enum([
  "history",
  "publications",
  "app-data",
  "boards",
  "captured-pages",
  "history-exports",
  "previews",
  "browser-profiles",
  "browser-caches",
  "agents",
  "sparks",
  "flows",
  "plugins",
  "diagnostics",
  "controls",
  "other",
]);
export type StorageCategory = z.infer<typeof StorageCategory>;

const capacity = z
  .object({
    total: count.positive(),
    free: count,
    low: z.boolean(),
  })
  .strict();
const row = z
  .object({
    kind: StorageCategory,
    bytes: count,
    partial: z.boolean(),
    change: z.number().int().safe().nullable(),
  })
  .strict();
const usage = z
  .object({
    basis: z.enum(["allocated", "unique", "logical"]),
    bytes: count,
    categories: z.array(row).max(StorageCategory.options.length),
    partial: z.boolean(),
    comparedAt: count.nullable(),
    change: z.number().int().safe().nullable(),
  })
  .strict();
export type StorageMeasurement = z.infer<typeof usage>;
export const StorageUsageParams = z.object({}).strict();
export const StorageUsageResult = z
  .object({
    measuredAt: count,
    profile: usage.nullable(),
    // An absent vault means no binding. An unavailable one is still bound.
    vault: usage.nullable().optional(),
    volumes: z
      .array(
        z
          .object({
            holds: z.enum(["profile", "vault", "both"]),
            capacity: capacity.nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(2),
  })
  .strict();
export type StorageUsageResult = z.infer<typeof StorageUsageResult>;

/** A capacity check never triggers category inventory or updates growth baselines. */
export const StorageCapacityResult = StorageUsageResult.pick({ measuredAt: true, volumes: true });
export type StorageCapacityResult = z.infer<typeof StorageCapacityResult>;
