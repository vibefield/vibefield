import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, useId, useState } from "react";
import { formatBytes } from "../../format/bytes";
import {
  bytesOf,
  CopyBar,
  type DoneRestart,
  DriveList,
  FolderRow,
  ListNote,
  NotRestartedLine,
  PhaseList,
  phasesAt,
  retryAt,
  type Said,
  SaidLine,
  type SheetDrive,
  type SheetList,
  SheetNote,
  type SheetPlace,
  StopLines,
  VaultSheetFrame,
} from "./VaultSheetFrame";
import { folderLine } from "./vault-sheet-readings";
import {
  CHECKED_LINE,
  copyingWords,
  EXPORT_IN_IT,
  EXPORT_IN_IT_LEAD,
  EXPORT_LINE,
  EXPORT_NOT_IN_IT,
  EXPORT_NOT_LOCKED,
  EXPORT_PAUSE_REST,
  EXPORT_SAVE_ON,
  EXPORT_STEPS,
  EXPORT_TITLE,
  EXPORTED_LINE,
  EXPORTED_THERE_LEAD,
  EXPORTED_TITLE,
  EXPORTING_PHASES,
  EXPORTING_TITLE,
  exportingLine,
  exportPauseLead,
} from "./vault-sheet-words";

// Export your data, the view (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): the pause is said up front,
// with its length where one is known, and the folder is not locked, which the sheet says.

export type ExportFace =
  | {
      readonly step: "export";
      /** what the export takes; null where it isn't measured */
      readonly bytes: number | null;
      /** null while main lists them */
      readonly drives: readonly SheetDrive[] | null;
      readonly picked: string | null;
      /** a time main measured; null where there is none */
      readonly seconds: number | null;
      readonly starting: boolean;
      readonly said: Said;
      readonly onPick: (ref: string) => void;
      readonly onCancel: () => void;
      readonly onExport: () => void;
    }
  | {
      readonly step: "exporting";
      /** the drive by the name this window chose it by; null in a window that didn't */
      readonly drive: string | null;
      readonly phase: number;
      /** what the bytes line says it is doing; null where the step counts nothing */
      readonly lead: string | null;
      readonly done: number | null;
      readonly total: number | null;
      readonly secondsLeft: number | null;
      readonly onCancel?: (() => void) | undefined;
      readonly cancelling: boolean;
    }
  | {
      readonly step: "done";
      readonly folder: string;
      readonly drive: string | null;
      readonly bytes: number | null;
      /** what it left out, and what went as it is unchecked */
      readonly notes: readonly SheetList[];
      /** where main says VibeField's services didn't start again; null where it is running again */
      readonly restart: DoneRestart | null;
      readonly onShow?: (() => void) | undefined;
      readonly onDone: () => void;
    }
  | {
      readonly step: "stopped";
      readonly at: number;
      /** why; null where the operation itself was stopped and only its services didn't start again */
      readonly reason: string | null;
      readonly still: string | null;
      /** where main says the services it paused didn't start again after it; null otherwise */
      readonly restart: DoneRestart | null;
      readonly onDone: () => void;
    };

function SaveOn({
  drives,
  picked,
  onPick,
}: {
  drives: readonly SheetDrive[] | null;
  picked: string | null;
  onPick: (ref: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const list = useId();
  const label = useId();
  const drive = drives?.find((entry) => entry.ref === picked) ?? null;
  return (
    <div className="vf-vault-sheet__save">
      <span id={label} className="vf-vault-sheet__save-label">
        {EXPORT_SAVE_ON}
      </span>
      <button
        type="button"
        className="vf-vault-sheet__save-field"
        aria-labelledby={label}
        aria-expanded={open}
        aria-controls={list}
        disabled={drives === null}
        onClick={() => setOpen((was) => !was)}
      >
        <span>
          {drive === null ? null : (
            <>
              <b>{drive.name}</b> · {drive.room}
            </>
          )}
        </span>
        <FieldGlyph name="chevron" size={12} turn={90} />
      </button>
      {open && drives !== null ? (
        <div id={list} className="vf-vault-sheet__save-more">
          <DriveList
            label={EXPORT_SAVE_ON}
            drives={drives}
            picked={picked}
            onPick={(ref) => {
              onPick(ref);
              setOpen(false);
            }}
          />
        </div>
      ) : null}
      <p className="vf-vault-sheet__save-note">{EXPORT_NOT_LOCKED}</p>
    </div>
  );
}

export function ExportSheetView({
  face,
  ...place
}: { face: ExportFace } & SheetPlace): ReactElement {
  const frame = { label: EXPORT_TITLE, steps: EXPORT_STEPS, ...place };
  switch (face.step) {
    case "export":
      return (
        <VaultSheetFrame
          {...frame}
          heading={EXPORT_TITLE}
          line={EXPORT_LINE}
          at={0}
          onLeave={face.starting ? undefined : face.onCancel}
          acts={
            <>
              <UiButton disabled={face.starting} onClick={face.onCancel}>
                Cancel
              </UiButton>
              <UiButton
                variant="primary"
                disabled={face.picked === null || face.starting}
                onClick={face.onExport}
              >
                Export
              </UiButton>
            </>
          }
        >
          <SheetNote lead={EXPORT_IN_IT_LEAD}>
            {EXPORT_IN_IT}
            {face.bytes === null ? null : (
              <>
                {" About "}
                <b>{formatBytes(face.bytes)}</b>.
              </>
            )}
            <span className="vf-vault-sheet__note-more">{EXPORT_NOT_IN_IT}</span>
          </SheetNote>
          <SaveOn drives={face.drives} picked={face.picked} onPick={face.onPick} />
          <SheetNote lead={exportPauseLead(face.seconds)}>{EXPORT_PAUSE_REST}</SheetNote>
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    case "exporting": {
      const bytes = bytesOf(face.done, face.total);
      return (
        <VaultSheetFrame
          {...frame}
          heading={EXPORTING_TITLE}
          line={exportingLine(face.drive)}
          at={1}
          acts={
            face.onCancel === undefined ? null : (
              <UiButton disabled={face.cancelling} onClick={face.onCancel}>
                Cancel
              </UiButton>
            )
          }
        >
          <CopyBar
            share={bytes === null ? null : bytes.done / bytes.total}
            words={
              bytes === null || face.lead === null
                ? null
                : copyingWords(bytes.done, bytes.total, face.secondsLeft, face.lead)
            }
          />
          <PhaseList phases={phasesAt(EXPORTING_PHASES, face.phase)} />
        </VaultSheetFrame>
      );
    }
    case "done":
      return (
        <VaultSheetFrame
          {...frame}
          heading={EXPORTED_TITLE}
          line={face.restart === null ? EXPORTED_LINE : CHECKED_LINE}
          at={2}
          onLeave={face.onDone}
          footStart={retryAt(face.restart)}
          acts={
            <UiButton variant="primary" onClick={face.onDone}>
              Done
            </UiButton>
          }
        >
          <FolderRow
            name={face.folder}
            line={folderLine(face.drive, face.bytes)}
            act={
              face.onShow === undefined ? undefined : (
                <UiButton onClick={face.onShow}>Show in Finder</UiButton>
              )
            }
          />
          {/* an import is offered by setup's Storage step alone, as VibeField first starts there */}
          <SheetNote lead={EXPORTED_THERE_LEAD}>
            pick this folder with <b>Import an existing vault</b>, which VibeField offers only when
            it first starts there.
          </SheetNote>
          {face.notes.map((list) => (
            <ListNote key={list.lead} list={list} />
          ))}
          {face.restart === null ? null : <NotRestartedLine />}
        </VaultSheetFrame>
      );
    case "stopped":
      return (
        <VaultSheetFrame
          {...frame}
          heading={EXPORT_TITLE}
          at={face.at}
          onLeave={face.onDone}
          footStart={retryAt(face.restart)}
          acts={
            <UiButton variant="primary" onClick={face.onDone}>
              Done
            </UiButton>
          }
        >
          <StopLines reason={face.reason} down={face.restart !== null} still={face.still} />
        </VaultSheetFrame>
      );
  }
}
