import { describe, expect, it } from "vitest";
import { CARD_FIXTURES } from "../src/design-system/CardsPreview";
import { LANDING_WORDS, landing } from "../src/frame/cards/card-landing";
import { makerWord } from "../src/frame/cards/card-maker";
import {
  type Card,
  type Face,
  fileCardOf,
  pictureCardOf,
  sessionCardOf,
  textCardOf,
} from "../src/frame/cards/cards-model";
import { OUTSIDE_WORDS, TARGET_WORDS } from "../src/frame/cards/cards-words";
import { markWords } from "../src/frame/cards/inspect/inspect-words";

// WHAT THE INSPECT SAYS (CF-D4 (a); DESIGN.md §8 "Picking one up"): under each mark's picture, one line of what is handed
// over, never what the thing is doing; and the mark's sentence for a reader, in the landing table's own words.

const BASE = { id: "c", at: 0, origin: { view: "canvas", how: "copy" } } as const;
const by = (id: string): Card => {
  const card = CARD_FIXTURES.find((each) => each.id === id);
  if (card === undefined) throw new Error(`no fixture ${id}`);
  return card;
};
const said = (card: Card, index = 0) => markWords(card, card.faces[index] ?? card.faces[0]);

describe("what each mark says", () => {
  it("an object: an agent works on it, and with how many tools", () => {
    expect(said(by("fx-note"))).toEqual({
      line: "An agent works on it · 5 tools",
      said: "Live. Hand over the live note. An agent works on it, 5 tools.",
    });
    const one = { ...by("fx-note"), object: { ...by("fx-note").object, tools: 1 } } as Card;
    expect(said(one).line).toBe("An agent works on it · 1 tool");
    // a kind that gives an agent none is there to be seen
    expect(said(by("fx-phone")).line).toBe("An agent can look at it");
  });

  it("several objects: an agent works on each", () => {
    const live = by("fx-note").faces[0];
    const more = { ...live, more: ["vf:obj/b", "vf:obj/c"] } as Face;
    expect(markWords(by("fx-note"), more).line).toBe("An agent works on each · 3 objects");
  });

  it("words: how many characters, counted as a person counts them", () => {
    expect(said(by("fx-note"), 1)).toEqual({
      line: "48 characters",
      said: "Its words. Paste its words. 48 characters.",
    });
    expect(said(textCardOf("a".repeat(1204), BASE)).line).toBe("1,204 characters");
    expect(said(textCardOf("🂡", BASE)).line).toBe("1 character");
    const outline = { ...textCardOf("# One", BASE).faces[0], format: "markdown" } as Face;
    expect(markWords(by("fx-note"), outline).line).toBe("Markdown · 5 characters");
    // too long to take at the press: no count is known, so none is said
    const late = { ...textCardOf("", BASE).faces[0], atPlay: () => "later" } as Face;
    expect(markWords(by("fx-note"), late).line).toBe("Its words as they are when you deal it");
  });

  it("a picture: its kind, its pixels and its weight; a file: its facts, or its kind", () => {
    const bytes = new Blob([new Uint8Array(412_000)], { type: "image/png" });
    const picture = pictureCardOf({ title: "", width: 1440, height: 900, src: "", bytes }, BASE);
    expect(said(picture).line).toBe("PNG · 1440 × 900 · 412 KB");
    const file = fileCardOf({ name: "report.pdf", path: "/r.pdf", facts: "PDF · 2.4 MB" }, BASE);
    expect(said(file)).toEqual({
      line: "PDF · 2.4 MB",
      said: "File. Paste the file's path. PDF, 2.4 MB.",
    });
  });

  it("a live session: where it lives", () => {
    expect(said(by("fx-agent"))).toEqual({
      line: "claude·2 · its pane in Godview",
      said: "Live. Hand over the live session. claude·2, its pane in Godview.",
    });
    expect(said(by("fx-vela"))).toEqual({
      line: "Its thread in Chat",
      said: "Live. Hand over the live spark. Its thread in Chat.",
    });
  });
});

describe("a mark that can land nowhere yet", () => {
  it("says why, in the landing table's own words", () => {
    expect(said(by("fx-shell"))).toEqual({
      line: "An agent can't work in a terminal yet",
      said: "Live. An agent can't work in a terminal yet.",
    });
    expect(said(by("fx-shell")).line).toBe(LANDING_WORDS.noTerminalTools);
    expect(said(fileCardOf({ name: "page.html" }, BASE)).line).toBe(OUTSIDE_WORDS.fileNoPath);
    const bare = pictureCardOf({ title: "", width: 2, height: 2, src: "blob:x" }, BASE);
    expect(said(bare).line).toBe(TARGET_WORDS.pictureNoFile);
  });

  it("is a mark no other place takes either: what an agent's pane refuses, the desk and a chat refuse", () => {
    const pane = { at: "agent-pane", run: "", handle: "", agentLabel: "", can: true } as const;
    const bare = [
      by("fx-shell"),
      fileCardOf({ name: "page.html" }, BASE),
      pictureCardOf({ title: "", width: 2, height: 2, src: "blob:x" }, BASE),
    ];
    for (const card of [...CARD_FIXTURES, ...bare])
      for (const face of card.faces) {
        if (landing(face, pane).lands) continue;
        expect(landing(face, { at: "desk" }).lands, card.id).toBe(false);
        expect(landing(face, { at: "chat", spark: "s", handle: "Vela" }).lands, card.id).toBe(
          false,
        );
      }
  });
});

describe("a card keeps no state, and neither do its words", () => {
  it("says the same line whatever the session is called or does: nothing but what its card holds", () => {
    const idle = sessionCardOf({ who: "agent", handle: "codex·1", run: "run-1" }, BASE);
    expect(said(idle).line).toBe("codex·1 · its pane in Godview");
    for (const card of CARD_FIXTURES)
      for (const face of card.faces)
        expect(markWords(card, face).line).not.toMatch(/working|idle|running|asleep|needs/iu);
  });

  it("names the maker on the right in one word or its kind's own", () => {
    expect(
      ["fx-note", "fx-agent", "fx-shell", "fx-vela", "fx-file"].map((id) => makerWord(by(id))),
    ).toEqual(["Note", "Agent", "Terminal", "Spark", "File"]);
  });
});
