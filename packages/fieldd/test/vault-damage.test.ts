import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { LAYOUT, type SparkId } from "@vibefield/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { BoardPictures } from "../src/board-pictures";
import { DocumentService } from "../src/doc-service";
import { FlowRecords } from "../src/flows/records";
import { PluginKvStore } from "../src/plugin-storage";
import { SparkTranscripts } from "../src/spark-transcripts";
import { SparkStore } from "../src/tool-plane/sparks";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { backup, readSnapshot } from "../src/vault/backup";
import { DAMAGED_LINES } from "../src/vault/holdings";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { Refusal, reasonOf } from "../src/vault/refusal";
import { retirement } from "../src/vault/retirement";
import { createRecoveryKey } from "../src/vault/seal";
import { type Snapshot, snapshot, validateSnapshot } from "../src/vault/snapshot";
import { Vault } from "../src/vault/storage";
import { beganRun, RUN_START } from "./flows-run-records";
import { Renderer } from "./loro-renderer";
import { forge, slashed, trial } from "./vault-trial";

// One of everything in one vault, written by the real stores (2026-12-16): what a failing drive, a careless hand and a
// file manager leave in it never stops a backup or a move of the rest, and an archive somebody else built with the key
// gains nothing by what it says of damage.

/** Opening this path fails with this code, when a row says so. */
const disk = vi.hoisted(() => ({
  fail: undefined as ((path: string) => string | undefined) | undefined,
}));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  const open: typeof actual.open = async (path, ...rest) => {
    const code = disk.fail?.(String(path));
    if (code) throw Object.assign(new Error(code), { code });
    return actual.open(path, ...rest);
  };
  return { ...actual, open };
});

const posix = process.platform !== "win32";
const VELA = "sp-vela00000000" as SparkId;
const RUN = "run-vela-1";
const FLOW = "fr-done000001";
const AT = "2026-12-16T04:00:00.000Z";

const made: string[] = [];
const held: Vault[] = [];
afterEach(() => {
  disk.fail = undefined;
  for (const vault of held.splice(0)) vault.close();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function world() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-damage-")));
  made.push(home);
  const profile = join(home, "user");
  const root = join(home, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  const vault = Vault.attach(profile)!;
  held.push(vault);
  const { boards, sparks, flows, plugins } = storageFor(vault);

  const docs = new DocumentService({ home: boards, residency: false });
  const { docId } = await docs.create("Studio desk");
  const window = new Renderer(1n);
  window.edit("window", "first");
  const bytes = window.checkpoint();
  await docs.writeDoc(docId, bytes, {
    revisionId: crypto.randomUUID(),
    kind: "checkpoint",
    engineSchema: 3,
    savedAt: 1,
    byteLength: bytes.byteLength,
  });
  await docs.dispose();
  const image = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(900, 7)]);
  const hash = createHash("sha256").update(image).digest("hex");
  await new BoardPictures(boards).keep(
    hash,
    image.length,
    (async function* () {
      yield image;
    })(),
  );
  new SparkStore({ home: sparks, keyPath: join(profile, ...LAYOUT.SPARKS_KEY_FILE) }).write({
    format: 1,
    id: VELA,
    name: "Vela",
    face: { seed: 7 },
    agent: "claude",
    profiles: ["native"],
    thinksUnder: "native",
    folder: join(profile, "sparks", "vela"),
    createdAt: AT,
    updatedAt: AT,
  });
  const transcripts = new SparkTranscripts({
    home: sparks,
    keyPath: join(profile, ...LAYOUT.SPARK_FILES_KEY_FILE),
  });
  transcripts.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
  transcripts.append(VELA, RUN, { kind: "you", via: "chat", text: "hello" });
  const records = new FlowRecords({
    dir: join(profile, ...LAYOUT.FLOWS_DIR),
    home: flows,
    keyPath: join(profile, ...LAYOUT.FLOWS_KEY_FILE),
  });
  beganRun(records, {
    run: FLOW,
    flow: "release-check",
    name: "Release check",
    n: 1,
    hash: records.approve("release-check", Buffer.from("export const meta = {};\n")).hash,
    starter: { by: "you" },
    input: {},
  });
  records.writeRunRecord(FLOW, { ...RUN_START, state: "running", calls: 0 });
  await new PluginKvStore(plugins).set("example.clock", "alarms", ["07:30"]);
  mkdirSync(join(profile, "sparks", "vela"), { recursive: true });
  writeFileSync(join(profile, "sparks", "vela", "CLAUDE.md"), "# Vela\n");

  const revisions = join(boards.docs, docId, "revisions");
  const files = {
    board: join(revisions, readdirSync(revisions)[0]!),
    picture: join(boards.pictures, hash.slice(0, 2), hash),
    record: join(sparks.records, `${VELA}.json`),
    run: join(sparks.files, VELA, `${RUN}.jsonl`),
    journal: join(flows.runs, `${FLOW}.jsonl`),
    plugin: join(plugins.of("example.clock"), "kv.json"),
  };
  return { home, profile, root, key, vault, boards, sparks, docId, files };
}
type World = Awaited<ReturnType<typeof world>>;
const digestOf = async ({ profile, vault }: World) =>
  (await verifyOwners(profile, vault.root, vault.catalog(), {})).digest;
function flip(path: string) {
  const bytes = readFileSync(path);
  bytes[bytes.length >> 1]! ^= 1;
  writeFileSync(path, bytes);
}

it("backs up, moves, restores and reviews a vault with a bit gone in every store and strays in every folder", async () => {
  const w = await world();
  const { home, profile, vault, root } = w;
  const whole = await trial(w);
  expect(whole).toMatchObject({ unchecked: [], left: [] });
  for (const path of Object.values(w.files)) flip(path);
  // every folder of the vault, as a file manager and a person leave them
  const folders = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name));
  for (const folder of [root, ...folders]) {
    const [, id = ""] = slashed(relative(root, folder)).split("/");
    const kind = vault.catalog().datasets.find((d) => d.id === id)?.kind;
    if (id && !["boards", "sparks", "flows", "plugins"].includes(kind ?? "")) continue;
    // a clear's own folder holds nothing but what it moved
    if (folder.endsWith(join("work", "cleared"))) continue;
    writeFileSync(join(folder, "notes copy.txt"), "a person's");
    for (const litter of [".DS_Store", "Thumbs.db", "desktop.ini"])
      writeFileSync(join(folder, litter), "a file manager's");
  }
  const found = await trial(w);
  expect(found.unchecked).toEqual([
    { what: "board", name: "Studio desk", count: 1 },
    { what: "picture", count: 1 },
    { what: "spark", count: 1 },
    { what: "conversation", count: 1 },
    { what: "flow-run", count: 1 },
    { what: "plugin-data", name: "example.clock", count: 1 },
  ]);
  const { docId } = w;
  expect(
    found.left.map(({ path, why }) => `${path.replace("/notes copy.txt", "")} ${why}`),
  ).toEqual(
    [
      "notes copy.txt",
      `boards/docs/${docId}`,
      `boards/docs/${docId}/revisions`,
      "boards/docs",
      "boards/library",
      "boards",
      slashed(w.files.picture.slice(0, -65)).replace(/.*pictures/, "boards/pictures"),
      "boards/pictures",
      "sparks/files",
      `sparks/files/${VELA}`,
      "sparks",
      "sparks/records",
      "flows",
      "flows/run-records",
      "flows/runs",
      "plugins/example.clock",
      "plugins",
    ].map((path) => `${path} stray`),
  );
  const digest = await digestOf(w);
  const operation = await moveVerified(vault, profile, join(home, "larger"), {});
  const moved = Vault.attach(profile)!;
  held.push(moved);
  expect(moved.root).toBe(join(home, "larger"));
  expect((await verifyOwners(profile, moved.root, moved.catalog(), {})).digest).toBe(digest);
  expect(readFileSync(join(moved.root, "notes copy.txt"), "utf8")).toBe("a person's");
  // and the copy left behind can still be removed, with everything in it
  const { confirmation } = await retirement(profile, moved, operation);
  expect(await retirement(profile, moved, operation, confirmation)).toMatchObject({
    removed: true,
  });
  expect(existsSync(root)).toBe(false);
}, 120_000);

it.runIf(posix)(
  "treats a file the drive will not give as one that is not there, and names it",
  async () => {
    const w = await world();
    const { home, profile, vault, key, files, boards } = w;
    const leftover = join(boards.docs, "..", "catalog.json.corrupt-17");
    writeFileSync(leftover, "kept for a person");
    const shut = join(boards.docs, "0f0e0d0c-7c1a-4f0e-9d0b-2b8f5a1c3d4e");
    mkdirSync(shut);
    const dest = join(home, "restored");
    for (const path of [...Object.values(files), leftover]) chmodSync(path, 0);
    chmodSync(shut, 0);
    try {
      const before = await digestOf(w);
      const { left, unchecked } = await backup(
        profile,
        vault,
        join(home, "some.vfbackup"),
        key,
        {},
      );
      expect(left.items.map(({ why }) => why)).toEqual(Array(8).fill("unreadable"));
      // what can't be told without it: the board that names it. The run has its record still, and no line
      expect(unchecked.items.map(({ what }) => what)).toEqual(["board"]);
      await readSnapshot(join(home, "some.vfbackup"), key, dest);
      const copy = Vault.attach(join(dest, "profile"))!;
      held.push(copy);
      expect(
        (await verifyOwners(join(dest, "profile"), copy.root, copy.catalog(), {})).digest,
      ).toBe(before);
      // a move copies every file, so this one it can't make
      await expect(moveVerified(vault, profile, join(home, "larger"), {})).rejects.toMatchObject({
        reason: "unreadable",
      });
      // a folder the vault itself made is another matter
      chmodSync(boards.docs, 0);
      await expect(digestOf(w)).rejects.toMatchObject({ reason: "unreadable" });
    } finally {
      chmodSync(boards.docs, 0o700);
      for (const path of [...Object.values(files), leftover]) chmodSync(path, 0o600);
      chmodSync(shut, 0o700);
    }
  },
  60_000,
);

it.runIf(posix)("takes a folder whose files it can't reach for one with none", async () => {
  const w = await world();
  const { home, profile, vault, key, sparks } = w;
  const folder = join(sparks.files, VELA);
  const out = join(home, "some.vfbackup");
  chmodSync(folder, 0o400);
  try {
    const before = await digestOf(w);
    const { left, unchecked } = await backup(profile, vault, out, key, {});
    expect(left.items).toEqual([{ path: `sparks/files/${VELA}/${RUN}.jsonl`, why: "unreadable" }]);
    expect(unchecked.total).toBe(0);
    await readSnapshot(out, key, join(home, "restored"));
    const copy = Vault.attach(join(home, "restored", "profile"))!;
    held.push(copy);
    const after = await verifyOwners(
      join(home, "restored", "profile"),
      copy.root,
      copy.catalog(),
      {},
    );
    expect(after.digest).toBe(before);
  } finally {
    chmodSync(folder, 0o700);
  }
});

it("takes a bad sector for a missing file, and a process short of files for neither that nor damage", async () => {
  const w = await world();
  const { files, profile } = w;
  const owners = () => verifyOwners(profile, w.vault.root, w.vault.catalog(), {});
  const whole = await owners();
  const key = join(profile, ...LAYOUT.SPARK_FILES_KEY_FILE);
  for (const path of [files.run, files.picture, files.plugin, files.journal, key])
    for (const code of ["EMFILE", "ENFILE", "ENOMEM", "ENXIO"]) {
      disk.fail = (at) => (at === path ? code : undefined);
      await expect(owners(), `${path} ${code}`).rejects.toMatchObject({ code });
    }
  disk.fail = (at) => (at === files.run ? "EIO" : undefined);
  const { held: lists, unchecked, digest } = await owners();
  expect([...lists.values()].flat().flatMap(({ left }) => left)).toEqual([
    { path: `files/${VELA}/${RUN}.jsonl`, why: "unreadable" },
  ]);
  expect(unchecked.total).toBe(0);
  expect(digest).not.toBe(whole.digest);
  disk.fail = undefined;
  expect((await owners()).digest).toBe(whole.digest);
});

/** The archive's mark on one file of the sparks' or the flows'. */
const marked = (m: Snapshot, name: string) =>
  m.entries.find((e) => e.kind === "file" && e.name.endsWith(name)) as Extract<
    Snapshot["entries"][number],
    { kind: "file" }
  >;

it("gains nothing for an archive of somebody else's making by what it says of damage", async () => {
  const w = await world();
  const { home, files } = w;
  appendFileSync(files.run, '{"kind":"you","text":"forged"}\n');
  const whole = await trial(w);
  expect(whole.unchecked).toEqual([{ what: "conversation", name: "Vela", count: 1 }]);
  let n = 0;
  const attempt = async (tell: (m: Snapshot) => void) => {
    const out = join(home, `forged-${n}.vfbackup`);
    const dest = join(home, `forged-${n++}`);
    await forge({ ...w, out }, () => {}, tell);
    await readSnapshot(out, w.key, dest);
    return dest;
  };
  await attempt(() => {});
  const lies: Record<string, (m: Snapshot) => void> = {
    "a forged line said to be whole": (m) => {
      delete marked(m, `${RUN}.jsonl`).damaged;
    },
    "another line said to be the forged one": (m) => {
      marked(m, `${RUN}.jsonl`).damaged = [1];
    },
    "a record that is whole said to be damaged": (m) => {
      marked(m, `records/${VELA}.json`).damaged = true;
    },
    "a run that is whole said to be damaged": (m) => {
      marked(m, `${FLOW}.jsonl`).damaged = true;
    },
    "a key said to have been missing": (m) => {
      m.owners.unkeyed = [LAYOUT.SPARKS_KEY_FILE.join("/")];
    },
  };
  for (const [lie, tell] of Object.entries(lies))
    await expect(attempt(tell), lie).rejects.toThrow("owner verification");
  // what a restore says is what its own check found
  const out = join(home, "told.vfbackup");
  await forge(
    { ...w, out },
    () => {},
    (m) => {
      m.owners.unchecked = { total: 1, items: [{ what: "board", name: "Anything", count: 1 }] };
    },
  );
  expect(await readSnapshot(out, w.key, join(home, "told"))).toMatchObject({
    unchecked: { total: 1, items: whole.unchecked },
  });
}, 120_000);

it("takes a list of damage that is one, and no other", async () => {
  const w = await world();
  const { profile, vault } = w;
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const { manifest } = await snapshot(profile, vault, owners);
  const validate = (tell: (m: Snapshot) => void) => () => {
    const m = structuredClone(manifest);
    tell(m);
    validateSnapshot(m);
  };
  const run = (damaged: unknown) =>
    validate((m) => {
      marked(m, `${RUN}.jsonl`).damaged = damaged as number[];
    });
  expect(run(true)).not.toThrow();
  expect(run([1, 2, 900_000])).not.toThrow();
  for (const damaged of [
    false,
    "all",
    [],
    [0],
    [-1],
    [1.5],
    [2, 1],
    [1, 1],
    ["1"],
    [null],
    [2 ** 60],
    { length: 1, 0: 1 },
    Array.from({ length: DAMAGED_LINES + 1 }, (_, i) => i + 1),
  ])
    expect(run(damaged), JSON.stringify(damaged)?.slice(0, 40)).toThrow("Invalid");
  const say: Record<string, (m: Snapshot) => void> = {
    "a board's file marked": (m) => {
      marked(m, "current.json").damaged = true;
    },
    "a profile's file marked": (m) => {
      marked(m, "sparks/vela/CLAUDE.md").damaged = true;
    },
    "lines of a record": (m) => {
      marked(m, `records/${VELA}.json`).damaged = [1];
    },
    "lines of a journal": (m) => {
      marked(m, `${FLOW}.jsonl`).damaged = [1];
    },
    "a vault's file that may run": (m) => {
      marked(m, "current.json").executable = true;
    },
    "a name no store writes": (m) => {
      marked(m, "kv.json").name += ".mine";
    },
    "a folder no store makes": (m) => {
      const shelf = m.entries.find((e) => e.kind === "directory" && e.name.endsWith("/revisions"))!;
      m.entries.push({ kind: "directory", name: `${shelf.name}/mine` });
    },
    "a link among the person's own work": (m) => {
      const target = m.entries.findIndex((e) => e.name.endsWith("kv.json"));
      const name = m.entries[target]!.name.replace("kv.json", "kv.json.tmp");
      m.entries.push({ kind: "link", name, target });
    },
    "no word on damage": (m) => {
      m.owners = { digest: m.owners.digest, history: null } as never;
    },
    "a key of no store's": (m) => {
      m.owners.unkeyed = ["fieldd/link.json"];
    },
    "a key twice": (m) => {
      const key = LAYOUT.SPARKS_KEY_FILE.join("/");
      m.owners.unkeyed = [key, key];
    },
  };
  for (const [name, tell] of Object.entries(say)) expect(validate(tell), name).toThrow("Invalid");
  const told = (items: unknown, total = 1) =>
    validate((m) => {
      m.owners.unchecked = { total, items } as never;
    });
  expect(told([{ what: "board", name: "Studio desk", count: 1 }])).not.toThrow();
  for (const items of [
    undefined,
    [null],
    [{ what: "constructor", count: 1 }],
    [{ what: "board", name: 7, count: 1 }],
    [{ what: "board", name: "x".repeat(513), count: 1 }],
    [{ what: "board", count: 0 }],
    [{ what: "board", count: 2 }],
    Array.from({ length: 51 }, () => ({ what: "board", count: 1 })),
  ])
    expect(told(items), JSON.stringify(items)?.slice(0, 40)).toThrow("Invalid");
});

it("has one fixed word for each refusal, and never a message", async () => {
  const w = await world();
  const { profile, vault, root, home, key, boards, sparks } = w;
  const reasonFor = async (act: Promise<unknown>, action: string) =>
    reasonOf(
      await act.then(
        () => "not refused",
        (error: unknown) => error,
      ),
      action,
    );
  const out = join(home, "refused.vfbackup");
  const attempt = () => reasonFor(backup(profile, vault, out, key, {}), "backup");
  mkdirSync(join(sparks.cleared, "1764000000000"));
  expect(await attempt()).toBe("clearing");
  rmSync(join(sparks.cleared, "1764000000000"), { recursive: true });
  rmSync(boards.library, { recursive: true });
  expect(await attempt()).toBe("folders");
  mkdirSync(boards.library);
  // the older owners, each in its own name
  const data = (kind: string) => vault.dataset(kind, "local").data;
  writeFileSync(join(data("publications"), "notes.txt"), "x");
  expect(await attempt()).toBe("publications");
  rmSync(join(data("publications"), "notes.txt"));
  writeFileSync(join(data("history"), "rosetta.db"), "x");
  expect(await attempt()).toBe("history");
  rmSync(join(data("history"), "rosetta.db"));
  writeFileSync(join(profile, ...LAYOUT.INDEX_MARKS_FILE.slice(0, -1), "..", "x"), "x");
  expect(await attempt()).not.toBe("history");
  rmSync(out, { force: true });
  if (posix) {
    symlinkSync(home, join(root, "datasets", "a link"));
    const move = moveVerified(vault, profile, join(home, "larger"), {});
    expect(await reasonFor(move, "plan-move")).toBe("foreign");
  }
  for (const [message, action, word] of [
    ["Insufficient available space for recovery operation", "backup", "space"],
    ["ENOSPC: no space left on device", "move", "space"],
    ["Storage or preview changed. Review the operation again.", "move", "confirmation"],
    ["Snapshot input changed", "backup", "confirmation"],
    ["Source changed during move", "move", "operation"],
    ["Source changed during move", "plan-move", "confirmation"],
    ["A backup already exists at that path", "backup", "destination"],
    ["/Users/me/private: no", "verify", "verification"],
    ["/Users/me/private: no", "restore", "operation"],
  ] as const)
    expect(reasonOf(new Error(message), action), message).toBe(word);
  expect(reasonOf(new Refusal("writing", "x", "sparks/vela/dev.log"), "backup")).toBe("writing");
  expect(reasonOf(undefined, "backup")).toBe("operation");
}, 60_000);
