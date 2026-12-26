// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-26) — THE CATALOG'S PLATES OF THE SPARKS' ROW (DESIGN.md §8 "The sparks' row", "A spark's chat, over any
 * view"; docs/UI_SYSTEM.md): one spark, one star. The row and the chat that hangs from it are read from one list, and the
 * walls of ui-system-boundaries.test hold the fixture's text to that. Here the plates are drawn and their stars pressed:
 * under each star stands its own spark's chat, by the same name, the same status and the same face.
 */
import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it } from "vitest";
import {
  type SparkStageClient,
  SparkStageClientProvider,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import {
  SPARKS_ROW_STATES,
  SparksRowPlate,
  type SparksRowState,
} from "../src/design-system/SparksRowPreview";
import { standConversationLayout } from "./conversation-layout";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// the thread is its own chunk: fetched once here, as the window fetches it at its first idle moment
beforeAll(async () => {
  await import("../src/chat/ThreadConversation");
});

const READY = { phase: "ready", generation: 0 } as const;
/** A stage on which every face is a still already made, whose picture says its seed. */
const STAGE: SparkStageClient = {
  state: () => READY,
  subscribe: () => () => undefined,
  mountFace: () => null,
  still: async () => null,
  picture: async () => null,
  kept: ({ seed }) => `face:${seed}`,
};

let root: Root | null = null;
let host: HTMLElement;
let layout: () => void;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  layout();
});

async function settle(): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function stand(state: SparksRowState): Promise<void> {
  layout = standConversationLayout();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <SparkFaceRenderer renderer="auto">
        <SparkStageClientProvider value={STAGE}>
          <SparksRowPlate state={state} dark={false} />
        </SparkStageClientProvider>
      </SparkFaceRenderer>,
    ),
  );
  await settle();
}

const facesIn = (it: Element | null | undefined): (string | null)[] =>
  [...(it?.querySelectorAll(".vf-spark-face-picture") ?? [])].map((face) =>
    face.getAttribute("src"),
  );
/** The stars that stand in the row, left to right. */
const stars = (): HTMLElement[] =>
  (host.querySelector(".vf-sparks-row")?.getAttribute("aria-owns") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id) as HTMLElement);
const ringed = (): HTMLElement | undefined => stars().find((star) => star.dataset.open === "true");
/** Whose chat stands in the glass, by the glass's name and by its head's, the status under it, and every face in the
 * thread. */
function chat() {
  const glass = host.querySelector('.vf-small-chat-glass[data-open="true"]');
  return {
    glass: glass?.getAttribute("aria-label"),
    head: glass?.querySelector(".vf-small-chat-head .vf-chat-thread-name")?.textContent,
    status: glass?.querySelector(".vf-small-chat-status")?.textContent,
    faces: [...new Set(facesIn(glass))],
  };
}
/** The same of the spark whose star is pressed, by the star. A thread History doesn't hold wears no face. */
function under(star: HTMLElement) {
  const [glass = "", status] = (star.getAttribute("aria-label") ?? "").split(", ");
  const held = host.querySelector('.vf-small-chat-glass [data-honest="not-held"]') === null;
  return { glass, head: glass.replace("'s chat", ""), status, faces: held ? facesIn(star) : [] };
}

it.each(SPARKS_ROW_STATES)(
  "opens under each star its own spark's chat, by one name, one status and one face: the %s plate",
  async (state) => {
    await stand(state);
    const open = ringed();
    if (open !== undefined) expect(chat()).toEqual(under(open));
    // the one that isn't pinned leaves the row as another's chat opens
    const others = stars().filter((star) => star !== open);
    expect(others.length).toBeGreaterThan(2);
    let faces = 0;
    for (const star of others) {
      await act(async () => star.click());
      await settle();
      expect(ringed()).toBe(star);
      expect(chat()).toEqual(under(star));
      faces += chat().faces.length;
    }
    // the faces were there to compare, and no two sparks wear one
    expect(faces).toBeGreaterThan(1);
    expect(new Set(others.flatMap(facesIn)).size).toBe(others.length);
  },
);
