import {
  VaultCause,
  type VaultDrive,
  VaultFailReason,
  type VaultImportRefusal,
  type VaultImportSummary,
  VaultResult,
} from "@vibefield/contracts";
import type { ExportFace } from "../panels/vault-sheets/ExportSheetView";
import type { ImportFace } from "../panels/vault-sheets/ImportSheetView";
import type { MoveFace } from "../panels/vault-sheets/MoveSheetView";
import {
  type ExportModel,
  exportFaceOf,
  type ImportModel,
  importFaceOf,
  type MoveModel,
  moveFaceOf,
} from "../panels/vault-sheets/vault-sheet-faces";
import { firstPick, importRefusalWords } from "../panels/vault-sheets/vault-sheet-readings";

// The vault's sheets on fixtures (track VS, 2026-12-19; docs/UI_SYSTEM.md): main's answers as the contract parses them
// (the design's own figures: a 78.1 GB vault moving from Macintosh HD to Studio SSD, an 80.2 GB export on Archive Disk),
// read by the shipping faces into the shipping views. Nothing here draws.

const parsed = (answer: unknown): VaultResult => VaultResult.parse(answer);
const nothing = { total: 0, items: [] };

export const FIXTURE_VAULT_BYTES = 78_100_000_000;
export const FIXTURE_EXPORT_BYTES = 80_200_000_000;

const drivesOf = (answer: VaultResult): readonly VaultDrive[] =>
  answer.state === "drives" ? answer.drives : [];

/** Main's drives: this Mac with the vault on it, an APFS drive with a rate measured, an exFAT drive and a network one. */
export const FIXTURE_DRIVES = drivesOf(
  parsed({
    state: "drives",
    drives: [
      {
        ref: "d0mac001",
        name: "Macintosh HD",
        internal: true,
        free: 212_000_000_000,
        total: 494_000_000_000,
        vault: true,
        format: "APFS",
      },
      {
        ref: "d0ssd001",
        name: "Studio SSD",
        internal: false,
        free: 412_000_000_000,
        total: 1_000_000_000_000,
        vault: false,
        format: "APFS",
        rate: 93_000_000,
      },
      {
        ref: "d0arc001",
        name: "Archive Disk",
        internal: false,
        free: 1_200_000_000_000,
        total: 2_000_000_000_000,
        vault: false,
        format: "exFAT",
        refused: "format",
        rate: 111_400_000,
      },
      {
        ref: "d0nas001",
        name: "Studio NAS",
        internal: false,
        free: 3_000_000_000_000,
        total: 4_000_000_000_000,
        vault: false,
        refused: "network",
      },
    ],
  }),
);

/** The drives an import may go to: this Mac (its vault is still empty) and Studio SSD. */
export const FIXTURE_IMPORT_DRIVES = FIXTURE_DRIVES.slice(0, 2);

export const FIXTURE_MOVING = parsed({
  state: "running",
  action: "move",
  phase: "writing",
  step: "copying",
  done: 38_300_000_000,
  total: FIXTURE_VAULT_BYTES,
  secondsLeft: 420,
  cancellable: true,
});
export const FIXTURE_MOVED = parsed({
  state: "finished",
  action: "move",
  restarted: true,
  moved: {
    from: "Macintosh HD",
    to: "Studio SSD",
    bytes: FIXTURE_VAULT_BYTES,
    oldCopy: {
      ref: "c0old001",
      drive: "Macintosh HD",
      bytes: FIXTURE_VAULT_BYTES,
      connected: true,
    },
    unchecked: nothing,
  },
});
export const FIXTURE_MOVE_STOPPED = parsed({ state: "failed", action: "move", reason: "sessions" });

export const FIXTURE_EXPORTING = parsed({
  state: "running",
  action: "export",
  phase: "writing",
  step: "copying",
  done: 52_900_000_000,
  total: FIXTURE_EXPORT_BYTES,
  secondsLeft: 420,
  cancellable: true,
});
export const FIXTURE_EXPORTED = parsed({
  state: "finished",
  action: "export",
  restarted: true,
  exported: {
    name: "VibeField Vault, 17 Dec",
    drive: "Archive Disk",
    bytes: FIXTURE_EXPORT_BYTES,
    left: { total: 1, items: [{ path: "scraper/run.log", why: "changed" }] },
    unchecked: nothing,
  },
});

const COUNTS = {
  boards: 23,
  pictures: 410,
  sparks: 6,
  sparkConversations: 148,
  sessions: 1240,
  apps: 37,
  versions: 61,
  appData: 12,
  plugins: 4,
  settings: true,
  profiles: 3,
  skills: 9,
  sparkFolders: 6,
};
export const FIXTURE_CHOSEN = parsed({
  state: "chosen",
  summary: {
    source: "s0imp001",
    name: "VibeField Vault, 17 Dec",
    drive: "Archive Disk",
    bytes: FIXTURE_EXPORT_BYTES,
    createdAt: Date.UTC(2026, 11, 17, 18),
    counts: COUNTS,
  },
});
export const FIXTURE_IMPORT_SUMMARY: VaultImportSummary | null =
  FIXTURE_CHOSEN.state === "chosen" ? FIXTURE_CHOSEN.summary : null;
export const FIXTURE_IMPORTING = parsed({
  state: "running",
  action: "import",
  phase: "writing",
  step: "copying",
  done: 24_900_000_000,
  total: FIXTURE_EXPORT_BYTES,
  cancellable: true,
});
export const FIXTURE_IMPORTED = parsed({
  state: "finished",
  action: "import",
  restarted: true,
  imported: {
    drive: "Macintosh HD",
    bytes: FIXTURE_EXPORT_BYTES,
    counts: COUNTS,
    kept: nothing,
    left: nothing,
    unchecked: nothing,
  },
});

/** Every reason a drive can't take a vault, on one list: the picture's four, a read-only drive and one too small. */
export const FIXTURE_DRIVES_EVERY_WHY = drivesOf(
  parsed({
    state: "drives",
    drives: [
      ...FIXTURE_DRIVES,
      {
        ref: "d0old001",
        name: "Old Backup",
        internal: false,
        free: 900_000_000_000,
        total: 1_000_000_000_000,
        vault: false,
        format: "HFS+",
        refused: "read-only",
      },
      {
        ref: "d0stk001",
        name: "Travel Stick",
        internal: false,
        free: 64_000_000_000,
        total: 128_000_000_000,
        vault: false,
        format: "APFS",
      },
    ],
  }),
);

/** Why an operation stopped, as main says it: a reason alone, or a cause with the reason main gives it. */
export type StopWhy = { readonly reason: VaultFailReason } | { readonly cause: VaultCause };
export const STOP_WHYS: readonly { readonly id: string; readonly why: StopWhy }[] = [
  ...VaultFailReason.options.map((reason) => ({ id: reason, why: { reason } })),
  ...VaultCause.options.map((cause) => ({ id: `cause: ${cause}`, why: { cause } })),
];
const stopOf = (action: "move" | "export" | "import", why: StopWhy): VaultResult =>
  parsed(
    "cause" in why
      ? {
          state: "failed",
          action,
          reason: "verification",
          cause: why.cause,
          ...(why.cause === "writing" ? { file: "scraper/run.log" } : {}),
        }
      : { state: "failed", action, reason: why.reason },
  );
const SESSIONS: StopWhy = { reason: "sessions" };

/** A plate's acts: a still plate presses nothing. */
const still = (): void => undefined;
const MOVE_ACTS = {
  pick: still,
  chooseFolder: still,
  review: still,
  back: still,
  start: still,
  cancel: still,
  close: still,
  remove: still,
};
const EXPORT_ACTS = { pick: still, start: still, cancel: still, close: still, reveal: still };
const IMPORT_ACTS = {
  choose: still,
  open: still,
  pick: still,
  back: still,
  start: still,
  cancel: still,
  close: still,
};

export const MOVE_STATES = ["choose", "every-why", "review", "moving", "done", "stopped"] as const;
export const EXPORT_STATES = ["export", "exporting", "done", "stopped"] as const;
export const IMPORT_STATES = [
  "choose",
  "refused",
  "check",
  "importing",
  "done",
  "stopped",
] as const;

const MOVE_BASE: MoveModel = {
  drives: FIXTURE_DRIVES,
  picked: firstPick(FIXTURE_DRIVES, "move", FIXTURE_VAULT_BYTES),
  vaultBytes: FIXTURE_VAULT_BYTES,
  reviewing: false,
  starting: false,
  cancelling: false,
  removing: false,
  folders: true,
  said: null,
  main: null,
  from: "Macintosh HD",
  to: "Studio SSD",
};

/** Move your vault's face at one of its steps, as the shipping reading makes it of these answers; a stop's why. */
export function movePlateOf(
  state: (typeof MOVE_STATES)[number],
  why: StopWhy = SESSIONS,
): MoveFace {
  const model: MoveModel =
    state === "every-why"
      ? { ...MOVE_BASE, drives: FIXTURE_DRIVES_EVERY_WHY }
      : state === "review"
        ? { ...MOVE_BASE, reviewing: true }
        : state === "moving"
          ? { ...MOVE_BASE, main: FIXTURE_MOVING }
          : state === "done"
            ? { ...MOVE_BASE, main: FIXTURE_MOVED }
            : state === "stopped"
              ? { ...MOVE_BASE, main: stopOf("move", why) }
              : MOVE_BASE;
  return moveFaceOf(model, MOVE_ACTS);
}

const EXPORT_BASE: ExportModel = {
  drives: FIXTURE_DRIVES,
  picked: firstPick(FIXTURE_DRIVES, "export", FIXTURE_EXPORT_BYTES),
  exportBytes: FIXTURE_EXPORT_BYTES,
  starting: false,
  cancelling: false,
  said: null,
  main: null,
  drive: "Archive Disk",
};

export function exportPlateOf(
  state: (typeof EXPORT_STATES)[number],
  why: StopWhy = SESSIONS,
): ExportFace {
  const main =
    state === "exporting"
      ? FIXTURE_EXPORTING
      : state === "done"
        ? FIXTURE_EXPORTED
        : state === "stopped"
          ? stopOf("export", why)
          : null;
  return exportFaceOf({ ...EXPORT_BASE, main }, EXPORT_ACTS);
}

const IMPORT_BASE: ImportModel = {
  summary: FIXTURE_IMPORT_SUMMARY,
  choosing: false,
  checking: false,
  drives: FIXTURE_IMPORT_DRIVES,
  picked: firstPick(FIXTURE_IMPORT_DRIVES, "import", FIXTURE_EXPORT_BYTES),
  starting: false,
  cancelling: false,
  said: null,
  main: null,
  to: "Macintosh HD",
};

/** Import's face at one of its steps; a refused folder's refusal, a stop's why. */
export function importPlateOf(
  state: (typeof IMPORT_STATES)[number],
  why: StopWhy = SESSIONS,
  refusal: VaultImportRefusal = "not-an-export",
): ImportFace {
  const model: ImportModel =
    state === "refused"
      ? { ...IMPORT_BASE, summary: null, said: importRefusalWords(refusal) }
      : state === "check"
        ? { ...IMPORT_BASE, checking: true }
        : state === "importing"
          ? { ...IMPORT_BASE, main: FIXTURE_IMPORTING }
          : state === "done"
            ? { ...IMPORT_BASE, main: FIXTURE_IMPORTED }
            : state === "stopped"
              ? { ...IMPORT_BASE, main: stopOf("import", why) }
              : IMPORT_BASE;
  return importFaceOf(model, IMPORT_ACTS);
}
