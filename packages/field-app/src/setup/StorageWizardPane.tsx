import type {
  VaultDrive,
  VaultDriveRef,
  VaultImportSummary,
  VaultRequest,
  VaultResult,
} from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { OnboardingDerivingPaneView } from "../boot/onboarding/views/welcome";
import { getHost } from "../host";
import { answerSetupStep } from "./ledger";
import {
  driveName,
  type StorageAside,
  type StorageFailure,
  StorageHoldView,
  type StorageLeftOut,
  StorageWizardPaneView,
} from "./StorageWizardPaneView";
import { type StorageOperation, storageOperation } from "./storage-work";

// The Storage step on the Setup Assistant's glass (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage
// step"): where a new person's data will live. The vault is made on This Mac before setup opens, so Continue on the
// drive it is on records the step and goes on (AO-L3: it always works). The step speaks main's one vault door
// (`vaultMaintenance`, the same door Settings → Storage speaks): `drives` lists where a vault could live, `move` takes
// the near-empty vault to the drive picked, `choose-import` opens main's own folder picker and reads the export chosen,
// and `import` replaces the vault with it. Main alone decides whether a move or an import may run without its own
// question, and says why when it won't. Where main lists no drives, no card is drawn: the step is This Mac and Continue.
//
// Main's list is asked when the step opens, once main has said where its work stands, and again once a move or an
// import has ended without being done: main voids every ref it gave when an operation ends, so a second press would
// be refused. One list at a time: main keeps the list whose read finished last, so two asked at once could leave the
// step holding the one main voided. The drive picked stays picked by its name and kind where the new list holds it.
// Whether the vault stays is the drive's to say, never a ref's: main mints new refs at every list, so Continue moves
// the vault only to a drive of the list it holds that the vault is not on. Main answers a move or an import only once
// it has ended, so the press itself holds and asks `status` where the work stands from then on.
//
// A move or an import restarts this person's services, and main makes the window again: nothing of the work is the
// window's to remember. Main keeps how the last operation ended until it is told `dismiss`. A wizard entered here
// (`resumed`) first reads `status` under the read before the first pane — the work still running (its hold again), or
// how it ended (finished: the step is recorded, with its imported mark after an import, then dismissed, and setup goes
// on; failed: the step, with what went wrong, dismissed once said). A window that walked here acts only on the work it
// started: an outcome kept from before is not its own. Where the services did not come back (a move or an import that
// finished with `restarted` false, or failed on `restart`, after what it failed on first where main names that), the
// step says the vault's sheets' sentence, writes nothing and dismisses nothing: main keeps the outcome until they
// start. Try again beside it is the status line's act (`replaceRenderer("field-service")`); once main has started them
// the step reads main's outcome again and says it, and what it says then is left with main for the window main makes
// again for the new services (Continue dismisses it where none is made). Continue records what was done either way,
// and after work that stopped it records the step as answered: while the line is the services', the drive still
// picked asks no second move.
// An import that could not put some setup files in place on this Mac (main names them) holds the same way, naming them
// before Continue records it; one that placed every file goes on at once.

/** How the step ended: the vault stays where it was made, it was moved to another drive, or a vault was brought in. */
export type StoragePaneEnd = "answered" | "moved" | "imported";

/** How often a running move or import is asked where it stands (Settings → Storage's own cadence). */
export const STORAGE_POLL_MS = 900;

/** How long a wizard entered here holds on its read of main's status before it shows the step: the wizard's own
 * bounded beat (W6). An answer that lands later is still read. */
export const STORAGE_READ_MS = 1_200;

/** The work under the hold: what runs, where a move goes where this window knows it, and the copy's bytes while it
 * copies (the door counts each step's own bytes; only the copy's are said). */
interface StorageWork {
  readonly action: StorageOperation;
  readonly drive: string | null;
  readonly done?: number | undefined;
  readonly total?: number | undefined;
}

/** One request of main's door; with no door, main answers nothing. */
function askDoor(
  door: ((request: VaultRequest) => Promise<VaultResult>) | undefined,
  request: VaultRequest,
): Promise<VaultResult> {
  return door === undefined ? Promise.resolve({ state: "unavailable" }) : door(request);
}

const ENDS: Readonly<Record<StorageOperation, StoragePaneEnd>> = {
  move: "moved",
  import: "imported",
};

export function StorageWizardPane({
  onDone,
  onBack,
  resumed = false,
}: {
  onDone: (end: StoragePaneEnd) => void;
  onBack?: (() => void) | undefined;
  /** the wizard entered here (W6): a move or an import may have just ended */
  resumed?: boolean;
}): ReactElement {
  const client = useFielddClient();
  const door = getHost().vaultMaintenance;
  const [drives, setDrives] = useState<readonly VaultDrive[] | null>(null);
  /** the drive the person picked; null while the vault's own stands */
  const [chosen, setChosen] = useState<VaultDriveRef | null>(null);
  const [aside, setAside] = useState<StorageAside>("step");
  const [choice, setChoice] = useState<VaultImportSummary | null>(null);
  const [failure, setFailure] = useState<StorageFailure | null>(null);
  /** main found too little room for the import on the drive picked */
  const [short, setShort] = useState(false);
  const [work, setWork] = useState<StorageWork | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(resumed && door !== undefined);
  /** the work was done though the services did not come back: Continue records it */
  const [landed, setLanded] = useState<StoragePaneEnd | null>(null);
  /** main is starting the services again */
  const [retrying, setRetrying] = useState(false);
  /** main keeps the outcome the step shows, and the step has not dismissed it */
  const [held, setHeld] = useState(false);
  /** the setup files an import done could not put in place on this Mac: named before the step goes on */
  const [leftOut, setLeftOut] = useState<StorageLeftOut | null>(null);
  const ended = useRef(false);
  const mounted = useRef(true);
  /** an outcome main keeps is this window's to act on: entered here, or the work this window started */
  const owns = useRef(resumed);
  /** an operation this window asked for has not answered yet: an idle read is main not yet at work */
  const pending = useRef(false);
  /** the move's destination, as this window named it */
  const destination = useRef<string | null>(null);
  /** the last list of main's drives asked for: an earlier one's refs are void once a later one is made */
  const listing = useRef(0);
  // a parent's render hands a new onDone: the step's reads never run again for it
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Main's drives again, once an operation has ended without being done (main voids the refs it gave): the drive picked
   * stays picked by its name and kind, where the new list holds it. */
  const listDrives = (): void => {
    if (door === undefined) return;
    const before = drives;
    const mine = ++listing.current;
    askDoor(door, { action: "drives" }).then(
      (answer) => {
        if (!mounted.current || mine !== listing.current || answer.state !== "drives") return;
        setDrives(answer.drives);
        setChosen((picked) => {
          const was = before?.find((drive) => drive.ref === picked);
          if (was === undefined) return null;
          const again = answer.drives.find(
            (drive) => drive.name === was.name && drive.internal === was.internal,
          );
          return again?.ref ?? null;
        });
      },
      () => undefined,
    );
  };

  /** Main may forget how the operation ended: this window has said it. */
  const dismiss = (): void => {
    void askDoor(door, { action: "dismiss" }).catch(() => undefined);
  };

  const end = (how: StoragePaneEnd, recorded?: () => void): void => {
    if (ended.current) return;
    ended.current = true;
    // a refused write is the ledger's loss, never the person's: the step is asked again at the next start, where
    // main's outcome, kept until it is dismissed, or the vault's own drive answers it once more
    void answerSetupStep(client, "storage", "answered", how === "imported").then(
      () => recorded?.(),
      () => undefined,
    );
    onDoneRef.current(how);
  };

  /** Main's word on the work, from an act or a read; `asked`: the operation this window asked for; `again`: read once
   * main had started the services again, when a failure it says is left with main for the window made again. */
  const settle = (result: VaultResult, asked?: StorageOperation, again = false): void => {
    if (!mounted.current || ended.current) return;
    switch (result.state) {
      case "running":
        if (!storageOperation(result.action)) {
          if (!pending.current) setWork(null);
          return;
        }
        setWork({
          action: result.action,
          drive: result.action === "move" ? destination.current : null,
          ...(result.step === "copying" ? { done: result.done, total: result.total } : {}),
        });
        return;
      case "finished":
      case "failed":
      case "cancelled": {
        const action = result.action ?? asked;
        if (!owns.current || !storageOperation(action)) {
          if (!pending.current) setWork(null);
          return;
        }
        owns.current = false;
        pending.current = false;
        setWork(null);
        const left = result.state === "finished" ? (result.unplaced ?? null) : null;
        if (result.state === "finished" && result.restarted && left === null) {
          end(ENDS[action], dismiss);
          return;
        }
        setAside("step");
        if (result.state === "finished") {
          // done, but the services did not come back, or setup files were left out: nothing is written and the step
          // does not go on by itself; Continue records it
          setLanded(ENDS[action]);
          setLeftOut(left);
          setFailure(result.restarted ? null : { kind: action, reason: "restart" });
          setHeld(true);
          return;
        }
        listDrives();
        if (result.state === "cancelled") setFailure(null);
        else if (action === "import" && result.reason === "space" && choice !== null) {
          // the import's room is said on its aside: main counts what the copy really takes
          setShort(true);
          setAside("import");
        } else {
          setFailure({
            kind: action,
            reason: result.reason,
            first: result.first,
            cause: result.cause,
            file: result.file,
            to: action === "move" ? destination.current : null,
          });
        }
        // the services still down, or just started again: main keeps the outcome for the window it makes again
        if (result.state === "failed" && (result.reason === "restart" || again)) {
          setHeld(true);
          return;
        }
        setHeld(false);
        dismiss();
        return;
      }
      case "refused":
        pending.current = false;
        setWork(null);
        setAside("step");
        setFailure({ kind: "folder", reason: result.reason });
        return;
      default:
        if (!pending.current) setWork(null);
    }
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const listRef = useRef(listDrives);
  listRef.current = listDrives;

  // where main's work stands when the step opens, then main's drives: a kept end that was not done has asked for them
  // already (`listDrives`), and a second list asked beside it could finish first and leave this step holding refs main
  // has voided (2026-12-19)
  useEffect(() => {
    if (door === undefined) return;
    let stopped = false;
    const asked = listing.current;
    const thenList = (): void => {
      if (!stopped && listing.current === asked) listRef.current();
    };
    askDoor(door, { action: "status" }).then(
      (status) => {
        if (stopped) return;
        setReading(false);
        settleRef.current(status);
        thenList();
      },
      () => {
        if (stopped) return;
        setReading(false);
        thenList();
      },
    );
    return () => {
      stopped = true;
    };
  }, [door]);

  // a read main has not answered holds no longer than the wizard's own beat
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setReading(false), STORAGE_READ_MS);
    return () => clearTimeout(timer);
  }, [reading]);

  // while the work runs, ask where it stands
  const runs = work?.action;
  useEffect(() => {
    if (runs === undefined) return;
    const timer = setInterval(() => {
      askDoor(door, { action: "status" }).then(
        (status) => settleRef.current(status, runs),
        () => undefined,
      );
    }, STORAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [runs, door]);

  // where the vault is, and where the person would have it: drives of the list this step holds
  const home = drives?.find((drive) => drive.vault) ?? drives?.find((drive) => drive.internal);
  const target = drives?.find((drive) => drive.ref === chosen) ?? home ?? null;

  /** One operation at a time on main's door, held from the press: main answers it only once it has ended. */
  const start = (request: Extract<VaultRequest, { action: StorageOperation }>): void => {
    setBusy(true);
    setFailure(null);
    setShort(false);
    setHeld(false);
    owns.current = true;
    pending.current = true;
    setWork({
      action: request.action,
      drive: request.action === "move" ? destination.current : null,
    });
    askDoor(door, request)
      .then(
        (answer) => {
          pending.current = false;
          if (answer.state !== "unavailable") {
            settleRef.current(answer, request.action);
            return;
          }
          // main can't take it now (switching, quitting): said where it was asked, never dropped
          if (!mounted.current || ended.current) return;
          owns.current = false;
          setWork(null);
          setAside("step");
          setFailure({ kind: "unavailable", action: request.action });
        },
        () => {
          pending.current = false;
          if (!mounted.current) return;
          owns.current = false;
          setWork(null);
          setAside("step");
          setFailure({ kind: request.action });
          listDrives();
        },
      )
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const onContinue = (): void => {
    if (busy || work !== null || ended.current) return;
    if (landed !== null) {
      end(landed, dismiss);
      return;
    }
    // the vault stays unless the person picked another drive of this list, one it is not on; and while the line is
    // the services' that didn't start again, the drive still picked asks no second move: main would refuse it at the
    // pause, and its end would take the place of the one main keeps (2026-12-19)
    const down =
      failure !== null &&
      (failure.kind === "move" || failure.kind === "import") &&
      failure.reason === "restart";
    if (door === undefined || down || target === null || target === home || target.vault) {
      end("answered", held ? dismiss : undefined);
      return;
    }
    destination.current = driveName(target);
    start({ action: "move", drive: target.ref });
  };

  const chooseFolder = (): void => {
    if (door === undefined || busy) return;
    setBusy(true);
    setFailure(null);
    askDoor(door, { action: "choose-import" })
      .then(
        (answer) => {
          if (!mounted.current) return;
          switch (answer.state) {
            case "chosen":
              setChoice(answer.summary);
              setShort(false);
              setAside("import");
              return;
            case "refused":
              setAside("step");
              setFailure({ kind: "folder", reason: answer.reason });
              return;
            case "failed":
              // main could not check the folder
              setAside("step");
              setFailure({ kind: "unchecked" });
              return;
            case "unavailable":
              setAside("step");
              setFailure({ kind: "unavailable", action: "import" });
              return;
            default:
            // the picker was put back: nothing to say
          }
        },
        () => {
          if (mounted.current) setFailure({ kind: "unchecked" });
        },
      )
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  /** Main's outcome once it has started the services again: work that was done goes on as finished, and a failure says
   * how the work itself ended. Where main keeps none of it now, what this window was told stands, less the services. */
  const afterRetry = (status: VaultResult): void => {
    if (!mounted.current || ended.current) return;
    const kind = failure?.kind === "move" || failure?.kind === "import" ? failure.kind : undefined;
    if (
      (status.state === "finished" || status.state === "failed" || status.state === "cancelled") &&
      storageOperation(status.action ?? kind)
    ) {
      owns.current = true;
      settle(status, kind, true);
      return;
    }
    setHeld(false);
    if (landed !== null) end(landed);
    else if (
      failure !== null &&
      (failure.kind === "move" || failure.kind === "import") &&
      failure.reason === "restart"
    )
      setFailure(failure.first === undefined ? null : { ...failure, reason: failure.first });
  };

  /** Try again: main starts the services for the person, through the status line's own door, and the step reads main's
   * outcome again. A refusal leaves the act to be taken again. */
  const replace = getHost().replaceRenderer;
  const onRetry =
    replace === undefined
      ? undefined
      : (): void => {
          if (retrying) return;
          setRetrying(true);
          replace("field-service")
            .then(() => askDoor(door, { action: "status" }))
            .then(
              (status) => {
                if (!mounted.current) return;
                setRetrying(false);
                afterRetry(status);
              },
              () => {
                if (mounted.current) setRetrying(false);
              },
            );
        };

  const onImport = (): void => {
    if (door === undefined || choice === null || target === null || busy || work !== null) return;
    start({ action: "import", source: choice.source, drive: target.ref });
  };

  if (reading) return <OnboardingDerivingPaneView />;
  if (work !== null) {
    return (
      <StorageHoldView
        action={work.action}
        drive={work.drive}
        done={work.done}
        total={work.total}
      />
    );
  }
  return (
    <StorageWizardPaneView
      aside={aside}
      parts={{
        drives,
        picked: target?.ref ?? null,
        choice,
        failure,
        busy,
        short,
        done: landed !== null,
        retrying,
        held,
        leftOut,
      }}
      onPick={(drive) => {
        setFailure(null);
        setShort(false);
        setChosen(drive);
      }}
      onOpenDrives={() => {
        setFailure(null);
        setAside("drives");
      }}
      onOpenImport={chooseFolder}
      onChooseAnother={chooseFolder}
      onClose={() => setAside("step")}
      onContinue={onContinue}
      onImport={onImport}
      onBack={onBack}
      onRetry={onRetry}
    />
  );
}
