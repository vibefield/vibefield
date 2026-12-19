// A collection that holds the store's one turn for longer than fieldd waits for an answer, and a publish asked
// meanwhile; a keep that outlasts its own budget; and a first version's keep that fails. In each, no folder may be
// left in the vault that no record names. The supervisor is the REAL one, with its budgets; its worker answers in
// this process with the files worker's own functions, so the store's turn and the store are the real ones; the
// publish service is the real one, on a real vault (publish-vault-world.ts). Only the worker's process and its pipe
// are not here; where a row needs a fixed order, the worker's half is stood in for and the row says so.

import { EventEmitter } from "node:events";
import { mkdirSync, readdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases, openPublicationDrive } from "../src/workspace/host/publication-objects";
import type { CollectReleasesArgs, KeepVersionArgs, ToWorker } from "../src/workspace/protocol";
import {
  FilesHostSupervisor,
  type FilesHostTimings,
  FilesHostUnanswered,
} from "../src/workspace/supervisor";
import { addon, BUDGET, desktop, page, person } from "./publish-vault-world";
import { until } from "./ws-rpc";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// The budgets here are seconds where the product's are longer, and a keep that is to be answered gets several: a
// loaded host stretches a real keep's flushes.

/** fieldd's supervisor over a worker in this process. The first worker's collection opens the store and then stands,
 * holding the store's turn, until `release()`, or until that worker is ended: then it lets the store go and says
 * nothing more, as a process that is gone does. A worker started after it answers at once. A keep is the worker's
 * own. */
async function supervised(timings: Partial<FilesHostTimings>) {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  /** while `slow.on`, a keep that is to write waits here before it starts, until `go()` */
  const keeps = { slow: false, go: (): void => undefined };
  const kept = new Promise<void>((resolve) => {
    keeps.go = resolve;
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
      if (op === "keepVersion") {
        const keep = args as KeepVersionArgs;
        return keeps.slow && keep.dryRun !== true
          ? kept.then(() => keepVersion(keep))
          : keepVersion(keep);
      }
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
  return { supervisor, release, keeps };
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
      const t = await removalThenPublish({ REQUEST_TIMEOUT_MS: 6_000, COLLECT_TIMEOUT_MS: 60_000 });
      // longer than any other question may take
      await sleep(6_500);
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
      const t = await removalThenPublish({ REQUEST_TIMEOUT_MS: 6_000, COLLECT_TIMEOUT_MS: 1_000 });
      // the removal stands and is answered at the collection's budget, with the collection still at it
      expect(await t.removing).toEqual({ dropped: true });
      expect(t.events()).toContain("fieldd.publish.collect_running");
      expect(t.events()).not.toContain("fieldd.publish.collect_refused");
      // longer than a keep sent now would be waited for
      await sleep(6_500);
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
        REQUEST_TIMEOUT_MS: 6_000,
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

describe.skipIf(addon === null)(
  "a keep that outlasts its own budget: what it makes after all is removed again",
  BUDGET,
  () => {
    /** A desktop whose worker is asked through the real supervisor, a keep's budget short. */
    async function slowKeeps(budget: number) {
      const d = await desktop("shared-store");
      const { supervisor, keeps, release } = await supervised({ REQUEST_TIMEOUT_MS: budget });
      // no collection is held in these rows
      release();
      const w = d.boot({
        keep: (args) => supervisor.request("keepVersion", args),
        collect: (args) => supervisor.request("collectReleases", args),
      });
      const events = () => w.log.said.map((line) => line.event);
      /** Resolves once every step asked of the queue so far has run. */
      const settled = async () => {
        await sleep(50);
        await w.publish.collect();
      };
      return { d, w, supervisor, keeps, events, settled };
    }
    const refusal = { kind: "UNAVAILABLE", details: { state: "files-unavailable" } };

    it("a first publish: it is answered as failed, and the folder the worker then made is gone, with its app's folder and its stored file", async () => {
      const t = await slowKeeps(1_000);
      t.keeps.slow = true;
      await expect(
        t.w.publish.publish({ folder: t.d.folder({ "index.html": page("late") }), caller: person }),
      ).rejects.toMatchObject(refusal);
      expect(t.w.publish.list(person)).toEqual([]);
      // the worker keeps it after all
      t.keeps.go();
      await until(() => t.events().includes("fieldd.publish.late_keep_removed"), 20_000);
      await t.settled();
      expect(readdirSync(t.w.root)).toEqual([]);
      expect(t.w.stored()).toBe(0);
      expect(t.w.collections).toMatchObject([{ removed: 1, unrecorded: 0 }, { removed: 0 }]);
      expect(t.w.publish.list(person)).toEqual([]);
      // a vault that holds releases and no registry is refused at the next start: this one holds neither
      t.w.vault?.close();
      expect(() => t.d.boot()).not.toThrow();
      await t.supervisor.stop();
    });

    it("the same bytes published again before the worker finished: the retry records the version, and its folder stays", async () => {
      const t = await slowKeeps(8_000);
      const { id } = await t.w.publish.publish({
        folder: t.d.folder({ "index.html": page("one") }),
        caller: person,
      });
      const next = t.d.folder({ "index.html": page("two") });
      t.keeps.slow = true;
      await expect(t.w.publish.publish({ folder: next, id, caller: person })).rejects.toMatchObject(
        refusal,
      );
      // asked again while the first keep has still not run; then the worker runs both, the first one first
      const again = t.w.publish.publish({ folder: next, id, caller: person });
      await sleep(500);
      t.keeps.go();
      expect(await again).toMatchObject({ id, version: 2 });
      await t.settled();
      expect(t.events()).not.toContain("fieldd.publish.late_keep_removed");
      const versions = t.w.publish.versions(id).versions;
      expect(versions.map((v) => v.version)).toEqual([2, 1]);
      expect(readdirSync(join(t.w.root, id)).sort()).toEqual(versions.map((v) => v.digest).sort());
      // the version the retry recorded is whole: shown again, every stored byte of it is checked
      await t.w.publish.show(id, 1);
      expect((await t.w.publish.show(id, 2)).published?.version).toBe(2);
      await t.supervisor.stop();
    });

    /** A desktop whose worker's half is stood in for, so the order is the test's: once `late.arm()` is called, the
     * next keep that writes is kept by the worker and answered late, when `late.tell()` is called. */
    async function lateKeep() {
      const d = await desktop("shared-store");
      const late = { armed: false, arm: (): void => undefined, tell: (): void => undefined };
      late.arm = () => {
        late.armed = true;
      };
      const told = new Promise<void>((resolve) => {
        late.tell = resolve;
      });
      const w = d.boot({
        keep: async (args) => {
          if (args.dryRun === true || !late.armed) return await keepVersion(args);
          late.armed = false;
          const kept = keepVersion(args);
          const answer = told.then(async () => ({ ok: true as const, value: await kept }));
          await kept;
          throw new FilesHostUnanswered("keepVersion", 20_000, answer);
        },
      });
      const events = () => w.log.said.map((line) => line.event);
      return { d, w, late, events };
    }

    it("a record names the folder by the time the late answer comes: it is left alone", async () => {
      const t = await lateKeep();
      const { id } = await t.w.publish.publish({
        folder: t.d.folder({ "index.html": page("one") }),
        caller: person,
      });
      const next = t.d.folder({ "index.html": page("two") });
      t.late.arm();
      await expect(t.w.publish.publish({ folder: next, id, caller: person })).rejects.toMatchObject(
        refusal,
      );
      // the worker did keep it: a second folder under the app, which no record names yet
      expect(readdirSync(join(t.w.root, id))).toHaveLength(2);
      expect(t.w.publish.versions(id).versions.map((v) => v.version)).toEqual([1]);
      // the same bytes published again find that folder, and record it
      expect(await t.w.publish.publish({ folder: next, id, caller: person })).toMatchObject({
        version: 2,
      });
      t.late.tell();
      await sleep(50);
      await t.w.publish.collect();
      expect(t.events()).not.toContain("fieldd.publish.late_keep_removed");
      expect(readdirSync(join(t.w.root, id))).toHaveLength(2);
      expect(t.w.stored()).toBe(2);
      await t.w.publish.show(id, 1);
      expect((await t.w.publish.show(id, 2)).published?.version).toBe(2);
    });

    it("no record names it: it goes, and a stored file another app's version links stays", async () => {
      const t = await lateKeep();
      const folder = t.d.folder({ "index.html": page("the same bytes") });
      t.late.arm();
      await expect(t.w.publish.publish({ folder, caller: person })).rejects.toMatchObject(refusal);
      const [unnamed = ""] = readdirSync(t.w.root);
      expect(readdirSync(join(t.w.root, unnamed))).toHaveLength(1);
      // a first publish asked again is another app: it links the same stored file under its own id
      const again = await t.w.publish.publish({ folder, caller: person });
      expect(again.id).not.toBe(unnamed);
      expect(t.w.stored()).toBe(1);
      t.late.tell();
      await until(() => t.events().includes("fieldd.publish.late_keep_removed"), 20_000);
      await t.w.publish.collect();
      expect(readdirSync(t.w.root)).toEqual([again.id]);
      expect(t.w.stored()).toBe(1);
      expect((await t.w.publish.show(again.id, 1)).published?.version).toBe(1);
    });
  },
);

describe(
  "a first version's keep that fails: the app's folder the worker made does not stay",
  BUDGET,
  () => {
    const made = (args: KeepVersionArgs) => mkdirSync(join(args.root, args.artifactId));

    for (const shape of ["shared-store", "copies", "no-vault"] as const)
      it.skipIf(shape === "shared-store" && addon === null)(
        `${shape}: a first publish that fails after the worker made the app's folder leaves nothing, and the next start reads it`,
        async () => {
          const d = await desktop(shape);
          // the worker's half stood in for: it makes the app's folder, as it does before a first keep, and then fails
          const w = d.boot({
            keep: async (args) => {
              if (args.dryRun === true) return await keepVersion(args);
              made(args);
              throw new Error("the source changed while it was read");
            },
          });
          const folder = d.folder({ "index.html": page("first") });
          await expect(w.publish.publish({ folder, caller: person })).rejects.toMatchObject({
            kind: "UNAVAILABLE",
          });
          expect(readdirSync(w.root)).toEqual([]);
          // a vault that held anything under its releases with no registry would be refused here
          w.vault?.close();
          const next = d.boot();
          expect(await next.publish.publish({ folder, caller: person })).toMatchObject({
            version: 1,
          });
        },
      );

    it("a keep that answers the folder cannot be kept, and one that fails late, leave nothing either", async () => {
      const d = await desktop("copies");
      const late = { tell: (): void => undefined };
      const told = new Promise<void>((resolve) => {
        late.tell = resolve;
      });
      const mode = { now: "problem" as "problem" | "late" };
      const w = d.boot({
        keep: async (args) => {
          if (args.dryRun === true) return await keepVersion(args);
          made(args);
          if (mode.now === "problem")
            return {
              ok: false,
              problems: [{ problem: "unreadable", file: "index.html" }],
              files: 1,
              bytes: 1,
              skipped: 0,
              unscanned: [],
            };
          // still at it when fieldd stops waiting: its staging folder stands in the app's folder until it fails
          const staging = join(args.root, args.artifactId, ".staging-0123456789abcdef");
          mkdirSync(staging);
          const answer = told.then(() => {
            rmdirSync(staging);
            return { ok: false as const, error: new Error("the copy failed") };
          });
          throw new FilesHostUnanswered("keepVersion", 20_000, answer);
        },
      });
      const folder = d.folder({ "index.html": page("first") });
      await expect(w.publish.publish({ folder, caller: person })).rejects.toMatchObject({
        kind: "PRECONDITION_FAILED",
      });
      expect(readdirSync(w.root)).toEqual([]);
      mode.now = "late";
      await expect(w.publish.publish({ folder, caller: person })).rejects.toMatchObject({
        kind: "UNAVAILABLE",
      });
      // the worker is still at it: its folder is not pulled from under it
      expect(readdirSync(w.root)).toHaveLength(1);
      late.tell();
      await sleep(50);
      await w.publish.collect();
      expect(readdirSync(w.root)).toEqual([]);
    });

    it("leaves an app that has versions as it is when a later publish of it fails", async () => {
      const d = await desktop("copies");
      const failing = { on: false };
      const w = d.boot({
        keep: async (args) => {
          if (args.dryRun === true || !failing.on) return await keepVersion(args);
          throw new Error("the source changed while it was read");
        },
      });
      const { id } = await w.publish.publish({
        folder: d.folder({ "index.html": page("one") }),
        caller: person,
      });
      failing.on = true;
      await expect(
        w.publish.publish({ folder: d.folder({ "index.html": page("two") }), id, caller: person }),
      ).rejects.toMatchObject({ kind: "UNAVAILABLE" });
      expect(readdirSync(join(w.root, id))).toHaveLength(1);
      expect(w.publish.versions(id).versions.map((v) => v.version)).toEqual([1]);
    });
  },
);
