import { isAbsolute, join, relative, sep } from "node:path";
import type { VaultAction, VaultRequest, VaultResult } from "@vibefield/contracts";

export interface VaultDialogs {
  directory(title: string): Promise<string | null>;
  file(title: string, extension: string): Promise<string | null>;
  confirm(message: string, detail: string, button: string): Promise<boolean>;
  notice(message: string, detail: string): Promise<void>;
}

type Phase = Extract<VaultResult, { state: "running" }>["phase"];
type Reason = Extract<VaultResult, { state: "failed" }>["reason"];
type Report = Record<string, unknown>;
export type VaultRunner = (
  args: readonly string[],
  confirmation?: string,
  activeProfile?: string,
) => Promise<Report>;
export interface VaultScope {
  readonly profile: string;
  readonly dialogs: VaultDialogs;
  current(): boolean;
  /** The authorized restart deliberately replaces the renderer frame. */
  attached?(): boolean;
  pause(): Promise<void>;
  resume(): Promise<boolean>;
}

export class VaultRefusal extends Error {
  constructor(readonly reason: Reason) {
    super(reason);
  }
}
function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new VaultRefusal("verification");
  return value;
}
function amount(bytes: number) {
  const power = Math.min(4, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)));
  return (
    new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(bytes / 1024 ** power) +
    " " +
    ["bytes", "KiB", "MiB", "GiB", "TiB"][power]
  );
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
]);
/** A name is the person's, or a program's: one that holds a line break could write a line of its own in this window. */
function shown(path: string) {
  const name = [...path.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "\uFFFD")];
  return name.length > 80
    ? name.slice(0, 39).join("") + "…" + name.slice(-40).join("")
    : name.join("");
}
/** What the backup could not take, the first of it by name. Empty when it took everything. */
function leftOut(report: Report): string[] {
  const left = report["left"] as { total?: unknown; items?: unknown } | undefined;
  const total = number(left?.total);
  if (total === 0) return [];
  if (!Array.isArray(left?.items)) throw new VaultRefusal("verification");
  const lines = left.items.slice(0, 5).map((item: { path?: unknown; why?: unknown } | null) => {
    const why = whys.get(String(item?.why));
    if (typeof item?.path !== "string" || !why) throw new VaultRefusal("verification");
    return shown(item.path) + " · " + why;
  });
  if (total > lines.length) lines.push("and " + (total - lines.length) + " more");
  const head = "Left out of this backup: " + total + (total === 1 ? " item" : " items");
  return [[head, ...lines].join("\n")];
}
const captions = {
  place: "Create vault",
  move: "Move vault",
  backup: "Create backup",
  restore: "Restore private copy",
};

function preview(action: VaultAction, report: Report, destination: string, key: string | null) {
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
      "In this backup\nYour boards and their pictures, sparks, flow runs, plugin data, History, app records, and published apps and pages. Your settings, terminal settings, agent profiles, MCP servers, skills, spark folders and flow scripts. A key you keep in a file of a skill or a spark folder goes with it.",
      "Not in it\nSign-ins, saved keys, plugins you installed and permissions you gave. Your theme and the Godview look. Folders that can be rebuilt, such as node_modules.",
      ...leftOut(report),
      "New recovery key\n" + key,
      "Keep the key safe and separate. Without it you cannot restore this encrypted backup.",
    );
  } else {
    const created = number(report["createdAt"]);
    if (!Number.isFinite(new Date(created).getTime())) throw new VaultRefusal("verification");
    detail.push(
      "Backup from " + new Date(created).toLocaleString() + " · " + amount(number(report["bytes"])),
      ...leftOut(report),
      "Only restore a backup you own. This creates an offline copy for review. Your active data stays in place. No accounts are signed in or links shared.",
    );
  }
  return detail.join("\n\n");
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
    "The storage or backup could not be verified. Check the selected drive and recovery key.",
  operation:
    "The operation did not return a verified result. Keep both locations intact and check the vault before retrying.",
  restart:
    "The service did not reconnect. Reconnect the original drive and retry the service before making other changes.",
};
const complete = {
  place: "The new vault is ready. Your original files are still in your profile.",
  move: "VibeField switched to the verified vault. Keep the original copy until you have checked the new one.",
  backup: "VibeField verified the encrypted backup. Save its recovery key separately.",
  restore: "The restored copy is private and offline. Your current vault has not changed.",
};

/** Native confirmation outlives renderer reconnects. The renderer never
 * owns the stop, preview, destination, authorization or the child process. */
export class VaultMaintenance {
  private progress: VaultResult = { state: "idle" };
  constructor(private readonly run: VaultRunner | null) {}
  get busy() {
    return this.progress.state === "running";
  }
  async request(request: VaultRequest, scope: VaultScope): Promise<VaultResult> {
    const run = this.run;
    if (!run) return { state: "unavailable" };
    if (request.action === "status" || this.busy) return this.progress;
    const action = request.action;
    const phase = (value: Phase) => {
      this.progress = { state: "running", action, phase: value };
    };
    const { dialogs } = scope;
    let held = false;
    let result: VaultResult = { state: "cancelled" };
    let destination = "";
    let explainedSpace = false;
    let left: string[] = [];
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
          ? await run(["verify", ...args], undefined, scope.profile)
          : await run([plan[action], ...args]);
      const token = report["confirmation"];
      const detail = preview(action, report, destination, key);
      if (!scope.current()) return { state: "cancelled" };
      if (report["enoughSpace"] === false) {
        await dialogs.notice("More space is needed", detail + "\n\n" + reasons.space);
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
          ? await run(["restore", ...args], token, scope.profile)
          : await run([action === "place" ? "migrate" : action, ...args], token);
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
      if (action === "backup") left = leftOut(answer);
      return { state: "finished", action, restarted: true };
    };
    phase("choosing");
    try {
      try {
        result = await work();
      } catch (error) {
        result = {
          state: "failed",
          reason:
            error instanceof VaultRefusal
              ? error.reason
              : this.progress.state === "running" && this.progress.phase === "writing"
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
                ...left,
                ...(result.restarted ? [] : [reasons.restart]),
              ].join("\n\n"),
            )
            .catch(() => {});
        if (result.state === "failed" && (!explainedSpace || result.reason !== "space"))
          await dialogs.notice("Storage needs attention", reasons[result.reason]).catch(() => {});
      }
      return result;
    } finally {
      this.progress = { state: "idle" };
    }
  }
}
