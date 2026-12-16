/**
 * CF-6 — MAKE A CARD OF A LIVE SESSION (DESIGN.md §8 "Make a card, in Godview and in Chat"; `cards-sources.ts`
 * `dealSession`): the one deal a Godview pane and Chat's head share. A session's card is dealt from the thing's own box;
 * a second press, wherever that session's card stands in the hand, lifts it and deals nothing, and the card lifted learns
 * what is known of the session now (a spark's run once it has started, an agent's new title) and forgets nothing.
 */
import { describe, expect, it } from "vitest";
import { paneTextOf } from "../src/frame/cards/card-text";
import type { AgentSession, SparkSession, TerminalSession } from "../src/frame/cards/cards-model";
import { textCardOf } from "../src/frame/cards/cards-model";
import { dealCard, dealSession } from "../src/frame/cards/cards-sources";
import { CardStore } from "../src/frame/cards/cards-store";

const PANE = { left: 40, top: 60, width: 590, height: 640 } as const;
const GODVIEW = { view: "godview", place: "vibe-field", how: "copy" } as const;
const CHAT = { view: "assistant", place: "Vela", how: "copy" } as const;

const AGENT: AgentSession = {
  who: "agent",
  handle: "vibe-field",
  run: "run-1",
  terminal: "pty-1",
  agent: "claude",
  title: "Card stocks",
  project: "vibe-field",
  model: "opus",
  effort: "high",
};
const SHELL: TerminalSession = {
  who: "terminal",
  terminal: "pty-2",
  folder: "rosetta",
  desktop: "MacBook Pro",
  shell: "zsh",
};
const VELA: SparkSession = { who: "spark", spark: "sp-vela", name: "Vela", seed: 7, run: "run-v" };

describe("dealSession — Make a card of a live session (CF, 2026-12-16)", () => {
  it("deals the session's card from the thing's own box, one face, Live, named as it is", () => {
    const store = new CardStore(() => 1_000);
    expect(dealSession(AGENT, GODVIEW, PANE, store)).toBe("dealt");
    const [card] = store.snapshot().cards;
    expect(card).toMatchObject({
      title: "Card stocks",
      at: 1_000,
      origin: GODVIEW,
      faces: [{ id: "live", type: "session", label: "Live", who: "agent", run: "run-1" }],
    });
    expect(card?.faces).toHaveLength(1);
    expect(store.snapshot().arriving.get(card?.id ?? "")).toEqual(PANE);
    // no state is on it: what a session is, never what it is doing
    expect(Object.keys(card?.faces[0] ?? {}).sort()).toEqual(
      [
        "agent",
        "effort",
        "handle",
        "id",
        "label",
        "model",
        "project",
        "run",
        "terminal",
        "title",
        "type",
        "who",
      ].sort(),
    );
  });

  it("a second press lifts the card already held — wherever it stands in the hand — and deals nothing", () => {
    const store = new CardStore(() => 1_000);
    dealSession(AGENT, GODVIEW, PANE, store);
    const first = store.snapshot().cards[0]?.id;
    // other cards come after it: it is not the newest any more
    dealCard(textCardOf("Ship it.", { id: "t1", origin: GODVIEW, at: 0 }), null, store);
    dealSession(SHELL, GODVIEW, PANE, store);
    // the same run, renamed since: the same session's card
    expect(dealSession({ ...AGENT, title: "Renamed" }, GODVIEW, PANE, store)).toBe("held");
    expect(store.snapshot().cards.map((card) => card.id)).toEqual([
      first,
      "t1",
      store.snapshot().cards[2]?.id,
    ]);
    expect(store.snapshot().nudged?.id).toBe(first);
    expect(store.snapshot().arriving.size).toBe(3);
    // …and it learned its new name, in its own place, everything else it knew kept
    const [renamed] = store.snapshot().cards;
    expect(renamed).toMatchObject({ id: first, at: 1_000, origin: GODVIEW, title: "Renamed" });
    expect(renamed?.faces[0]).toEqual({
      id: "live",
      type: "session",
      label: "Live",
      ...AGENT,
      title: "Renamed",
    });
  });

  it("a spark's card made before it started learns its run at the next press, and hands that session over by name", () => {
    const store = new CardStore(() => 1_000);
    const { run: _started, ...unstarted } = VELA;
    expect(dealSession(unstarted, CHAT, null, store)).toBe("dealt");
    const [before] = store.snapshot().cards;
    expect(paneTextOf(before as NonNullable<typeof before>)).toBe("the spark Vela");
    dealCard(textCardOf("Ship it.", { id: "t1", origin: CHAT, at: 0 }), null, store);
    // started since: the same spark, held, and now it names its session
    expect(dealSession(VELA, CHAT, null, store)).toBe("held");
    const [after, words] = store.snapshot().cards;
    expect(after?.id).toBe(before?.id);
    expect(words?.id).toBe("t1");
    expect(after?.faces[0]).toMatchObject({ who: "spark", spark: "sp-vela", run: "run-v" });
    expect(paneTextOf(after as NonNullable<typeof after>)).toBe("the spark Vela (session run-v)");
    // a press that knows less forgets nothing: the run stays
    expect(dealSession(unstarted, CHAT, null, store)).toBe("held");
    expect(store.snapshot().cards[0]?.faces[0]).toMatchObject({ run: "run-v" });
    // and a press that knows nothing new changes nothing: the same card, the same object
    const still = store.snapshot().cards[0];
    dealSession(VELA, CHAT, null, store);
    expect(store.snapshot().cards[0]).toBe(still);
  });

  it("knows each of the three by what it is: an agent by its run, a terminal by its floor session, a spark by itself", () => {
    const store = new CardStore(() => 1_000);
    for (const session of [AGENT, SHELL, VELA])
      expect(dealSession(session, session === VELA ? CHAT : GODVIEW, null, store)).toBe("dealt");
    // another run of the same agent, another terminal, another spark: new cards
    expect(dealSession({ ...AGENT, run: "run-9" }, GODVIEW, null, store)).toBe("dealt");
    expect(dealSession({ ...SHELL, terminal: "pty-9" }, GODVIEW, null, store)).toBe("dealt");
    expect(dealSession({ ...VELA, spark: "sp-lyra", name: "Lyra" }, CHAT, null, store)).toBe(
      "dealt",
    );
    // a spark before it has started, and once it has: the same spark
    const { run: _started, ...unstarted } = VELA;
    expect(dealSession(unstarted, CHAT, null, store)).toBe("held");
    // the same shell, its folder changed since (cd): the same terminal
    expect(dealSession({ ...SHELL, folder: "vibe-field" }, GODVIEW, null, store)).toBe("held");
    expect(store.snapshot().cards).toHaveLength(6);
  });
});
