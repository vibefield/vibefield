// THE KEYS A KIND PRINTS, AS THIS PLATFORM SPELLS THEM (2026-12-16; DESIGN.md §8 "The selection bar" — Keyboard). A kind declares
// the key that does the same as its act in the Mac's glyphs ("⇧⌘X", "⌘⌫"), once, with its type; the bar says it
// the platform's way, as the desk's own keys are said. Only what is made wholly of those glyphs and a key is read: anything else
// ("1", "E", "Esc", "T then T") is printed as it came. Pure.

/** The modifiers' glyphs, in the order the other platforms say them: Ctrl, Alt, Shift. */
const MODS: readonly (readonly [glyph: string, word: string])[] = [
  ["⌘", "Ctrl"],
  ["⌃", "Ctrl"],
  ["⌥", "Alt"],
  ["⇧", "Shift"],
];

/** The keys the Mac draws. */
const NAMED: Readonly<Record<string, string>> = {
  "⌫": "Backspace",
  "⌦": "Delete",
  "⇥": "Tab",
  "↩": "Enter",
  "⏎": "Enter",
  "⎋": "Esc",
};

const isMod = (c: string): boolean => MODS.some(([glyph]) => glyph === c);

/** A kind's printed key on this platform. */
export function spellKey(hint: string, platform: "mac" | "other"): string {
  if (platform === "mac") return hint;
  const chars = [...hint];
  const at = chars.findIndex((c) => !isMod(c));
  const mods = at < 0 ? chars : chars.slice(0, at);
  const key = at < 0 ? "" : chars.slice(at).join("");
  const named = NAMED[key];
  if (key === "" || (mods.length === 0 && named === undefined)) return hint;
  const words = [
    ...new Set(MODS.filter(([glyph]) => mods.includes(glyph)).map(([, word]) => word)),
  ];
  return [...words, named ?? key].join("+");
}
