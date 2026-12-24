// @vitest-environment happy-dom

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FieldGlyph,
  GLYPH_META,
  GLYPH_NAMES,
  GLYPHS,
  glyphSvg,
  HOP_BADGE,
} from "@vibefield/design-kit/glyphs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

// DESIGN.md §13 — the chrome's glyph set. What a review cannot catch by eye
// is pinned here: one box, one paint, one drawing per meaning, and the rule
// that an icon in product code is a FieldGlyph and never an inline <svg>.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = join(PACKAGE_ROOT, "..", "..");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

async function draw(props: Parameters<typeof FieldGlyph>[0]): Promise<SVGSVGElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(FieldGlyph, props)));
  return container.firstElementChild as SVGSVGElement;
}

const COLOUR_LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(|\b(?:black|white|red|blue)\b/i;

describe("the glyph set", () => {
  it("has every name drawn, in one box, in currentColor and nothing else", () => {
    // SD-2 (DESIGN.md §13): `sound`, Settings → Sound's rail, was the 65th; CS-D10 A's three made 68; IK's three — the
    // words bar's marks — made 71; round two's `highlighter`, the Highlight act's, 72; SG-D1 A's `session` came and
    // `panes` retired (2026-12-01), 72 still; IN-2's `star`, Favorites (Keep renamed, 2026-12-03), 73; the object menus' thirteen
    // (2026-12-16: the tape drawn as tape, so the padlock is `lock`; Open, Download, Wipe, front, behind, tidy, muted, the four
    // screens and a size typed), 86; SA-7's `pin`, a spark kept at the head's right end (2026-12-24), 87
    expect(GLYPH_NAMES.length).toBe(87);
    expect(GLYPHS.pin.kind).toBe("instrument");
    expect(GLYPH_META.lock.label).toBe("Lock");
    expect(GLYPHS.star.kind).toBe("instrument");
    expect(GLYPH_NAMES).toContain("session");
    expect(GLYPH_NAMES).not.toContain("panes");
    expect(GLYPH_NAMES).toContain("sound");
    expect(GLYPHS.sound.kind).toBe("instrument");
    for (const name of ["type-text", "type-image", "type-ref"] as const) {
      expect(GLYPH_NAMES).toContain(name);
      expect(GLYPHS[name].kind, name).toBe("instrument");
      expect(GLYPH_META[name].group, name).toBe("objects");
    }
    // IK (§13 "The words bar's three"): Strike, Underline and Clear, actions drawn to the Instrument law; Back is the
    // chevron turned 180, so `back` is no drawing of its own
    for (const name of ["strike", "underline", "clear-marks", "highlighter"] as const) {
      expect(GLYPH_NAMES).toContain(name);
      expect(GLYPHS[name].kind, name).toBe("instrument");
      expect(GLYPH_META[name].group, name).toBe("actions");
    }
    expect(GLYPH_NAMES).not.toContain("back");
    expect([
      GLYPH_META.strike.label,
      GLYPH_META.underline.label,
      GLYPH_META["clear-marks"].label,
      GLYPH_META.highlighter.label,
    ]).toEqual(["Strike", "Underline", "Clear marks", "Highlighter"]);
    // `document` left Studio only with them: it says a card's file
    expect(GLYPH_META.document.group).toBe("objects");
    for (const name of GLYPH_NAMES) {
      const svg = glyphSvg(name);
      expect(svg, name).toMatch(
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/,
      );
      expect(svg, name).not.toMatch(COLOUR_LITERAL);
      expect(svg, name).not.toMatch(
        /<(?:mask|filter|linearGradient|radialGradient|image|clipPath)/,
      );
      expect(GLYPH_META[name].label.length, name).toBeGreaterThan(0);
    }
  });

  // SG-D1 A (2026-12-01; §13 "The session family"): `session` is the Session Glyphs' root, the window `start`, `resume`
  // and `jump` open for their verb, holding in its open corner the agent's solid body.
  it("draws `session` as the window the session acts open, holding the agent's body (SG-D1 A)", () => {
    const { session, start, resume } = GLYPHS;
    if (
      session.kind !== "instrument" ||
      start.kind !== "instrument" ||
      resume.kind !== "instrument"
    ) {
      throw new Error("the Session Glyphs are Instrument drawings");
    }
    const window =
      "M11.5 19H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3.5M7 9.5l3 2.5-3 2.5";
    expect(session.strokes).toEqual([["path", { d: window }]]);
    expect(start.strokes[0]?.[1].d?.startsWith(window)).toBe(true);
    expect(resume.strokes[0]?.[1].d?.startsWith(window)).toBe(true);
    expect(session.fills).toEqual([["circle", { cx: "18", cy: "18", r: "3.25" }]]);
    expect(GLYPH_META.session).toMatchObject({ label: "Session", group: "objects" });
  });

  // JC-D1 (c), picked 2026-12-04 (§13, the hop badge): a place's glyph worn as the jump to it. History's foot wears it on
  // Godview's `session` (HB-D2 (a), 2026-12-17).
  it("wears the hop badge: the place's glyph at 0.78 still at one 2-unit stroke, and a disc with its arrow knocked out as one evenodd path, no mask", async () => {
    expect(HOP_BADGE.transform).toBe("translate(0 4.2) scale(0.78)");
    expect(HOP_BADGE.stroke * 0.78).toBeCloseTo(2, 3);
    const svg = glyphSvg("session", { badge: "hop" });
    expect(svg).toContain('<g transform="translate(0 4.2) scale(0.78)">');
    expect(svg).toContain('stroke-width="2.564"');
    expect(svg).toContain(`<path fill="currentColor" fill-rule="evenodd" d="${HOP_BADGE.d}"/>`);
    expect(svg).not.toMatch(/<(?:mask|filter|linearGradient|radialGradient|image|clipPath)/);
    expect(svg).not.toMatch(COLOUR_LITERAL);
    // the badge's one path: the disc (r 5.5 at 18.3, 6, inside the box), then the arrow's outline, every corner of which
    // stands inside the disc with the stroke's half-width to spare, so evenodd knocks it out whole
    const [disc, arrow] = HOP_BADGE.d.split("Z").filter((part) => part.length > 0);
    expect(disc).toBe("M12.8 6a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0");
    const corners = [...(arrow ?? "").matchAll(/(\d+\.?\d*) (\d+\.?\d*)(?=[A-Z]|$)/gu)].map(
      (at) => [Number(at[1]), Number(at[2])] as const,
    );
    expect(corners.length).toBeGreaterThanOrEqual(8);
    for (const [x, y] of corners) expect(Math.hypot(x - 18.3, y - 6) + 0.85).toBeLessThan(5.5);
    // the place's glyph opens where the disc sits, as its window opens where its dot sits: a host's ink may be
    // translucent (the text inks are), so no mark lies over another. `session`'s window ends its top at 12.5, and the
    // disc, drawn at the set's own scale, keeps from that end the air the whole glyph's window keeps from its dot.
    const opened = HOP_BADGE.bodies.session.strokes[0][1].d;
    expect(opened).toBe("M11.5 19H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h6.5M7 9.5l3 2.5-3 2.5");
    expect(svg).toContain(`d="${opened}"`);
    const whole = GLYPHS.session;
    if (whole.kind !== "instrument") throw new Error("session is Instrument");
    const wholeWindow = whole.strokes[0]?.[1].d;
    expect(svg).not.toContain(`d="${wholeWindow}"`);
    // the air between a stroke's end and a solid mark: the distance less the mark's radius and the stroke's half
    const air = (x: number, y: number, cx: number, cy: number, r: number) =>
      Math.hypot(x - cx, y - cy) - r - 1;
    const windowToDot = Math.min(air(11.5, 19, 18, 18, 3.25), air(21, 11.5, 18, 18, 3.25));
    const topToDisc = air(12.5 * 0.78, 5 * 0.78 + 4.2, 18.3, 6, 5.5);
    expect(Math.abs(topToDisc - windowToDot)).toBeLessThan(0.1);
    // with no badge, the glyph as it always was
    expect(glyphSvg("session")).not.toContain("evenodd");
    expect(glyphSvg("session")).toContain(`d="${wholeWindow}"`);
    expect(glyphSvg("session")).toContain('stroke-width="2"');
    // and the component draws the same geometry
    const drawn = await draw({ name: "session", size: 16, badge: "hop" });
    expect(drawn.getAttribute("data-badge")).toBe("hop");
    const body = drawn.querySelector('g[transform="translate(0 4.2) scale(0.78)"]');
    expect(body?.querySelector("g[stroke]")?.getAttribute("stroke-width")).toBe("2.564");
    expect(drawn.querySelector('path[fill-rule="evenodd"]')?.getAttribute("d")).toBe(HOP_BADGE.d);
    expect(drawn.querySelector("mask, filter, clipPath")).toBeNull();
  });

  // SA-7 (2026-12-24; §13, the hop badge): a spark's chat over a view wears it on Chat's `message`, for Open in Chat. The
  // bubble has two ends beside the disc, and each keeps the air `session`'s window keeps from its dot.
  it("opens `message` beside the hop badge's disc, at its top and at its right side", () => {
    const opened = HOP_BADGE.bodies.message.strokes[0][1].d;
    expect(opened).toBe("M20 13v1a2 2 0 0 1-2 2H9l-4.5 3.5V6a2 2 0 0 1 2-2h5.8");
    const svg = glyphSvg("message", { badge: "hop" });
    expect(svg).toContain(`d="${opened}"`);
    expect(svg).toContain(`<path fill="currentColor" fill-rule="evenodd" d="${HOP_BADGE.d}"/>`);
    const whole = GLYPHS.message;
    if (whole.kind !== "instrument") throw new Error("message is Instrument");
    expect(svg).not.toContain(`d="${whole.strokes[0]?.[1].d}"`);
    // the disc is drawn at the set's own scale, so a stroke's end is placed in the box first; 2.33 is the window's air
    const airToDisc = (x: number, y: number) =>
      Math.hypot(x * 0.78 - 18.3, y * 0.78 + 4.2 - 6) - 5.5 - 1;
    expect(Math.abs(airToDisc(12.3, 4) - 2.33)).toBeLessThan(0.1);
    expect(Math.abs(airToDisc(20, 13) - 2.33)).toBeLessThan(0.1);
    // with no badge, the bubble whole
    expect(glyphSvg("message")).toContain(`d="${whole.strokes[0]?.[1].d}"`);
  });

  it("draws Instrument at one 2-unit stroke and Hardware as one evenodd path", () => {
    const hardware = GLYPH_NAMES.filter((name) => GLYPHS[name].kind === "hardware");
    // James's picks, 2026-09-24 (tooling/glyphs/picks.json).
    expect([...hardware].sort()).toEqual(
      [
        "arrow",
        "backspace",
        "check",
        "close",
        "ellipsis",
        "keyboard",
        "pencil",
        "return",
        "search",
        "sliders",
      ].sort(),
    );
    for (const name of GLYPH_NAMES) {
      const svg = glyphSvg(name);
      if (GLYPHS[name].kind === "hardware") {
        expect(svg, name).toMatch(/<path fill="currentColor" fill-rule="evenodd" d="[^"]+"\/>/);
        expect(svg.match(/<path /g)?.length, name).toBe(1);
      } else {
        expect(svg, name).toMatch(
          /stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/,
        );
        expect(svg, name).not.toMatch(/stroke-width="(?!2")/);
      }
    }
  });

  it("draws the wrapper's three — minimize, maximize, restore — to the law, in a 12-unit extent about 12,12 (round 3)", () => {
    // DESIGN.md §13: the three glyphs of the wrapper around Godview's terminals
    // are Instrument, redrawn from the ruled page's stand-ins (strokes of 1.7
    // and 1.9, 1-unit corners) to the set's law: one 2-unit stroke (held for
    // every Instrument glyph above), the law's corner, and the page's 12-unit
    // extent centred on 12,12 — so the three weigh the same in a 30 × 24 control.
    // The corner is the law's IN PROPORTION (ruled 2026-10-11): 3 units on the
    // 12-unit square is a quarter of its side, so `restore`'s 8-unit squares
    // take 2. At 3 an 8-unit square has 2 units of straight side and reads, at
    // 14, as a ring with a hook.
    const numbers = (text: string): number[] => (text.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    /** The corners a drawing's strokes pass through, and every corner radius. */
    const walk = (name: "minimize" | "maximize" | "restore") => {
      const glyph = GLYPHS[name];
      if (glyph.kind !== "instrument") throw new Error(`${name} is not Instrument`);
      expect(glyph.fills, name).toEqual([]);
      expect(glyph.transform, name).toBeUndefined();
      const xs: number[] = [];
      const ys: number[] = [];
      const radii: number[] = [];
      for (const [tag, attrs] of glyph.strokes) {
        if (tag === "rect") {
          const [x, y, w, h] = ["x", "y", "width", "height"].map((key) => Number(attrs[key]));
          xs.push(x as number, (x as number) + (w as number));
          ys.push(y as number, (y as number) + (h as number));
          radii.push(Number(attrs["rx"]));
          continue;
        }
        expect(tag, name).toBe("path");
        let x = 0;
        let y = 0;
        for (const [, command, rest] of (attrs["d"] ?? "").matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
          const n = numbers(rest ?? "");
          if (command === "M") [x, y] = [n[0] as number, n[1] as number];
          else if (command === "h") x += n[0] as number;
          else if (command === "v") y += n[0] as number;
          else if (command === "a") {
            // a quarter corner: its end is all the box needs, its radius the law
            expect(n[0], name).toBe(n[1]);
            radii.push(n[0] as number);
            x += n[5] as number;
            y += n[6] as number;
          } else throw new Error(`${name}: a command this walk does not read, ${command}`);
          xs.push(x);
          ys.push(y);
        }
      }
      return {
        x: [Math.min(...xs), Math.max(...xs)],
        y: [Math.min(...ys), Math.max(...ys)],
        radii,
      };
    };
    for (const name of ["minimize", "maximize", "restore"] as const) {
      expect(GLYPH_NAMES, name).toContain(name);
      expect(GLYPHS[name].kind, name).toBe("instrument");
      expect(GLYPH_META[name].group, name).toBe("actions");
    }
    // a rule: 12 wide on the box's own middle line
    expect(walk("minimize")).toEqual({ x: [6, 18], y: [12, 12], radii: [] });
    // a square, and the square behind a square: each 12 by 12 about 12,12, its
    // every corner a quarter of its square's side — 3 on maximize's 12, 2 on
    // restore's 8, the square in front and the arc of the one behind alike
    for (const [name, side, corner] of [
      ["maximize", 12, 3],
      ["restore", 8, 2],
    ] as const) {
      const box = walk(name);
      expect(box.x, name).toEqual([6, 18]);
      expect(box.y, name).toEqual([6, 18]);
      expect(box.radii.length, name).toBeGreaterThan(0);
      expect(new Set(box.radii), name).toEqual(new Set([corner]));
      expect(corner / side, name).toBe(0.25);
      const glyph = GLYPHS[name];
      const squares =
        glyph.kind === "instrument" ? glyph.strokes.filter(([tag]) => tag === "rect") : [];
      expect(squares, name).toHaveLength(1);
      expect(squares[0]?.[1], name).toMatchObject({ width: String(side), height: String(side) });
    }
    // restore is two marks — the square in front, and what shows of the one behind
    expect(GLYPHS.restore.kind === "instrument" && GLYPHS.restore.strokes.length).toBe(2);
    expect(GLYPHS.maximize.kind === "instrument" && GLYPHS.maximize.strokes.length).toBe(1);
  });

  it("renders decorative by default, named when labelled, turned and flipped on request", async () => {
    const plain = await draw({ name: "plus", size: 15 });
    expect(plain.getAttribute("aria-hidden")).toBe("true");
    expect(plain.getAttribute("width")).toBe("15");
    expect(plain.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(plain.classList.contains("vf-glyph")).toBe(true);
    expect(plain.querySelector("[transform]")).toBeNull();

    const named = await draw({ name: "close", label: "Close settings" });
    expect(named.getAttribute("role")).toBe("img");
    expect(named.getAttribute("aria-label")).toBe("Close settings");
    expect(named.getAttribute("aria-hidden")).toBeNull();
    expect(named.querySelector("path")?.getAttribute("fill-rule")).toBe("evenodd");

    const down = await draw({ name: "chevron", turn: 90 });
    expect(down.firstElementChild?.getAttribute("transform")).toBe("rotate(90 12 12)");
    const redo = await draw({ name: "undo", flip: true, turn: 0 });
    expect(redo.firstElementChild?.getAttribute("transform")).toBe("matrix(-1 0 0 1 24 0)");
  });

  // the tests lens's 5: a role is the catalog's tooltip for its glyph and says where the chrome
  // draws it — since HN-7 the line's create is `start` in Godview and in History, and `resume` the
  // chosen session's act; "the composer" alone is Chat's since LN-D3, so a role names the line, or
  // the phone's composer (DESIGN.md §13), by name. Read from the kit's data, which
  // tooling/glyphs/build.mjs writes from drawings.mjs.
  it("says where each glyph is drawn as the chrome draws it since HN-7 — the line, never a bare composer", () => {
    expect({
      plus: GLYPH_META.plus.role,
      close: GLYPH_META.close.role,
      return: GLYPH_META.return.role,
      start: GLYPH_META.start.role,
      resume: GLYPH_META.resume.role,
    }).toEqual({
      plus: "Objects — the line's create on Canvas, and the add at the foot of Godview's profiles column: the bare pluses, one to a screen; New profile inside its sheet, + Filter in search",
      close: "Close settings, stop loading; the line's plus turned 135°",
      return: "Enter on the phone's composer and keypad; a snippet that sends Enter",
      start:
        "The line's create in Godview and History: a session started, the window holding a plus",
      resume:
        "The chosen session's act on its row, ④'s head and the palette: a past session resumed, the window holding play",
    });
  });

  // HN-8 (§13; the design lens's D13): `package` is Artifacts' — the pill's button and the covered
  // views' circle, folded into the terminals' title bar with search — and `sidepanel`, the Hub
  // side panel's toggle until FR-4, is drawn nowhere now; the catalog's name and tooltip for each
  // say so. Read from the kit's data, which tooling/glyphs/build.mjs writes from drawings.mjs.
  it("names `package` Artifacts' where the head draws it, and `sidepanel` drawn nowhere (HN-8)", () => {
    expect(GLYPH_META.package).toEqual({
      label: "Artifacts",
      group: "objects",
      role: "Artifacts: the pill's package button and the covered views' circle, folded into the terminals' title bar with search",
    });
    expect(GLYPH_META.sidepanel).toEqual({
      label: "Side panel",
      group: "objects",
      role: "Drawn nowhere in the product: the Hub side panel's toggle until FR-4, kept in the set until a glyph pass retires it",
    });
  });

  // SP-1d (§13): Chat's starters wear `agents`, `session` and `duplicate` (the second wore `panes` until SG-D1 A,
  // 2026-12-01); each one's tooltip says so, after where else the chrome draws it.
  it("says Chat's three starters wear agents, session and duplicate (SP-1d, SG-D1 A)", () => {
    expect([GLYPH_META.agents.role, GLYPH_META.session.role, GLYPH_META.duplicate.role]).toEqual([
      "The Agents page and its head glyph; Chat's first starter",
      "Godview's cell in the views track and the phone's Field tab: the terminal's window holding the agent at work; a session card's type, the crew card's Open in Godview and Chat's second starter",
      "Duplicate on the desk's selection bar (⌘D); a taped selection does not offer it; Chat's third starter",
    ]);
  });

  // CP-3 (§13): the needs-you card's answered line wears `check`, and `exclaim` when the act was not
  // done, both among the 64; each one's tooltip says so, after where else the chrome draws it.
  it("says the needs-you card's answered line wears check and exclaim (CP-3)", () => {
    expect([GLYPH_META.check.role, GLYPH_META.exclaim.role]).toEqual([
      // HR-V3 (2026-11-27): and the tick's mark, which the History pane, History's card and a profile's delete draw
      "An agent row's done mark; the row paints it green (§2.5); the needs-you card's answered line; the tick's mark, 13 round and 12 in the box (the History pane, History's card, a profile's delete)",
      "The swarm's failed mark; the needs-you card's answered line when the act was not done",
    ]);
  });

  it("keeps the committed drawings and the phone's template assets fresh", () => {
    // The generator is the source; data.ts and FieldGlyphs.xcassets are its
    // outputs. A drawing edited by hand in either place fails here.
    const out = execFileSync(
      process.execPath,
      [join(REPO_ROOT, "tooling/glyphs/build.mjs"), "--check"],
      {
        encoding: "utf8",
      },
    );
    expect(out).toContain("glyphs fresh");
    for (const name of [
      "keyboard",
      "mic",
      "prompt",
      "plus",
      "return",
      "arrow",
      "ellipsis",
      "backspace",
      "scantext",
      "snippets",
      "clipboard",
    ]) {
      const asset = readFileSync(
        join(
          REPO_ROOT,
          `apps/ios/VibeFieldKit/Sources/FieldDesign/Resources/FieldGlyphs.xcassets/glyph-${name}.imageset/glyph-${name}.svg`,
        ),
        "utf8",
      );
      // The same geometry the kit draws, with an opaque ink for a template image.
      expect(asset.replace(/"black"/g, '"currentColor"').trim()).toBe(
        glyphSvg(name as (typeof GLYPH_NAMES)[number]),
      );
    }
  });

  it("refuses an inline <svg> icon in product code (the silhouettes are the allowlist)", () => {
    // Product code draws icons through FieldGlyph. What may still be an inline
    // <svg> is geometry that is not an icon: the OS marks are their owners'
    // marks, kept exact like the vendor marks (§13). The edge tray's notch and
    // drawer, chrome silhouettes drawn from the wall, left with the edges at
    // HN-8 (DESIGN.md §8 "Edge trays", retired), and their two with them.
    // The catalog (design-system/) is a harness and keeps its own fixtures.
    // DK-11 (R2): the desk bar's ONE path renderer for a kind's own drawing —
    // one component, one <svg> — and no other file of the bar's. DK-16 (R17):
    // the peers' pointer arrow, the page's drawing — one view, one <svg>.
    // SP-1e2 (DESIGN.md §8 "Chat's crew card"): the head's ring, a meter of the
    // members no longer at work, a track and a stroke drawn from the top — one
    // view, one <svg>; the card's glyphs stay FieldGlyph.
    // UM-3 (DESIGN.md §8 "The Bands circle", §13 "a meter is never a glyph"): the
    // Bands circle is geometry the meter model computes (`usage/bands.ts`), drawn
    // on one surface — one <svg>, which its bands key's small bands share; its
    // marks and the profile's glyph stay the toolkit's and the add's plus FieldGlyph.
    // DESIGN.md §8 "A plan's tier": a tier not read is the badge's capsule
    // empty and dashed, the Bands' empty dash on the badge's own box — geometry,
    // one view, one <svg>; the badge itself is words.
    // IM-1 (DESIGN.md §8 "History", the import's sign): the circle's rim of four quarters and a step's own ring
    // are a meter's geometry, a track and a stroke each (§13, a meter is never a glyph) — one file, two <svg>;
    // its history and importing marks stay FieldGlyph. (The rows were owed since IM-1 landed, 2026-11-23, and are
    // written here at VT-2, 2026-11-24, the next change to this list.)
    // VT-2 (DESIGN.md §8 "Vitals", the first chart rules): the Vitals window's traces are charts, readings drawn
    // against time on a scale — a row's sparkline, the CPU lane, the Memory lane and the log strip, one <svg>
    // each in one view. It draws no icon. VT-3: the Loop lane is its fifth.
    // DV-4 (DESIGN.md §8 "The Devices map — the frame's third popup"): the map's wires, from you to each device, and a
    // desktop's sessions orbiting its circle are the map's geometry, placed by its layout (`devices/map-layout.ts`) —
    // one file, two <svg>; its marks stay the OS marks and FieldGlyph. The phone's mark joins the OS marks beside the
    // others in their construction (`PhoneMark`), until The Device Mark is ruled — os-marks.tsx's second.
    // CF (2026-12-16; DESIGN.md §8 "A card", "Picking one up"): a note's words in the desk's hand are writing, a letter
    // each in its place; the inspect's lines from a mark to its picture are geometry laid each frame; and a plain
    // terminal's card draws the kit's own `terminal` strokes in their three parts, so its cursor can blink alone, which
    // FieldGlyph's one path cannot — one view, one <svg> each. CF-D8 (2026-12-16): what a kind draws on its own card, words
    // in the desk's hand and strokes of the pen, is writing too, one <svg>.
    // VS (2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step", §13 "A picture is never a glyph"): the Storage
    // step's picture poured in, its box's back with the light and its front, two <svg> so the discs pass between
    // them; its kinds stay FieldGlyph. History after an import: its two circles, one <svg>, the vault drawn in it as
    // the picture's own drawing (§13).
    // PF-23 (2026-12-22; DESIGN.md §2.7 "On an agent's pane the three are buttons"): the pane header's context ring is the
    // frame's own meter, a track and an arc — one <svg>; its chevrons stay FieldGlyph. PF-24 (§8 "Time and cost"): what a
    // session used, climbing over the time it was open, is a chart — one <svg>.
    const allow = new Map<string, number>([
      // TS-D4 (DESIGN.md §13): Tailscale's logomark, a vendor mark kept exact
      ["account/tailscale-mark.tsx", 1],
      ["chat/CrewCardView.tsx", 1],
      ["field/desk/bar/KindGlyph.tsx", 1],
      ["field/desk/peers/PeersView.tsx", 1],
      ["frame/HistoryImportSign.tsx", 2],
      ["devices/DevicesView.tsx", 2],
      ["frame/cards/face/Drawing.tsx", 1],
      ["frame/cards/face/HandWords.tsx", 1],
      ["frame/cards/face/TerminalCard.tsx", 1],
      ["frame/cards/inspect/LeaderLines.tsx", 1],
      ["godview/os-marks.tsx", 2],
      ["godview/pane-header/HeaderButtons.tsx", 1],
      ["godview/pane-header/SpendPicture.tsx", 1],
      ["godview/profiles-column/BandsCircle.tsx", 1],
      ["panels/agents/PlanTierMark.tsx", 1],
      ["setup/HistoryVenn.tsx", 1],
      ["setup/storage-picture/VaultPour.tsx", 2],
      ["vitals/VitalsView.tsx", 5],
    ]);
    const found = new Map<string, number>();
    const visit = (base: string, relativeDir: string, skip: (rel: string) => boolean): void => {
      for (const entry of readdirSync(join(base, relativeDir), { withFileTypes: true })) {
        const rel = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
        if (skip(rel)) continue;
        if (entry.isDirectory()) visit(base, rel, skip);
        else if (/\.tsx?$/.test(entry.name)) {
          const count = (readFileSync(join(base, rel), "utf8").match(/<svg\b/g) ?? []).length;
          if (count > 0) found.set(rel, count);
        }
      }
    };
    visit(join(PACKAGE_ROOT, "src"), "", (rel) => rel.startsWith("design-system"));
    for (const plugin of readdirSync(join(REPO_ROOT, "plugins"))) {
      // Retired plugins can leave ignored build/cache folders, not product packages.
      if (!existsSync(join(REPO_ROOT, "plugins", plugin, "package.json"))) continue;
      visit(join(REPO_ROOT, "plugins", plugin, "src"), "", () => false);
    }
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(allow));
  });
});
