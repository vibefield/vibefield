import type {
  VaultDrive,
  VaultDriveRef,
  VaultImportSummary,
  VaultSetupStatus,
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
// drive it is on records the step and goes on (AO-L3: it always works). With main's doors (`FieldVaultSetupHost`) the
// person may pick another drive, which moves the near-empty vault there, or bring in an exported vault, which replaces
// it; main alone decides whether either may run without its own question, and says so when it won't.
//
// A move or an import restarts this person's services, and main makes the window again: nothing of the work is the
// window's to remember. A wizard entered here (`resumed`) first reads main's status under the read before the first
// pane — the work still running (its hold again), or how it ended (finished: the step is recorded, with its imported
// mark after an import, and setup goes on; failed: the step, with what went wrong). A window that walked here reads only
// work still running: an outcome kept from before is not its own.

/** How the step ended: the vault stays where it was made, it was moved to another drive, or a vault was brought in. */
export type StoragePaneEnd = "answered" | "moved" | "imported";

/** How often a running move or import is asked where it stands (Settings → Storage's own cadence). */
export const STORAGE_POLL_MS = 900;

/** How long a wizard entered here holds on its read of main's status before it shows the step: the wizard's own
 * bounded beat (W6). An answer that lands later is still read. */
export const STORAGE_READ_MS = 1_200;

/** The work under the hold: what runs, and where a move goes where this window knows it. */
interface StorageWork {
  readonly action: "use" | "import";
  readonly drive: string | null;
  readonly done?: number | undefined;
  readonly total?: number | undefined;
}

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
  const door = getHost().vaultSetup;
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

  const end = useCallback(
    (how: StoragePaneEnd): void => {
      if (ended.current) return;
      ended.current = true;
      // a refused write is the ledger's loss, never the person's: the step is asked again at the next start, where
      // main's outcome or the vault's own drive answers it once more
      void answerSetupStep(client, "storage", "answered", how === "imported").catch(
        () => undefined,
      );
      onDone(how);
    },
    [client, onDone],
  );

  /** Main's word on the work, from an act or a read. */
  const settle = useCallback(
    (status: VaultSetupStatus): void => {
      if (!mounted.current) return;
      switch (status.state) {
        case "running":
          setWork({
            action: status.action,
            drive: status.action === "use" ? destination.current : null,
            done: status.done,
            total: status.total,
          });
          return;
        case "idle":
          setWork(null);
          if (status.last === undefined || !owns.current) return;
          owns.current = false;
          if (status.last.outcome === "finished") {
            end(status.last.action === "import" ? "imported" : "moved");
            return;
          }
          setAside("step");
          setFailure({ kind: status.last.action === "import" ? "import-failed" : "move-failed" });
          return;
        case "refused":
          setWork(null);
          setAside("step");
          setFailure({ kind: "refused", action: status.action, reason: status.reason });
          return;
        case "unavailable":
          setWork(null);
          return;
      }
    },
    [end],
  );

  // main's drives, the vault's own picked; and where its work stands
  useEffect(() => {
    if (door === undefined) return;
    let stopped = false;
    door.drives().then(
      (list) => {
        if (stopped) return;
        const at = (list.find((drive) => drive.vault) ?? list.find((drive) => drive.internal))?.ref;
        vaultAt.current = at ?? null;
        setDrives(list);
        setPicked((was) => was ?? at ?? null);
      },
      () => undefined,
    );
    door.status().then(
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
  }, [door, settle]);

  // a read main has not answered holds no longer than the wizard's own beat
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setReading(false), STORAGE_READ_MS);
    return () => clearTimeout(timer);
  }, [reading]);

  // while the work runs, ask where it stands
  const running = work !== null;
  useEffect(() => {
    if (!running || door === undefined) return;
    const timer = setInterval(() => {
      door.status().then(settle, () => undefined);
    }, STORAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [running, door, settle]);

  /** One act at a time on main's doors; what it answers is settled like a read. */
  const ask = (act: () => Promise<VaultSetupStatus>, failed: StorageFailure): void => {
    setBusy(true);
    setFailure(null);
    owns.current = true;
    act().then(settle, () => {
      if (!mounted.current) return;
      setAside("step");
      setFailure(failed);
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
    ask(() => door.use(picked).finally(() => mounted.current && setBusy(false)), {
      kind: "move-failed",
    });
  };

  const chooseFolder = (): void => {
    if (door === undefined || busy) return;
    setBusy(true);
    setFailure(null);
    door
      .chooseImport()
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
    const source = choice.source;
    ask(() => door.import(source, picked).finally(() => mounted.current && setBusy(false)), {
      kind: "import-failed",
    });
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
      parts={{ drives, picked, canImport: door !== undefined, choice, failure, busy }}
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
