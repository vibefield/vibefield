import type {
  VaultDrive,
  VaultImportSummary,
  VaultSetupStatus,
  VaultSourceRef,
} from "@vibefield/contracts";
import type { FieldVaultSetupHost } from "../host";

// The Storage step's fixture (VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"): the drives and the
// exported vault the page Where your data lives draws, as main's doors would answer them. The catalog feeds the
// shipping face from it, and the tests stand a fake door on it.

/** This Mac, 212 GB free, a little over half full. */
export const FIXTURE_THIS_MAC: VaultDrive = {
  ref: "dthismac",
  name: "Macintosh HD",
  internal: true,
  free: 212e9,
  total: 494e9,
  vault: true,
};

/** This Mac with little room: 6.2 GB free. */
export const FIXTURE_THIS_MAC_LOW: VaultDrive = { ...FIXTURE_THIS_MAC, free: 6.2e9 };

/** An outside drive with lots of room. */
export const FIXTURE_STUDIO_SSD: VaultDrive = {
  ref: "dstudiossd",
  name: "Studio SSD",
  internal: false,
  free: 412e9,
  total: 502e9,
  vault: false,
};

/** An outside drive formatted for moving files between computers: it can't hold a vault. */
export const FIXTURE_ARCHIVE_DISK: VaultDrive = {
  ref: "darchive",
  name: "Archive Disk",
  internal: false,
  free: 1.2e12,
  total: 2e12,
  vault: false,
  refused: "format",
};

export const FIXTURE_DRIVES: readonly VaultDrive[] = [
  FIXTURE_THIS_MAC,
  FIXTURE_STUDIO_SSD,
  FIXTURE_ARCHIVE_DISK,
];

/** The exported vault's folder, read: VibeField Vault, 17 Dec, on Archive Disk. */
export const FIXTURE_IMPORT: VaultImportSummary = {
  source: "s17dec",
  name: "VibeField Vault, 17 Dec",
  drive: "Archive Disk",
  bytes: 84e9,
  conversations: 1388,
  apps: 37,
  boards: 23,
  pictures: 410,
  appData: 12,
};

type Running = Extract<VaultSetupStatus, { state: "running" }>;

/** The import more than halfway through its copy. */
export const FIXTURE_IMPORTING: Running = {
  state: "running",
  action: "import",
  phase: "writing",
  done: 52.9e9,
  total: 84e9,
};

/** The move to Studio SSD a third of the way through its copy. */
export const FIXTURE_MOVING: Running = {
  state: "running",
  action: "use",
  phase: "writing",
  done: 0.4e9,
  total: 1.2e9,
};

/** A door that answers as main would, each answer from `answers`, and the acts it was asked recorded in order. */
export function fixtureVaultSetup(answers: {
  readonly drives?: readonly VaultDrive[];
  readonly choice?: Awaited<ReturnType<FieldVaultSetupHost["chooseImport"]>>;
  /** every status read and act after the first answers the next of these, then the last again */
  readonly statuses?: readonly VaultSetupStatus[];
}): FieldVaultSetupHost & { readonly asked: string[] } {
  const asked: string[] = [];
  const statuses = [...(answers.statuses ?? [{ state: "idle" } as const])];
  const next = (): VaultSetupStatus =>
    (statuses.length > 1 ? statuses.shift() : statuses[0]) ?? { state: "idle" };
  return {
    asked,
    drives: async () => {
      asked.push("drives");
      return answers.drives ?? FIXTURE_DRIVES;
    },
    chooseImport: async () => {
      asked.push("choose-import");
      return answers.choice ?? { state: "chosen", summary: FIXTURE_IMPORT };
    },
    use: async (drive) => {
      asked.push(`use ${drive}`);
      return next();
    },
    import: async (source: VaultSourceRef, drive) => {
      asked.push(`import ${source} ${drive}`);
      return next();
    },
    status: async () => {
      asked.push("status");
      return next();
    },
  };
}
