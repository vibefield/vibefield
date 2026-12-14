// @vitest-environment node
// WO mend A2, 2026-11-28 (R1) — the split row with the pane's staying values diverged before the claim (a mute changed
// on one desktop while no homes ran there): the desktop it lives on must still end up holding the page.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { moveMarkOf } from "../src/field/desk/homes/home-cell";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  microtasks,
  PANE,
  peerImport,
  rounds,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

function mesh() {
  const carried = new Map<string, number>();
  return (group: Desktop[]) => {
    for (const from of group)
      for (const to of group) {
        if (to === from) continue;
        const k = `${from.name}>${to.name}`;
        const at = carried.get(k) ?? 0;
        for (const p of from.sent.slice(at)) peerImport(to, p);
        carried.set(k, from.sent.length);
      }
  };
}

const markOn = (d: Desktop, key: string) => {
  d.ce.world.sync();
  const e = d.entity(key);
  return e === undefined ? undefined : moveMarkOf(d.ce.world, e);
};

async function trial(pump: number, bNotes: number) {
  const a = desktop("a");
  const widget = a.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const key = a.keyOf(
    a.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET, muted: true },
      undoable: false,
    }),
  );
  await microtasks();
  const env = a.session.exportEnvelope(1);
  const b = desktop("b", env);
  const c = desktop("c", env);
  const carry = mesh();
  for (let i = 0; i < bNotes; i += 1) iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
  iceMakes(c, NOTE_TYPE, {}, { x: 900, y: 40 });
  const [note] = keysOf(c, NOTE_TYPE);
  for (let i = 0; i < pump; i += 1)
    setWidgetProps(c.session.store, c.ce.world, c.entity(note as string) as Entity, {
      seed: i + 1,
    });
  // before c's homes run (an older build there, updated since): its person unmutes the pane on the board
  setWidgetProps(c.session.store, c.ce.world, c.entity(key) as Entity, { muted: false });
  a.start();
  b.start();
  c.start();
  await microtasks();
  // a stands first, offline, moves; the person mutes it there (a staying prop of the props cell)
  a.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  // c stands offline too, and moves
  c.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  // a and b meet: b's claim wins there, a lost late and puts back
  await rounds(carry, [a, b]);
  // all three meet
  await rounds(carry, [a, b, c]);
  const merged = {
    home: b.homeOf(key)?.device,
    page: cellOf(b, key, "page")["url"],
    muted: cellOf(b, key, "props")["muted"],
    mark: markOn(b, key),
  };
  // every settle stands; the line settles down
  for (let r = 0; r < 3; r += 1) {
    for (const d of [a, b, c]) d.settles.standAll();
    await rounds(carry, [a, b, c]);
  }
  const homeDev = b.homeOf(key)?.device;
  const stores = Object.fromEntries(
    [a, b, c].map((d) => [d.name, d.store.entries.get(key)?.props["url"] ?? null]),
  );
  const boards = [a, b, c].map((d) => cellOf(d, key, "page")["url"]);
  const survives = Object.values(stores).includes(SECRET) || boards.includes(SECRET);
  const homeName = [a, b, c].find((d) => d.device === homeDev)?.name;
  const homeKeeps = homeName === undefined ? null : stores[homeName];
  const out = { pump, merged, homeDev, stores, boards, survives, homeKeeps };
  a.dispose();
  b.dispose();
  c.dispose();
  return out;
}

describe("a put-back and a concurrent clear split across the page and the mark", () => {
  it("never leaves the home holding defaults as moved", async () => {
    const bad: unknown[] = [];
    let runs = 0;
    for (let pump = 0; pump <= 24; pump += 1)
      for (let t = 0; t < 8; t += 1) {
        const r = await trial(pump, 2);
        runs += 1;
        if (r.homeKeeps !== SECRET) bad.push(r);
      }
    // every trial ran, each its own three desktops
    expect(runs).toBe(200);
    expect(bad).toEqual([]);
  }, 120_000);
});
