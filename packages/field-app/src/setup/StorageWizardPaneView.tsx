import type { VaultDrive, VaultDriveRef, VaultImportSummary } from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { type ReactElement, type ReactNode, type Ref, useEffect, useRef } from "react";
import {
  BackAction,
  primaryCls,
  quietCls,
  WizardHold,
  WizardPane,
  WizardStatus,
} from "../boot/onboarding/wizard-ui";
import { sizeWords } from "../format/bytes";
import { VaultPour } from "./storage-picture/VaultPour";
import { importFacts, LITTLE_ROOM_BYTES, ofWords, STORAGE_WORDS, THIS_MAC } from "./storage-words";
import "./storage-pane.css";

// The Storage step (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"). Controller-free, so the
// catalog mounts the shipping face over a fixture: the step — its picture, and two choices in a row, Choose the drive
// and Import an existing vault, with the room the drive needs under the first — and its two asides, each swapped into
// the body in place, whose one way back is the foot's Back, which returns to the step keeping the drive picked and
// gives the focus back to the card that opened it. A card whose door main does not offer is not drawn: with neither,
// the step is the picture on This Mac and Continue. The holds while a move or an import runs are `StorageHoldView`.

/** Which body stands in the step: the step itself, or one of its asides. */
export type StorageAside = "step" | "drives" | "import";

/** What went wrong, said under the choices in the attention ink with what is still true. */
export type StorageFailure =
  | { readonly kind: "move-failed" }
  | { readonly kind: "import-failed" }
  | {
      readonly kind: "refused";
      readonly action: "use" | "import";
      readonly reason: "not-empty" | "gone" | "busy";
    }
  | {
      readonly kind: "folder";
      readonly reason: "not-an-export" | "unreadable" | "newer" | "not-empty";
    };

export interface StoragePaneParts {
  /** main's drives; null where main lists none (no door, or its list refused): no Choose the drive card */
  readonly drives: readonly VaultDrive[] | null;
  /** the drive picked: the one the vault is on until another is picked */
  readonly picked: VaultDriveRef | null;
  /** main opens its own folder picker: the Import card is drawn */
  readonly canImport: boolean;
  /** the exported vault's folder, chosen and read */
  readonly choice: VaultImportSummary | null;
  readonly failure: StorageFailure | null;
  /** an act is on its way to main: no second one starts */
  readonly busy: boolean;
}

/** A drive as the step names it: the internal one is always This Mac. */
export function driveName(drive: VaultDrive): string {
  return drive.internal ? THIS_MAC : drive.name;
}

/** The failure's sentence; `vaultOn` names the drive the vault is still on. */
export function failureWords(failure: StorageFailure, vaultOn: string): string {
  switch (failure.kind) {
    case "move-failed":
      return STORAGE_WORDS.moveFailed(vaultOn);
    case "import-failed":
      return STORAGE_WORDS.importFailed;
    case "refused":
      if (failure.reason === "not-empty") return STORAGE_WORDS.notEmpty;
      if (failure.reason === "busy") return STORAGE_WORDS.busy;
      return failure.action === "use" ? STORAGE_WORDS.driveGone : STORAGE_WORDS.folderGone;
    case "folder":
      switch (failure.reason) {
        case "not-an-export":
          return STORAGE_WORDS.notAnExport;
        case "unreadable":
          return STORAGE_WORDS.unreadable;
        case "newer":
          return STORAGE_WORDS.newer;
        case "not-empty":
          return STORAGE_WORDS.notEmpty;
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
        back={<AsideBack onClose={onClose} />}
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
    const room = choice.bytes <= picked.free;
    return (
      <WizardPane
        eyebrow={STORAGE_WORDS.eyebrow}
        title={STORAGE_WORDS.importTitle}
        voice={STORAGE_WORDS.importVoice}
        later={STORAGE_WORDS.importLater}
        onSubmit={() => {
          if (room) onImport();
        }}
        back={<AsideBack onClose={onClose} />}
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
                {STORAGE_WORDS.importOn(choice.drive, sizeWords(choice.bytes))}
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
            {importFacts(choice).map((fact, index) => {
              const glyph = HAS_GLYPHS[index] ?? "folder";
              return (
                <li key={glyph}>
                  <span className="vf-storage-disc" data-size="28" aria-hidden="true">
                    <FieldGlyph name={glyph} size={14} />
                  </span>
                  <span>
                    {fact.map((part, at) =>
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
  const showsDrives = parts.drives !== null && picked !== null;
  const showsImport = parts.canImport && picked !== null;
  return (
    <WizardPane
      eyebrow={STORAGE_WORDS.eyebrow}
      title={STORAGE_WORDS.title}
      voice={STORAGE_WORDS.voice}
      later={STORAGE_WORDS.later}
      onSubmit={onContinue}
      back={<BackAction onBack={onBack} />}
      actions={
        <button type="submit" className={primaryCls} disabled={parts.busy}>
          {STORAGE_WORDS.continueOn}
        </button>
      }
    >
      <div className="vf-storage-step">
        <VaultPour drive={name} />
        {(showsDrives || showsImport || failure !== null) && (
          <div className="vf-storage-choices">
            {showsDrives && picked !== null && (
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
            )}
            {showsImport && (
              <ChoiceCard
                ref={importCard}
                title={STORAGE_WORDS.importVault}
                disabled={parts.busy}
                onPress={onOpenImport}
              >
                {STORAGE_WORDS.chooseFolder}
              </ChoiceCard>
            )}
            {showsDrives && lines !== null && (
              <p className="vf-storage-room" data-attention={little ? "" : undefined}>
                <b>{lines.lead}</b>
                <br />
                {lines.rest}
              </p>
            )}
            {failure !== null && (
              <p className="vf-storage-failure" role="alert">
                {failure}
              </p>
            )}
          </div>
        )}
      </div>
    </WizardPane>
  );
}

/** The import's four facts wear the set's glyph for each. */
const HAS_GLYPHS: readonly GlyphName[] = ["message", "package", "type-image", "folder"];

/** An aside's one way back: to the step. */
function AsideBack({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <button type="button" className={quietCls} aria-label={STORAGE_WORDS.back} onClick={onClose}>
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
      className="vf-storage-card"
      disabled={disabled}
      onClick={onPress}
    >
      <span className="vf-storage-card-title">{title}</span>
      <span className="vf-storage-card-value">{children}</span>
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
  return (
    <div className="vf-storage-drives" role="radiogroup" aria-label={STORAGE_WORDS.drivesTitle}>
      {drives.map((drive) => {
        const on = drive.ref === picked;
        const line =
          drive.refused !== undefined
            ? STORAGE_WORDS.refused[drive.refused]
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
            disabled={drive.refused !== undefined}
            className="vf-storage-drive"
            onClick={() => onPick(drive.ref)}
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
              <span className="vf-storage-bar" aria-hidden="true">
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
      <span className="vf-storage-bar" data-room="" aria-hidden="true">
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

/** The step's work under the glass's hold (a load, FG-L5): the logo and one line, the copy's bytes under it once it
 * counts them. No way out: a write has no cancel. `drive`: the move's destination, where the window knows it. */
export function StorageHoldView({
  action,
  drive,
  done,
  total,
}: {
  action: "use" | "import";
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
