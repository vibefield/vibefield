import { DeleteAllResult } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatBytes } from "../format/bytes";
import type { FieldHost } from "../host";
import "./delete-all-data.css";

// DELETE ALL DATA's sheet (2026-12-19; DESIGN.md §8 "Settings → Storage: Delete all data"). The last row of Storage
// opens it. It says what goes, each part with its size, offers the export first, and says what stays. Its one
// destructive press hands over to the system's own owner check, which this sheet never draws: Touch ID or the Mac's
// password. Once the removal has begun nothing here can stop it, and the sheet only says where the deletion stands
// until VibeField opens its welcome, or says that VibeField must be quit for it to finish.
//
// The view is controller-free (`DeleteAllDataSheetView`): the catalog mounts it on a fixture. The controller below
// holds main's door and nothing else: it sends an act by name, and who is deleted is main's own attachment.

/** One part's size in bytes. Null is "not measured", and is said so: never a zero. */
export interface DeleteAllSizes {
  readonly prefs: number | null;
  readonly vault: number | null;
  readonly cache: number | null;
}

/** Why a deletion did not begin. Each means nothing was deleted (`DeleteAllResult`'s `failed`). */
export type DeleteAllRefusal = "stop" | "drive" | "unread" | "refused" | "busy" | "switching";

export type DeleteAllStage =
  /** The question. `refusal`: the last press was refused, and why. */
  | { readonly step: "ask"; readonly refusal?: DeleteAllRefusal }
  /** The system's owner check is up, over this sheet. */
  | { readonly step: "confirm" }
  | { readonly step: "deleting"; readonly phase: "stopping" | "vault" | "rest" | "opening" }
  /** Main has said the deletion cannot finish while VibeField is open. Nothing more happens in this run. */
  | { readonly step: "quit" };

export const DELETE_ALL_WORDS = {
  steps: ["Delete", "Confirm", "Deleting"],
  title: "Delete all your VibeField data?",
  line: "Everything VibeField keeps for you goes from this Mac. It can't be undone.",
  parts: {
    prefs: ["App preferences", "Your settings and sign-ins, and the agents' own folders"],
    vault: ["Vault", "Your boards, sparks, History, apps and pages"],
    cache: ["Cache", ""],
  },
  total: "All of it",
  unmeasured: "Not measured",
  keep: "Want to keep your data?",
  exportFirst: "Export first…",
  cost: "Your shared links stop working. Your other computers keep their own copy, and other people on this Mac aren't touched. VibeField then opens its welcome, as on a new Mac.",
  stays:
    "Not deleted: what every person on this Mac shares (VibeField's own settings and logs, and what each app and page stored for itself), and what an agent keeps outside VibeField, such as its own folder and a sign-in it saved in your keychain. Anything else you keep in your vault's folder, outside VibeField's own folders, stays there.",
  oldCopy: "The old copy of your vault stays where it is.",
  linked:
    "This Mac stays listed among your devices in Tailscale, offline, until you remove it in Tailscale's admin console.",
  appsStay:
    "The apps installed from VibeField stay in Applications until they are moved to the Trash.",
  cancel: "Cancel",
  confirm: "Delete everything…",
  waiting: "Waiting for Touch ID or your Mac's password…",
  refusals: {
    stop: "VibeField couldn't stop your agents and close your vault, so nothing was deleted. Try again.",
    drive:
      "Your vault's drive isn't connected, so nothing was deleted. Connect it, then try again.",
    unread: "VibeField couldn't read your vault's drive, so nothing was deleted. Try again.",
    refused: "VibeField couldn't check your data, so nothing was deleted. Try again.",
    busy: "VibeField is busy with a vault or a drive, so nothing was deleted. Wait until it's done, then try again.",
    switching:
      "VibeField is switching people, so nothing was deleted. Wait until it's done, then try again.",
  },
  deleting: "Deleting your data…",
  deletingLine: "VibeField opens its welcome when it's done.",
  phases: {
    stopping: "Stopping your agents and closing your vault",
    vault: "Deleting your vault",
    rest: "Deleting App preferences and the cache",
    opening: "Opening the welcome",
  },
  noStop: "It can't be stopped now. Keep VibeField open until it's done.",
  quit: "Quit VibeField to finish deleting your data",
  quitLine:
    "VibeField couldn't finish while it is open. Quit it and open it again: it deletes the rest when it starts, then opens its welcome.",
  close: "Close",
} as const;

const PHASES = ["stopping", "vault", "rest", "opening"] as const;
const size = (bytes: number | null): string =>
  bytes === null ? DELETE_ALL_WORDS.unmeasured : formatBytes(bytes);

/** What an export would be, said with its size when it is known. */
function exportWords(bytes: number | null): string {
  return bytes === null
    ? "Export it first: a copy of your vault's folder that VibeField opens on any computer."
    : `Export it first: a copy of your vault's folder, about ${formatBytes(bytes)}, that VibeField opens on any computer.`;
}

export function DeleteAllDataSheetView({
  sizes,
  exportBytes,
  oldCopy,
  linked,
  appsStay,
  stage,
  onCancel,
  onExport,
  onDelete,
}: {
  sizes: DeleteAllSizes;
  /** About how large an export would be; null when it is not known, and the sentence then names no size. */
  exportBytes: number | null;
  /** A move or an import of the vault left an old copy behind. It is not deleted, and the sheet says so. */
  oldCopy: boolean;
  /** This Mac is connected to the person's devices. A deletion cannot sign it out there (nothing of the person's is
   * running by the time it is committed), so the Mac stays listed, and the sheet says so. */
  linked: boolean;
  /** The person has apps installed from VibeField that this run cannot move to the Trash (main's `status` says so).
   * Where it can, they go to the Trash with the rest, and the sheet says nothing of them. */
  appsStay: boolean;
  stage: DeleteAllStage;
  /** Cancel, and Close once main has said VibeField must be quit: the sheet goes, and nothing else is asked. */
  onCancel: () => void;
  /** Export first… Absent where no export can be opened from here, and the link is then not drawn. */
  onExport?: () => void;
  onDelete: () => void;
}): ReactElement {
  const words = DELETE_ALL_WORDS;
  const titleId = useId();
  const at = stage.step === "ask" ? 0 : stage.step === "confirm" ? 1 : 2;
  if (stage.step === "quit") {
    return (
      <div className="vf-delall-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{words.quit}</h2>
        <p className="vf-delall-line">{words.quitLine}</p>
        <div className="vf-delall-steps" aria-hidden>
          {words.steps.map((name) => (
            <span key={name} data-on="" />
          ))}
        </div>
        <div className="vf-delall-foot">
          <UiButton onClick={onCancel}>{words.close}</UiButton>
        </div>
      </div>
    );
  }
  const measured = [sizes.prefs, sizes.vault, sizes.cache];
  const total = measured.every((bytes) => bytes !== null)
    ? measured.reduce<number>((sum, bytes) => sum + (bytes ?? 0), 0)
    : null;
  const rail = (
    <>
      <div className="vf-delall-steps" aria-hidden>
        {words.steps.map((name, index) => (
          <span key={name} data-on={index <= at ? "" : undefined} />
        ))}
      </div>
      <ol className="vf-delall-stepnames">
        {words.steps.map((name, index) => (
          <li key={name} aria-current={index === at ? "step" : undefined}>
            {name}
          </li>
        ))}
      </ol>
    </>
  );
  if (stage.step === "deleting") {
    const now = PHASES.indexOf(stage.phase);
    return (
      <div className="vf-delall-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{words.deleting}</h2>
        <p className="vf-delall-line">{words.deletingLine}</p>
        {rail}
        {/* No figure stands here: nothing measures a removal while it runs, and a bar that guessed would lie. */}
        <div className="vf-delall-progress" role="progressbar" aria-label={words.deleting} />
        <ol className="vf-delall-phases">
          {PHASES.map((phase, index) => (
            <li
              key={phase}
              data-state={index < now ? "done" : index === now ? "now" : "next"}
              aria-current={index === now ? "step" : undefined}
            >
              {index < now ? <FieldGlyph name="check" size={14} /> : <i aria-hidden />}
              {words.phases[phase]}
            </li>
          ))}
        </ol>
        {/* While the first line stands nothing is deleted yet, and a refusal still hands the person back whole. */}
        {stage.phase !== "stopping" && (
          <p className="vf-delall-foot vf-delall-nostop" role="status">
            {words.noStop}
          </p>
        )}
      </div>
    );
  }
  const asking = stage.step === "confirm";
  const refusal = stage.step === "ask" ? stage.refusal : undefined;
  return (
    <div className="vf-delall-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <h2 id={titleId}>{words.title}</h2>
      <p className="vf-delall-line">{words.line}</p>
      {rail}
      <dl className="vf-delall-parts">
        {(["prefs", "vault", "cache"] as const).map((part) => (
          <div key={part} data-part={part}>
            <i aria-hidden />
            <dt>
              <strong>{words.parts[part][0]}</strong>
              {words.parts[part][1] !== "" && <span>{words.parts[part][1]}</span>}
            </dt>
            <dd>{size(sizes[part])}</dd>
          </div>
        ))}
        <div data-part="total">
          <i aria-hidden />
          <dt>
            <strong>{words.total}</strong>
          </dt>
          <dd>{size(total)}</dd>
        </div>
      </dl>
      <p className="vf-delall-keep">
        <b>{words.keep}</b> {exportWords(exportBytes)}{" "}
        {onExport !== undefined && (
          <button type="button" className="vf-delall-link" disabled={asking} onClick={onExport}>
            {words.exportFirst}
          </button>
        )}
      </p>
      <p className="vf-delall-cost">{words.cost}</p>
      <p className="vf-delall-stays">
        {words.stays}
        {oldCopy && ` ${words.oldCopy}`}
        {linked && ` ${words.linked}`}
        {appsStay && ` ${words.appsStay}`}
      </p>
      {refusal !== undefined && (
        <p className="vf-delall-refusal" role="alert">
          {words.refusals[refusal]}
        </p>
      )}
      <div className="vf-delall-foot">
        {asking && (
          <span className="vf-delall-waiting" role="status">
            {words.waiting}
          </span>
        )}
        <UiButton disabled={asking} onClick={onCancel}>
          {words.cancel}
        </UiButton>
        <button type="button" className="vf-delall-confirm" disabled={asking} onClick={onDelete}>
          {words.confirm}
        </button>
      </div>
    </div>
  );
}

const stageOf = (result: DeleteAllResult | null, refusal?: DeleteAllRefusal): DeleteAllStage => {
  if (result?.state === "running")
    return result.phase === "confirming"
      ? { step: "confirm" }
      : { step: "deleting", phase: result.phase };
  // Main reloads this window into the welcome right after it answers `finished`: the last phase stands until then.
  // Where it could not open the welcome, nothing more happens in this run, and the sheet says so.
  if (result?.state === "finished")
    return result.opened ? { step: "deleting", phase: "opening" } : { step: "quit" };
  return refusal === undefined ? { step: "ask" } : { step: "ask", refusal };
};

/** The sheet over the app, on main's door. It closes on Cancel and Escape only while nothing has been asked of the
 * system; once the deletion runs there is nothing to close, unless main says it cannot finish while VibeField is
 * open, and then Close and Escape let it go. */
export function DeleteAllDataSheet({
  door,
  sizes,
  exportBytes,
  oldCopy,
  linked,
  onClose,
  onExport,
}: {
  door: NonNullable<FieldHost["deleteAllData"]>;
  sizes: DeleteAllSizes;
  exportBytes: number | null;
  oldCopy: boolean;
  linked: boolean;
  /** The sheet goes. Asked by Cancel and Escape while nothing has been asked of the system, and by Close once main
   * has said VibeField must be quit. */
  onClose: () => void;
  onExport?: () => void;
}): ReactElement {
  const [result, setResult] = useState<DeleteAllResult | null>(null);
  const [refusal, setRefusal] = useState<DeleteAllRefusal | undefined>(undefined);
  // What main said when the sheet first asked where things stand: whether apps installed from VibeField stay.
  const [appsStay, setAppsStay] = useState(false);
  const running = result?.state === "running";
  const initial = result === null;
  const generation = useRef(0);
  const pressed = useRef(false);
  // A deletion main already runs is followed from wherever this sheet opens, and each phase is read as main has it.
  useEffect(() => {
    const seq = ++generation.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const status = await door({ action: "status" })
        .then((value) => DeleteAllResult.parse(value))
        .catch(() => null);
      if (seq !== generation.current || status === null) return;
      if (status.state === "idle") setAppsStay(status.appsStay === true);
      if (status.state === "running") {
        setResult(status);
        timer = setTimeout(poll, 600);
      } else if (pressed.current) {
        // This sheet's own press has not been answered yet: main's answer to it is what ends the following.
        timer = setTimeout(poll, 600);
      } else if (running) {
        // A run this sheet only followed has ended: main says how in a window of its own.
        setResult(status);
      }
    };
    if (initial || running) void poll();
    return () => {
      generation.current += 1;
      clearTimeout(timer);
    };
  }, [door, initial, running]);

  const start = async () => {
    if (pressed.current || running) return;
    pressed.current = true;
    setRefusal(undefined);
    setResult({ state: "running", phase: "confirming" });
    try {
      const answer = DeleteAllResult.parse(await door({ action: "delete" }));
      setResult(answer);
      if (answer.state === "failed") setRefusal(answer.reason);
      if (answer.state === "unavailable") setRefusal("refused");
    } catch {
      setResult({ state: "idle" });
      setRefusal("refused");
    } finally {
      pressed.current = false;
    }
  };

  const stage = stageOf(result, refusal);
  const closable = stage.step === "ask" || stage.step === "quit";
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheet.current?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const host = sheet.current;
      if (host === null) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (closable) onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const stops = Array.from(host.querySelectorAll<HTMLElement>("button:not([disabled])"));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === host)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closable, onClose]);

  return createPortal(
    <div className="vf-delall" ref={sheet} tabIndex={-1}>
      <DeleteAllDataSheetView
        sizes={sizes}
        exportBytes={exportBytes}
        oldCopy={oldCopy}
        linked={linked}
        appsStay={appsStay}
        stage={stage}
        onCancel={onClose}
        {...(onExport !== undefined ? { onExport } : {})}
        onDelete={() => void start()}
      />
    </div>,
    document.body,
  );
}
