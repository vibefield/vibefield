import { type Destination, landing } from "../card-landing";
import type { Card, Face, SessionFace } from "../cards-model";
import { ABOUT_WORDS } from "../cards-words";

/**
 * WHAT THE INSPECT SAYS (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): one line under each mark's picture, and
 * its sentence for a reader. The line says what is handed over, or why nothing is, and never what the thing is doing: a
 * card is stateless, and its live picture says the rest. What dealing a face does is the landing table's (`landing`).
 * PURE.
 */

/** Where the inspect deals in its words: an agent's pane, which takes every face that can land somewhere. */
const AN_AGENTS_PANE: Destination = {
  at: "agent-pane",
  run: "",
  handle: "",
  agentLabel: "An agent",
  can: true,
};

const counted = (count: number, one: string): string =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : `${one}s`}`;

/** An address by its host, or as it is where it names none. */
function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** A live session by where it lives. */
function homeOf(face: SessionFace): string {
  switch (face.who) {
    case "agent":
      return `${face.handle} · its pane in Godview`;
    case "terminal":
      return "Its pane in Godview";
    case "spark":
      return "Its thread in Chat";
  }
}

/** What a face hands over, in one line. */
function handedOver(card: Card, face: Face): string {
  switch (face.type) {
    case "ref": {
      if (face.more !== undefined && face.more.length > 0)
        return `An agent works on each · ${counted(face.more.length + 1, "object")}`;
      const tools = card.object?.tools ?? 0;
      return tools === 0
        ? "An agent can look at it"
        : `An agent works on it · ${counted(tools, "tool")}`;
    }
    case "session":
      return homeOf(face);
    case "text": {
      // words over the press's budget are read from the object when the card is dealt
      const words =
        face.atPlay === undefined
          ? counted(Array.from(face.text).length, "character")
          : "Its words as they are when you deal it";
      return face.format === "markdown" ? `Markdown · ${words}` : words;
    }
    case "image":
      return ABOUT_WORDS.picture(face);
    case "file":
      return ABOUT_WORDS.file(face);
    case "link":
      return hostOf(face.url);
  }
}

export interface MarkWords {
  /** the line under its picture: what is handed over, or why it can land nowhere yet */
  readonly line: string;
  /** the whole of it for a reader: "Live. Hand over the live note. An agent works on it, 5 tools." */
  readonly said: string;
}

/** What a mark says. */
export function markWords(card: Card, face: Face): MarkWords {
  const lands = landing(face, AN_AGENTS_PANE);
  if (!lands.lands) return { line: lands.reason, said: `${face.label}. ${lands.reason}.` };
  const line = handedOver(card, face);
  const said = `${face.label}. ${lands.verb} ${lands.noun}. ${line.replaceAll(" · ", ", ")}.`;
  return { line, said };
}

/** What stands in a live picture's place where there is nothing to show, and the rest of the inspect's own words. */
export const INSPECT_WORDS = {
  /** after its maker's word: "Note Card" */
  card: "Card",
  /** the list of its marks, for a reader */
  marks: "How it can be dealt",
  /** on an object's still: the object itself is what is handed over */
  live: "Live",
  /** a card that names no floor session to watch */
  noPane: "It has no pane on this desktop to watch.",
  /** a session this window does not find, on this desktop or another: why is not known, so it is not said */
  notFound: "VibeField can't find its terminal. It may have ended.",
  /** the window's terminals could not be opened */
  cannotWatch: "VibeField can't show its terminal right now.",
  /** a still or a picture that does not load */
  noPicture: "Its picture is no longer kept.",
  sparks: "Reading your sparks…",
  noSpark: (name: string) => `${name} is not on this desktop any more.`,
  quiet: (name: string) => `${name} hasn't said anything yet.`,
} as const;
