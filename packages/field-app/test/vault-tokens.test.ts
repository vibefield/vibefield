import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// THE VAULT'S COLOUR (DESIGN.md §2.6, 2026-12-19) and Settings → Storage's greys (§8 "Settings → Storage") —
// UI_SYSTEM's order: the doc's tables say each value by day and by night first, and tokens.css projects each by its
// name, the day's in `:root` and the night's in `.dark`. Either moving alone fails here.

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS = readFileSync(join(HERE, "../../design-kit/src/tokens.css"), "utf8");
const DESIGN = readFileSync(join(HERE, "../../../DESIGN.md"), "utf8");

function block(selector: string): string {
  const head = new RegExp(`(?:^|\\n)${selector.replace(/[.[\]]/gu, "\\$&")} \\{\\n`, "u").exec(
    TOKENS,
  );
  if (head === null) return "";
  const start = head.index + head[0].length;
  return TOKENS.slice(start, TOKENS.indexOf("\n}", start));
}
const declared = (css: string, name: string): string | undefined =>
  new RegExp(`(?:^|\\n)\\s*${name}:\\s*([^;]+);`, "u").exec(css)?.[1]?.trim();

/** The doc's rows for a token family: `| \`--name\` | \`day\` | \`night\` | where |`. */
function rows(prefix: string): [name: string, day: string, night: string][] {
  const found: [string, string, string][] = [];
  const row = new RegExp(
    `^\\| \`(${prefix}[a-z-]+)\` \\| \`([^\`]+)\` \\| \`([^\`]+)\` \\|`,
    "gmu",
  );
  for (const match of DESIGN.matchAll(row)) found.push([match[1]!, match[2]!, match[3]!]);
  return found;
}

describe("DESIGN.md §2.6 — the vault's one colour, projected by name", () => {
  it("says every vault token by day and by night, and tokens.css projects each", () => {
    const vault = rows("--vf-vault-");
    expect(vault.map(([name]) => name)).toEqual([
      "--vf-vault-fill",
      "--vf-vault-stroke",
      "--vf-vault-old-ground",
      "--vf-vault-old-hatch",
    ]);
    const root = block(":root");
    const dark = block(".dark");
    for (const [name, day, night] of vault) {
      expect(declared(root, name)?.toLowerCase(), name).toBe(day.toLowerCase());
      expect(declared(dark, name)?.toLowerCase(), name).toBe(night.toLowerCase());
    }
  });
});

describe('DESIGN.md §8 "Settings → Storage" — its greys and a tile\'s ink, projected by name', () => {
  it("says every storage token by day and by night, and tokens.css projects each", () => {
    const storage = rows("--vf-storage-");
    expect(storage.map(([name]) => name)).toEqual([
      "--vf-storage-prefs",
      "--vf-storage-cache-ground",
      "--vf-storage-cache-hatch",
      "--vf-storage-tile-ink",
    ]);
    const root = block(":root");
    const dark = block(".dark");
    for (const [name, day, night] of storage) {
      expect(declared(root, name)?.toLowerCase(), name).toBe(day.toLowerCase());
      expect(declared(dark, name)?.toLowerCase(), name).toBe(night.toLowerCase());
    }
  });
});
