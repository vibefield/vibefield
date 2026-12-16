import { PAPER_TEX, paperTexture } from "@vibecook/ice/desk/kit";
import { describe, expect, it, vi } from "vitest";
import type { CardStock } from "../src/frame/cards/card-maker";
import { GROUND_FS } from "../src/frame/cards/lamp/ground-shader";
import { type LampCanvas, type LampDeps, lightLamp } from "../src/frame/cards/lamp/lamp";
import { LAMP_FS, LAMP_SIDE } from "../src/frame/cards/lamp/lamp-shader";
import { glowOf } from "../src/frame/cards/lamp/paper-light";
import { frameOf, lampOn, NO_TURN, normalOf, TURN } from "../src/frame/cards/lamp/turn";
import { LIGHT_GLSL } from "../src/frame/cards/press/light-glsl";
import { createPress, type PressDeps } from "../src/frame/cards/press/press";
import { colourOf } from "../src/frame/cards/press/press-colours";
import { PRESS, sizeAt, WORDS } from "../src/frame/cards/press/press-numbers";
import { PRESS_FS } from "../src/frame/cards/press/press-shader";
import {
  countOf,
  digest,
  type FakeGl,
  fakeGl,
  PERIWINKLE,
  shadersOf,
  tokenIn,
  tokenOf,
  uniforms,
  unitOf,
  uploadsOf,
} from "./card-press-bench";

// THE LAMP (DESIGN.md §5 "The lamp, live"; item 596): the light on a card picked up, live as it turns. One small WebGL2
// surface for the side that is up, lit in the press's own light, drawn when the turn moves and let go with the card. Over
// a paper it adds what the light does to the print; a lit ground (the film, the night) it draws whole, and at no turn that
// is its print (CF, 2026-12-16).

function bench(webgl2 = true, token: (name: string) => string = tokenOf) {
  const made: FakeGl[] = [];
  const asked: Array<WebGLContextAttributes | undefined> = [];
  const canvas: LampCanvas = {
    width: 0,
    height: 0,
    getContext: (kind, options) => {
      asked.push(options);
      if (kind !== "webgl2" || !webgl2) return null;
      const f = fakeGl();
      made.push(f);
      return f.gl;
    },
  };
  const paint = vi.fn((_scale: number) => ({ color: {}, mask: {}, height: {} }) as never);
  const night = vi.fn(() => ({ color: {}, shine: {} }) as never);
  const deps: LampDeps = { paintBack: paint, paintNight: night, token, palette: () => PERIWINKLE };
  return { canvas, deps, made, asked, paint, night };
}

/** A uniform's value as the lamp last set it. */
const uniform = (made: FakeGl | undefined, name: string): unknown[] | undefined =>
  uniforms(made).get(name);

const FRONT = {
  side: "front",
  density: 4.8,
  night: false,
  photo: false,
  stock: { name: "house" },
} as const;

describe("the lamp lights one small surface over the side that is up (DESIGN.md §5 'The lamp, live')", () => {
  it("at the held print's own size: a card at the window's density times its 2.4", () => {
    expect(sizeAt(4.8)).toEqual({ width: 576, height: 806 });
    const { canvas, deps } = bench();
    expect(lightLamp(canvas, FRONT, deps)).not.toBeNull();
    expect([canvas.width, canvas.height]).toEqual([576, 806]);
  });

  it("premultiplied, with no depth and no smoothing of its own: what it draws is added to the print under it", () => {
    const { canvas, deps, asked } = bench();
    lightLamp(canvas, FRONT, deps);
    expect(asked[0]).toMatchObject({ alpha: true, premultipliedAlpha: true, antialias: false });
  });

  it("in the press's own light: the lamp, the room, the weave and the varnish, on the desk's own paper", () => {
    const { canvas, deps, made } = bench();
    lightLamp(canvas, FRONT, deps);
    const gl = made[0];
    expect(uniform(gl, "uLight")?.[0]).toEqual([...PRESS.lamp]);
    expect(uniform(gl, "uRoom")?.[0]).toEqual([...PRESS.room]);
    expect(uniform(gl, "uAmb")).toEqual([PRESS.ambient.day]);
    expect(uniform(gl, "uPitch")).toEqual([PRESS.linen.pitch]);
    expect(uniform(gl, "uTip")).toEqual([PRESS.linen.tip]);
    expect(uniform(gl, "uShin")).toEqual([PRESS.varnish.shininess]);
    expect(uniform(gl, "uKs")).toEqual([PRESS.varnish.strength]);
    expect(uniform(gl, "uPaperC")?.[0]).toEqual([244 / 255, 239 / 255, 229 / 255]);
    const paper = uploadsOf(gl).filter((args) => args.length === 9 && args[3] === PAPER_TEX);
    expect(paper).toHaveLength(1);
    expect(paper[0]?.[8]).toEqual(paperTexture());
  });

  it("by night in the night's light", () => {
    const { canvas, deps, made } = bench();
    lightLamp(canvas, { ...FRONT, night: true }, deps);
    expect(uniform(made[0], "uAmb")).toEqual([PRESS.ambient.night]);
    expect(uniform(made[0], "uNight")).toEqual([1]);
  });

  it("knowing the floor under the card's light, as the least of the lamp's light that the card's brightness carries", () => {
    const { canvas, deps, made } = bench();
    lightLamp(canvas, FRONT, deps);
    // by day the card's brightness is the lamp's light itself, so the floor is the token's own number (item 613)
    expect(uniform(made[0], "uFloor")).toEqual([0.72]);
    // by night it is the lamp's light times the night's dim, so of the lamp's light alone the floor is that much more
    const night = bench(true, tokenIn(true));
    lightLamp(night.canvas, { ...FRONT, night: true }, night.deps);
    expect(uniform(night.made[0], "uFloor")?.[0]).toBeCloseTo(0.72 / 0.86, 9);
    // a floor that is not read holds nothing up: the lamp is lit, and gives back over the flat light as it did
    const none = bench(true, (name) => (name === "--vf-card-light-floor" ? "" : tokenOf(name)));
    expect(lightLamp(none.canvas, FRONT, none.deps)).not.toBeNull();
    expect(uniform(none.made[0], "uFloor")).toEqual([0]);
  });

  it("seen from the turn's own eye, knowing a picture from a paper: a picture's is its own gloss", () => {
    const { canvas, deps, made } = bench();
    lightLamp(canvas, { ...FRONT, stock: { name: "photo" }, photo: true }, deps);
    expect(uniform(made[0], "uEye")).toEqual([TURN.eye]);
    expect(uniform(made[0], "uSide")).toEqual([LAMP_SIDE.picture]);
    // the print and the whiteboard lie on a picture's paper, and are no picture: the paper is lit, under them
    const plain = bench();
    lightLamp(plain.canvas, { ...FRONT, stock: { name: "photo" } }, plain.deps);
    expect(uniform(plain.made[0], "uSide")).toEqual([LAMP_SIDE.front]);
  });

  it("draws the whole picture once for each turn it is handed, and nothing between", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, FRONT, deps);
    const draws = (): number => countOf(made[0], "drawArrays");
    // lit, it has drawn nothing: head on, the print is that light already
    expect(draws()).toBe(0);
    const turned = frameOf({ x: 0.3, y: 0.42 });
    lamp?.draw(turned);
    expect(draws()).toBe(1);
    const sent = uniform(made[0], "uFrame") ?? [];
    expect(sent[0]).toBe(false);
    expect(sent[1]).toEqual([...new Float32Array(turned)]);
    lamp?.draw(frameOf({ x: 0, y: 0 }));
    expect(draws()).toBe(2);
  });

  it("clears to nothing when asked: head on and flat, the print under it is that light already", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, FRONT, deps);
    lamp?.draw(frameOf({ x: 0.3, y: 0.42 }));
    lamp?.clear();
    expect(countOf(made[0], "clear")).toBe(1);
    expect(countOf(made[0], "drawArrays")).toBe(1);
    expect(made[0]?.log.find(([call]) => call === "clearColor")?.[1]).toEqual([0, 0, 0, 0]);
  });

  it("lets its context go with the card", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, FRONT, deps);
    expect(made[0]?.lose).not.toHaveBeenCalled();
    lamp?.release();
    expect(made[0]?.lose).toHaveBeenCalledOnce();
  });

  it("lights the back from the back's own prints, painted once at the lamp's size", () => {
    const { canvas, deps, made, paint } = bench();
    lightLamp(canvas, { ...FRONT, side: "back", density: 4.8 }, deps);
    expect(paint).toHaveBeenCalledOnce();
    expect(paint.mock.calls[0]?.[0]).toBe(4.8);
    expect(uniform(made[0], "uSide")).toEqual([1]);
    const front = bench();
    lightLamp(front.canvas, FRONT, front.deps);
    expect(front.paint).not.toHaveBeenCalled();
    expect(uniform(front.made[0], "uSide")).toEqual([0]);
  });
});

describe("on a paper, the light is figured on that paper (§5 'The stock book')", () => {
  const unit = (colour: readonly number[]): number[] => colour.map((channel) => channel / 255);

  it("takes the paper toward its own lighter paper where the light comes back, never toward white", () => {
    for (const name of ["kraft", "cosmic", "dial"] as const) {
      const { canvas, deps, made } = bench();
      lightLamp(canvas, { ...FRONT, stock: { name } }, deps);
      const [paper, ink] = [`--vf-stock-${name}`, `--vf-stock-${name}-ink`].map(
        (token) => colourOf(tokenOf(token))?.rgb,
      );
      if (paper === undefined || ink === undefined) throw new Error(`no stock ${name}`);
      const glow = glowOf(paper, ink, { dim: 1, floor: 0.72 }, false);
      expect(uniform(made[0], "uGlow"), name).toEqual([unit(glow)]);
    }
    // in place of the paper, and held with it: what the print under it keeps is what neither covers
    expect(LAMP_FS).toContain("light = mix(min(lift, most), uGlow * uLamp, comes) * uHeld;");
    expect(LAMP_FS).toContain("dark = 1.0 - (1.0 - shade) * (1.0 - comes) * uHeld;");
  });

  it("holds the paper, turn by turn, to what its ink reads on, and holds nothing where it reads by itself", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, { ...FRONT, stock: { name: "cosmic" } }, deps);
    const heldAt = (turn: { x: number; y: number }): number => {
      lamp?.draw(frameOf(turn));
      return (uniform(made[0], "uHeld") as [number])[0];
    };
    expect(heldAt({ x: 0, y: 0 })).toBe(1);
    expect(heldAt({ x: 0.3, y: 0.42 })).toBeLessThan(1);
    expect(heldAt({ x: 0.3, y: 0.42 })).toBeGreaterThan(0.85);
    const kraft = bench();
    lightLamp(kraft.canvas, { ...FRONT, stock: { name: "kraft" } }, kraft.deps)?.draw(
      frameOf({ x: 0.3, y: 0.42 }),
    );
    expect(uniform(kraft.made[0], "uHeld")).toEqual([1]);
  });

  it("lifts in its own colour, and a picture's paper is smooth under its gloss", () => {
    const { canvas, deps, made } = bench();
    lightLamp(canvas, { ...FRONT, stock: { name: "kraft" } }, deps);
    expect(uniform(made[0], "uPaperC")).toEqual([unitOf("--vf-stock-kraft")]);
    expect(uniform(made[0], "uTip")).toEqual([PRESS.linen.tip]);
    const photo = bench();
    lightLamp(photo.canvas, { ...FRONT, stock: { name: "photo" }, photo: true }, photo.deps);
    expect(uniform(photo.made[0], "uTip")).toEqual([0]);
    expect(uniform(photo.made[0], "uShin")).toEqual([PRESS.glossy.shininess]);
  });

  it("the back's is the back's margin, whatever its front is printed on", () => {
    for (const stock of [{ name: "kraft" }, { name: "holo" }] as const) {
      const { canvas, deps, made } = bench();
      lightLamp(canvas, { ...FRONT, side: "back", stock }, deps);
      expect(shadersOf(made[0])).toEqual([LAMP_FS]);
      expect(uniform(made[0], "uPaperC")).toEqual([unitOf("--vf-card-press-paper")]);
      expect(uniform(made[0], "uTip")).toEqual([PRESS.linen.tip]);
    }
  });
});

const LIT: readonly CardStock[] = [
  { name: "holo" },
  { name: "black" },
  { name: "night", seed: 29 },
];

/** What a context was asked to draw: its shader, every uniform as it stood, and every texture laid. */
const pictureOf = (made: FakeGl | undefined): unknown => ({
  shader: shadersOf(made),
  uniforms: uniforms(made),
  textures: uploadsOf(made).map((args) => args.map(digest)),
  draws: countOf(made, "drawArrays"),
});

describe("a lit ground is drawn whole, by the code that printed it (CF)", () => {
  it("at no turn it IS its print: the same shader, the same numbers and the same textures, by day and by night", async () => {
    for (const night of [false, true])
      for (const stock of LIT) {
        const token = tokenIn(night);
        const held = bench(true, token);
        lightLamp(held.canvas, { ...FRONT, night, stock }, held.deps)?.clear();

        const printed = fakeGl();
        const deps: PressDeps = {
          ...held.deps,
          canvas: (width, height) => ({
            width,
            height,
            getContext: () => printed.gl,
            convertToBlob: async () => new Blob(),
          }),
          url: async () => "blob:print",
          palette: async () => PERIWINKLE,
          idle: async () => undefined,
        };
        await createPress(deps).print({ of: stock, density: FRONT.density, night });

        expect(shadersOf(printed)).toEqual([GROUND_FS]);
        expect(pictureOf(held.made[0]), `${stock.name} ${night}`).toEqual(pictureOf(printed));
      }
  });

  it("clears by drawing itself at no turn, never to nothing, and turned is drawn for the turn", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, { ...FRONT, stock: { name: "holo" } }, deps);
    const turned = frameOf({ x: 0.3, y: -0.42 });
    lamp?.draw(turned);
    expect(uniform(made[0], "uFrame")?.[1]).toEqual([...new Float32Array(turned)]);
    lamp?.clear();
    expect(uniform(made[0], "uFrame")?.[1]).toEqual([...frameOf(NO_TURN)]);
    expect(countOf(made[0], "clear")).toBe(0);
    expect(countOf(made[0], "drawArrays")).toBe(2);
  });

  it("blinks a plain terminal's cursor in the ground itself: on until it is told, and as it is told from the next draw", () => {
    const { canvas, deps, made } = bench();
    const lamp = lightLamp(canvas, { ...FRONT, stock: { name: "black" } }, deps);
    expect(uniform(made[0], "uCursor")).toEqual([1]);
    lamp?.cursor(false);
    expect(uniform(made[0], "uCursor")).toEqual([0]);
    expect(countOf(made[0], "drawArrays")).toBe(0);
    // both the stroke of ink and the film over it
    expect(GROUND_FS.match(/uCursor \* stroke\(/gu)).toHaveLength(2);
    // a card with no cursor hears it and does nothing
    const note = bench();
    lightLamp(note.canvas, { ...FRONT, stock: { name: "note" } }, note.deps)?.cursor(false);
    expect(uniform(note.made[0], "uCursor")).toBeUndefined();
  });

  it("knows the whole of the card's own brightness: what it gives back is figured over what the card is shown at", () => {
    const { canvas, deps, made } = bench(true, tokenIn(true));
    lightLamp(canvas, { ...FRONT, night: true, stock: { name: "black" } }, deps);
    expect(uniform(made[0], "uDim")).toEqual([0.86]);
    expect(uniform(made[0], "uFloor")?.[0]).toBeCloseTo(0.72 / 0.86, 9);
    expect(GROUND_FS).toContain("float carried = max(flatDiff, uFloor);");
    expect(GROUND_FS).toContain("lampDiffuse(N) / flatDiff");
    // flat and head on the card carries 1 of the lamp's light, so nothing there is divided by anything
    for (const night of [false, true])
      expect(lampOn(normalOf({ x: 0, y: 0 }), night)).toBeCloseTo(1, 9);
  });

  it("is no lamp where a token or the night's palette is not there, and makes no context", () => {
    for (const stock of LIT) {
      const { canvas, deps, made } = bench(true, () => "");
      expect(lightLamp(canvas, { ...FRONT, stock }, deps)).toBeNull();
      expect(made).toHaveLength(0);
    }
    const { canvas, deps, made } = bench();
    const unloaded = { ...deps, palette: () => null };
    const night = { ...FRONT, stock: { name: "night", seed: 29 } } as const;
    expect(lightLamp(canvas, night, unloaded)).toBeNull();
    expect(made).toHaveLength(0);
  });
});

describe("what a lit ground leaves its words (§5 'The floors', §2.4's 4.5:1)", () => {
  /** §2.4's luminance of a colour of 0 to 1 a channel. */
  const lum = (colour: readonly number[]): number => {
    const [r = 0, g = 0, b = 0] = colour.map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const ink = (colourOf(tokenOf("--vf-stock-holo-ink"))?.rgb ?? []).map((v) => v / 255);

  // the card's brightness: the floor, the night held flat, by day held flat, and turned to the lamp
  const SHOWN = [0.72, 0.86, 1, 1.135];

  it("the pearl is never shown so dark that an agent's ink is under it, at its head or under its small words", () => {
    for (const [grey, alpha] of [
      [WORDS.holo.head, 0.92],
      [WORDS.holo.foot, 0.74],
    ] as const)
      for (const shown of SHOWN) {
        const word = ink.map((v) => v * alpha * shown + grey * (1 - alpha));
        expect(ratio(lum(word), lum([grey, grey, grey])), `${alpha} at ${shown}`).toBeGreaterThan(
          4.5,
        );
      }
  });

  it("a night is shown no lighter than its white name reads on", () => {
    // the shader's own figure: the name's luminance as it is shown, the sky's from the ratio, and that as a grey
    for (const shown of SHOWN) {
      const name = Math.min(shown, 1);
      const most = ((name ** 2.2 + 0.05) / WORDS.night.ratio - 0.05) ** (1 / 2.2);
      expect(ratio(lum([name, name, name]), lum([most, most, most])), `${shown}`).toBeGreaterThan(
        4.5,
      );
    }
  });
});

describe("where there is no lamp, the card keeps its print", () => {
  it("answers null where WebGL2 is refused", () => {
    const { canvas, deps } = bench(false);
    expect(lightLamp(canvas, FRONT, deps)).toBeNull();
  });

  it("answers null, and makes no context, where a token cannot be read", () => {
    const { canvas, deps, made } = bench(true, () => "");
    expect(lightLamp(canvas, FRONT, deps)).toBeNull();
    expect(made).toHaveLength(0);
  });
});

describe("the lamp's light is the press's (DESIGN.md §5: one piece of shader code prints the stock and lights the turn)", () => {
  it("every shader draws with the same light", () => {
    expect(PRESS_FS).toContain(LIGHT_GLSL);
    expect(LAMP_FS).toContain(LIGHT_GLSL);
    expect(GROUND_FS).toContain(LIGHT_GLSL);
    for (const fn of ["linen(", "paperTooth(", "lampDiffuse(", "lampSpecular("]) {
      expect(LIGHT_GLSL).toContain(fn);
      for (const shader of [PRESS_FS, LAMP_FS, GROUND_FS])
        expect(shader.split("void main()")[1]).toContain(fn);
    }
  });

  it("holds the diffuse's three numbers once, for the shader and for the card's own brightness", () => {
    expect(LIGHT_GLSL).toContain(`max(L.z, ${PRESS.diffuse.low})`);
    expect(LIGHT_GLSL).toContain(`* ${PRESS.diffuse.knee})) * ${PRESS.diffuse.over};`);
  });

  it("draws nothing of the card: over the back and a picture its light is added, and its shade is all it covers", () => {
    expect(LAMP_FS).toContain("vec3 light = spec + lift + glow;");
    expect(LAMP_FS).toContain("float dark = shade;");
    expect(LAMP_FS).toContain("outColor = vec4(light * k, dark * k);");
  });

  it("draws nothing head on and flat: there the light now is the light the print holds and the brightness carries", () => {
    expect(LAMP_FS).toContain("float ratio = nowDiff / (flatDiff * restDiff);");
    expect(LAMP_FS).toContain("float shade = clamp(1.0 - ratio, 0.0, 1.0);");
  });

  it("gives back over the light the card is shown at, which the floor holds up, and shades from the flat light", () => {
    expect(LAMP_FS).toContain("uniform float uFloor;");
    expect(LAMP_FS).toContain("float carried = max(flatDiff, uFloor);");
    // the sheen, and the back's three lights: what the card's brightness takes is the light it carries (item 613)
    expect(LAMP_FS).toContain("nowSpec / carried - restSpec");
    expect(LAMP_FS).toContain("max(1.0 / carried - min(ratio, 1.0), 0.0)");
    expect(LAMP_FS).not.toContain("/ flatDiff -");
    // where the floor does not bind, the light carried IS the flat light: nothing there moves, and the shade and the
    // lift are of the flat card everywhere
    expect(LAMP_FS).toContain("float ratio = nowDiff / (flatDiff * restDiff);");
  });
});
