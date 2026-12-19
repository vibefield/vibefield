import { isAbsolute, join, relative, sep } from "node:path";
import {
  type VaultAction,
  type VaultRequest,
  type VaultResult,
  VaultStep,
} from "@vibefield/contracts";

export interface VaultDialogs {
  directory(title: string): Promise<string | null>;
  file(title: string, extension: string): Promise<string | null>;
  confirm(message: string, detail: string, button: string): Promise<boolean>;
  notice(message: string, detail: string): Promise<void>;
}

type Running = Extract<VaultResult, { state: "running" }>;
type Phase = Running["phase"];
type Reason = Extract<VaultResult, { state: "failed" }>["reason"];
/** The operations main runs as a native wizard of its own. */
type Wizard = Extract<VaultAction, "place" | "move" | "backup" | "restore">;
type Report = Record<string, unknown>;
/** A step of the worker's and its bytes, as it says them while it works (fieldd's vault/progress.ts). */
export type VaultProgress = { step: VaultStep; done?: number; total?: number };
export interface VaultRun {
  confirmation?: string;
  activeProfile?: string;
  said?: (progress: VaultProgress) => void;
  /** Aborted: the worker is asked to stop. It answers as stopped, or finishes what can no longer be stopped. */
  stop?: AbortSignal;
}
export type VaultRunner = (args: readonly string[], options?: VaultRun) => Promise<Report>;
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
  const word = /^Vault operation failed \[([a-z]+)\]$/.exec(said.trim())?.[1] ?? "";
  if (word === "stopped") return new VaultStopped();
  const cause = causes.get(word);
  return new VaultRefusal(
    outcomes.find((each) => each === word) ?? outcome,
    cause && typeof file === "string" ? cause + "\n\n" + shown(file) : cause,
  );
}

export class VaultRefusal extends Error {
  constructor(
    readonly reason: Reason,
    /** The cause, when it is known, in place of the outcome's own sentence. */
    readonly says?: string,
  ) {
    super(reason);
  }
}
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
  left({ step, done, total }: VaultProgress, now: number): number | undefined {
    if (done === undefined || total === undefined) return undefined;
    if (this.from?.step !== step || done < this.from.done) this.from = { step, at: now, done };
    const seconds = (now - this.from.at) / 1000;
    const moved = done - this.from.done;
    if (seconds < 5 || moved <= 0) return undefined;
    return Math.ceil((total - done) / (moved / seconds));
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
  move: "Move vault",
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
  if (action === "place" || action === "move") {
    if (action === "move") detail.push(...asItIs(report));
    if (action === "place")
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
/** A move or a restore that stopped half way also says what to do with its two places. */
function explain(action: Wizard, reason: Reason, cause?: string) {
  const outcome = instead[action]?.[reason] ?? reasons[reason];
  if (!cause || reason === "restart") return outcome;
  return reason === "operation" && action !== "backup" ? cause + "\n\n" + outcome : cause;
}
const complete = {
  place: "The new vault is ready. Your original files are still in your profile.",
  move: "VibeField switched to the verified vault. Keep the original copy until you have checked the new one.",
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
  private status(profile: string): VaultResult {
    if (this.running) return this.running.result;
    return this.kept.get(profile) ?? { state: "idle" };
  }
  /** The worker's `options` for the running operation: its steps reach `status`, and Cancel reaches the worker. */
  private watched(cancellable: boolean): Pick<VaultRun, "said" | "stop"> {
    const running = this.running;
    if (!running) return {};
    const pace = new Pace();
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
      case "place":
      case "backup":
      case "restore":
        return this.wizard(request.action, scope, this.run);
      case "move":
        return request.drive ? { state: "unavailable" } : this.wizard("move", scope, this.run);
      default:
        return { state: "unavailable" };
    }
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
        move: "plan-move",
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
          : action === "move"
            ? answer["moved"] !== true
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
