// The web page a still's LIVE face shows (playground/live.ts) — a plain page invented for the stills, drawn from arithmetic:
// its ground in the page's scheme, a bar along its top, a headline, lines of text as bars, a picture block. No product
// code draws it and no person sees it: it is here so a still of the `live` state draws a live pane's texture, sampled and
// mipped as the product's live frames are (PK-3, 2026-12-16: before, the face drew PT-1's sample page, which is gone).
//
// Authoring-time only, as states.ts is: this directory never enters a `.vfplugin`.

type RGB = readonly [number, number, number];

const INKS: Readonly<
  Record<
    "light" | "dark",
    {
      readonly ground: RGB;
      readonly bar: RGB;
      readonly ink: RGB;
      readonly text: RGB;
      readonly block: RGB;
    }
  >
> = {
  light: {
    ground: [250, 250, 248],
    bar: [40, 92, 160],
    ink: [28, 30, 34],
    text: [150, 152, 158],
    block: [214, 226, 240],
  },
  dark: {
    ground: [22, 23, 26],
    bar: [70, 120, 200],
    ink: [232, 232, 228],
    text: [110, 112, 118],
    block: [40, 52, 70],
  },
};

/** The invented page `texels` wide and high, laid for its CSS `viewport` in a scheme: sRGB rgba8, opaque, rows from the top. */
export function livePage(
  viewport: readonly [number, number],
  scheme: "light" | "dark",
  texels: readonly [number, number],
): Uint8Array<ArrayBuffer> {
  const [w, h] = texels;
  const s = w / Math.max(viewport[0], 1);
  const C = INKS[scheme];
  const bytes = new Uint8Array(w * h * 4);
  /** A rect in CSS px, filled. */
  const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB): void => {
    const tx0 = Math.max(0, Math.round(x0 * s));
    const tx1 = Math.min(w, Math.round(x1 * s));
    const ty0 = Math.max(0, Math.round(y0 * s));
    const ty1 = Math.min(h, Math.round(y1 * s));
    for (let y = ty0; y < ty1; y++)
      for (let x = tx0; x < tx1; x++) {
        const i = (y * w + x) * 4;
        bytes[i] = c[0];
        bytes[i + 1] = c[1];
        bytes[i + 2] = c[2];
        bytes[i + 3] = 255;
      }
  };
  const [W, H] = viewport;
  rect(0, 0, W, H, C.ground);
  rect(0, 0, W, 56, C.bar);
  const left = Math.min(64, W * 0.08);
  const column = Math.min(W - 2 * left, 720);
  rect(left, 104, left + column * 0.7, 140, C.ink);
  let y = 176;
  for (const share of [0.96, 0.9, 0.94, 0.62, 0.88, 0.92, 0.7]) {
    rect(left, y, left + column * share, y + 12, C.text);
    y += 28;
  }
  rect(left, y + 24, left + column, Math.min(y + 24 + column * 0.4, H - 32), C.block);
  return bytes;
}
