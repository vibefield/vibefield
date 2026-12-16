import { INK_TOOLS, type ObjectContribution } from "@vibefield/contracts";
import { COMMENT_PAD_TYPE, PAD_ACCENTS, PAD_PENS, PAD_SIZE } from "./ids";
import { COMMENT_PAD_PALETTE } from "./theme";

/**
 * THE COMMENT PAD, for the manifest (DK-8, DK-D14) — VibeField's first own object kind, built as a plugin kind exactly as a
 * third party builds one (the example clock's shape, the template's): a durable pad of comments on the desk — the
 * comments SEAM, not a comments system (design-005 §9's fence stands: no threads, no authors, no resolution;
 * a pad holds lines of text, written in the desk's hand).
 *
 * This row is the pad's DURABLE half: its writing in ONE conflict group, `ink` — `text` (its lines, the
 * comments), `seeds` (each glyph's own hand, so a reload re-draws the same hand) and `marks` (each glyph's pen,
 * highlighter, strike and underline — IK, 2026-11-25) — one cell written in one transaction, so a text never pairs
 * with another writer's seeds or marks; its pen (the host's ink, by name), its accent
 * (DESIGN.md §2.6 — the binding strip and the rules' tint) and its `seed` (the hand of a glyph with no stored
 * seed); its size; its interaction (movable, selectable, snapping both ways, never resized); what it PROVIDES —
 * it lies on the desk (`desk.object`) and goes into a mini mat (`desk.containable`, where its chip is its paper
 * with its writing greeked). It has no tray entry since the first launch's lineup (2026-11-09): the selection
 * bar's Comment is its door. The code half is the export `binding.kind` names (object.ts). The
 * imports here stay pure (ids and colours) so emitting the pack's manifest needs no bundle.
 */
export const commentPadRow: ObjectContribution = {
  type: COMMENT_PAD_TYPE,
  title: "Comment pad",
  description: "Your comments on something, one to a line.",
  arrives: "Select anything on the desk and press Comment.",
  schemaVersion: 1,
  size: { w: PAD_SIZE.w, h: PAD_SIZE.h },
  interaction: { selectable: true, movable: true, resizable: false, snap: "both" },
  // the SDK's DESK_OBJECT and CONTAINABLE (test/manifest.test.ts holds them equal): it lies on the desk and
  // goes into a mini mat by what it provides, never by a list that names it (K8a)
  provides: [COMMENT_PAD_TYPE, "desk.object", "desk.containable"],
  props: {
    text: { kind: "string", default: "", maxLength: 20000 },
    seeds: { kind: "string", default: "", maxLength: 200000 },
    // IK, 2026-11-25: each glyph's MARK (its pen, a highlighter under it, a line through it, one under it — the kit's ink
    // value, its runs `count:mark` in base 36 with the unmarked tail dropped): "" is unmarked, so a pad stored before
    // the marks reads unmarked, its cell filled with the default as it projects (no migration: the field is additive)
    marks: { kind: "string", default: "", maxLength: 200000 },
    pen: { kind: "enum", options: [...PAD_PENS], default: "ball" },
    accent: { kind: "enum", options: [...PAD_ACCENTS], default: "indigo" },
    seed: { kind: "number", default: 0 },
  },
  groups: { ink: ["text", "seeds", "marks"] },
  // what an agent can do with a pad (OB-2): one of this kind's two witnesses for a plugin's agent half
  agent: {
    summary: "A pad of comments, one to a line.",
    says: "Your agents can read your comments and add their own.",
    concurrency: "many",
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "text", id: "words", label: "Its words", format: "plain" },
    ],
    guide: "./assets/comment-pad/guide.md",
    tools: [
      {
        name: "read_text",
        readOnly: true,
        description: "Read every comment on this pad, one to a line.",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
        },
      },
      {
        name: "add_comment",
        readOnly: false,
        description:
          "Add one comment at the foot of this pad, on a line of its own. The user can undo it.",
        input: {
          type: "object",
          properties: { text: { type: "string", minLength: 1, maxLength: 2000 } },
          required: ["text"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { comments: { type: "integer", minimum: 1 } },
          required: ["comments"],
        },
      },
      // IK (2026-11-25): the three every written kind shares (contracts' ink-tools.ts)
      ...INK_TOOLS,
    ],
  },
  // OB-D16 (2026-11-25): the likeness Godview's pane wears while an agent holds one, in its accent (its art ships in assets/)
  sticker: {
    art: "./assets/comment-pad/sticker.svg",
    radius: 3,
    paint: [
      {
        prop: "accent",
        slot: "--accent",
        values: Object.fromEntries(
          Object.entries(COMMENT_PAD_PALETTE.accents).map(([name, token]) => [
            name,
            token.css,
          ]),
        ),
        fallback: COMMENT_PAD_PALETTE.accents.indigo.css,
      },
    ],
  },
  // CF (2026-12-16; DESIGN.md §5 "The stock book"): its card is printed on ivory, the book's stock nearest its own paper (the
  // desk's notebook ivory, theme.ts), so its card is the colour of the pad
  card: { stock: "ivory" },
  binding: { kind: "commentPad" },
};
