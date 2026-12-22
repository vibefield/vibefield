// @vitest-environment node
/** THE PANE HEADER HOLDS STILL (DESIGN.md §6 M6) when the system asks for less motion, and when Godview's own switch is off.
 * A rule that stills something counts only if it wins: at equal weight the later one does, so each sheet ends with them. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HEADER = join(dirname(fileURLToPath(import.meta.url)), "../src/godview/pane-header");
const REDUCED = "@media (prefers-reduced-motion: reduce) {";

interface Rule {
  readonly selectors: readonly string[];
  readonly body: string;
}
/** `A :is(B, C)` is read as `A B` and `A C`. */
const rules = (css: string): Rule[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, prelude = "", body = ""]) => {
    const [, before = "", list = prelude] = /^([^,]*):is\(([\s\S]*)\)\s*$/u.exec(prelude) ?? [];
    return { selectors: list.split(",").map((one) => `${before}${one}`.trim()), body };
  });
const moves = ({ body }: Rule): boolean =>
  /(?:^|\s)(?:animation|transition):(?! none;)/u.test(body);
const stills = ({ body }: Rule): boolean =>
  body.includes("transition: none;") && body.includes("animation: none;");

/** Classes, attributes and pseudo-classes count ten, elements one. */
const weight = (selector: string): number =>
  10 * (selector.match(/[.[:][\w-]+/gu)?.length ?? 0) +
  (selector.match(/(?<=^|[\s>+~])[a-z]+/gu)?.length ?? 0);
const subject = (selector: string): string | undefined =>
  /^[.\w-]+/u.exec(selector.split(/[\s>+~]+/u).at(-1) ?? "")?.[0];

it("stills everything its sheets move, by a rule at least as strong", () => {
  let moved = 0;
  for (const sheet of readdirSync(HEADER).filter((file) => file.endsWith(".css"))) {
    const css = readFileSync(join(HEADER, sheet), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    const [own = "", end = ""] = css.split(REDUCED);
    const moving = rules(own)
      .filter(moves)
      .flatMap(({ selectors }) => selectors);
    const still = rules(end);
    expect(still.map(stills), sheet).toEqual(moving.length === 0 ? [] : [true, true]);
    for (const selector of moving)
      for (const { selectors } of still) {
        const strongest = Math.max(
          ...selectors.filter((one) => subject(one) === subject(selector)).map(weight),
        );
        expect(strongest, `${sheet}: ${selector}`).toBeGreaterThanOrEqual(weight(selector));
      }
    moved += moving.length;
  }
  expect(moved).toBeGreaterThan(9);
});

it("but not the half second that the place a card has just left stays its own: nothing is seen of it", () => {
  const css = readFileSync(join(HEADER, "pane-header.css"), "utf8");
  const [own = "", end = ""] = css.split(REDUCED);
  expect(own).toContain(".vf-header-was {\n  transition-delay: 500ms;");
  expect(end).not.toContain(".vf-header-was");
});
