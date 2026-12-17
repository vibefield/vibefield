// WHAT IS ON DISK, AND WHAT A READER SEES, WHEN A BOARD'S DRIVE IS NOT THERE (2026-12-16). Boards live in the storage
// vault, which can be a drive somebody unplugs between any two lines of a save. These rows hold the document service and
// the library to three answers:
//   · a read the disk refused is an error, never "never saved", never an empty list, never an empty library: each of
//     those lets the next write replace what could not be read;
//   · a save that was refused changed nothing anybody can see, and the next good one lands;
//   · a process killed at ANY step of a save leaves the board as it was before it or as it is after it, listed.
//
// The kills are not hoped for: every step that touches the disk is watched, the home is copied as it stands at that
// step, and each copy is opened as the next start would open it.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DOC_SYNC_RECORD, type DocRegistryEntry } from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentService } from "../src/doc-service";
import { LibraryDocService, systemDocId } from "../src/library-doc";
import type { BoardsHome } from "../src/store-homes";
import { verifyBoards } from "../src/vault/verify-boards";
import { Renderer, replay } from "./loro-renderer";

interface Step {
  op: "read" | "open" | "sync" | "rename" | "rm";
  path: string;
}
/** Called before each step that touches the disk: it may look, wait, or throw what the disk would. */
const disk = vi.hoisted(() => ({
  before: null as null | ((step: { op: string; path: string }) => unknown),
  /** Called once a rename has landed on this path: what it throws is the rename's own answer. */
  landed: null as null | ((path: string) => unknown),
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  const say = async (op: string, path: unknown) => {
    await disk.before?.({ op, path: String(path) });
  };
  const readFile = async (...args: Parameters<typeof actual.readFile>) => {
    await say("read", args[0]);
    return actual.readFile(...args);
  };
  const open = async (...args: Parameters<typeof actual.open>) => {
    await say("open", args[0]);
    const handle = await actual.open(...args);
    const sync = handle.sync.bind(handle);
    handle.sync = async () => {
      await say("sync", args[0]);
      return sync();
    };
    return handle;
  };
  const rename = async (...args: Parameters<typeof actual.rename>) => {
    await say("rename", args[1]);
    await actual.rename(...args);
    await disk.landed?.(String(args[1]));
  };
  const rm = async (...args: Parameters<typeof actual.rm>) => {
    await say("rm", args[0]);
    return actual.rm(...args);
  };
  const mocked = { ...actual, readFile, open, rename, rm };
  return { ...mocked, default: mocked };
});

let made: string[] = [];
let services: DocumentService[] = [];
afterEach(async () => {
  disk.before = null;
  disk.landed = null;
  for (const docs of services) await docs.dispose();
  services = [];
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
  made = [];
});

function folder(name: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), name)));
  made.push(dir);
  return dir;
}

interface Drive extends BoardsHome {
  data: string;
  attached: boolean;
}
/** A home laid out as the vault's is (one level made at a time), on a drive a row can take away. */
function drive(data?: string): Drive {
  let at = data;
  if (at === undefined) {
    at = folder("vf-board-drive-");
    for (const name of ["docs", "library", "pictures"]) mkdirSync(join(at, name));
  }
  const home: Drive = {
    data: at,
    attached: true,
    managed: true,
    docs: join(at, "docs"),
    catalog: join(at, "catalog.json"),
    library: join(at, "library"),
    pictures: join(at, "pictures"),
    arriving: join(at, "arriving"),
    check() {
      if (!home.attached) throw new Error("Vault unavailable or attachment expired");
    },
    mkdir(path) {
      home.check();
      if (!existsSync(path)) mkdirSync(path);
    },
    room() {},
  };
  return home;
}
function open(
  home: BoardsHome,
  opts: Partial<ConstructorParameters<typeof DocumentService>[0]> = {},
) {
  const docs = new DocumentService({ residency: false, ...opts, home });
  services.push(docs);
  return docs;
}
const rows = (home: BoardsHome): DocRegistryEntry[] =>
  JSON.parse(readFileSync(home.catalog, "utf8"));
const refused = { kind: "UNAVAILABLE", details: { service: "docs", state: "storage" } };
const fault = (code: string) => Object.assign(new Error(`${code}: the disk said no`), { code });
/** The ways a file is there and its save is refused all the same, once: the flush of its folder fails, or the rename itself
 * says no after it landed, as one to a drive on the network can. Windows flushes no folder, so it has the second alone. */
const LANDS_REFUSED: Record<string, (path: string) => void> = {
  ...(process.platform !== "win32" && {
    "the flush after it": (path) => {
      disk.before = (step) => {
        if (step.op !== "sync" || step.path !== dirname(path)) return;
        disk.before = null;
        throw fault("EIO");
      };
    },
  }),
  "the rename's own answer": (path) => {
    disk.landed = (at) => {
      if (at !== path) return;
      disk.landed = null;
      throw fault("EIO");
    };
  },
};

/** Nothing in these folders is damaged, and nothing there is not the boards' own. */
async function sound(data: string) {
  const { held } = await verifyBoards(data);
  expect({ unchecked: held.unchecked, left: held.left }).toEqual({ unchecked: [], left: [] });
}

/** A window's whole save and its edit, as the lane hands them over. */
const wholeSave = (bytes: Uint8Array) => ({
  revisionId: crypto.randomUUID(),
  kind: "checkpoint" as const,
  engineSchema: 3,
  savedAt: 1,
  byteLength: bytes.byteLength,
});
const save = (docs: DocumentService, docId: string, bytes: Uint8Array) =>
  docs.writeDoc(docId, bytes, wholeSave(bytes));
const append = async (docs: DocumentService, docId: string, bytes: Uint8Array) =>
  docs.writeDoc(docId, bytes, {
    ...wholeSave(bytes),
    kind: "update",
    baseRevisionId: (await docs.readDocMeta(docId))?.revisionId ?? "",
  });
const peerUpdate = (docs: DocumentService, docId: string, bytes: Uint8Array) =>
  docs.applyRemoteRecord(docId, {
    kind: DOC_SYNC_RECORD.UPDATE,
    meta: { baseEpoch: 0, engineSchema: 3, savedAt: 2 },
    payload: bytes,
  });

/** One board: a checkpoint, then one edit of a peer's that only the journal holds. */
async function boardWithPeerEdit(docs: DocumentService) {
  const { docId } = await docs.create("Studio");
  const window = new Renderer(1n);
  window.edit("window", "first");
  await save(docs, docId, window.checkpoint());
  const peer = new Renderer(2n);
  peer.apply(window.doc.export({ mode: "update" }));
  await peerUpdate(docs, docId, peer.edit("peer", "theirs"));
  return { docId, window };
}

describe("a drive that went away", () => {
  it("is never a board nobody saved: every read says the storage is unavailable", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    const version = window.doc.oplogVersion().encode();
    docs.evictIdle();
    home.attached = false;
    for (const read of [
      () => docs.open(docId),
      () => docs.readDoc(docId),
      () => docs.readDocMeta(docId),
      () => docs.readDocForWindow(docId),
      () => docs.syncDigest(docId),
      () => docs.recordsMissing(docId, { baseEpoch: 0, hasCheckpoint: false, records: [] }),
      () => docs.hostVersion(docId),
      () => docs.holdings(() => true),
      () => docs.hostAnswer(docId, { version, hasCheckpoint: false, baseEpoch: 0 }),
    ])
      await expect((async () => read())()).rejects.toMatchObject(refused);
    expect(docs.health().state).toBe("failed");
    expect(docs.list().map((row) => row.docId)).toEqual([docId]);
  });

  it("takes no write, and what was refused was never true in memory either", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    const [before] = docs.list();
    home.attached = false;
    const edit = window.edit("window", "second");
    await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(refused);
    await expect(
      docs.writeDoc(docId, edit, { ...wholeSave(edit), kind: "update", baseRevisionId: docId }),
    ).rejects.toMatchObject(refused);
    await expect(peerUpdate(docs, docId, edit)).rejects.toMatchObject(refused);
    await expect(docs.create("Another")).rejects.toMatchObject(refused);
    await expect(docs.rename(docId, "Renamed")).rejects.toMatchObject(refused);
    await expect(docs.setSyncIntent(docId, "local")).rejects.toMatchObject(refused);
    await expect(docs.delete(docId)).rejects.toMatchObject(refused);
    expect(docs.list()).toEqual([before]);
    expect(await docs.compact(docId)).toMatchObject({ compacted: false, reason: "storage" });
    // and it stops without a word
    await docs.dispose();
  });

  it("is never an empty list: a start on it ends, and writes nothing", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    await docs.dispose();
    const before = readFileSync(home.catalog, "utf8");
    home.attached = false;
    expect(() => open(home)).toThrow("Vault unavailable");
    home.attached = true;
    expect(readFileSync(home.catalog, "utf8")).toBe(before);
    expect(
      open(home)
        .list()
        .map((row) => row.docId),
    ).toEqual([docId]);
  });

  it("goes in the middle of a look: an absence is believed only if the home is still there after it", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    const gone = join(home.data, "gone");
    cpSync(home.docs, gone, { recursive: true });
    disk.before = ({ op, path }) => {
      if (op !== "read" || !path.endsWith("current.json")) return;
      home.attached = false;
      rmSync(home.docs, { recursive: true });
    };
    await expect(docs.readDoc(docId)).rejects.toMatchObject(refused);
    rmSync(gone, { recursive: true });
  });

  it("keeps a peer's records: a checkpoint is refused while the journal it would replace cannot be read", async () => {
    const home = drive();
    const first = open(home);
    const { docId, window } = await boardWithPeerEdit(first);
    await first.dispose();
    const docs = open(home); // nothing hosted: the next save must read what it replaces
    window.edit("window", "second");
    disk.before = ({ op, path }) => {
      if (op === "read" && path.endsWith(".ice1")) throw fault("EIO");
    };
    await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(refused);
    disk.before = null;
    await save(docs, docId, window.checkpoint());
    expect((await replay(docs, docId)).board()).toEqual({ window: "second", peer: "theirs" });
  });
});

describe("the documents' standing", () => {
  it("is failed for a read the disk refused only until a board reads again, and for a write until one lands", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    disk.before = ({ op }) => {
      if (op === "read") throw fault("EIO");
    };
    await expect(docs.readDoc(docId)).rejects.toMatchObject(refused);
    expect(docs.health().state).toBe("failed");
    disk.before = null;
    await docs.readDoc(docId);
    expect(docs.health().state).toBe("ready");

    disk.before = ({ op }) => {
      if (op === "open") throw fault("ENOSPC");
    };
    await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(refused);
    disk.before = null;
    await docs.readDoc(docId);
    expect(docs.health().state).toBe("failed"); // that it reads says nothing of a save
    await save(docs, docId, window.checkpoint());
    expect(docs.health().state).toBe("ready");
  });
});

describe("a save the disk refused", () => {
  it("leaves the board as it was, says so, and the next one lands", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    const before = await docs.readDoc(docId);
    const files = () => readdirSync(join(home.docs, docId, "revisions")).sort();
    const kept = files();
    window.edit("window", "second");
    for (const at of ["open", "sync", "rename"]) {
      disk.before = ({ op, path }) => {
        if (op === at && path.includes("current.json")) throw fault("ENOSPC");
      };
      await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(refused);
      disk.before = null;
      expect(docs.health().state).toBe("failed");
      expect(await docs.readDoc(docId)).toEqual(before);
      expect(files(), at).toEqual(kept); // a window tries again for as long as the drive is full
    }
    await save(docs, docId, window.checkpoint());
    expect(docs.health().state).toBe("ready");
    expect((await replay(docs, docId)).board()).toEqual({ window: "second", peer: "theirs" });
    const edit = window.edit("window", "third");
    await append(docs, docId, edit);
    expect((await replay(docs, docId)).board()).toEqual({ window: "third", peer: "theirs" });
  });

  it("is never answered as held: whichever step failed, the retry writes what only memory had", async () => {
    const start = drive();
    const first = open(start);
    const { docId, window } = await boardWithPeerEdit(first);
    await first.dispose();
    const edit = window.edit("window", "second");
    const whole = window.checkpoint();
    const acts = {
      checkpoint: (docs: DocumentService) => save(docs, docId, whole),
      // the lane says the same record again after a drop
      edit: (docs: DocumentService) =>
        docs.writeDoc(docId, edit, { ...wholeSave(edit), kind: "update", baseRevisionId: docId }),
      peer: (docs: DocumentService) => peerUpdate(docs, docId, edit),
    };
    for (const [kind, act] of Object.entries(acts)) {
      let failed = 0;
      for (let at = 0; ; at += 1) {
        const data = folder("vf-board-fault-");
        cpSync(start.data, data, { recursive: true });
        const home = drive(data);
        const docs = open(home); // nothing hosted: the steps begin at the first read
        let step = 0;
        let hit = false;
        disk.before = ({ path }) => {
          if (!path.startsWith(join(home.docs, docId)) || step++ !== at) return;
          hit = true;
          throw fault("EIO");
        };
        await act(docs).catch((error: unknown) => {
          failed += 1;
          expect(error, `${kind} at ${at}`).toMatchObject(refused);
        });
        disk.before = null;
        await act(docs);
        await docs.dispose();
        const restarted = open(home);
        expect((await replay(restarted, docId)).board(), `${kind} at ${at}`).toEqual({
          window: "second",
          peer: "theirs",
        });
        // said twice, kept once
        expect((await restarted.readDoc(docId))?.updates.length).toBeLessThanOrEqual(2);
        if (!hit) break;
      }
      expect(failed, kind).toBeGreaterThan(8);
    }
  }, 60_000);

  it.each(Object.keys(LANDS_REFUSED))(
    "follows whichever revision is there when the pointer landed and %s failed",
    async (how) => {
      const home = drive();
      const docs = open(home);
      const { docId, window } = await boardWithPeerEdit(docs);
      window.edit("window", "second");
      const board = join(home.docs, docId);
      LANDS_REFUSED[how]?.(join(board, "current.json"));
      await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(refused);
      // refused, and there: nothing it names was removed, and an edit after it lands on it
      const landed = await docs.readDoc(docId);
      expect(docs.list()[0]?.updatedAt).toBe(
        JSON.parse(readFileSync(join(board, "current.json"), "utf8")).committedAt,
      );
      expect(landed?.updates).toHaveLength(1); // the peer's, carried over
      await append(docs, docId, window.edit("window", "third"));
      expect((await replay(docs, docId)).board()).toEqual({ window: "third", peer: "theirs" });
    },
  );

  it("keeps a compacted board readable when the same save, said again, meets a full drive", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    expect(await docs.compact(docId)).toMatchObject({ compacted: true });
    // A window that holds the whole history: what is stored of its save is the compacted board's own base.
    const whole = window.checkpoint();
    const put = { ...wholeSave(whole), revisionId: crypto.randomUUID() };
    await docs.writeDoc(docId, whole, put);
    const peer = await replay(docs, docId, 3n);
    const edit = peer.edit("peer", "theirs, later");
    await docs.applyRemoteRecord(docId, {
      kind: DOC_SYNC_RECORD.UPDATE,
      meta: { baseEpoch: 1, engineSchema: 3, savedAt: 2 },
      payload: edit,
    });
    disk.before = ({ op, path }) => {
      if (op === "open" && path.includes("current.json.tmp-")) throw fault("ENOSPC");
    };
    await expect(docs.writeDoc(docId, whole, put)).rejects.toMatchObject(refused);
    disk.before = null;
    const now = { window: "first", peer: "theirs, later" };
    expect((await replay(docs, docId)).board()).toEqual(now);
    await sound(home.data);
    await docs.writeDoc(docId, whole, put);
    expect((await replay(docs, docId)).board()).toEqual(now);
  });

  it("does not take a board that is saved back because only the list could not be refreshed", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    window.edit("window", "second");
    disk.before = ({ op, path }) => {
      if (op === "rename" && path === home.catalog) throw fault("ENOSPC");
    };
    const meta = await save(docs, docId, window.checkpoint());
    expect((await docs.readDocMeta(docId))?.revisionId).toBe(meta.revisionId);
    expect(docs.health().state).toBe("failed");
    const stale = rows(home)[0];
    disk.before = null;
    await docs.dispose(); // the stop's last try
    expect(rows(home)[0]).toEqual(docs.list()[0]);
    expect(rows(home)[0]).not.toEqual(stale);
  });
});

describe("a process killed in the middle", () => {
  /** Run `act` and open the home as it stood at every step that touched the disk. */
  async function atEveryStep(
    home: Drive,
    act: () => Promise<unknown>,
    look: (docs: DocumentService, home: Drive, step: Step) => Promise<void>,
  ): Promise<number> {
    const copies: Array<{ step: Step; data: string }> = [];
    const keep = (step: Step) => {
      const data = folder("vf-board-kill-");
      cpSync(home.data, data, { recursive: true });
      copies.push({ step, data });
    };
    disk.before = (step) => {
      if (step.op !== "read" && step.path.startsWith(home.data)) keep(step as Step);
    };
    await act();
    disk.before = null;
    keep({ op: "rm", path: "the end" });
    for (const { step, data } of copies) {
      await sound(data); // what a backup would say of it, before anything repairs it
      const later = drive(data);
      const docs = open(later);
      await look(docs, later, step);
      await vi.waitFor(() => {
        const names = readdirSync(data, { recursive: true }).map(String);
        expect(
          names.filter((name) => name.includes(".tmp-")),
          `${step.op} ${step.path}`,
        ).toEqual([]);
      });
      await docs.dispose();
    }
    return copies.length;
  }

  it("has the save before or the save after, whole, listed, and able to take the next", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    await docs.dispose();
    const writer = open(home);
    const seen: unknown[] = [];
    const steps = await atEveryStep(
      home,
      async () => {
        window.edit("window", "second");
        await save(writer, docId, window.checkpoint());
        await append(writer, docId, window.edit("window", "third"));
        await writer.dispose();
      },
      async (later) => {
        const board = (await replay(later, docId)).board();
        expect(board["peer"]).toBe("theirs");
        if (seen.at(-1) !== board["window"]) seen.push(board["window"]);
        const [row] = later.list();
        const meta = await later.readDocMeta(docId);
        expect(row).toMatchObject({ docId, name: "Studio", engineSchema: meta?.engineSchema });
        const next = new Renderer(3n);
        const stored = await later.readDoc(docId);
        next.apply((await replay(later, docId)).doc.export({ mode: "snapshot" }));
        expect(stored).not.toBeNull();
        next.edit("after", "the kill");
        await save(later, docId, next.checkpoint());
        expect((await replay(later, docId)).board()).toMatchObject({
          peer: "theirs",
          after: "the kill",
        });
      },
    );
    expect(steps).toBeGreaterThan(20);
    expect(seen).toEqual(["first", "second", "third"]); // never back, never half
  });

  it("has one epoch, in the list and in the board, whichever step of a compaction it died at", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    const epochs: number[] = [];
    await atEveryStep(
      home,
      async () => {
        expect(await docs.compact(docId)).toMatchObject({ compacted: true, baseEpoch: 1 });
        await docs.dispose();
      },
      async (later) => {
        const meta = await later.readDocMeta(docId);
        expect(later.baseEpochOf(docId)).toBe(meta?.baseEpoch);
        expect((await replay(later, docId)).board()).toEqual({ window: "first", peer: "theirs" });
        if (meta && epochs.at(-1) !== meta.baseEpoch) epochs.push(meta.baseEpoch);
      },
    );
    expect(epochs).toEqual([0, 1]);
  });

  it("lists every board there was, whichever step of rebuilding a damaged list it died at", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    const other = (await docs.create("Other")).docId;
    await docs.dispose();
    const truth = rows(home);
    const cut = JSON.stringify(truth).slice(0, 40);
    const oneRow = JSON.stringify(truth.map((row) => (row.docId === docId ? { docId } : row)));
    for (const damaged of [cut, oneRow]) {
      writeFileSync(home.catalog, damaged);
      const copies: string[] = [];
      disk.before = ({ op, path }) => {
        if (op === "read" || dirname(path) !== home.data) return;
        const data = folder("vf-board-kill-");
        cpSync(home.data, data, { recursive: true });
        copies.push(data);
      };
      await open(home).dispose();
      disk.before = null;
      expect(copies.length).toBeGreaterThan(4);
      for (const data of copies) {
        const later = open(drive(data));
        const names = new Map(later.list().map((row) => [row.docId, row.name]));
        expect(names.get(docId)).toBe("Untitled");
        // the row that read is never lost to the one beside it that did not
        if (damaged === oneRow) expect(names.get(other)).toBe("Other");
        await later.dispose();
        const aside = readdirSync(data).filter((name) => /^catalog\.json\.corrupt-\d+$/.test(name));
        expect(aside.map((name) => readFileSync(join(data, name), "utf8"))).toContain(damaged);
      }
    }
  });
});

describe("the list of boards", () => {
  it("lands in the order it was changed: two fast writes never leave the older one", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await docs.create("First");
    let release = () => {};
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    disk.before = ({ op, path }) => {
      if (held || op !== "open" || !path.startsWith(`${home.catalog}.tmp-`)) return;
      held = true;
      return parked;
    };
    const second = docs.rename(docId, "Second");
    await vi.waitFor(() => expect(held).toBe(true));
    const third = docs.rename(docId, "Third");
    const made = docs.create("Another");
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    await Promise.all([second, third, made]);
    expect(rows(home).map((row) => row.name)).toEqual(["Third", "Another"]);
    expect(docs.list()).toEqual(rows(home));
  });

  it.each(Object.keys(LANDS_REFUSED))(
    "does not delete at the next start what the person was told could not be deleted: the list landed, %s failed",
    async (how) => {
      for (const end of ["stop", "kill"]) {
        const home = drive();
        const docs = open(home);
        const { docId } = await boardWithPeerEdit(docs);
        LANDS_REFUSED[how]?.(home.catalog);
        await expect(docs.delete(docId)).rejects.toMatchObject(refused);
        expect(docs.list().map((row) => row.docId)).toEqual([docId]);
        if (end === "stop") await docs.dispose();
        else await vi.waitFor(() => expect(rows(home)[0]).not.toHaveProperty("deletedAt"));
        const data = folder("vf-board-kill-");
        cpSync(home.data, data, { recursive: true });
        expect(
          open(drive(data))
            .list()
            .map((row) => row.docId),
          end,
        ).toEqual([docId]);
      }
    },
  );

  it("does not forget a board the pointer knows because a refused change was joined to its save", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    disk.before = ({ op, path }) => {
      if (op === "rename" && path === home.catalog) throw fault("ENOSPC");
    };
    const renamed = docs.rename(docId, "Refused");
    window.edit("window", "second");
    const saved = save(docs, docId, window.checkpoint());
    await expect(renamed).rejects.toMatchObject(refused);
    await saved;
    disk.before = null;
    await save(docs, docId, window.checkpoint());
    expect(rows(home)).toEqual(docs.list());
    expect(docs.list()[0]?.name).toBe("Studio");
  });

  it("keeps a name given here while the library's older word for it was being written", async () => {
    const home = drive();
    const docs = open(home);
    const library = new LibraryDocService({ home, docId: systemDocId("library", "local:me") });
    await docs.attachLibrary(library);
    const { docId } = await docs.create("Studio");
    const peer = new LibraryDocService({ home: drive(), docId: library.docId });
    peer.doc.import(library.doc.export({ mode: "snapshot" }));
    await peer.rename(docId, "From the studio", "peer");
    let release = () => {};
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    disk.before = ({ op, path }) => {
      if (held || op !== "open" || !path.startsWith(`${home.catalog}.tmp-`)) return;
      held = true;
      return parked;
    };
    const renamed = docs.rename(docId, "Renamed here");
    await vi.waitFor(() => expect(held).toBe(true));
    library.doc.import(peer.doc.export({ mode: "update" }));
    const heard = docs.reconcileLibrary(); // the peer's name, decided on before this desktop's lands
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all([renamed, heard]);
    expect(library.get(docId)?.name).toBe("Renamed here");
    expect(docs.list()[0]?.name).toBe("Renamed here");
    await library.dispose();
    await peer.dispose();
  });

  it("is rebuilt from the boards when it is damaged, and the library says what the boards cannot", async () => {
    const home = drive();
    const docs = open(home, { selfDevice: () => "this-desktop" });
    const library = new LibraryDocService({ home, docId: systemDocId("library", "local:me") });
    await library.ready();
    await docs.attachLibrary(library);
    const studio = (await docs.create("Studio")).docId;
    const kept = (await docs.create("Kept home")).docId;
    const deleted = (await docs.create("Deleted")).docId;
    const empty = (await docs.create("Never saved")).docId;
    for (const docId of [studio, kept, deleted]) {
      const window = new Renderer(1n);
      window.edit("board", docId);
      await save(docs, docId, window.checkpoint());
    }
    await docs.setSyncIntent(kept, "local");
    await docs.delete(deleted);
    const truth = docs.list();
    await docs.dispose();
    await library.dispose();

    for (const damage of ["{ not json", '{"a":1}', "", null]) {
      if (damage === null) rmSync(home.catalog);
      else writeFileSync(home.catalog, damage);
      const later = open(home, { selfDevice: () => "this-desktop" });
      // before the library is there: every board with content, under no name, and none may leave this device
      expect(
        later
          .list()
          .map((row) => [row.docId, row.name, row.syncIntent])
          .sort(),
      ).toEqual([studio, kept, deleted].map((docId) => [docId, "Untitled", "local"]).sort());
      const again = new LibraryDocService({ home, docId: systemDocId("library", "local:me") });
      await again.ready();
      await later.attachLibrary(again);
      const byId = (list: DocRegistryEntry[]) => new Map(list.map((row) => [row.docId, row]));
      expect(byId(later.list())).toEqual(byId(truth));
      expect(later.list().map((row) => row.docId)).toContain(empty);
      expect(again.get(studio)?.name).toBe("Studio"); // "Untitled" was never said to the library
      await later.dispose();
      await again.dispose();
      expect(new Map(rows(home).map((row) => [row.docId, row.deletedAt !== undefined]))).toEqual(
        new Map([
          [studio, false],
          [kept, false],
          [deleted, true],
          [empty, false],
        ]),
      );
    }
    const aside = readdirSync(home.data).filter((name) => name.includes(".corrupt-"));
    expect(aside.length).toBeGreaterThan(0);
  });

  it("keeps a board no library knows at home, unnamed, until a person speaks for it", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    await docs.dispose();
    rmSync(home.catalog);
    const later = open(home, { selfDevice: () => "this-desktop" });
    const library = new LibraryDocService({ home, docId: systemDocId("library", "local:me") });
    await later.attachLibrary(library);
    expect(later.list()).toMatchObject([{ docId, name: "Untitled", syncIntent: "local" }]);
    expect(library.entries()).toEqual([]);
    await later.rename(docId, "Found");
    await later.setSyncIntent(docId, "sync");
    await later.reconcileLibrary();
    expect(library.get(docId)).toMatchObject({ name: "Found", syncIntent: "sync" });
    expect(later.list()[0]).not.toHaveProperty("rebuilt");
    await library.dispose();
  });

  it("keeps the rows that read when one does not, and gives that board a row again", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    const other = await docs.create("Other");
    await docs.dispose();
    const [first, second] = rows(home);
    writeFileSync(home.catalog, JSON.stringify([{ ...first, name: 7 }, second]));
    const later = open(home);
    expect(later.list().map((row) => [row.docId, row.name])).toEqual([
      [other.docId, "Other"],
      [docId, "Untitled"],
    ]);
  });
});

describe("a name, a keep-home or a delete", () => {
  const LIBRARY = systemDocId("library", "local:me");
  /** fieldd's start on one home: the boards, then the library that is the truth for these three. */
  async function start(home: Drive) {
    const docs = open(home, { selfDevice: () => "this-desktop" });
    const library = new LibraryDocService({ home, docId: LIBRARY });
    await library.ready();
    await docs.attachLibrary(library);
    return { docs, library };
  }
  /** What the list says of a board, and what every other desktop hears of it. */
  const both = ({ docs, library }: Awaited<ReturnType<typeof start>>, docId: string) => {
    const row = docs.list().find((entry) => entry.docId === docId);
    const told = library.get(docId);
    return [
      row === undefined ? "deleted" : `${row.name}, ${row.syncIntent}`,
      told?.tombstone !== undefined
        ? "deleted"
        : `${told?.name}, ${told?.syncIntent}${told?.home === undefined ? "" : ` on ${told.home}`}`,
    ];
  };
  const acts: Array<
    [string, (docs: DocumentService, docId: string) => Promise<unknown>, string[]]
  > = [
    ["rename", (docs, docId) => docs.rename(docId, "New"), ["New, sync", "New, sync"]],
    [
      "keep home",
      (docs, docId) => docs.setSyncIntent(docId, "local"),
      ["Old, local", "Old, local on this-desktop"],
    ],
    ["delete", (docs, docId) => docs.delete(docId), ["deleted", "deleted"]],
  ];
  const before = ["Old, sync", "Old, sync"];
  async function board() {
    const home = drive();
    const world = await start(home);
    const { docId } = await world.docs.create("Old");
    await world.docs.setSyncIntent(docId, "sync");
    await world.docs.dispose();
    await world.library.dispose();
    return { home, docId, ...(await start(home)) };
  }

  it("is there or not yet at every kill, the same for this desktop and every other, and there once it was answered", async () => {
    for (const [name, act, after] of acts) {
      const { home, docId, docs, library } = await board();
      const copies: Array<{ answered: boolean; data: string }> = [];
      let answered = false;
      const keep = () => {
        const data = folder("vf-board-kill-");
        cpSync(home.data, data, { recursive: true });
        copies.push({ answered, data });
      };
      disk.before = ({ op, path }) => {
        if (op !== "read" && path.startsWith(home.data)) keep();
      };
      await act(docs, docId);
      answered = true;
      await docs.dispose();
      await library.dispose();
      disk.before = null;
      keep();
      const seen: string[][] = [];
      for (const copy of copies) {
        await sound(copy.data);
        const later = await start(drive(copy.data));
        const now = both(later, docId);
        if (copy.answered) expect(now, name).toEqual(after);
        if (String(seen.at(-1)) !== String(now)) seen.push(now);
        await later.docs.dispose();
        await later.library.dispose();
        // said, and nothing is owed any more
        expect(rows(drive(copy.data))[0], name).not.toHaveProperty("unsaid");
      }
      expect(copies.length, name).toBeGreaterThan(8);
      expect(seen, name).toEqual([before, after]);
    }
  }, 60_000);

  it("stands though the drive took the list and not the library, whose file is the larger", async () => {
    for (const [name, act, after] of acts) {
      const { home, docId, docs, library } = await board();
      disk.before = ({ op, path }) => {
        if (op === "open" && path.includes(".loro.")) throw fault("ENOSPC");
      };
      await act(docs, docId);
      expect(both({ docs, library }, docId), name).toEqual(after);
      await vi.waitFor(() => expect(rows(home)[0], name).toHaveProperty("unsaid"));
      const data = folder("vf-board-kill-");
      cpSync(home.data, data, { recursive: true });
      // a start on a drive that is still full: said to the account from memory, still owed to the disk
      const full = await start(drive(data));
      expect(both(full, docId), name).toEqual(after);
      expect(rows(drive(data))[0], name).toHaveProperty("unsaid");
      disk.before = null;
      const again = await start(drive(data));
      expect(both(again, docId), name).toEqual(after);
      await vi.waitFor(() => expect(rows(drive(data))[0], name).not.toHaveProperty("unsaid"));
      for (const world of [full, again, { docs, library }]) {
        await world.docs.dispose();
        await world.library.dispose();
      }
    }
  });

  it("gives way to a later word of another desktop's, and does not come back over it at the next start", async () => {
    const { home, docId, docs, library } = await board();
    disk.before = ({ op, path }) => {
      if (op === "open" && path.includes(".loro.")) throw fault("ENOSPC");
    };
    await docs.rename(docId, "Here");
    disk.before = null;
    const peer = new LibraryDocService({ home: drive(), docId: LIBRARY });
    peer.doc.import(library.doc.export({ mode: "snapshot" }));
    expect(peer.get(docId)?.name).toBe("Here"); // the account heard it, though this drive did not keep it
    await peer.rename(docId, "Later, there", "peer");
    library.doc.import(peer.doc.export({ mode: "update" }));
    await library.hostOwner().persist();
    await docs.reconcileLibrary();
    expect(docs.list()[0]?.name).toBe("Later, there");
    await docs.dispose();
    await library.dispose();
    const later = await start(home);
    expect(both(later, docId)).toEqual(["Later, there, sync", "Later, there, sync"]);
    await later.docs.dispose();
    await later.library.dispose();
    await peer.dispose();
  });

  it("is said to the library that is mounted next when the one it was made under is gone", async () => {
    const { home, docId, docs, library } = await board();
    await library.dispose(); // a relink disposes it before the next one is mounted
    await docs.rename(docId, "Between two");
    const next = new LibraryDocService({ home, docId: LIBRARY });
    await next.ready();
    await docs.attachLibrary(next);
    expect(next.get(docId)?.name).toBe("Between two");
    expect(docs.list()[0]).toMatchObject({ name: "Between two" });
    await docs.dispose();
    await next.dispose();
  });
});

describe("the stop", () => {
  it("waits for the save under way and everything behind it, and takes nothing new", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    let release = () => {};
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    disk.before = ({ op, path }) =>
      op === "rename" && path.endsWith("current.json") ? parked : undefined;
    window.edit("window", "second");
    const saving = save(docs, docId, window.checkpoint());
    const queued = docs.rename(docId, "Renamed");
    let stopped = false;
    const stopping = docs.dispose().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stopped).toBe(false);
    const late = { kind: "UNAVAILABLE", details: { service: "docs", state: "stopping" } };
    await expect(save(docs, docId, window.checkpoint())).rejects.toMatchObject(late);
    await expect(docs.create("Late")).rejects.toMatchObject(late);
    release();
    await Promise.all([saving, queued, stopping]);
    disk.before = null;
    // nothing of this service touches the disk after it: the folder can go
    const names = readdirSync(join(home.docs, docId, "revisions"));
    const current = JSON.parse(readFileSync(join(home.docs, docId, "current.json"), "utf8"));
    expect(names.sort()).toEqual(
      [current.file, ...current.updates.map((update: { file: string }) => update.file)].sort(),
    );
    expect(rows(home)[0]).toMatchObject({ name: "Renamed", updatedAt: current.committedAt });
  });

  it("does not throw for a disk that refuses everything it still had to do", async () => {
    const home = drive();
    const docs = open(home);
    const { docId, window } = await boardWithPeerEdit(docs);
    window.edit("window", "second");
    disk.before = ({ op }) => {
      if (op !== "read") throw fault("ENXIO");
    };
    const saving = save(docs, docId, window.checkpoint());
    const stopping = docs.dispose();
    await expect(saving).rejects.toMatchObject(refused);
    await expect(stopping).resolves.toBeUndefined();
  });
});

describe("what a killed process left", () => {
  it("is swept at the next start, by this service's own names and no other", async () => {
    const home = drive();
    const docs = open(home);
    const { docId } = await boardWithPeerEdit(docs);
    await docs.dispose();
    const board = join(home.docs, docId);
    const revision = `${crypto.randomUUID()}.ice1`;
    const ours = [
      `${home.catalog}.tmp-0123456789ab`,
      `${home.catalog}.corrupt-17.tmp-0123456789ab`,
      join(board, "current.json.tmp-0123456789ab"),
      join(board, "revisions", `${revision}.tmp-0123456789ab`),
    ];
    const theirs = [
      join(home.data, "other.json.tmp-0123456789ab"),
      join(board, "notes.tmp"),
      join(board, "revisions", revision), // a save that did not finish: kept, and nobody reads it
    ];
    for (const path of [...ours, ...theirs]) writeFileSync(path, "x");
    open(home);
    await vi.waitFor(() => expect(ours.filter((path) => existsSync(path))).toEqual([]));
    expect(theirs.filter((path) => !existsSync(path))).toEqual([]);
  });
});

describe("the library's file in a vault", () => {
  const ID = systemDocId("library", "local:me");
  const entry = (docId: string, name: string) => ({
    docId,
    name,
    createdAt: 1,
    engineSchema: null,
    baseEpoch: 0,
  });
  const A = "6f1c2b0e-7c1a-4f0e-9d0b-2b8f5a1c3d4e";
  async function twice(home: BoardsHome) {
    const library = new LibraryDocService({ home, docId: ID });
    await library.upsert(entry(A, "First"), "test");
    await library.rename(A, "Second", "test");
    return library;
  }
  const load = async (home: BoardsHome) => {
    const library = new LibraryDocService({ home, docId: ID });
    await library.ready();
    return library;
  };

  it("opens whichever step of a write the process died at, with the write or the one before it", async () => {
    const home = drive();
    const library = await twice(home);
    const copies: string[] = [];
    disk.before = ({ op, path }) => {
      if (op === "read" || !path.startsWith(home.library)) return;
      const data = folder("vf-board-kill-");
      cpSync(home.data, data, { recursive: true });
      copies.push(data);
    };
    await library.rename(A, "Third", "test");
    disk.before = null;
    // and once it is told done: Windows has no step after the last rename, so none of the copies above could show it
    copies.push(folder("vf-board-kill-"));
    cpSync(home.data, copies.at(-1)!, { recursive: true });
    const names: Array<string | undefined> = [];
    for (const data of copies) {
      await sound(data);
      names.push((await load(drive(data))).get(A)?.name);
    }
    expect(copies.length).toBeGreaterThan(3);
    expect(new Set(names)).toEqual(new Set(["Second", "Third"]));
    expect(names.join()).toMatch(/^(Second,)+(Third,?)+$/);
  });

  it("is never an empty library, nor an older one, because the disk refused the newest copy", async () => {
    const home = drive();
    await twice(home);
    home.attached = false;
    await expect(load(home)).rejects.toThrow("Vault unavailable");
    home.attached = true;
    disk.before = ({ op, path }) => {
      if (op === "read" && path.endsWith(".loro")) throw fault("EIO");
    };
    await expect(load(home)).rejects.toThrow("EIO");
    // or because the drive went while it was being read
    disk.before = ({ op, path }) => {
      if (op !== "read" || !path.endsWith(".loro")) return;
      home.attached = false;
      renameSync(home.library, `${home.library}.gone`);
    };
    await expect(load(home)).rejects.toThrow("Vault unavailable");
    disk.before = null;
    renameSync(`${home.library}.gone`, home.library);
    home.attached = true;
    expect((await load(home)).get(A)?.name).toBe("Second");
  });

  it("writes a change the disk refused with the next one, or at the stop", async () => {
    const home = drive();
    const library = await twice(home);
    disk.before = ({ op, path }) => {
      if (op === "open" && path.includes(".loro.")) throw fault("ENOSPC");
    };
    await expect(library.rename(A, "Third", "test")).rejects.toThrow("ENOSPC");
    expect((await load(home)).get(A)?.name).toBe("Second");
    disk.before = null;
    await library.dispose();
    expect((await load(home)).get(A)?.name).toBe("Third");
    // and a drive that is gone never fails the stop
    const gone = await load(home);
    home.attached = false;
    await expect(gone.rename(A, "Fourth", "test")).rejects.toThrow("Vault unavailable");
    await expect(gone.dispose()).resolves.toBeUndefined();
  });
});
