// @vitest-environment node
// WO mend A3, 2026-11-28 (R1 with per-name marks) — R1 under random schedules: three or four desktops on one board with
// a legacy pane; before their homes run, some change the pane's address or mute on their own board (an older build
// there, updated since) and do a random amount of other work (lamport ties); then they claim apart, stand in a random
// order, meet in random pairs (carried transitively, as fieldd relays a whole document), and the person mutes or
// navigates wherever a pane runs. At the end all meet and every settle stands: the home keeps an address the board
// held (never the sample), and no board holds a staying value.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { moveMarkOf, type WhereMadeOf } from "../src/field/desk/homes/home-cell";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  microtasks,
  PANE,
  PHONE,
  peerImport,
  rounds,
  WHERE_MADE,
} from "./desk-homes-fixture";

/** WO mend A4, 2026-11-28: a build that lets the pane's mute travel (one keeping fewer props on its Mac). With
 * HOMES_STRESS_MIXED=1, each desktop runs this build or the shipping one at random; the default run draws nothing for
 * it, so its seeded schedules stay as they were. */
const FEWER: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: [...(WHERE_MADE(PANE)?.travels ?? []), "muted"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;
const MIXED = process.env.HOMES_STRESS_MIXED === "1";

const SAMPLE = "https://lumen.example/";
const U0 = "https://mail.example.com/inbox?account=0";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole-document relay: each payload a desktop holds goes to the other side once. */
function relay(all: Desktop[]) {
  const payloads: Uint8Array[] = [];
  const has = new Map<Desktop, Set<number>>(all.map((d) => [d, new Set<number>()]));
  const seenSent = new Map<Desktop, number>(all.map((d) => [d, 0]));
  const collect = () => {
    for (const d of all) {
      const at = seenSent.get(d) ?? 0;
      for (const p of d.sent.slice(at)) {
        payloads.push(p);
        has.get(d)?.add(payloads.length - 1);
      }
      seenSent.set(d, d.sent.length);
    }
  };
  return (group: Desktop[]) => {
    collect();
    const union = new Set<number>();
    for (const d of group) for (const id of has.get(d) ?? []) union.add(id);
    for (const d of group) {
      const mine = has.get(d) as Set<number>;
      for (const id of [...union].sort((x, y) => x - y))
        if (!mine.has(id)) {
          peerImport(d, payloads[id] as Uint8Array);
          mine.add(id);
        }
    }
  };
}

async function trial(seed: number) {
  const rand = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const n = rand() < 0.5 ? 3 : 4;
  const a = desktop("d0");
  const widget = a.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const key = a.keyOf(
    a.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: U0, muted: rand() < 0.5 },
      undoable: false,
    }),
  );
  await microtasks();
  const env = a.session.exportEnvelope(1);
  const ds: Desktop[] = [a];
  for (let i = 1; i < n; i += 1) ds.push(desktop(`d${i}`, env));
  const held = new Set<string>([U0]);
  for (const d of ds) {
    if (rand() < 0.8) iceMakes(d, NOTE_TYPE, {}, { x: 900, y: 40 });
    const [note] = keysOf(d, NOTE_TYPE);
    const pumps = Math.floor(rand() * 14);
    for (let i = 0; i < pumps && note !== undefined; i += 1)
      setWidgetProps(d.session.store, d.ce.world, d.entity(note) as Entity, { seed: i + 1 });
    // a pre-homes change on this desktop's own board (an older build there)
    const r = rand();
    if (r < 0.35) {
      const url = `https://mail.example.com/inbox?account=${d.name}`;
      held.add(url);
      setWidgetProps(d.session.store, d.ce.world, d.entity(key) as Entity, { url });
    } else if (r < 0.6)
      setWidgetProps(d.session.store, d.ce.world, d.entity(key) as Entity, { muted: rand() < 0.5 });
  }
  const carry = relay(ds);
  for (const d of ds)
    if (!MIXED || rand() < 0.5) d.start();
    else
      d.homes = startDeskHomes({
        engine: d.ce,
        docId: DOC,
        door: d.store.door,
        settle: d.settles.settle,
        whereMade: FEWER,
        now: () => d.clock,
        onLost: (key) => d.lost.push(key),
      });
  await microtasks();
  const events = 6 + Math.floor(rand() * 8);
  for (let i = 0; i < events; i += 1) {
    const r = rand();
    if (r < 0.4) {
      pick(ds).settles.standAll();
      for (let j = 0; j < 4; j += 1) await microtasks();
    } else if (r < 0.8) {
      const x = pick(ds);
      let y = pick(ds);
      while (y === x) y = pick(ds);
      const group = rand() < 0.3 && n > 3 ? ds.filter((d) => d !== pick(ds)) : [x, y];
      await rounds(carry, group, 2 + Math.floor(rand() * 3));
    } else {
      // the person, where a pane runs here: mutes it, or (rarely) navigates
      const d = pick(ds);
      if (d.homes.stateOf(key) === "here") {
        if (rand() < 0.7) await d.homes.keep(key, { muted: rand() < 0.5 }).catch(() => undefined);
        else {
          const url = `https://mail.example.com/after?on=${d.name}&i=${i}`;
          held.add(url);
          await d.homes.keep(key, { url }).catch(() => undefined);
        }
      }
    }
  }
  for (let r = 0; r < 6; r += 1) {
    for (const d of ds) d.settles.standAll();
    await rounds(carry, ds, 4);
  }
  const homeDev = ds[0]?.homeOf(key)?.device;
  const home = ds.find((d) => d.device === homeDev);
  const homeKeeps = home?.store.entries.get(key)?.props["url"];
  const boards = ds.map((d) => cellOf(d, key, "page")["url"]);
  const marks = ds.map((d) => {
    d.ce.world.sync();
    const e = d.entity(key);
    return e === undefined ? undefined : moveMarkOf(d.ce.world, e);
  });
  const stores = Object.fromEntries(
    ds.map((d) => [d.name, d.store.entries.get(key)?.props["url"] ?? null]),
  );
  const homes = ds.map((d) => d.homeOf(key)?.device);
  // WO mend A5 (2026-11-28, never-drop): a desktop the object does not live on keeps its copy privately (gone), or none:
  // never one it would show, nor one still owed to the board once the schedule has settled
  const lingers = ds
    .filter((d) => d.device !== homeDev)
    .filter((d) => {
      const entry = d.store.entries.get(key);
      return (entry !== undefined && entry.gone !== true) || d.homes.stateOf(key) === "here";
    })
    .map((d) => d.name);
  const lateLosses = ds.reduce((acc, d) => acc + d.lost.length, 0);
  const putBacks = ds.reduce(
    (acc, d) => acc + d.store.sets.filter((x) => x.moved === true).length,
    0,
  );
  const out = {
    lateLosses,
    putBacks,
    seed,
    n,
    homeDev,
    agree: homes.every((h) => h === homeDev),
    homeKeeps: homeKeeps ?? null,
    lost: typeof homeKeeps !== "string" || !held.has(homeKeeps) || homeKeeps === SAMPLE,
    boardHolds: boards.some((u) => u !== SAMPLE),
    lingers,
    boards,
    marks,
    stores,
  };
  for (const d of ds) d.dispose();
  return out;
}

/** A standing seeded row (WO mend A3, 2026-11-28): the same schedules at every run, seeds `SEED` on, `TRIALS` of them,
 * about 7 s on a developer's Mac. A failure names its seeds; one runs again alone with HOMES_STRESS_SEED=<seed>
 * HOMES_STRESS_TRIALS=1, and others by hand the same way. */
const SEED = 1;
const TRIALS = 100;

describe("R1 under random schedules", () => {
  it("never loses the address, never leaves one on the board, and leaves no copy where it does not live but a private one", async () => {
    const lost: number[] = [];
    const left: number[] = [];
    let first: unknown;
    const stats = { late: 0, moves: 0 };
    const base = Number(process.env.HOMES_STRESS_SEED ?? SEED);
    const count = Number(process.env.HOMES_STRESS_TRIALS ?? TRIALS);
    for (let i = 0; i < count; i += 1) {
      const r = await trial(base + i);
      if (r.lateLosses > 0) stats.late += 1;
      stats.moves += r.putBacks;
      if (r.lost || !r.agree) lost.push(r.seed);
      else if (r.boardHolds || r.lingers.length > 0) left.push(r.seed);
      else continue;
      first ??= r;
    }
    // none loses the address or leaves it on a board: a failure prints the seeds, and the first one's whole trial
    expect({ lost, left }, first === undefined ? undefined : JSON.stringify(first)).toEqual({
      lost: [],
      left: [],
    });
    // and the schedules reach the late loss and its put-back
    expect(stats.late).toBeGreaterThan(0);
    expect(stats.moves).toBeGreaterThan(0);
  }, 600_000);
});
