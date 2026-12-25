// @vitest-environment happy-dom

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  flatStar,
  loadSparklings,
  SPARK_NEEDS_YOU,
  SPARK_REST,
  SPARK_STATUSES,
  SparkFace,
  type SparkFaceProps,
  SparkFaceRenderer,
  SparkHatch,
  type SparkHatchHandle,
  type Sparklings,
  SparkStage,
} from "@vibefield/design-kit/spark-face";
import { act, createElement, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  type LiveFaceHandle,
  type SparkStageClient,
  SparkStageClientProvider,
  type SparkStageState,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import type { StageFace } from "../../design-kit/src/spark-face/gpu/stage-protocol";
import type { StillFace } from "../../design-kit/src/spark-face/stills";

// DESIGN.md §2.10 — a spark's face, pinned where a regression would be silent: the engine is
// James's file byte for byte and loads only on demand; the statuses are the table's; a face is
// never a blank, wears its palette's colours and nothing else, and is decorative beside its words;
// and reduced motion sets the engine's motions aside without patching the engine.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = join(PACKAGE_ROOT, "../..");
const KIT = join(REPO_ROOT, "packages/design-kit");

// James's research/spark, agent-sparks/sparks.js. A newer version is copied over the file and moves
// these two with DESIGN.md §2.10's revision in one commit; an edit in place fails here.
const VENDORED = {
  file: "src/spark-face/vendor/sparks.js",
  revision: "025b495c11406509389421d9c603d2fe08482469",
  sha256: "baa846eecc702dc4f7bcf3d1f7da20d1eb01051c87ce20685a29de1de6e67716",
} as const;

// James's research/spark, star-spark/engine.js: the hatch's falling star, vendored with its first user, the New spark
// sheet (SP-1c). It moves as the face's engine does: a newer file, these two and DESIGN.md §2.10 in one commit.
const VENDORED_STAR = {
  file: "src/spark-face/vendor/star-spark.js",
  revision: "025b495",
  sha256: "e4c142f2b52e8b52f4cda371232bda9aaa211c7c9535e07f18a63a19b0d9ead6",
} as const;

// The reduced-motion query is the test's to turn; every other query is the default's.
const reduce = {
  matches: false,
  listeners: new Set<() => void>(),
  turn(matches: boolean): void {
    this.matches = matches;
    for (const listener of this.listeners) listener();
  },
};
let engines: Sparklings;
beforeAll(async () => {
  const matchMedia = (query: string): MediaQueryList =>
    ({
      media: query,
      get matches() {
        return query === "(prefers-reduced-motion: reduce)" ? reduce.matches : false;
      },
      addEventListener: (_type: string, listener: () => void) => {
        if (query === "(prefers-reduced-motion: reduce)") reduce.listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void) => {
        reduce.listeners.delete(listener);
      },
    }) as unknown as MediaQueryList;
  Object.assign(globalThis, { matchMedia });
  engines = await loadSparklings();
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

async function draw(element: ReactElement): Promise<HTMLElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(element));
  const face = container.querySelector<HTMLElement>(".vf-spark-face");
  if (!face) throw new Error("no face drawn");
  return face;
}
const face = (props: SparkFaceProps): ReactElement => createElement(SparkFace, props);

describe("DESIGN.md §2.10 — the phone's face golden (IOS-12a, PC-D6 A)", () => {
  // The DNA the iOS port is held to (IOS-12b's `agentDNA` in Swift), over a byte-identical copy
  // `pnpm check:ios-fixtures` keeps. A row that fails here means the vendored engine moved: regenerate the golden on
  // purpose (`node packages/design-kit/scripts/spark-dna-golden.mjs`), never by hand, and the phone's copy with it.
  const GOLDEN = JSON.parse(readFileSync(join(KIT, "fixtures/spark-dna.golden.json"), "utf8")) as {
    seeds: Array<{ seed: number; dna: unknown; body: unknown; eyes: unknown }>;
    palettes: unknown[];
  };

  it("is what the engine deals for every seed: the DNA, the star's points and the eyes built from it", () => {
    expect(GOLDEN.seeds).toHaveLength(24);
    for (const row of GOLDEN.seeds) {
      const dna = engines.agentDNA(row.seed);
      expect(dna, `dna ${row.seed}`).toEqual(row.dna);
      expect(engines.makeBody(row.seed, dna.body), `body ${row.seed}`).toEqual(row.body);
      expect(engines.makeEyes(row.seed, dna.eyes), `eyes ${row.seed}`).toEqual(row.eyes);
    }
  });

  it("holds the twelve palettes a spark draws from, each its colours and its backdrop", () => {
    expect(GOLDEN.palettes).toEqual(
      engines.PALETTES.slice(0, 12).map(({ name, c, deep }) => ({ name, c, deep })),
    );
  });
});

describe("DESIGN.md §2.10 — the phone's flat star golden (IOS-12b, PC-D6 A)", () => {
  // The flat star the phone draws (IOS-12b's SparkFlatStar in Swift), over the kit's byte-identical copy: for each seed,
  // flat-star.ts's outline and eyes at each face scale, from the engine's body and eyes. A row that fails means the
  // engine or flat-star.ts moved: regenerate on purpose (`node packages/design-kit/scripts/spark-dna-golden.mjs`).
  const FLAT = JSON.parse(
    readFileSync(join(KIT, "fixtures/spark-flat-star.golden.json"), "utf8"),
  ) as {
    faceScales: number[];
    seeds: Array<{
      seed: number;
      outline: string;
      eyes: Array<{ faceScale: number; pair: unknown }>;
    }>;
  };

  it("is what flat-star.ts draws for every seed: the outline, and the eyes at every face scale", () => {
    expect(FLAT.faceScales).toEqual([1, 1.12, 1.25]);
    expect(FLAT.seeds).toHaveLength(24);
    for (const row of FLAT.seeds) {
      const dna = engines.agentDNA(row.seed);
      const body = engines.makeBody(row.seed, dna.body);
      const eyes = engines.makeEyes(row.seed, dna.eyes);
      expect(flatStar(body, eyes, 1).outline, `outline ${row.seed}`).toBe(row.outline);
      for (const { faceScale, pair } of row.eyes)
        expect(flatStar(body, eyes, faceScale).eyes, `eyes ${row.seed} at ${faceScale}`).toEqual(
          pair,
        );
    }
  });
});

describe("the vendored engine (DESIGN.md §2.10)", () => {
  it("is James's file byte for byte, at the revision §2.10 names", () => {
    const bytes = readFileSync(join(KIT, VENDORED.file));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(VENDORED.sha256);
    const design = readFileSync(join(REPO_ROOT, "DESIGN.md"), "utf8");
    expect(design).toContain(`(\`agent-sparks/sparks.js\` at \`${VENDORED.revision.slice(0, 7)}\``);
  });

  it("loads only on demand: a dynamic import on the page and one in the faces' worker, no static one, and the kit names it a side effect", () => {
    const pkg = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as {
      sideEffects: string[];
      exports: Record<string, string>;
    };
    expect(pkg.sideEffects).toContain("./src/spark-face/vendor/sparks.js");
    expect(pkg.exports["./spark-face"]).toBe("./src/spark-face/index.ts");
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? entry.name === "node_modules"
            ? []
            : sources(join(dir, entry.name))
          : /\.tsx?$/u.test(entry.name)
            ? [join(dir, entry.name)]
            : [],
      );
    // the page's (the flat star, the hatch, the desk's) and, since GP-5b, the worker's that draws the faces
    const dynamic: string[] = [];
    for (const file of [...sources(join(KIT, "src")), ...sources(join(PACKAGE_ROOT, "src"))]) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/(?:from|import)\s+"[^"]*vendor\/sparks(?:\.js)?"/u);
      const found = text.match(/import\("\.\.?\/vendor\/sparks\.js"\)/gu) ?? [];
      dynamic.push(...found.map(() => relative(KIT, file).split(sep).join("/")));
    }
    expect(dynamic.sort()).toEqual([
      "src/spark-face/engine.ts",
      "src/spark-face/gpu/stage-worker.ts",
    ]);
  });

  it("knows every status a spark wears, and a spark wears neither Coding nor Debugging", () => {
    const known = new Set(engines.STATUSES.map((status) => status.id));
    for (const { id } of SPARK_STATUSES) expect(known.has(id), id).toBe(true);
    const worn = new Set<string>(SPARK_STATUSES.map((status) => status.id));
    expect(worn.has("coding")).toBe(false);
    expect(worn.has("debugging")).toBe(false);
  });

  it("knows the rest a picture of the spark itself wears, which is no status and wears nothing (CF, 2026-12-16)", () => {
    const { EMOTIONS } = engines as unknown as {
      EMOTIONS: ReadonlyArray<{ readonly id: string; readonly r: Record<string, unknown> }>;
    };
    // a slow float, and no prop, accessory, badge or ring
    expect(EMOTIONS.find(({ id }) => id === SPARK_REST)?.r).toEqual({ motion: "float" });
    expect(SPARK_STATUSES.some(({ id }) => (id as string) === SPARK_REST)).toBe(false);
  });
});

describe("the statuses", () => {
  it("are §2.10's table: the same nineteen, the same words, the same four that need you", () => {
    const design = readFileSync(join(REPO_ROOT, "DESIGN.md"), "utf8");
    const from = design.indexOf("**The nineteen statuses.**");
    const to = design.indexOf("**Framed and free.**", from);
    expect(from).toBeGreaterThan(0);
    const rows = [
      ...design.slice(from, to).matchAll(/^\| `([a-z]+)` \| ([^|]+?) \| ([^|]+?) \|$/gmu),
    ];
    expect(rows.map(([, id, word]) => ({ id, word }))).toEqual(
      SPARK_STATUSES.map(({ id, word }) => ({ id, word })),
    );
    expect(
      rows.filter(([, , , means]) => means?.includes("(needs you)")).map(([, id]) => id),
    ).toEqual([...SPARK_NEEDS_YOU]);
  });
});

describe("the face", () => {
  it("is the flat star where the window has no WebGPU — its disc, its points, two pill eyes", async () => {
    const drawn = await draw(face({ seed: 7, status: "ready", size: 40 }));
    expect(drawn.dataset.drawn).toBe("flat");
    expect(drawn.dataset.framed).toBe("true");
    expect(drawn.style.getPropertyValue("--vf-spark-face-size")).toBe("40px");
    const svg = drawn.querySelector("svg.vf-spark-face-flat");
    expect(svg?.querySelector("circle.vf-spark-face-disc")).not.toBeNull();
    expect(svg?.querySelector("path.vf-spark-face-star")?.getAttribute("d")).toMatch(/^M.+Z$/u);
    expect(svg?.querySelectorAll("rect.vf-spark-face-eye")).toHaveLength(2);
    // its points are its DNA's: one curve per point
    const points = engines.makeBody(7, engines.agentDNA(7).body).pts.length;
    expect(svg?.querySelector("path")?.getAttribute("d")?.match(/Q/gu)).toHaveLength(points);
  });

  it("wears its palette's colours and nothing else (S-2)", async () => {
    const dna = engines.agentDNA(4211);
    const palette = engines.PALETTES[dna.palette];
    const drawn = await draw(face({ seed: 4211, status: "thinking", size: 64 }));
    const stops = [...drawn.querySelectorAll("stop")].map((stop) =>
      stop.getAttribute("stop-color"),
    );
    expect(stops).toEqual([palette?.c[1], palette?.c[2], palette?.c[3], ...(palette?.deep ?? [])]);
    expect(drawn.getAttribute("style")).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/iu);
  });

  it("is the star alone when free: no disc", async () => {
    const drawn = await draw(face({ seed: 7, status: "hello", size: 104, framed: false }));
    expect(drawn.dataset.framed).toBe("false");
    expect(drawn.querySelector("circle")).toBeNull();
    expect(drawn.querySelector("path.vf-spark-face-star")).not.toBeNull();
  });

  it("draws its eyes 1.25× at 32 px and below, and 1.12× up to 48 (they still read)", async () => {
    const eyeWidth = async (size: number): Promise<number> => {
      const drawn = await draw(face({ seed: 90210, status: "ready", size }));
      const width = Number(drawn.querySelector("rect")?.getAttribute("width"));
      await act(async () => root?.unmount());
      container?.remove();
      root = null;
      return width;
    };
    const full = await eyeWidth(64);
    expect((await eyeWidth(32)) / full).toBeCloseTo(1.25, 2);
    expect((await eyeWidth(40)) / full).toBeCloseTo(1.12, 2);
    expect((await eyeWidth(49)) / full).toBeCloseTo(1, 2);
  });

  it("is decorative beside its words, and named where it stands alone (S-3)", async () => {
    const beside = await draw(face({ seed: 7, status: "asking", size: 40 }));
    expect(beside.getAttribute("aria-hidden")).toBe("true");
    expect(beside.getAttribute("role")).toBeNull();
    await act(async () => root?.unmount());
    container?.remove();
    const alone = await draw(
      face({ seed: 7, status: "asking", size: 24, label: "Vela, Asking you" }),
    );
    expect(alone.getAttribute("role")).toBe("img");
    expect(alone.getAttribute("aria-label")).toBe("Vela, Asking you");
    expect(alone.getAttribute("aria-hidden")).toBeNull();
  });

  it("draws as the flat star inside its one adapter, and live where the window has no WebGPU", async () => {
    const flat = await draw(
      createElement(SparkFaceRenderer, {
        renderer: "flat",
        children: face({ seed: 7, status: "running", size: 40, live: true }),
      }),
    );
    expect(flat.dataset.drawn).toBe("flat");
    await act(async () => root?.unmount());
    container?.remove();
    // a stage is a plain element since GP-5b: no layer of its own, and its live face draws where it is
    const staged = await draw(
      createElement(SparkStage, {
        children: face({ seed: 7, status: "running", size: 40, live: true }),
      }),
    );
    const stage = staged.closest(".vf-spark-stage");
    expect(stage?.querySelector("canvas")).toBeNull();
    expect(stage?.children).toHaveLength(1);
    expect(staged.dataset.drawn).toBe("flat");
  });
});

describe("the face on WebGPU (GP-5b, 2026-12-03; DESIGN.md §2.10)", () => {
  /** A stand-in for the window's client: what it was handed and told, and its state and stills to say. */
  function fakeClient() {
    let state: SparkStageState = { phase: "waiting", generation: 0 };
    let room = 64;
    const listeners = new Set<() => void>();
    const mounts: {
      canvas: unknown;
      face: StageFace;
      words: string[];
      left: boolean;
      /** the worker says that its first frame is on its canvas */
      drew: () => void;
    }[] = [];
    const asked: { face: StillFace; answer: (url: string | null) => void }[] = [];
    const kept = new Map<string, string>();
    const client: SparkStageClient = {
      state: () => state,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      mountFace(canvas, face, drew) {
        if (mounts.filter((mount) => !mount.left).length >= room) return null;
        const mount = {
          canvas,
          face,
          words: [] as string[],
          left: false,
          drew: drew ?? (() => {}),
        };
        mounts.push(mount);
        const handle: LiveFaceHandle = {
          feel: (status) => mount.words.push(`feel ${status}`),
          ground: (cut) => mount.words.push(`ground ${cut.join(",")}`),
          size: (size) => mount.words.push(`size ${size}`),
          show: () => mount.words.push("show"),
          hide: () => mount.words.push("hide"),
          leave: () => {
            mount.left = true;
          },
        };
        return handle;
      },
      still: (face) =>
        new Promise((answer) => {
          asked.push({ face, answer });
        }),
      picture: () => Promise.resolve(null),
      kept: (face) => kept.get(`${face.seed}|${face.status}`),
    };
    return {
      client,
      mounts,
      asked,
      kept,
      set(next: Partial<SparkStageState>): void {
        state = { ...state, ...next };
        for (const listener of listeners) listener();
      },
      /** how many more faces it moves */
      room(more: number): void {
        room = mounts.filter((mount) => !mount.left).length + more;
      },
    };
  }
  const on = (fake: ReturnType<typeof fakeClient>, props: SparkFaceProps): ReactElement =>
    createElement(SparkStageClientProvider, { value: fake.client, children: face(props) });

  it("draws a live face on a canvas of its own, half again its box, handed to the client; waiting until it is ready", async () => {
    const fake = fakeClient();
    const drawn = await draw(on(fake, { seed: 7, status: "running", size: 40, live: true }));
    const canvas = drawn.querySelector("canvas.vf-spark-face-live");
    expect(canvas).not.toBeNull();
    expect(drawn.style.getPropertyValue("--vf-spark-face-room")).toBe("1.5");
    expect(fake.mounts).toHaveLength(1);
    expect(fake.mounts[0]?.canvas).toBe(canvas);
    // the page's own ground behind it, as its cut ring takes it
    expect(fake.mounts[0]?.face).toEqual({
      seed: 7,
      status: "running",
      size: 40,
      framed: true,
      cut: [1, 1, 1],
    });
    // the disc holds its place while the worker starts
    expect(drawn.dataset.drawn).toBe("waiting");
    await act(async () => fake.set({ phase: "ready" }));
    expect(drawn.dataset.drawn).toBe("stage");
    expect(fake.asked).toHaveLength(0);
    // the canvas is the room's size, centred on the box, framed or free, and takes no pointer
    const css = readFileSync(join(KIT, "src/spark-face/spark-face.css"), "utf8");
    expect(css).toMatch(
      /\.vf-spark-face-live \{\s*position: absolute;\s*inset: calc\(\(1 - var\(--vf-spark-face-room\)\) \/ 2 \* 100%\);\s*inline-size: calc\(var\(--vf-spark-face-room\) \* 100%\);\s*block-size: calc\(var\(--vf-spark-face-room\) \* 100%\);\s*pointer-events: none;\s*\}/u,
    );
    expect(css).not.toMatch(/vf-spark-still-canvas|vf-spark-stage-layer/u);
    // a still's picture has the same room, framed or free, so its ring and its badge are whole (SF-D1), and the app's
    // reset, which holds an img to its container's width, does not squash it
    expect(css).toMatch(
      /\n\.vf-spark-face-picture \{\s*position: absolute;\s*inset: calc\(\(1 - var\(--vf-spark-face-room\)\) \/ 2 \* 100%\);\s*inline-size: calc\(var\(--vf-spark-face-room\) \* 100%\);\s*block-size: calc\(var\(--vf-spark-face-room\) \* 100%\);\s*max-inline-size: none;/u,
    );
  });

  /** The kit's own rule for a face on its way (spark-face.css), which a test's document does not load: the box wears
   * the inset fill, here a colour no ground has. */
  function waitingFill(): () => void {
    const sheet = document.createElement("style");
    sheet.textContent =
      '.vf-spark-face[data-framed="true"][data-drawn="waiting"] { background-color: rgb(200, 100, 50); }';
    document.head.append(sheet);
    return () => sheet.remove();
  }
  const GROUND = [10 / 255, 20 / 255, 30 / 255];
  const onGround = (fake: ReturnType<typeof fakeClient>, props: SparkFaceProps): ReactElement =>
    createElement("div", { style: { backgroundColor: "rgb(10, 20, 30)" } }, on(fake, props));

  it("reads its ground from what is behind it, never from its own box's waiting fill (GP-5c)", async () => {
    const lift = waitingFill();
    try {
      const fake = fakeClient();
      const drawn = await draw(onGround(fake, { seed: 7, status: "ready", size: 40 }));
      // on its way: the box wears the fill, and the still it asks for is cut from the ground behind the box
      expect(drawn.dataset.drawn).toBe("waiting");
      expect(getComputedStyle(drawn).backgroundColor).toBe("rgb(200, 100, 50)");
      expect(fake.asked.map((still) => still.face.cut)).toEqual([GROUND]);
      // and a live face's ground the same
      const live = fakeClient();
      await draw(onGround(live, { seed: 7, status: "running", size: 40, live: true }));
      expect(live.mounts[0]?.face.cut).toEqual(GROUND);
    } finally {
      lift();
    }
  });

  it("keeps the picture it shows while the next is made, and asks once: a still that arrives starts no round of asks (GP-5c)", async () => {
    const lift = waitingFill();
    try {
      const fake = fakeClient();
      const props: SparkFaceProps = { seed: 7, status: "ready", size: 40 };
      const drawn = await draw(onGround(fake, props));
      expect(fake.asked).toHaveLength(1);
      // the still arrives: the box sheds its fill, and nothing is asked again (its ground did not move)
      await act(async () => fake.asked[0]?.answer("blob:ready"));
      expect(drawn.dataset.drawn).toBe("still");
      expect(drawn.querySelector("img")?.getAttribute("src")).toBe("blob:ready");
      expect(fake.asked).toHaveLength(1);
      // a new status is a new picture: the one shown stands until it is made, never the disc in between
      await act(() => root?.render(onGround(fake, { ...props, status: "hello" })));
      expect(fake.asked.map((still) => still.face.status)).toEqual(["ready", "hello"]);
      expect(drawn.dataset.drawn).toBe("still");
      expect(drawn.querySelector("img")?.getAttribute("src")).toBe("blob:ready");
      await act(async () => fake.asked[1]?.answer("blob:hello"));
      expect(drawn.querySelector("img")?.getAttribute("src")).toBe("blob:hello");
      // two asked in a row, and the first is answered last: it is no longer the face's
      await act(() => root?.render(onGround(fake, { ...props, status: "running" })));
      await act(() => root?.render(onGround(fake, { ...props, status: "success" })));
      await act(async () => fake.asked[3]?.answer("blob:success"));
      await act(async () => fake.asked[2]?.answer("blob:running"));
      expect(drawn.querySelector("img")?.getAttribute("src")).toBe("blob:success");
      // another face in the same place is never shown the first one's picture
      await act(() => root?.render(onGround(fake, { ...props, seed: 8 })));
      expect(drawn.dataset.drawn).toBe("waiting");
      expect(drawn.querySelector("img")).toBeNull();
    } finally {
      lift();
    }
  });

  it("keeps the picture it rested in until its canvas is drawn, and rests in it again: never a blank as it starts to move (SA-2, 2026-12-25)", async () => {
    const fake = fakeClient();
    fake.kept.set("7|ready", "blob:kept-7");
    fake.kept.set("8|ready", "blob:kept-8");
    await act(async () => fake.set({ phase: "ready" }));
    const props: SparkFaceProps = { seed: 7, status: "ready", size: 38 };
    const shows = (drawn: HTMLElement) => [
      drawn.dataset.drawn,
      drawn.querySelector("img")?.getAttribute("src"),
      drawn.querySelectorAll("canvas").length,
    ];
    const drawn = await draw(on(fake, props));
    expect(shows(drawn)).toEqual(["still", "blob:kept-7", 0]);
    // the pointer reaches it: its canvas is handed over, and holds nothing until the worker says so
    await act(async () => root?.render(on(fake, { ...props, live: true })));
    expect(shows(drawn)).toEqual(["still", "blob:kept-7", 1]);
    await act(async () => fake.mounts[0]?.drew());
    expect(shows(drawn)).toEqual(["stage", undefined, 1]);
    // it goes: the picture is back with it, and the next time stands again until the next canvas is drawn
    await act(async () => root?.render(on(fake, props)));
    expect(shows(drawn)).toEqual(["still", "blob:kept-7", 0]);
    await act(async () => root?.render(on(fake, { ...props, live: true })));
    expect(shows(drawn)).toEqual(["still", "blob:kept-7", 1]);
    // another face in the same place never waits behind the first one's picture
    await act(async () => root?.render(on(fake, { ...props, seed: 8, live: true })));
    expect(shows(drawn)).toEqual(["stage", undefined, 1]);
  });

  it("says what changes: on screen by its own observer, a new status, a new size; and leaves when it goes", async () => {
    const fake = fakeClient();
    const seen: { callback: (entries: { isIntersecting: boolean }[]) => void; target?: Element }[] =
      [];
    const kept = globalThis.IntersectionObserver;
    Object.assign(globalThis, {
      IntersectionObserver: class {
        readonly record: (typeof seen)[number];
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          this.record = { callback };
          seen.push(this.record);
        }
        observe(target: Element) {
          this.record.target = target;
        }
        disconnect() {}
      },
    });
    try {
      const props: SparkFaceProps = { seed: 7, status: "running", size: 40, live: true };
      const drawn = await draw(on(fake, props));
      expect(seen[0]?.target).toBe(drawn.querySelector("canvas"));
      await act(async () => seen[0]?.callback([{ isIntersecting: true }]));
      await act(async () => seen[0]?.callback([{ isIntersecting: false }]));
      await act(async () => root?.render(on(fake, { ...props, status: "success" })));
      await act(async () => root?.render(on(fake, { ...props, status: "success", size: 48 })));
      // a ground its render reads anew (a selected row), said once; the one it mounted on is not said again
      container?.style.setProperty("background-color", "rgb(0, 0, 0)");
      await act(async () => root?.render(on(fake, { ...props, status: "success", size: 48 })));
      await act(async () => root?.render(on(fake, { ...props, status: "success", size: 48 })));
      expect(fake.mounts).toHaveLength(1);
      expect(fake.mounts[0]?.words).toEqual([
        "show",
        "hide",
        "feel success",
        "size 48",
        "ground 0,0,0",
      ]);
      await act(async () => root?.unmount());
      root = null;
      expect(fake.mounts[0]?.left).toBe(true);
    } finally {
      Object.assign(globalThis, { IntersectionObserver: kept });
    }
  });

  it("mounts again on a fresh canvas when its device was lost: a canvas handed over is never handed again", async () => {
    const fake = fakeClient();
    const drawn = await draw(on(fake, { seed: 7, status: "running", size: 40, live: true }));
    await act(async () => fake.set({ phase: "ready", generation: 1 }));
    expect(fake.mounts).toHaveLength(2);
    expect(fake.mounts[0]?.left).toBe(true);
    expect(fake.mounts[1]?.canvas).not.toBe(fake.mounts[0]?.canvas);
    expect(drawn.querySelectorAll("canvas")).toHaveLength(1);
    expect(drawn.querySelector("canvas")).toBe(fake.mounts[1]?.canvas);
  });

  it("is a still past the window's 64 live faces, until it is live again after a rest", async () => {
    const fake = fakeClient();
    fake.room(0);
    const props: SparkFaceProps = { seed: 7, status: "running", size: 40, live: true };
    const drawn = await draw(on(fake, props));
    expect(drawn.querySelector("canvas")).toBeNull();
    expect(fake.asked.map(({ face }) => face.seed)).toEqual([7]);
    await act(async () => fake.asked[0]?.answer("blob:still-7"));
    expect(drawn.dataset.drawn).toBe("still");
    // a face leaves the window's 64; this one rests, then works again, and moves
    fake.room(1);
    await act(async () => root?.render(on(fake, { ...props, status: "success", live: false })));
    await act(async () => root?.render(on(fake, props)));
    expect(fake.mounts).toHaveLength(1);
    expect(drawn.querySelector("canvas")).toBe(fake.mounts[0]?.canvas);
  });

  it("shows a still as a picture, waiting while it is on its way, and a kept one at once", async () => {
    const fake = fakeClient();
    const drawn = await draw(on(fake, { seed: 7, status: "ready", size: 28 }));
    expect(drawn.dataset.drawn).toBe("waiting");
    expect(drawn.querySelector("img")).toBeNull();
    expect(fake.asked.map(({ face }) => face)).toEqual([
      { seed: 7, status: "ready", size: 28, framed: true, cut: [1, 1, 1], props: undefined },
    ]);
    await act(async () => fake.asked[0]?.answer("blob:still-7"));
    expect(drawn.dataset.drawn).toBe("still");
    expect(drawn.querySelector("img.vf-spark-face-picture")?.getAttribute("src")).toBe(
      "blob:still-7",
    );
    await act(async () => root?.unmount());
    container?.remove();
    fake.kept.set("8|ready", "blob:kept-8");
    const kept = await draw(on(fake, { seed: 8, status: "ready", size: 28 }));
    expect(kept.dataset.drawn).toBe("still");
    expect(kept.querySelector("img")?.getAttribute("src")).toBe("blob:kept-8");
    expect(fake.asked).toHaveLength(1);
  });

  it("is the flat star where no still could be made, and where the client says the faces are flat", async () => {
    const fake = fakeClient();
    const drawn = await draw(on(fake, { seed: 7, status: "ready", size: 28 }));
    await act(async () => fake.asked[0]?.answer(null));
    expect(drawn.dataset.drawn).toBe("flat");
    await act(async () => root?.unmount());
    container?.remove();
    const live = await draw(on(fake, { seed: 7, status: "running", size: 40, live: true }));
    await act(async () => fake.set({ phase: "flat" }));
    expect(live.querySelector("canvas")).toBeNull();
    expect(live.dataset.drawn).toBe("flat");
    expect(fake.mounts[0]?.left).toBe(true);
  });
});

describe("reduced motion (M6)", () => {
  it("sets the engine's motions aside while the preference holds, and gives them back when it lifts", () => {
    const hop = (): object => engines.MOTION.hop?.(0.4, 0.4, 0) ?? {};
    expect(Object.keys(hop()).length).toBeGreaterThan(0);
    reduce.turn(true);
    expect(hop()).toEqual({});
    reduce.turn(false);
    expect(Object.keys(hop()).length).toBeGreaterThan(0);
  });
});

describe("the hatch's star engine (DESIGN.md §2.10; SP-1c)", () => {
  it("is James's file byte for byte, at the revision §2.10 names", () => {
    const bytes = readFileSync(join(KIT, VENDORED_STAR.file));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(VENDORED_STAR.sha256);
    const design = readFileSync(join(REPO_ROOT, "DESIGN.md"), "utf8");
    expect(design).toContain(`(\`star-spark/engine.js\` at \`${VENDORED_STAR.revision}\``);
  });

  it("loads only on demand: one dynamic import, by the hatch, no static one, and the kit names it a side effect", () => {
    const pkg = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as {
      sideEffects: string[];
    };
    expect(pkg.sideEffects).toContain("./src/spark-face/vendor/star-spark.js");
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? entry.name === "node_modules"
            ? []
            : sources(join(dir, entry.name))
          : /\.tsx?$/u.test(entry.name)
            ? [join(dir, entry.name)]
            : [],
      );
    let dynamic = 0;
    for (const file of [...sources(join(KIT, "src")), ...sources(join(PACKAGE_ROOT, "src"))]) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/(?:from|import)\s+"[^"]*vendor\/star-spark(?:\.js)?"/u);
      dynamic += (text.match(/import\("\.\/vendor\/star-spark\.js"\)/gu) ?? []).length;
    }
    expect(dynamic).toBe(1);
  });
});

describe('the hatch (DESIGN.md §2.10 "The hatch")', () => {
  async function hatch(element: ReactElement): Promise<HTMLElement> {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(element));
    const drawn = container.querySelector<HTMLElement>(".vf-spark-hatch");
    if (!drawn) throw new Error("no hatch drawn");
    // its engines load on demand; a window with no WebGL2 has neither, and the hatch says so
    for (let tries = 0; tries < 50 && drawn.dataset.hatch === "loading"; tries += 1)
      await act(async () => new Promise((settle) => setTimeout(settle, 10)));
    return drawn;
  }

  it("is the flat star on the night's ground where the window has no WebGL2 — never a blank", async () => {
    const drawn = await hatch(createElement(SparkHatch, { seed: 7, play: 1 }));
    expect(drawn.dataset.hatch).toBe("flat");
    const still = drawn.querySelector<HTMLElement>(".vf-spark-hatch-still .vf-spark-face");
    expect(still?.dataset.drawn).toBe("flat");
    expect(still?.dataset.framed).toBe("false");
    expect(still?.style.getPropertyValue("--vf-spark-face-size")).toBe("104px");
    expect(drawn.querySelector("canvas")).toBeNull();
  });

  it("flies nowhere where nothing can fly: the face's flight resolves at once", async () => {
    const ref = createRef<SparkHatchHandle>();
    await hatch(createElement(SparkHatch, { seed: 7, play: 1, ref }));
    const target = document.createElement("span");
    document.body.appendChild(target);
    await expect(ref.current?.fly(target)).resolves.toBeUndefined();
    expect(document.querySelector(".vf-spark-hatch-flight")).toBeNull();
    target.remove();
  });
});

describe("the kit's spark-face sources", () => {
  it("hold no colour literal of any spelling: the palettes are the engine's data", () => {
    const dir = join(KIT, "src/spark-face");
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.(?:tsx?|css)$/u.test(file) && !file.startsWith(join("vendor", "sparks.js")),
    );
    expect(files.length).toBeGreaterThan(5);
    for (const file of files)
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(
        /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/iu,
      );
  });
});
