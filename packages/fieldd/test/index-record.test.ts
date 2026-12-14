import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAgentCatalogReaders,
  IndexEnrollmentRecordV2,
  LAYOUT,
  type SessionMarkFacts,
  type SessionTombFacts,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BulkId, BulkRecordPort } from "../src/history-ports";
import {
  BulkUnknown,
  IndexRecord,
  type IndexRecordEnv,
  RecordHeld,
  RecordUnseeded,
} from "../src/index-record";
import { SetsRefusal, storeName } from "../src/index-sets";
import { SCRIPTED_CATALOG } from "./agent-catalog-fixture";
import { expectPrivatePath, privateTempDir } from "./native-fs";

// HR-V2 (vfs-3a, 2026-11-27; S15.3 to S15.5, S15.7) — the record's model, its migration from format 1 and its
// publish. Each row is named by what it holds (`M: …` the migration, `F: …` the file, `B: …` the bulks' port, `R: …`
// the roots, `I3`, `I7`, `I8`, `I9` the invariants of S15.3 the model carries). A row makes a user root in the OS temp
// folder and removes it; no daemon starts here. The catalog is a table the test brings, read through its own readers,
// and no row compares an agent id to a literal.

// The disk's faults (vfs-3a mend, 2026-11-27): `write(2)` may take part of what it is given and say so only in its
// count (`half`), and a nearly full disk then refuses the rest (`full`). Off, every call is the real one.
const disk = vi.hoisted(() => ({
  fault: "none" as "none" | "half" | "full",
  calls: 0,
  /** renames still to refuse (EBUSY), and whether a copy aside is refused too (HR-V2, vfs-3b, 2026-11-28) */
  renameFails: 0,
  copyFails: false,
}));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const real = actual.writeSync as (...args: unknown[]) => number;
  const writeSync = (fd: number, data: unknown, ...rest: unknown[]): number => {
    if (disk.fault === "none") return real(fd, data, ...rest);
    disk.calls += 1;
    if (disk.fault === "full" && disk.calls > 1)
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    const bytes =
      typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data as Uint8Array);
    const offset = typeof data === "string" ? 0 : typeof rest[0] === "number" ? rest[0] : 0;
    const length =
      typeof data === "string" || typeof rest[1] !== "number" ? bytes.length - offset : rest[1];
    return actual.writeSync(fd, bytes, offset, Math.max(1, Math.floor(length / 2)));
  };
  const renameSync = (from: string, to: string): void => {
    if (disk.renameFails > 0) {
      disk.renameFails -= 1;
      throw Object.assign(new Error("EBUSY: resource busy or locked, rename"), { code: "EBUSY" });
    }
    actual.renameSync(from, to);
  };
  const writeFileSync = (...args: Parameters<typeof actual.writeFileSync>): void => {
    const options = args[2];
    if (disk.copyFails && typeof options === "object" && options?.flag === "wx")
      throw Object.assign(new Error("EROFS: read-only file system, open"), { code: "EROFS" });
    actual.writeFileSync(...args);
  };
  return { ...actual, writeSync, renameSync, writeFileSync };
});

const roots: string[] = [];
afterEach(() => {
  disk.fault = "none";
  disk.calls = 0;
  disk.renameFails = 0;
  disk.copyFails = false;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const readers = createAgentCatalogReaders(SCRIPTED_CATALOG);
const HOME = "/home/u";
const ownRoots = new Map(
  readers.table.flatMap((row) =>
    row.seams.rosetta !== null && row.layoutRoot !== null
      ? [[row.seams.rosetta.kind, row.layoutRoot.replace(/^~/, HOME)] as const]
      : [],
  ),
);
const agentOf = (kind: string): string => {
  const id = readers.idForKind(kind);
  if (id === undefined) throw new Error(`the test catalog has no row for the kind ${kind}`);
  return id;
};
const CC = "claude-code";
const CX = "codex";
const CLAUDE = agentOf(CC);
const CODEX = agentOf(CX);
const T0 = new Date("2026-11-27T06:00:00.000Z");
const AT = "2026-11-27T07:00:00.000Z";

interface Logged {
  readonly level: string;
  readonly event: string;
  readonly attrs: LogFields | undefined;
}

/** A user root, the record's path where LAYOUT puts it, and the facts a model reads beside its own. */
function world() {
  const root = privateTempDir(join(tmpdir(), "vf-index-record-"));
  roots.push(root);
  const user = join(root, "users", "f1");
  const data = (...parts: string[]) => join(user, ...parts);
  const w = {
    user,
    data,
    path: join(user, ...LAYOUT.INDEX_ENROLLMENT_FILE),
    homes: [join(user, ...LAYOUT.SPARK_HOMES_DIR)],
    live: [] as SessionMarkFacts[],
    tombs: [] as SessionTombFacts[],
    refused: new Set<string>(),
    logged: [] as Logged[],
    sets: new Map<string, string>(),
    clock: T0,
    env(): IndexRecordEnv {
      return {
        ownRoots,
        kindOf: readers.kindFor,
        homes: w.homes,
        refusedKinds: w.refused,
      };
    },
    logger(): Logger {
      const at = (level: string) => (event: string, _m: string, a?: unknown, b?: unknown) =>
        void w.logged.push({ level, event, attrs: (level === "error" ? b : a) as LogFields });
      return {
        child: () => w.logger(),
        trace: () => undefined,
        debug: () => undefined,
        info: at("info"),
        warn: at("warn"),
        error: at("error"),
        fatal: () => undefined,
        isLevelEnabled: () => true,
      } as unknown as Logger;
    },
    make(): IndexRecord {
      return new IndexRecord({
        path: w.path,
        env: () => w.env(),
        marks: { live: () => w.live, tombs: () => w.tombs },
        setOfProfile: (id) => w.sets.get(id),
        now: () => w.clock,
        logger: w.logger(),
      });
    },
    /** a fresh user root: no record yet, and rosetta's list of stores read and empty (S15.5 as amended) */
    fresh(): IndexRecord {
      const record = w.make();
      record.seedFromStores([]);
      return record;
    },
    write(record: unknown): string {
      mkdirSync(dirname(w.path), { recursive: true, mode: 0o700 });
      const text = `${JSON.stringify(record, null, 2)}\n`;
      writeFileSync(w.path, text, { mode: 0o600 });
      return text;
    },
    text(): string {
      return readFileSync(w.path, "utf8");
    },
    onDisk(): IndexEnrollmentRecordV2 {
      return IndexEnrollmentRecordV2.parse(JSON.parse(w.text()));
    },
  };
  return w;
}

const mark = (
  agent: string,
  session: string,
  over: Partial<SessionMarkFacts> = {},
): SessionMarkFacts => ({
  agent,
  session,
  set: "native",
  cwd: "/work/app",
  at: "2026-11-27T05:00:00.000Z",
  learned: "spawn",
  ...over,
});
const tomb = (agent: string, session: string, bulk: string, store: string): SessionTombFacts => ({
  agent,
  session,
  bulk,
  store,
  at: "2026-11-27T05:30:00.000Z",
});
const namesOf = (record: IndexEnrollmentRecordV2 | null): string[] =>
  (record?.stores ?? []).map((store) => store.name);
const storeOf = (record: IndexEnrollmentRecordV2, name: string) => {
  const found = record.stores.find((store) => store.name === name);
  if (found === undefined) throw new Error(`the record has no store ${name}`);
  return found;
};
const profileRoot = (w: ReturnType<typeof world>, set: string, dir: string) =>
  w.data("agents", "profiles", set, dir);

// ── M: the migration from format 1 ──

describe("M: a format-1 record is migrated in memory and written as format 2 at the first publish", () => {
  it("M: an empty record — nothing brought in, no root — migrates to an empty format 2, and owes history-kept once", () => {
    const w = world();
    const before = w.write({ format: 1, enabled_kinds: [], runtimes: [], updated_at: AT });
    const record = w.make();
    // nothing is written before the publish, and what the first publish will owe can be read before it
    expect(w.text()).toBe(before);
    expect(record.record()).toBeNull();
    expect(record.migrationOwed()).toEqual({ historyKeptOwed: true });
    const first = record.publish();
    expect(first.changed).toBe(true);
    expect(first.moved).toEqual({ historyKeptOwed: true });
    expect(record.migrationOwed()).toBeNull();
    expect(w.onDisk()).toEqual({
      format: 2,
      stores: [],
      delete: [],
      brought_in: [],
      retired: [],
      generations: {},
      updated_at: AT,
    });
    // once: a second publish, and a model read back from the file, owe nothing
    expect(record.publish().moved).toBeNull();
    const again = w.make().publish();
    expect(again).toMatchObject({ changed: false, moved: null });
    expect(w.make().migrationOwed()).toBeNull();
  });

  it("M: consent only — each enabled kind is brought in at the record's updated_at, and nothing is owed", () => {
    const w = world();
    w.write({ format: 1, enabled_kinds: [CX, CC], runtimes: [], updated_at: AT });
    const record = w.make();
    expect([...record.broughtIn()]).toEqual([
      [CC, AT],
      [CX, AT],
    ]);
    expect(record.migrationOwed()).toEqual({ historyKeptOwed: false });
    const out = record.publish();
    expect(out.moved).toEqual({ historyKeptOwed: false });
    expect(namesOf(out.record)).toEqual(["out-claude-code", "out-codex"]);
    expect(out.record.brought_in).toEqual([
      { kind: CC, at: AT },
      { kind: CX, at: AT },
    ]);
    // a record with no updated_at brings in at the moment it is read
    const w2 = world();
    w2.write({ format: 1, enabled_kinds: [CC], runtimes: [] });
    expect([...w2.make().broughtIn()]).toEqual([[CC, T0.toISOString()]]);
  });

  it("M: profiles only — each managed root a sign-in root of its set: from the profile's own record, else from its folder, else r<8 hex>", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const named = w.data("agents", "roots", "claude", "uuid-1");
    const stray = "/srv/elsewhere/codex-root";
    w.sets.set("claude:named", "team");
    w.write({
      format: 1,
      enabled_kinds: [],
      runtimes: [
        { kind: CC, data_root: work, label: "Work", profile_id: "claude:work" },
        { kind: CC, data_root: named, profile_id: "claude:named" },
        { kind: CX, data_root: stray },
      ],
      updated_at: AT,
    });
    const record = w.make();
    const sets = record.roots().map((root) => [root.root, root.set]);
    expect(sets).toEqual([
      [work, "work"],
      [named, "team"],
      [stray, expect.stringMatching(/^r[0-9a-f]{8}$/)],
    ]);
    const out = record.publish().record;
    const fallback = record.roots()[2]?.set ?? "";
    expect(namesOf(out)).toEqual([`profile-${fallback}`, "profile-team", "profile-work"].sort());
    expect(storeOf(out, "profile-work").sources).toEqual([
      {
        kind: CC,
        root: work,
        label: "Work",
        profile_id: "claude:work",
        set: "work",
        exclude: { projects: w.homes, sessions: [] },
      },
    ]);
    // the profile's own record wins over the folder
    const w2 = world();
    const work2 = profileRoot(w2, "work", "claude-1a2b3c4d");
    w2.sets.set("claude:work", "elsewhere");
    w2.write({
      format: 1,
      enabled_kinds: [],
      runtimes: [{ kind: CC, data_root: work2, profile_id: "claude:work" }],
    });
    expect(
      w2
        .make()
        .roots()
        .map((root) => root.set),
    ).toEqual(["elsewhere"]);
  });

  it("M: retired rows — a root the person retired stays readable, retired; a root the daemon refused stays only among the retired rows", () => {
    const w = world();
    const kept = profileRoot(w, "old", "claude-0000aaaa");
    const refused = profileRoot(w, "bad", "codex-0000bbbb");
    w.write({
      format: 1,
      enabled_kinds: [CC],
      runtimes: [],
      retired: [
        { kind: CC, data_root: kept, label: "Old", retired_at: "2026-11-20T00:00:00Z" },
        {
          kind: CX,
          data_root: refused,
          retired_at: "2026-11-21T00:00:00Z",
          refused: { detail: "--enroll /x: unknown agent kind" },
        },
      ],
      updated_at: AT,
    });
    const record = w.make();
    expect(record.roots()).toEqual([
      { kind: CC, root: kept, set: "old", label: "Old", retiredAt: "2026-11-20T00:00:00Z" },
    ]);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["profile-old", "out-claude-code"]);
    expect(storeOf(out, "profile-old").sources.map((held) => held.root)).toEqual([kept]);
    // both rows stay, as they were
    expect(out.retired?.map((row) => row.data_root)).toEqual([kept, refused]);
    expect(out.retired?.[1]?.refused).toEqual({ detail: "--enroll /x: unknown agent kind" });
    // and a model read back from the file holds the retired root retired
    expect(w.make().roots()[0]?.retiredAt).toBe("2026-11-20T00:00:00Z");
    expect(
      w
        .make()
        .bulks()
        .find((bulk) => bulk.id === "profile:old")?.retired,
    ).toBe(true);
  });

  it("M: unknown fields at every level are read, and none is carried into format 2", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    w.write({
      format: 1,
      enabled_kinds: [CC],
      runtimes: [{ kind: CC, data_root: work, someday: true }],
      retired: [],
      exclude_cwds: ["/x"],
      future_key: { a: 1 },
      updated_at: AT,
    });
    const out = w.make().publish().record;
    expect(namesOf(out)).toEqual(["profile-work", "out-claude-code"]);
    const text = w.text();
    for (const key of ["future_key", "someday", "exclude_cwds", "enabled_kinds", "runtimes"])
      expect(text).not.toContain(key);
  });

  it("M: one spelling per root through the migration — a runtime's spelling wins over a retired row's respelling, and a root that nests is kept among the retired rows, never read", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const own = ownRoots.get(CC) ?? "";
    w.write({
      format: 1,
      enabled_kinds: [],
      runtimes: [
        { kind: CC, data_root: `${work}/` },
        { kind: CX, data_root: `${own}/inner` },
      ],
      retired: [{ kind: CC, data_root: work, retired_at: "2026-11-20T00:00:00Z" }],
      updated_at: AT,
    });
    const record = w.make();
    expect(record.roots().map((root) => root.root)).toEqual([`${work}/`]);
    // the stale row beside the root that is read is gone (read back it would mark that root retired); the root that
    // nests with an agent's own root (of another kind: S1 rule 8 refuses it once that own root is read) is kept as a row
    expect(record.retired().map((row) => row.data_root)).toEqual([`${own}/inner`]);
    expect(w.logged.map((row) => row.event)).toContain("fieldd.index.enrollment_root_not_migrated");
    // it renders: no roots-nest, no source-root-own
    const out = record.publish().record;
    expect(storeOf(out, "profile-work").sources.map((held) => held.root)).toEqual([`${work}/`]);
  });
});

// ── F: the file ──

describe("F: the file — round trip, held, set aside, refused, rolled back", () => {
  it("F: format 2 round-trips byte for byte, 0600 in a 0700 folder; a publish that changes nothing writes nothing", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1"), mark(CODEX, "c1", { spark: "sp-vela00000000", cwd: w.homes[0] })];
    const record = w.fresh();
    record.bringIn([CX], AT);
    const first = record.publish();
    expect(first.changed).toBe(true);
    expectPrivatePath(w.path, 0o600);
    expectPrivatePath(dirname(w.path), 0o700);
    const bytes = w.text();
    expect(bytes).toBe(`${JSON.stringify(first.record, null, 2)}\n`);
    expect(record.publish().changed).toBe(false);
    const reread = w.make();
    expect(reread.record()).toEqual(first.record);
    expect(reread.publish().changed).toBe(false);
    expect(w.text()).toBe(bytes);
    // nothing of a temp file is left beside it
    expect(readdirSync(dirname(w.path))).toEqual(["enrollment.json"]);
  });

  it("F: a format above 2 is held — never written over, nothing published, nothing named", () => {
    const w = world();
    const held = w.write({ format: 3, stores: [{ name: "x", sources: [] }] });
    const record = w.make();
    expect(record.held()).toEqual({ format: 3 });
    expect(() => record.publish()).toThrow(RecordHeld);
    record.bringIn([CC], AT);
    expect(() => record.publish()).toThrow(RecordHeld);
    expect(w.text()).toBe(held);
    expect(record.bulks()).toEqual([]);
    expect(record.unfinished()).toEqual([]);
    expect(w.logged.map((row) => row.event)).toContain("fieldd.index.enrollment_held");
  });

  it("F: an unreadable record is set aside with its bytes, and the model starts empty — bad JSON, a format-2 record the contract refuses, and no format", () => {
    for (const bad of ["{not json", '{"format":2,"stores":"x"}', '{"stores":[]}']) {
      const w = world();
      mkdirSync(dirname(w.path), { recursive: true });
      writeFileSync(w.path, bad);
      const record = w.make();
      expect(existsSync(w.path)).toBe(false);
      const aside = readdirSync(dirname(w.path)).filter((name) => name.includes(".unreadable-"));
      expect(aside).toHaveLength(1);
      expect(readFileSync(join(dirname(w.path), aside[0] ?? ""), "utf8")).toBe(bad);
      expect(record.roots()).toEqual([]);
      expect([...record.broughtIn()]).toEqual([]);
      expect(w.logged.map((row) => row.event)).toContain("fieldd.index.enrollment_unreadable");
      // a set-aside record is a lost one: nothing is published before rosetta's list is read (S15.5 as amended)
      expect(record.needsSeed()).toBe(true);
      expect(() => record.publish()).toThrow(RecordUnseeded);
      expect(existsSync(w.path)).toBe(false);
      record.seedFromStores([]);
      // and it owes nothing: it is not a move from format 1
      expect(record.publish().moved).toBeNull();
    }
  });

  // HR-V2 (vfs-3a, 2026-11-27): a folder at the record's path made the constructor throw EISDIR at every boot until
  // a person moved it, and nothing was set aside
  it("F: a folder at the record's path is set aside with what it holds, whatever its mode — the record is a lost one, asks for the seed, and is then written at its path", () => {
    for (const mode of [0o755, 0o700]) {
      const w = world();
      mkdirSync(w.path, { recursive: true, mode });
      writeFileSync(join(w.path, "kept.txt"), "kept");
      const record = w.make();
      expect(existsSync(w.path)).toBe(false);
      const aside = readdirSync(dirname(w.path)).filter((name) => name.includes(".unreadable-"));
      expect(aside).toHaveLength(1);
      expect(readFileSync(join(dirname(w.path), aside[0] ?? "", "kept.txt"), "utf8")).toBe("kept");
      expect(w.logged.map((row) => row.event)).toContain("fieldd.index.enrollment_unreadable");
      expect(record.roots()).toEqual([]);
      expect(record.migrationOwed()).toBeNull();
      // a lost record: nothing is published before rosetta's list is read
      expect(record.needsSeed()).toBe(true);
      expect(() => record.publish()).toThrow(RecordUnseeded);
      record.seedFromStores([]);
      expect(record.publish()).toMatchObject({ changed: true, moved: null });
      expect(statSync(w.path).isFile()).toBe(true);
      expect(w.onDisk().format).toBe(2);
    }
  });

  it("F: a lost record — no file, or one set aside — publishes nothing until rosetta's list was read; then it publishes the seeded generation", () => {
    for (const lost of ["none", "set-aside"] as const) {
      const w = world();
      if (lost === "set-aside") {
        mkdirSync(dirname(w.path), { recursive: true });
        writeFileSync(w.path, "{not json");
      }
      // the case: every session of the last clear ran here again, so no tomb stands
      w.live = [mark(CLAUDE, "a1")];
      const record = w.make();
      expect(record.needsSeed()).toBe(true);
      expect(() => record.publish()).toThrow(RecordUnseeded);
      expect(record.wouldPublish(`ran:${CC}`, [], AT)?.rule).toBe("unseeded");
      expect(existsSync(w.path)).toBe(false);
      expect(record.record()).toBeNull();
      // what the model learns meanwhile waits for the seed; it is not lost
      record.bringIn([CX], AT);
      expect(() => record.publish()).toThrow(RecordUnseeded);
      // rosetta's list: the live store is g2, the first generation is still being deleted
      expect(record.seedFromStores(["here-claude-code", "here-claude-code-g2", "_legacy"])).toBe(
        true,
      );
      expect(record.needsSeed()).toBe(false);
      const out = record.publish().record;
      expect(namesOf(out)).toEqual(["here-claude-code-g2", "out-codex"]);
      expect(out.delete).toEqual(["here-claude-code"]);
      // read back, it is a record: no seed is asked again
      expect(w.make().needsSeed()).toBe(false);
    }
    // a fresh user root: rosetta's list is empty, and the seed still ends the wait
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.make();
    expect(record.seedFromStores([])).toBe(false);
    expect(record.needsSeed()).toBe(false);
    expect(namesOf(record.publish().record)).toEqual(["here-claude-code"]);
  });

  it("F: a format-2 record read from disk and a format-1 migration need no seed", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    w.fresh().publish();
    const reread = w.make();
    expect(reread.needsSeed()).toBe(false);
    expect(reread.publish().changed).toBe(false);
    const w1 = world();
    w1.write({ format: 1, enabled_kinds: [CC], runtimes: [], updated_at: AT });
    const migrated = w1.make();
    expect(migrated.needsSeed()).toBe(false);
    expect(migrated.publish().moved).toEqual({ historyKeptOwed: false });
    // a held record is not a lost one: it stays held
    const w3 = world();
    w3.write({ format: 3, stores: [] });
    expect(w3.make().needsSeed()).toBe(false);
  });

  // HR-V2 (vfs-3a, 2026-11-27; S15.5 as amended): the start record of a lost record sits AT the record's path. Read
  // as an ordinary format-2 record, a fieldd that died between it and the seed published unseeded at its next boot
  it("F: the start record of a lost record — a format-2 file that carries seed_owed: true loads as unseeded, stays where it is until the seed, and no publish writes the key", () => {
    const w = world();
    const start = w.write({ format: 2, stores: [], delete: [], seed_owed: true, updated_at: AT });
    // the case: the last clear's sessions ran here again, so no tomb holds the cleared generation's name
    w.live = [mark(CLAUDE, "a1")];
    const record = w.make();
    expect(record.needsSeed()).toBe(true);
    expect(() => record.publish()).toThrow(RecordUnseeded);
    expect(record.wouldPublish(`ran:${CC}`, [], AT)?.rule).toBe("unseeded");
    expect(record.record()).toBeNull();
    expect(record.held()).toBeNull();
    expect(record.migrationOwed()).toBeNull();
    // it is the daemon's input until the seed: neither set aside nor written over
    expect(w.text()).toBe(start);
    expect(readdirSync(dirname(w.path))).toEqual(["enrollment.json"]);
    // a fieldd that dies here finds the same at its next boot
    expect(w.make().needsSeed()).toBe(true);
    expect(w.text()).toBe(start);
    record.seedFromStores(["here-claude-code", "here-claude-code-g2"]);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["here-claude-code-g2"]);
    expect(out.delete).toEqual(["here-claude-code"]);
    expect(w.text()).not.toContain("seed_owed");
    // the start record is no record to roll back to
    expect(record.rollback()).toBe(false);
    expect(w.make().needsSeed()).toBe(false);

    // the seam's own row: the key alone, an empty list, and the file after the publish
    const bare = world();
    mkdirSync(dirname(bare.path), { recursive: true, mode: 0o700 });
    writeFileSync(bare.path, '{"format":2,"stores":[],"delete":[],"seed_owed":true}');
    const booted = bare.make();
    expect(booted.needsSeed()).toBe(true);
    expect(() => booted.publish()).toThrow(RecordUnseeded);
    booted.seedFromStores([]);
    booted.publish();
    expect(bare.text()).not.toContain("seed_owed");
    expect(bare.onDisk().stores).toEqual([]);

    // seed_owed: false owes nothing: an ordinary record
    const plain = world();
    plain.write({ format: 2, stores: [], delete: [], seed_owed: false, updated_at: AT });
    expect(plain.make().needsSeed()).toBe(false);

    // a value that is no boolean, and a start record that names a store, are no record this build can trust: each is
    // set aside with its bytes, which is a lost record too, never read as seeded and never written over
    for (const odd of [
      { format: 2, stores: [], delete: [], seed_owed: "yes" },
      { format: 2, stores: [], delete: [], seed_owed: null },
      { format: 2, stores: [{ name: "here-claude-code", sources: [] }], seed_owed: true },
      { format: 2, stores: [], delete: ["here-claude-code"], seed_owed: true },
    ]) {
      const o = world();
      const bytes = o.write(odd);
      const lost = o.make();
      expect(lost.needsSeed()).toBe(true);
      expect(() => lost.publish()).toThrow(RecordUnseeded);
      const aside = readdirSync(dirname(o.path)).filter((name) => name.includes(".unreadable-"));
      expect(aside).toHaveLength(1);
      expect(readFileSync(join(dirname(o.path), aside[0] ?? ""), "utf8")).toBe(bytes);
    }
  });

  it("F: a seed holds a bulk the model learns after it — a profile enrolled after the list was read is named at the generation the list holds", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const record = w.make();
    // seeded before the profiles' reconcile: the model knew no set "work" yet
    record.seedFromStores(["profile-work-g3", "profile-work-g2"]);
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work", label: "Work" });
    const tried = record.preview();
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["profile-work-g3"]);
    expect(out.delete).toEqual(["profile-work", "profile-work-g2"]);
    expect(tried.stores).toEqual(out.stores);
  });

  it("F: a set-aside whose rename fails copies the bytes aside and never writes over them; when the copy fails too the record is held", () => {
    const w = world();
    w.write({});
    writeFileSync(w.path, "{ not json");
    disk.renameFails = 1;
    const record = w.make();
    const aside = readdirSync(dirname(w.path)).filter((name) => name.includes(".unreadable-"));
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dirname(w.path), aside[0] ?? ""), "utf8")).toBe("{ not json");
    expect(record.needsSeed()).toBe(true);
    record.seedFromStores([]);
    record.publish();
    expect(readFileSync(join(dirname(w.path), aside[0] ?? ""), "utf8")).toBe("{ not json");
    // neither moved nor copied: held, and nothing is written over it
    const v = world();
    v.write({});
    writeFileSync(v.path, "{ still not json");
    disk.renameFails = 1;
    disk.copyFails = true;
    const held = v.make();
    expect(held.held()).not.toBeNull();
    disk.copyFails = false;
    expect(() => held.publish()).toThrow(RecordHeld);
    expect(readFileSync(v.path, "utf8")).toBe("{ still not json");
  });

  it("F: publish() answers a copy — an edit of what it answered changes neither record() nor the next render", () => {
    const w = world();
    w.live = [mark(CODEX, "c1")];
    const record = w.fresh();
    const answered = record.publish().record;
    answered.stores.splice(0);
    expect(namesOf(record.record())).toEqual(["here-codex"]);
    w.live = [mark(CODEX, "c1"), mark(CODEX, "c2")];
    const next = record.publish().record;
    expect(storeOf(next, "here-codex").sources[0]?.include?.sessions).toEqual(["c1", "c2"]);
  });

  it("F: a loaded record with one source in both sources and withheld is read as sources has it — the first publish stands and writes the source once", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1", { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` })];
    const twice = {
      kind: CC,
      include: { projects: w.homes, sessions: ["a1"] },
      exclude: { sessions: [] },
    };
    w.write({
      format: 2,
      stores: [
        {
          name: "sparks",
          bulk: { of: "sparks" },
          sources: [twice],
          withheld: [{ ...twice, include: { projects: w.homes, sessions: ["a1", "a2"] } }],
        },
      ],
      delete: [],
      generations: { sparks: 1 },
    });
    const record = w.make();
    expect(record.needsSeed()).toBe(false);
    const published = record.publish().record;
    const sparks = storeOf(published, "sparks");
    expect(sparks.sources.filter((source) => source.kind === CC)).toHaveLength(1);
    expect(sparks.withheld ?? []).toEqual([]);
  });

  it("F: S15.5's own fixture loads through the model — no seed asked, its four bulks named by their bulk keys", () => {
    const w = world();
    const fixture = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "contracts",
        "fixtures",
        "index-enrollment.format2.vibefield.json",
      ),
      "utf8",
    );
    mkdirSync(dirname(w.path), { recursive: true, mode: 0o700 });
    writeFileSync(w.path, fixture, { mode: 0o600 });
    const record = w.make();
    expect(record.needsSeed()).toBe(false);
    expect(record.written()).toBe(true);
    expect(
      record
        .bulks()
        .map((bulk) => bulk.id)
        .sort(),
    ).toEqual(["out:codex", "profile:work", "ran:claude-code", "sparks"].sort());
    expect(record.broughtIn().get(CX)).toBe("2026-11-24T10:00:00Z");
  });

  it("F: a write the disk takes in parts is finished; one it refuses part way throws, and the record on disk stays as it was, byte for byte", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    const before = w.text();
    // write(2) takes half of what it is given, each time: every byte still lands
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a2")];
    disk.fault = "half";
    const whole = record.publish();
    disk.fault = "none";
    expect(disk.calls).toBeGreaterThan(1);
    expect(w.text()).toBe(`${JSON.stringify(whole.record, null, 2)}\n`);
    const good = w.text();
    expect(good).not.toBe(before);
    // a nearly full disk takes half and then refuses the rest: the publish throws, nothing replaced the record, and
    // no temp file is left beside it
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a2"), mark(CLAUDE, "a3")];
    disk.calls = 0;
    disk.fault = "full";
    expect(() => record.publish()).toThrow(/ENOSPC/);
    disk.fault = "none";
    expect(w.text()).toBe(good);
    expect(readdirSync(dirname(w.path))).toEqual(["enrollment.json"]);
    // the next boot reads the record whole, and the next publish writes what the failed one could not
    const booted = w.make();
    expect(booted.needsSeed()).toBe(false);
    expect(booted.roots()).toEqual([]);
    expect(namesOf(booted.record())).toEqual(["here-claude-code"]);
    expect(storeOf(record.publish().record, "here-claude-code")).toBeDefined();
    expect(w.text()).not.toBe(good);
  });

  it("F: publish never writes what the validator refuses — the file and the model's names stay as they were", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    const before = w.text();
    // a session id the grammar refuses, and then no sparks' homes folder
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a/b")];
    expect(() => record.publish()).toThrow(SetsRefusal);
    expect(w.text()).toBe(before);
    w.live = [mark(CLAUDE, "a1")];
    w.homes = [];
    expect(() => record.publish()).toThrow(SetsRefusal);
    expect(w.text()).toBe(before);
  });

  // HR-V2 (vfs-3a, 2026-11-27): with an empty map of own roots every kind read as excused, the
  // publish wrote every store with no source, and the sparks' source over a cleared profile's root never came back
  it("F: an env with no own root at all is refused — nothing is written, and the sparks' source over a cleared profile's root stays", () => {
    const w = world();
    const work = w.data("agents", "profiles", "work", "codex-1a2b3c4d");
    w.live = [
      mark(CODEX, "x1", { set: "work", spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
      mark(CLAUDE, "a1"),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work", label: "Work" });
    record.publish();
    record.endProfile("work", "clear", AT);
    const before = record.publish().record;
    const overWork = before.stores
      .find((store) => store.bulk?.of === "sparks")
      ?.sources.find((held) => held.root === work);
    expect(overWork?.include?.sessions).toEqual(["x1"]);
    const text = w.text();
    const full = w.env;
    w.env = () => ({ ...full(), ownRoots: new Map() });
    let rule: string | undefined;
    try {
      record.publish();
    } catch (error) {
      if (error instanceof SetsRefusal) rule = error.rule;
    }
    expect(rule).toBe("own-roots");
    expect(record.wouldPublish("sparks", [], AT)?.rule).toBe("own-roots");
    expect(w.text()).toBe(text);
    w.env = full;
    expect(record.publish()).toMatchObject({ changed: false, record: before });
  });

  it("F: a refusal rolls the file back to the last bytes rosetta took, and the next render carries from them", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    record.accept();
    const accepted = w.text();
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a2")];
    record.publish();
    expect(w.text()).not.toBe(accepted);
    expect(record.rollback()).toBe(true);
    expect(w.text()).toBe(accepted);
    expect(record.record()).toEqual(JSON.parse(accepted));
    // a second rollback has nothing to do
    expect(record.rollback()).toBe(false);
    // a model read from disk takes its bytes as accepted
    const reread = w.make();
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a3")];
    reread.publish();
    expect(reread.rollback()).toBe(true);
    expect(w.text()).toBe(accepted);
  });
});

// ── B: the bulks' port ──

describe("B: the bulks' port, the record's half (S15.7)", () => {
  it("B: IndexRecord is the port less apply(), which the index service owns: the compiler holds it", () => {
    type Holds = IndexRecord extends Omit<BulkRecordPort, "apply"> ? true : never;
    const held: Holds = true;
    expect(held).toBe(true);
  });

  it("B: bringIn adds and never withdraws, and answers whether anything changed", () => {
    const w = world();
    const record = w.make();
    expect(record.bringIn([CC], AT)).toBe(true);
    expect(record.bringIn([CC], "2026-11-28T00:00:00Z")).toBe(false);
    expect(record.bringIn([], AT)).toBe(false);
    expect(record.bringIn([CX, CC], "2026-11-28T00:00:00Z")).toBe(true);
    expect([...record.broughtIn()]).toEqual([
      [CC, AT],
      [CX, "2026-11-28T00:00:00Z"],
    ]);
    expect(() => record.bringIn(["Not A Kind"], AT)).toThrow();
  });

  it("B: bulks() names each store of the record by its bulk key — the sparks', a profile's with its label, here and out with their kind and when", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    w.live = [
      mark(CLAUDE, "a1"),
      mark(CODEX, "s1", { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
    ];
    const record = w.fresh();
    expect(record.bulks()).toEqual([]);
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work", label: "Work" });
    record.bringIn([CX], AT);
    record.publish();
    expect(record.bulks()).toEqual([
      { id: "sparks", store: "sparks" },
      { id: "profile:work", store: "profile-work", profileSet: "work", label: "Work" },
      { id: `ran:${CC}`, store: "here-claude-code", kind: CC },
      { id: `out:${CX}`, store: "out-codex", kind: CX, broughtInAt: AT },
    ]);
  });

  it("B: clear(ran) — the store goes to delete, the next generation takes its place, cleared_at is set", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    expect(record.clear(`ran:${CC}`, AT)).toEqual({
      deleting: "here-claude-code",
      next: "here-claude-code-g2",
    });
    // the clear's tombs, as the clear writes them before (S15.7 step 4)
    w.live = [];
    w.tombs = [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")];
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["here-claude-code-g2"]);
    expect(storeOf(out, "here-claude-code-g2").sources).toEqual([]);
    expect(out.delete).toEqual(["here-claude-code"]);
    expect(out.generations).toEqual({ "here-claude-code": 2 });
    expect(out.cleared_at).toBe(AT);
    expect(record.unfinished()).toEqual([]);
  });

  it("B: clear(out) — the kind leaves brought_in, its store goes to delete, nothing takes its place; a second bring-in names a new store", () => {
    const w = world();
    const record = w.fresh();
    record.bringIn([CX], AT);
    record.publish();
    expect(record.clear(`out:${CX}`, AT)).toEqual({ deleting: "out-codex", next: null });
    expect([...record.broughtIn()]).toEqual([]);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual([]);
    expect(out.delete).toEqual(["out-codex"]);
    record.bringIn([CX], "2026-11-28T00:00:00Z");
    expect(namesOf(record.publish().record)).toEqual(["out-codex-g2"]);
  });

  it("B: clear(sparks) and clear of a kept profile — each lives on in its next generation", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    w.live = [mark(CLAUDE, "s1", { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` })];
    const record = w.fresh();
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work" });
    record.publish();
    expect(record.clear("sparks", AT)).toEqual({ deleting: "sparks", next: "sparks-g2" });
    expect(record.clear("profile:work", AT)).toEqual({
      deleting: "profile-work",
      next: "profile-work-g2",
    });
    w.live = [];
    w.tombs = [tomb(CLAUDE, "s1", "sparks", "sparks")];
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["sparks-g2", "profile-work-g2"]);
    expect(out.delete).toEqual(["profile-work", "sparks"]);
  });

  // HR-V2 (vfs-3a, 2026-11-27): `next` is the name a render gives the bulk's next store, never a count of what the
  // next record lists. The bulk's store is read from `bulks()` after the publish
  it("B: clear's next is the name the next generation takes, not a promise — an agent that left the catalog is written no store, bulks() after the publish says so, and back in the catalog it is written under that name", () => {
    const w = world();
    w.live = [mark(CODEX, "c1")];
    const record = w.fresh();
    record.publish();
    expect(record.bulks()).toEqual([{ id: `ran:${CX}`, store: "here-codex", kind: CX }]);
    // the agent leaves this build's catalog: it has no own root
    const full = w.env;
    w.env = () => ({
      ...full(),
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CX)),
    });
    expect(record.clear(`ran:${CX}`, AT)).toEqual({
      deleting: "here-codex",
      next: "here-codex-g2",
    });
    w.live = [];
    w.tombs = [tomb(CODEX, "c1", `ran:${CX}`, "here-codex")];
    const out = record.publish().record;
    expect(namesOf(out)).toEqual([]);
    expect(out.delete).toEqual(["here-codex"]);
    expect(record.bulks()).toEqual([]);
    // back in the catalog: the store is written, under the name the clear gave
    w.env = full;
    expect(namesOf(record.publish().record)).toEqual(["here-codex-g2"]);
    expect(record.bulks()).toEqual([{ id: `ran:${CX}`, store: "here-codex-g2", kind: CX }]);
  });

  it("B: clear of a bulk the record holds no store of throws, and changes nothing", () => {
    const w = world();
    const record = w.fresh();
    expect(() => record.clear(`ran:${CC}`, AT)).toThrow(BulkUnknown);
    record.publish();
    const before = w.text();
    expect(() => record.clear("profile:nobody", AT)).toThrow(BulkUnknown);
    expect(record.publish().changed).toBe(false);
    expect(w.text()).toBe(before);
  });

  it("B: members(bulk) — every live mark the one rule places there: a crew run in a spark's folder is the sparks', never This Mac's", () => {
    const w = world();
    w.live = [
      mark(CLAUDE, "a1"),
      mark(CLAUDE, "crew", { cwd: `${w.homes[0]}/vela/notes` }),
      mark(CODEX, "w1", { set: "work" }),
      mark(CLAUDE, "plain", { set: undefined }),
    ];
    const record = w.make();
    expect(record.members(`ran:${CC}`)).toEqual([{ agent: CLAUDE, session: "a1", set: "native" }]);
    expect(record.members("sparks")).toEqual([{ agent: CLAUDE, session: "crew", set: "native" }]);
    expect(record.members("profile:work")).toEqual([{ agent: CODEX, session: "w1", set: "work" }]);
    expect(record.members(`out:${CC}`)).toEqual([]);
    // with no homes folder it refuses, as the rule does
    w.homes = [];
    expect(() => record.members("sparks")).toThrow(SetsRefusal);
  });

  it("B: wouldPublish — the record a clear would publish, with its rows as tombs of the bulk's store, tried on a copy: undefined when it stands, the refusal when not, and nothing changes", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.bringIn([CC], AT);
    record.publish();
    const before = w.text();
    expect(
      record.wouldPublish(`ran:${CC}`, [{ agent: CLAUDE, session: "a1", set: "native" }], AT),
    ).toBeUndefined();
    // a row the record cannot carry (an id the grammar refuses, written into the outside store's exclude): refused,
    // under the render's own rule, and nothing moved
    const refused = record.wouldPublish(`ran:${CC}`, [{ agent: CLAUDE, session: "a/b" }], AT);
    expect(refused?.rule).toBe("filter-session-id");
    expect(refused?.message).toContain("out-claude-code");
    expect(refused?.message).not.toContain("a/b");
    expect(record.wouldPublish("profile:nobody", [], AT)?.rule).toBe("bulk-unknown");
    expect(w.text()).toBe(before);
    expect(record.publish().changed).toBe(false);
    expect(record.bulks().map((bulk) => bulk.store)).toEqual([
      "here-claude-code",
      "out-claude-code",
    ]);
    // the clear it tried, done for real with those tombs, publishes what the try rendered
    const tried = record.preview({
      clear: `ran:${CC}`,
      tombs: [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")],
      at: AT,
    });
    record.clear(`ran:${CC}`, AT);
    w.live = [];
    w.tombs = [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")];
    expect(record.publish().record.stores).toEqual(tried.stores);
  });

  // HR-V2 (vfs-3a, 2026-11-28): a clear tombstones what rosetta lists of the bulk's store and what the marks place in
  // the bulk. While a source of that store which takes sessions in by folder is not read (its kind refused by the
  // running daemon, or with no own root in this build), a session under that folder that has no mark is in neither
  // list. The try passed, the clear committed, and the next generation read the same folder with no exclude for that
  // session: the cleared history came back with the kind.
  it("B: wouldPublish refuses a clear while its bulk's store does not read a source it takes in by folder — a kept profile's and the sparks'; a This Mac clear, an outside clear and a profile of a kind that is read still pass, and so does the refused one once its kind is read again and published", () => {
    // 2026-11-28 (S15.7 as amended, changed in the open): the try's own word is `not-read`, never the
    // validator's `withheld`, which is a renderer fault
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const home = profileRoot(w, "home", "claude-5e6f7a8b");
    // no mark is the profile's: what its root holds, rosetta alone can list
    w.live = [
      mark(CODEX, "s1", { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
      mark(CODEX, "c1"),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work" });
    record.enrollRoot({ kind: CC, dataRoot: home, set: "home" });
    record.bringIn([CX], AT);
    record.publish();
    record.accept();
    const sparks = [{ agent: CODEX, session: "s1", set: "native" }];
    const here = [{ agent: CODEX, session: "c1", set: "native" }];
    const ruleOf = (
      from: IndexRecord,
      bulk: BulkId,
      rows: readonly { agent: string; session: string; set?: string }[] = [],
    ): string | undefined => from.wouldPublish(bulk, rows, AT)?.rule;
    // every kind read: each clear's record stands
    expect(ruleOf(record, "profile:work")).toBeUndefined();
    expect(ruleOf(record, "sparks", sparks)).toBeUndefined();

    // the daemon refuses the kind. Before any publish says so the try refuses already: nothing of the kind is read now
    w.refused.add(CX);
    expect(ruleOf(record, "profile:work")).toBe("not-read");
    expect(ruleOf(record, "sparks", sparks)).toBe("not-read");
    record.publish();
    const text = w.text();
    const withheld = storeOf(w.onDisk(), "profile-work");
    expect(withheld.sources).toEqual([]);
    expect(withheld.withheld).toMatchObject([{ kind: CX, root: work }]);
    // the profile's source reads its root whole, and no mark names what is in it
    expect(withheld.withheld?.[0]).not.toHaveProperty("include");
    expect(record.members("profile:work")).toEqual([]);
    const refused = record.wouldPublish("profile:work", [], AT);
    expect(refused?.rule).toBe("not-read");
    expect(refused?.message).toContain("is not read now");
    // the sparks' sources take in the homes folder
    expect(ruleOf(record, "sparks", sparks)).toBe("not-read");
    // a store that takes in by session id alone, a clear that writes no tomb and starts no next generation, and a
    // profile of a kind that is read: each still passes
    expect(storeOf(w.onDisk(), "here-codex").withheld).toMatchObject([
      { kind: CX, include: { sessions: ["c1"] } },
    ]);
    expect(ruleOf(record, `ran:${CX}`, here)).toBeUndefined();
    expect(ruleOf(record, `out:${CX}`)).toBeUndefined();
    expect(ruleOf(record, "profile:home")).toBeUndefined();
    // the try changed nothing
    expect(w.text()).toBe(text);
    expect(record.publish().changed).toBe(false);

    // read back from the file after a restart, the same
    const reborn = w.make();
    expect(ruleOf(reborn, "profile:work")).toBe("not-read");
    expect(ruleOf(reborn, "sparks", sparks)).toBe("not-read");
    expect(ruleOf(reborn, `ran:${CX}`, here)).toBeUndefined();
    expect(ruleOf(reborn, `out:${CX}`)).toBeUndefined();

    // the kind is read again: refused until the record that names the source again is published, then each passes
    w.refused.clear();
    expect(ruleOf(record, "profile:work")).toBe("not-read");
    record.publish();
    expect(w.text()).not.toContain("withheld");
    expect(ruleOf(record, "profile:work")).toBeUndefined();
    expect(ruleOf(record, "sparks", sparks)).toBeUndefined();

    // a kind with no own root in this build is as unread as one the daemon refuses
    const full = w.env;
    w.env = () => ({
      ...full(),
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CX)),
    });
    record.publish();
    expect(ruleOf(record, "profile:work")).toBe("not-read");
    expect(ruleOf(record, "profile:home")).toBeUndefined();
    // a withheld source written with `include: null` reads its root whole too
    const byHand = w.onDisk();
    const source = storeOf(byHand, "profile-work").withheld?.[0];
    if (source === undefined) throw new Error("the profile's store withholds no source");
    source.include = null;
    w.write(byHand);
    expect(ruleOf(w.make(), "profile:work")).toBe("not-read");
  });

  it("B: a validator refusal still comes out of wouldPublish under its own rule, never one of the try's three", () => {
    const w = world();
    // past S1's bound on one list: This Mac's ran-here list of one agent holds 100,001 sessions
    w.live = Array.from({ length: 100_001 }, (_, i) => mark(CODEX, `s${i}`));
    const record = w.fresh();
    record.bringIn([CX], AT);
    let rule: string | undefined;
    try {
      record.preview();
    } catch (error) {
      rule = (error as { rule?: string }).rule;
    }
    expect(rule).toBe("bounds");
    w.live = [];
    record.publish();
    w.live = Array.from({ length: 100_001 }, (_, i) => mark(CODEX, `s${i}`));
    const refused = record.wouldPublish(`out:${CX}`, [], AT);
    expect(refused?.rule).toBe("bounds");
    expect(["unseeded", "bulk-unknown", "not-read"]).not.toContain(refused?.rule);
  });

  it("B: written() — false on a fresh model and while a lost record waits for its seed; true after the first publish and after loading a format-2 file; false after loading a start record or a set-aside", () => {
    const w = world();
    const fresh = w.make();
    expect(fresh.written()).toBe(false);
    expect(fresh.needsSeed()).toBe(true);
    fresh.seedFromStores([]);
    expect(fresh.written()).toBe(false);
    fresh.publish();
    expect(fresh.written()).toBe(true);
    expect(w.make().written()).toBe(true);
    // the start record of a lost record is not a record the model reads
    w.write({ format: 2, stores: [], delete: [], seed_owed: true, updated_at: AT });
    const started = w.make();
    expect(started.needsSeed()).toBe(true);
    expect(started.written()).toBe(false);
    // an unreadable record is set aside: the model starts empty, nothing written
    writeFileSync(w.path, "{ not json");
    const aside = w.make();
    expect(aside.needsSeed()).toBe(true);
    expect(aside.written()).toBe(false);
  });

  it("B: wouldPublish's ending mode tries what endProfile(set, clear) would publish — it never answers not-read, and a render refusal still refuses in either mode", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work" });
    record.publish();
    record.accept();
    expect(record.wouldPublish("profile:work", [], AT, { ending: true })).toBeUndefined();
    // its kind is excused: the clear of the kept profile waits, the delete with its history does not
    w.refused.add(CX);
    record.publish();
    expect(record.wouldPublish("profile:work", [], AT)?.rule).toBe("not-read");
    expect(record.wouldPublish("profile:work", [], AT, { ending: true })).toBeUndefined();
    // the try changed nothing
    const text = w.text();
    expect(record.publish().changed).toBe(false);
    expect(w.text()).toBe(text);
    // a bulk that is no profile's has no profile to end
    expect(record.wouldPublish("sparks", [], AT, { ending: true })?.rule).toBe("bulk-unknown");
    // a render refusal refuses in either mode, under its own rule
    w.homes = [];
    expect(record.wouldPublish("profile:work", [], AT)?.rule).toBe("homes");
    expect(record.wouldPublish("profile:work", [], AT, { ending: true })?.rule).toBe("homes");
  });

  it("B: a lost record seeded from a list that holds the sparks' store at its first generation names it, though no mark is a spark's (red before the seed recorded generation 1)", () => {
    const w = world();
    const record = w.make();
    expect(record.needsSeed()).toBe(true);
    record.seedFromStores(["sparks"]);
    const published = record.publish();
    expect(namesOf(published.record)).toContain("sparks");
    expect(published.record.generations?.["sparks"]).toBe(1);
    expect(record.bulks().find((bulk) => bulk.id === "sparks")?.store).toBe("sparks");
  });

  it("B: preview() renders on a copy, with a clear and its tombs, and changes neither the model nor the file", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    const before = w.text();
    const seen = record.preview({
      clear: `ran:${CC}`,
      tombs: [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")],
      at: AT,
    });
    expect(namesOf(seen)).toEqual(["here-claude-code-g2"]);
    expect(seen.delete).toEqual(["here-claude-code"]);
    expect(w.text()).toBe(before);
    expect(record.publish().changed).toBe(false);
    expect(record.bulks()).toEqual([{ id: `ran:${CC}`, store: "here-claude-code", kind: CC }]);
    // a preview the validator refuses throws, and nothing moved
    w.homes = [];
    expect(() => record.preview()).toThrow(SetsRefusal);
  });
});

// ── the invariants the model carries ──

describe("I3, I9: a deleted name stays in delete for good, and the model takes the record's names", () => {
  it("I3: a deleted name stays in delete through every later clear, publish and reload, and is never named again", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.fresh();
    record.publish();
    record.clear(`ran:${CC}`, AT);
    w.live = [mark(CLAUDE, "a2")];
    w.tombs = [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")];
    record.publish();
    record.clear(`ran:${CC}`, AT);
    w.live = [mark(CLAUDE, "a3")];
    w.tombs = [...w.tombs, tomb(CLAUDE, "a2", `ran:${CC}`, "here-claude-code-g2")];
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["here-claude-code-g3"]);
    expect(out.delete).toEqual(["here-claude-code", "here-claude-code-g2"]);
    // the tombs lifted (each session ran here again) and the model read back: the names stand in delete
    w.tombs = [];
    w.live = [mark(CLAUDE, "a1"), mark(CLAUDE, "a2"), mark(CLAUDE, "a3")];
    const reread = w.make().publish().record;
    expect(reread.delete).toEqual(["here-claude-code", "here-claude-code-g2"]);
    expect(namesOf(reread)).toEqual(["here-claude-code-g3"]);
  });

  it("I3: after a lost record, the render steps past a name a standing tomb holds, and the model's next clear names the store the record holds", () => {
    const w = world();
    // the record is gone; a tomb of a clear of here-claude-code stands
    w.tombs = [tomb(CLAUDE, "a0", `ran:${CC}`, "here-claude-code")];
    w.live = [mark(CLAUDE, "a1")];
    const record = w.make();
    // a lost record publishes only after rosetta's list was read: here it lists no store of the kind, so the standing
    // tomb alone steps the render past the cleared name
    expect(() => record.publish()).toThrow(RecordUnseeded);
    record.seedFromStores([]);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["here-claude-code-g2"]);
    expect(out.generations).toEqual({ "here-claude-code": 2 });
    // the model took the record's generation: the clear deletes the live g2, never the name already deleted
    expect(record.clear(`ran:${CC}`, AT)).toEqual({
      deleting: "here-claude-code-g2",
      next: "here-claude-code-g3",
    });
  });

  it("I3's reach: a lost record seeded from rosetta's list of stores keeps the live generation and deletes every one below it", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    const record = w.make();
    expect(record.needsSeed()).toBe(true);
    expect(
      record.seedFromStores(["here-claude-code-g3", "here-claude-code-g2", "_legacy", "nope"]),
    ).toBe(true);
    expect(record.needsSeed()).toBe(false);
    expect(record.seedFromStores(["here-claude-code-g3"])).toBe(false);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["here-claude-code-g3"]);
    expect(out.delete).toEqual(["here-claude-code", "here-claude-code-g2"]);
    expect(storeName("here", CC, 3)).toBe("here-claude-code-g3");
  });

  it("I9: a root the daemon refused leaves its store, the store stays with no source, and the row keeps the daemon's line", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work" });
    record.publish();
    expect(
      record.retireRoot({ kind: CX, dataRoot: work }, { detail: "--enroll /x: refused" }),
    ).toBe(true);
    const out = record.publish().record;
    expect(storeOf(out, "profile-work").sources).toEqual([]);
    expect(out.retired).toEqual([
      {
        kind: CX,
        data_root: work,
        retired_at: T0.toISOString(),
        refused: { detail: "--enroll /x: refused" },
      },
    ]);
    // enrolled again, it is read again and the row goes
    expect(record.enrollRoot({ kind: CX, dataRoot: work, set: "work" })).toBe(true);
    const back = record.publish().record;
    expect(storeOf(back, "profile-work").sources.map((held) => held.root)).toEqual([work]);
    expect(back.retired).toEqual([]);
  });
});

describe("I7: an ended profile — kept, its roots retired and read; cleared, its store deleted and the sparks' sources carried", () => {
  it("I7: endProfile(keep) keeps every root a retired source, deletes nothing, and the bulk reads retired", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const record = w.fresh();
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work", label: "Work" });
    const before = record.publish().record;
    expect(record.endProfile("work", "keep", AT)).toEqual({ deleting: null });
    const out = record.publish().record;
    expect(storeOf(out, "profile-work")).toEqual(storeOf(before, "profile-work"));
    expect(out.retired?.map((row) => [row.data_root, row.retired_at])).toEqual([[work, AT]]);
    expect(record.bulks()[0]).toMatchObject({ id: "profile:work", retired: true });
    // a second keep changes nothing more
    record.endProfile("work", "keep", "2026-11-28T00:00:00Z");
    expect(record.retired()[0]?.retired_at).toBe(AT);
  });

  it("I7: endProfile(clear) deletes the profile's store for good, keeps its roots as retired rows, and the sparks' sources over them stay", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    w.live = [
      mark(CLAUDE, "w-spark", { set: "work", spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work" });
    const before = record.publish().record;
    const sparksBefore = storeOf(before, "sparks");
    expect(record.endProfile("work", "clear", AT)).toEqual({ deleting: "profile-work" });
    expect(record.roots()).toEqual([]);
    const out = record.publish().record;
    expect(namesOf(out)).toEqual(["sparks"]);
    expect(out.delete).toEqual(["profile-work"]);
    expect(out.cleared_at).toBe(AT);
    expect(storeOf(out, "sparks")).toEqual(sparksBefore);
    expect(out.retired?.map((row) => row.data_root)).toEqual([work]);
    // the cleared root is not read again after a restart: the model reads its roots from the profile stores alone
    expect(w.make().roots()).toEqual([]);
    // a profile that never published deletes nothing
    expect(w.make().endProfile("never", "clear", AT)).toEqual({ deleting: null });
  });
});

describe("I8: a clear that began is found, from the record as it was read", () => {
  it("I8: a tomb of the bulk naming a store the loaded record still lists is unfinished, before any publish of the boot", () => {
    const w = world();
    w.live = [mark(CLAUDE, "a1")];
    w.fresh().publish();
    // the clear wrote its tombs and died before its record changed
    w.tombs = [tomb(CLAUDE, "a1", `ran:${CC}`, "here-claude-code")];
    const booted = w.make();
    expect(booted.unfinished()).toEqual([{ bulk: `ran:${CC}`, store: "here-claude-code" }]);
    // finished: the clear, then the publish (the tomb outranks the mark it was written over, S14.1)
    booted.clear(`ran:${CC}`, AT);
    w.live = [];
    booted.publish();
    expect(booted.unfinished()).toEqual([]);
  });
});

describe("R: one spelling per sign-in root", () => {
  it("R: a root enrolled again respelled keeps its first spelling and takes the new label and set; the render never holds two spellings", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    w.live = [
      mark(CLAUDE, "w-spark", { set: "work", spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
    ];
    const record = w.fresh();
    expect(record.enrollRoot({ kind: CC, dataRoot: `${work}/`, set: "work" })).toBe(true);
    record.publish();
    expect(record.enrollRoot({ kind: CC, dataRoot: work, set: "work" })).toBe(false);
    expect(
      record.enrollRoot({ kind: CC, dataRoot: `${work}//.`, set: "work", label: "Work" }),
    ).toBe(true);
    expect(record.roots()).toEqual([{ kind: CC, root: `${work}/`, set: "work", label: "Work" }]);
    // the render accepts it: the sparks' store holds one spelling
    const out = record.publish().record;
    expect(storeOf(out, "sparks").sources.filter((held) => held.root !== undefined)).toHaveLength(
      1,
    );
    // and a model read back keeps that spelling
    expect(w.make().roots()[0]?.root).toBe(`${work}/`);
  });

  it("R: a root that nests with another, with its kind's own root, or that names This Mac's set is refused, and nothing changes", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const record = w.make();
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work" });
    const own = ownRoots.get(CC) ?? "";
    expect(() => record.enrollRoot({ kind: CC, dataRoot: `${work}/inner`, set: "side" })).toThrow();
    expect(() => record.enrollRoot({ kind: CX, dataRoot: work, set: "side" })).toThrow();
    expect(() => record.enrollRoot({ kind: CC, dataRoot: `${own}/x`, set: "side" })).toThrow();
    expect(() => record.enrollRoot({ kind: CC, dataRoot: "relative/x", set: "side" })).toThrow();
    expect(() =>
      record.enrollRoot({ kind: CC, dataRoot: w.data("agents", "x"), set: "native" }),
    ).toThrow();
    expect(record.roots()).toHaveLength(1);
  });

  it("R: a retired root keeps its source; enrolling it again ends its retirement", () => {
    const w = world();
    const work = profileRoot(w, "work", "claude-1a2b3c4d");
    const record = w.fresh();
    record.enrollRoot({ kind: CC, dataRoot: work, set: "work" });
    expect(record.retireRoot({ kind: CC, dataRoot: `${work}/` })).toBe(true);
    expect(record.retireRoot({ kind: CC, dataRoot: work })).toBe(false);
    const out = record.publish().record;
    expect(storeOf(out, "profile-work").sources.map((held) => held.root)).toEqual([work]);
    expect(out.retired?.map((row) => row.data_root)).toEqual([work]);
    expect(record.enrollRoot({ kind: CC, dataRoot: work, set: "work" })).toBe(true);
    expect(record.publish().record.retired).toEqual([]);
  });

  it("R: a kind the daemon refused is not written, its stores stay, and it is read again once the daemon knows it", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    w.live = [mark(CODEX, "c1")];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work" });
    record.bringIn([CX], AT);
    const before = record.publish().record;
    w.refused.add(CX);
    const refused = record.publish().record;
    expect(namesOf(refused)).toEqual(namesOf(before));
    for (const store of refused.stores) expect(store.sources).toEqual([]);
    // the model still holds the root
    expect(record.roots().map((root) => root.root)).toEqual([work]);
    w.refused.clear();
    expect(record.publish().record).toEqual(before);
  });

  // HR-V2 (vfs-3a, 2026-11-27; S15.3 as amended, I7): what an excused kind's render leaves out is kept by the
  // model and comes back whole. The sparks' source over a CLEARED profile's root is held by no root and no mark, only
  // by the record a render carries from: before the mend the first publish while the kind was excused dropped it,
  // and the kind's return could not bring it back.
  it("R: a kind excused with no restart — refused by the daemon, or with no own root — comes back whole: the sparks' source over a cleared profile's root, an ended profile's root with its label and retired flag, and every store's lists (I7)", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const home = profileRoot(w, "home", "codex-5e6f7a8b");
    const spark = { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` };
    w.live = [
      mark(CODEX, "x1", { set: "work", ...spark }),
      mark(CODEX, "x2", { set: "home", ...spark }),
      mark(CODEX, "c1"),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work", label: "Work" });
    record.enrollRoot({ kind: CX, dataRoot: home, set: "home", label: "Home" });
    record.bringIn([CX], AT);
    record.publish();
    record.endProfile("work", "clear", AT);
    record.endProfile("home", "keep", AT);
    const before = record.publish().record;
    const bulksBefore = record.bulks();
    // the case: the cleared root's source stands in the sparks' store with its session, carried and nothing else
    expect(record.roots().map((root) => root.root)).toEqual([home]);
    const overWork = storeOf(before, "sparks").sources.find((held) => held.root === work);
    expect(overWork?.include?.sessions).toEqual(["x1"]);
    expect(bulksBefore.find((bulk) => bulk.id === "profile:home")).toMatchObject({
      label: "Home",
      retired: true,
    });

    // refused by the daemon
    w.refused.add(CX);
    const refused = record.publish().record;
    expect(namesOf(refused)).toEqual(namesOf(before));
    for (const store of refused.stores) expect(store.sources).toEqual([]);
    // a second render while refused carries from the first: what it withheld is still held
    expect(record.publish().changed).toBe(false);
    w.refused.clear();
    expect(record.publish().record).toEqual(before);
    expect(record.bulks()).toEqual(bulksBefore);

    // with no own root in this build's catalog
    const full = w.env;
    w.env = () => ({
      ...full(),
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CX)),
    });
    for (const store of record.publish().record.stores) expect(store.sources).toEqual([]);
    expect(record.publish().changed).toBe(false);
    w.env = full;
    expect(record.publish().record).toEqual(before);
    expect(record.bulks()).toEqual(bulksBefore);
  });

  // The same sequence with a restart while the kind is excused (HR-V2, vfs-3a, 2026-11-27; S15.5 as amended): a store
  // of the written record keeps what the render left out in its `withheld`, so a model read back from the file has
  // the ended profile's root, with its label and retired flag, and the sparks' sources over ended roots. Changed in
  // the open: while the record had no such key this row was held by `it.fails`, as the loss it was.
  it("R: a kind excused across a restart comes back whole: the ended profile's root with its label and retired flag, and the sparks' sources over ended roots", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const home = profileRoot(w, "home", "codex-5e6f7a8b");
    const spark = { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` };
    w.live = [
      mark(CODEX, "x1", { set: "work", ...spark }),
      mark(CODEX, "x2", { set: "home", ...spark }),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work", label: "Work" });
    record.enrollRoot({ kind: CX, dataRoot: home, set: "home", label: "Home" });
    record.publish();
    record.endProfile("work", "clear", AT);
    record.endProfile("home", "keep", AT);
    const before = record.publish().record;
    const bulksBefore = record.bulks();
    const rootsBefore = record.roots();
    w.refused.add(CX);
    record.publish();
    const reborn = w.make();
    expect(reborn.needsSeed()).toBe(false);
    // read back while the kind is still excused: the ended profile is the one History drew before
    expect(reborn.roots()).toEqual(rootsBefore);
    expect(reborn.bulks()).toEqual(bulksBefore);
    // a render over the record it read changes nothing, and a second restart reads the same
    expect(reborn.publish().changed).toBe(false);
    expect(w.make().roots()).toEqual(rootsBefore);
    w.refused.clear();
    expect(reborn.publish().record).toEqual(before);
    expect(reborn.bulks()).toEqual(bulksBefore);
  });

  // HR-V2 (vfs-3a, 2026-11-27; S15.5 as amended): the key, read in the file itself
  it("R: the written file — while a kind is excused each store's withheld holds that kind's sources whole and sources holds none of them; with the kind back, the reverse, and no withheld key is left", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const home = profileRoot(w, "home", "codex-5e6f7a8b");
    const spark = { spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` };
    w.live = [
      mark(CODEX, "x1", { set: "work", ...spark }),
      mark(CODEX, "x2", { set: "home", ...spark }),
      mark(CODEX, "c1"),
      mark(CLAUDE, "a1"),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work", label: "Work" });
    record.enrollRoot({ kind: CX, dataRoot: home, set: "home", label: "Home" });
    record.bringIn([CX], AT);
    record.publish();
    record.endProfile("work", "clear", AT);
    record.endProfile("home", "keep", AT);
    const before = record.publish().record;
    expect(namesOf(before)).toEqual([
      "sparks",
      "profile-home",
      "here-claude-code",
      "here-codex",
      "out-codex",
    ]);
    expect(w.text()).not.toContain("withheld");
    w.refused.add(CX);
    record.publish();
    const excused = w.onDisk();
    expect(namesOf(excused)).toEqual(namesOf(before));
    for (const was of before.stores) {
      const now = storeOf(excused, was.name);
      const ofKind = was.sources.filter((held) => held.kind === CX);
      // every source of the excused kind, whole: its root, label, set and both lists
      expect(now.sources).toEqual(was.sources.filter((held) => held.kind !== CX));
      expect(now.withheld ?? []).toEqual(ofKind);
    }
    // the sparks' source over the CLEARED profile's root, which nothing but the record holds
    expect(
      storeOf(excused, "sparks").withheld?.find((held) => held.root === work)?.include?.sessions,
    ).toEqual(["x1"]);
    expect(storeOf(excused, "profile-home").withheld?.[0]).toMatchObject({
      root: home,
      label: "Home",
      set: "home",
    });
    // a store with nothing withheld carries no key
    expect(storeOf(excused, "here-claude-code")).not.toHaveProperty("withheld");
    w.refused.clear();
    record.publish();
    expect(w.onDisk()).toEqual(before);
    expect(w.text()).not.toContain("withheld");
  });

  // HR-V2 (vfs-3a, 2026-11-27): what the model makes WHILE its kind is excused was in no record a render carried from,
  // so nothing kept it: a root enrolled and ended in that window was gone at the first restart, and History drew the
  // ended profile as a live, unnamed one
  it("R: a root enrolled and ended while its kind is refused is kept across a restart, with its label and retired flag", () => {
    const w = world();
    const home = profileRoot(w, "home", "codex-5e6f7a8b");
    w.live = [
      mark(CODEX, "x2", { set: "home", spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
    ];
    w.refused.add(CX);
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: home, set: "home", label: "Home" });
    record.endProfile("home", "keep", AT);
    const out = record.publish().record;
    expect(storeOf(out, "profile-home").sources).toEqual([]);
    expect(storeOf(w.onDisk(), "profile-home").withheld?.map((held) => held.root)).toEqual([home]);
    const rootsBefore = record.roots();
    const bulksBefore = record.bulks();
    expect(bulksBefore.find((bulk) => bulk.id === "profile:home")).toMatchObject({
      label: "Home",
      retired: true,
    });
    const reborn = w.make();
    expect(reborn.roots()).toEqual(rootsBefore);
    expect(reborn.bulks()).toEqual(bulksBefore);
    w.refused.clear();
    const back = reborn.publish().record;
    expect(storeOf(back, "profile-home").sources.map((held) => [held.root, held.label])).toEqual([
      [home, "Home"],
    ]);
    expect(storeOf(back, "profile-home")).not.toHaveProperty("withheld");
    // the spark's session over that root is named once the kind is read
    expect(
      storeOf(back, "sparks").sources.find((held) => held.root === home)?.include?.sessions,
    ).toEqual(["x2"]);
    expect(reborn.bulks().find((bulk) => bulk.id === "profile:home")).toMatchObject({
      label: "Home",
      retired: true,
    });
  });

  it("R: a format-1 managed root of a kind with no own root in this build is kept by the first format-2 write, and read again when the kind has one", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    const gone = profileRoot(w, "gone", "codex-0a0b0c0d");
    w.write({
      format: 1,
      enabled_kinds: [],
      runtimes: [{ kind: CX, data_root: work, label: "Work", profile_id: "codex:work" }],
      // a root the person retired: its history stays readable (S16.4)
      retired: [{ kind: CX, data_root: gone, label: "Gone", retired_at: AT }],
      updated_at: AT,
    });
    const full = w.env;
    w.env = () => ({
      ...full(),
      ownRoots: new Map([...ownRoots].filter(([kind]) => kind !== CX)),
    });
    const record = w.make();
    const rootsBefore = record.roots();
    expect(rootsBefore.map((root) => [root.root, root.label, root.retiredAt])).toEqual([
      [work, "Work", undefined],
      [gone, "Gone", AT],
    ]);
    const first = record.publish();
    expect(first.moved).toEqual({ historyKeptOwed: true });
    // the format-1 file is written over: from here on the record alone holds the two roots
    expect(w.onDisk().format).toBe(2);
    for (const name of ["profile-work", "profile-gone"]) {
      expect(storeOf(first.record, name).sources).toEqual([]);
      expect(storeOf(first.record, name).withheld).toHaveLength(1);
    }
    // read back, the roots stand in the record's order, each as it was: its set, label, profile and retirement
    const reborn = w.make();
    const byRoot = (a: { root: string }, b: { root: string }) => a.root.localeCompare(b.root);
    expect([...reborn.roots()].sort(byRoot)).toEqual([...rootsBefore].sort(byRoot));
    w.env = full;
    const back = reborn.publish().record;
    expect(storeOf(back, "profile-work").sources.map((held) => held.root)).toEqual([work]);
    expect(storeOf(back, "profile-gone").sources.map((held) => held.root)).toEqual([gone]);
    expect(w.text()).not.toContain("withheld");
    expect(reborn.bulks().find((bulk) => bulk.id === "profile:gone")).toMatchObject({
      label: "Gone",
      retired: true,
    });
  });

  // HR-V2 (vfs-3a, 2026-11-27; S15.6): what a render withheld went with the last publish, not with the bytes on
  // disk. A rollback put back a record written while the kind was excused, the memory of what it withheld was already
  // empty, and the sparks' source over a cleared profile's root was gone for good, with no restart
  it("R: a rollback to a record written while a kind was excused still brings that kind's sources back whole", () => {
    const w = world();
    const work = profileRoot(w, "work", "codex-1a2b3c4d");
    w.live = [
      mark(CODEX, "x1", { set: "work", spark: "sp-vela00000000", cwd: `${w.homes[0]}/vela` }),
    ];
    const record = w.fresh();
    record.enrollRoot({ kind: CX, dataRoot: work, set: "work", label: "Work" });
    record.publish();
    record.accept();
    record.endProfile("work", "clear", AT);
    const before = record.publish().record;
    record.accept();
    const overWork = (out: IndexEnrollmentRecordV2) =>
      storeOf(out, "sparks").sources.find((held) => held.root === work);
    expect(overWork(before)?.include?.sessions).toEqual(["x1"]);
    // the running daemon refuses the kind: record A, which it takes
    w.refused.add(CX);
    const a = record.publish().record;
    record.accept();
    expect(overWork(a)).toBeUndefined();
    const taken = w.text();
    // a new daemon starts, with no refused kind yet: record B names the source again
    w.refused.clear();
    expect(record.publish().record).toEqual(before);
    // that daemon refuses B (400): A goes back, and the kind is refused again
    expect(record.rollback()).toBe(true);
    expect(w.text()).toBe(taken);
    w.refused.add(CX);
    expect(record.publish().changed).toBe(false);
    // the kind is known for good: the source over the cleared root is back, with its session
    w.refused.clear();
    const back = record.publish().record;
    expect(overWork(back)?.include?.sessions).toEqual(["x1"]);
    expect(back).toEqual(before);
    // and the same straight after a rollback, with no refusal between
    w.refused.add(CX);
    record.publish();
    record.accept();
    w.refused.clear();
    record.publish();
    expect(record.rollback()).toBe(true);
    expect(record.publish().record.stores).toEqual(before.stores);
  });
});
