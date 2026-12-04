import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import { type ReactElement, useEffect } from "react";
import { type AtWorkDeskCounts, AtWorkDeskScene } from "./AtWorkPreview";
import { ChatPreview } from "./ChatPreview";
import { ComposerLinePlate } from "./ComposerLinePreview";
import { CHAT_STATES, type ChatState } from "./chat-fixtures";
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
//   blank     nothing at all: what the lab's own window and its frame count cost, the floor under every other scene.
//
// A scene is the catalog's own plate, so it is the product's markup and CSS by the catalog's law; the lab adds only
// the window-sized box (`styles/gpu-lab.css`). `&theme=dark` turns the page's theme. `&faces=flat` draws every face
// as the flat star (the face's own adapter), so a scene can be read without the star engine: what is left is what
// everything else on the plate costs.

export const GPU_LAB_SCENES = ["chat", "chrome", "desk", "blank"] as const;
export type GpuLabScene = (typeof GPU_LAB_SCENES)[number];

/** The desk scene's marks (GP-6g, GP-8, 2026-12-04): all three, each of the three alone (the reading one, the one
 * that needs you, the spark's own), none, or all in their DOM form. */
export const GPU_LAB_MARKS = ["all", "one", "ring", "spark", "none", "dom"] as const;
export type GpuLabMarks = (typeof GPU_LAB_MARKS)[number];

/** The most notes `&load=` lays (GP-9). */
export const GPU_LAB_MOST_LOAD = 400;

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
}

/** `&load=`'s count: a whole number from 0 to the most, 0 for anything else. PURE. */
function loadOf(word: string | null): number {
  if (word === null || !/^\d+$/.test(word)) return 0;
  return Math.min(Number(word), GPU_LAB_MOST_LOAD);
}

/** What a page's query asks of the lab, or null where it asks for the catalog. PURE. */
export function gpuLabAskOf(search: string): GpuLabAsk | null {
  const query = new URLSearchParams(search);
  const scene = GPU_LAB_SCENES.find((each) => each === query.get("lab"));
  if (scene === undefined) return null;
  const chat = CHAT_STATES.find((each) => each === query.get("state")) ?? "list";
  return {
    scene,
    chat,
    dark: query.get("theme") === "dark",
    flatFaces: query.get("faces") === "flat",
    marks: GPU_LAB_MARKS.find((each) => each === query.get("marks")) ?? "all",
    load: loadOf(query.get("load")),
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
      ) : null}
    </div>
  );
}
