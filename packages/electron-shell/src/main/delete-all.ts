import { lstatSync, readdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  type DeleteAllPhase,
  type DeleteAllRequest,
  type DeleteAllResult,
  LAYOUT,
  type UserRecord,
} from "@vibefield/contracts";
import { type Logger, pairLogRoot } from "@vibefield/logging";
import {
  assertPersonRoot,
  DELETION_MARKER,
  type DeletionMarker,
  type DeletionVault,
  deletionMarkerPath,
  type PendingDeletion,
  pendingDeletions,
  readDeletionMarker,
  releasePerson,
  removeEmptiedFolder,
  removeTreeContents,
  VAULT_BINDING_FILES,
} from "@vibefield/users";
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
//  · their daemons' logs, `<log root>/users/<fuid>`;
//  · their record in users.json;
//  · the pictures the product window kept of their boards and pages, by that window itself, asked once after the
//    commit (`DeletionScope.forget`). The names its storage kept of them go at the next window's own start
//    (field-app's window-leftovers.ts, for the person who stands in their place).
// WHAT STAYS, and the sheet says so: other people on this computer and what all of them share (the keychain's one
// VibeField item, this computer's own settings, the storage each app's and page's window keeps, which is keyed by the
// app and not by a person); what an agent's own program keeps outside VibeField (its folder in the home directory, a
// sign-in it put in the keychain); an old copy a move of the vault left behind; the person's other computers.
//
// THE ORDER. Nothing is removed until the worker's `delete` has written its marker into the person's root with the
// vault attached. Before that every refusal restarts the person's pair and leaves them whole. After it there is no
// way back and no state in which they are usable: fieldd refuses a marked root, and `finishDeletion` below is run to
// its end, here and again at every start (`finishDeletions`, before the attached person is resolved) until nothing
// is left. Its first act takes the person out of users.json and puts a new person in their place, so a start that
// finds a marker never attaches the person it belongs to.

export type DeletionLog = Pick<Logger, "info" | "warn">;

export interface FinishPorts {
  /** The canonical VibeField root (users.json lies here). */
  readonly rootReal: string;
  /** The platform log root. One person's daemons log at `users/<fuid>` under it. */
  readonly logRoot: string;
  /** The offline worker. Null in a build without one: a vault then waits for a build that has it. */
  readonly run: VaultRunner | null;
  readonly log: DeletionLog;
}

export type FinishOutcome =
  /** Nothing of the person is left to remove (`final`), or nothing but the marker in its emptied root. */
  | { readonly state: "done"; readonly successor: UserRecord }
  /** The person is gone from users.json and something of theirs could not be removed yet. `drive`: the vault is on a
   * drive that is not connected, or is not what its record says. `left`: something would not go. */
  | { readonly state: "waiting"; readonly why: "drive" | "left"; readonly successor: UserRecord }
  /** The marker or the root is not what a deletion wrote: nothing was touched, in users.json or on the disk. */
  | { readonly state: "refused" };

/** Finish ONE marked root, from wherever an earlier run stopped. The same steps in the same order whoever calls:
 * the record out and a new person in, the vault, the root, the logs, and (`final`) the marker and the emptied root.
 * `final` is false only for the run that began the deletion: this process may still hold files of the root open, so
 * the marker stays until a start that never opened anything of that person's sweeps the root once more. */
export async function finishDeletion(
  pending: PendingDeletion,
  ports: FinishPorts,
  options: { readonly final: boolean; readonly onPhase?: (phase: "vault" | "rest") => void },
): Promise<FinishOutcome> {
  const { rootReal, log } = ports;
  const profile = pending.userRoot;
  const marker = pending.marker;
  if (marker === null) {
    log.warn("desktop.delete.marker_unusable", "A deletion marker could not be used", {
      fuid: pending.fuid,
    });
    return { state: "refused" };
  }
  let successor: UserRecord;
  try {
    if (assertPersonRoot(rootReal, profile) !== pending.fuid) return { state: "refused" };
    successor = (await releasePerson(rootReal, {}, { fuid: pending.fuid, userId: marker.userId }))
      .successor;
  } catch (error) {
    log.warn("desktop.delete.refused", "A marked root was left as it is", {
      fuid: pending.fuid,
      error: String(error),
    });
    return { state: "refused" };
  }

  options.onPhase?.("vault");
  let vault: DeletionVault | "away" = marker.vault;
  if (vault === "bound") {
    try {
      if (ports.run === null) throw new Error("this build has no storage worker");
      const said = (await ports.run(["finish-delete", profile], undefined, profile))["vault"];
      if (said !== "removed" && said !== "none" && said !== "away")
        throw new Error("the storage worker gave no answer");
      vault = said;
    } catch (error) {
      log.warn("desktop.delete.vault_unfinished", "A vault could not be removed yet", {
        fuid: pending.fuid,
        error: String(error),
      });
      // The worker may have finished and been stopped before it said so: its marker is what it did.
      vault = reread(profile)?.vault === "removed" ? "removed" : "bound";
    }
  }
  const vaultGone = vault === "removed" || vault === "none";

  options.onPhase?.("rest");
  let left = 0;
  try {
    // Until the vault is gone, the files that say where it is and prove it stay: nothing else knows.
    const keep = vaultGone ? [DELETION_MARKER] : [DELETION_MARKER, ...VAULT_BINDING_FILES];
    left += (await removeTreeContents(profile, { keep })).left;
    left += await removeLogs(ports.logRoot, profile, pending.fuid);
  } catch (error) {
    left += 1;
    log.warn("desktop.delete.root_unfinished", "A person's root could not be emptied yet", {
      fuid: pending.fuid,
      error: String(error),
    });
  }

  if (!vaultGone) return { state: "waiting", why: vault === "away" ? "drive" : "left", successor };
  if (left > 0) return { state: "waiting", why: "left", successor };
  if (options.final) {
    const names = readdirSync(profile);
    if (names.length !== 1 || names[0] !== DELETION_MARKER)
      return { state: "waiting", why: "left", successor };
    await unlink(deletionMarkerPath(profile));
    if (!(await removeEmptiedFolder(profile))) {
      log.warn("desktop.delete.root_left", "An emptied root would not be removed", {
        fuid: pending.fuid,
      });
    }
  }
  log.info("desktop.delete.finished", "Everything of one person was removed from this computer", {
    fuid: pending.fuid,
    final: options.final,
  });
  return { state: "done", successor };
}

function reread(profile: string): DeletionMarker | null {
  try {
    return readDeletionMarker(profile);
  } catch {
    return null;
  }
}

/** One person's daemons' logs: exactly `<log root>/users/<fuid>`, or nothing. Never the log root itself, which is
 * where a root of any other shape logs. */
async function removeLogs(logRoot: string, profile: string, fuid: number): Promise<number> {
  const logs = pairLogRoot(logRoot, profile);
  if (logs === logRoot || logs !== join(logRoot, ...LAYOUT.USERS_DIR, String(fuid))) return 0;
  if (lstatSync(logs, { throwIfNoEntry: false }) === undefined) return 0;
  const { left } = await removeTreeContents(logs);
  return left > 0 || !(await removeEmptiedFolder(logs)) ? Math.max(left, 1) : 0;
}

/** At every start, before the attached person is resolved: every root that holds a marker is finished as far as it
 * can be. A root that cannot be finished now (its vault's drive is not connected) is tried again at the next start.
 * Never throws: a start goes on whatever a deletion met. */
export async function finishDeletions(ports: FinishPorts): Promise<FinishOutcome[]> {
  const outcomes: FinishOutcome[] = [];
  let pending: PendingDeletion[];
  try {
    pending = pendingDeletions(ports.rootReal);
  } catch (error) {
    ports.log.warn("desktop.delete.scan_failed", "The users folder could not be read for markers", {
      error: String(error),
    });
    return outcomes;
  }
  for (const each of pending) {
    try {
      outcomes.push(await finishDeletion(each, ports, { final: true }));
    } catch (error) {
      ports.log.warn("desktop.delete.unfinished", "A deletion could not go on at this start", {
        fuid: each.fuid,
        error: String(error),
      });
    }
  }
  return outcomes;
}

/** What main says, in a window of its own, of a deletion that could not finish at once. Null when there is nothing to
 * say. DESIGN.md §9 "Delete all data". */
export function unfinishedWords(
  outcomes: readonly FinishOutcome[],
): { readonly message: string; readonly detail: string } | null {
  const waiting = outcomes.filter((each) => each.state === "waiting");
  if (waiting.length === 0) return null;
  return waiting.some((each) => each.why === "drive")
    ? {
        message: "A deleted vault is still on its drive",
        detail:
          "The drive isn’t connected, so VibeField couldn’t delete the vault on it. Connect the drive, then open VibeField again: it deletes the vault when it starts.",
      }
    : {
        message: "VibeField couldn’t delete everything yet",
        detail: "Some files wouldn’t go. VibeField deletes them the next time it starts.",
      };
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
  /** The window forgets the pictures it alone kept of this person's boards and pages. Only ever asked after the
   * commit, once, and bounded by its own time: a window that does not answer costs those pictures, nothing else. */
  forget(): Promise<unknown>;
  /** Open VibeField as `successor`: attach them, let go of the deleted person's pair, reload the window. */
  open(successor: UserRecord): Promise<void>;
  notice(message: string, detail: string): Promise<void>;
}

/** The system's sentence is "VibeField is trying to delete all your data." (DESIGN.md §9 "Delete all data"). */
export const OWNER_CHECK_REASON = "delete all your data";

export class DeleteAllData {
  private progress: DeleteAllResult = { state: "idle" };
  constructor(private readonly ports: FinishPorts & { readonly ownerCheck: OwnerCheck }) {}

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
    if (request.action === "status" || this.busy) return this.progress;
    const profile = scope.profile;
    let fuid: number;
    try {
      fuid = assertPersonRoot(rootReal, profile);
    } catch {
      // A root of another shape (an injected one) has no record to delete by.
      return { state: "unavailable" };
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
      let reason: "drive" | "refused" = "refused";
      try {
        const plan = await run(["plan-delete", profile]);
        const confirmation = plan["confirmation"];
        if (plan["vault"] === "away") reason = "drive";
        else if (typeof confirmation === "string") await run(["delete", profile], confirmation);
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
      // Beside the removal, never before it: the window is given until its document is replaced.
      const forgetting = Promise.resolve()
        .then(() => scope.forget())
        .catch(() => undefined);
      const outcome = await finishDeletion({ fuid, userRoot: profile, marker }, this.ports, {
        final: false,
        onPhase: phase,
      }).catch((error: unknown): FinishOutcome => {
        log.warn(
          "desktop.delete.unfinished",
          "The deletion stopped and goes on at the next start",
          {
            fuid,
            error: String(error),
          },
        );
        return { state: "refused" };
      });
      await forgetting;
      phase("opening");
      // Their record could not be taken out now, or the new person could not be opened. A start does both, before
      // anybody is attached.
      const quit = () =>
        scope
          .notice(
            "Quit VibeField to finish deleting your data",
            "VibeField couldn’t finish while it is open. Quit it and open it again: it deletes the rest when it starts, then opens its welcome.",
          )
          .catch(() => undefined);
      if (outcome.state === "refused") {
        await quit();
        return { state: "finished" };
      }
      const words = unfinishedWords([outcome]);
      if (words !== null) await scope.notice(words.message, words.detail).catch(() => undefined);
      try {
        await scope.open(outcome.successor);
      } catch (error) {
        log.warn("desktop.delete.open_failed", "The welcome could not be opened in this run", {
          error: String(error),
        });
        await quit();
      }
      return { state: "finished" };
    } finally {
      this.progress = { state: "idle" };
    }
  }
}
