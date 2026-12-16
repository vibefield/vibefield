import type { ReactElement } from "react";
import { fileOnCard, headOf } from "../card-fit";
import type { FileFace } from "../cards-model";

/** What fills the card from its marks to its foot, and the most of a file that is read for it. */
const FILE_LINES = 20;
const FILE_SHOWN = 4000;
/** A comment's line, quieter than the code. */
const QUIET = /^\s*(\/\*\*|\*|\*\/|\/\/)/u;

/** Each line of `text` with where it starts in it (its key), at most `max`. PURE. */
function linesOf(
  text: string,
  max: number,
): ReadonlyArray<{ readonly at: number; readonly line: string }> {
  const out: Array<{ at: number; line: string }> = [];
  let at = 0;
  for (const line of text.split("\n")) {
    if (out.length >= max) break;
    out.push({ at, line });
    at += line.length + 1;
  }
  return out;
}

/** A FILE (DESIGN.md §8 "A card"): its name and its extension in the middle, and behind them its first lines, its look
 * and not its words, gone where the name stands and fading to the foot. A file that is not words is its name alone. */
export function FileCard({ face }: { readonly face: FileFace }): ReactElement {
  const name = fileOnCard(face.name.replace(/\s+/gu, " ").trim());
  const lines = face.lines === undefined ? "" : headOf(face.lines, FILE_SHOWN).trimEnd();
  return (
    <>
      {lines !== "" && (
        <div className="vf-card-lines">
          {linesOf(lines, FILE_LINES).map(({ at, line }) => (
            <div key={at} {...(QUIET.test(line) ? { "data-quiet": "" } : {})}>
              {line}
            </div>
          ))}
        </div>
      )}
      <p className="vf-card-file" style={{ fontSize: name.px }}>
        {name.stem}
        {name.ext !== "" && <span>{name.ext}</span>}
      </p>
    </>
  );
}
