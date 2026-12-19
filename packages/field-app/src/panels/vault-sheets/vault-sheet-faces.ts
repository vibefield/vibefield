import type { VaultDrive, VaultImportSummary, VaultResult } from "@vibefield/contracts";
import type { ExportFace } from "./ExportSheetView";
import type { ImportFace } from "./ImportSheetView";
import type { MoveFace } from "./MoveSheetView";
import type { SheetList } from "./VaultSheetFrame";
import {
  failedWords,
  holdsOf,
  importedLine,
  keptOf,
  leftOutOf,
  RUNS_AT,
  secondsFor,
  sheetDrives,
  stepIndex,
  stepLead,
  stillWords,
  uncheckedOf,
} from "./vault-sheet-readings";

// The vault's sheets' faces (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): what a sheet shows, read
// from what it holds of its own (the drives main listed, the one picked, the step before the operation) and from what
// main last said of its operation. Once main has an operation of the sheet's, the step is main's.

const lists = (...found: (SheetList | null)[]): SheetList[] =>
  found.filter((list): list is SheetList => list !== null);

/** What a sheet holds while it is open, and what main last said of its operation. */
interface SheetModel {
  /** main's drives; null until main lists them */
  readonly drives: readonly VaultDrive[] | null;
  readonly picked: string | null;
  /** its operation was asked for and main hasn't said it runs */
  readonly starting: boolean;
  readonly cancelling: boolean;
  /** why it can't go on, in a line under its step */
  readonly said: string | null;
  /** main's last word on this sheet's operation: running, finished, failed */
  readonly main: VaultResult | null;
}

export interface MoveModel extends SheetModel {
  /** what the move copies: the vault's folder as Settings → Storage measured it */
  readonly vaultBytes: number | null;
  readonly reviewing: boolean;
  readonly removing: boolean;
  /** main offers its own folder picker */
  readonly folders: boolean;
  /** the drives by name as this window chose them; null in a window that didn't */
  readonly from: string | null;
  readonly to: string | null;
}

export interface MoveActs {
  readonly pick: (ref: string) => void;
  readonly chooseFolder: () => void;
  readonly review: () => void;
  readonly back: () => void;
  readonly start: () => void;
  readonly cancel: () => void;
  readonly close: () => void;
  readonly remove: () => void;
}

export function moveFaceOf(model: MoveModel, acts: MoveActs): MoveFace {
  const { main } = model;
  if (main?.state === "running")
    return {
      step: "moving",
      from: model.from,
      to: model.to,
      phase: stepIndex("move", main),
      lead: stepLead(main),
      done: main.done ?? null,
      total: main.total ?? null,
      secondsLeft: main.secondsLeft ?? null,
      onCancel: main.cancellable ? acts.cancel : undefined,
      cancelling: model.cancelling,
    };
  if (main?.state === "finished" && main.moved !== undefined) {
    const { moved } = main;
    return {
      step: "done",
      to: moved.to,
      oldCopy:
        moved.oldCopy === null ? null : { drive: moved.oldCopy.drive, bytes: moved.oldCopy.bytes },
      notes: lists(uncheckedOf(moved.unchecked)),
      removing: model.removing,
      said: model.said,
      onKeep: acts.close,
      onRemove: moved.oldCopy?.connected === true ? acts.remove : undefined,
    };
  }
  if (main?.state === "failed")
    return {
      step: "stopped",
      at: RUNS_AT.move,
      reason: failedWords(main),
      still: stillWords("move", main),
      onDone: acts.close,
    };
  const drive = model.drives?.find((entry) => entry.ref === model.picked);
  if (model.reviewing && drive !== undefined) {
    const bytes = model.vaultBytes;
    return {
      step: "review",
      from: model.from ?? model.drives?.find((entry) => entry.vault)?.name ?? null,
      to: drive.name,
      folder: drive.folder ?? null,
      bytes,
      freeAfter: bytes === null ? null : Math.max(0, drive.free - bytes),
      seconds: secondsFor(bytes, drive),
      starting: model.starting,
      said: model.said,
      onBack: acts.back,
      onStart: acts.start,
    };
  }
  return {
    step: "choose",
    drives:
      model.drives === null
        ? null
        : sheetDrives(model.drives, "move", model.vaultBytes, model.picked),
    picked: model.picked,
    said: model.said,
    onPick: acts.pick,
    onContinue: acts.review,
    onCancel: acts.close,
    onChooseFolder: model.folders ? acts.chooseFolder : undefined,
  };
}

export interface ExportModel extends SheetModel {
  /** what the export takes: the vault and the setup, as Settings → Storage measured them */
  readonly exportBytes: number | null;
  /** the drive by name as this window chose it; null in a window that didn't */
  readonly drive: string | null;
}

export interface ExportActs {
  readonly pick: (ref: string) => void;
  readonly start: () => void;
  readonly cancel: () => void;
  readonly close: () => void;
  readonly reveal: () => void;
}

export function exportFaceOf(model: ExportModel, acts: ExportActs): ExportFace {
  const { main } = model;
  if (main?.state === "running")
    return {
      step: "exporting",
      drive: model.drive,
      phase: stepIndex("export", main),
      lead: stepLead(main),
      done: main.done ?? null,
      total: main.total ?? null,
      secondsLeft: main.secondsLeft ?? null,
      onCancel: main.cancellable ? acts.cancel : undefined,
      cancelling: model.cancelling,
    };
  if (main?.state === "finished" && main.exported !== undefined) {
    const { exported } = main;
    return {
      step: "done",
      folder: exported.name,
      drive: exported.drive,
      bytes: exported.bytes,
      notes: lists(leftOutOf(exported.left), uncheckedOf(exported.unchecked)),
      onShow: acts.reveal,
      onDone: acts.close,
    };
  }
  if (main?.state === "failed")
    return {
      step: "stopped",
      at: RUNS_AT.export,
      reason: failedWords(main),
      still: stillWords("export", main),
      onDone: acts.close,
    };
  const drive = model.drives?.find((entry) => entry.ref === model.picked);
  return {
    step: "export",
    bytes: model.exportBytes,
    drives:
      model.drives === null
        ? null
        : sheetDrives(model.drives, "export", model.exportBytes, model.picked),
    picked: model.picked,
    seconds: secondsFor(model.exportBytes, drive),
    starting: model.starting,
    said: model.said,
    onPick: acts.pick,
    onCancel: acts.close,
    onExport: acts.start,
  };
}

export interface ImportModel extends SheetModel {
  /** the folder main's picker read; null before one is */
  readonly summary: VaultImportSummary | null;
  /** main's picker is open */
  readonly choosing: boolean;
  /** on Check, past Choose */
  readonly checking: boolean;
  /** the drive it goes to, by name as this window chose it; null in a window that didn't */
  readonly to: string | null;
}

export interface ImportActs {
  readonly choose: () => void;
  readonly open: () => void;
  readonly pick: (ref: string) => void;
  readonly back: () => void;
  readonly start: () => void;
  readonly cancel: () => void;
  readonly close: () => void;
}

export function importFaceOf(model: ImportModel, acts: ImportActs): ImportFace {
  const { main, summary } = model;
  if (main?.state === "running")
    return {
      step: "importing",
      from: summary?.drive ?? null,
      to: model.to,
      phase: stepIndex("import", main),
      done: main.done ?? null,
      total: main.total ?? null,
      secondsLeft: main.secondsLeft ?? null,
      onCancel: main.cancellable ? acts.cancel : undefined,
      cancelling: model.cancelling,
    };
  if (main?.state === "finished" && main.imported !== undefined) {
    const { imported } = main;
    return {
      step: "done",
      summary: importedLine(imported.counts),
      notes: lists(
        leftOutOf(imported.left),
        uncheckedOf(imported.unchecked),
        keptOf(imported.kept),
      ),
      onDone: acts.close,
    };
  }
  if (main?.state === "failed")
    return {
      step: "stopped",
      at: RUNS_AT.import,
      reason: failedWords(main),
      still: stillWords("import", main),
      onDone: acts.close,
    };
  if (model.checking && summary !== null)
    return {
      step: "check",
      folder: { name: summary.name, drive: summary.drive, bytes: summary.bytes },
      holds: holdsOf(summary.counts),
      drives:
        model.drives === null
          ? null
          : sheetDrives(model.drives, "import", summary.bytes, model.picked),
      picked: model.picked,
      starting: model.starting,
      said: model.said,
      onPick: acts.pick,
      onBack: acts.back,
      onImport: acts.start,
    };
  return {
    step: "choose",
    folder:
      summary === null ? null : { name: summary.name, drive: summary.drive, bytes: summary.bytes },
    choosing: model.choosing,
    said: model.said,
    onChange: acts.choose,
    onCancel: acts.close,
    onOpen: acts.open,
  };
}
