import { type CanvasEngine, ENGINE_SCHEMA_VERSION } from "@vibecook/ice";
import type { DocLaneClient } from "@vibefield/fieldd-client/doclane";
import { setBoardStatus } from "../board-status";
import type { DocManager, DocSessionPending } from "../doc-manager";
import { sayBoardSaved, sayBoardUnsaved, withdrawBoardUnsaved } from "../frame/board-notice";
import { getRendererLogger } from "../logging";
import { importPeer } from "./desk/homes/home-guard";

// PersistenceController (§5.4.3): binds committed ICE document changes to the
// current doc lane and coordinates durable flush on close. Extracted VERBATIM
// from FieldView's attach effect by 3b — same autosave wiring, same lease,
// same board-status rows; the session's layout cleanup still runs this
// controller's cleanup BEFORE ce.docs.close() (unregister → stop → close).
// Autosave starts DIRTY (ice law): a seeded first-run board reaches fieldd
// after the first debounce, no user edit required.
//
// DS-5 (§1.2 defect 2) — LIVE UPDATES. A peer desktop's edit, merged by
// fieldd's Loro-level host, arrives on this lane as a push and is applied to
// the open session. fieldd exports each push from what it can PROVE this
// window holds, so it applies with nothing pending; the autosave then
// re-journals it (ICE journals applied remote updates), which fieldd absorbs
// and takes as the next proof. A push the store refuses (strata quarantines a
// store on a pending import) leaves the board quarantined, never diverged.
//
// DK-4 (DK-D27): an acknowledged save — a local edit or a peer's, re-journaled —
// owes the board a STILL, which its desk takes once at its next rest
// (field/desk/desk-stills.ts); the 2D silhouette captured here per save retired.
//
// A REFUSED SAVE (2026-12-16; DESIGN.md §8 "The status line"). The drive a board lives on can be full, or gone. ICE
// answers a refused edit at once with the whole board and, when that is refused too, waits for the next edit: the board
// read "saving" for as long as nobody touched it. So a refused whole save says the board is not saved and is tried again
// here, a little later each time, until one lands. While the lane itself is away there is nothing to try: the board is
// `detached`, the field service's own words say why, and the save is owed the moment the lane is back.

/** How long a refused save waits before it is tried again, doubling to the most. */
export const SAVE_RETRY_MS = { first: 2_000, most: 30_000 } as const;

export function bindPersistence(opts: {
  ce: CanvasEngine;
  manager: DocManager;
  pending: DocSessionPending;
  lane: DocLaneClient;
}): () => void {
  const { ce, manager, pending, lane } = opts;
  let bound = true;
  /** A save was refused and none has landed since. */
  let owed = false;
  let tries = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const tryAgainIn = (ms: number): void => {
    if (retry !== null) clearTimeout(retry);
    retry = setTimeout(() => {
      retry = null;
      // its answer is `persist`'s to hear; a close that began meanwhile saves for itself
      void autosave.flush().catch(() => undefined);
    }, ms);
  };
  const landed = (): void => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
    tries = 0;
    owed = false;
    sayBoardSaved();
  };
  const refused = (error: unknown): void => {
    owed = true;
    if (lane.status !== "attached") {
      setBoardStatus({ state: "detached", detail: "reconnecting", lastSavedAt: lane.lastPutAt });
      return;
    }
    setBoardStatus({ state: "unsaved", lastSavedAt: lane.lastPutAt });
    sayBoardUnsaved();
    if (tries === 0) {
      getRendererLogger()
        .child({ component: "board.session", docId: pending.docId })
        .error(
          "renderer.board.save_refused",
          "A board's save was refused; it is tried again",
          error,
        );
    }
    tryAgainIn(Math.min(SAVE_RETRY_MS.first * 2 ** tries, SAVE_RETRY_MS.most));
    tries += 1;
  };
  const persist = async (kind: "checkpoint" | "update", bytes: Uint8Array): Promise<void> => {
    const savedAt = Date.now();
    setBoardStatus({ state: "saving", lastSavedAt: lane.lastPutAt });
    try {
      await (kind === "checkpoint"
        ? lane.put(bytes, { engineSchema: ENGINE_SCHEMA_VERSION, savedAt })
        : lane.putUpdate(bytes, { engineSchema: ENGINE_SCHEMA_VERSION, savedAt }));
    } catch (error) {
      // a refused edit is ICE's to send again, whole, before this returns to rest: that save has the last word
      if (bound && kind === "checkpoint") refused(error);
      throw error;
    }
    if (!bound) return;
    landed();
    manager.stillOwed(pending.docId);
    setBoardStatus({ state: "live", lastSavedAt: lane.lastPutAt });
  };
  const autosave = ce.docs.autosave({
    put: (bytes) => persist("checkpoint", bytes),
    append: (bytes) => persist("update", bytes),
  });
  const unregister = manager.registerPersistence(pending.generation, {
    flush: () => autosave.flush(),
    close: () => autosave.close(),
  });
  const offLane = lane.onStatusChange(() => {
    // behind whatever the lane sends for itself as it comes back
    if (lane.status === "attached" && owed) tryAgainIn(0);
  });
  const offPush = lane.onPush((update) => {
    const session = ce.docs.current();
    if (session === undefined) return;
    try {
      // WO mend A5 (2026-11-28, b): a peer's update as the host imports it (home-guard.ts): its word, by this door alone
      importPeer(session, update);
    } catch (error) {
      setBoardStatus({
        state: "quarantined",
        detail: `a live update was refused: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  });
  return () => {
    bound = false;
    if (retry !== null) clearTimeout(retry);
    withdrawBoardUnsaved();
    offLane();
    offPush();
    unregister();
    autosave.stop();
  };
}
