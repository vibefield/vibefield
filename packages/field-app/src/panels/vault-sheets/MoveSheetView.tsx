import { UiButton } from "@vibefield/design-kit/primitives";
import type { ReactElement } from "react";
import { formatBytes } from "../../format/bytes";
import {
  bytesOf,
  CopyBar,
  CountList,
  type DoneRestart,
  DriveList,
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
import {
  CHECKED_LINE,
  copyingWords,
  freeWords,
  MOVE_CHOOSE_LINE,
  MOVE_FROM_UNLISTED,
  MOVE_PAUSE_LEAD,
  MOVE_REVIEW_LINE,
  MOVE_STEPS,
  MOVE_TITLE,
  MOVED_LINE,
  MOVING_LINE,
  MOVING_TITLE,
  minutes,
  moveCancelLine,
  movedTitle,
  movePauseRest,
  moveReviewTitle,
  movingPhases,
  NOT_MEASURED,
  OLD_COPY_REST,
  oldCopyLead,
} from "./vault-sheet-words";

// Move your vault, the view (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): Choose, Review, Moving and
// Done, and a stop, each from the face its controller reads; it holds nothing and asks nothing itself.

export type MoveFace =
  | {
      readonly step: "choose";
      /** null while main lists them */
      readonly drives: readonly SheetDrive[] | null;
      readonly picked: string | null;
      readonly said: Said;
      readonly onPick: (ref: string) => void;
      readonly onContinue: () => void;
      readonly onCancel: () => void;
      /** main's own folder picker, where main offers one */
      readonly onChooseFolder?: (() => void) | undefined;
    }
  | {
      readonly step: "review";
      /** the drive the vault is on, where main's list says */
      readonly from: string | null;
      readonly to: string;
      /** the folder chosen on that drive with main's picker, by its own name */
      readonly folder: string | null;
      /** what is copied; null where it isn't measured */
      readonly bytes: number | null;
      readonly freeAfter: number | null;
      /** a time main measured; null where there is none */
      readonly seconds: number | null;
      readonly starting: boolean;
      readonly said: Said;
      readonly onBack: () => void;
      readonly onStart: () => void;
    }
  | {
      readonly step: "moving";
      /** the drives by the names this window chose them by; null in a window that didn't */
      readonly from: string | null;
      readonly to: string | null;
      /** the operation's step, an index into its five */
      readonly phase: number;
      /** what the bytes line says it is doing; null where the step counts nothing */
      readonly lead: string | null;
      readonly done: number | null;
      readonly total: number | null;
      readonly secondsLeft: number | null;
      /** Cancel, until it switches */
      readonly onCancel?: (() => void) | undefined;
      readonly cancelling: boolean;
    }
  | {
      readonly step: "done";
      /** the drive it is on now, by the name main gave */
      readonly to: string | null;
      /** the old copy the move left, where it left one */
      readonly oldCopy: { readonly drive: string | null; readonly bytes: number } | null;
      /** what went as it is unchecked */
      readonly notes: readonly SheetList[];
      readonly removing: boolean;
      readonly said: Said;
      /** where main says VibeField's services didn't start again; null where it is running again */
      readonly restart: DoneRestart | null;
      /** Keep for now, or Done where no old copy was left */
      readonly onKeep: () => void;
      /** Remove old copy…, which asks main; absent where main offers no removal */
      readonly onRemove?: (() => void) | undefined;
    }
  | {
      readonly step: "stopped";
      /** how far it went: an index into the sheet's steps */
      readonly at: number;
      /** why; null where the operation itself was stopped and only its services didn't start again */
      readonly reason: string | null;
      readonly still: string | null;
      /** where main says the services it paused didn't start again after it; null otherwise */
      readonly restart: DoneRestart | null;
      readonly onDone: () => void;
    };

export function MoveSheetView({ face, ...place }: { face: MoveFace } & SheetPlace): ReactElement {
  const frame = { label: MOVE_TITLE, steps: MOVE_STEPS, ...place };
  switch (face.step) {
    case "choose":
      return (
        <VaultSheetFrame
          {...frame}
          heading={MOVE_TITLE}
          line={MOVE_CHOOSE_LINE}
          at={0}
          onLeave={face.onCancel}
          footStart={
            face.onChooseFolder === undefined ? undefined : (
              <button type="button" className="vf-vault-sheet__link" onClick={face.onChooseFolder}>
                Choose a folder…
              </button>
            )
          }
          acts={
            <>
              <UiButton onClick={face.onCancel}>Cancel</UiButton>
              <UiButton variant="primary" disabled={face.picked === null} onClick={face.onContinue}>
                Continue
              </UiButton>
            </>
          }
        >
          {face.drives === null ? null : (
            <DriveList
              label="Drives"
              drives={face.drives}
              picked={face.picked}
              onPick={face.onPick}
            />
          )}
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    case "review": {
      // Review is a move's one consent: it always says where from, where to, what is copied, the pause, and that
      // the old copy stays; a size not measured says so.
      const rows = [
        { name: "From", value: face.from ?? MOVE_FROM_UNLISTED },
        {
          name: "To",
          value: [face.to, ...(face.folder === null ? [] : [face.folder]), "VibeField Vault"].join(
            " · ",
          ),
        },
        { name: "To copy", value: face.bytes === null ? NOT_MEASURED : formatBytes(face.bytes) },
        ...(face.freeAfter === null
          ? []
          : [{ name: `${face.to} after`, value: freeWords(face.freeAfter) }]),
        ...(face.seconds === null ? [] : [{ name: "About", value: minutes(face.seconds) }]),
      ];
      return (
        <VaultSheetFrame
          {...frame}
          heading={
            face.bytes === null
              ? `Move your vault to ${face.to}?`
              : moveReviewTitle(face.bytes, face.to)
          }
          line={MOVE_REVIEW_LINE}
          at={1}
          onLeave={face.starting ? undefined : face.onBack}
          acts={
            <>
              <UiButton disabled={face.starting} onClick={face.onBack}>
                Back
              </UiButton>
              <UiButton variant="primary" disabled={face.starting} onClick={face.onStart}>
                Pause and move
              </UiButton>
            </>
          }
        >
          <CountList rows={rows} />
          <SheetNote lead={MOVE_PAUSE_LEAD}>{movePauseRest(face.from)}</SheetNote>
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    }
    case "moving": {
      const bytes = bytesOf(face.done, face.total);
      return (
        <VaultSheetFrame
          {...frame}
          heading={MOVING_TITLE}
          line={MOVING_LINE}
          at={2}
          footStart={face.onCancel === undefined ? undefined : moveCancelLine(face.from)}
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
          <PhaseList phases={phasesAt(movingPhases(face.to), face.phase)} />
        </VaultSheetFrame>
      );
    }
    case "done":
      return (
        <VaultSheetFrame
          {...frame}
          heading={movedTitle(face.to)}
          line={face.restart === null ? MOVED_LINE : CHECKED_LINE}
          at={3}
          onLeave={face.removing ? undefined : face.onKeep}
          footStart={retryAt(face.restart)}
          acts={
            face.oldCopy === null ? (
              <UiButton variant="primary" onClick={face.onKeep}>
                Done
              </UiButton>
            ) : (
              <>
                <UiButton disabled={face.removing} onClick={face.onKeep}>
                  Keep for now
                </UiButton>
                {face.onRemove === undefined ? null : (
                  <UiButton variant="primary" disabled={face.removing} onClick={face.onRemove}>
                    Remove old copy…
                  </UiButton>
                )}
              </>
            )
          }
        >
          {face.oldCopy === null ? null : (
            <SheetNote lead={oldCopyLead(face.oldCopy.drive, face.oldCopy.bytes)}>
              {OLD_COPY_REST}
            </SheetNote>
          )}
          {face.notes.map((list) => (
            <ListNote key={list.lead} list={list} />
          ))}
          {face.restart === null ? null : <NotRestartedLine />}
          <SaidLine said={face.said} />
        </VaultSheetFrame>
      );
    case "stopped":
      return (
        <VaultSheetFrame
          {...frame}
          heading={MOVE_TITLE}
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
