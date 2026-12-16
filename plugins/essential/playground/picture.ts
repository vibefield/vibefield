// The Essential pack's picture (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"): its five objects lying on the
// desk's mat, each at its true size seen at 0.345 of it, on the places the manifest gives them (`picture.places`, written in
// src/picture.ts), so the ring and the name Plugins lays over each fit the drawing. `plugin-playground plugins/essential
// --picture` draws it on Dawn into assets/picture/. The pack has no page (its objects have no Details), so the scene draws none.
//
// Authoring-time only, as states.ts is: this directory never enters a `.vfplugin`.

type Pt = readonly [number, number];

/** A steady wobble: the same hand every time it is drawn. */
const wobble = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
};

/** A hand-drawn path through points: sampled every 5, a little off true. */
const path = (pts: readonly Pt[], seed: number): Pt[] => {
  const r = wobble(seed);
  const out: Pt[] = [];
  for (let i = 1; i < pts.length; i += 1) {
    const [ax, ay] = pts[i - 1] as Pt;
    const [bx, by] = pts[i] as Pt;
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 5));
    for (let k = i === 1 ? 0 : 1; k <= n; k += 1) {
      const t = k / n;
      out.push([ax + (bx - ax) * t + r() * 1.1, ay + (by - ay) * t + r() * 1.1]);
    }
  }
  return out;
};

const mark = (ink: string, pts: readonly Pt[], seed: number, tip = "bullet") => ({
  tool: "marker",
  ink,
  tip,
  points: path(pts, seed),
  speed: 620,
});
const box = (ink: string, x: number, y: number, w: number, h: number, seed: number) =>
  mark(
    ink,
    [
      [x, y],
      [x + w, y + 1],
      [x + w - 1, y + h],
      [x + 1, y + h - 1],
      [x, y - 1],
    ],
    seed,
  );
const arrow = (ink: string, a: Pt, b: Pt, seed: number) => {
  const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const barb = (d: number): Pt => [b[0] - 13 * Math.cos(an + d), b[1] - 13 * Math.sin(an + d)];
  return [mark(ink, [a, b], seed), mark(ink, [barb(0.5), b, barb(-0.5)], seed + 1)];
};
const lines = (
  ink: string,
  x: number,
  y: number,
  widths: readonly number[],
  seed: number,
  gap = 15,
) =>
  widths.map((w, i) =>
    mark(
      ink,
      [
        [x, y + i * gap],
        [x + w * 0.5, y + i * gap + 1],
        [x + w, y + i * gap],
      ],
      seed + i,
      "fine",
    ),
  );

/** A plan sketched on the whiteboard: three boxes and the arrows between them, a ring, a list, two ticks. */
const sketch = [
  box("black", 44, 52, 108, 66, 3),
  ...lines("black", 58, 74, [78, 54], 11),
  box("blue", 196, 52, 108, 66, 23),
  ...lines("blue", 210, 74, [72, 80], 31),
  box("black", 344, 52, 92, 66, 43),
  ...lines("black", 356, 74, [62, 40], 51),
  ...arrow("black", [154, 86], [192, 86], 61),
  ...arrow("black", [306, 86], [340, 86], 71),
  ...arrow("red", [250, 122], [250, 170], 81),
  mark(
    "red",
    [
      [206, 196],
      [214, 180],
      [250, 173],
      [290, 180],
      [300, 200],
      [286, 220],
      [246, 227],
      [212, 218],
      [204, 200],
      [216, 184],
    ],
    91,
  ),
  ...lines("red", 226, 194, [52, 38], 95, 13),
  ...lines("green", 52, 168, [104, 88, 112, 70], 101, 20),
  mark(
    "green",
    [
      [344, 178],
      [352, 190],
      [372, 162],
    ],
    111,
  ),
  mark(
    "green",
    [
      [344, 214],
      [352, 226],
      [372, 198],
    ],
    113,
  ),
  ...lines("black", 384, 180, [52], 115),
  ...lines("black", 384, 216, [44], 117),
];

/** What lies on the mini mat: a party's notes and two pads, in its own world. */
const onTheMiniMat = [
  {
    type: "desk.note",
    x: -400,
    y: -390,
    w: 330,
    h: 330,
    props: { text: "ask Sam\nabout the film", seed: 4 },
  },
  {
    type: "desk.note",
    x: 10,
    y: -350,
    w: 330,
    h: 330,
    props: { text: "prices\nby Friday", seed: 9, pen: "red" },
  },
  {
    type: "vibefield.comment-pad",
    x: 470,
    y: -400,
    props: { text: "what's left\nthe page\nthe post", pen: "ball" },
  },
  {
    type: "desk.note",
    x: 860,
    y: -330,
    w: 330,
    h: 330,
    props: { text: "four songs,\none take", seed: 21, pen: "felt" },
  },
  {
    type: "vibefield.comment-pad",
    x: -330,
    y: 60,
    props: { text: "who comes\nhow many chairs", pen: "felt", accent: "pink" },
  },
  { type: "desk.note", x: 40, y: 160, w: 330, h: 330, props: { text: "lights at six", seed: 33 } },
  {
    type: "desk.note",
    x: 520,
    y: 110,
    w: 330,
    h: 330,
    props: { text: "bring the\nold lamp", seed: 41, pen: "fountain" },
  },
  {
    type: "desk.note",
    x: 930,
    y: 190,
    w: 330,
    h: 330,
    props: { text: "no speeches", seed: 52, pen: "red" },
  },
];

export default {
  mat: {
    zoom: 0.345,
    objects: [
      // the product's own sample print, the one a first desk is laid with
      {
        type: "desk.photo",
        picture: "../../packages/field-app/src/field/desk/assets/sample-image.png.b64",
      },
      { type: "desk.note", props: { text: "buy milk\ncall mum back\nfix the desk lamp", seed: 1 } },
      {
        type: "vibefield.comment-pad",
        props: { text: "the title is too long\nthis picture, but wider", pen: "ball" },
      },
      { type: "desk.board", strokes: sketch },
      { type: "desk.minimat", props: { name: "Launch", vinyl: "slate" }, inside: onTheMiniMat },
    ],
  },
};
