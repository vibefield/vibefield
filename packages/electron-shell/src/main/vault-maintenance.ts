import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import {
  type VaultAction,
  VaultCause,
  VaultCounts,
  type VaultDrive,
  VaultImportRefusal,
  type VaultImportSummary,
  VaultLeft,
  type VaultRequest,
  type VaultResult,
  VaultStep,
  VaultUnchecked,
} from "@vibefield/contracts";

export interface VaultDialogs {
  directory(title: string): Promise<string | null>;
  file(title: string, extension: string): Promise<string | null>;
  /** `decline`: the other button's word, where Cancel is not what it means. */
  confirm(message: string, detail: string, button: string, decline?: string): Promise<boolean>;
  /** Shows a folder in the system's file manager. */
  reveal(path: string): void;
  notice(message: string, detail: string): Promise<void>;
}

type Running = Extract<VaultResult, { state: "running" }>;
type Phase = Running["phase"];
type Reason = Extract<VaultResult, { state: "failed" }>["reason"];
/** The operations main runs as a native wizard of its own. */
type Wizard = Extract<VaultAction, "place" | "backup" | "restore">;
type Report = Record<string, unknown>;
/** A step of the worker's and its bytes, as it says them while it works (fieldd's vault/progress.ts). */
export type VaultProgress = { step: VaultStep; done?: number; total?: number };
export interface VaultRun {
  confirmation?: string;
  activeProfile?: string;
  /** What a failure with no word of its own is taken for. Without it: of a run with a confirmation, that it did not
   * finish what it wrote, and of any other, that a check failed. */
  outcome?: Reason;
  said?: (progress: VaultProgress) => void;
  /** Aborted: the worker is asked to stop. It answers as stopped, or finishes what can no longer be stopped. */
  stop?: AbortSignal;
}
export type VaultRunner = (args: readonly string[], options?: VaultRun) => Promise<Report>;
/** What a window may ask without being the one the person is looking at: it starts nothing and opens nothing. */
export const vaultReads = ({ action }: VaultRequest) =>
  action === "status" || action === "dismiss" || action === "drives" || action === "old-copies";
/** What a line of the worker's says of its progress, or null when it is no such line. */
export function vaultProgress(said: unknown): VaultProgress | null {
  const { step, done, total, ...more } = (said ?? {}) as Record<string, unknown>;
  const bytes = (value: unknown): value is number | undefined =>
    value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  const known = VaultStep.safeParse(step);
  if (!known.success || Object.keys(more).length || !bytes(done) || !bytes(total)) return null;
  return {
    step: known.data,
    ...(done === undefined ? {} : { done }),
    ...(total === undefined ? {} : { total }),
  };
}
export interface VaultScope {
  readonly profile: string;
  readonly dialogs: VaultDialogs;
  /** Where this computer keeps a vault that is put on its own drive, and an export made on it. Absent: neither is
   * offered there. */
  readonly places?: { vaults: string; exports: string };
  /** Whether this person has not finished setup yet, by the roster main keeps. Absent: they have. */
  settingUp?(): boolean;
  current(): boolean;
  /** The authorized restart deliberately replaces the renderer frame. */
  attached?(): boolean;
  pause(): Promise<void>;
  resume(): Promise<boolean>;
}

/** Why the worker stopped, by its one word (fieldd's vault/refusal.ts), as the person reads it here. The window that
 * asked hears only the outcome. */
const causes = new Map([
  [
    "clearing",
    "Spark history is still being cleared. Leave VibeField open until it’s done, then try again.",
  ],
  [
    "folders",
    "A folder of the vault’s own is missing. Put it back, or connect the original drive, then try again.",
  ],
  [
    "linked",
    "A file in the vault is also a file somewhere else (a hard link), so it can’t be copied. Remove one of the two, then try again.",
  ],
  [
    "foreign",
    "The vault holds something that can’t be moved: a link, or something that isn’t a file. Take out what you put there, then try again.",
  ],
  [
    "unreadable",
    "The drive didn’t give VibeField one of the vault’s files. Check the drive, then try again.",
  ],
  [
    "writing",
    "A file kept changing while the backup was made. Stop the program that writes it, then try again.",
  ],
  ["history", "VibeField couldn’t check your History, so it stopped."],
  ["records", "VibeField couldn’t check what your apps saved, so it stopped."],
  ["publications", "VibeField couldn’t check your published apps and pages, so it stopped."],
]);
const outcomes = ["confirmation", "space", "destination", "verification", "operation"] as const;
/** What the worker's one word says, or `outcome` alone when it is none of the fixed ones. `file`: the person's own, by
 * its name. */
export function vaultRefusal(said: string, outcome: Reason, file?: unknown): VaultRefusal {
  const word = /^Vault operation failed \[([a-z-]+)\]$/.exec(said.trim())?.[1] ?? "";
  if (word === "stopped") return new VaultStopped();
  const says = causes.get(word);
  const cause = VaultCause.safeParse(word);
  const name = typeof file === "string" ? shown(file) : undefined;
  return new VaultRefusal(
    outcomes.find((each) => each === word) ?? outcome,
    says && name ? says + "\n\n" + name : says,
    cause.success ? cause.data : undefined,
    name,
  );
}

export class VaultRefusal extends Error {
  constructor(
    readonly reason: Reason,
    /** The cause as a native notice says it, when it is known, in place of the outcome's own sentence. */
    readonly says?: string,
    /** The same cause as the one word a window is told, and the one file name a cause can carry. */
    readonly cause?: VaultCause,
    readonly file?: string,
  ) {
    super(reason);
  }
}
/** The person answered no to a question of main's own: nothing began, and there is no end to keep. */
class Declined extends Error {}
/** The worker stopped because it was asked to, and left everything as it was. */
export class VaultStopped extends VaultRefusal {
  constructor() {
    super("operation");
  }
}
/** How long a step still takes, from the rate it has run at since it began. Nothing until it has run long enough for
 * that rate to mean something. */
class Pace {
  private from: { step: VaultStep; at: number; done: number } | undefined;
  private copy: { bytes: number; seconds: number } | undefined;
  left({ step, done, total }: VaultProgress, now: number): number | undefined {
    if (done === undefined || total === undefined) return undefined;
    if (this.from?.step !== step || done < this.from.done) this.from = { step, at: now, done };
    const seconds = (now - this.from.at) / 1000;
    const moved = done - this.from.done;
    if (step === "copying" && moved > 0) this.copy = { bytes: moved, seconds };
    if (seconds < 5 || moved <= 0) return undefined;
    return Math.ceil((total - done) / (moved / seconds));
  }
  /** Bytes a second the copy ran at, once it ran long enough for that to say something of the drive. */
  get copied(): number | undefined {
    return this.copy && this.copy.seconds >= 5 ? this.copy.bytes / this.copy.seconds : undefined;
  }
}
function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new VaultRefusal("verification");
  return value;
}
/** A size as Finder counts it (DESIGN.md §9, 2026-12-19): in thousands — whole KB, then MB, GB and TB to a tenth,
 * the unit chosen after rounding, as Settings → Storage says the same sizes. */
function amount(bytes: number) {
  if (bytes < 1_000) return `${bytes} bytes`;
  const kb = Math.round(bytes / 1e3);
  if (kb < 1_000) return `${kb} KB`;
  const mb = Math.round(bytes / 1e5) / 10;
  if (mb < 1_000) return `${mb} MB`;
  const gb = Math.round(bytes / 1e8) / 10;
  if (gb < 1_000) return `${gb.toFixed(1)} GB`;
  return `${(Math.round(bytes / 1e11) / 10).toFixed(1)} TB`;
}
/** Why the worker left something out (fieldd's vault/carried.ts), after its name. */
const whys = new Map([
  ["link", "a link"],
  ["special", "not a file"],
  ["drive", "on another drive"],
  ["name", "a name not every computer can hold"],
  ["changed", "still being written"],
  ["unreadable", "couldn’t be read"],
  ["many", "too many files"],
  ["server", "may hold a key"],
  ["stray", "not VibeField’s"],
]);
/** What the worker couldn't check (fieldd's vault/holdings.ts): one of it, and several. */
const things = new Map([
  ["board", ["a board", "boards"]],
  ["deleted-board", ["a deleted board", "deleted boards"]],
  ["board-list", ["a list of your boards", "lists of your boards"]],
  ["picture", ["a picture", "pictures"]],
  ["spark", ["a spark", "sparks"]],
  ["spark-agents", ["a list of agents", "lists of agents"]],
  ["conversation", ["a conversation", "conversations"]],
  ["flow-run", ["a flow run", "flow runs"]],
  ["plugin-data", ["what it saved", "plugins’ data"]],
]);
/** A name is the person's, or a program's: one that holds a line break could write a line of its own in this window. */
function shown(path: string) {
  const name = [...path.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "\uFFFD")];
  return name.length > 80
    ? name.slice(0, 39).join("") + "…" + name.slice(-40).join("")
    : name.join("");
}
const refusals = ["format", "network", "read-only"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The folder an export makes: the vault's name and the day, in words every drive can hold. */
const exportName = (day: Date) => `VibeField Vault, ${day.getDate()} ${MONTHS[day.getMonth()]}`;
/** What an export left out, as a window is told it: the names are the person's own. */
function left(said: unknown): VaultLeft {
  const known = VaultLeft.safeParse(said);
  if (!known.success) return { total: 0, items: [] };
  const items = known.data.items.map(({ path, why }) => ({ path: shown(path), why }));
  return { total: known.data.total, items };
}
/** What the worker could not check, as a window is told it: the names are the person's own. */
function unchecked(said: unknown): VaultUnchecked {
  const known = VaultUnchecked.safeParse(said);
  if (!known.success) return { total: 0, items: [] };
  const items = known.data.items.map(({ name, ...item }) => ({
    ...item,
    ...(name === undefined ? {} : { name: shown(name) }),
  }));
  return { total: known.data.total, items };
}
/** A drive's or a folder's name from the worker, as a window may be told it. */
function named(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? shown(value) : null;
}
/** A report's list in this window: its head, the first of it, and how much more there is. Nothing for an empty one. */
function listed(
  found: unknown,
  head: (total: number) => string,
  line: (item: Report) => string,
  count: (item: Report) => number,
): string[] {
  const { total: said, items } = (found ?? {}) as { total?: unknown; items?: unknown };
  const total = number(said);
  if (total === 0) return [];
  if (!Array.isArray(items)) throw new VaultRefusal("verification");
  const first: Report[] = items.slice(0, 5).map((item) => item ?? {});
  const lines = first.map(line);
  const rest = total - first.reduce((sum, item) => sum + count(item), 0);
  if (rest > 0) lines.push("and " + rest + " more");
  return [[head(total), ...lines].join("\n")];
}
/** What the backup could not take, the first of it by name. */
const leftOut = (report: Report) =>
  listed(
    report["left"],
    (total) => "Left out of this backup: " + total + (total === 1 ? " item" : " items"),
    ({ path, why }) => {
      const reason = whys.get(String(why));
      if (typeof path !== "string" || !reason) throw new VaultRefusal("verification");
      return shown(path) + " · " + reason;
    },
    () => 1,
  );
/** What is damaged and goes with the rest as it is. */
const asItIs = (report: Report) =>
  listed(
    report["unchecked"],
    (total) =>
      total === 1
        ? "Carried as it is, because VibeField couldn’t check it: 1 item"
        : "Carried as they are, because VibeField couldn’t check them: " + total + " items",
    ({ what, name, count }) => {
      const thing = things.get(String(what));
      if (!thing || (name !== undefined && typeof name !== "string"))
        throw new VaultRefusal("verification");
      const many = number(count);
      const said = many === 1 ? thing[0] : many + " " + thing[1];
      return name ? shown(name) + " · " + said : String(said);
    },
    ({ count }) => number(count),
  );
const captions = {
  place: "Create vault",
  backup: "Create backup",
  restore: "Restore private copy",
};

function preview(action: Wizard, report: Report, destination: string, key: string | null) {
  const required = number(report["requiredBytes"]);
  const free = number(report["freeBytes"] ?? report["destinationFreeBytes"]);
  const detail = [
    "New location\n" + destination,
    "Estimated space needed: " + amount(required) + "\nAvailable on destination: " + amount(free),
  ];
  if (report["destinationHeadroomBytes"] !== undefined)
    detail.push(
      "Additional free space to leave on this drive: " +
        amount(number(report["destinationHeadroomBytes"])),
    );
  if (report["profileFreeBytes"] !== undefined)
    detail.push("Available on profile drive: " + amount(number(report["profileFreeBytes"])));
  if (report["profileHeadroomBytes"] !== undefined)
    detail.push("Keep free on profile drive: " + amount(number(report["profileHeadroomBytes"])));
  if (action === "place") {
    detail.push(
      number(report["historyStores"]) +
        " History stores, " +
        number(report["appDocuments"]) +
        " app documents and " +
        number(report["releaseVersions"]) +
        " published versions.",
    );
    detail.push(
      "VibeField will verify the copy before switching. The originals will remain on the old drive. No space is freed until they are removed separately.",
    );
    if (report["sameVolume"] === true)
      detail.push(
        "This location is on the same volume. Choose another drive to reduce usage here.",
      );
  } else if (action === "backup") {
    detail.push(
      "In this backup\nYour boards and their pictures, sparks, plugin data, History, app records, and published apps and pages. Your settings, terminal settings, agent profiles, MCP servers, skills and spark folders.\nSkills and spark folders go as they are, project settings such as .claude/settings.json included. A key you wrote in one of their files goes too, and one in an MCP server’s command or address can.",
      "Not in it\nSign-ins, saved keys, plugins you installed and what you allowed them. What you told Claude Code to always allow in a folder. Your theme and the Godview look. Folders that can be rebuilt, such as node_modules.",
      ...leftOut(report),
      ...asItIs(report),
      "New recovery key\n" + key,
      "Keep the key safe and separate. Without it you cannot restore this encrypted backup.",
    );
  } else {
    const created = number(report["createdAt"]);
    if (!Number.isFinite(new Date(created).getTime())) throw new VaultRefusal("verification");
    detail.push(
      "Backup from " + new Date(created).toLocaleString() + " · " + amount(number(report["bytes"])),
      ...leftOut(report),
      ...asItIs(report),
      "Only restore a backup you own. This creates an offline copy for review. Your active data stays in place. No accounts are signed in or links shared.",
    );
  }
  return detail.join("\n\n");
}
/** What takes the most room of what a backup carries from the person's own folders. */
function fullest(report: Report): string[] {
  const most = report["largest"] as { path?: unknown; bytes?: unknown } | undefined;
  return typeof most?.path === "string"
    ? ["The largest thing in it: " + shown(most.path) + " · " + amount(number(most.bytes))]
    : [];
}
const reasons: Record<Reason, string> = {
  sessions:
    "Close this user’s terminals and finish agent runs first. Try again once activity can be checked.",
  pause:
    "VibeField could not confirm a clean stop. Wait for the service to reconnect, then try again.",
  confirmation: "The selection or the storage changed. Start over and review a fresh estimate.",
  space: "There is not enough safe working space. Check the profile and destination drives.",
  destination:
    "Choose a fresh location on a supported local drive. Keep backups and keys outside the vault.",
  verification:
    "VibeField couldn’t check your storage, so it stopped. Check that the drive is connected, then try again.",
  operation:
    "The operation did not return a verified result. Keep both locations intact and check the vault before retrying.",
  restart:
    "The service did not reconnect. Reconnect the original drive and retry the service before making other changes.",
};
/** An outcome that means something else where nothing of the vault is at stake. */
const instead: Partial<Record<Wizard, Partial<Record<Reason, string>>>> = {
  backup: {
    operation:
      "VibeField couldn’t finish the backup. Your vault hasn’t changed. Check the destination drive, then try again.",
  },
  restore: {
    verification:
      "VibeField couldn’t check this backup. Choose the recovery key that was made with it. If that is the one you chose, the file is damaged.",
  },
};
/** A placement or a restore that stopped half way also says what to do with its two places. */
function explain(action: Wizard, reason: Reason, cause?: string) {
  const outcome = instead[action]?.[reason] ?? reasons[reason];
  if (!cause || reason === "restart") return outcome;
  return reason === "operation" && action !== "backup" ? cause + "\n\n" + outcome : cause;
}
const complete = {
  place: "The new vault is ready. Your original files are still in your profile.",
  backup: "VibeField verified the encrypted backup. Save its recovery key separately.",
  restore: "The restored copy is private and offline. Your current vault has not changed.",
};

/** One operation at a time, for one person. Main owns every path, question, pause and child process. A window asks by
 * name and reads the state back: the running operation with its step and bytes, then how it ended, which is kept for
 * that person until a window says it has shown it (`dismiss`). The window that asked may be gone by then: the services'
 * restart makes it again. The native wizards tell their own end in a native notice and keep nothing. */
export class VaultMaintenance {
  private running: { profile: string; result: Running; stop: AbortController } | null = null;
  private readonly kept = new Map<string, VaultResult>();
  constructor(
    private readonly run: VaultRunner | null,
    private readonly now: () => number = Date.now,
  ) {}
  get busy() {
    return this.running !== null;
  }
  /** The app is quitting. An operation that can still be stopped is stopped as its own Cancel stops it, and leaves
   * everything as it was. One that is switching cannot be: the quit waits for it. */
  stopForQuit() {
    if (this.running?.result.cancellable) this.running.stop.abort();
  }
  private status(profile: string): VaultResult {
    if (this.running) return this.running.result;
    return this.kept.get(profile) ?? { state: "idle" };
  }
  /** The worker's `options` for the running operation: its steps reach `status`, and Cancel reaches the worker. */
  private watched(cancellable: boolean, pace = new Pace()): Pick<VaultRun, "said" | "stop"> {
    const running = this.running;
    if (!running) return {};
    return {
      stop: running.stop.signal,
      said: (progress) => {
        if (this.running !== running) return;
        const { state, action, phase } = running.result;
        const secondsLeft = pace.left(progress, this.now());
        running.result = {
          state,
          action,
          phase,
          ...progress,
          ...(secondsLeft === undefined ? {} : { secondsLeft }),
          cancellable: cancellable && progress.step !== "switching",
        };
      },
    };
  }
  async request(request: VaultRequest, scope: VaultScope): Promise<VaultResult> {
    if (!this.run) return { state: "unavailable" };
    const { profile } = scope;
    if (request.action === "status") return this.status(profile);
    if (request.action === "dismiss") {
      this.kept.delete(profile);
      return this.status(profile);
    }
    if (request.action === "cancel") {
      if (this.running?.profile === profile && this.running.result.cancellable)
        this.running.stop.abort();
      return this.status(profile);
    }
    if (this.running) return this.running.result;
    switch (request.action) {
      case "drives":
        return this.drives(scope, this.run);
      case "choose-folder": {
        const folder = await scope.dialogs.directory("Choose a folder");
        if (!folder || !scope.current()) return { state: "cancelled" };
        return this.drives(scope, this.run, folder);
      }
      case "old-copies":
        return this.oldCopies(profile, this.run);
      case "remove-old-copy":
        return this.removeOldCopy(request.copy, scope, this.run);
      case "place":
      case "backup":
      case "restore":
        return this.wizard(request.action, scope, this.run);
      case "move":
        return this.move(request.drive, scope, this.run);
      case "export":
        return this.export(request.drive, scope, this.run);
      case "choose-import":
        return this.chooseImport(scope, this.run);
      case "import":
        return this.import(request.source, request.drive, scope, this.run);
      case "reveal": {
        const folder = this.exports.get(profile);
        if (folder && existsSync(folder)) scope.dialogs.reveal(folder);
        return this.status(profile);
      }
      default:
        return { state: "unavailable" };
    }
  }
  /** An operation a window asked for by name. Its end is kept for this person until a window dismisses it. */
  private async operate(
    action: VaultAction,
    scope: VaultScope,
    work: (at: {
      phase: (value: Phase, cancellable: boolean) => void;
      /** Throws once the person has asked to stop. */
      stopped: () => void;
      /** Stops this person's services for as long as the operation runs. They start again whatever its end. */
      pause: () => Promise<void>;
    }) => Promise<Extract<VaultResult, { state: "finished" }>>,
  ): Promise<VaultResult> {
    const current = { profile: scope.profile, stop: new AbortController() };
    const phase = (value: Phase, cancellable: boolean) => {
      this.running = {
        ...current,
        result: { state: "running", action, phase: value, cancellable },
      };
    };
    const stopped = () => {
      if (current.stop.signal.aborted) throw new VaultStopped();
    };
    let paused = false;
    const pause = async () => {
      phase("pausing", true);
      paused = true;
      await scope.pause();
      stopped();
    };
    phase("review", false);
    try {
      let result: VaultResult;
      try {
        result = await work({ phase, stopped, pause });
      } catch (error) {
        if (error instanceof Declined) return { state: "cancelled", action };
        if (error instanceof VaultStopped) result = { state: "cancelled", action };
        else if (error instanceof VaultRefusal)
          result = {
            state: "failed",
            action,
            reason: error.reason,
            ...(error.cause ? { cause: error.cause } : {}),
            ...(error.file ? { file: error.file } : {}),
          };
        else
          result = {
            state: "failed",
            action,
            reason: this.running?.result.phase === "writing" ? "operation" : "verification",
          };
      }
      if (paused) {
        phase("restarting", false);
        // The services are not back: a finished operation stands and says so, and any other end is that they are not.
        if (!(await scope.resume().catch(() => false)))
          result =
            result.state === "finished"
              ? { ...result, restarted: false }
              : { state: "failed", action, reason: "restart" };
      }
      this.kept.set(scope.profile, result);
      return result;
    } finally {
      this.running = null;
      for (const [ref, place] of this.places)
        if (place.profile === scope.profile) this.places.delete(ref);
    }
  }
  /** The drives and folders this person was last shown, by the refs they were shown under. A ref is void once an
   * operation has ended. */
  private readonly places = new Map<
    string,
    { profile: string; at: string; row: VaultDrive; volume: string | undefined }
  >();
  /** The name of the drive each person's vault was on when drives were last listed for them. */
  private readonly homes = new Map<string, string | null>();
  /** Bytes a second, by the volume a copy went to: what the next listing says of that drive. Kept while the app runs. */
  private readonly rates = new Map<string, number>();
  private async drives(scope: VaultScope, run: VaultRunner, folder?: string) {
    const { profile } = scope;
    let answer: Report;
    try {
      answer = await run(["drives", profile, ...(folder ? [folder] : [])]);
    } catch {
      return { state: "failed", reason: "verification" } as const;
    }
    const listed: Report[] = Array.isArray(answer["drives"]) ? answer["drives"].slice(0, 64) : [];
    const count = (value: unknown): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    const drives: VaultDrive[] = [];
    for (const each of listed.map((row) => row ?? {})) {
      const { place, internal, vault, free, total, format, volume } = each;
      const refused = refusals.find((word) => word === each["refused"]);
      if (
        typeof place !== "string" ||
        !isAbsolute(place) ||
        typeof internal !== "boolean" ||
        typeof vault !== "boolean" ||
        !count(free) ||
        !count(total) ||
        (each["refused"] !== undefined && !refused)
      )
        continue;
      const known = typeof volume === "string" && volume ? volume : undefined;
      const rate = known === undefined ? undefined : this.rates.get(known);
      const chosen = named(each["folder"]);
      const row: VaultDrive = {
        ref: `d${randomBytes(8).toString("hex")}`,
        name: named(each["name"]) ?? (internal ? "This computer" : shown(basename(place) || place)),
        internal,
        free,
        total,
        vault,
        ...(typeof format === "string" && format ? { format: shown(format).slice(0, 32) } : {}),
        ...(refused ? { refused } : {}),
        ...(chosen ? { folder: chosen } : {}),
        ...(rate ? { rate } : {}),
      };
      this.places.set(row.ref, { profile, at: place, row, volume: known });
      if (vault) this.homes.set(profile, row.name);
      drives.push(row);
    }
    return { state: "drives", drives } as const;
  }
  /** A move, from the window's sheet: the drive was chosen and reviewed there. A drive that cannot hold a vault, and a
   * name that is taken, are refused before anything is paused. Cancel stops it until it switches, and a move that is
   * stopped takes back what it made (fieldd's vault/move.ts). */
  private async move(ref: string, scope: VaultScope, run: VaultRunner): Promise<VaultResult> {
    const action = "move";
    const place = this.places.get(ref);
    if (!place || place.profile !== scope.profile)
      return { state: "failed", action, reason: "confirmation" };
    const { row } = place;
    if (row.refused) return { state: "failed", action, reason: "destination", cause: "drive" };
    // On this computer's own drive a vault goes where the machine keeps them, under a name of its own.
    const own = row.internal && !row.folder;
    if (own && !scope.places) return { state: "failed", action, reason: "destination" };
    const destination = own
      ? join(scope.places?.vaults ?? "", `${basename(scope.profile)}-${this.now().toString(36)}`)
      : join(place.at, "VibeField Vault");
    if (existsSync(destination))
      return { state: "failed", action, reason: "destination", cause: "taken" };
    const from = this.homes.get(scope.profile) ?? null;
    return this.operate(action, scope, async ({ phase, stopped, pause }) => {
      await pause();
      phase("checking", true);
      const plan = await run(["plan-move", scope.profile, destination], this.watched(true));
      if (plan["enoughSpace"] === false) throw new VaultRefusal("space");
      const token = plan["confirmation"];
      if (
        plan["enoughSpace"] !== true ||
        typeof token !== "string" ||
        !/^[0-9a-f]{76}$/.test(token)
      )
        throw new VaultRefusal("verification");
      const bytes = number(plan["uniqueBytes"]);
      stopped();
      phase("writing", true);
      const pace = new Pace();
      const answer = await run(["move", scope.profile, destination], {
        confirmation: token,
        ...this.watched(true, pace),
      });
      if (answer["moved"] !== true) throw new VaultRefusal("operation");
      if (place.volume && pace.copied) this.rates.set(place.volume, pace.copied);
      // The copy the move left: a person can remove it from the sheet that says the move is done.
      const operation = answer["operation"];
      let oldCopy = null;
      if (typeof operation === "string" && /^[0-9a-f-]{36}$/.test(operation)) {
        const copy = { drive: from, bytes, connected: true };
        oldCopy = { ref: `c${randomBytes(8).toString("hex")}`, ...copy };
        this.copies.set(oldCopy.ref, {
          profile: scope.profile,
          operation,
          vaultDrive: row.name,
          ...copy,
        });
      }
      return {
        state: "finished",
        action,
        restarted: true,
        moved: { from, to: row.name, bytes, oldCopy, unchecked: unchecked(plan["unchecked"]) },
      };
    });
  }
  /** Where each person's last export of this run of the app is, for showing it. */
  private readonly exports = new Map<string, string>();
  /** An export, from the window's sheet: a plain folder on the drive chosen, under the day's name. The services pause
   * until it is copied and read back. A name that is taken is refused before anything is paused. */
  private async export(ref: string, scope: VaultScope, run: VaultRunner): Promise<VaultResult> {
    const action = "export";
    const place = this.places.get(ref);
    if (!place || place.profile !== scope.profile)
      return { state: "failed", action, reason: "confirmation" };
    const { row } = place;
    if (row.refused === "read-only")
      return { state: "failed", action, reason: "destination", cause: "drive" };
    // On this computer's own drive an export goes to the person's home folder.
    const own = row.internal && !row.folder;
    if (own && !scope.places) return { state: "failed", action, reason: "destination" };
    const name = exportName(new Date(this.now()));
    const destination = join(own ? (scope.places?.exports ?? "") : place.at, name);
    if (existsSync(destination))
      return { state: "failed", action, reason: "destination", cause: "taken" };
    return this.operate(action, scope, async ({ phase, pause }) => {
      await pause();
      phase("writing", true);
      const pace = new Pace();
      const answer = await run(["export", scope.profile, destination], {
        outcome: "operation",
        ...this.watched(true, pace),
      });
      if (answer["exported"] !== true) throw new VaultRefusal("operation");
      if (place.volume && pace.copied) this.rates.set(place.volume, pace.copied);
      this.exports.set(scope.profile, destination);
      const bytes = answer["bytes"];
      return {
        state: "finished",
        action,
        restarted: true,
        exported: {
          name,
          drive: row.name,
          bytes: typeof bytes === "number" && Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : 0,
          left: left(answer["left"]),
          unchecked: unchecked(answer["unchecked"]),
        },
      };
    });
  }
  /** The exports this person chose to import, by the refs they were shown under. */
  private readonly sources = new Map<
    string,
    { profile: string; folder: string; summary: VaultImportSummary; required: number }
  >();
  /** Main's own folder picker, then the worker's look at what was chosen: nothing is paused or changed. A folder that
   * is no export, lacks a file, or cannot be imported here is said why, and so is a vault that certainly holds
   * something: an import never merges. */
  private async chooseImport(scope: VaultScope, run: VaultRunner): Promise<VaultResult> {
    const folder = await scope.dialogs.directory("Choose the folder you exported");
    if (!folder || !scope.current()) return { state: "cancelled" };
    let answer: Report;
    try {
      answer = await run(["import-check", scope.profile, folder]);
    } catch (error) {
      const said = VaultImportRefusal.safeParse(error instanceof VaultRefusal ? error.cause : "");
      return said.success
        ? { state: "refused", reason: said.data }
        : { state: "failed", reason: "verification" };
    }
    if (answer["holds"] === true) return { state: "refused", reason: "not-empty" };
    const counts = VaultCounts.safeParse(answer["counts"]);
    const name = named(answer["name"]);
    const { bytes, createdAt, required } = answer;
    const count = (value: unknown): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    if (!counts.success || !name || !count(bytes) || !count(createdAt) || createdAt === 0)
      return { state: "failed", reason: "verification" };
    for (const [ref, source] of this.sources)
      if (source.profile === scope.profile) this.sources.delete(ref);
    const summary: VaultImportSummary = {
      source: `s${randomBytes(8).toString("hex")}`,
      name,
      drive: named(answer["drive"]),
      bytes,
      createdAt,
      counts: counts.data,
    };
    this.sources.set(summary.source, {
      profile: scope.profile,
      folder,
      summary,
      required: count(required) ? required : bytes,
    });
    return { state: "chosen", summary };
  }
  /** An import: the folder chosen becomes this person's vault on the drive chosen. It replaces only a vault that holds
   * nothing, which the copy itself finds out and refuses otherwise. Main asks its one native question first, but not
   * of a person who has not finished setup: their vault is the empty one setup made. A drive that cannot hold a vault,
   * a name that is taken and too little room are refused before anything is asked or paused. */
  private async import(
    sourceRef: string,
    driveRef: string,
    scope: VaultScope,
    run: VaultRunner,
  ): Promise<VaultResult> {
    const action = "import";
    const source = this.sources.get(sourceRef);
    const place = this.places.get(driveRef);
    if (!source || !place || source.profile !== scope.profile || place.profile !== scope.profile)
      return { state: "failed", action, reason: "confirmation" };
    const { row } = place;
    if (row.refused) return { state: "failed", action, reason: "destination", cause: "drive" };
    const own = row.internal && !row.folder;
    if (own && !scope.places) return { state: "failed", action, reason: "destination" };
    const destination = own
      ? join(scope.places?.vaults ?? "", `${basename(scope.profile)}-${this.now().toString(36)}`)
      : join(place.at, "VibeField Vault");
    if (existsSync(destination))
      return { state: "failed", action, reason: "destination", cause: "taken" };
    if (row.free < source.required) return { state: "failed", action, reason: "space" };
    return this.operate(action, scope, async ({ phase, pause }) => {
      if (scope.settingUp?.() !== true) {
        const yes = await scope.dialogs.confirm(
          "Import this folder as your vault?",
          `“${source.summary.name}” is copied to ${row.name} and becomes your vault on this computer. Your vault holds nothing yet, so nothing is replaced. VibeField pauses until it’s copied and checked.`,
          "Import",
        );
        if (!yes || !scope.current()) throw new Declined();
      }
      await pause();
      phase("writing", true);
      const pace = new Pace();
      const answer = await run(["import", scope.profile, source.folder, destination], {
        outcome: "operation",
        ...this.watched(true, pace),
      });
      const counts = VaultCounts.safeParse(answer["counts"]);
      if (answer["imported"] !== true || !counts.success) throw new VaultRefusal("operation");
      if (place.volume && pace.copied) this.rates.set(place.volume, pace.copied);
      this.sources.delete(sourceRef);
      const kept = (answer["kept"] ?? {}) as { total?: unknown; items?: unknown };
      const items = Array.isArray(kept.items)
        ? kept.items.flatMap((item) => (typeof item === "string" ? [shown(item)] : [])).slice(0, 50)
        : [];
      const total = kept.total;
      return {
        state: "finished",
        action,
        restarted: true,
        imported: {
          drive: row.name,
          bytes: source.summary.bytes,
          counts: counts.data,
          kept: {
            total:
              typeof total === "number" && Number.isSafeInteger(total) && total >= items.length
                ? total
                : items.length,
            items,
          },
          left: left(answer["left"]),
          unchecked: unchecked(answer["unchecked"]),
        },
      };
    });
  }
  /** The refs this person's old copies were last listed under. A ref is void once its copy has gone, and at the next
   * listing. */
  private readonly copies = new Map<
    string,
    {
      profile: string;
      operation: string;
      drive: string | null;
      vaultDrive: string | null;
      bytes: number;
      connected: boolean;
    }
  >();
  private async oldCopies(profile: string, run: VaultRunner): Promise<VaultResult> {
    let answer: Report;
    try {
      answer = await run(["old-copies", profile]);
    } catch {
      return { state: "failed", reason: "verification" };
    }
    for (const [ref, copy] of this.copies) if (copy.profile === profile) this.copies.delete(ref);
    const vaultDrive = named((answer["vault"] as Report | undefined)?.["drive"]);
    const listed: Report[] = Array.isArray(answer["copies"]) ? answer["copies"].slice(0, 16) : [];
    const copies = [];
    for (const { operation, bytes, connected, drive } of listed.map((each) => each ?? {})) {
      if (
        typeof operation !== "string" ||
        !/^[0-9a-f-]{36}$/.test(operation) ||
        typeof bytes !== "number" ||
        !Number.isSafeInteger(bytes) ||
        bytes < 0 ||
        typeof connected !== "boolean"
      )
        continue;
      const ref = `c${randomBytes(8).toString("hex")}`;
      const copy = { drive: named(drive), bytes, connected };
      this.copies.set(ref, { profile, operation, vaultDrive, ...copy });
      copies.push({ ref, ...copy });
    }
    return { state: "old-copies", copies };
  }
  /** One native question, then the worker's preview and its removal. The vault in use is neither opened nor paused
   * (fieldd's vault/retirement.ts). Reading the old copy can be stopped; removing it cannot. */
  private async removeOldCopy(ref: string, scope: VaultScope, run: VaultRunner) {
    const action = "remove-old-copy";
    const copy = this.copies.get(ref);
    if (!copy || copy.profile !== scope.profile)
      return { state: "failed", action, reason: "confirmation" } as const;
    if (!copy.connected)
      return { state: "failed", action, reason: "verification", cause: "away" } as const;
    return this.operate(action, scope, async ({ phase, stopped }) => {
      const inUse = copy.vaultDrive
        ? `Your vault on ${copy.vaultDrive} is the one in use, checked in full.`
        : "Your vault is the one in use, checked in full.";
      const gone = copy.drive
        ? `The copy on ${copy.drive} can’t be brought back.`
        : "The old copy can’t be brought back.";
      const yes = await scope.dialogs.confirm(
        "Remove the old copy?",
        `${inUse} ${gone}`,
        "Remove",
        "Keep it",
      );
      if (!yes || !scope.current()) throw new Declined();
      phase("checking", true);
      const plan = await run(["plan-retire", scope.profile, copy.operation], this.watched(true));
      const token = plan["confirmation"];
      if (typeof token !== "string" || !/^[0-9a-f]{76}$/.test(token))
        throw new VaultRefusal("verification");
      stopped();
      phase("writing", false);
      const answer = await run(["retire", scope.profile, copy.operation], {
        confirmation: token,
        ...this.watched(false),
      });
      if (answer["removed"] !== true) throw new VaultRefusal("operation");
      this.copies.delete(ref);
      const freed = answer["uniqueBytes"];
      const bytes = typeof freed === "number" && Number.isSafeInteger(freed) ? freed : copy.bytes;
      return { state: "finished", action, restarted: true, removed: { drive: copy.drive, bytes } };
    });
  }
  /** Native confirmation outlives renderer reconnects. The renderer never owns the stop, preview, destination,
   * authorization or the child process. */
  private async wizard(action: Wizard, scope: VaultScope, run: VaultRunner): Promise<VaultResult> {
    const current = { profile: scope.profile, stop: new AbortController() };
    const phase = (value: Phase) => {
      this.running = {
        ...current,
        result: { state: "running", action, phase: value, cancellable: false },
      };
    };
    const { dialogs } = scope;
    let held = false;
    let result: VaultResult = { state: "cancelled" };
    let destination = "";
    let explainedSpace = false;
    let notes: string[] = [];
    let cause: string | undefined;
    const work = async (): Promise<VaultResult> => {
      const caps = await run(["capabilities"]);
      if (caps["version"] !== 1 || caps["maintenance"] !== true) return { state: "unavailable" };
      if (!scope.current()) return { state: "cancelled" };
      const archive =
        action === "restore" ? await dialogs.file("Choose a VibeField backup", "vfbackup") : null;
      if ((action === "restore" && !archive) || !scope.current()) return { state: "cancelled" };
      const keyFile =
        action === "restore"
          ? await dialogs.file("Choose the separate recovery key", "vfkey")
          : null;
      if ((action === "restore" && !keyFile) || !scope.current()) return { state: "cancelled" };
      const parent = await dialogs.directory(
        action === "backup"
          ? "Choose a folder for the encrypted backup"
          : action === "restore"
            ? "Choose a folder for the private recovery"
            : "Choose a folder for your new vault",
      );
      if (!parent || !scope.current()) return { state: "cancelled" };
      // The picker only selects a parent. A child of the active profile
      // could turn a private recovery into live data on a future boot.
      if (action === "restore") {
        const part = relative(scope.profile, parent);
        if (!isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep))
          throw new VaultRefusal("destination");
      }
      const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
      destination = join(
        parent,
        action === "backup"
          ? "VibeField " + stamp + ".vfbackup"
          : action === "restore"
            ? "VibeField Recovery " + stamp
            : "VibeField Vault",
      );
      let key = keyFile;
      if (action === "backup") {
        const privateFolder = await dialogs.directory(
          "Choose a separate private folder for the recovery key",
        );
        if (!privateFolder || !scope.current()) return { state: "cancelled" };
        if (parent === privateFolder) throw new VaultRefusal("destination");
        key = join(privateFolder, "VibeField " + stamp + ".vfkey");
      }
      if (action !== "restore") {
        if (
          !(await dialogs.confirm(
            "Pause this user’s services for a storage check?",
            "Finish agent runs and close terminals first. History, app data and shared links will pause while VibeField checks the drive and shows an estimate. You can cancel before copying. Services restart afterwards.",
            "Pause and check",
          )) ||
          !scope.current()
        )
          return { state: "cancelled" };
        phase("pausing");
        held = true;
        await scope.pause();
      }
      if (!scope.current()) return { state: "cancelled" };
      phase("checking");
      const args =
        action === "restore"
          ? [archive!, key!, destination]
          : action === "backup"
            ? [scope.profile, destination, key!]
            : [scope.profile, destination];
      const plan = {
        place: "plan-migration",
        backup: "plan-backup",
        restore: "verify",
      };
      const report =
        action === "restore"
          ? await run(["verify", ...args], { activeProfile: scope.profile })
          : await run([plan[action], ...args], this.watched(false));
      const token = report["confirmation"];
      const detail = preview(action, report, destination, key);
      if (!scope.current()) return { state: "cancelled" };
      if (report["enoughSpace"] === false) {
        await dialogs.notice(
          "More space is needed",
          [detail, ...fullest(report), reasons.space].join("\n\n"),
        );
        explainedSpace = true;
        return { state: "failed", reason: "space" };
      }
      if (
        report["enoughSpace"] !== true ||
        typeof token !== "string" ||
        !/^[0-9a-f]{76}$/.test(token)
      )
        throw new VaultRefusal("verification");
      phase("review");
      if (
        !(await dialogs.confirm(captions[action] + "?", detail, captions[action])) ||
        !scope.current()
      )
        return { state: "cancelled" };
      phase("writing");
      const answer =
        action === "restore"
          ? await run(["restore", ...args], { confirmation: token, activeProfile: scope.profile })
          : await run([action === "place" ? "migrate" : action, ...args], {
              confirmation: token,
              ...this.watched(false),
            });
      if (
        action === "place"
          ? answer["migrated"] !== true
          : action === "backup"
            ? typeof answer["snapshot"] !== "string"
            : answer["restored"] !== true || answer["private"] !== true
      )
        throw new VaultRefusal("operation");
      // The person can have written in a spark's folder while the question was open.
      if (action === "backup") notes = [...leftOut(answer), ...asItIs(answer)];
      return { state: "finished", action, restarted: true };
    };
    phase("choosing");
    try {
      try {
        result = await work();
      } catch (error) {
        if (error instanceof VaultRefusal) cause = error.says;
        result = {
          state: "failed",
          reason:
            error instanceof VaultRefusal
              ? error.reason
              : this.running?.result.phase === "writing"
                ? "operation"
                : "verification",
        };
      } finally {
        if (held) {
          phase("restarting");
          if (!(await scope.resume().catch(() => false))) {
            result =
              result.state === "finished"
                ? { ...result, restarted: false }
                : { state: "failed", reason: "restart" };
          }
        }
      }
      if (scope.attached?.() ?? scope.current()) {
        if (result.state === "finished")
          await dialogs
            .notice(
              "Storage operation complete",
              [
                complete[action],
                destination,
                ...notes,
                ...(result.restarted ? [] : [reasons.restart]),
              ].join("\n\n"),
            )
            .catch(() => {});
        if (result.state === "failed" && (!explainedSpace || result.reason !== "space"))
          await dialogs
            .notice("Storage needs attention", explain(action, result.reason, cause))
            .catch(() => {});
      }
      return result;
    } finally {
      this.running = null;
    }
  }
}
