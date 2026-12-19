import { UiButton } from "@vibefield/design-kit/primitives";
import type { ReactElement } from "react";
import { formatBytes } from "../../format/bytes";
import {
  bytesOf,
  CopyBar,
  CountList,
  DriveList,
  FolderRow,
  PhaseList,
  phasesAt,
  type Said,
  SaidLine,
  type SheetDrive,
  SheetNote,
  type SheetPlace,
  StopLines,
  VaultSheetFrame,
} from "./VaultSheetFrame";
import {
  copyingWords,
  IMPORT_CHECK_LINE,
  IMPORT_CHOOSE_LINE,
  IMPORT_KEEP_ON,
  IMPORT_OWED,
  IMPORT_STALE_NOTE,
  IMPORT_STEPS,
  IMPORT_TITLE,
  IMPORTED_TITLE,
  IMPORTING_TITLE,
  importingPhases,
  keepConnected,
} from "./vault-sheet-words";

// Import your data, the view (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"; VS-D6 (a)): the folder main's
// picker read, what it holds in its owner's words, the drive it goes to, the copy, and what did not travel.

/** The folder main's picker read: its own name, the drive it is on, and what the copy takes. */
export interface SheetFolder {
  readonly name: string;
  readonly drive: string;
  readonly bytes: number;
}

export type ImportFace =
  | {
      readonly step: "choose";
      /** null while main's picker is open */
      readonly folder: SheetFolder | null;
      readonly said: Said;
      readonly onChange: () => void;
      readonly onCancel: () => void;
      readonly onOpen: () => void;
    }
  | {
      readonly step: "check";
      readonly folder: SheetFolder;
      /** what the folder holds, a row for each count main read */
      readonly holds: readonly { readonly name: string; readonly value: string }[];
      /** null while main lists them */
      readonly drives: readonly SheetDrive[] | null;
      readonly picked: string | null;
      readonly starting: boolean;
      readonly said: Said;
      readonly onPick: (ref: string) => void;
      readonly onBack: () => void;
      readonly onImport: () => void;
    }
  | {
      readonly step: "importing";
      /** the drive the folder is on, and the one it goes to */
      readonly from: string;
      readonly to: string;
      readonly phase: number;
      readonly done: number | null;
      readonly total: number | null;
      readonly secondsLeft: number | null;
      /** Cancel, until it is the vault */
      readonly onCancel?: (() => void) | undefined;
      readonly cancelling: boolean;
    }
  | {
      readonly step: "done";
      /** "23 boards, 6 sparks, 1,240 sessions, 37 apps and pages, and your setup." */
      readonly summary: string | null;
      readonly onDone: () => void;
    }
  | {
      readonly step: "stopped";
      readonly at: number;
      readonly reason: string;
      readonly still: string | null;
      readonly onDone: () => void;
    };

const folderLine = (folder: SheetFolder): string =>
  `${folder.drive} · ${formatBytes(folder.bytes)}`;

export function ImportSheetView({
  face,
  ...place
}: { face: ImportFace } & SheetPlace): ReactElement {
  const frame = { label: IMPORT_TITLE, steps: IMPORT_STEPS, ...place };
  switch (face.step) {
    case "choose":
      return (
        <VaultSheetFrame
          {...frame}
          heading={IMPORT_TITLE}
          line={IMPORT_CHOOSE_LINE}
          at={0}
          onLeave={face.onCancel}
          acts={
            <>
              <UiButton onClick={face.onCancel}>Cancel</UiButton>
              <UiButton variant="primary" disabled={face.folder === null} onClick={face.onOpen}>
                Open
              </UiButton>
            </>
          }
        >
          {face.folder === null ? null : (
            <FolderRow
              name={face.folder.name}
              line={folderLine(face.folder)}
              act={<UiButton onClick={face.onChange}>Change…</UiButton>}
            />
          )}
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    case "check":
      return (
        <VaultSheetFrame
          {...frame}
          heading={face.folder.name}
          line={IMPORT_CHECK_LINE}
          at={1}
          onLeave={face.starting ? undefined : face.onBack}
          acts={
            <>
              <UiButton disabled={face.starting} onClick={face.onBack}>
                Back
              </UiButton>
              <UiButton
                variant="primary"
                disabled={face.picked === null}
                running={face.starting}
                onClick={face.onImport}
              >
                Import
              </UiButton>
            </>
          }
        >
          {face.holds.length === 0 ? null : <CountList rows={face.holds} />}
          <p className="vf-vault-sheet__label">{IMPORT_KEEP_ON}</p>
          {face.drives === null ? null : (
            <DriveList
              label={IMPORT_KEEP_ON}
              drives={face.drives}
              picked={face.picked}
              onPick={face.onPick}
            />
          )}
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    case "importing": {
      const bytes = bytesOf(face.done, face.total);
      return (
        <VaultSheetFrame
          {...frame}
          heading={IMPORTING_TITLE}
          line={keepConnected(face.from)}
          at={2}
          acts={
            face.onCancel === undefined ? null : (
              <UiButton running={face.cancelling} onClick={face.onCancel}>
                Cancel
              </UiButton>
            )
          }
        >
          <CopyBar
            share={bytes === null ? null : bytes.done / bytes.total}
            words={
              bytes === null ? null : copyingWords(bytes.done, bytes.total, face.secondsLeft, null)
            }
          />
          <PhaseList phases={phasesAt(importingPhases(face.to), face.phase)} />
        </VaultSheetFrame>
      );
    }
    case "done":
      return (
        <VaultSheetFrame
          {...frame}
          heading={IMPORTED_TITLE}
          line={face.summary ?? undefined}
          at={3}
          onLeave={face.onDone}
          acts={
            <UiButton variant="primary" onClick={face.onDone}>
              Done
            </UiButton>
          }
        >
          <PhaseList phases={IMPORT_OWED.map((text) => ({ text, state: "owed" as const }))} />
          <SheetNote>{IMPORT_STALE_NOTE}</SheetNote>
        </VaultSheetFrame>
      );
    case "stopped":
      return (
        <VaultSheetFrame
          {...frame}
          heading={IMPORT_TITLE}
          at={face.at}
          onLeave={face.onDone}
          acts={
            <UiButton variant="primary" onClick={face.onDone}>
              Done
            </UiButton>
          }
        >
          <StopLines reason={face.reason} still={face.still} />
        </VaultSheetFrame>
      );
  }
}
