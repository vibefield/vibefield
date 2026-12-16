import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOC_SYNC_RECORD, SOCKETS } from "@vibefield/contracts";
import { afterEach, expect, it } from "vitest";
import { bootstrap } from "../src/daemon";
import { DocumentService } from "../src/doc-service";
import { LibraryDocService, systemDocId } from "../src/library-doc";
import type { BoardsHome } from "../src/store-homes";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { attachStorage, initializeStorage, storageFor } from "../src/vault/adapters";
import { backup, readSnapshot } from "../src/vault/backup";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifyBoards } from "../src/vault/verify-boards";
import { Renderer, replay } from "./loro-renderer";
import { nativeEndpoint } from "./native-harness";

// Boards in a real vault (2026-12-16): what the document service writes there survives a move and a backup with a
// private restore, under one digest; a byte of it that changed refuses the backup; and a vault that is unplugged under
// a running service refuses everything and gains no folder on the startup disk.

const homes: string[] = [];
const held: Vault[] = [];
const services: DocumentService[] = [];
afterEach(async () => {
  for (const docs of services.splice(0)) await docs.dispose();
  for (const vault of held.splice(0)) {
    try {
      vault.close();
    } catch {
      // a row that took the vault away has nothing left to close
    }
  }
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function attach(profile: string) {
  const { vault, storage } = attachStorage(profile)!;
  held.push(vault);
  return { vault, boards: storage.boards };
}
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-boards-")));
  homes.push(home);
  const profile = join(home, "user");
  const root = join(home, "vault");
  const key = join(home, "user.key");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  await createRecoveryKey(key);
  return { home, profile, root, key, ...attach(profile) };
}
const LIBRARY = systemDocId("library", "local:me");
function open(home: BoardsHome) {
  const docs = new DocumentService({ home, residency: false });
  services.push(docs);
  return docs;
}
const save = (docs: DocumentService, docId: string, bytes: Uint8Array, baseRevisionId?: string) =>
  docs.writeDoc(docId, bytes, {
    revisionId: crypto.randomUUID(),
    kind: baseRevisionId === undefined ? "checkpoint" : "update",
    ...(baseRevisionId === undefined ? {} : { baseRevisionId }),
    engineSchema: 3,
    savedAt: 1,
    byteLength: bytes.byteLength,
  });

/** Every kind of board a vault can hold, written by the service itself, and its library beside them. */
async function writeBoards(home: BoardsHome) {
  const docs = open(home);
  const library = new LibraryDocService({ home, docId: LIBRARY });
  await library.ready();
  await docs.attachLibrary(library);
  const ids = {
    edited: (await docs.create("Studio desk")).docId,
    compacted: (await docs.create("Long history")).docId,
    opaque: (await docs.create("A newer engine's")).docId,
    deleted: (await docs.create("Deleted")).docId,
    empty: (await docs.create("Never saved")).docId,
  };
  for (const docId of [ids.edited, ids.compacted, ids.deleted]) {
    const window = new Renderer(1n);
    window.edit("window", "first");
    const { revisionId } = await save(docs, docId, window.checkpoint());
    await save(docs, docId, window.edit("window", "second"), revisionId);
    const peer = new Renderer(2n);
    peer.apply(window.doc.export({ mode: "update" }));
    await docs.applyRemoteRecord(docId, {
      kind: DOC_SYNC_RECORD.UPDATE,
      meta: { baseEpoch: 0, engineSchema: 3, savedAt: 2 },
      payload: peer.edit("peer", "theirs"),
    });
  }
  expect(await docs.compact(ids.compacted)).toMatchObject({ compacted: true, baseEpoch: 1 });
  const frame = Buffer.concat([Buffer.from("ICE1"), Buffer.from([9]), randomBytes(200)]);
  const { revisionId } = await save(docs, ids.opaque, new Uint8Array(frame));
  await save(docs, ids.opaque, new Uint8Array(randomBytes(40)), revisionId);
  await docs.delete(ids.deleted);
  await docs.dispose();
  await library.dispose();
  return { ids, rows: docs.list() };
}
async function readBack(home: BoardsHome, { ids, rows }: Awaited<ReturnType<typeof writeBoards>>) {
  const docs = open(home);
  const library = new LibraryDocService({ home, docId: LIBRARY });
  await library.ready();
  await docs.attachLibrary(library);
  expect(docs.list()).toEqual(rows);
  for (const docId of [ids.edited, ids.compacted])
    expect((await replay(docs, docId)).board()).toEqual({ window: "second", peer: "theirs" });
  expect((await docs.readDoc(ids.opaque))?.updates).toHaveLength(1);
  expect(await docs.readDoc(ids.empty)).toBeNull();
  expect(library.get(ids.edited)?.name).toBe("Studio desk");
  expect(library.get(ids.deleted)?.tombstone).toBeGreaterThan(0);
  // and they are boards still: the next save lands
  const window = new Renderer(3n);
  window.apply((await replay(docs, ids.edited)).doc.export({ mode: "snapshot" }));
  window.edit("window", "after");
  await save(docs, ids.edited, window.checkpoint());
  expect((await replay(docs, ids.edited)).board()).toEqual({ window: "after", peer: "theirs" });
  await docs.dispose();
  await library.dispose();
}

it("carries boards, their edits and their library through a move and a backup with a private restore", async () => {
  const { home, profile, root, key, vault, boards } = await fixture();
  const written = await writeBoards(boards);
  const before = await verifyOwners(profile, root, vault.catalog(), {});
  const report = await verifyBoards(join(boards.docs, ".."));
  expect(report).toMatchObject({ boards: 4, opaque: 1, unlisted: 0 });

  const larger = join(home, "larger-drive");
  await moveVerified(vault, profile, larger, {});
  const moved = attach(profile);
  expect(moved.vault.root).toBe(larger);
  expect((await verifyOwners(profile, larger, moved.vault.catalog(), {})).digest).toBe(
    before.digest,
  );

  const out = join(home, "backup.vfbackup");
  await backup(profile, moved.vault, out, key, {});
  expect(readFileSync(out).includes("Studio desk")).toBe(false);
  await readBack(moved.boards, written);
  moved.vault.close();
  renameSync(profile, `${profile}.offline`);
  renameSync(larger, `${larger}.offline`);

  // the restore checks the archive's own digest before it says it is whole
  const dest = join(home, "recovered");
  expect(await readSnapshot(out, key, dest)).toMatchObject({ restored: true, private: true });
  // restored data waits for its owner's review, so no daemon may attach it; the row reads it as the review does
  const recovered = Vault.attach(join(dest, "profile"))!;
  held.push(recovered);
  expect(
    (await verifyOwners(join(dest, "profile"), recovered.root, recovered.catalog(), {})).digest,
  ).toBe(before.digest);
  await readBack(storageFor(recovered).boards, written);
}, 120_000);

it("refuses a backup of a board that is not what was saved, and accepts it again once it is", async () => {
  const { home, profile, key, vault, boards } = await fixture();
  const { ids } = await writeBoards(boards);
  const out = join(home, "backup.vfbackup");
  const at = (docId: string) => {
    const dir = join(boards.docs, docId);
    const current = JSON.parse(readFileSync(join(dir, "current.json"), "utf8")) as {
      file: string;
      updates: Array<{ file: string }>;
    };
    return {
      pointer: join(dir, "current.json"),
      checkpoint: join(dir, "revisions", current.file),
      edit: join(dir, "revisions", current.updates.at(-1)?.file ?? "none"),
    };
  };
  const flip = (path: string) => () => {
    const bytes = readFileSync(path);
    bytes[bytes.length >> 1]! ^= 1;
    writeFileSync(path, bytes);
  };
  const cut = (path: string) => () => truncateSync(path, readFileSync(path).length - 7);
  const library = join(boards.library, `${LIBRARY}.loro`);
  const damages: Array<[path: string, damage: () => void]> = [
    ...[at(ids.edited).checkpoint, at(ids.edited).edit, at(ids.compacted).checkpoint].map(
      (path): [string, () => void] => [path, flip(path)],
    ),
    // no checksum of Loro's speaks for this one: only the digest its save wrote
    [at(ids.opaque).checkpoint, flip(at(ids.opaque).checkpoint)],
    [at(ids.edited).edit, () => rmSync(at(ids.edited).edit)],
    [at(ids.edited).checkpoint, cut(at(ids.edited).checkpoint)],
    [at(ids.edited).pointer, cut(at(ids.edited).pointer)],
    // whole files, and an edit among them whose base is nowhere in the board
    [
      at(ids.edited).pointer,
      () => {
        const current = JSON.parse(readFileSync(at(ids.edited).pointer, "utf8"));
        const updates = current.updates.slice(1);
        writeFileSync(at(ids.edited).pointer, JSON.stringify({ ...current, updates }));
      },
    ],
    // the list says this board was saved, and nothing of it is there
    [at(ids.edited).pointer, () => rmSync(at(ids.edited).pointer)],
    [boards.catalog, cut(boards.catalog)],
    [library, cut(library)],
    [library, flip(library)],
  ];
  for (const [path, damage] of damages) {
    const whole = readFileSync(path);
    damage();
    await expect(backup(profile, vault, out, key, {}), path).rejects.toThrow(
      /could not be verified|could not be read/,
    );
    writeFileSync(path, whole);
  }
  for (const path of [
    join(boards.docs, "notes.txt"),
    join(boards.docs, ids.edited, "snapshot.ice1"),
    join(boards.docs, ids.edited, "revisions", "notes.txt"),
    join(boards.library, "notes.loro"),
  ]) {
    writeFileSync(path, "x");
    await expect(backup(profile, vault, out, key, {}), path).rejects.toThrow(/Unrecognized/);
    rmSync(path);
  }
  expect(existsSync(out)).toBe(false);
  await backup(profile, vault, out, key, {});
  expect(existsSync(out)).toBe(true);
}, 120_000);

it("accepts what a killed process leaves, and none of it is content", async () => {
  const { boards } = await fixture();
  const { ids } = await writeBoards(boards);
  const data = join(boards.docs, "..");
  const before = await verifyBoards(data);
  const dir = join(boards.docs, ids.edited);
  const revision = `${crypto.randomUUID()}.ice1`;
  const left = [
    `${boards.catalog}.tmp-0123456789ab`,
    `${boards.catalog}.corrupt-17`,
    join(dir, "current.json.tmp-0123456789ab"),
    join(dir, "revisions", revision),
    join(dir, "revisions", `${revision}.tmp-0123456789ab`),
    join(boards.library, `${LIBRARY}.loro.4242.tmp`),
    join(boards.library, `${LIBRARY}.loro.torn-17`),
  ];
  for (const path of left) writeFileSync(path, "x");
  expect(await verifyBoards(data)).toEqual(before);
  // between a library write's two renames the newest copy is the last good one
  renameSync(
    join(boards.library, `${LIBRARY}.loro`),
    join(boards.library, `${LIBRARY}.loro.last-good`),
  );
  expect(await verifyBoards(data)).toEqual(before);
  // a lost list loses no board: the next start lists them again
  rmSync(boards.catalog);
  expect(await verifyBoards(data)).toMatchObject({ boards: 4, unlisted: 4 });
});

it("refuses everything once the vault is unplugged, builds nothing at its path, and still stops", async () => {
  const { home, root, vault, boards } = await fixture();
  const { ids } = await writeBoards(boards);
  const docs = open(boards);
  const library = new LibraryDocService({ home: boards, docId: LIBRARY });
  await library.ready();
  await docs.attachLibrary(library);
  const listed = docs.list();
  const { revisionId } = (await docs.readDocMeta(ids.edited))!;
  renameSync(root, join(home, "unplugged"));
  const gone = { kind: "UNAVAILABLE", details: { service: "docs", state: "storage" } };
  const window = new Renderer(5n);
  const edit = window.edit("window", "lost");
  await expect((async () => docs.open(ids.empty))()).rejects.toMatchObject(gone);
  await expect(docs.readDoc(ids.edited)).rejects.toMatchObject(gone);
  await expect(save(docs, ids.edited, window.checkpoint())).rejects.toMatchObject(gone);
  await expect(save(docs, ids.edited, edit, revisionId)).rejects.toMatchObject(gone);
  await expect(docs.create("Nowhere")).rejects.toMatchObject(gone);
  await expect(library.rename(ids.edited, "Nowhere", "test")).rejects.toThrow();
  expect(docs.list()).toEqual(listed);
  expect(() => new DocumentService({ home: boards, residency: false })).toThrow();
  await docs.dispose();
  await library.dispose();
  expect(existsSync(root)).toBe(false);
  vault.detachLost();

  // the same drive back, in a new start: everything that was acknowledged is there
  renameSync(join(home, "unplugged"), root);
  const { empty: _neverSaved, ...saved } = ids;
  expect(readdirSync(boards.docs).sort()).toEqual(Object.values(saved).sort());
});

it("a running fieldd keeps boards in its vault alone, and stops when the vault is pulled out under it", async () => {
  const { home, profile, root } = await fixture();
  held.splice(0).forEach((vault) => {
    vault.close();
  });
  mkdirSync(join(profile, "native", "run"), { recursive: true });
  writeFileSync(join(profile, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(profile, SOCKETS.MGMT));
  await mock.start();
  const start = async () => {
    const { vault, storage } = attachStorage(profile)!;
    const daemon = await bootstrap({
      dataDir: profile,
      storage,
      controlPort: 0,
      dataPort: 0,
      filesHost: false,
    });
    return { vault, daemon, boards: storage.boards };
  };
  try {
    const first = await start();
    const { docId } = await first.daemon.docs.create("Studio desk");
    const window = new Renderer(1n);
    window.edit("window", "first");
    await save(first.daemon.docs, docId, window.checkpoint());
    expect(readdirSync(first.boards.docs)).toEqual([docId]);
    expect(readdirSync(first.boards.library).length).toBeGreaterThan(0);
    expect(existsSync(first.boards.catalog)).toBe(true);
    // nothing of them in the profile
    expect(existsSync(join(profile, "docs"))).toBe(false);
    expect(existsSync(join(profile, "registries", "field.docs.v1.json"))).toBe(false);
    await first.daemon.stop();
    first.vault.close();

    const second = await start();
    expect((await replay(second.daemon.docs, docId)).board()).toEqual({ window: "first" });
    window.edit("window", "second");
    const saving = save(second.daemon.docs, docId, window.checkpoint()).then(
      () => "second",
      () => "first",
    );
    renameSync(root, join(home, "unplugged"));
    const kept = await saving; // either, as long as what was said is what is there
    // the other owners' steps are theirs to answer for; none of the boards' is among what failed
    const failed = await second.daemon.stop().then(
      () => "",
      (error: Error) => error.message,
    );
    expect(failed).not.toMatch(/docs/);
    expect(existsSync(root)).toBe(false);
    second.vault.detachLost();

    renameSync(join(home, "unplugged"), root);
    const third = await start();
    expect(third.daemon.docs.list().map((row) => [row.docId, row.name])).toEqual([
      [docId, "Studio desk"],
    ]);
    const { window: there } = (await replay(third.daemon.docs, docId)).board();
    if (kept === "second") expect(there).toBe("second");
    await third.daemon.stop();
    third.vault.close();
  } finally {
    await mock.stop();
  }
}, 60_000);
