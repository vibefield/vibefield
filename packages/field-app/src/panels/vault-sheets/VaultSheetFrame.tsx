import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { InlineNotice } from "@vibefield/design-kit/primitives";
import { Fragment, type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NOT_RESTARTED } from "./vault-sheet-words";
import "./vault-sheets.css";

// The vault's sheets' frame and parts (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): the sheet over its
// dim, its heading and line, the step band, the body and the foot; a drive, a count list, the folder, a note, and the
// bar and steps while a copy runs. The two sheets' views are drawn from these alone.

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export interface VaultSheetFrameProps {
  /** What the sheet is, for a screen reader: its first step's heading ("Move your vault"). */
  readonly label: string;
  readonly heading: string;
  readonly line?: ReactNode;
  readonly steps: readonly string[];
  /** The current step, an index into `steps`. */
  readonly at: number;
  readonly children?: ReactNode;
  /** The foot's acts, the primary last. */
  readonly acts: ReactNode;
  /** A line or a link at the foot's start. */
  readonly footStart?: ReactNode;
  /** Esc and the dim: the step's way out, where it has one. While a copy runs there is none, and both do nothing. */
  readonly onLeave?: (() => void) | undefined;
  /** Drawn into a container of its own (the catalog's plate) rather than the window. */
  readonly container?: HTMLElement | null | undefined;
  /** It keeps the keys and takes the focus, as a sheet over the window does; a still plate does neither. */
  readonly modal?: boolean;
}

export function VaultSheetFrame({
  label,
  heading,
  line,
  steps,
  at,
  children,
  acts,
  footStart,
  onLeave,
  container,
  modal = true,
}: VaultSheetFrameProps): ReactElement {
  const cardRef = useRef<HTMLDivElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  // The sheet keeps Esc and Tab while it stands over Settings, which listens on the window too: its listener is the
  // window's capture, so Settings' never hears a key the sheet took.
  useEffect(() => {
    if (!modal) return;
    const card = cardRef.current;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    card?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        leave.current?.();
        return;
      }
      if (event.key !== "Tab" || card === null) return;
      event.stopPropagation();
      const focusable = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }
      const inside = card.contains(document.activeElement) && document.activeElement !== card;
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before?.isConnected === true) before.focus();
    };
  }, [modal]);
  const sheet = (
    <div
      className="vf-vault-sheet"
      data-contained={container ? "true" : undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) leave.current?.();
      }}
    >
      <div
        ref={cardRef}
        className="vf-vault-sheet__card"
        role="dialog"
        aria-modal={modal ? "true" : undefined}
        aria-label={label}
        tabIndex={-1}
      >
        <h2 className="vf-vault-sheet__heading">{heading}</h2>
        {line === undefined ? null : <p className="vf-vault-sheet__line">{line}</p>}
        <ol className="vf-vault-sheet__steps" aria-label="Steps">
          {steps.map((step, index) => (
            <li
              key={step}
              data-reached={index <= at ? "true" : "false"}
              aria-current={index === at ? "step" : undefined}
            >
              {step}
            </li>
          ))}
        </ol>
        <div className="vf-vault-sheet__body">{children}</div>
        <div className="vf-vault-sheet__foot">
          {footStart === undefined ? null : (
            <span className="vf-vault-sheet__foot-start">{footStart}</span>
          )}
          {acts}
        </div>
      </div>
    </div>
  );
  return createPortal(sheet, container ?? document.body);
}

/** One drive as a sheet lists it: its name, its line, its room, and why it can't be picked where it can't. */
export interface SheetDrive {
  readonly ref: string;
  readonly name: string;
  readonly line: string;
  readonly room: string;
  readonly why?: string | undefined;
}

/** Main's drives. With `onPick` they are a choice of one, and a drive with a reason can't be chosen. */
export function DriveList({
  label,
  drives,
  picked,
  onPick,
}: {
  label: string;
  drives: readonly SheetDrive[];
  picked?: string | null;
  onPick?: (ref: string) => void;
}): ReactElement {
  return (
    <ul className="vf-vault-sheet__drives" aria-label={label}>
      {drives.map((drive) => {
        const inner = (
          <>
            <span className="vf-vault-sheet__drive-name">{drive.name}</span>
            <span className="vf-vault-sheet__drive-line">{drive.line}</span>
            <span className="vf-vault-sheet__drive-room">{drive.room}</span>
            {drive.why === undefined ? null : (
              <span className="vf-vault-sheet__drive-why">{drive.why}</span>
            )}
          </>
        );
        const refused = drive.why !== undefined;
        return (
          <li key={drive.ref}>
            {onPick ? (
              <button
                type="button"
                className="vf-vault-sheet__drive"
                aria-pressed={picked === drive.ref}
                aria-disabled={refused || undefined}
                data-picked={picked === drive.ref ? "true" : undefined}
                data-refused={refused ? "true" : undefined}
                onClick={() => {
                  if (!refused) onPick(drive.ref);
                }}
              >
                {inner}
              </button>
            ) : (
              <div
                className="vf-vault-sheet__drive"
                data-picked={picked === drive.ref ? "true" : undefined}
                data-refused={refused ? "true" : undefined}
              >
                {inner}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Names at the start, values at the end. */
export function CountList({
  rows,
}: {
  rows: readonly { readonly name: string; readonly value: string }[];
}): ReactElement {
  return (
    <dl className="vf-vault-sheet__counts">
      {rows.map((row) => (
        <Fragment key={row.name}>
          <dt>{row.name}</dt>
          <dd>{row.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** A folder: its name, its drive and size, and its act. */
export function FolderRow({
  name,
  line,
  act,
}: {
  name: string;
  line: string;
  act?: ReactNode;
}): ReactElement {
  return (
    <div className="vf-vault-sheet__folder">
      <FieldGlyph name="folder" size={30} />
      <span className="vf-vault-sheet__folder-name">{name}</span>
      <span className="vf-vault-sheet__folder-line">{line}</span>
      {act === undefined ? null : <span className="vf-vault-sheet__folder-act">{act}</span>}
    </div>
  );
}

/** A note: the kit's inline notice, its lead words first. */
export function SheetNote({
  lead,
  children,
}: {
  lead?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  return (
    <InlineNotice className="vf-vault-sheet__note">
      {lead === undefined ? null : <b>{lead}</b>}
      {lead !== undefined && children !== undefined ? " " : null}
      {children}
    </InlineNotice>
  );
}

export type PhaseState = "done" | "now" | "todo";

/** An operation's steps: done ones ticked, the current one strong, the rest after a ring. */
export function PhaseList({
  phases,
}: {
  phases: readonly { readonly text: string; readonly state: PhaseState }[];
}): ReactElement {
  return (
    <ul className="vf-vault-sheet__phases">
      {phases.map((phase) => (
        <li key={phase.text} data-phase={phase.state}>
          {phase.state === "done" ? (
            <FieldGlyph name="check" size={14} />
          ) : (
            <span className="vf-vault-sheet__ring" aria-hidden="true" />
          )}
          {phase.text}
        </li>
      ))}
    </ul>
  );
}

/** The bar of a copy and its bytes; with nothing counted yet the bar stands empty and the words are not drawn. */
export function CopyBar({
  share,
  words,
}: {
  share: number | null;
  words: string | null;
}): ReactElement {
  const width = share === null ? 0 : Math.max(0, Math.min(1, share));
  return (
    <>
      <div
        className="vf-vault-sheet__bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(width * 100)}
        aria-valuetext={words ?? undefined}
      >
        <i style={{ inlineSize: `${width * 100}%` }} />
      </div>
      {words === null ? null : <p className="vf-vault-sheet__bytes">{words}</p>}
    </>
  );
}

/** Where the sheet is drawn and whether it keeps the keys (the catalog's plates are still). */
export interface SheetPlace {
  readonly container?: HTMLElement | null | undefined;
  readonly modal?: boolean;
}

/** A line under a step's body, in the attention ink: why main would not go on. */
export type Said = string | null;

export function phasesAt(
  texts: readonly string[],
  at: number,
): { text: string; state: PhaseState }[] {
  return texts.map((text, index) => ({
    text,
    state: index < at ? "done" : index === at ? "now" : "todo",
  }));
}

/** A copy's bytes, where main counted them. */
export function bytesOf(
  done: number | null,
  total: number | null,
): { done: number; total: number } | null {
  return done === null || total === null || total <= 0 ? null : { done, total };
}

/** A stop's lines: why, in the attention ink (none where the operation itself was stopped, which changed nothing); that
 * the services didn't start again, where they didn't (`down`); then what is still true, where it is known. */
export function StopLines({
  reason,
  down,
  still,
}: {
  reason: string | null;
  down: boolean;
  still: string | null;
}): ReactElement {
  return (
    <>
      {reason === null ? null : (
        <p className="vf-vault-sheet__stop" role="alert">
          {reason}
        </p>
      )}
      {down ? <NotRestartedLine /> : null}
      {still === null ? null : <p className="vf-vault-sheet__still">{still}</p>}
    </>
  );
}

/** Done, or a stop, where main says VibeField's services didn't start again: Try again asks main to start them for the
 * person (the status line's act); null where VibeField is running again. */
export interface DoneRestart {
  readonly retrying: boolean;
  /** absent where this window can't ask */
  readonly onRetry?: (() => void) | undefined;
}

/** That the services didn't start again, in the attention ink under Done's or a stop's body. */
export function NotRestartedLine(): ReactElement {
  return (
    <p className="vf-vault-sheet__stop" role="alert">
      {NOT_RESTARTED}
    </p>
  );
}

/** Try again at the foot's start, off while main starts them; none where this window can't ask. */
export function retryAt(restart: DoneRestart | null): ReactElement | undefined {
  return restart?.onRetry === undefined ? undefined : (
    <button
      type="button"
      className="vf-vault-sheet__link"
      disabled={restart.retrying}
      onClick={restart.onRetry}
    >
      Try again
    </button>
  );
}

export function SaidLine({ said }: { said: Said }): ReactElement | null {
  return said === null ? null : (
    <p className="vf-vault-sheet__stop" role="alert">
      {said}
    </p>
  );
}

/** A note that lists: its lead, then its lines, the first shown and the rest behind Show. */
export interface SheetList {
  readonly lead: string;
  readonly lines: readonly string[];
}

export function ListNote({ list }: { list: SheetList }): ReactElement {
  const [shown, setShown] = useState(false);
  const [first, ...rest] = list.lines;
  return (
    <SheetNote lead={list.lead}>
      {first}
      {shown
        ? rest.map((line) => (
            <span key={line} className="vf-vault-sheet__note-more">
              {line}
            </span>
          ))
        : null}
      {rest.length === 0 || shown ? null : (
        <>
          {" "}
          <button type="button" className="vf-vault-sheet__link" onClick={() => setShown(true)}>
            Show
          </button>
        </>
      )}
    </SheetNote>
  );
}
