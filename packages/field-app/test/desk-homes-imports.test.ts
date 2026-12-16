// @vitest-environment node
// WO mend A5, 2026-11-28 (b) — A PEER'S WORD IS AN IMPORT THE HOST MAKES ITSELF. The world each kind is handed holds
// strata's durable binding (`world.inbound`), so a plugin reaches the raw store and imports bytes straight into it, past
// the session; and an import the window did not make (a door missed) would be as good as a peer's word. Now only the
// window's own importers are taken as a peer's word (home-guard.ts `importPeer`: the lane's push, the board's journal at
// its open, the desk door's hand-in), and any other import is a forge: put back in its own task, never acted on, neither
// a loss (the object stays here, its face open) nor a put-back toward the forged winner (the board class). And the
// board's guard is made at its LOAD, so a forge made before the homes start (a desk remounting, a kind's first frame) is
// put back all the same.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { type CanvasEngine, type Entity, guardedTransaction } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import type { DocLaneClient } from "@vibefield/fieldd-client/doclane";
import { SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import type { DocManager, DocSessionPending } from "../src/doc-manager";
import { HomeCell, MoveMarkCell } from "../src/field/desk/homes/home-cell";
import { bindPersistence } from "../src/field/persistence-controller";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  peerImport,
  peerTurn,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const HOME = "comp:behavior:vibefield_host:home";
const MARK = "comp:behavior:vibefield_host:moved";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
const open = (...args: Parameters<typeof desktop>): Desktop => {
  const d = desktop(...args);
  opened.push(d);
  return d;
};
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

/** A pane laid with no homes running (made before homes), its address on the board. */
function legacyPane(d: Desktop): string {
  const widget = d.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  return d.keyOf(
    d.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET },
      undoable: false,
    }),
  );
}

/** An update of `d`'s board that sets the object's two host cells (undefined: left as they are). */
function cellsUpdate(d: Desktop, key: string, home: unknown, mark?: unknown): Uint8Array {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error("no object");
  entity.set(HOME, home);
  if (mark !== undefined) entity.set(MARK, mark);
  doc.commit();
  return doc.export({ mode: "update", from });
}

/** The raw store the world each kind is handed reaches: strata's durable binding, private in the types alone. */
const worldsStore = (d: Desktop) =>
  (d.ce.world as unknown as { inbound: { store: { applyRemote(bytes: Uint8Array): void } }[] })
    .inbound[0]?.store;

/** a alone claims the pane and moves its address off the board; b joins after, from a's document. */
async function movedOnA() {
  const a = open("a");
  const key = legacyPane(a);
  await microtasks();
  const alone = link([a]);
  a.start();
  await alone.settleDown();
  a.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  await alone.settleDown();
  if (a.store.entries.get(key)?.moved !== true) throw new Error("not moved");
  const b = open("b", a.session.exportEnvelope(1));
  const net = link([a, b]);
  b.start();
  await net.settleDown();
  a.ce.world.sync();
  const e = a.entity(key) as Entity;
  const home = { ...(a.homeOf(key) as Record<string, unknown>) };
  const mark = { ...(a.ce.world.get(e, MoveMarkCell.component) as Record<string, unknown>) };
  return { a, b, net, key, home, mark };
}

/** where the object lives and what is kept and shown for it, on a and on b's board */
const standing = (a: Desktop, b: Desktop, key: string) => ({
  home: a.homeOf(key)?.device,
  state: a.homes.stateOf(key),
  kept: a.store.entries.get(key)?.props["url"] ?? null,
  gone: a.store.entries.get(key)?.gone ?? false,
  boards: [cellOf(a, key, "page")["url"], cellOf(b, key, "page")["url"]],
  bHome: b.homeOf(key)?.device,
});

const HELD = (b: string) => ({
  home: "local-a",
  state: "here",
  kept: SECRET,
  gone: false,
  boards: [SAMPLE_URL, SAMPLE_URL],
  bHome: b,
});

describe("only an import the host makes is a peer's word (WO mend A5, b)", () => {
  it("route a, through the world: a forged late loss imported straight into the store is put back, never acted on", async () => {
    const { a, b, net, key, home, mark } = await movedOnA();
    worldsStore(a)?.applyRemote(
      cellsUpdate(a, key, { ...home, device: "local-z" }, { ...mark, device: "local-z" }),
    );
    // a peer's real update next: it never carries the forge in
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    await net.settleDown(6);
    expect(standing(a, b, key)).toEqual(HELD("local-a"));
    expect(a.lost).toEqual([]);
  });

  it("route a, through the world: a forged claim never puts the person's address on the board (the board class)", async () => {
    const { a, b, net, key, home } = await movedOnA();
    worldsStore(a)?.applyRemote(cellsUpdate(a, key, { ...home, device: "local-z" }));
    // a peer's real update first, then a local commit here
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    await net.settleDown(6);
    iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 40 });
    await net.settleDown(6);
    expect(standing(a, b, key)).toEqual(HELD("local-a"));
    expect(a.lost).toEqual([]);
  });

  it("route b: an import into the session that no door of the window's made (a door missed) is put back, never acted on", async () => {
    const { a, b, net, key, home, mark } = await movedOnA();
    a.session.applyRemote(
      cellsUpdate(a, key, { ...home, device: "local-z" }, { ...mark, device: "local-z" }),
    );
    await net.settleDown(6);
    expect(standing(a, b, key)).toEqual(HELD("local-a"));
    expect(a.lost).toEqual([]);
  });

  it("a forge made before the homes start (a later window, its desk not mounted yet) is put back all the same", async () => {
    const { a, b, net, key, home } = await movedOnA();
    // a later window of a's desktop opens the board; a plugin's kind commits before its homes run
    const later = open("a", a.session.exportEnvelope(1), { store: a.store });
    later.ce.world.sync();
    const e = later.entity(key) as Entity;
    const sent = later.sent.length;
    guardedTransaction(
      later.session.store,
      later.ce.world,
      (tx) => {
        tx.edit(e).set(HomeCell.component, { ...home, device: "local-z" } as never);
      },
      { undoable: false, meta: { label: "plugin.forge" } },
    );
    // put back by the board's guard in the forge's own task, with no homes running: the save that carries the forge
    // carries its put-back too, so no peer reads it alone
    await Promise.resolve();
    expect(later.homeOf(key)?.device).toBe("local-a");
    expect(later.sent.length).toBe(sent + 2);
    for (let i = 0; i < 4; i += 1) await microtasks();
    later.start();
    for (let i = 0; i < 6; i += 1) await microtasks();
    later.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(later.homeOf(key)?.device).toBe("local-a");
    expect(later.homes.stateOf(key)).toBe("here");
    expect(later.lost).toEqual([]);
    expect(cellOf(later, key, "page")["url"]).toBe(SAMPLE_URL);
    expect(a.store.entries.get(key)).toMatchObject({ props: { url: SECRET } });
    expect(a.store.entries.get(key)?.gone).toBeUndefined();
    await net.settleDown(4);
    expect(cellOf(b, key, "page")["url"]).toBe(SAMPLE_URL);
  });

  it("a real peer's late loss through the lane's push, as the window wires it, is still acted on", async () => {
    // an offline race: b did more on its board first, so b's claim wins the merge; a stood first and moved
    const a = open("a");
    const key = legacyPane(a);
    await microtasks();
    const b = open("b", a.session.exportEnvelope(1));
    b.clock += 60_000;
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
    iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
    a.start();
    b.start();
    await microtasks();
    a.settles.standAll();
    for (let i = 0; i < 4; i += 1) await microtasks();
    expect(a.store.entries.get(key)?.moved).toBe(true);
    // a's board on the persistence controller, its lane a fake of fieldd's: b's saves reach a by the lane's push
    const pushes = new Set<(update: Uint8Array) => void>();
    const lane = {
      lastPutAt: 0,
      put: async () => {},
      putUpdate: async () => {},
      onStatusChange: () => () => {},
      onPush: (fn: (update: Uint8Array) => void) => {
        pushes.add(fn);
        return () => pushes.delete(fn);
      },
    } as unknown as DocLaneClient;
    const manager = {
      registerPersistence: () => () => {},
      stillOwed: () => {},
    } as unknown as DocManager;
    offs.push(
      bindPersistence({
        ce: a.ce as CanvasEngine,
        manager,
        pending: { generation: 1, docId: "doc-homes" } as unknown as DocSessionPending,
        lane,
      }),
    );
    let fromA = 0;
    let fromB = 0;
    const carry = async (): Promise<void> => {
      for (let r = 0; r < 4; r += 1) {
        await peerTurn();
        for (const update of b.sent.slice(fromB)) for (const fn of [...pushes]) fn(update);
        fromB = b.sent.length;
        for (const update of a.sent.slice(fromA)) peerImport(b, update);
        fromA = a.sent.length;
        await microtasks();
      }
    };
    await carry();
    b.settles.standAll();
    await carry();
    await carry();
    expect(a.homeOf(key)?.device).toBe("local-b");
    expect(a.lost).toEqual([key]);
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    // the loss is acted on as before: put back, moved by b, and a's own copy kept privately
    expect(b.store.entries.get(key)?.props["url"]).toBe(SECRET);
    expect(a.store.entries.get(key)).toMatchObject({ gone: true, props: { url: SECRET } });
  });

  it("every import the window makes goes through the host's one door (its three importers)", () => {
    const src = join(import.meta.dirname, "..", "src");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const at = join(dir, name);
        if (statSync(at).isDirectory()) walk(at);
        else if (/\.(ts|tsx)$/.test(name)) files.push(at);
      }
    };
    walk(src);
    const raw = files.filter(
      (file) =>
        !file.endsWith(join("homes", "home-guard.ts")) &&
        /\.applyRemote\(/.test(readFileSync(file, "utf8")),
    );
    const sourcePath = (file: string) => relative(src, file).split(sep).join("/");
    expect(raw.map(sourcePath)).toEqual([]);
    const doors = files.filter((file) => /\bimportPeer\(/.test(readFileSync(file, "utf8")));
    expect(doors.map(sourcePath).sort()).toEqual([
      "field/desk/desk-door.ts",
      "field/desk/homes/home-guard.ts",
      "field/persistence-controller.ts",
      "field/use-workspace-session.ts",
    ]);
  });
});
