import {
  type VaultDrive,
  type VaultImportSummary,
  type VaultRequest,
  VaultResult,
} from "@vibefield/contracts";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type FieldHost, peekHost } from "../../host";
import { ExportSheetView } from "./ExportSheetView";
import { ImportSheetView } from "./ImportSheetView";
import { MoveSheetView } from "./MoveSheetView";
import type { SheetPlace } from "./VaultSheetFrame";
import { exportFaceOf, importFaceOf, moveFaceOf } from "./vault-sheet-faces";
import {
  causeWords,
  failedWords,
  firstPick,
  importRefusalWords,
  sheetOf,
  UNAVAILABLE,
  type VaultSheetKind,
} from "./vault-sheet-readings";

// The vault's sheets, the controllers (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"). ONE host draws the
// open sheet over the window (`VaultSheets`, mounted once in the frame): Settings → Storage's rows open one
// (`useVaultSheetProps`), and at its first mount the host asks main what runs and how the last operation ended, so a
// window made again while VibeField's services restart opens the same sheet at the same step by itself. Once main has
// a sheet's operation, the step is main's: the sheet polls main's status while it runs, shows how it ended, and tells
// main it has shown it (`dismiss`). The window names drives, a folder and a copy only by main's refs.

export type VaultDoor = NonNullable<FieldHost["vaultMaintenance"]>;

/** How often a sheet asks main where its operation is, while it runs. */
const POLL_MS = 900;

/** Main's answer, or null where the door threw (a window going away, main's handler failing). */
async function ask(door: VaultDoor, request: VaultRequest): Promise<VaultResult | null> {
  try {
    return VaultResult.parse(await door(request));
  } catch {
    return null;
  }
}

/** What opens a sheet: the Storage page's row, with the sizes that page measured, or main's own word at a window's
 * first mount (`resumed`). */
export type VaultSheetOpening =
  | { readonly kind: "move"; readonly vaultBytes: number | null }
  | { readonly kind: "export"; readonly exportBytes: number | null }
  | { readonly kind: "import" };
type Open = VaultSheetOpening & { readonly serial: number; readonly resumed: VaultResult | null };

let open: Open | null = null;
let serial = 0;
const listeners = new Set<() => void>();
const changed = new Set<() => void>();
const tell = (): void => {
  for (const listener of listeners) listener();
};

/** Open a sheet over the window (the one host draws it). */
export function openVaultSheet(
  opening: VaultSheetOpening,
  resumed: VaultResult | null = null,
): void {
  serial += 1;
  open = { ...opening, serial, resumed };
  tell();
}
/** Close the open sheet (a sheet's own way out; a window whose person leaves). */
export function closeVaultSheet(): void {
  open = null;
  tell();
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** What the vault holds changed without a restart (an old copy removed): a page that measured it measures again. */
function vaultChanged(): void {
  for (const listener of changed) listener();
}

/** A sheet's operation as main says it: starting it, polling it while it runs, cancelling it, and what it ended as. */
function useOperation(door: VaultDoor, kind: VaultSheetKind, resumed: VaultResult | null) {
  const [main, setMain] = useState<VaultResult | null>(resumed);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [gone, setGone] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const runningRef = useRef(resumed?.state === "running");
  /** Takes main's word if it is of this sheet's operation; says whether to ask again. */
  const adopt = useCallback(
    (answer: VaultResult | null, asked: boolean): boolean => {
      if (answer === null) return true;
      if (answer.state === "running") {
        if (sheetOf(answer.action) !== kind) return asked;
        runningRef.current = true;
        setMain(answer);
        setStarting(false);
        return true;
      }
      if (
        answer.state === "finished" ||
        answer.state === "cancelled" ||
        answer.state === "failed"
      ) {
        if (answer.action !== undefined && sheetOf(answer.action) !== kind) return asked;
        if (answer.action === undefined && !asked && !runningRef.current) return false;
        runningRef.current = false;
        setMain(answer);
        setStarting(false);
        setCancelling(false);
        return false;
      }
      if (answer.state === "unavailable") {
        setSaid(UNAVAILABLE);
        setStarting(false);
        return false;
      }
      if (answer.state === "idle" && runningRef.current) {
        // it ended and another window was told: nothing is left to show here
        runningRef.current = false;
        setGone(true);
        return false;
      }
      return asked;
    },
    [kind],
  );
  const running = main?.state === "running";
  useEffect(() => {
    if (!running && !starting) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      const status = await ask(door, { action: "status" });
      if (stopped) return;
      if (adopt(status, starting)) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [door, adopt, running, starting]);
  const start = useCallback(
    (request: VaultRequest): void => {
      setStarting(true);
      setSaid(null);
      void ask(door, request).then((answer) => {
        adopt(answer ?? { state: "failed", action: kind, reason: "operation" }, true);
      });
    },
    [door, adopt, kind],
  );
  const cancel = useCallback((): void => {
    setCancelling(true);
    void ask(door, { action: "cancel" });
  }, [door]);
  return { main, starting, cancelling, gone, said, setSaid, start, cancel };
}

interface SheetProps extends SheetPlace {
  readonly door: VaultDoor;
  readonly resumed: VaultResult | null;
  readonly onClose: () => void;
}

/** Closes a sheet: main is told a result it kept was shown, and a cancelled operation closes its sheet at once. */
function useClose(
  door: VaultDoor,
  main: VaultResult | null,
  gone: boolean,
  onClose: () => void,
): () => void {
  const close = useCallback((): void => {
    if (main?.state === "finished" || main?.state === "failed" || main?.state === "cancelled")
      void ask(door, { action: "dismiss" });
    onClose();
  }, [door, main, onClose]);
  useEffect(() => {
    if (main?.state === "cancelled" || gone) close();
  }, [main, gone, close]);
  return close;
}

/** The drives main lists, and the one the sheet picks for the person. */
function useDrives(
  door: VaultDoor,
  wanted: boolean,
  pick: (drives: readonly VaultDrive[]) => string | null,
): {
  drives: readonly VaultDrive[] | null;
  picked: string | null;
  setPicked: (ref: string) => void;
  add: (drive: VaultDrive) => void;
  said: string | null;
} {
  const [drives, setDrives] = useState<readonly VaultDrive[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    if (!wanted || drives !== null) return;
    let live = true;
    void ask(door, { action: "drives" }).then((answer) => {
      if (!live) return;
      if (answer?.state === "drives") {
        setDrives(answer.drives);
        setPicked(pickRef.current(answer.drives));
      } else {
        setDrives([]);
        setSaid(UNAVAILABLE);
      }
    });
    return () => {
      live = false;
    };
  }, [door, wanted, drives]);
  const add = useCallback((drive: VaultDrive): void => {
    setDrives((was) => [...(was ?? []).filter((entry) => entry.ref !== drive.ref), drive]);
    setPicked(drive.ref);
  }, []);
  return { drives, picked, setPicked, add, said };
}

function MoveSheet({
  door,
  resumed,
  onClose,
  vaultBytes,
  ...place
}: SheetProps & { readonly vaultBytes: number | null }): ReactElement {
  const op = useOperation(door, "move", resumed);
  const list = useDrives(door, resumed === null, (drives) => firstPick(drives, "move", vaultBytes));
  const [reviewing, setReviewing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removal, setRemoval] = useState<string | null>(null);
  const [names, setNames] = useState<{ from: string | null; to: string | null }>({
    from: null,
    to: null,
  });
  const close = useClose(door, op.main, op.gone, onClose);
  const drive = list.drives?.find((entry) => entry.ref === list.picked);
  const face = moveFaceOf(
    {
      drives: list.drives,
      picked: list.picked,
      vaultBytes,
      reviewing,
      starting: op.starting,
      cancelling: op.cancelling,
      removing,
      folders: true,
      said: removal ?? op.said ?? list.said,
      main: op.main,
      from: names.from,
      to: names.to,
    },
    {
      pick: list.setPicked,
      chooseFolder: () => {
        void ask(door, { action: "choose-folder" }).then((answer) => {
          if (answer?.state === "drives" && answer.drives[0] !== undefined)
            list.add(answer.drives[0]);
          else if (answer === null || answer.state === "unavailable") op.setSaid(UNAVAILABLE);
        });
      },
      review: () => setReviewing(true),
      back: () => {
        setReviewing(false);
        op.setSaid(null);
      },
      start: () => {
        if (drive === undefined) return;
        setNames({
          from: list.drives?.find((entry) => entry.vault)?.name ?? null,
          to: drive.name,
        });
        op.start({ action: "move", drive: drive.ref });
      },
      cancel: op.cancel,
      close,
      remove: () => {
        const main = op.main;
        if (main?.state !== "finished" || main.moved?.oldCopy == null) return;
        const copy = main.moved.oldCopy.ref;
        setRemoving(true);
        setRemoval(null);
        void (async () => {
          await ask(door, { action: "dismiss" });
          const answer = await settle(door, await ask(door, { action: "remove-old-copy", copy }));
          if (
            answer?.state === "finished" ||
            answer?.state === "cancelled" ||
            answer?.state === "failed"
          )
            void ask(door, { action: "dismiss" });
          setRemoving(false);
          if (answer?.state === "finished") {
            vaultChanged();
            onClose();
          } else if (answer?.state === "failed") setRemoval(failedWords(answer));
          else if (answer?.state !== "cancelled") setRemoval(UNAVAILABLE);
        })();
      },
    },
  );
  return <MoveSheetView face={face} {...place} />;
}

function ExportSheet({
  door,
  resumed,
  onClose,
  exportBytes,
  ...place
}: SheetProps & { readonly exportBytes: number | null }): ReactElement {
  const op = useOperation(door, "export", resumed);
  const list = useDrives(door, resumed === null, (drives) =>
    firstPick(drives, "export", exportBytes),
  );
  const [drive, setDrive] = useState<string | null>(null);
  const close = useClose(door, op.main, op.gone, onClose);
  const face = exportFaceOf(
    {
      drives: list.drives,
      picked: list.picked,
      exportBytes,
      starting: op.starting,
      cancelling: op.cancelling,
      said: op.said ?? list.said,
      main: op.main,
      drive,
    },
    {
      pick: list.setPicked,
      start: () => {
        const picked = list.drives?.find((entry) => entry.ref === list.picked);
        if (picked === undefined) return;
        setDrive(picked.name);
        op.start({ action: "export", drive: picked.ref });
      },
      cancel: op.cancel,
      close,
      reveal: () => {
        void ask(door, { action: "reveal" });
      },
    },
  );
  return <ExportSheetView face={face} {...place} />;
}

function ImportSheet({ door, resumed, onClose, ...place }: SheetProps): ReactElement {
  const op = useOperation(door, "import", resumed);
  const [summary, setSummary] = useState<VaultImportSummary | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const list = useDrives(door, checking, (drives) =>
    firstPick(drives, "import", summary?.bytes ?? null),
  );
  const close = useClose(door, op.main, op.gone, onClose);
  const held = useRef<VaultImportSummary | null>(null);
  held.current = summary;
  const choose = useCallback((): void => {
    setChoosing(true);
    setRefusal(null);
    void ask(door, { action: "choose-import" }).then((answer) => {
      setChoosing(false);
      if (answer?.state === "chosen") setSummary(answer.summary);
      else if (answer?.state === "refused") {
        setSummary(null);
        setRefusal(importRefusalWords(answer.reason));
      } else if (answer?.state === "cancelled") {
        // the picker put back with nothing chosen: there is nothing to show
        if (held.current === null) onClose();
      } else setRefusal(UNAVAILABLE);
    });
  }, [door, onClose]);
  // Opened, the sheet opens main's picker at once: Choose shows the folder it read.
  const asked = useRef(false);
  useEffect(() => {
    if (resumed !== null || asked.current) return;
    asked.current = true;
    choose();
  }, [resumed, choose]);
  const face = importFaceOf(
    {
      summary,
      choosing,
      checking,
      drives: list.drives,
      picked: list.picked,
      starting: op.starting,
      cancelling: op.cancelling,
      said: refusal ?? op.said ?? list.said,
      main: op.main,
      to,
    },
    {
      choose,
      open: () => setChecking(true),
      pick: list.setPicked,
      back: () => {
        setChecking(false);
        op.setSaid(null);
      },
      start: () => {
        const picked = list.drives?.find((entry) => entry.ref === list.picked);
        if (picked === undefined || summary === null) return;
        setTo(picked.name);
        op.start({ action: "import", source: summary.source, drive: picked.ref });
      },
      cancel: op.cancel,
      close,
    },
  );
  return <ImportSheetView face={face} {...place} />;
}

/** Waits out an answer that says the operation runs, asking main again until it has ended. */
async function settle(door: VaultDoor, answer: VaultResult | null): Promise<VaultResult | null> {
  let last = answer;
  while (last?.state === "running") {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    last = await ask(door, { action: "status" });
  }
  return last;
}

/** The one host of the vault's sheets, mounted once in the frame. With no door (a browser, the catalog) it draws
 * nothing and asks nothing. */
export function VaultSheets({
  door = peekHost()?.vaultMaintenance,
  ...place
}: { readonly door?: VaultDoor | undefined } & SheetPlace): ReactElement | null {
  const current = useSyncExternalStore(
    subscribe,
    () => open,
    () => open,
  );
  // A window's first mount: main may have an operation running, or a result this window hasn't shown.
  useEffect(() => {
    if (door === undefined) return;
    let live = true;
    void ask(door, { action: "status" }).then((status) => {
      if (!live || status === null || open !== null) return;
      if (
        status.state !== "running" &&
        status.state !== "finished" &&
        status.state !== "failed" &&
        status.state !== "cancelled"
      )
        return;
      const kind = sheetOf(status.action);
      if (kind === null) return;
      if (status.state === "cancelled") {
        void ask(door, { action: "dismiss" });
        return;
      }
      openVaultSheet(
        kind === "move"
          ? { kind, vaultBytes: null }
          : kind === "export"
            ? { kind, exportBytes: null }
            : { kind },
        status,
      );
    });
    return () => {
      live = false;
    };
  }, [door]);
  if (door === undefined || current === null) return null;
  const sheet = { door, resumed: current.resumed, onClose: closeVaultSheet, ...place };
  switch (current.kind) {
    case "move":
      return <MoveSheet key={current.serial} {...sheet} vaultBytes={current.vaultBytes} />;
    case "export":
      return <ExportSheet key={current.serial} {...sheet} exportBytes={current.exportBytes} />;
    case "import":
      return <ImportSheet key={current.serial} {...sheet} />;
  }
}

/** The old copy's removal, as Free up space's row says it. */
export interface OldCopyState {
  readonly removing: boolean;
  /** what main answered, where it isn't done: in the row's line */
  readonly said: string | null;
}

/** Settings → Storage's props for the vault's rows (`onMove`, `onExport`, `onRemoveOldCopy`), each present only where
 * this window has main's door. The sizes are what the page measured: the vault's folder (what a move copies) and the
 * vault with the setup (what an export takes); null where it wasn't. */
export interface VaultSheetProps {
  readonly onMove?: () => void;
  readonly onExport?: () => void;
  readonly onRemoveOldCopy?: () => void;
  readonly oldCopy: OldCopyState;
}

export function useVaultSheetProps({
  vaultBytes,
  exportBytes,
  remeasure,
  door = peekHost()?.vaultMaintenance,
}: {
  readonly vaultBytes: number | null;
  readonly exportBytes: number | null;
  readonly remeasure: () => void;
  readonly door?: VaultDoor | undefined;
}): VaultSheetProps {
  const [oldCopy, setOldCopy] = useState<OldCopyState>({ removing: false, said: null });
  const remeasureRef = useRef(remeasure);
  remeasureRef.current = remeasure;
  useEffect(() => {
    const listener = (): void => remeasureRef.current();
    changed.add(listener);
    return () => {
      changed.delete(listener);
    };
  }, []);
  const removing = useRef(false);
  const onRemoveOldCopy = useCallback((): void => {
    if (door === undefined || removing.current) return;
    removing.current = true;
    setOldCopy({ removing: true, said: null });
    void (async () => {
      const copies = await ask(door, { action: "old-copies" });
      const copy =
        copies?.state === "old-copies" ? copies.copies.find((entry) => entry.connected) : undefined;
      const answer =
        copy === undefined
          ? null
          : await settle(door, await ask(door, { action: "remove-old-copy", copy: copy.ref }));
      if (
        answer?.state === "finished" ||
        answer?.state === "cancelled" ||
        answer?.state === "failed"
      )
        void ask(door, { action: "dismiss" });
      removing.current = false;
      const said =
        copies?.state === "old-copies" && copy === undefined
          ? copies.copies.length === 0
            ? null
            : causeWords("away")
          : answer?.state === "failed"
            ? failedWords(answer)
            : answer?.state === "finished" || answer?.state === "cancelled"
              ? null
              : UNAVAILABLE;
      setOldCopy({ removing: false, said });
      if (
        answer?.state === "finished" ||
        (copies?.state === "old-copies" && copies.copies.length === 0)
      )
        vaultChanged();
    })();
  }, [door]);
  if (door === undefined) return { oldCopy };
  return {
    onMove: () => openVaultSheet({ kind: "move", vaultBytes }),
    onExport: () => openVaultSheet({ kind: "export", exportBytes }),
    onRemoveOldCopy,
    oldCopy,
  };
}

/** Import's sheet, for where an import is offered outside setup. */
export function openImportSheet(): void {
  openVaultSheet({ kind: "import" });
}
