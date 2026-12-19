// A collection that holds the store's one turn for longer than fieldd waits for an answer, and a publish asked
// meanwhile. The supervisor is the REAL one, with its budgets; its worker answers in this process with the files
// worker's own functions, so the store's turn and the store are the real ones; the publish service is the real one,
// on a vault with the shared store (publish-vault-world.ts). Only the worker's process and its pipe are not here.

import { EventEmitter } from "node:events";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases, openPublicationDrive } from "../src/workspace/host/publication-objects";
import type { CollectReleasesArgs, KeepVersionArgs, ToWorker } from "../src/workspace/protocol";
import { FilesHostSupervisor, type FilesHostTimings } from "../src/workspace/supervisor";
import { addon, BUDGET, desktop, page, person } from "./publish-vault-world";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** fieldd's supervisor over a worker in this process. The first worker's collection opens the store and then stands,
 * holding the store's turn, until `release()`, or until that worker is ended: then it lets the store go and says
 * nothing more, as a process that is gone does. A worker started after it answers at once. A keep is the worker's
 * own. */
async function supervised(timings: Partial<FilesHostTimings>) {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let spawned = 0;
  const spawn = () => {
    spawned += 1;
    const first = spawned === 1;
    const life = { over: false };
    let end = (): void => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const answer = (op: string, args: unknown): Promise<unknown> => {
      if (op === "keepVersion") return keepVersion(args as KeepVersionArgs);
      if (op === "collectReleases")
        return collectReleases(args as CollectReleasesArgs, async (root, device, mode) => {
          const drive = await openPublicationDrive(root, device, mode);
          if (first) await Promise.race([held, ended]);
          if (life.over) {
            await drive.dispose();
            throw new Error("the worker was ended");
          }
          return drive;
        });
      return Promise.reject(new Error(`unknown op ${op}`));
    };
    const say = (message: unknown): void => {
      if (!life.over) proc.emit("message", message);
    };
    const proc = Object.assign(new EventEmitter(), {
      pid: 4242 + spawned,
      connected: true,
      stdout: null,
      stderr: null,
      send(message: ToWorker) {
        if (message.t === "init")
          queueMicrotask(() =>
            say({
              t: "ready",
              pid: proc.pid,
              port: 0,
              mille: { packageVersion: "0", nativeVersion: "0" },
            }),
          );
        else if (message.t === "shutdown") {
          life.over = true;
          end();
          queueMicrotask(() => proc.emit("exit", 0, null));
        } else
          void answer(message.op, message.args).then(
            (value) => say({ t: "res", id: message.id, ok: true, value }),
            (error: unknown) =>
              say({
                t: "res",
                id: message.id,
                ok: false,
                error: { code: "internal", message: String((error as Error).message) },
              }),
          );
        return true;
      },
      kill: () => true,
    });
    return proc;
  };
  const supervisor = new FilesHostSupervisor({
    launch: {
      kind: "launch",
      launch: { command: "files-worker", args: [], milleNative: "mille.node" },
    },
    timings,
    spawnProcess: spawn as unknown as typeof import("node:child_process").spawn,
  });
  supervisor.start();
  await sleep(0);
  expect(supervisor.health().phase).toBe("ready");
  return { supervisor, release };
}

/** An app with two versions, its first removed while the collection that follows is held; and a first publish of
 * another app asked while it is. */
async function removalThenPublish(timings: Partial<FilesHostTimings>) {
  const d = await desktop("shared-store");
  const { supervisor, release } = await supervised(timings);
  const w = d.boot({
    keep: (args) => supervisor.request("keepVersion", args),
    collect: (args) => supervisor.request("collectReleases", args),
  });
  const { id } = await w.publish.publish({
    folder: d.folder({ "index.html": page("one") }),
    caller: person,
  });
  await w.publish.publish({ folder: d.folder({ "index.html": page("two") }), id, caller: person });
  const removing = w.publish.drop(id, 1);
  const publishing = w.publish.publish({
    folder: d.folder({ "index.html": page("asked meanwhile") }),
    caller: person,
  });
  const settled = { publish: false };
  publishing.then(
    () => {
      settled.publish = true;
    },
    () => {
      settled.publish = true;
    },
  );
  /** Every version's folder in the vault that no record names. */
  const unrecorded = (): string[] => {
    const recorded = new Set(
      w.publish
        .list(person)
        .flatMap((app) =>
          w.publish.versions(app.id).versions.map((version) => `${app.id}/${version.digest}`),
        ),
    );
    return readdirSync(w.root)
      .flatMap((app) => readdirSync(join(w.root, app)).map((folder) => `${app}/${folder}`))
      .filter((folder) => !recorded.has(folder));
  };
  const events = () => w.log.said.map((line) => line.event);
  return { d, w, id, removing, publishing, settled, release, unrecorded, events, supervisor };
}

describe.skipIf(addon === null)(
  "a collection holds the store's one turn: the queue waits for it",
  BUDGET,
  () => {
    it("past an ordinary question's budget and within its own: the publish asked meanwhile waits, and is recorded", async () => {
      const t = await removalThenPublish({ REQUEST_TIMEOUT_MS: 3_000, COLLECT_TIMEOUT_MS: 60_000 });
      // longer than any other question may take
      await sleep(3_500);
      expect(t.settled.publish).toBe(false);
      expect(t.events()).not.toContain("fieldd.publish.collect_running");
      t.release();
      expect(await t.removing).toEqual({ dropped: true });
      expect(await t.publishing).toMatchObject({ version: 1 });
      expect(t.w.collections).toMatchObject([{ removed: 1, unrecorded: 0 }]);
      expect(t.unrecorded()).toEqual([]);
      expect(t.events()).not.toContain("fieldd.publish.collect_refused");
      await t.supervisor.stop();
    });

    it("past its own budget too: it is said to be still running, nothing is sent until it has answered, and then the publish is recorded", async () => {
      const t = await removalThenPublish({ REQUEST_TIMEOUT_MS: 4_000, COLLECT_TIMEOUT_MS: 1_000 });
      // the removal stands and is answered at the collection's budget, with the collection still at it
      expect(await t.removing).toEqual({ dropped: true });
      expect(t.events()).toContain("fieldd.publish.collect_running");
      expect(t.events()).not.toContain("fieldd.publish.collect_refused");
      // longer than a keep sent now would be waited for
      await sleep(4_500);
      expect(t.settled.publish).toBe(false);
      t.release();
      expect(await t.publishing).toMatchObject({ version: 1 });
      // the collection's own answer came in the end, and is said
      expect(t.events()).toContain("fieldd.publish.collected");
      expect(t.events()).not.toContain("fieldd.publish.collect_refused");
      expect(t.unrecorded()).toEqual([]);
      await t.supervisor.stop();
    });

    it("never answered: at the ceiling the worker is ended and started again, the queue goes on, and the log says so", async () => {
      const t = await removalThenPublish({
        REQUEST_TIMEOUT_MS: 4_000,
        COLLECT_TIMEOUT_MS: 500,
        COLLECT_STUCK_MS: 2_500,
        RESTART_BASE_MS: 20,
        RESTART_MAX_MS: 50,
      });
      expect(await t.removing).toEqual({ dropped: true });
      expect(t.events()).toContain("fieldd.publish.collect_running");
      // short of the ceiling the publish asked meanwhile is held, and nothing is sent
      await sleep(1_000);
      expect(t.settled.publish).toBe(false);
      expect(t.supervisor.health().generation).toBe(1);
      // at the ceiling the queue goes on at once, and meets a worker that is being started again: the publish is
      // answered that the files service is not answering, which is so, and nothing of it was kept
      await expect(t.publishing).rejects.toMatchObject({
        kind: "UNAVAILABLE",
        details: { state: "files-unavailable" },
      });
      expect(t.events()).toContain("fieldd.publish.collect_cut");
      expect(t.events()).not.toContain("fieldd.publish.collect_refused");
      expect(t.unrecorded()).toEqual([]);
      // the next worker answers: a publish asked now is recorded, and a collection frees what the cut one left
      await sleep(200);
      expect(t.supervisor.health()).toMatchObject({ phase: "ready", generation: 2 });
      const again = await t.w.publish.publish({
        folder: t.d.folder({ "index.html": page("asked again") }),
        caller: person,
      });
      expect(again).toMatchObject({ version: 1 });
      await t.w.publish.collect();
      expect(t.w.collections.at(-1)).toMatchObject({ removed: 1, unrecorded: 0 });
      expect(t.unrecorded()).toEqual([]);
      await t.supervisor.stop();
    });
  },
);
