import { Camera, type CanvasEngine } from "@vibecook/ice";
import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import { type ReactElement, useCallback, useEffect } from "react";
import { DESK_GLASS_LAYERS } from "../field/desk/glass/DeskGlassInTheFrame";
import { createDeskGlass } from "../field/desk/glass/desk-glass-carrier";
import { type AtWorkDeskCounts, AtWorkDeskScene } from "./AtWorkPreview";
import { ChatPreview } from "./ChatPreview";
import { ComposerLinePlate } from "./ComposerLinePreview";
import { CHAT_STATES, type ChatState } from "./chat-fixtures";
import type { PreviewDesk } from "./DeskPreview";
import { HeadPlate } from "./HeadPreview";

// THE GPU PIECES' LAB (GP-0, 2026-12-03; docs/UI_SYSTEM.md). The catalog's page with `?lab=<scene>` in its address
// mounts ONE scene alone, filling the window, in place of the catalog: a shipping view on its catalog fixture, with
// nothing else on the page to draw. `scripts/perf-gpu-pieces.mjs` opens it in two builds, a base and a change, and
// reads what the scene costs in each (the main thread's work, the renderer's and the GPU process's share of a core,
// the frames, and every canvas's size). The scenes are the pieces the window draws on a GPU surface of their own:
//
//   chat      Chat's panel (`ChatPreview`, any of its states by `&state=`): live faces on their stage, the stills, and
//             with no thread chosen the night.
//   chrome    the head and the line over a ground that moves, as a desk under a pan does: what the floating pieces'
//             material costs each frame.
//   desk      the catalog's fixture desk at the window's size with at-work marks on three notes (one reading, one
//             needing you, a spark's live star), drawn by their pass in the desk's own frame: what a moving mark costs
//             the desk (GP-6e, 2026-12-04). `&marks=` reads that cost apart (GP-6g): `none` is the same desk and
//             notes with no mark (the desk at rest), `one` the reading note's mark alone (no ring, no live star),
//             `ring` the note that needs you alone (its ring out), `spark` the spark's own note alone (its ink and
//             its live star; GP-8), `dom` all three in their DOM form (no desk asked for the pass). `&load=N` lays N
//             more notes on the desk, unmarked, in rows across the window (GP-9): a desk whose own picture costs
//             something to draw, where a frame that redraws it and one that does not can be told apart.
//   glass     the desk scene's live desk (its marks and `&load=N` as it takes them) with the shipping head and line over
//             it as the chrome scene mounts them, their liquid glass drawn by the desk's own frame (LG-2b, 2026-12-06;
//             DESIGN.md §5 "The glass in the desk's frame"). `&pan=1` moves the desk's camera steadily by the door a
//             host moves it with (`ops.panTo`), so the desk redraws every frame. `&by=` says who draws the glass:
//             `frame` (the default) gives the page the carrier, so the desk's over pass draws it; `lens` never gives
//             one, so the browser's lens bends the canvas under each piece (LG-2a's); `none` mounts no piece at all.
//             The runner's `--b-query` reads one build against itself: `--scenes "glass?pan=1&by=lens" --b-query
//             "&by=frame"`.
//             `&by=seam` (LG-2b, 2026-12-07): the pieces in the lens and, on the desk, an over pass that asks for
//             the frame and draws nothing: what handing the frame costs, apart from what the glass draws with it.
//   blank     nothing at all: what the lab's own window and its frame count cost, the floor under every other scene.
//
// A scene is the catalog's own plate, so it is the product's markup and CSS by the catalog's law; the lab adds only
// the window-sized box (`styles/gpu-lab.css`). `&theme=dark` turns the page's theme. `&faces=flat` draws every face
// as the flat star (the face's own adapter), so a scene can be read without the star engine: what is left is what
// everything else on the plate costs.

export const GPU_LAB_SCENES = ["chat", "chrome", "desk", "glass", "blank"] as const;
export type GpuLabScene = (typeof GPU_LAB_SCENES)[number];

/** The desk scene's marks (GP-6g, GP-8, 2026-12-04): all three, each of the three alone (the reading one, the one
 * that needs you, the spark's own), none, or all in their DOM form. */
export const GPU_LAB_MARKS = ["all", "one", "ring", "spark", "none", "dom"] as const;
export type GpuLabMarks = (typeof GPU_LAB_MARKS)[number];

/** The most notes `&load=` lays (GP-9). */
export const GPU_LAB_MOST_LOAD = 400;

/** Who draws the glass scene's glass (LG-2b): the desk's frame (the carrier given), the browser's lens (none given), or
 * nobody (no piece mounted). */
export const GPU_LAB_GLASS_BY = ["frame", "lens", "none", "seam"] as const;
export type GpuLabGlassBy = (typeof GPU_LAB_GLASS_BY)[number];

/** The glass scene's pan (LG-2b): the camera swung across this many world units each way, once in this many ms — a
 * move every frame, the notes kept in view. */
export const GPU_LAB_PAN = { reach: 160, periodMs: 6_000 } as const;

export interface GpuLabAsk {
  readonly scene: GpuLabScene;
  /** Chat's state where the scene is Chat; the list where the address names none it knows */
  readonly chat: ChatState;
  readonly dark: boolean;
  /** every face the flat star: the scene without the star engine */
  readonly flatFaces: boolean;
  /** the desk scene's marks; all of them where the address names none it knows */
  readonly marks: GpuLabMarks;
  /** the desk scene's further notes, unmarked (GP-9); none where the address names no count */
  readonly load: number;
  /** the glass scene's camera moves every frame (`&pan=1`) */
  readonly pan: boolean;
  /** who draws the glass scene's glass; the frame where the address names none it knows */
  readonly by: GpuLabGlassBy;
}

/** `&load=`'s count: a whole number from 0 to the most, 0 for anything else. PURE. */
function loadOf(word: string | null): number {
  if (word === null || !/^\d+$/.test(word)) return 0;
  return Math.min(Number(word), GPU_LAB_MOST_LOAD);
}

/** What a page's query asks of the lab, or null where it asks for the catalog. A name given twice is read at its last
 * (LG-2b: the runner's `--b-query` appends to a scene's query in its B arm alone, and must win). PURE. */
export function gpuLabAskOf(search: string): GpuLabAsk | null {
  const query = new URLSearchParams(search);
  const get = (name: string): string | null => query.getAll(name).at(-1) ?? null;
  const scene = GPU_LAB_SCENES.find((each) => each === get("lab"));
  if (scene === undefined) return null;
  const chat = CHAT_STATES.find((each) => each === get("state")) ?? "list";
  return {
    scene,
    chat,
    dark: get("theme") === "dark",
    flatFaces: get("faces") === "flat",
    marks: GPU_LAB_MARKS.find((each) => each === get("marks")) ?? "all",
    load: loadOf(get("load")),
    pan: get("pan") === "1",
    by: GPU_LAB_GLASS_BY.find((each) => each === get("by")) ?? "frame",
  };
}

/** GP-9 (2026-12-04): the desk scene's counts on the page's own door, `globalThis.__vfGpuLab.counts()`, which the
 * runner's main reads at both ends of its span (`scripts/perf-gpu-pieces-main.cjs`); gone with the desk. */
function publishDeskCounts(read: (() => AtWorkDeskCounts) | null): void {
  const page = globalThis as { __vfGpuLab?: { counts: () => AtWorkDeskCounts } };
  if (read === null) delete page.__vfGpuLab;
  else page.__vfGpuLab = { counts: read };
}

export function GpuLab({ ask }: { ask: GpuLabAsk }): ReactElement {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", ask.dark);
    root.setAttribute("data-theme", ask.dark ? "dark" : "light");
  }, [ask.dark]);
  return (
    <SparkFaceRenderer renderer={ask.flatFaces ? "flat" : "auto"}>
      <GpuLabScene ask={ask} />
    </SparkFaceRenderer>
  );
}

function GpuLabScene({ ask }: { ask: GpuLabAsk }): ReactElement {
  return (
    <div className="vf-ds-gpu-lab" data-scene={ask.scene}>
      {ask.scene === "chat" ? (
        <div className="vf-ds-chat-plate" data-state={ask.chat}>
          <ChatPreview state={ask.chat} />
        </div>
      ) : ask.scene === "chrome" ? (
        <>
          <div className="vf-ds-gpu-lab__ground" aria-hidden="true" />
          <HeadPlate state="top" />
          <ComposerLinePlate state="rest" />
        </>
      ) : ask.scene === "desk" ? (
        <AtWorkDeskScene
          dark={ask.dark}
          marks={ask.marks}
          load={ask.load}
          onCounts={publishDeskCounts}
        />
      ) : ask.scene === "glass" ? (
        <GlassScene ask={ask} />
      ) : null}
    </div>
  );
}

/** LG-2b (2026-12-06): the camera swung steadily by the host's own door, a step each animation frame. Returns the stop. */
function panSteadily(engine: CanvasEngine): () => void {
  const camera = engine.world.getResource(Camera);
  const x = camera?.x ?? 0;
  const y = camera?.y ?? 0;
  const start = performance.now();
  let frame = 0;
  const step = (now: number): void => {
    const turn = ((now - start) / GPU_LAB_PAN.periodMs) * 2 * Math.PI;
    engine.ops.panTo(x + GPU_LAB_PAN.reach * Math.sin(turn), y);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/** LG-2b (2026-12-07): the desk's over-pass seam ALONE — a pass that asks for the frame and draws nothing — so the lab
 * can read what handing the frame costs apart from what the glass draws with it (`&by=seam`; the pieces wear the lens). */
function seamAlone(desk: PreviewDesk): () => void {
  const door = desk.handle.overPass({
    name: "lab-seam",
    create: async () => ({ prepare: () => 1, draw: () => undefined, dispose: () => undefined }),
  });
  return () => door.remove();
}

/** THE GLASS SCENE (LG-2b): the desk scene's desk, the head and the line over it, and — by the frame — the page's one
 * glass carrier on that desk, as the Canvas stage gives the product's. */
function GlassScene({ ask }: { ask: GpuLabAsk }): ReactElement {
  const { pan, by } = ask;
  const onLaid = useCallback(
    (desk: PreviewDesk): (() => void) => {
      const stopPan = pan ? panSteadily(desk.engine) : () => undefined;
      const takeGlass =
        by === "frame"
          ? createDeskGlass({
              document,
              current: () => desk,
              subscribe: () => () => undefined,
              layers: () => document.querySelectorAll<HTMLElement>(DESK_GLASS_LAYERS),
            }).attach()
          : by === "seam"
            ? seamAlone(desk)
            : () => undefined;
      return () => {
        takeGlass();
        stopPan();
      };
    },
    [pan, by],
  );
  return (
    <>
      <AtWorkDeskScene
        dark={ask.dark}
        marks={ask.marks}
        load={ask.load}
        onCounts={publishDeskCounts}
        onLaid={onLaid}
      />
      {by === "none" ? null : (
        <>
          <HeadPlate state="top" />
          <ComposerLinePlate state="rest" />
        </>
      )}
    </>
  );
}
