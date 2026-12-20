import type {
  VaultCause,
  VaultDrive,
  VaultDriveRef,
  VaultFailReason,
  VaultImportRefusal,
  VaultImportSummary,
} from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  BackAction,
  primaryCls,
  quietCls,
  WizardHold,
  WizardPane,
  WizardStatus,
} from "../boot/onboarding/wizard-ui";
import { sizeWords } from "../format/bytes";
import { causeWords, failedWords } from "../panels/vault-sheets/vault-sheet-readings";
import { FINISH_RUNS, NOT_PAUSED, NOT_RESTARTED } from "../panels/vault-sheets/vault-sheet-words";
import { VaultPour } from "./storage-picture/VaultPour";
import {
  type ImportFact,
  importFacts,
  LITTLE_ROOM_BYTES,
  ofWords,
  STORAGE_WORDS,
  THIS_MAC,
} from "./storage-words";
import "./storage-pane.css";

// The Storage step (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"). Controller-free, so the
// catalog mounts the shipping face over a fixture: the step — its picture, and two choices in a row, Choose the drive
// and Import an existing vault, with the room the drive needs under the first — and its two asides, each swapped into
// the body in place, whose one way back is the foot's Back, which returns to the step keeping the drive picked and
// gives the focus back to the card that opened it. Where main lists no drives, neither card is drawn: the step is the
// picture on This Mac and Continue. The holds while a move or an import runs are `StorageHoldView`.

/** Which body stands in the step: the step itself, or one of its asides. */
export type StorageAside = "step" | "drives" | "import";

/** What went wrong, said under the choices in the attention ink with what is still true where main knows it: a move
 * or an import that failed (main's reason, what it failed on first where its services didn't start again after it, the
 * copy's own cause where it gave one, and a move's destination), a folder main would not import, one it could not
 * check, or a main that cannot move or import now. */
export type StorageFailure =
  | {
      readonly kind: "move" | "import";
      readonly reason?: VaultFailReason | undefined;
      readonly first?: Exclude<VaultFailReason, "restart"> | undefined;
      readonly cause?: VaultCause | undefined;
      /** with the cause `writing`: the person's file that kept changing, by its name */
      readonly file?: string | undefined;
      readonly to?: string | null | undefined;
    }
  | { readonly kind: "folder"; readonly reason: VaultImportRefusal }
  | { readonly kind: "unchecked" }
  | { readonly kind: "unavailable"; readonly action: "move" | "import" };

/** The setup files an import could not put in place on this Mac, as main names them: how many, and the first by name. */
export interface StorageLeftOut {
  readonly total: number;
  readonly items: readonly string[];
}

export interface StoragePaneParts {
  /** main's drives; null where main lists none (no door, or a main that does not answer it): no card */
  readonly drives: readonly VaultDrive[] | null;
  /** the drive picked: the one the vault is on until another is picked */
  readonly picked: VaultDriveRef | null;
  /** the exported vault's folder, chosen and read */
  readonly choice: VaultImportSummary | null;
  readonly failure: StorageFailure | null;
  /** an act is on its way to main: no second one starts, and no Back is live */
  readonly busy: boolean;
  /** main found too little room for the import on the drive picked: its room line in the attention ink, Import off */
  readonly short?: boolean;
  /** the work was done though the services did not come back: no card offers it again */
  readonly done?: boolean;
  /** main is asked to start the services again */
  readonly retrying?: boolean;
  /** main keeps the outcome the step shows and the step has not dismissed it: Back waits, since a step come back to
   * would know nothing of it */
  readonly held?: boolean;
  /** an import done that left setup files out: the step names them before it goes on */
  readonly leftOut?: StorageLeftOut | null;
}

/** A drive as the step names it: the internal one is always This Mac. */
export function driveName(drive: VaultDrive): string {
  return drive.internal ? THIS_MAC : drive.name;
}

/** The causes whose sentences name VibeField's own words, which a new person moving the vault never meets. */
const OWN_WORDS: ReadonlySet<VaultCause> = new Set(["clearing", "history"]);

/** The failure's sentence; `vaultOn` names the drive the vault is still on. Where the services did not come back
 * (`restart`), the vault's sheets' one sentence for it, after what the work itself had stopped on where main names it.
 * A cause main names is said in the vault's sheets' sentence for it (one event, one way), after what failed and what
 * is still true, but for a move the causes whose sentences name VibeField's own words; a move that found too little
 * room says the room; where main could not tell whether the work was done (`operation`), nothing is said to be still
 * as it was; any other reason says what failed and what is still true, and a refusal at the pause says why after it,
 * in the vault's sheets' words, so a second press has something to act on. */
export function failureWords(failure: StorageFailure, vaultOn: string): string {
  // a folder refused when it is chosen: the vault's sheets' sentence for the same fact, but a folder that is not all
  // there or not this account's to read, which is no fact of a copy's (2026-12-19)
  if (failure.kind === "folder")
    return failure.reason === "unreadable"
      ? STORAGE_WORDS.folderUnreadable
      : causeWords(failure.reason);
  if (failure.kind === "unchecked") return STORAGE_WORDS.unchecked;
  if (failure.kind === "unavailable")
    return failure.action === "move"
      ? STORAGE_WORDS.moveUnavailable
      : STORAGE_WORDS.importUnavailable;
  if (failure.reason === "restart") {
    // one event, one sentence: the vault's sheets' own, with Try again beside it
    if (failure.first === undefined) return NOT_RESTARTED;
    return `${failureWords({ ...failure, reason: failure.first }, vaultOn)} ${NOT_RESTARTED}`;
  }
  const moving = failure.kind === "move";
  const { cause } = failure;
  if (cause !== undefined && !(moving && OWN_WORDS.has(cause))) {
    const reason = failure.reason ?? "operation";
    const failed = !moving
      ? STORAGE_WORDS.importFailed
      : reason === "operation"
        ? STORAGE_WORDS.moveStopped
        : STORAGE_WORDS.moveFailed(vaultOn);
    const said = failedWords({
      state: "failed",
      reason,
      cause,
      ...(failure.file === undefined ? {} : { file: failure.file }),
    });
    return `${failed} ${said}`;
  }
  switch (failure.reason) {
    case "operation":
      return moving ? STORAGE_WORDS.moveUnsure : STORAGE_WORDS.importUnsure;
    case "space":
      return moving
        ? STORAGE_WORDS.noRoom(failure.to ?? null, vaultOn)
        : STORAGE_WORDS.importFailed;
    default: {
      const failed = moving ? STORAGE_WORDS.moveFailed(vaultOn) : STORAGE_WORDS.importFailed;
      const why =
        failure.reason === "sessions"
          ? FINISH_RUNS
          : failure.reason === "pause"
            ? NOT_PAUSED
            : null;
      return why === null ? failed : `${failed} ${why}`;
    }
  }
}

const pickedDrive = (parts: StoragePaneParts): VaultDrive | null =>
  parts.drives?.find((drive) => drive.ref === parts.picked) ?? null;

export function StorageWizardPaneView({
  aside,
  parts,
  onPick,
  onOpenDrives,
  onOpenImport,
  onChooseAnother,
  onClose,
  onContinue,
  onImport,
  onBack,
  onRetry,
}: {
  aside: StorageAside;
  parts: StoragePaneParts;
  onPick: (drive: VaultDriveRef) => void;
  onOpenDrives: () => void;
  /** Import an existing vault: main's own folder picker opens */
  onOpenImport: () => void;
  onChooseAnother: () => void;
  /** an aside's Back: the step again, the drive picked kept */
  onClose: () => void;
  onContinue: () => void;
  onImport: () => void;
  onBack?: (() => void) | undefined;
  /** where the services did not come back: main starts them for the person (absent without that door) */
  onRetry?: (() => void) | undefined;
}): ReactElement {
  const drivesCard = useRef<HTMLButtonElement>(null);
  const importCard = useRef<HTMLButtonElement>(null);
  const was = useRef(aside);
  useEffect(() => {
    if (was.current === aside) return;
    const from = was.current;
    was.current = aside;
    if (aside === "step") (from === "drives" ? drivesCard : importCard).current?.focus();
  }, [aside]);

  const picked = pickedDrive(parts);
  const vaultOn = parts.drives?.find((drive) => drive.vault);
  // the services did not come back: Try again stands beside the line
  const failed = parts.failure;
  const restarting =
    failed !== null &&
    (failed.kind === "move" || failed.kind === "import") &&
    failed.reason === "restart";
  const failure =
    parts.failure === null
      ? null
      : failureWords(parts.failure, vaultOn === undefined ? THIS_MAC : driveName(vaultOn));

  if (aside === "drives" && parts.drives !== null) {
    return (
      <WizardPane
        eyebrow={STORAGE_WORDS.eyebrow}
        title={STORAGE_WORDS.drivesTitle}
        voice={STORAGE_WORDS.drivesVoice}
        later={STORAGE_WORDS.later}
        onSubmit={onContinue}
        back={<AsideBack onClose={onClose} busy={parts.busy} />}
        actions={
          <button type="submit" className={primaryCls} disabled={parts.busy}>
            {STORAGE_WORDS.continueOn}
          </button>
        }
      >
        <DriveRows drives={parts.drives} picked={parts.picked} onPick={onPick} />
      </WizardPane>
    );
  }

  if (aside === "import" && parts.choice !== null && picked !== null) {
    const choice = parts.choice;
    const room = choice.bytes <= picked.free && parts.short !== true;
    return (
      <WizardPane
        eyebrow={STORAGE_WORDS.eyebrow}
        title={STORAGE_WORDS.importTitle}
        voice={STORAGE_WORDS.importVoice}
        later={STORAGE_WORDS.importLater}
        onSubmit={() => {
          if (room) onImport();
        }}
        back={<AsideBack onClose={onClose} busy={parts.busy} />}
        actions={
          <button type="submit" className={primaryCls} disabled={!room || parts.busy}>
            {STORAGE_WORDS.importAct}
          </button>
        }
      >
        <div className="vf-storage-import">
          <div className="vf-storage-folder">
            <span className="vf-storage-disc" data-size="36" aria-hidden="true">
              <FieldGlyph name="folder" size={18} />
            </span>
            <span className="vf-storage-folder-text">
              <span className="vf-storage-name">{choice.name}</span>
              <span className="vf-storage-fact">
                {STORAGE_WORDS.importOn(choice.drive, sizeWords(choice.folderBytes))}
              </span>
            </span>
            <button
              type="button"
              className={`${quietCls} vf-storage-small`}
              disabled={parts.busy}
              onClick={onChooseAnother}
            >
              {STORAGE_WORDS.chooseAnother}
            </button>
          </div>
          <ul className="vf-storage-has">
            {importFacts(choice.counts).map((fact) => {
              return (
                <li key={fact.kind}>
                  <span className="vf-storage-disc" data-size="28" aria-hidden="true">
                    <FieldGlyph name={HAS_GLYPHS[fact.kind]} size={14} />
                  </span>
                  <span>
                    {fact.parts.map((part, at) =>
                      typeof part === "number" ? (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a fact's parts are fixed in place
                        <b key={at}>{part.toLocaleString("en-US")}</b>
                      ) : (
                        part
                      ),
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <RoomLine drive={picked} bytes={choice.bytes} room={room} />
        </div>
      </WizardPane>
    );
  }

  const name = picked === null ? THIS_MAC : driveName(picked);
  const little = picked !== null && picked.free < LITTLE_ROOM_BYTES;
  const lines =
    picked === null
      ? null
      : little
        ? STORAGE_WORDS.roomLittle
        : picked.internal
          ? STORAGE_WORDS.roomOk
          : STORAGE_WORDS.roomOutside;
  return (
    <WizardPane
      eyebrow={STORAGE_WORDS.eyebrow}
      title={STORAGE_WORDS.title}
      voice={STORAGE_WORDS.voice}
      later={STORAGE_WORDS.later}
      onSubmit={onContinue}
      back={<BackAction onBack={onBack} disabled={parts.busy || parts.held === true} />}
      actions={
        <button type="submit" className={primaryCls} disabled={parts.busy}>
          {STORAGE_WORDS.continueOn}
        </button>
      }
    >
      <div className="vf-storage-step">
        <VaultPour drive={name} />
        {/* a drive is picked only from main's list: no list, no cards */}
        {(picked !== null || failure !== null || parts.leftOut != null) && (
          <div className="vf-storage-choices">
            {picked !== null && parts.done !== true && (
              <>
                <ChoiceCard
                  ref={drivesCard}
                  title={STORAGE_WORDS.chooseDrive}
                  disabled={parts.busy}
                  onPress={onOpenDrives}
                >
                  {name} ·{" "}
                  <span data-attention={little ? "" : undefined}>
                    {STORAGE_WORDS.free(sizeWords(picked.free))}
                  </span>
                </ChoiceCard>
                <ChoiceCard
                  ref={importCard}
                  title={STORAGE_WORDS.importVault}
                  disabled={parts.busy}
                  onPress={onOpenImport}
                >
                  {STORAGE_WORDS.chooseFolder}
                </ChoiceCard>
                {lines !== null && (
                  <p className="vf-storage-room" data-attention={little ? "" : undefined}>
                    <b>{lines.lead}</b>
                    <br />
                    {lines.rest}
                  </p>
                )}
              </>
            )}
            {parts.leftOut != null && <LeftOutNote leftOut={parts.leftOut} />}
            {failure !== null && (
              <div className="vf-storage-failure-row">
                <p className="vf-storage-failure" role="alert">
                  {failure}
                </p>
                {restarting && onRetry !== undefined && (
                  <button
                    type="button"
                    className={`${quietCls} vf-storage-small`}
                    disabled={parts.retrying === true || parts.busy}
                    onClick={onRetry}
                  >
                    {STORAGE_WORDS.tryAgain}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </WizardPane>
  );
}

/** What an import left out, in the form the vault's sheets say what an export left out: how many, then each by its
 * name, the first shown and the rest behind Show, then where they stay. */
function LeftOutNote({ leftOut }: { leftOut: StorageLeftOut }): ReactElement {
  const [shown, setShown] = useState(false);
  const [first, ...rest] = [
    ...leftOut.items,
    ...(leftOut.total > leftOut.items.length
      ? [STORAGE_WORDS.more(leftOut.total - leftOut.items.length)]
      : []),
  ];
  return (
    <div className="vf-storage-left">
      <p>
        <b>{STORAGE_WORDS.leftOut(leftOut.total)}</b>
      </p>
      {first !== undefined && <p>{first}</p>}
      {shown && rest.map((line) => <p key={line}>{line}</p>)}
      {!shown && rest.length > 0 && (
        <button
          type="button"
          className={`${quietCls} vf-storage-small`}
          onClick={() => setShown(true)}
        >
          {STORAGE_WORDS.show}
        </button>
      )}
      <p>{STORAGE_WORDS.leftOutStays(leftOut.total)}</p>
    </div>
  );
}

/** The import's four facts wear the set's glyph for each. */
const HAS_GLYPHS: Readonly<Record<ImportFact["kind"], GlyphName>> = {
  conversations: "message",
  apps: "package",
  boards: "type-image",
  appData: "folder",
};

/** An aside's one way back: to the step. */
function AsideBack({ onClose, busy }: { onClose: () => void; busy: boolean }): ReactElement {
  return (
    <button
      type="button"
      className={quietCls}
      aria-label={STORAGE_WORDS.back}
      disabled={busy}
      onClick={onClose}
    >
      Back
    </button>
  );
}

function ChoiceCard({
  ref,
  title,
  disabled,
  onPress,
  children,
}: {
  ref: Ref<HTMLButtonElement>;
  title: string;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button
      ref={ref}
      type="button"
      className="vf-storage-choice"
      disabled={disabled}
      onClick={onPress}
    >
      <span className="vf-storage-choice-title">{title}</span>
      <span className="vf-storage-choice-value">{children}</span>
      <FieldGlyph name="chevron" size={14} />
    </button>
  );
}

/** The drives, a choice of one: each with its room, a bar of how full it is, and a line only where one is needed. */
function DriveRows({
  drives,
  picked,
  onPick,
}: {
  drives: readonly VaultDrive[];
  picked: VaultDriveRef | null;
  onPick: (drive: VaultDriveRef) => void;
}): ReactElement {
  const group = useRef<HTMLDivElement>(null);
  // one Tab stop: the row picked, else the first
  const stop = drives.some((drive) => drive.ref === picked) ? picked : (drives[0]?.ref ?? null);
  /** The arrow keys move along the rows, round at the ends, and pick each that can hold a vault; one that can't takes
   * the focus, so its reason is read, and is never picked. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? -1
          : 0;
    if (step === 0 || drives.length === 0) return;
    event.preventDefault();
    const rows = Array.from(
      group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
    );
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = (Math.max(at, 0) + step + drives.length) % drives.length;
    const drive = drives[next];
    rows[next]?.focus();
    if (drive !== undefined && drive.refused === undefined) onPick(drive.ref);
  };
  return (
    <div
      ref={group}
      className="vf-storage-drives"
      role="radiogroup"
      aria-label={STORAGE_WORDS.drivesTitle}
      onKeyDown={onKeyDown}
    >
      {drives.map((drive) => {
        const on = drive.ref === picked;
        const why = drive.refused;
        const refused = why !== undefined;
        const line = refused
          ? STORAGE_WORDS.refused[why]
          : on && !drive.internal
            ? STORAGE_WORDS.keepConnected
            : null;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a drawn row that is a radio to assistive tech; a native input would bring its own dot
          <button
            key={drive.ref}
            type="button"
            role="radio"
            aria-checked={on}
            aria-disabled={refused || undefined}
            tabIndex={drive.ref === stop ? 0 : -1}
            className="vf-storage-drive"
            onClick={() => {
              if (!refused) onPick(drive.ref);
            }}
          >
            <span className="vf-storage-tick" aria-hidden="true">
              {on && <FieldGlyph name="check" size={13} />}
            </span>
            <span className="vf-storage-drive-text">
              <span className="vf-storage-drive-line">
                <span className="vf-storage-name">
                  {driveName(drive)}
                  {!drive.internal && (
                    <span className="vf-storage-external">{STORAGE_WORDS.external}</span>
                  )}
                </span>
                <span className="vf-storage-fact">{STORAGE_WORDS.free(sizeWords(drive.free))}</span>
              </span>
              <span className="vf-storage-room-bar" aria-hidden="true">
                <span style={{ width: share(drive.total - drive.free, drive.total) }} />
              </span>
              {line !== null && <span className="vf-storage-why">{line}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Where the import goes, drawn: the drive's room in use, and the vault's share of it — what the copy takes — in the
 * vault's one colour; with too little room, the copy fills what is free and the line says it in the attention ink. */
function RoomLine({
  drive,
  bytes,
  room,
}: {
  drive: VaultDrive;
  bytes: number;
  room: boolean;
}): ReactElement {
  return (
    <div className="vf-storage-room-line" data-attention={room ? undefined : ""}>
      <span className="vf-storage-drive-line">
        <span className="vf-storage-name">{STORAGE_WORDS.roomOn(driveName(drive))}</span>
        <span className="vf-storage-fact">
          {STORAGE_WORDS.takes(sizeWords(bytes), sizeWords(drive.free))}
        </span>
      </span>
      <span className="vf-storage-room-bar" data-room="" aria-hidden="true">
        <span style={{ width: share(drive.total - drive.free, drive.total) }} />
        <span data-vault="" style={{ width: share(Math.min(bytes, drive.free), drive.total) }} />
      </span>
    </div>
  );
}

/** A part of a whole as a bar's width. */
function share(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  return `${(Math.max(0, Math.min(part, whole)) / whole) * 100}%`;
}

/** The step's work under the glass's hold (a load, FG-L5): the logo and one line, saying what is being done, and the
 * copy's bytes under it while it copies (`done`, `total`: given for the copying step alone). No way out: setup asks
 * for no cancel. `drive`: the move's destination, where the window knows it. */
export function StorageHoldView({
  action,
  drive,
  done,
  total,
}: {
  action: "move" | "import";
  drive: string | null;
  done?: number | undefined;
  total?: number | undefined;
}): ReactElement {
  const line =
    action === "import"
      ? STORAGE_WORDS.bringingIn
      : drive === null
        ? STORAGE_WORDS.movingThere
        : STORAGE_WORDS.moving(drive);
  return (
    <WizardHold face={action === "import" ? "storage:importing" : "storage:moving"}>
      <WizardStatus
        line={line}
        sub={done !== undefined && total !== undefined && total > 0 ? ofWords(done, total) : ""}
      />
    </WizardHold>
  );
}
