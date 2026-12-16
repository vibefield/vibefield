import type { ReactElement } from "react";
import { headOf } from "../card-fit";
import type { TextFace } from "../cards-model";

/** The most of its words a card ever sets: past this its lines are full. */
const WORDS_SHOWN = 800;

/** What a card of words prints: the words as they were copied; until they have been read from their object, what their
 * card was told of them. PURE. */
export function wordsOf(face: TextFace): string {
  const { show } = face;
  if (face.text !== "") return face.text;
  switch (show.as) {
    case "words":
      return [show.title, show.body].filter((part) => part !== "").join(show.bare ? "\n" : " ");
    case "msg":
      return show.words;
    case "term":
      return `${show.first}\n${show.rest}`;
  }
}

/** Words run together with no space, a path, a URL or an id, which fill their lines and break anywhere. */
const RUN = /^[\x21-\x7e]+$/u;

/** WORDS (DESIGN.md §8 "A card"): a paste, a copy, a message, and nothing else. The stylesheet sets how many lines fit and
 * ends the last in "…". */
export function Words({ words }: { readonly words: string }): ReactElement {
  const shown = headOf(words, WORDS_SHOWN).trim();
  return (
    <p className="vf-card-words" {...(RUN.test(shown) ? { "data-run": "" } : {})}>
      {shown}
    </p>
  );
}

/** A terminal's copy: the lines that fit, and the columns the last keeps where more follow. */
const CONSOLE = { lines: 13, columns: 24 } as const;

/** What a terminal's card prints of its copy: its lines as they stood, the last that fits ending in "…" where more
 * follow. PURE. */
export function consoleOf(text: string): string {
  const lines = text
    .replace(/\r\n?/gu, "\n")
    .replace(/^(?:[ \t]*\n)+|\s+$/gu, "")
    .split("\n");
  if (lines.length <= CONSOLE.lines) return lines.join("\n");
  const last = Array.from(lines[CONSOLE.lines - 1] ?? "").slice(0, CONSOLE.columns);
  return [...lines.slice(0, CONSOLE.lines - 1), `${last.join("").trimEnd()}…`].join("\n");
}

/** A TERMINAL'S COPY (DESIGN.md §8 "A card", words): in mono, each line from its first column, the long ones running off
 * the card's side. */
export function Console({ text }: { readonly text: string }): ReactElement {
  return <pre className="vf-card-console">{consoleOf(text)}</pre>;
}
