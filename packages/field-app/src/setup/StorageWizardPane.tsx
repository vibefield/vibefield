import type {
  VaultDrive,
  VaultDriveRef,
  VaultImportSummary,
  VaultRequest,
  VaultResult,
} from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { OnboardingDerivingPaneView } from "../boot/onboarding/views/welcome";
import { getHost } from "../host";
import { answerSetupStep } from "./ledger";
import {
  driveName,
  type StorageAside,
  type StorageFailure,
  StorageHoldView,
  StorageWizardPaneView,
} from "./StorageWizardPaneView";

// The Storage step on the Setup Assistant's glass (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage
// step"): where a new person's data will live. The vault is made on This Mac before setup opens, so Continue on the
// drive it is on records the step and goes on (AO-L3: it always works). The step speaks main's one vault door
// (`vaultMaintenance`, the same door Settings → Storage speaks): `drives` lists where a vault could live, `move` takes
// the near-empty vault to the drive picked, `choose-import` opens main's own folder picker and reads the export chosen,
// and `import` replaces the vault with it. Main alone decides whether a move or an import may run without its own
// question, and says why when it won't. Where main lists no drives, no card is drawn: the step is This Mac and Continue.
//
// A move or an import restarts this person's services, and main makes the window again: nothing of the work is the
// window's to remember. Main keeps how the last operation ended until it is told `dismiss`. A wizard entered here
// (`resumed`) first reads `status` under the read before the first pane — the work still running (its hold again), or
// how it ended (finished: the step is recorded, with its imported mark after an import, then dismissed, and setup goes
// on; failed: the step, with what went wrong, dismissed once said). A window that walked here acts only on the work it
// started: an outcome kept from before is not its own.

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
  readonly action: "move" | "import";
  readonly drive: string | null;
  readonly done?: number | undefined;
  readonly total?: number | undefined;
}

/** The two operations the step asks of the door. */
const ours = (action: string | undefined): action is "move" | "import" =>
  action === "move" || action === "import";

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
  const [picked, setPicked] = useState<VaultDriveRef | null>(null);
  const [aside, setAside] = useState<StorageAside>("step");
  const [choice, setChoice] = useState<VaultImportSummary | null>(null);
  const [failure, setFailure] = useState<StorageFailure | null>(null);
  const [work, setWork] = useState<StorageWork | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(resumed && door !== undefined);
  const ended = useRef(false);
  const mounted = useRef(true);
  /** where the vault is now: where Continue leaves it */
  const vaultAt = useRef<VaultDriveRef | null>(null);
  /** an outcome main keeps is this window's to act on: entered here, or the work this window started */
  const owns = useRef(resumed);
  /** the move's destination, as this window named it */
  const destination = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** One request of main's door; with no door, main answers nothing. */
  const ask = useCallback(
    (request: VaultRequest): Promise<VaultResult> =>
      door === undefined ? Promise.resolve({ state: "unavailable" }) : door(request),
    [door],
  );
  /** Main may forget how the operation ended: this window has said it. */
  const dismiss = useCallback((): void => {
    void ask({ action: "dismiss" }).catch(() => undefined);
  }, [ask]);

  const end = useCallback(
    (how: StoragePaneEnd, recorded?: () => void): void => {
      if (ended.current) return;
      ended.current = true;
      // a refused write is the ledger's loss, never the person's: the step is asked again at the next start, where
      // main's outcome, kept until it is dismissed, or the vault's own drive answers it once more
      void answerSetupStep(client, "storage", "answered", how === "imported").then(
        () => recorded?.(),
        () => undefined,
      );
      onDone(how);
    },
    [client, onDone],
  );

  /** Main's word on the work, from an act or a read; `asked`: the operation this window just asked for. */
  const settle = useCallback(
    (result: VaultResult, asked?: "move" | "import"): void => {
      if (!mounted.current) return;
      switch (result.state) {
        case "running":
          if (!ours(result.action)) {
            setWork(null);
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
          setWork(null);
          const action = result.action ?? asked;
          if (!owns.current || !ours(action)) return;
          owns.current = false;
          if (result.state === "finished") {
            end(action === "import" ? "imported" : "moved", dismiss);
            return;
          }
          setAside("step");
          if (result.state === "failed") setFailure({ kind: action, cause: result.cause });
          dismiss();
          return;
        }
        case "refused":
          setWork(null);
          setAside("step");
          setFailure({ kind: "folder", reason: result.reason });
          return;
        default:
          setWork(null);
      }
    },
    [end, dismiss],
  );

  // main's drives, the vault's own picked; and where its work stands
  useEffect(() => {
    if (door === undefined) return;
    let stopped = false;
    ask({ action: "drives" }).then(
      (answer) => {
        if (stopped || answer.state !== "drives") return;
        const list = answer.drives;
        const at = (list.find((drive) => drive.vault) ?? list.find((drive) => drive.internal))?.ref;
        vaultAt.current = at ?? null;
        setDrives(list);
        setPicked((was) => was ?? at ?? null);
      },
      () => undefined,
    );
    ask({ action: "status" }).then(
      (status) => {
        if (stopped) return;
        setReading(false);
        settle(status);
      },
      () => {
        if (!stopped) setReading(false);
      },
    );
    return () => {
      stopped = true;
    };
  }, [door, ask, settle]);

  // a read main has not answered holds no longer than the wizard's own beat
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setReading(false), STORAGE_READ_MS);
    return () => clearTimeout(timer);
  }, [reading]);

  // while the work runs, ask where it stands
  const running = work !== null;
  const runs = work?.action;
  useEffect(() => {
    if (runs === undefined) return;
    const timer = setInterval(() => {
      ask({ action: "status" }).then(
        (status) => settle(status, runs),
        () => undefined,
      );
    }, STORAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [runs, ask, settle]);

  /** One operation at a time on main's door; what it answers is settled like a read. */
  const start = (request: Extract<VaultRequest, { action: "move" | "import" }>): void => {
    setBusy(true);
    setFailure(null);
    owns.current = true;
    ask(request)
      .then(
        (answer) => settle(answer, request.action),
        () => {
          if (!mounted.current) return;
          setAside("step");
          setFailure({ kind: request.action });
        },
      )
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const onContinue = (): void => {
    if (busy || running || ended.current) return;
    if (door === undefined || picked === null || picked === vaultAt.current) {
      end("answered");
      return;
    }
    const to = drives?.find((drive) => drive.ref === picked);
    destination.current = to === undefined ? null : driveName(to);
    start({ action: "move", drive: picked });
  };

  const chooseFolder = (): void => {
    if (door === undefined || busy) return;
    setBusy(true);
    setFailure(null);
    ask({ action: "choose-import" })
      .then(
        (answer) => {
          if (!mounted.current) return;
          if (answer.state === "chosen") {
            setChoice(answer.summary);
            setAside("import");
          } else if (answer.state === "refused") {
            setAside("step");
            setFailure({ kind: "folder", reason: answer.reason });
          }
        },
        () => {
          if (mounted.current) setFailure({ kind: "folder", reason: "unreadable" });
        },
      )
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  const onImport = (): void => {
    if (door === undefined || choice === null || picked === null || busy || running) return;
    start({ action: "import", source: choice.source, drive: picked });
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
      parts={{ drives, picked, choice, failure, busy }}
      onPick={(drive) => {
        setFailure(null);
        setPicked(drive);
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
    />
  );
}
