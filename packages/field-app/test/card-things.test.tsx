// @vitest-environment happy-dom
/**
 * A card goes with its thing (CF, 2026-12-17; DESIGN.md §8 "The hand"): what a card is a handle to, the three answers, the
 * hand that lets go of what has gone and of nothing else, and the chip that stays in a message and says so.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatChipView } from "../src/chat/ChatComposerView";
import type { CardChip } from "../src/chat/composer-draft";
import {
  endCardDrag,
  getCarriedCard,
  resetCardDragForTest,
  startCardDrag,
} from "../src/frame/cards/card-drag";
import { type CardTarget, cardTargets, TARGET_LAYER } from "../src/frame/cards/card-targets";
import {
  type Card,
  pictureCardOf,
  sessionCardOf,
  textCardOf,
} from "../src/frame/cards/cards-model";
import { CardStore } from "../src/frame/cards/cards-store";
import {
  type CardThing,
  CardThings,
  cardThings,
  heldBefore,
  type Standing,
  type ThingSource,
  thingsOf,
} from "../src/frame/cards/things/card-things";
import { followHand } from "../src/frame/cards/things/hand-follows";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stub = (id: string) => ({ id, origin: { view: "godview", how: "copy" }, at: 0 }) as const;
const agentCard = (id: string, run = id): Card =>
  sessionCardOf({ who: "agent", handle: run, run, terminal: `${run}-pty` }, stub(id));
const shellCard = (id: string): Card =>
  sessionCardOf({ who: "terminal", terminal: id, folder: "vibe-field" }, stub(id));
const deskCard = (id: string, ...keys: [string, ...string[]]): Card => ({
  ...pictureCardOf({ title: id, width: 10, height: 10, src: "" }, stub(id)),
  from: { docId: "board-1", keys },
});

/** A source a test speaks for: what it says of each thing by its name, and how many follow it. */
function scripted() {
  const says = new Map<string, Standing>();
  const followers = new Set<() => void>();
  const nameOf = (thing: CardThing): string =>
    thing.is === "object"
      ? thing.key
      : thing.is === "agent"
        ? thing.run
        : thing.is === "terminal"
          ? thing.terminal
          : thing.spark;
  const source: ThingSource = {
    keeps: () => true,
    read: (thing) => says.get(nameOf(thing)) ?? "there",
    follow: (moved) => {
      const follower = () => moved();
      followers.add(follower);
      return () => {
        followers.delete(follower);
      };
    },
  };
  return {
    source,
    followers,
    say(name: string, standing: Standing) {
      says.set(name, standing);
      for (const moved of [...followers]) moved();
    },
  };
}

const told = (): Promise<void> => Promise.resolve();
const ids = (store: CardStore): readonly string[] => store.snapshot().cards.map((card) => card.id);

describe("what a card is a handle to", () => {
  it("is the desk's objects it was made from, or the live session; a copy is a handle to nothing", () => {
    expect(thingsOf(deskCard("two", "k1", "k2"))).toEqual([
      { is: "object", docId: "board-1", key: "k1" },
      { is: "object", docId: "board-1", key: "k2" },
    ]);
    expect(thingsOf(agentCard("run-1"))).toEqual([{ is: "agent", run: "run-1" }]);
    expect(thingsOf(shellCard("pty-1"))).toEqual([{ is: "terminal", terminal: "pty-1" }]);
    const spark = { who: "spark", spark: "sp-1", name: "Vela", seed: 1 } as const;
    expect(thingsOf(sessionCardOf(spark, stub("s")))).toEqual([{ is: "spark", spark: "sp-1" }]);
    const far = sessionCardOf(
      { who: "agent", handle: "x", run: "run-9", device: "studio" },
      stub("f"),
    );
    expect(thingsOf(far)).toEqual([{ is: "agent", run: "run-9", device: "studio" }]);
    expect(thingsOf(textCardOf("copied words", stub("t")))).toEqual([]);
    expect(
      thingsOf(pictureCardOf({ title: "Snapshot", width: 1, height: 1, src: "" }, stub("p"))),
    ).toEqual([]);
  });

  it("has gone when any one of its things has, and is unsure when any can't be told", () => {
    const things = new CardThings();
    const card = deskCard("two", "k1", "k2");
    expect(things.standing(card)).toBe("unsure"); // nobody to ask yet
    const desk = scripted();
    things.install([desk.source]);
    expect(things.standing(card)).toBe("there");
    desk.say("k2", "unsure");
    expect(things.standing(card)).toBe("unsure");
    desk.say("k1", { gone: "gone" });
    expect(things.standing(card)).toEqual({ gone: "gone" });
    expect(things.standing(textCardOf("a copy", stub("t")))).toBe("there");
  });

  it("calls gone only what it has held: what it never held may not have come yet", () => {
    const says = heldBefore();
    expect(says("a", false, "gone")).toBe("unsure");
    expect(says("a", true, "gone")).toBe("there");
    expect(says("a", false, "gone")).toEqual({ gone: "gone" });
    expect(says("b", false, "gone")).toBe("unsure");
  });
});

describe("the hand lets go of what has gone, and of nothing else", () => {
  let things: CardThings;
  let store: CardStore;
  let world: ReturnType<typeof scripted>;
  let said: string[];
  let stop: () => void;

  beforeEach(() => {
    things = new CardThings();
    store = new CardStore(() => 0);
    world = scripted();
    said = [];
    things.install([world.source]);
    stop = followHand(store, things, (words) => said.push(words));
  });
  afterEach(() => stop());

  it("takes the card whose thing has gone, saying nothing of one at rest, and keeps every other", async () => {
    for (const card of [agentCard("run-1"), shellCard("pty-1"), deskCard("pane", "k1")])
      store.deal(card);
    world.say("run-1", { gone: "That agent has ended" });
    expect(ids(store)).toHaveLength(3); // once for everything that moved in the task
    await told();
    expect(ids(store)).toEqual(["pty-1", "pane"]);
    expect(said).toEqual([]);
  });

  it("keeps a card it can't tell of: a desktop asleep, a list that can't be read", async () => {
    store.deal(agentCard("run-1"));
    world.say("run-1", "unsure");
    await told();
    expect(ids(store)).toEqual(["run-1"]);
  });

  it("asks of every card whenever anything moves, so a change nobody told of is caught by the next", async () => {
    store.deal(agentCard("run-1"));
    store.deal(agentCard("run-2"));
    const quiet = vi.spyOn(world.source, "read");
    quiet.mockImplementation((thing) =>
      thing.is === "agent" && thing.run === "run-1" ? { gone: "ended" } : "there",
    );
    world.say("run-2", "there");
    await told();
    expect(ids(store)).toEqual(["run-2"]);
  });

  it("asks of a card as it is dealt: what it was made from may go while it is made", async () => {
    world.say("k1", { gone: "gone" });
    store.deal(deskCard("late", "k1"));
    await told();
    expect(ids(store)).toEqual([]);
  });

  it("says why when the card is picked up", async () => {
    store.deal(shellCard("pty-1"));
    store.pickUp("pty-1");
    world.say("pty-1", { gone: "An agent is running in that terminal now" });
    await told();
    expect(store.snapshot()).toMatchObject({ cards: [], held: null });
    expect(said).toEqual(["An agent is running in that terminal now"]);
  });

  it("follows a thing only while the hand holds its card, and nothing once it stops", () => {
    store.deal(agentCard("run-1"));
    store.deal(textCardOf("a copy", stub("t")));
    expect(world.followers.size).toBe(1);
    store.remove("run-1");
    expect(world.followers.size).toBe(0);
    store.deal(agentCard("run-2"));
    stop();
    expect(world.followers.size).toBe(0);
  });

  it("goes on following when the window's sources are put up again", async () => {
    store.deal(agentCard("run-1"));
    const again = scripted();
    things.install([again.source]);
    expect(world.followers.size).toBe(0);
    again.say("run-1", { gone: "ended" });
    await told();
    expect(ids(store)).toEqual([]);
  });
});

describe("a card in the air", () => {
  const played: string[] = [];
  let world: ReturnType<typeof scripted>;
  let store: CardStore;
  let said: string[];
  let undo: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    played.length = 0;
    world = scripted();
    store = new CardStore(() => 0);
    said = [];
    const pane: CardTarget = {
      id: "pane",
      kind: "pane",
      layer: TARGET_LAYER.pane,
      rect: () => new DOMRect(0, 0, 400, 400),
      answer: () => ({ ok: true, label: "Paste into claude·2" }),
      play: async (card) => {
        played.push(card.id);
        return { ok: true, note: "" };
      },
    };
    undo = [
      cardThings.install([world.source]),
      followHand(store, cardThings, (words) => said.push(words)),
      cardTargets.register(pane),
    ];
  });
  afterEach(() => {
    resetCardDragForTest();
    for (const off of undo) off();
    vi.useRealTimers();
  });
  const carry = (card: Card): void => {
    store.deal(card);
    startCardDrag({
      card,
      source: "hand",
      pointerId: null,
      at: { x: 10, y: 10 },
      grab: { x: 0, y: 0 },
      home: () =>
        store.snapshot().cards.some((each) => each.id === card.id)
          ? { left: 0, top: 0, width: 120, height: 168 }
          : null,
    });
  };

  it("fades where it is when its thing goes, and the line says why", async () => {
    carry(agentCard("run-1"));
    world.say("run-1", { gone: "That agent has ended" });
    await told();
    expect(getCarriedCard()).toMatchObject({ phase: "home", home: null });
    expect(ids(store)).toEqual([]);
    expect(said).toEqual(["That agent has ended"]);
  });

  it("is asked of as it is let go: nothing is handed over that has just gone", async () => {
    carry(agentCard("run-1"));
    // gone, and nobody has heard of it yet
    vi.spyOn(world.source, "read").mockReturnValue({ gone: "That agent has ended" });
    expect(await endCardDrag(20, 20)).toBe("home");
    expect(played).toEqual([]);
    expect(ids(store)).toEqual([]);
    expect(said).toEqual(["That agent has ended"]);
  });

  it("plays as ever while its thing is there, or can't be told of", async () => {
    carry(agentCard("run-1"));
    world.say("run-1", "unsure");
    const letGo = endCardDrag(20, 20);
    await vi.runAllTimersAsync();
    expect(await letGo).toBe("played");
    expect(played).toEqual(["run-1"]);
    expect(ids(store)).toEqual(["run-1"]);
  });
});

describe("a chip in a message you are writing", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (root !== null) act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
  });
  const mount = (chip: CardChip): HTMLElement => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<ChatChipView chip={chip} />));
    return host.querySelector(".vf-chat-chip") as HTMLElement;
  };

  it("stays when its thing goes, faint, and says why", () => {
    const world = scripted();
    const undo = cardThings.install([world.source]);
    const chip = mount({ id: "c", kind: "card", card: agentCard("run-1"), text: "run-1" });
    expect(chip.hasAttribute("data-gone")).toBe(false);
    act(() => world.say("run-1", { gone: "That agent has ended" }));
    expect(chip.isConnected).toBe(true);
    expect(chip.hasAttribute("data-gone")).toBe(true);
    expect(chip.title).toBe("run-1: That agent has ended");
    undo();
  });

  it("is untouched when what it gives is a copy: a note's words stand without the note", () => {
    const world = scripted();
    const undo = cardThings.install([world.source]);
    const note: Card = {
      ...textCardOf("Ship it.", stub("n")),
      from: { docId: "board-1", keys: ["k1"] },
    };
    const chip = mount({ id: "c", kind: "card", card: note, text: "Ship it." });
    act(() => world.say("k1", { gone: "gone" }));
    expect(chip.hasAttribute("data-gone")).toBe(false);
    undo();
  });
});
