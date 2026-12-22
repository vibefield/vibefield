import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// THE PANE HEADER'S COLOURS (PF-23, PF-24, 2026-12-22): UI_SYSTEM's order, so the doc says each value first and
// tokens.css keeps it by the doc's name; godview.css projects one per Godview mode and says no value of its own.

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (path: string): string => readFileSync(join(HERE, path), "utf8");
const DESIGN = read("../../../DESIGN.md");
const TOKENS = read("../../design-kit/src/tokens.css");
const GODVIEW = read("../src/godview/godview.css");
const HEADER = read("../src/godview/pane-header/pane-header.css");

const token = (name: string): string | undefined =>
  new RegExp(`\\n {2}${name}: ([^;]+);`, "u").exec(TOKENS)?.[1];
const mode = (name: "light" | "dark"): string =>
  new RegExp(`\\n\\.vf-godview\\.theme-${name},[^{]*\\{([^}]*)\\}`, "u").exec(GODVIEW)?.[1] ?? "";

describe("DESIGN.md §2.7 and §8: the pane header's colours, kept by the doc's names", () => {
  it("a context part's colour is the doc's own, in each Godview mode", () => {
    const rows = [
      ...DESIGN.matchAll(/`(--vf-godview-(?:light|dark)-part-[a-z]+)` `(#[\da-f]{6})`/gu),
    ];
    expect(rows).toHaveLength(10);
    for (const [, name = "", value] of rows) expect(token(name), name).toBe(value);
  });

  it("a level's colours are the doc's own, light then dark", () => {
    const table = DESIGN.slice(DESIGN.indexOf("| Level | Its name | Its track |"));
    const cells = [
      ...table
        .slice(0, table.indexOf("\n\n"))
        .matchAll(
          /`effort-([a-z-]+)` `(#[\da-f]{6})`, `(#[\da-f]{6})`(?: \| `…-fill` `(#[\da-f]{6})`, `(#[\da-f]{6})`)?/gu,
        ),
    ];
    expect(cells.length).toBeGreaterThanOrEqual(7);
    for (const [, level = "", light, dark, fillLight, fillDark] of cells) {
      expect(token(`--vf-godview-light-effort-${level}`), level).toBe(light);
      expect(token(`--vf-godview-dark-effort-${level}`), level).toBe(dark);
      if (fillLight === undefined) continue;
      expect(token(`--vf-godview-light-effort-${level}-fill`), level).toBe(fillLight);
      expect(token(`--vf-godview-dark-effort-${level}-fill`), level).toBe(fillDark);
    }
  });

  it("each Godview mode projects every one of them, and only by name", () => {
    const names = [...TOKENS.matchAll(/\n {2}--vf-godview-light-((?:part|effort)-[a-z-]+):/gu)].map(
      ([, name = ""]) => name,
    );
    expect(names.length).toBeGreaterThan(15);
    for (const which of ["light", "dark"] as const)
      for (const name of names)
        expect(mode(which), `${which} ${name}`).toContain(
          `\n  --vf-${name}: var(--vf-godview-${which}-${name});`,
        );
  });

  it("a row that is off keeps its words read (§2.4): its name takes t3, and no opacity lies over the row", () => {
    expect(HEADER).toMatch(
      /\.vf-header-row\[data-off\] > \.vf-header-name \{\s*color: var\(--vf-text-tertiary\);/u,
    );
    expect(HEADER).not.toMatch(/\.vf-header-row\[data-off\] \{/u);
  });
});
