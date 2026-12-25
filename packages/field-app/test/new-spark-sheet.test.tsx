// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  type AgentFieldRow,
  type AgentModelsResult,
  type AgentProfileSet,
  type AgentProviderSummary,
  type FrameView,
  type SparkId,
  type SparkSummary,
} from "@vibefield/contracts";
import { act, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewSparkSheet } from "../src/chat/NewSparkSheet";
import type { NewSparkPort } from "../src/chat/new-spark";
import {
  type SparksPort,
  startSparksFeed,
  takeFirstJob,
  useChooseRequest,
} from "../src/chat/sparks-feed";
import { STARTERS, type Starter } from "../src/chat/thread-items";
import { FIXTURE_NATIVE, FIXTURE_WORK } from "../src/design-system/profiles-fixtures";
import {
  foldSmallChat,
  letGoSmallChat,
  openSmallChat,
  resetSmallChatForTest,
  smallChatNow,
} from "../src/frame/sparks/small-chat";
import { resetActiveViewForTest, subscribeActiveView } from "../src/frame/view-state";
import { type FieldHost, setHost } from "../src/host";

// THE NEW SPARK SHEET (SP-1c; DESIGN.md §8 "The New spark sheet"), through the shipping controller and view over a
// stub of its doors: it opens holding a suggested name, selected; ↻ deals another face; the agent menu reads its
// agent's picker once; Create hatches what it asked, flies the face to its row and folds, or opens the spark's chat over
// the view the window shows by then; a refusal is said where the sheet asked; Esc folds the menu, then the sheet; and a
// folded sheet stays for its leave.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const THINKER = AGENT_CATALOG[0];
const OTHER = AGENT_CATALOG[2];

const PROVIDERS: AgentProviderSummary[] = [
  {
    id: THINKER.id,
    label: THINKER.label,
    available: true,
    resumable: true,
    personas: [],
    briefing: {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    },
    // CP-5a: the catalog's claim as fieldd answers it, which the menu reads
    offers: { spawn: true, spark: true },
  },
  {
    id: OTHER.id,
    label: OTHER.label,
    available: true,
    resumable: false,
    personas: [],
    offers: { spawn: true, spark: false },
  },
];

const MODELS: AgentModelsResult = {
  provider: THINKER.id,
  profileSet: FIXTURE_NATIVE.id,
  catalog: {
    provider: THINKER.id,
    cwd: "/fixture",
    observedAt: "2026-10-31T09:00:00.000Z",
    source: { kind: "native-protocol", freshness: "live" },
    completeness: "complete",
    customModels: false,
    models: [
      {
        id: "deep",
        label: "Deep",
        controls: [
          {
            id: "effort",
            label: "Effort",
            role: "effort",
            values: [
              { id: "low", label: "Low" },
              { id: "high", label: "High" },
            ],
          },
        ],
      },
    ],
  },
  refreshing: false,
};

function sparkOf(params: Parameters<NewSparkPort["hatch"]>[0]): SparkSummary {
  return {
    id: `sp-${params.name.toLowerCase()}`,
    name: params.name,
    face: { seed: params.face.seed },
    agent: params.agent,
    profiles: [...params.profiles],
    thinksUnder: params.thinksUnder,
    folder: `/fixture/sparks/${params.name.toLowerCase()}`,
    createdAt: "2026-10-31T09:00:00.000Z",
    updatedAt: "2026-10-31T09:00:00.000Z",
  };
}

function portOf(sets: readonly AgentProfileSet[] = [FIXTURE_NATIVE]) {
  return {
    providers: vi.fn(async () => PROVIDERS),
    profileSets: vi.fn(async () => sets),
    models: vi.fn(async () => MODELS),
    hatch: vi.fn(async (params: Parameters<NewSparkPort["hatch"]>[0]) => sparkOf(params)),
  } satisfies NewSparkPort;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let stopFeed: (() => void) | null = null;
let chatRoot: Root | null = null;
afterEach(async () => {
  stopFeed?.();
  stopFeed = null;
  await act(async () => root?.unmount());
  root = null;
  await act(async () => chatRoot?.unmount());
  chatRoot = null;
  resetSmallChatForTest();
  resetActiveViewForTest();
  host?.remove();
  host = null;
  for (const row of document.querySelectorAll(".vf-chat-row")) row.remove();
  vi.restoreAllMocks();
});

const settle = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)));

async function open(
  port: NewSparkPort,
  onClose = vi.fn(),
  job: Starter | null = null,
): Promise<typeof onClose> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<NewSparkSheet open port={port} onClose={onClose} container={host} job={job} />),
  );
  await settle();
  return onClose;
}

/** The view the window shows, as its host says it; the answer says another. */
function showing(first: FrameView): (view: FrameView) => void {
  let say: (state: { readonly view: FrameView }) => void = () => undefined;
  setHost({
    view: {
      set: async (view: FrameView) => ({ view }),
      onState: (told: typeof say) => {
        say = told;
        told({ view: first });
        return () => undefined;
      },
    },
  } as unknown as FieldHost);
  subscribeActiveView(() => undefined);
  return (view) => say({ view });
}

/** Chat's ear: the sparks it is asked to choose from now on. */
async function chatHears(): Promise<readonly SparkId[]> {
  const heard: SparkId[] = [];
  function Chat(): null {
    const asked = useChooseRequest();
    const before = useRef(asked);
    useEffect(() => {
      if (asked !== null && asked !== before.current) heard.push(asked.spark);
    }, [asked]);
    return null;
  }
  chatRoot = createRoot(document.createElement("div"));
  await act(async () => chatRoot?.render(<Chat />));
  return heard;
}

/** The new spark's row in Chat's list, where its face flies to. */
function standRow(): void {
  const row = document.createElement("div");
  row.className = "vf-chat-row";
  row.dataset.spark = "sp-polaris";
  row.innerHTML = '<span class="vf-spark-face"></span>';
  document.body.appendChild(row);
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
  host?.querySelector<T>(selector) ?? null;
const named = (name: string): HTMLElement | null =>
  [...(host?.querySelectorAll<HTMLElement>("button, [role=menuitem]") ?? [])].find(
    (element) =>
      element.textContent?.trim() === name || element.getAttribute("aria-label") === name,
  ) ?? null;
const pill = (): string => $(".vf-new-spark-agent")?.textContent ?? "";
const press = (element: Element | null) =>
  act(async () => (element as HTMLElement | null)?.click());

describe("the New spark sheet", () => {
  it("opens holding a suggested star name, selected, with the agent that can be a spark on its pill", async () => {
    const port = portOf();
    await open(port);
    const name = $<HTMLInputElement>(".vf-new-spark-name");
    expect(name?.value).toBe("Polaris");
    expect(document.activeElement).toBe(name);
    expect([name?.selectionStart, name?.selectionEnd]).toEqual([0, "Polaris".length]);
    expect(pill()).toContain(THINKER.label);
    expect(named("Create Polaris")).not.toBeNull();
    // one profile, This Mac: no profiles row
    expect($(".vf-new-spark-profiles")).toBeNull();
    expect(port.providers).toHaveBeenCalledTimes(1);
  });

  it("deals another face with ↻ and keeps the name; Create sends the face it shows", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.25);
    const port = portOf();
    await open(port);
    random.mockReturnValue(0.5);
    await press(named("Another face"));
    expect($<HTMLInputElement>(".vf-new-spark-name")?.value).toBe("Polaris");
    await press(named("Create Polaris"));
    expect(port.hatch).toHaveBeenCalledWith(
      expect.objectContaining({ face: { seed: Math.floor(0.5 * 0x1_0000_0000) >>> 0 } }),
    );
  });

  it("reads its agent's picker when the menu first opens, and says a chosen model and its effort on the pill", async () => {
    const port = portOf();
    await open(port);
    await press($(".vf-new-spark-agent"));
    expect($('[role="menu"]')).not.toBeNull();
    await settle();
    expect(port.models).toHaveBeenCalledTimes(1);
    expect(port.models).toHaveBeenCalledWith(THINKER.id, FIXTURE_NATIVE.id);
    // the agent that cannot be a spark is listed, disabled, with why
    expect($('[role="menuitem"][aria-disabled="true"]')?.textContent).toContain(OTHER.label);
    expect(named("Its own model")?.getAttribute("aria-checked")).toBe("true");
    await press(named("Deep"));
    expect(pill()).toContain(`${THINKER.label} · Deep`);
    await press(named("High"));
    expect(pill()).toContain(`${THINKER.label} · Deep · High`);
    // closed and opened again, the picker is not read again
    await press($(".vf-new-spark-agent"));
    await press($(".vf-new-spark-agent"));
    expect(port.models).toHaveBeenCalledTimes(1);
  });

  it("offers every level a model has, seven under the label in four columns, and hatches with the one chosen (CP-5c, 2026-12-22)", async () => {
    const levels = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
    const port = portOf();
    const [deep] = MODELS.catalog?.models ?? [];
    const [effort] = deep?.controls ?? [];
    if (MODELS.catalog === undefined || deep === undefined || effort === undefined)
      throw new Error("the fixture's picker has a model with Effort");
    const values = levels.map((id) => ({ id, label: id }));
    const models = [{ ...deep, controls: [{ ...effort, values }] }];
    port.models.mockResolvedValue({ ...MODELS, catalog: { ...MODELS.catalog, models } });
    await open(port);
    await press($(".vf-new-spark-agent"));
    await settle();
    await press(named("Deep"));
    const row = $<HTMLElement>(".vf-new-spark-effort");
    expect([...(row?.querySelectorAll("button") ?? [])].map((b) => b.textContent)).toEqual(levels);
    expect(row?.dataset.under).toBe("true");
    expect(row?.style.getPropertyValue("--vf-effort-columns")).toBe("4");
    await press(named("persistent"));
    expect(pill()).toContain(`${THINKER.label} · Deep · persistent`);
    await press(named("Create Polaris"));
    await settle();
    expect(port.hatch).toHaveBeenCalledWith(
      expect.objectContaining({
        modelSelection: { modelId: "deep", controls: { effort: "persistent" } },
      }),
    );
  });

  it("gives its agent menu the room under it to the window's foot, and the menu scrolls inside past that (Spark QA F3, 2026-11-25)", async () => {
    const room = "--vf-new-spark-menu-room";
    // laid out nowhere (no height): no bound is lent, so nothing is cut to nothing
    await open(portOf());
    await press($(".vf-new-spark-agent"));
    expect($(".vf-new-spark-menu")?.style.getPropertyValue(room)).toBe("");
    await press($(".vf-new-spark-agent"));
    // a window 1035 tall, as real use found it: the sheet stands 202 down it and its menu 380 into the sheet
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("vf-new-spark") ? 1035 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("vf-new-spark-sheet")) return 202;
      return this.classList.contains("vf-new-spark-menu") ? 380 : 0;
    });
    await press($(".vf-new-spark-agent"));
    expect($(".vf-new-spark-menu")?.style.getPropertyValue(room)).toBe(`${1035 - 202 - 380}px`);
    // the menu ends 8 short of that room, as §5's menus end 8 short of the line, and scrolls inside past it
    const css = readFileSync(join(process.cwd(), "src/chat/new-spark-sheet.css"), "utf8");
    const rule = css.match(/^\.vf-new-spark-menu \{([^}]*)\}/m)?.[1] ?? "";
    expect(rule).toMatch(/max-block-size: calc\(var\(--vf-new-spark-menu-room\) - 8px\);/);
    expect(rule).toMatch(/overflow: auto;/);
    // folded, it lends nothing more
    await press($(".vf-new-spark-agent"));
    expect($(".vf-new-spark-menu")).toBeNull();
  });

  it("hatches what it asked, flies the face to its row in Chat, and folds", async () => {
    showing("assistant");
    const heard = await chatHears();
    const port = portOf();
    standRow();
    const onClose = await open(port);
    await press(named("Create Polaris"));
    await settle();
    expect(port.hatch).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Polaris",
        agent: THINKER.id,
        profiles: [FIXTURE_NATIVE.id],
        thinksUnder: FIXTURE_NATIVE.id,
      }),
    );
    expect(port.hatch.mock.calls[0]?.[0]).not.toHaveProperty("modelSelection");
    expect(onClose).toHaveBeenCalledTimes(1);
    // Chat chooses it, and no chat stands over Chat
    expect(heard).toEqual(["sp-polaris"]);
    expect(smallChatNow()).toBeNull();
  });

  it.each(["canvas", "godview", "history"] as const)(
    "opens the spark's chat over %s when the window went there while it hatched, and Chat keeps its thread (SA-7)",
    async (view) => {
      const goTo = showing("assistant");
      const heard = await chatHears();
      const port = portOf();
      let answer: () => void = () => undefined;
      port.hatch.mockImplementationOnce(async (params) => {
        await new Promise<void>((done) => {
          answer = done;
        });
        return sparkOf(params);
      });
      const onClose = await open(port);
      await press(named("Create Polaris"));
      // a change of view folds the sheet, and its hatch goes on
      goTo(view);
      await act(async () =>
        root?.render(<NewSparkSheet open={false} port={port} onClose={onClose} container={host} />),
      );
      expect(smallChatNow()).toBeNull();
      await act(async () => answer());
      await settle();
      expect(smallChatNow()).toMatchObject({ spark: "sp-polaris", open: true, from: null });
      expect(heard).toEqual([]);
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  describe("a chat you open while the spark hatches (SA-7)", () => {
    /** Create is pressed, the window goes to Canvas, `meanwhile` happens there, and the hatch answers. */
    async function hatches(meanwhile: () => void): Promise<void> {
      const goTo = showing("assistant");
      const port = portOf();
      let answer: () => void = () => undefined;
      port.hatch.mockImplementationOnce(async (params) => {
        await new Promise<void>((done) => {
          answer = done;
        });
        return sparkOf(params);
      });
      const onClose = await open(port);
      await press(named("Create Polaris"));
      goTo("canvas");
      await act(async () =>
        root?.render(<NewSparkSheet open={false} port={port} onClose={onClose} container={host} />),
      );
      meanwhile();
      await act(async () => answer());
      await settle();
    }

    // its record is written before its first session starts, so its star can be pressed before the hatch answers
    it("is left open when it is the new spark's own, opened from its star", async () => {
      await hatches(() => openSmallChat("sp-polaris", null));
      expect(smallChatNow()).toMatchObject({ spark: "sp-polaris", open: true });
    });

    it("is not folded again, nor opened again once you have folded it", async () => {
      await hatches(() => {
        openSmallChat("sp-polaris", null);
        foldSmallChat();
      });
      expect(smallChatNow()).toMatchObject({ spark: "sp-polaris", open: false });
    });

    it("keeps its place when it is another spark's, which you may be writing in", async () => {
      await hatches(() => openSmallChat("sp-vela0001", null));
      expect(smallChatNow()).toMatchObject({ spark: "sp-vela0001", open: true });
    });

    it("counts also once nothing stands of it, as where Chat has had the thread since", async () => {
      await hatches(() => {
        openSmallChat("sp-vela0001", null);
        letGoSmallChat();
      });
      expect(smallChatNow()).toBeNull();
    });
  });

  it("takes the place of a chat that stood before Create was pressed", async () => {
    showing("canvas");
    openSmallChat("sp-vela0001", null);
    await open(portOf());
    await press(named("Create Polaris"));
    await settle();
    expect(smallChatNow()).toMatchObject({ spark: "sp-polaris", open: true });
  });

  it("folds at once where it still stands then: there is no row of Chat's to wait for", async () => {
    showing("canvas");
    const onClose = await open(portOf());
    await press(named("Create Polaris"));
    await settle();
    expect(smallChatNow()?.spark).toBe("sp-polaris");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves a first job with Chat, whose night it came from, whichever view the window shows by then", async () => {
    showing("canvas");
    const heard = await chatHears();
    standRow();
    await open(portOf(), vi.fn(), STARTERS[0] ?? null);
    await press(named("Create Polaris"));
    await settle();
    expect(heard).toEqual(["sp-polaris"]);
    expect(takeFirstJob("sp-polaris")).toBe(STARTERS[0]?.words);
    expect(smallChatNow()).toBeNull();
  });

  it("says a refusal where the sheet asked, stays open, and lets the name be changed", async () => {
    const port = portOf();
    port.hatch.mockRejectedValueOnce(
      Object.assign(new Error("name taken"), { details: { reason: "name-taken" } }),
    );
    const onClose = await open(port);
    await press(named("Create Polaris"));
    await settle();
    const said = $('[role="alert"]');
    expect(said?.textContent).toBe("Polaris is taken");
    // under the name, before the agent pill
    expect(said?.previousElementSibling?.classList.contains("vf-new-spark-namerow")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("folds on Esc from anywhere under a cover — even a key aimed at the body, which the frame stops there", async () => {
    // a stand-in for ViewFrame's stopper (`frame/ViewFrame.tsx`): under a cover, every keydown aimed at the document's
    // body stops on the window's capture phase, so nothing in the covered field can hold the keyboard
    const stopper = (event: KeyboardEvent): void => {
      if (event.target === document.body) event.stopPropagation();
    };
    window.addEventListener("keydown", stopper, true);
    try {
      const onClose = await open(portOf());
      // a click on the sheet's blank space leaves the keyboard on the body
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).toBe(document.body);
      await act(async () =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", stopper, true);
    }
  });

  it("folds the menu on Esc first, then the sheet", async () => {
    const port = portOf();
    const onClose = await open(port);
    await press($(".vf-new-spark-agent"));
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect($('[role="menu"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows its profiles once there is more than This Mac: the one it thinks under locked, the rest to check", async () => {
    const port = portOf([FIXTURE_NATIVE, FIXTURE_WORK]);
    await open(port);
    const chip = (label: string) =>
      [...(host?.querySelectorAll<HTMLElement>(".vf-new-spark-chip") ?? [])].find((element) =>
        element.textContent?.includes(label),
      ) ?? null;
    expect(chip(FIXTURE_NATIVE.label)?.getAttribute("aria-pressed")).toBe("true");
    expect(chip(FIXTURE_NATIVE.label)?.getAttribute("aria-disabled")).toBe("true");
    expect(chip(FIXTURE_WORK.label)?.getAttribute("aria-pressed")).toBe("false");
    // no field board read here: it says only what it starts
    expect($(".vf-new-spark-reach")?.textContent).toMatch(/^Starts /u);
    await press(chip(FIXTURE_NATIVE.label));
    expect(chip(FIXTURE_NATIVE.label)?.getAttribute("aria-pressed")).toBe("true");
    await press(chip(FIXTURE_WORK.label));
    await press(named("Create Polaris"));
    expect(port.hatch).toHaveBeenCalledWith(
      expect.objectContaining({ profiles: [FIXTURE_NATIVE.id, FIXTURE_WORK.id] }),
    );
  });

  it("counts the sessions its profiles see by the one rule, as @ and agent_send place them (TU-1)", async () => {
    // the window's feed over a board of the person's two sessions and a spark's own: one filed under Work naming no
    // persona (Work's, never This Mac's), one naming neither (This Mac's); the spark's own session is not his
    const at = "2026-10-31T09:00:00.000Z";
    const run = (
      over: Partial<AgentFieldRow> & Pick<AgentFieldRow, "runtimeRunId">,
    ): AgentFieldRow => ({
      revision: 1,
      kind: THINKER.id,
      label: THINKER.label,
      tier: "managed",
      device: "dev-1",
      status: "idle",
      statusSince: at,
      stateChangedAt: at,
      createdAt: at,
      alive: true,
      blockers: [],
      ...over,
    });
    const rows = [
      run({ runtimeRunId: "run-work", profileSet: FIXTURE_WORK.id }),
      run({ runtimeRunId: "run-mac" }),
      run({ runtimeRunId: "run-spark", spark: "sp-vela0001", profileSet: FIXTURE_NATIVE.id }),
    ];
    const board: SparksPort = {
      list: async () => [],
      watch: async (onFrame) => {
        onFrame({ revision: 1, rows }, "snapshot");
        return () => undefined;
      },
      watchNeeds: async (onItems) => {
        onItems([]);
        return () => undefined;
      },
      answer: async () => {
        throw new Error("nothing is answered here");
      },
      // Send's say (TH-1) is not this test's
      say: async () => {
        throw new Error("nothing is said here");
      },
      // the head's Pause (TH-2) is not this test's
      pause: async () => {
        throw new Error("nothing is paused here");
      },
      // a crew card's Stop all (SP-1e4) is not this test's
      terminate: async () => {
        throw new Error("nothing is stopped here");
      },
      // the sparks' stream and a pin (SA-5) are not this test's
      watchSparks: async () => () => undefined,
      pin: async () => {
        throw new Error("nothing is pinned here");
      },
      onReconnected: () => () => undefined,
      open: async () => {
        throw new Error("nothing is woken here");
      },
    };
    stopFeed = startSparksFeed(board);
    await open(portOf([FIXTURE_NATIVE, FIXTURE_WORK]));
    const reach = () => $(".vf-new-spark-reach")?.textContent ?? "";
    // This Mac alone, the one it thinks under: the session naming neither
    expect(reach()).toMatch(/^Sees 1 session · /u);
    const work = [...(host?.querySelectorAll<HTMLElement>(".vf-new-spark-chip") ?? [])].find(
      (element) => element.textContent?.includes(FIXTURE_WORK.label),
    );
    await press(work ?? null);
    expect(reach()).toMatch(/^Sees 2 sessions · /u);
  });

  it("stays for its leave when it folds, then goes; opened again, it is a sheet of its own", async () => {
    const port = portOf();
    const onClose = vi.fn();
    await open(port, onClose);
    await act(async () => {
      const name = $<HTMLInputElement>(".vf-new-spark-name");
      if (name === null) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, "Vega");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect($<HTMLInputElement>(".vf-new-spark-name")?.value).toBe("Vega");
    await act(async () =>
      root?.render(<NewSparkSheet open={false} port={port} onClose={onClose} container={host} />),
    );
    expect($(".vf-new-spark")?.getAttribute("data-open")).toBe("false");
    await settle(300);
    expect($(".vf-new-spark")).toBeNull();
    await act(async () =>
      root?.render(<NewSparkSheet open port={port} onClose={onClose} container={host} />),
    );
    await settle();
    expect($<HTMLInputElement>(".vf-new-spark-name")?.value).toBe("Polaris");
  });

  it("draws the agent's mark on its pill at 18, as DESIGN gives it, since the mark draws at its text's size (SP-1d's final critique 4)", async () => {
    await open(portOf());
    // the mark is the agent's own, drawn at 1em: its box's font size is its size, never the pill's 13
    expect($(".vf-new-spark-agent-mark svg")?.getAttribute("width")).toBe("1em");
    const css = readFileSync(join(process.cwd(), "src/chat/new-spark-sheet.css"), "utf8");
    const rule = css.match(/^\.vf-new-spark-agent-mark \{([^}]*)\}/m)?.[1] ?? "";
    expect(rule).toMatch(/inline-size: 18px;/);
    expect(rule).toMatch(/font-size: 18px;/);
    expect(rule).toMatch(/line-height: 1;/);
  });

  it("keeps Create disabled until its agent and the profile it thinks under are read, then hatches (item 149)", async () => {
    const port = portOf();
    let offer: (providers: AgentProviderSummary[]) => void = () => undefined;
    port.providers.mockImplementationOnce(
      () =>
        new Promise<AgentProviderSummary[]>((done) => {
          offer = done;
        }),
    );
    await open(port);
    // its reads still out: a press now would hatch nothing, so the button cannot be pressed
    expect(named("Create Polaris")?.hasAttribute("disabled")).toBe(true);
    await press(named("Create Polaris"));
    await settle();
    expect(port.hatch).not.toHaveBeenCalled();
    await act(async () => offer(PROVIDERS));
    await settle();
    expect(named("Create Polaris")?.hasAttribute("disabled")).toBe(false);
    await press(named("Create Polaris"));
    await settle();
    expect(port.hatch).toHaveBeenCalledTimes(1);
  });

  it("says at its foot when its profiles can't be read, Create disabled, never a silent button (item 149)", async () => {
    const port = portOf();
    port.profileSets.mockRejectedValueOnce(new Error("fieldd is restarting"));
    await open(port);
    expect($('[role="alert"]')?.textContent).toBe(
      "VibeField can't list your Agent Profiles right now",
    );
    expect(named("Create Polaris")?.hasAttribute("disabled")).toBe(true);
  });
});
