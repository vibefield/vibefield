import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  type DeleteAllPhase,
  type DeleteAllRequest,
  type DeleteAllResult,
  LAYOUT,
  type UserRecord,
} from "@vibefield/contracts";
import { type Logger, pairLogRoot, resolvePlatformLogRoot } from "@vibefield/logging";
import {
  assertPersonRoot,
  DELETION_MARKER,
  type DeletionMarker,
  type DeletionVault,
  deletionMarkerPath,
  type PendingDeletion,
  pendingDeletions,
  readDeletionMarker,
  readUsersFile,
  releasePerson,
  removeEmptiedFolder,
  removeTreeContents,
  UsersError,
  VAULT_BINDING_FILES,
  writeDeletionMarker,
} from "@vibefield/users";
import { appsStandingOutside } from "./installed-apps/record";
import type { OwnerCheck } from "./owner-check";
import type { VaultRunner } from "./vault-maintenance";

// Delete all data (2026-12-19): ONE person removes everything VibeField keeps for them on this computer, after the
// system's own owner check, and VibeField starts again from its welcome as a new person.
//
// WHAT GOES, each from the person's own records and nowhere else:
//  · their vault, wherever its binding says it is, removed by the offline worker (fieldd's vault/deletion.ts) only
//    while the folder there proves to be that vault;
//  · their root, `<VibeField root>/users/<fuid>`: settings, sign-ins kept in it, the agents' own folders, the sparks'
//    folders, browser profiles, previews, caches, registries, the link to their account;
//  · their daemons' logs, `<log root>/users/<fuid>`, where that folder is this data root's own (`logsAreOurs`);
//  · their record in users.json;
//  · the apps they installed from VibeField, to the Trash, by the installed-apps writer's own removal, in the run that
//    began the deletion (`DeletionScope.uninstallApps`). What that cannot move stays, and is said.
// What the product window's own storage kept of them goes at the next window's start (field-app's
// window-leftovers.ts, for the person who stands in their place).
// WHAT STAYS, and the sheet says so: other people on this computer and what all of them share (the keychain's one
// VibeField item, this computer's own settings, the storage each app's and page's window keeps, which is keyed by the
// app and not by a person); what an agent's own program keeps outside VibeField (its folder in the home directory, a
// sign-in it put in the keychain); an old copy a move of the vault left behind; the person's other computers.
//
// THE ORDER. Nothing is removed until the worker's `delete` has written its marker into the person's root with the
// vault attached. Before that every refusal restarts the person's pair and leaves them whole. After it there is no
// way back and no state in which they are usable: fieldd refuses a marked root, and the two steps below are run, here
// and again at every start, until nothing is left:
//  · `releaseMarked` takes the person out of users.json and puts a new person in their place. It is the ONE step a
//    start waits for before it resolves who is attached, so a marked person is never attached again;
//  · `removeMarked` removes the vault, the root and the logs. At a start it goes on BESIDE the start: a large vault,
//    or a drive that hangs, never keeps VibeField from opening for anyone.

export type DeletionLog = Pick<Logger, "info" | "warn">;

export interface FinishPorts {
  /** The canonical VibeField root (users.json lies here). */
  readonly rootReal: string;
  /** The log root. One person's daemons log at `users/<fuid>` under it. */
  readonly logRoot: string;
  /** Whether `users/<fuid>` under the log root is this data root's own to remove (`logsAreOurs`). */
  readonly logsOurs: boolean;
  /** The offline worker. Null in a build without one: a vault then waits for a build that has it. */
  readonly run: VaultRunner | null;
  readonly log: DeletionLog;
  /** A start's: its worker's `finish-delete` calls, the vaults' own removal, are followed here, so Eject waits for
   * them; never the roots' sweeps or the logs (2026-12-20). */
  readonly removals?: StartRemovals;
}

/** A person's number is theirs within ONE data root, and the platform's log folder is shared by every data root this
 * account runs VibeField on: a copy started on a data root of its own (`FIELDD_DATA_DIR`) that logs to the platform's
 * folder logs its person 1 beside the installed app's person 1. So a pair's logs are left (and counted as left) only
 * when the data root was set by the environment AND the log root is the platform's shared folder; otherwise they are
 * this data root's own to remove (the installed app; a smoke's `<data root>/logs`; `pnpm dev`'s `FIELD_LOG_DIR`,
 * chosen for that one run). The two log roots are compared as the disk has them; one that cannot be read is left.
 * The exposure, in both directions: any two data roots that log into the same folder make each root's person N the
 * other's. The rule above keeps a copy on a data root of its own from removing the installed app's logs; it does not
 * keep the installed app (no `FIELDD_DATA_DIR`, so its logs are its own) from removing that copy's person N's logs in
 * the platform's folder, open files of a running pair among them; nor two `FIELD_LOG_DIR`s pointed by hand at one
 * folder (honoured only in a development run). Telling them apart needs a mark of which data root wrote a
 * `users/<n>` folder, which nothing writes (2026-12-20). */
export function logsAreOurs(input: {
  /** The log root this run writes under. */
  readonly logRoot: string;
  readonly env?: NodeJS.ProcessEnv;
  /** The platform's own log folder, the one every data root of this account shares. */
  readonly platformLogRoot?: string;
}): boolean {
  if (!(input.env ?? process.env)["FIELDD_DATA_DIR"]) return true;
  const real = (path: string): string | null => {
    try {
      return realpathSync.native(path);
    } catch {
      return null;
    }
  };
  const logRoot = real(input.logRoot);
  return logRoot !== null && logRoot !== real(input.platformLogRoot ?? resolvePlatformLogRoot());
}

/** What of a deleted person still holds something after a try, and where, for the person to read. */
export type Holding =
  /** the vault, on a drive that is not connected, or at a place that is no longer that vault */
  | { readonly what: "drive"; readonly where: string | null }
  /** the vault, which would not go */
  | { readonly what: "vault"; readonly where: string | null }
  /** their folder, which still holds files that would not go */
  | { readonly what: "folder"; readonly where: string }
  /** their daemons' logs, which would not go */
  | { readonly what: "logs"; readonly where: string };

interface Removed {
  readonly successor: UserRecord;
  /** How many apps installed from VibeField still stand in Applications: nothing later can move them. */
  readonly apps: number;
  /** Where the person's daemons' logs stay on purpose: they are not this data root's own to remove (`logsAreOurs`),
   * since another copy of VibeField may write there. Never tried, never counted in what a try left, and so never part
   * of a stall or the offer to stop trying (2026-12-20). On a `done`, only the try that ends the deletion carries it:
   * the run that began it says nothing the next start will say. */
  readonly logsStay?: string;
}

export type FinishOutcome =
  /** Nothing of the person is left to remove, or (the run that began it) nothing but the marker in its emptied root. */
  | ({ readonly state: "done" } & Removed)
  /** The person is gone from users.json and something of theirs could not be removed yet. `stalled`: how many starts
   * in a row left as much as the try before them. */
  | ({
      readonly state: "waiting";
      readonly holds: readonly Holding[];
      readonly stalled: number;
      readonly root: Pick<PendingDeletion, "fuid" | "userRoot">;
    } & Removed)
  /** At a start, the person could not be taken off users.json, so nothing was removed and their data stays closed
   * (fieldd refuses a marked root). `why`: `unreadable`, the marker or the root is not what a deletion writes; `list`,
   * users.json could not be changed now (2026-12-20). Main says it in a box of its own. */
  | { readonly state: "unreleased"; readonly why: Unreleased["unreleased"] }
  /** The removal itself stopped on something it did not expect: logged, and tried again at the next start. */
  | { readonly state: "refused" };

interface Released {
  readonly pending: PendingDeletion;
  readonly marker: DeletionMarker;
  readonly successor: UserRecord;
}

/** Why a marked person could not leave users.json: `unreadable`, the marker or the root is not what a deletion writes
 * (it authorizes nothing); `list`, users.json could not be changed now. */
export interface Unreleased {
  readonly unreleased: "unreadable" | "list";
}

/** Step one: the record leaves users.json and a new person takes its place. `Unreleased` when the marker or the root
 * is not what a deletion wrote, or the record could not leave now: nothing was touched, on the disk or in users.json. */
export async function releaseMarked(
  pending: PendingDeletion,
  ports: Pick<FinishPorts, "rootReal" | "log">,
): Promise<Released | Unreleased> {
  const { rootReal, log } = ports;
  const marker = pending.marker;
  if (marker === null) {
    log.warn("desktop.delete.marker_unusable", "A deletion marker could not be used", {
      fuid: pending.fuid,
    });
    return { unreleased: "unreadable" };
  }
  try {
    if (assertPersonRoot(rootReal, pending.userRoot) !== pending.fuid)
      return { unreleased: "unreadable" };
    const { successor } = await releasePerson(
      rootReal,
      {},
      { fuid: pending.fuid, userId: marker.userId },
    );
    return { pending, marker, successor };
  } catch (error) {
    log.warn("desktop.delete.refused", "A marked root was left as it is", {
      fuid: pending.fuid,
      error: String(error),
    });
    // a root or a record that is not this deletion's authorizes nothing; anything else is the list's own failure
    return {
      unreleased:
        error instanceof UsersError && error.kind === "deletion-refused" ? "unreadable" : "list",
    };
  }
}

function reread(profile: string): DeletionMarker | null {
  try {
    return readDeletionMarker(profile);
  } catch {
    return null;
  }
}

/** Where the binding says the vault is, for the person to read. Never acted on: the worker reads and proves it. */
function vaultPlace(profile: string): string | null {
  try {
    const binding: unknown = JSON.parse(
      readFileSync(join(profile, VAULT_BINDING_FILES[0]), "utf8"),
    );
    const root = (binding as { root?: unknown } | null)?.root;
    return typeof root === "string" ? root : null;
  } catch {
    return null;
  }
}

/** One person's daemons' logs: exactly `<log root>/users/<fuid>`, or nothing. Never the log root itself, which is
 * where a root of any other shape logs. The log root is made canonical first: the remover takes no path with a link
 * in it, and a home folder can be reached through one. Logs that are not this data root's own are left as they are
 * and answered as `stay`, never as a hold. A logs folder that is the person's root, lies in it or holds it is never
 * removed as logs (2026-12-20): a log root set by hand inside the data root (a development run's `FIELD_LOG_DIR`) can
 * make `users/<fuid>` the root itself, and only the root's own sweep keeps the marker and the files that say where the
 * vault is. */
async function removeLogs(
  ports: Pick<FinishPorts, "logRoot" | "logsOurs">,
  profile: string,
  fuid: number,
): Promise<Holding | { readonly stay: string } | null> {
  let base: string;
  try {
    base = realpathSync.native(ports.logRoot);
  } catch {
    return null; // no log root at all: nothing was ever logged there
  }
  const logs = pairLogRoot(base, profile);
  if (logs === base || logs !== join(base, ...LAYOUT.USERS_DIR, String(fuid))) return null;
  if (lstatSync(logs, { throwIfNoEntry: false }) === undefined) return null;
  let person: string;
  try {
    person = realpathSync.native(profile);
  } catch {
    return null;
  }
  if (within(logs, person) || within(person, logs)) return null;
  if (!ports.logsOurs) return { stay: logs };
  const { left } = await removeTreeContents(logs);
  return left > 0 || !(await removeEmptiedFolder(logs)) ? { what: "logs", where: logs } : null;
}

/** `path` is `folder` or lies in it. */
function within(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Step two: the vault, the root, the logs, from wherever an earlier try stopped, and (`final`) the marker and the
 * emptied root. `final` is false only for the run that began the deletion: this process may still hold files of the
 * root open, so the marker stays until a start that never opened anything of that person's sweeps the root once more.
 *
 * `apps`: awaited after the vault and before the root goes, since the installed apps' record lies in the root. The
 * run that began the deletion hands its uninstall here; a start counts what the record still names. */
export async function removeMarked(
  released: Released,
  ports: FinishPorts,
  options: {
    readonly final: boolean;
    readonly onPhase?: (phase: "vault" | "rest") => void;
    readonly apps?: () => Promise<number>;
  },
): Promise<FinishOutcome> {
  const { log } = ports;
  const { pending, marker, successor } = released;
  const profile = pending.userRoot;
  const fuid = pending.fuid;

  options.onPhase?.("vault");
  let vault: DeletionVault | "away" = marker.vault;
  const place = vault === "bound" ? vaultPlace(profile) : null;
  if (vault === "bound") {
    try {
      if (ports.run === null) throw new Error("this build has no storage worker");
      const call = ports.run(["finish-delete", profile], { activeProfile: profile });
      const answer = await (ports.removals?.follow(call) ?? call);
      const said = answer["vault"];
      if (said !== "removed" && said !== "none" && said !== "away" && said !== "unread")
        throw new Error("the storage worker gave no answer");
      // a drive that is there and could not be read now: the vault stays, and the next start tries it again
      vault = said === "unread" ? "bound" : said;
    } catch (error) {
      log.warn("desktop.delete.vault_unfinished", "A vault could not be removed yet", {
        fuid,
        error: String(error),
      });
      // The worker may have finished and been stopped before it said so: its marker is what it did.
      vault = reread(profile)?.vault === "removed" ? "removed" : "bound";
    }
  }
  const vaultGone = vault === "removed" || vault === "none";
  const holds: Holding[] = [];
  if (!vaultGone) holds.push({ what: vault === "away" ? "drive" : "vault", where: place });

  const apps = await (options.apps ?? (() => appsStandingOutside(profile)))().catch(() => 0);

  options.onPhase?.("rest");
  let left = vaultGone ? 0 : 1;
  try {
    // Until the vault is gone, the files that say where it is and prove it stay: nothing else knows.
    const keep = vaultGone ? [DELETION_MARKER] : [DELETION_MARKER, ...VAULT_BINDING_FILES];
    const swept = await removeTreeContents(profile, { keep });
    if (swept.left > 0) holds.push({ what: "folder", where: profile });
    left += swept.left;
  } catch (error) {
    holds.push({ what: "folder", where: profile });
    left += 1;
    log.warn("desktop.delete.root_unfinished", "A person's root could not be emptied yet", {
      fuid,
      error: String(error),
    });
  }
  let logsStay: string | undefined;
  try {
    const logs = await removeLogs(ports, profile, fuid);
    if (logs !== null && "stay" in logs) logsStay = logs.stay;
    else if (logs !== null) {
      holds.push(logs);
      left += 1;
    }
  } catch (error) {
    left += 1;
    log.warn("desktop.delete.logs_unfinished", "A person's logs could not be removed yet", {
      fuid,
      error: String(error),
    });
  }

  if (left === 0 && options.final) {
    const names = readdirSync(profile);
    if (names.length === 1 && names[0] === DELETION_MARKER) {
      await unlink(deletionMarkerPath(profile));
      if (!(await removeEmptiedFolder(profile))) {
        log.warn("desktop.delete.root_left", "An emptied root would not be removed", { fuid });
      }
    } else {
      holds.push({ what: "folder", where: profile });
      left += 1;
    }
  }
  if (left === 0) {
    log.info("desktop.delete.finished", "Everything of one person was removed from this computer", {
      fuid,
      final: options.final,
      apps,
    });
    return {
      state: "done",
      successor,
      apps,
      ...(logsStay !== undefined && options.final ? { logsStay } : {}),
    };
  }

  // What this try left is kept on the marker, so the next is measured against it. A start that leaves as much as the
  // try before it removed nothing: a stray file a person's own look into the folder made does not count as progress.
  const before = reread(profile) ?? marker;
  const stalled =
    options.final && before.left !== undefined && left >= before.left
      ? (before.stalled ?? 0) + 1
      : 0;
  try {
    writeDeletionMarker(profile, {
      version: 1,
      userId: before.userId,
      vault: before.vault,
      left,
      ...(stalled > 0 ? { stalled } : {}),
    });
  } catch (error) {
    log.warn("desktop.delete.marker_unwritten", "What a try left could not be kept on the marker", {
      fuid,
      error: String(error),
    });
  }
  log.warn("desktop.delete.waiting", "Something of a deleted person is still there", {
    fuid,
    holds: holds.map((each) => each.what),
    left,
    stalled,
  });
  return {
    state: "waiting",
    successor,
    apps,
    ...(logsStay !== undefined ? { logsStay } : {}),
    holds,
    stalled,
    root: { fuid, userRoot: profile },
  };
}

/** At every start, before the attached person is resolved. It resolves once every marked person's record has left
 * users.json, and that is all a start waits for. The removal goes on beside the start: `rest` resolves when it ends,
 * with one outcome per marked root, in fuid order. Never throws, and `rest` never rejects. */
export async function finishDeletions(
  ports: FinishPorts,
): Promise<{ readonly rest: Promise<FinishOutcome[]> }> {
  const { log } = ports;
  let pending: PendingDeletion[];
  try {
    pending = pendingDeletions(ports.rootReal);
  } catch (error) {
    log.warn("desktop.delete.scan_failed", "The users folder could not be read for markers", {
      error: String(error),
    });
    return { rest: Promise.resolve([]) };
  }
  const released: (Released | Unreleased)[] = [];
  for (const each of pending) released.push(await releaseMarked(each, ports));
  const rest = (async () => {
    const outcomes: FinishOutcome[] = [];
    for (const each of released) {
      if ("unreleased" in each) {
        outcomes.push({ state: "unreleased", why: each.unreleased });
        continue;
      }
      try {
        outcomes.push(await removeMarked(each, ports, { final: true }));
      } catch (error) {
        log.warn("desktop.delete.unfinished", "A deletion could not go on at this start", {
          fuid: each.pending.fuid,
          error: String(error),
        });
        outcomes.push({ state: "refused" });
      }
    }
    return outcomes;
  })();
  return { rest };
}

/** A start removes what earlier deletions left beside the start (`finishDeletions`' rest), and the vault's own
 * removal is a run of the worker on a drive: while one runs, Eject waits for it, as it waits for this run's deletion.
 * Only that call is followed (`FinishPorts.removals`), never a root's sweep or the logs, so an Eject waits on a vault
 * being removed and on nothing else a deletion leaves (2026-12-20). */
export class StartRemovals {
  private count = 0;
  get running(): boolean {
    return this.count > 0;
  }
  /** Follow one call until it ends, either way, and answer it as it is. */
  follow<T>(work: Promise<T>): Promise<T> {
    this.count += 1;
    const done = () => {
      this.count -= 1;
    };
    void work.then(done, done);
    return work;
  }
}

/** Stop trying: the marker and the three files that say where the vault is go, and what is left is a folder nothing
 * lists. Only for a person who has left users.json, and only on the person's own word (`sayUnfinished`). The binding
 * files go first and the marker last, so a stop half way is still a marked root. */
export async function abandonDeletion(
  root: Pick<PendingDeletion, "fuid" | "userRoot">,
  ports: Pick<FinishPorts, "rootReal" | "log">,
): Promise<boolean> {
  try {
    if (assertPersonRoot(ports.rootReal, root.userRoot) !== root.fuid) return false;
    if (readDeletionMarker(root.userRoot) === null) return false;
    if (readUsersFile(ports.rootReal)?.users.some((user) => user.fuid === root.fuid) !== false)
      return false;
    for (const name of [...VAULT_BINDING_FILES, DELETION_MARKER]) {
      await unlink(join(root.userRoot, name)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    await removeEmptiedFolder(root.userRoot);
    ports.log.info("desktop.delete.abandoned", "A deletion that could not finish was given up", {
      fuid: root.fuid,
    });
    return true;
  } catch (error) {
    ports.log.warn("desktop.delete.abandon_failed", "A deletion could not be given up", {
      fuid: root.fuid,
      error: String(error),
    });
    return false;
  }
}

/** A path is the person's, or a program's: one that holds a line break could write a line of its own in the box. */
function shown(path: string): string {
  return path.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "�");
}

export interface UnfinishedBox {
  readonly message: string;
  readonly detail: string;
  /** True once a second start in a row removed nothing: the box stops promising, and offers to stop trying. */
  readonly offerStop: boolean;
}

/** What `apps` adds to any box, and what its own box says (DESIGN.md §8 "Settings → Storage: Delete all data"). */
export const APPS_STAY =
  "The apps installed from VibeField stay in Applications until they are moved to the Trash.";

/** What logs left on purpose add to the end of any box, and what their own box says (2026-12-20). */
export const logsStayWords = (folder: string): string =>
  `The logs stay at ${shown(folder)}: another copy of VibeField on this Mac may write there.`;

/** What main says, in a window of its own, of a deletion that could not finish at once. Null when there is nothing to
 * say. Every sentence is DESIGN.md §8's ("Settings → Storage: Delete all data"). */
export function unfinishedWords(outcome: FinishOutcome): UnfinishedBox | null {
  if (outcome.state === "refused") return null;
  if (outcome.state === "unreleased")
    return {
      message: "VibeField couldn’t finish a deletion",
      detail:
        outcome.why === "list"
          ? "VibeField couldn’t update its list of the people on this Mac, so it deleted nothing more. Until it can, the data being deleted stays closed. VibeField tries again the next time it starts."
          : "What the deletion left to finish couldn’t be read, so VibeField deleted nothing more. The data being deleted stays closed.",
      offerStop: false,
    };
  const logs = outcome.logsStay === undefined ? [] : [logsStayWords(outcome.logsStay)];
  const apps = [...(outcome.apps > 0 ? [APPS_STAY] : []), ...logs];
  if (outcome.state === "done") {
    if (outcome.apps > 0)
      return {
        message: "Some apps are still in Applications",
        detail: [`VibeField couldn’t move them to the Trash. ${APPS_STAY}`, ...logs].join("\n\n"),
        offerStop: false,
      };
    return logs.length === 0
      ? null
      : {
          message: "Some logs stay where they are",
          detail: ["Everything else was deleted.", ...logs].join("\n\n"),
          offerStop: false,
        };
  }
  const offerStop = outcome.stalled >= 2;
  const places = outcome.holds
    .map((each) => each.where)
    .filter((where): where is string => where !== null)
    .map(shown);
  if (outcome.holds.length === 1 && outcome.holds[0]?.what === "drive") {
    return {
      message: "A deleted vault is still on its drive",
      detail: [
        offerStop
          ? "The drive still isn’t connected. VibeField can stop trying. The vault then stays where it is until you delete its folder yourself."
          : "The drive isn’t connected, so VibeField couldn’t delete the vault on it. Connect the drive, then open VibeField again: it deletes the vault when it starts.",
        ...(places.length > 0 ? [`The vault:\n${places.join("\n")}`] : []),
        ...apps,
      ].join("\n\n"),
      offerStop,
    };
  }
  return offerStop
    ? {
        message: "VibeField can’t delete these files",
        detail: [
          "They are still there after more than one try. Remove them yourself, in the Finder.",
          ...(places.length > 0 ? [places.join("\n")] : []),
          "VibeField can stop trying. It then forgets where they are.",
          ...apps,
        ].join("\n\n"),
        offerStop,
      }
    : {
        message: "VibeField couldn’t delete everything yet",
        detail: [
          "Some files wouldn’t go. VibeField tries again the next time it starts.",
          ...(places.length > 0 ? [`Still there:\n${places.join("\n")}`] : []),
          ...apps,
        ].join("\n\n"),
        offerStop,
      };
}

/** Say what a start's finishing left, one box per person it concerns, and give up where the person says so. `ask`
 * shows a box and answers whether to stop trying; its answer counts only for a box that offered it. */
export async function sayUnfinished(
  outcomes: readonly FinishOutcome[],
  ask: (box: UnfinishedBox) => Promise<"stop" | "keep">,
  ports: Pick<FinishPorts, "rootReal" | "log">,
): Promise<void> {
  for (const outcome of outcomes) {
    const box = unfinishedWords(outcome);
    if (box === null) continue;
    const answer = await ask(box).catch((): "keep" => "keep");
    if (answer === "stop" && box.offerStop && outcome.state === "waiting")
      await abandonDeletion(outcome.root, ports);
  }
}

/** The attached person, and what main does around their deletion. Every member is main's own: a page supplies none. */
export interface DeletionScope {
  /** The attached person's root. */
  readonly profile: string;
  /** Still this window and this person, with no switch and no quit under way. */
  current(): boolean;
  /** Stop the person's pair, their agents and terminals with it. Throws when it did not stop cleanly. */
  stop(): Promise<void>;
  /** Start the pair again. Only ever asked before the commit. */
  resume(): Promise<void>;
  /** Whether this person has apps installed from VibeField that this run cannot move to the Trash. Read only. */
  appsStay(): Promise<boolean>;
  /** The apps this person installed from VibeField go to the Trash, by the installed-apps writer's own removal. Only
   * ever asked after the commit. Answers how many still stand in Applications. */
  uninstallApps(): Promise<number>;
  /** Open VibeField as `successor`: attach them, let go of the deleted person's pair, reload the window. */
  open(successor: UserRecord): Promise<void>;
  notice(message: string, detail: string): Promise<void>;
}

/** The system's sentence is "VibeField is trying to delete all your data." (DESIGN.md §8 "Delete all data"). */
export const OWNER_CHECK_REASON = "delete all your data";

/** How long the root's removal waits for the installed apps to reach the Trash. Past it they are counted as they
 * stand, and the deletion goes on. */
export const APPS_UNINSTALL_MS = 20_000;

export class DeleteAllData {
  private progress: DeleteAllResult = { state: "idle" };
  constructor(
    private readonly ports: FinishPorts & {
      readonly ownerCheck: OwnerCheck;
      readonly appsUninstallMs?: number;
    },
  ) {}

  get busy(): boolean {
    return this.progress.state === "running";
  }

  /** Whether this desktop offers Delete all data at all: the system can ask its owner, and the build has its worker.
   * Where either is missing the row is not drawn. */
  get offered(): boolean {
    return this.ports.run !== null && this.ports.ownerCheck.available();
  }

  async request(request: DeleteAllRequest, scope: DeletionScope): Promise<DeleteAllResult> {
    const { run, ownerCheck, rootReal, log } = this.ports;
    if (run === null || !this.offered) return { state: "unavailable" };
    if (this.busy) return this.progress;
    const profile = scope.profile;
    let fuid: number;
    try {
      fuid = assertPersonRoot(rootReal, profile);
    } catch {
      // A root of another shape (an injected one) has no record to delete by.
      return { state: "unavailable" };
    }
    if (request.action === "status") {
      const appsStay = await scope.appsStay().catch(() => false);
      return this.busy ? this.progress : { state: "idle", ...(appsStay ? { appsStay } : {}) };
    }
    const phase = (value: DeleteAllPhase) => {
      this.progress = { state: "running", phase: value };
    };
    phase("confirming");
    try {
      if (!(await ownerCheck.ask(OWNER_CHECK_REASON)) || !scope.current())
        return { state: "cancelled" };

      phase("stopping");
      try {
        await scope.stop();
      } catch (error) {
        log.warn("desktop.delete.stop_refused", "The pair did not stop: nothing was deleted", {
          error: String(error),
        });
        await scope.resume().catch(() => undefined);
        return { state: "failed", reason: "stop" };
      }

      // The look, then the commit. Whatever either says, the marker on the disk is what happened: a worker stopped
      // after it wrote the marker never answered, and its deletion is finished all the same.
      let reason: "drive" | "unread" | "refused" = "refused";
      try {
        const plan = await run(["plan-delete", profile]);
        const confirmation = plan["confirmation"];
        if (plan["vault"] === "away") reason = "drive";
        // its drive is there and could not be read: never said as a drive that is not connected (2026-12-20)
        else if (plan["vault"] === "unread") reason = "unread";
        else if (typeof confirmation === "string") await run(["delete", profile], { confirmation });
      } catch (error) {
        log.warn("desktop.delete.begin_refused", "The deletion could not be begun", {
          error: String(error),
        });
      }
      let marker: DeletionMarker | null;
      try {
        marker = readDeletionMarker(profile);
      } catch {
        // Something stands under the marker's name that no deletion wrote. It authorizes nothing, here or at a start.
        marker = null;
      }
      if (marker === null) {
        await scope.resume().catch(() => undefined);
        return { state: "failed", reason };
      }

      // ---- begun: nothing below returns the person ----
      log.info("desktop.delete.begun", "One person's deletion has begun", { fuid });
      // Beside the vault's removal, never before the commit, and never longer than its own time.
      const uninstalling = this.uninstall(scope, profile);
      // Their record could not be taken out now, or the new person could not be opened. A start does both, before
      // anybody is attached. ONE message says so: the sheet's, from this answer, while the window that asked is still
      // there to draw it; main's own box only when no window can.
      const quit = async (): Promise<DeleteAllResult> => {
        if (!scope.current())
          await scope
            .notice(
              "Quit VibeField to finish deleting your data",
              "VibeField couldn’t finish while it is open. Quit it and open it again: it deletes the rest when it starts, then opens its welcome.",
            )
            .catch(() => undefined);
        return { state: "finished", opened: false };
      };
      const released = await releaseMarked({ fuid, userRoot: profile, marker }, this.ports);
      if ("unreleased" in released) return await quit();
      const outcome = await removeMarked(released, this.ports, {
        final: false,
        onPhase: phase,
        apps: () => uninstalling,
      }).catch((error: unknown): FinishOutcome => {
        log.warn(
          "desktop.delete.unfinished",
          "The deletion stopped and goes on at the next start",
          { fuid, error: String(error) },
        );
        return { state: "refused" };
      });
      phase("opening");
      const words = unfinishedWords(outcome);
      if (words !== null) await scope.notice(words.message, words.detail).catch(() => undefined);
      try {
        await scope.open(released.successor);
      } catch (error) {
        log.warn("desktop.delete.open_failed", "The welcome could not be opened in this run", {
          error: String(error),
        });
        return await quit();
      }
      return { state: "finished", opened: true };
    } finally {
      this.progress = { state: "idle" };
    }
  }

  /** The uninstall, bounded: an installer that does not answer in its time is left to it, and the apps are counted as
   * the record still names them. Never rejects. */
  private uninstall(scope: DeletionScope, profile: string): Promise<number> {
    const standing = () => appsStandingOutside(profile).catch(() => 0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<number>((resolve) => {
      timer = setTimeout(
        () => void standing().then(resolve),
        this.ports.appsUninstallMs ?? APPS_UNINSTALL_MS,
      );
    });
    const asked = Promise.resolve()
      .then(() => scope.uninstallApps())
      .catch((error: unknown) => {
        this.ports.log.warn(
          "desktop.delete.apps_unfinished",
          "The installed apps could not be moved to the Trash",
          { error: String(error) },
        );
        return standing();
      });
    return Promise.race([asked, late]).finally(() => clearTimeout(timer));
  }
}
