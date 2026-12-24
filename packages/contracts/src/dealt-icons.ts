import { z } from "zod";
import { DEALT_ICON } from "./registries";

// ── AP-2 — the dealt icons (2026-12-03; AP-D2 (a) of Apps and Pages, the picture and its glyph; AP-D3 (a), dealt apart
// from its neighbours) ──
//
// A thing is dealt ONE picture: one of the deck's seven patterns in one of its 28 palettes, the Mark Lab's own shader
// and colours (196 pictures). The deal is the person's, kept once per thing in the synced settings document
// (SETTINGS_DOC_SECTIONS.DEALT_ICONS, keyed by its `AppTarget`), so it is the same picture on every Mac and on the
// phone, for good. *Amended 2026-12-04 (the lead's ruling 1, R1 and R3):* an APP (a row of the `artifact.*` doors,
// `ArtifactView`: a live server, a served folder, a published app) wears its icon on every shelf; it is dealt when its
// origin desktop first sees it, and that desktop draws the picture (Electron main, `shell.icons.draw`) and serves it
// under the app's own listener, beside its preview. A PAGE (a row of `index.apps.*`, `IndexApp`) wears its preview as
// a card and never an icon on a shelf; it is dealt only when it first needs one, when it is installed as a Mac app
// (`artifact.icon.deal`), and nothing serves its picture. A thing whose maker named an icon word also wears that
// word's glyph on a pool of its own picture. *Amended 2026-12-04 (rosetta 0.1.13, RO-41):* rosetta keeps the publish's
// icon word, so a PAGE whose word names a §13 glyph wears it (`dealtIconGlyphOf`); a published APP's publish names no
// word, so an app is its picture alone.
// *Amended 2026-12-04 (the person's ruling of that day: an app and a page are two different things; AP-7a):* only an
// APP is dealt. It is dealt at its publish (`dealApp`, fieldd's dealt-icon service; a live server or a served folder
// when it is made, and an app made before then at its desktop's next start), and its glyph is the word its own publish
// names (`AppIconWord`, kept on the app's record). A PAGE is never dealt and wears no glyph: `artifact.icon.deal`
// refuses it (DEALT_ICON.REASON_PAGE), no page row carries an icon, and nothing reads rosetta's `publication.icon`.
// The settings section is read by app keys alone; a page's key an older build wrote is left where it is.

/** The deck's patterns, in the deck's order (the order is the dealer's and its baked tables'): the lab's five looks
 * with the loop lifted, then the first drawing's two, Warp (after Wormhole) and Contour (after Equipotential). */
export const DEALT_ICON_PATTERNS = [
  "mobius",
  "night",
  "equipotential",
  "print",
  "wormhole",
  "warp",
  "contour",
] as const;
export const DealtIconPattern = z.enum(DEALT_ICON_PATTERNS);
export type DealtIconPattern = z.infer<typeof DealtIconPattern>;

/** The Mark Lab's 28 palettes, in its order. */
export const DEALT_ICON_PALETTES = [
  "prism",
  "velvet",
  "orphic",
  "rouge",
  "oxblood",
  "lacquer",
  "enamel",
  "ultramarine",
  "afterglow",
  "champagne",
  "malachite",
  "pearl",
  "obsidian",
  "accretion",
  "neptune",
  "comet",
  "redshift",
  "saturn-blue",
  "fiery-warm",
  "ocean-teal",
  "neon-tunnel",
  "cosmic-vortex",
  "nebula-flow",
  "crimson-supernova",
  "golden-rings",
  "solar-flare",
  "emerald-ripple",
  "plasma-arc",
] as const;
export const DealtIconPalette = z.enum(DEALT_ICON_PALETTES);
export type DealtIconPalette = z.infer<typeof DealtIconPalette>;

/** A glyph's name in the chrome's icon law (DESIGN.md §13; the design kit's `GLYPH_NAMES`): lowercase words joined by
 * `-`, at most 32. The contract checks the spelling only, so a name a reader's kit does not hold costs the glyph,
 * never the icon: a picture that names one is drawn with it, or not drawn at all. */
export const DealtIconGlyph = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "a glyph's name (DESIGN.md §13)");
export type DealtIconGlyph = z.infer<typeof DealtIconGlyph>;

/** AP-2 (2026-12-04) — DESIGN.md §13's glyphs by name, in the design kit's order: what a dealt icon's glyph may name.
 * The kit's `GLYPH_NAMES` is the authority (field-app's dealt-icon test holds this list equal to it), so a glyph the
 * kit adds reds that test until it is named here too. */
export const DEALT_ICON_GLYPHS = [
  "plus",
  "close",
  "check",
  "search",
  "pencil",
  "undo",
  "reset",
  "outward",
  "link",
  "return",
  "backspace",
  "ellipsis",
  "start",
  "resume",
  "jump",
  "duplicate",
  "tape",
  "lift",
  "lock",
  "open",
  "download",
  "wipe",
  "front",
  "behind",
  "tidy",
  "muted",
  "laptop",
  "desktop",
  "tablet",
  "phone",
  "size",
  "trash",
  "pen",
  "eraser",
  "today",
  "strike",
  "underline",
  "clear-marks",
  "highlighter",
  "minimize",
  "maximize",
  "restore",
  "chevron",
  "arrow",
  "gear",
  "person",
  "sliders",
  "canvas",
  "agents",
  "profiles",
  "plugin",
  "mesh",
  "terminal",
  "pulse",
  "code",
  "sun",
  "moon",
  "clipboard",
  "package",
  "capture",
  "session",
  "history",
  "sidepanel",
  "bug",
  "globe",
  "folder",
  "keyboard",
  "mic",
  "scantext",
  "snippets",
  "prompt",
  "sound",
  "type-text",
  "type-image",
  "type-ref",
  "message",
  "key",
  "question",
  "exclaim",
  "flame",
  "missing",
  "importing",
  "document",
  "layers",
  "sparkle",
  "star",
  "pin",
] as const;

const GLYPH_BY_NAME: ReadonlySet<string> = new Set(DEALT_ICON_GLYPHS);

/** AP-2 (2026-12-04; AP-D2 (a), the picture and its glyph) — the glyph a maker's icon word names (since AP-7a an
 * APP's, `AppIconWord`): the word lower-cased, its runs of spaces each one `-` ("type text" is `type-text`), when §13
 * holds a glyph of exactly that name (`DEALT_ICON_GLYPHS`). Any other word names none, and the icon is its picture
 * alone: nothing maps one word to another glyph ("chart", "calendar" and "map" name none today). */
export function dealtIconGlyphOf(word: string | undefined): DealtIconGlyph | undefined {
  if (word === undefined) return undefined;
  const name = word.trim().toLowerCase().split(/ +/).join("-");
  return GLYPH_BY_NAME.has(name) ? name : undefined;
}

/** AP-7a (2026-12-04; the person's ruling of that day: the app gets its icon during the publish) — the icon word an
 * APP's own publish names, as the app's record keeps it: trimmed, lower-cased, at most DEALT_ICON.WORD_CHARS of ASCII
 * letters, digits, hyphens and inner spaces ("code", "type text"). The rule is rosetta's own for the word its library
 * keeps (`icon_word`, 0.1.13), so a maker's word reads one way wherever it is named. It names nothing by itself: the
 * glyph is `dealtIconGlyphOf(word)`. */
export const AppIconWord = z
  .string()
  .min(1)
  .max(DEALT_ICON.WORD_CHARS)
  .regex(
    /^[a-z0-9-](?:[a-z0-9 -]*[a-z0-9-])?$/,
    "an icon word: lower-case letters, digits, hyphens, spaces",
  );
export type AppIconWord = z.infer<typeof AppIconWord>;

/** The rule over whatever a publish was handed: trimmed; refused when empty or holding anything but ASCII letters,
 * digits, a hyphen or a space; clipped to DEALT_ICON.WORD_CHARS and trimmed again at its end; lower-cased. Anything
 * else (not a string, null, absent, a word the rule refuses) is no word. A kept word comes out as it was kept. */
export function appIconWord(raw: unknown): AppIconWord | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw.trim();
  if (text === "" || !/^[A-Za-z0-9 -]+$/.test(text)) return undefined;
  const clipped = text.slice(0, DEALT_ICON.WORD_CHARS).trimEnd();
  return clipped === "" ? undefined : clipped.toLowerCase();
}

/** A thing's dealt icon, on its row: an app's (`ArtifactCatalogEntry.icon`, so `ArtifactView.icon`), set by its origin
 * desktop. *Amended 2026-12-04 (AP-7a):* an APP's alone; no page row carries one (`IndexApp.icon` is gone).
 *  - pattern, palette: the deal. The same on every Mac and on the phone, for good.
 *  - glyph: the maker's icon word as a §13 glyph (AP-D2 (a); `dealtIconGlyphOf`). *Amended 2026-12-04 (AP-7a):* the
 *    word its own publish named (`AppIconWord`); absent for a word §13 does not hold, and for an app whose publish
 *    named none. When present, the served picture already wears it on its pool: a reader draws nothing more.
 *  - servedBy: its origin desktop, once the picture stands at every size of DEALT_ICON.SIZES under the app's own
 *    listener (`artifactDealtIconUrl`). Absent: dealt, not drawn yet.
 * An app draws today's icon (the fallback squircle, DESIGN.md §2.9's exception) until its picture is served: never a
 * blank. A field this build cannot read costs the field; a pattern or palette it cannot read costs the icon (the
 * row's `.catch`). */
export const DealtIcon = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    glyph: DealtIconGlyph.optional().catch(undefined),
    servedBy: z.string().min(1).max(256).optional().catch(undefined),
  })
  .passthrough();
export type DealtIcon = z.infer<typeof DealtIcon>;

/** What a picture is drawn from: the deal and its glyph (never who serves it). */
export const DealtIconFace = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    glyph: DealtIconGlyph.optional(),
  })
  .passthrough();
export type DealtIconFace = z.infer<typeof DealtIconFace>;

/** One served size (DEALT_ICON.SIZES), and one size of the Mac icon file's drawings (DEALT_ICON.MAC_SIZES). */
export type DealtIconSize = (typeof DEALT_ICON.SIZES)[number];
export type DealtIconMacSize = (typeof DEALT_ICON.MAC_SIZES)[number];

/** A picture's folder name: `<pattern>.<palette>`, and `.<glyph>` when it wears one. Every part is `[a-z0-9-]`, so it
 * is one path segment and never a traversal. */
export function dealtIconVariant(
  face: Pick<DealtIconFace, "pattern" | "palette" | "glyph">,
): string {
  const base = `${face.pattern}.${face.palette}`;
  return face.glyph === undefined ? base : `${base}.${face.glyph}`;
}

/** The smallest served size at or above `pixels` (what the reader shows, in device pixels), else the largest. */
export function dealtIconSizeFor(pixels: number): DealtIconSize {
  for (const size of DEALT_ICON.SIZES) if (size >= pixels) return size;
  return DEALT_ICON.SIZES[DEALT_ICON.SIZES.length - 1] as DealtIconSize;
}

/** A picture's path under the folder that serves it: `icons/v<ENGINE>/<variant>/<px>.png`. The engine is in the
 * path, so the bytes at an address never change and a reader may cache by the address alone. Undefined for a size
 * that is not served. An app's address is `artifactDealtIconUrl` (artifacts.ts). */
export function dealtIconPath(
  face: Pick<DealtIconFace, "pattern" | "palette" | "glyph">,
  px: DealtIconSize,
): string | undefined {
  if (!(DEALT_ICON.SIZES as readonly number[]).includes(px)) return undefined;
  return `${DEALT_ICON.DIR}/v${DEALT_ICON.ENGINE}/${dealtIconVariant(face)}/${px}.png`;
}

/** One thing's deal as the settings document keeps it (SETTINGS_DOC_SECTIONS.DEALT_ICONS, keyed by the sha256 of its
 * `AppTarget`'s key, `appTargetKey`): the pattern, the palette, and `at`, the dealer's clock in epoch ms (the order of
 * the "last dealt", never a merge rule). One register per thing: two Macs that deal one thing at once each write the
 * key, and the document keeps ONE of the two values, the same one on every Mac (Loro's order, never the clock). A
 * value this build cannot read is no deal: the thing is dealt again by the next writer that sees it. */
export const DealtIconDeal = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    at: z.number().int().nonnegative(),
  })
  .passthrough();
export type DealtIconDeal = z.infer<typeof DealtIconDeal>;

/** `shell.icons.draw` (internal; only fieldd's dealt-icon service dispatches it): draw one picture at every size of
 * one set and write it under LAYOUT.ARTIFACT_DEALT_ICONS_DIR. No bytes ride the call (EL2): the answer says the files
 * are there, and fieldd links the served set into the app's own preview folder, where its listener serves it.
 *  - face: what to draw.
 *  - set: `served` (DEALT_ICON.SIZES, the iOS squircle in the picture's own alpha) or `mac` (DEALT_ICON.MAC_SIZES, on
 *    the Mac's own icon grid; IN-1). */
export const DEALT_ICON_SETS = ["served", "mac"] as const;
export const ShellIconsDrawParams = z
  .object({
    face: DealtIconFace,
    set: z.enum(DEALT_ICON_SETS),
  })
  .passthrough();
export type ShellIconsDrawParams = z.infer<typeof ShellIconsDrawParams>;

/** What `shell.icons.draw` answers once every file of the set is written: how many, and the engine they were drawn
 * by (DEALT_ICON.ENGINE; a shell on another engine wrote them under its own path). */
export const ShellIconsDrawResult = z
  .object({
    drawn: z.literal(true),
    files: z.number().int().positive(),
    engine: z.number().int().positive(),
  })
  .passthrough();
export type ShellIconsDrawResult = z.infer<typeof ShellIconsDrawResult>;
