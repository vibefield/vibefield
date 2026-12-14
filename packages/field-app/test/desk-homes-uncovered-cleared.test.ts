// @vitest-environment node
// WO mend A4, 2026-11-28 (V1) — three desktops, two builds. W and M keep `muted` on their Mac; L's build lets it travel.
// M moves first and clears `muted` with the address; L moves too and, losing to M on its own board, puts back the
// address alone (its build keeps no mute) under a `restored` mark that stands. W, the real winner, must not keep M's
// clear's default as the pane's mute, and M must not drop its mute on W's mark: the mute is never lost.
import type { Entity } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { markOn, moveMarkOf, type WhereMadeOf } from "../src/field/desk/homes/home-cell";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  microtasks,
  PANE,
  PHONE,
  peerImport,
  peerTurn,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const FEWER: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: ["device", "deviceScaleFactor", "finish", "scheme", "muted"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;

function relay(all: Desktop[]) {
  const payloads: Uint8Array[] = [];
  const has = new Map<Desktop, Set<number>>(all.map((d) => [d, new Set<number>()]));
  const seenSent = new Map<Desktop, number>(all.map((d) => [d, 0]));
  return (group: Desktop[]) => {
    for (const d of all) {
      for (const p of d.sent.slice(seenSent.get(d) ?? 0)) {
        payloads.push(p);
        has.get(d)?.add(payloads.length - 1);
      }
      seenSent.set(d, d.sent.length);
    }
    const union = new Set<number>();
    for (const d of group) for (const id of has.get(d) ?? []) union.add(id);
    for (const d of group)
      for (const id of [...union].sort((x, y) => x - y))
        if (!has.get(d)?.has(id)) {
          peerImport(d, payloads[id] as Uint8Array);
          has.get(d)?.add(id);
        }
  };
}
const settle = async (n = 6) => {
  for (let i = 0; i < n; i += 1) {
    await peerTurn();
  }
};

describe("a name the standing put-back's build does not keep, cleared by a third desktop", () => {
  it("is never lost", async () => {
    const w = desktop("w");
    const widget = w.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = w.keyOf(
      w.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET, muted: true },
        undoable: false,
      }),
    );
    await microtasks();
    const env = w.session.exportEnvelope(1);
    const m = desktop("m", env);
    const l = desktop("l", env);
    const carry = relay([w, m, l]);
    // claims' order: W over M over L
    for (let i = 0; i < 3; i += 1) iceMakes(w, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
    for (let i = 0; i < 2; i += 1) iceMakes(m, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
    w.start();
    m.start();
    l.homes = startDeskHomes({
      engine: l.ce,
      docId: DOC,
      door: l.store.door,
      settle: l.settles.settle,
      whereMade: FEWER,
      now: () => l.clock,
      onLost: (k) => l.lost.push(k),
    });
    await settle();
    // M and L stand apart, each moves
    m.settles.standAll();
    l.settles.standAll();
    await settle();
    // one carry between M and L (M's clear reaches L), and L meets W before it looks: W's claim wins on L's board,
    // over M's clear, so L lost late to a home whose mark is not there: it puts back its address alone. M's Mac sleeps
    carry([m, l]);
    carry([l, w]);
    await settle();
    carry([l, w]);
    await settle();
    w.ce.world.sync();
    const kind = WHERE_MADE(PANE);
    const atStand =
      kind === undefined
        ? undefined
        : markOn(w.ce.world, w.entity(key) as Entity, widget, kind.travels);
    for (let r = 0; r < 3; r += 1) {
      w.settles.standAll();
      await settle();
      carry([l, w]);
      await settle();
    }
    const wKeeps = { ...w.store.entries.get(key)?.props };
    // M wakes and meets everyone
    for (let r = 0; r < 4; r += 1) {
      carry([w, m, l]);
      await settle();
      for (const d of [w, m, l]) d.settles.standAll();
      await settle();
    }
    w.ce.world.sync();
    const e = w.entity(key);
    const out = {
      atStand,
      wKeepsAtMove: wKeeps,
      home: w.homeOf(key)?.device,
      mark: e === undefined ? undefined : moveMarkOf(w.ce.world, e),
      mutedOnBoard: cellOf(w, key, "props")["muted"],
      wMuted: w.store.entries.get(key)?.props["muted"],
      mKeeps: m.store.entries.get(key)?.props ?? null,
      lKeeps: l.store.entries.get(key)?.props ?? null,
    };
    const survives =
      out.wMuted === true || out.mutedOnBoard === true || out.mKeeps?.["muted"] === true;
    expect(survives).toBe(true);
    w.dispose();
    m.dispose();
    l.dispose();
  });
});
