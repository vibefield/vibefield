import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FlowRecords } from "../src/flows/records";
import { profileHomes } from "../src/store-homes";
import { beganRun, RUN_START } from "./flows-run-records";

// Item 231 (fixed 2026-12-16): what a power loss could take from a run. No test can cut the power, so this reads the
// order the store asks the system in: a file's bytes before its name, its name before anything that counts on it, and
// the key before the first thing it signed.

const seen = vi.hoisted(() => ({ log: [] as string[], names: new Map<number, string>() }));
vi.mock("node:fs", async (actual) => {
  const fs = await actual<typeof import("node:fs")>();
  const named = (path: unknown) =>
    String(path)
      .replace(/\.\d+\.tmp$/, ".tmp")
      .split(/[\\/]/)
      .pop();
  const openSync = (...args: Parameters<typeof fs.openSync>) => {
    const fd = fs.openSync(...args);
    seen.names.set(fd, named(args[0]) ?? "");
    return fd;
  };
  return {
    ...fs,
    openSync,
    fsyncSync: (fd: number) => {
      seen.log.push(`sync ${seen.names.get(fd)}`);
      fs.fsyncSync(fd);
    },
    renameSync: (from: string, to: string) => {
      seen.log.push(`name ${named(to)}`);
      fs.renameSync(from, to);
    },
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      const [file, , options] = args;
      const flushed = typeof options === "object" && options?.flush === true;
      seen.log.push(
        `write ${typeof file === "number" ? seen.names.get(file) : named(file)}${flushed ? " + sync" : ""}`,
      );
      fs.writeFileSync(...args);
    },
  };
});

const RUN = "fr-k3v9q2m7x1";
let root: string;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-flows-durable-")));
  seen.log.length = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it.skipIf(process.platform === "win32")(
  "syncs a run's key, its record, then its head, each with its folder, and each call before it is handed on",
  () => {
    const home = profileHomes(root).flows;
    const records = new FlowRecords({
      dir: join(root, ...LAYOUT.FLOWS_DIR),
      home,
      keyPath: join(root, ...LAYOUT.FLOWS_KEY_FILE),
    });
    beganRun(records, {
      run: RUN,
      flow: "release-check",
      name: "Release check",
      n: 1,
      hash: "f".repeat(64),
      starter: { by: "you" },
    });
    const record = [
      `write ${RUN}.json.tmp + sync`,
      `name ${RUN}.json`,
      `sync ${basename(home.records)}`,
    ];
    expect(seen.log).toEqual([
      "write flows.key",
      "sync flows.key",
      "sync fieldd",
      ...record,
      `write ${RUN}.jsonl.tmp + sync`,
      `name ${RUN}.jsonl`,
      `sync ${basename(home.runs)}`,
    ]);
    seen.log.length = 0;
    records.appendRun(RUN, { kind: "call", call: 1, what: "agent", key: "a".repeat(64), n: 1 });
    records.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
    expect(seen.log).toEqual([`write ${RUN}.jsonl`, `sync ${RUN}.jsonl`, ...record]);
  },
);
