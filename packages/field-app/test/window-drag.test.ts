// @vitest-environment node

/** What moves the window (SA-13, 2026-12-26).
 *
 * THE RULE. A layer that covers the whole window and stays in the page while it is closed says nothing of the window's
 * drag until it is open.
 *
 * WHY. Electron takes every visible box that has a say (`-webkit-app-region`) in the document's order, adds each `drag` to
 * the strip that moves the window and cuts each `no-drag` out of it. Neither `pointer-events: none` nor the z-index
 * matters to it (read from Electron 45's own log of a page with one strip and one such layer: nothing left to move the
 * window by). Four closed layers said `no-drag` over the whole window, so nothing moved it.
 *
 * WHEN IT IS RED. Give the rule its open state (`[data-open="true"]`), or put the layer in the page only while it is
 * open and name it below with who does that. */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ClassRule, classRules } from "./css-class-rules";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const sheets = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".css"))
  .sort();
const read = (path: string): string => readFileSync(join(SRC, path), "utf8");

/** In the page only while a file is open over the view. */
const ONLY_WHILE_OPEN = [".vf-file-layer"];

const covers = ({ declarations }: ClassRule): boolean =>
  declarations.get("inset") === "0" &&
  ["absolute", "fixed"].includes(declarations.get("position") ?? "");

describe("what moves the window", () => {
  it("no layer over the whole window says no-drag while it is closed", () => {
    const saying = sheets
      .flatMap((sheet) => classRules(sheet, read(sheet)))
      .filter((rule) => covers(rule) && rule.declarations.has("-webkit-app-region"));
    expect(saying.map(({ name }) => name)).toEqual(ONLY_WHILE_OPEN);
  });

  it("each of the four layers that stay in the page says it once it is open", () => {
    for (const [name, sheet] of [
      ["vf-peek", "frame/peek.css"],
      ["vf-plugins", "frame/plugins/plugins.css"],
      ["vf-dmap", "devices/devices.css"],
      ["vf-pegboard", "field/desk/pegboard/pegboard.css"],
    ] as const)
      expect(read(sheet), name).toContain(
        `.${name}[data-open="true"] {\n  -webkit-app-region: no-drag;\n}`,
      );
  });

  it("the maximized terminals' title bar, which comes after Apps and Search, leaves their place out of itself", () => {
    const said = (sheet: string, selector: string, property: string): string | undefined => {
      const [, body] = read(sheet).split(`\n${selector} {\n`);
      return body
        ?.slice(0, body.indexOf("\n}"))
        .match(new RegExp(`^  ${property}: ([^;]+);`, "m"))?.[1];
    };
    const maximized = '.vf-godview[data-godview-deck="maximized"]';
    const hole = (property: string) =>
      said("godview/godview.css", `${maximized} .vf-godview-deck-find-hole`, property);
    expect(
      said("godview/godview.css", `${maximized} .vf-godview-deck-lip`, "-webkit-app-region"),
    ).toBe("drag");
    expect(hole("-webkit-app-region")).toBe("no-drag");
    expect(hole("pointer-events")).toBe("none");
    // from Apps on, over the gap and all of Search
    expect(hole("left")).toBe(said("frame/package-circle.css", ".vf-package-circle", "left"));
    const search = said("frame/peek.css", ".vf-peek-find[data-bar]", "left");
    expect(search).toBe(
      `calc(${hole("left")} + ${said("frame/package-circle.css", ".vf-package-circle[data-bar]", "width")} + 4px)`,
    );
    expect(hole("width")).toBe(`${search?.replace(`${hole("left")} + `, "").slice(0, -1)} + 70px)`);
  });
});
