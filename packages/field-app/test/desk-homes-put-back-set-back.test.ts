// @vitest-environment node
// WO mend A4, 2026-11-28 (V3) — a true put-back on the board, the loser then away, and an older build setting one
// staying prop BACK TO ITS DEFAULT (an unmute) after seeing the put-back. Per name that reads as a split; the winner must
// move the rest while the loser is away, and leave the split name to the loser, who supplies it when it returns.
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { markOn, moveMarkOf } from "../src/field/desk/homes/home-cell";
import {
  cellOf,
  type Desktop,
  desktop,
  iceMakes,
  microtasks,
  PANE,
  peerImport,
  rounds,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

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

async function trial(write: boolean) {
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
  const old = desktop("old", env);
  const carry = relay([a, b, old]);
  iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 40 });
  iceMakes(b, NOTE_TYPE, {}, { x: 900, y: 400 });
  a.start();
  b.start();
  await microtasks();
  a.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  await rounds(carry, [a, b], 5); // a lost late and put back, under a true mark
  await rounds(carry, [b, old], 5); // a's Mac sleeps; the older build sees the put-back
  if (write) {
    setWidgetProps(old.session.store, old.ce.world, old.entity(key) as Entity, { muted: false });
    await rounds(carry, [b, old], 5);
  }
  b.ce.world.sync();
  const kind = WHERE_MADE(PANE);
  const before =
    kind === undefined
      ? undefined
      : markOn(b.ce.world, b.entity(key) as Entity, widget, kind.travels);
  for (let r = 0; r < 3; r += 1) {
    b.settles.standAll();
    await rounds(carry, [b, old], 5);
  }
  b.ce.world.sync();
  const e = b.entity(key);
  const out = {
    write,
    split: before?.is === "mark" ? before.split : before,
    mark: e === undefined ? undefined : moveMarkOf(b.ce.world, e),
    board: cellOf(b, key, "page")["url"],
    mutedOnBoard: cellOf(b, key, "props")["muted"],
    bKeeps: b.store.entries.get(key)?.props ?? null,
  };
  // a comes back
  await rounds(carry, [a, b, old], 5);
  for (let r = 0; r < 3; r += 1) {
    b.settles.standAll();
    await rounds(carry, [a, b, old], 5);
  }
  const later = {
    bKeeps: b.store.entries.get(key)?.props ?? null,
    board: cellOf(b, key, "page")["url"],
  };
  a.dispose();
  b.dispose();
  old.dispose();
  return { ...out, later };
}

describe("an older build's set back to a default over a true put-back, the loser away", () => {
  it("the winner moves while the loser is away, and the loser supplies the name left to it when it returns", async () => {
    const r = await trial(true);
    // the winner moved while the loser was away: the address is in its store, off the board
    expect(r.bKeeps?.["url"]).toBe(SECRET);
    expect(r.board).not.toBe(SECRET);
    // the loser, back, supplies the name the winner left to it: its mute, so the older build's unmute is reverted (the
    // named cost: a set back to a default cannot be told from a merge's split), and nothing is left on the board
    expect(r.later.bKeeps?.["muted"]).toBe(true);
    expect(r.later.board).not.toBe(SECRET);
  });
});
