import { GLYPHS } from "@vibefield/design-kit/glyphs";
import type { ReactElement } from "react";
import { nameOnCard } from "../card-fit";
import type { TerminalSession } from "../cards-model";
import { MiddleLine } from "./MiddleLine";
import { MIDDLE } from "./middle";

/** The kit's `terminal` glyph in its three parts, so its cursor can stand apart: the window, the prompt, the cursor. The
 * glyph's one path is the prompt, then the cursor. */
const WINDOW_PARTS = (() => {
  const drawn = GLYPHS.terminal;
  const strokes = drawn.kind === "instrument" ? drawn.strokes : [];
  const at = (tag: string) => strokes.find(([name]) => name === tag)?.[1];
  const [prompt = "", cursor = ""] = String(at("path")?.d ?? "").split(/(?=M)/u);
  return { frame: at("rect"), prompt, cursor };
})();

/** A PLAIN TERMINAL (DESIGN.md §8 "A card"): Godview's mark for a shell, its folder, the desktop it runs on and its
 * shell. The cursor is the press's where the card wears its print, laid in the film, so the face draws its own only
 * without one. Held, it blinks either way: the press's in the ground, the face's own in `card.css`. */
export function TerminalCard({ session }: { readonly session: TerminalSession }): ReactElement {
  const name = nameOnCard(session.folder);
  const { frame, prompt, cursor } = WINDOW_PARTS;
  return (
    <>
      <svg
        className="vf-card-terminal"
        style={{ left: MIDDLE.x - MIDDLE.terminal / 2, top: MIDDLE.mark - MIDDLE.terminal / 2 }}
        width={MIDDLE.terminal}
        height={MIDDLE.terminal}
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect {...frame} />
        <path d={prompt} />
        <path className="vf-card-cursor" d={cursor} />
      </svg>
      <MiddleLine as="name" baseline={MIDDLE.name} px={name.px}>
        {name.text}
      </MiddleLine>
      {session.desktop !== undefined && (
        <MiddleLine as="place" baseline={MIDDLE.place}>
          {session.desktop}
        </MiddleLine>
      )}
      {session.shell !== undefined && (
        <MiddleLine as="run" baseline={session.desktop === undefined ? MIDDLE.place : MIDDLE.run}>
          {session.shell}
        </MiddleLine>
      )}
    </>
  );
}
