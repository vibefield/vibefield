import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// THE PEGBOARD'S WOOD, PROJECTED BY NAME (track BD, BD-1, 2026-12-05; DESIGN.md §8 "The pegboard", its table "The
// wood's inks", and §6 "the drawer's" curve) — UI_SYSTEM's order: the doc says each value first, by day and by night,
// and tokens.css projects it by its name, `:root` the day's and `.dark` the night's. A value moved in one place alone
// fails here.

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS = readFileSync(join(HERE, "../../design-kit/src/tokens.css"), "utf8");
const DESIGN = readFileSync(join(HERE, "../../../DESIGN.md"), "utf8");

/** The declarations of one top-level rule of tokens.css, by its selector. */
function block(selector: string): string {
  const head = new RegExp(`(?:^|\\n)${selector.replace(/[.[\]]/gu, "\\$&")} \\{\\n`, "u").exec(
    TOKENS,
  );
  if (head === null) return "";
  const start = head.index + head[0].length;
  const end = TOKENS.indexOf("\n}", start);
  return TOKENS.slice(start, end);
}

/** One custom property's value in a block, or undefined where the block does not say it. */
const declared = (css: string, name: string): string | undefined =>
  new RegExp(`(?:^|\\n)\\s*${name}:\\s*([^;]+);`, "u").exec(css)?.[1]?.trim();

/** A hex as tokens.css writes it (lower case); any other value as it is. */
const asCss = (value: string): string => (value.startsWith("#") ? value.toLowerCase() : value);

/** The doc's table: each `--vf-board-*` row's day and night, in its own order. */
function docRows(): { name: string; day: string; night: string }[] {
  const rows: { name: string; day: string; night: string }[] = [];
  for (const m of DESIGN.matchAll(
    /^ {2}\| `(--vf-board-[a-z-]+)` \| `([^`]+)` \| `([^`]+)` \|/gmu,
  )) {
    const [, name, day, night] = m;
    if (name !== undefined && day !== undefined && night !== undefined)
      rows.push({ name, day: asCss(day), night: asCss(night) });
  }
  return rows;
}

describe("the pegboard's wood (DESIGN.md §8, BD-1)", () => {
  it("says every ink in the doc's own table, the chrome's carving and the catalog's stand-in", () => {
    expect(docRows().map((r) => r.name)).toEqual([
      "--vf-board-wood",
      "--vf-board-ink",
      "--vf-board-ink-half",
      "--vf-board-cut",
      "--vf-board-lip",
      "--vf-board-brass",
      "--vf-board-slot",
      "--vf-board-slot-lip",
      "--vf-board-slot-wall",
      "--vf-board-caret",
    ]);
  });

  it("projects each by its name, the day's in :root and the night's in .dark — a value the same in both said once", () => {
    const root = block(":root");
    const dark = block(".dark");
    for (const row of docRows()) {
      expect(declared(root, row.name), row.name).toBe(row.day);
      if (row.night === row.day) expect(declared(dark, row.name), row.name).toBeUndefined();
      else expect(declared(dark, row.name), row.name).toBe(row.night);
    }
  });

  it("is the board's in tokens.css alone: no other board token than the doc's", () => {
    const named = new Set(docRows().map((r) => r.name));
    for (const m of TOKENS.matchAll(/(--vf-board-[a-z-]+):/gu))
      expect(named.has(m[1] ?? "")).toBe(true);
  });
});

describe("the drawer's curve (DESIGN.md §6, BD-D5)", () => {
  it("is named in the doc with its reason, and projected by that name", () => {
    const prose = DESIGN.replace(/\s+/gu, " ");
    // a boolean, so a miss prints no whole canon
    expect(
      prose.includes(
        "One more curve, with its reason — **the drawer's** (track BD, BD-D5 (a); *added 2026-12-05*): `cubic-bezier(0.32, 0.72, 0, 1)`",
      ),
    ).toBe(true);
    expect(prose.includes("its token is `--vf-ease-drawer`")).toBe(true);
    expect(declared(block(":root"), "--vf-ease-drawer")).toBe("cubic-bezier(0.32, 0.72, 0, 1)");
  });
});
