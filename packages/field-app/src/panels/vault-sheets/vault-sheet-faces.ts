import type { VaultDrive, VaultResult } from "@vibefield/contracts";
import type { ExportFace } from "./ExportSheetView";
import type { MoveFace } from "./MoveSheetView";
import type { DoneRestart, SheetList } from "./VaultSheetFrame";
import {
  failedWords,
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
  /** where main said the services didn't start again: this window's Try again brought them back */
  readonly back: boolean;
  /** this window's Try again is asking main to start them */
  readonly retrying: boolean;
}

/** Done's restart, where main says VibeField's services didn't start again and this window hasn't brought them back. */
const restartOf = (
  restarted: boolean,
  model: SheetModel,
  retry: (() => void) | undefined,
): DoneRestart | null =>
  restarted || model.back ? null : { retrying: model.retrying, onRetry: retry };

export interface MoveModel extends SheetModel {
  /** what the move copies: the vault's whole folder, its cache areas included, as Settings → Storage measured it */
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
  /** asks main to start VibeField's services; absent where this window can't */
  readonly retry?: (() => void) | undefined;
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
      // one figure for one folder: the size Review said it would copy; main's for the copy it left only in a window
      // made again, which was given none
      oldCopy:
        moved.oldCopy === null
          ? null
          : { drive: moved.oldCopy.drive, bytes: model.vaultBytes ?? moved.oldCopy.bytes },
      notes: lists(uncheckedOf(moved.unchecked)),
      removing: model.removing,
      said: model.said,
      restart: restartOf(main.restarted, model, acts.retry),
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
    drives: model.drives === null ? null : sheetDrives(model.drives, "move", model.vaultBytes),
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
  /** asks main to start VibeField's services; absent where this window can't */
  readonly retry?: (() => void) | undefined;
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
      restart: restartOf(main.restarted, model, acts.retry),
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
    drives: model.drives === null ? null : sheetDrives(model.drives, "export", model.exportBytes),
    picked: model.picked,
    seconds: secondsFor(model.exportBytes, drive),
    starting: model.starting,
    said: model.said,
    onPick: acts.pick,
    onCancel: acts.close,
    onExport: acts.start,
  };
}
