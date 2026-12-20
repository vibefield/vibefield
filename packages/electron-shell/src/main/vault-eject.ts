import { SupervisorError } from "@vibefield/fieldd-supervisor";
import type { App, BrowserWindow, Dialog, MessageBoxOptions } from "electron";
import type { DriveSystem, MountedVolume } from "./drives";
import type { FielddHandleCoordinator } from "./fieldd-handle-coordinator";
import { readCensus, readPlainCensus } from "./pair-stop";
import {
  type VaultDialogs,
  VaultRefusal,
  type VaultRunner,
  type VaultScope,
} from "./vault-maintenance";

// 2026-12-19 — ejecting the drive a person's vault is on (DESIGN.md §9 "Ejecting the vault's drive"). While
// a person's VibeField runs it holds the vault open, so the system refuses to eject that drive. Eject lets it go
// properly: it asks once, saves the window's open board, pauses VibeField for each person whose vault is on that drive
// (the house's own pause, vault-desktop.ts `vaultScope`, unchanged: anything still running refuses it, and Eject says
// so and keeps the drive), lets the vault go, asks the system to eject, and the window boots again, onto the away
// screen the absent drive's state already shows. It is asked from the status item's row and from Finder's own eject,
// which the drives hook hears (drives.ts): the hook refuses the unmount of a drive that holds a running person's vault,
// and only until Eject has let that vault go. Every other drive, and any drive nothing of VibeField holds, it leaves
// alone, and every way out of an Eject (done, refused, failed, VibeField quitting) leaves it holding no more than the
// vaults still running. Main's alone: no window can ask for it, and nothing of it (a path, a mount, a volume id) crosses
// to a window.

/** One person's VibeField, as Eject reads it. */
export interface EjectPair {
  readonly userId: string;
  /** Their name, said when Eject pauses them for a drive the window's person ejects. */
  readonly name: string;
  /** The window's person: only their open board is saved, and only their window lands on the away screen. */
  readonly attached: boolean;
  /** Their field service's live boot while it is up and answering, null otherwise: a vault is held only while its pair
   * runs. */
  readonly boot: string | null;
  /** The volume their vault is on, as their profile records it; null where it records none. Rejects when it could not
   * be read: that is asked again, never kept. */
  volume(): Promise<string | null>;
  /** Whether anything runs that the pause would refuse for, read as the pause reads it (its two censuses). */
  activity(): Promise<"idle" | "running" | "unknown">;
  /** The house's pause and resume of this person's pair. */
  scope(): Pick<VaultScope, "pause" | "resume">;
}

export interface VaultEjectPort {
  readonly drives: DriveSystem;
  /** Every person with a pair this shell keeps, read now. */
  pairs(): readonly EjectPair[];
  /** Something else holds the pairs now (a vault operation, a user switch, a quit): Eject waits for it. */
  blocked(): boolean;
  /** Delete all data runs, or a start is removing a deleted vault (2026-12-20): Eject waits for it, and says so in words
   * of their own, before what `blocked` says. */
  deleting(): boolean;
  /** VibeField is quitting: no drive is held from now on. */
  quitting(): boolean;
  /** An Eject under way is one a quit waits for, as it waits for a vault operation. */
  track<T>(work: Promise<T>): Promise<T>;
  /** The boxes Eject asks and answers in. */
  dialogs(): Pick<VaultDialogs, "confirm" | "notice">;
  /** The window's open board is saved and the window lets go of the field service (close.ts); "none": no window. */
  saveBoard(): Promise<"saved" | "none">;
  /** The window boots again: onto the away screen once the drive is gone, onto its board otherwise. */
  reloadWindow(): void;
  /** The status item's Eject row: the window's person's drive by name, or null for no row. */
  showDrive(name: string | null): void;
  log(event: string, message: string, attrs?: Record<string, unknown>): void;
  /** The clock a failed read waits by (unix ms); `Date.now` unless a test hands its own. */
  now?(): number;
  /** Run once after `ms`, never holding a quit open; an unref'd timer unless a test hands its own. */
  later?(ms: number, run: () => void): void;
}

/** A failed read of a person's volume is asked again after this, then twice as long each time, up to `READ_AGAIN_MOST_MS`. */
export const READ_AGAIN_FIRST_MS = 5_000;
export const READ_AGAIN_MOST_MS = 300_000;

export type EjectOutcome = "ejected" | "cancelled" | "refused" | "failed" | "gone" | "none";

/** A drive's name is the person's: one that holds a line break could write a line of its own in a box or a menu. */
export function driveName(drive: MountedVolume): string | null {
  if (drive.name === null) return null;
  const name = [...drive.name.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "\uFFFD")];
  if (name.join("").trim() === "") return null;
  return name.length > 80
    ? `${name.slice(0, 39).join("")}…${name.slice(-40).join("")}`
    : name.join("");
}

/** "Lee", "Lee and Sam", "Lee, Sam and Ana". */
function listed(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The words (DESIGN.md §9 "Ejecting the vault's drive"). */
export const ejectWords = {
  ask: (drive: string | null) => `Eject ${drive ?? "this drive"}?`,
  /** The design's sentence for the window's person, and who else pauses with them. */
  /** Another person paused starts again only when someone switches to them, and the question says so. */
  askDetail: (mine: boolean, others: readonly string[]) => {
    const whom = others.length === 1 ? (others[0] ?? "") : "each of them";
    return mine
      ? "Your open board is saved, then your boards, sparks, apps, links and History pause, so nothing is left half-written. Connect it again to carry on." +
          (others.length === 0
            ? ""
            : ` VibeField pauses for ${listed(others)} too, until someone switches to ${whom}.`)
      : `VibeField pauses for ${listed(others)} first, so nothing is left half-written. Connect it again, then switch to ${whom} to carry on.`;
  },
  pauseAndEject: "Pause and eject",
  kept: (drive: string | null) => `${drive ?? "The drive"} wasn’t ejected`,
  running: (who: string | null) =>
    who === null
      ? "Your terminals or agent runs are still going. Close the terminals and let the runs finish, then eject it again."
      : `${who}’s terminals or agent runs are still going. Switch to ${who} to close them, then eject it again.`,
  unknown:
    "VibeField couldn’t check what’s still running, so it kept the drive. Try again in a moment.",
  busy: "VibeField is still busy with your vault. Wait until it’s done, then eject it again.",
  deleting: "VibeField is still deleting data. Wait until it’s done, then eject it again.",
  unsaved:
    "VibeField couldn’t save your open board, so it kept the drive and opened the board again. Your last change may be missing. Try again in a moment.",
  unpaused:
    "VibeField couldn’t pause cleanly, so it kept the drive and is open again. Try again in a moment.",
  gone: "It was disconnected before VibeField could eject it, so nothing was ejected.",
  stuck: (drive: string | null) => `${drive ?? "The drive"} couldn’t be ejected`,
  /** A pause that went no further, after which a person's VibeField did not start again. */
  closed: (why: string) => `VibeField kept the drive, but it didn’t open again: ${why}.`,
  /** `paused`: VibeField had paused for it, and `why` says whether it is open again (null) or why not. */
  stuckDetail: (paused: boolean, why: string | null) =>
    "The system didn’t let it go: another app may be using it." +
    (!paused
      ? ""
      : why === null
        ? " VibeField is open again."
        : ` VibeField didn’t open again: ${why}.`),
};

/** Why a person's VibeField did not start again, from the refusal its own ask was answered with. */
function whyClosed(refusal: unknown): string {
  const kind = refusal instanceof SupervisorError ? refusal.kind : null;
  if (kind === "vault-busy") return "your vault is still marked as in use";
  if (kind === "vault-offline") return "your vault’s drive can’t be reached";
  return "it couldn’t start";
}

interface Up {
  readonly pair: EjectPair;
  readonly volume: string;
}

export class VaultEject {
  private running: Promise<EjectOutcome> | null = null;
  /** The vaults an Eject under way has let go: never refused again by the hook, until that Eject ends. */
  private readonly letGo = new Set<string>();
  /** Each person's vault volume, read once per boot of their field service: an answer, never a failure. */
  private readonly known = new Map<
    string,
    { readonly boot: string; readonly volume: string | null }
  >();
  /** Each person whose volume could not be read on this boot: how many times, and when to ask again. */
  private readonly unread = new Map<
    string,
    { readonly boot: string; readonly tries: number; readonly next: number }
  >();
  private up: readonly Up[] = [];
  /** The row's drive as last shown, so the status item is told only of a change. */
  private shown: string | null = null;
  private refreshing: Promise<void> | null = null;
  private again = false;
  private watching = false;
  /** The shell has ended: nothing is read or held again, a read's later ask included. */
  private stopped = false;

  constructor(private readonly port: VaultEjectPort) {}

  private now(): number {
    return this.port.now?.() ?? Date.now();
  }

  private later(ms: number, run: () => void): void {
    if (this.port.later !== undefined) {
      this.port.later(ms, run);
      return;
    }
    setTimeout(run, ms).unref();
  }

  /** An Eject is under way: a user switch or a new user waits for it. */
  get busy(): boolean {
    return this.running !== null;
  }

  /** Hear Finder's eject from now on. False: this process can't (Eject from the status item still works). */
  start(): boolean {
    this.stopped = false;
    if (!this.watching) {
      this.watching = this.port.drives.watch((volume) => {
        void this.eject(volume).catch((error: unknown) =>
          this.port.log("desktop.vault.eject_failed", "Eject failed", { error: String(error) }),
        );
      });
    }
    void this.refresh();
    return this.watching;
  }

  /** Nothing is heard or refused from now on. */
  stop(): void {
    this.stopped = true;
    this.watching = false;
    this.port.drives.unwatch();
    this.shown = null;
    this.port.showDrive(null);
  }

  /** Read again which vaults run on which drives: a pair came up, went, or changed hands; a person switched. Calls that
   * come while one reads are folded into one more read after it. */
  refresh(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    // A quit holds nothing from its first moment, whatever a read under way is waiting for.
    if (this.port.quitting()) {
      this.up = [];
      this.hold();
    }
    if (this.refreshing !== null) {
      this.again = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.again = false;
        await this.read().catch((error: unknown) =>
          this.port.log("desktop.vault.eject_read_failed", "Eject could not read the drives", {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      } while (this.again);
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async read(): Promise<void> {
    const up: Up[] = [];
    if (!this.port.quitting()) {
      for (const pair of this.port.pairs()) {
        if (pair.boot === null) continue;
        let known = this.known.get(pair.userId);
        if (known?.boot !== pair.boot) {
          const unread = this.unread.get(pair.userId);
          const tries = unread?.boot === pair.boot ? unread.tries : 0;
          if (unread?.boot === pair.boot && this.now() < unread.next) continue;
          try {
            known = { boot: pair.boot, volume: await pair.volume() };
          } catch {
            // Only an answer is kept: a read that failed (the worker refused, or could not start) is asked again.
            const wait = Math.min(READ_AGAIN_MOST_MS, READ_AGAIN_FIRST_MS * 2 ** tries);
            this.unread.set(pair.userId, {
              boot: pair.boot,
              tries: tries + 1,
              next: this.now() + wait,
            });
            this.later(wait, () => void this.refresh());
            continue;
          }
          this.known.set(pair.userId, known);
          this.unread.delete(pair.userId);
        }
        if (known.volume !== null) up.push({ pair, volume: known.volume });
      }
    }
    this.up = up;
    this.hold();
  }

  /** The hook refuses the running vaults' drives that the system offers to eject, less any an Eject has let go, and
   * nothing while VibeField quits. A vault on a drive that can't be ejected (the startup disk) is left to the system. */
  private hold(): void {
    const mounted = this.port.drives.volumes();
    const drive = (volume: string) =>
      mounted.find((each) => each.volume === volume && each.ejectable);
    const held = this.port.quitting()
      ? []
      : [...new Set(this.up.map((each) => each.volume))].filter(
          (volume) => drive(volume) !== undefined && !this.letGo.has(volume),
        );
    this.port.drives.hold(held);
    const mine = this.up.find((each) => each.pair.attached);
    const theirs = mine === undefined ? undefined : drive(mine.volume);
    const shown = theirs === undefined ? null : driveName(theirs);
    if (shown !== this.shown) {
      this.shown = shown;
      this.port.showDrive(shown);
    }
  }

  /** Eject: from the status item's row (no volume: the window's person's drive), or from Finder's eject the hook heard
   * (the volume it refused). One at a time: one asked while another runs (a second press, or Finder telling each volume
   * of one drive) is that one. */
  eject(volume?: string): Promise<EjectOutcome> {
    if (this.running !== null) return this.running;
    const running = this.port.track(
      (async () => {
        try {
          return await this.act(volume);
        } finally {
          this.letGo.clear();
          await this.refresh();
        }
      })().finally(() => {
        this.running = null;
      }),
    );
    this.running = running;
    return running;
  }

  private async act(asked: string | undefined): Promise<EjectOutcome> {
    const { drives } = this.port;
    await this.refresh();
    const target = asked ?? this.up.find((each) => each.pair.attached)?.volume;
    const volumes = drives.volumes();
    const drive = volumes.find((each) => each.volume === target && each.ejectable);
    if (drive === undefined) return "none";
    const name = driveName(drive);
    const dialogs = this.port.dialogs();
    const say = (message: string, detail: string) =>
      dialogs.notice(message, detail).catch(() => undefined);
    const told = (outcome: EjectOutcome, attrs: Record<string, unknown> = {}) => {
      this.port.log("desktop.vault.eject", "Eject of a vault's drive ended", { outcome, ...attrs });
      return outcome;
    };
    // The whole device leaves, so every vault on any volume of it pauses.
    const onDevice = (volume: string) =>
      volume === drive.volume ||
      (drive.device !== null &&
        volumes.some((each) => each.volume === volume && each.device === drive.device));
    const here = this.up.filter((each) => onDevice(each.volume)).map((each) => each.pair);
    if (here.length === 0) {
      // Nothing of VibeField holds it now: ejected as asked, with no question.
      if (await drives.eject(drive)) return told("ejected", { people: 0 });
      await say(ejectWords.stuck(name), ejectWords.stuckDetail(false, null));
      return told("failed", { people: 0 });
    }
    if (this.port.deleting()) {
      await say(ejectWords.kept(name), ejectWords.deleting);
      return told("refused", { why: "deleting" });
    }
    if (this.port.blocked()) {
      await say(ejectWords.kept(name), ejectWords.busy);
      return told("refused", { why: "busy" });
    }
    // Read, never assumed, before anything is saved: the pause would refuse the same.
    for (const pair of here) {
      const activity = await pair.activity().catch(() => "unknown" as const);
      if (activity === "idle") continue;
      await say(
        ejectWords.kept(name),
        activity === "running"
          ? ejectWords.running(pair.attached ? null : pair.name)
          : ejectWords.unknown,
      );
      return told("refused", { why: activity });
    }
    const mine = here.some((pair) => pair.attached);
    const others = here.filter((pair) => !pair.attached).map((pair) => pair.name);
    if (
      !(await dialogs.confirm(
        ejectWords.ask(name),
        ejectWords.askDetail(mine, others),
        ejectWords.pauseAndEject,
      ))
    )
      return told("cancelled");
    if (this.port.deleting()) {
      await say(ejectWords.kept(name), ejectWords.deleting);
      return told("refused", { why: "deleting" });
    }
    if (this.port.blocked()) {
      await say(ejectWords.kept(name), ejectWords.busy);
      return told("refused", { why: "busy" });
    }
    let saved = false;
    if (mine) {
      try {
        saved = (await this.port.saveBoard()) === "saved";
      } catch {
        // The page shuts its plugins before it saves, so a save that failed or ran out of time can leave it half
        // closed: it is opened again, as the durable close does (close.ts), never left sealed.
        this.port.reloadWindow();
        await say(ejectWords.kept(name), ejectWords.unsaved);
        return told("refused", { why: "unsaved" });
      }
    }
    const paused: Pick<VaultScope, "pause" | "resume">[] = [];
    /** Every pause taken is ended; null once each answered that it is open again, otherwise why the first did not. */
    const resumeAll = async (): Promise<string | null> => {
      let why: string | null = null;
      for (const scope of paused) {
        try {
          if (!(await scope.resume())) why ??= whyClosed(null);
        } catch (refusal) {
          why ??= whyClosed(refusal);
        }
      }
      return why;
    };
    try {
      for (const pair of here) {
        const scope = pair.scope();
        paused.push(scope);
        await scope.pause();
      }
    } catch (error) {
      const closed = await resumeAll();
      if (saved) this.port.reloadWindow();
      const sessions = error instanceof VaultRefusal && error.reason === "sessions";
      const who = here[paused.length - 1];
      await say(
        ejectWords.kept(name),
        closed !== null
          ? ejectWords.closed(closed)
          : sessions && who !== undefined
            ? ejectWords.running(who.attached ? null : who.name)
            : ejectWords.unpaused,
      );
      return told("refused", { why: sessions ? "sessions" : "pause", open: closed === null });
    }
    // Let go: the hook stops refusing these vaults' drive before the system is asked.
    for (const each of this.up) if (onDevice(each.volume)) this.letGo.add(each.volume);
    this.hold();
    // Listed again just before the system is asked (the question may have stood for minutes): only this drive, by its
    // volume's id, is ever ejected, never one that took its name or its place.
    const still = drives.volumes().find((each) => each.volume === drive.volume && each.ejectable);
    const ejected = still === undefined ? null : await drives.eject(still).catch(() => false);
    // Once the drive is gone each pause ends on the absent drive's own state; otherwise VibeField is back as it was.
    const closed = await resumeAll();
    if (saved) this.port.reloadWindow();
    if (ejected === true) return told("ejected", { people: here.length });
    if (ejected === null) {
      await say(ejectWords.kept(name), ejectWords.gone);
      return told("gone", { people: here.length });
    }
    await say(ejectWords.stuck(name), ejectWords.stuckDetail(true, closed));
    return told("failed", { people: here.length, open: closed === null });
  }
}

/** The pair Eject reads for one person, over their coordinator; `volume` asks the vault worker of their profile. */
export function ejectPair(options: {
  readonly userId: string;
  readonly name: string;
  readonly attached: boolean;
  readonly handles: FielddHandleCoordinator;
  readonly volume: () => Promise<string | null>;
  readonly scope: () => Pick<VaultScope, "pause" | "resume">;
}): EjectPair {
  const handle = options.handles.currentHandle;
  return {
    userId: options.userId,
    name: options.name,
    attached: options.attached,
    boot: handle !== null && handle.client.status === "ready" ? handle.info.bootId : null,
    volume: options.volume,
    activity: async () => {
      const current = options.handles.currentHandle;
      if (current === null) return "unknown";
      const snapshots = await Promise.all([
        readCensus(() => current.client),
        readPlainCensus(() => current.client),
      ]);
      if (snapshots.some((each) => !each.known)) return "unknown";
      return snapshots.some((each) => each.known && each.sessions.length > 0) ? "running" : "idle";
    },
    scope: options.scope,
  };
}

const VOLUME_ID = /^macos:[0-9a-f]{32}$/;

/** The volume a person's vault is on, as their profile records it, through the vault worker (main never reads the
 * vault's files itself); null where it can't be read. */
export async function vaultVolume(run: VaultRunner, profile: string): Promise<string | null> {
  const report = await run(["away", profile], { activeProfile: profile });
  const volume = report["volume"];
  return typeof volume === "string" && VOLUME_ID.test(volume) ? volume : null;
}

/** Eject's boxes: in front, since Finder may have asked while another app was, and over the window when it shows. */
export function ejectDialogs(
  app: Pick<App, "focus">,
  dialog: Pick<Dialog, "showMessageBox">,
  window: () => BrowserWindow | null,
): Pick<VaultDialogs, "confirm" | "notice"> {
  const box = (options: MessageBoxOptions) => {
    app.focus({ steal: true });
    const parent = window();
    return parent !== null && !parent.isDestroyed() && parent.isVisible()
      ? dialog.showMessageBox(parent, options)
      : dialog.showMessageBox(options);
  };
  return {
    async confirm(message, detail, button) {
      const answer = await box({
        type: "question",
        message,
        detail,
        buttons: ["Cancel", button],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
      });
      return answer.response === 1;
    },
    async notice(message, detail) {
      await box({ type: "info", message, detail, buttons: ["OK"] });
    },
  };
}
