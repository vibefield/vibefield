// @vitest-environment node
// WO mend A4, 2026-11-28 (V2) — two builds, the WINNER's keeping fewer props on its Mac (here `muted` travels on W's
// build and stays on L's). Both move offline from the board as it was; L's clear also clears `muted`, which W's move
// never took. At the merge the mark resolves to W's `moved`: L must put back what only it kept before it drops.
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { describe, expect, it } from "vitest";
import { moveMarkOf, type WhereMadeOf } from "../src/field/desk/homes/home-cell";
import { startDeskHomes } from "../src/field/desk/homes/homes";
import {
  cellOf,
  DOC,
  desktop,
  iceMakes,
  link,
  microtasks,
  PANE,
  PHONE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const FEWER: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: ["device", "deviceScaleFactor", "finish", "scheme", "muted"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;

async function trial(wNotes: number) {
  const l = desktop("l");
  const widget = l.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const key = l.keyOf(
    l.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET, muted: true },
      undoable: false,
    }),
  );
  await microtasks();
  const w = desktop("w", l.session.exportEnvelope(1));
  const net = link([l, w]);
  net.disconnect();
  for (let i = 0; i < wNotes; i += 1) iceMakes(w, NOTE_TYPE, {}, { x: 900, y: 40 + 300 * i });
  l.start();
  w.homes = startDeskHomes({
    engine: w.ce,
    docId: DOC,
    door: w.store.door,
    settle: w.settles.settle,
    whereMade: FEWER,
    now: () => w.clock,
  });
  await microtasks();
  // both stand apart and move from the board as it was
  w.settles.standAll();
  l.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  net.connect();
  for (let r = 0; r < 4; r += 1) {
    l.settles.standAll();
    w.settles.standAll();
    await net.settleDown(6);
  }
  w.ce.world.sync();
  const e = w.entity(key);
  const out = {
    wNotes,
    home: w.homeOf(key)?.device,
    mark: e === undefined ? undefined : moveMarkOf(w.ce.world, e),
    mutedOnBoard: cellOf(w, key, "props")["muted"],
    lKeeps: l.store.entries.get(key)?.props ?? null,
    wKeepsUrl: w.store.entries.get(key)?.props["url"] ?? null,
  };
  l.dispose();
  w.dispose();
  return out;
}

describe("the winner's build keeps fewer props on its Mac", () => {
  // Each independent merge has 24 real timer turns. Keep every turn and
  // report the particular merge that lost a value, even on coarse clocks.
  const cases = [2, 3].flatMap((notes) =>
    Array.from({ length: 6 }, (_, index) => ({ notes, attempt: index + 1 })),
  );
  it.each(cases)(
    "never loses what only the loser's build keeps ($notes notes, attempt $attempt)",
    async ({ notes }) => {
      const result = await trial(notes);
      const lost =
        result.home === "local-w" &&
        result.mutedOnBoard !== true &&
        result.lKeeps?.["muted"] !== true;
      expect(lost, JSON.stringify(result)).toBe(false);
    },
  );
});
