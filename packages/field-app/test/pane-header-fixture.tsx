import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AgentModelsResult } from "@vibefield/contracts";
import { PaneFrame, type PaneFrameSession, type PaneFrameVerbs } from "@vibefield/puppeteer-views";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import type { ChromeFacts, ChromeRun } from "../src/godview/monitor/chrome-facts";
import {
  type PaneRan,
  paneFrameAgentFacts,
  paneFrameClocks,
} from "../src/godview/monitor/pane-frame-facts";
import { HeaderButtons } from "../src/godview/pane-header/HeaderButtons";
import { HeaderCards } from "../src/godview/pane-header/HeaderCards";
import type { HeaderWays } from "../src/godview/pane-header/HeaderWay";
import type { HeaderPort } from "../src/godview/pane-header/header-port";
import type { PaneHeader } from "../src/godview/pane-header/header-store";
import { PaneHeaderProvider } from "../src/godview/pane-header/header-store";

// A pane as ghosttea lays one out, its terminal's input focused, with the shipping frame in it and the shipping buttons
// in the frame's facts' place, as the deck's frame slot mounts them.

export const NOW = Date.parse("2026-12-22T09:00:00.000Z");

const VERBS: PaneFrameVerbs = {
  stop: () => ({ accepted: true }),
  resume: () => undefined,
  zoom: () => undefined,
};

export interface RunFacts {
  runtimeRunId?: string;
  sessionId?: string;
  kind?: string;
  label?: string;
  profileSet?: string;
  status?: ChromeRun["status"];
  alive?: boolean;
  model?: string;
  modelId?: string;
  effort?: { value: string; intent: string } | undefined;
  usedPercent?: number | undefined;
  /** what its context window holds and can hold: a row may say neither */
  usedTokens?: number | undefined;
  windowTokens?: number | undefined;
  /** the session the agent's own record goes by */
  native?: string;
  cost?: { usd: number; coverage: string } | undefined;
  tokens?: number | undefined;
  modelSwitch?: object | undefined;
  ran?: PaneRan;
}

export const SWITCH = { model: true, controls: ["effort"], persistence: "default" } as const;

/** One run of this desktop as its row reaches the window. A fact given as undefined is left out of the row. */
export function headerRun(facts: RunFacts = {}): ChromeRun {
  const said = {
    model: "Opus 5.6",
    modelId: "claude-opus-5-6",
    effort: { value: "high", intent: "observed" },
    usedPercent: 23.4,
    cost: { usd: 3.35, coverage: "complete" },
    tokens: 214_000,
    modelSwitch: SWITCH,
    ...facts,
  };
  const at = new Date(NOW).toISOString();
  return {
    runtimeRunId: said.runtimeRunId ?? "run-1",
    revision: 1,
    kind: said.kind ?? "claude",
    label: said.label ?? "Claude Code",
    ...(said.profileSet ? { profileSet: said.profileSet } : {}),
    tier: "managed",
    device: "this-device",
    status: said.status ?? "idle",
    statusSince: at,
    stateChangedAt: at,
    createdAt: at,
    alive: said.alive ?? true,
    blockers: [],
    model: { id: said.modelId, displayName: said.model },
    ...(said.effort ? { effort: said.effort } : {}),
    ...(said.usedPercent === undefined
      ? {}
      : {
          context: {
            usedPercent: said.usedPercent,
            ...(said.usedTokens === undefined ? {} : { usedTokens: said.usedTokens }),
            ...(said.windowTokens === undefined ? {} : { windowTokens: said.windowTokens }),
          },
        }),
    terminal: { hosted: "local", runtimeSessionId: said.sessionId ?? "pty-1" },
    monitorRow: {
      ...(said.cost ? { cost: said.cost } : {}),
      ...(said.tokens === undefined ? {} : { tokens: { total: said.tokens } }),
    },
    local: {
      nativeSessionId: said.native ?? "native-1",
      cwd: "/Users/me/vibe-field",
      ran: said.ran ?? { beforeMs: 0 },
      ...(said.modelSwitch ? { modelSwitch: said.modelSwitch } : {}),
      mirror: { alive: said.alive ?? true },
    },
  } as unknown as ChromeRun;
}

export interface ScriptedChrome extends ChromeFacts {
  publish(...runs: ChromeRun[]): void;
}

export function scriptedChrome(...first: ChromeRun[]): ScriptedChrome {
  const listeners = new Set<() => void>();
  let runs: readonly ChromeRun[] = first;
  return {
    runs: () => runs,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish(...next) {
      runs = next;
      for (const listener of listeners) listener();
    },
  };
}

/** What fieldd answers, by its contract's golden. */
export const golden = (name: string): unknown =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../../contracts/fixtures", `${name}.json`), "utf8"),
  );
export const listGolden = (name: string): AgentModelsResult =>
  AgentModelsResult.parse(golden(name));

const never = (): Promise<never> => new Promise(() => undefined);

/** A daemon that never answers. */
export const quietPort = (): HeaderPort => ({
  models: never,
  switchModel: never,
  context: never,
  spend: never,
  files: { read: never },
});

/** Lays out whatever has the class as `tall` in a room of `room`: happy-dom lays out nothing. */
export function laidLonger(className: string, tall: number, room: number): void {
  for (const [of, size] of [
    ["scrollHeight", tall],
    ["clientHeight", room],
  ] as const) {
    vi.spyOn(HTMLElement.prototype, of, "get").mockImplementation(function (this: HTMLElement) {
      return this.className === className ? size : 0;
    });
  }
}

export class StillResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

export interface MountedPane {
  readonly pane: HTMLElement;
  readonly input: HTMLTextAreaElement;
  /** the keys the pane's terminal heard */
  readonly heard: string[];
  button(card: string): HTMLButtonElement | null;
}

/** What the deck says beside its panes; `gone` takes the first one away. */
export interface DeckFacts {
  zoomedPaneId?: string | null;
  active?: boolean;
  gone?: boolean;
  /** when its frames last read the clock */
  nowMs?: number;
}

export interface MountedDeck extends MountedPane {
  /** the second pane, when it was asked for */
  readonly other: MountedPane | undefined;
  card(): HTMLElement | null;
  /** how many times a frame has drawn */
  frames(): number;
  render(run: ChromeRun, deck?: DeckFacts): void;
}

const mounted: { root: Root; host: HTMLElement }[] = [];

export function unmountHeaders(): void {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
}

function layPane(deck: HTMLElement, id: string): MountedPane {
  const pane = document.createElement("div");
  pane.className = "ghostty-pane";
  pane.dataset.paneId = id;
  const input = document.createElement("textarea");
  const heard: string[] = [];
  input.addEventListener("keydown", (event) => heard.push(event.key));
  pane.append(input);
  deck.append(pane);
  return {
    pane,
    input,
    heard,
    button: (card) => pane.querySelector<HTMLButtonElement>(`[data-header-card="${card}"]`),
  };
}

/** A deck of one pane, or of two with a run for the `other`; the cards' layer stands after the panes, as in the deck. */
export function mountPaneHeader(
  header: PaneHeader,
  run: ChromeRun,
  {
    session = { id: "pty-1", exited: false, cwd: "/Users/me/vibe-field" },
    other,
    ways = {},
  }: { session?: PaneFrameSession; other?: ChromeRun; ways?: HeaderWays } = {},
): MountedDeck {
  const host = document.createElement("div");
  document.body.append(host);
  const deck = document.createElement("div");
  deck.className = "vf-deck-zoom vf-deck-framed";
  const root = createRoot(host.appendChild(document.createElement("div")));
  host.prepend(deck);
  mounted.push({ root, host });
  const first = layPane(deck, "pane-1");
  const second = other && layPane(deck, "pane-2");
  first.input.focus();
  let frames = 0;
  const frame = (
    id: string,
    at: MountedPane,
    shown: PaneFrameSession,
    now: ChromeRun,
    nowMs: number,
  ) => {
    const agent = paneFrameAgentFacts(now);
    const clock = clocksOf(shown, now).get(shown.id);
    return (
      <PaneFrame
        pane={at.pane}
        session={shown}
        {...(agent ? { agent } : {})}
        {...(clock ? { clock } : {})}
        zoomed={false}
        nowMs={nowMs}
        verbs={VERBS}
        facts={(model) => {
          frames += 1;
          return <HeaderButtons paneId={id} sessionId={shown.id} model={model} nowMs={nowMs} />;
        }}
      />
    );
  };
  const clocksOf = (shown: PaneFrameSession, now: ChromeRun) =>
    paneFrameClocks(
      [{ ...shown, createdAtMs: NOW - 65 * 60_000 }],
      new Map(now.local?.ran ? [[shown.id, now.local.ran]] : []),
    );
  const beside: PaneFrameSession = { id: "pty-2", exited: false };
  const draw = (now: ChromeRun, facts: DeckFacts): ReactElement => (
    <PaneHeaderProvider value={header}>
      {frame("pane-1", first, session, now, facts.nowMs ?? NOW)}
      {second && other && frame("pane-2", second, beside, other, facts.nowMs ?? NOW)}
      <HeaderCards
        deckRef={{ current: deck }}
        panes={[
          ...(facts.gone ? [] : [{ id: "pane-1", session }]),
          ...(second ? [{ id: "pane-2", session: beside }] : []),
        ]}
        colors={new Map([["pane-1", "rebeccapurple"]])}
        zoomedPaneId={facts.zoomedPaneId ?? null}
        active={facts.active ?? true}
        ways={ways}
        clocks={new Map([...clocksOf(session, now), ...(other ? clocksOf(beside, other) : [])])}
      />
    </PaneHeaderProvider>
  );
  const render = (now: ChromeRun, facts: DeckFacts = {}): void =>
    act(() => root.render(draw(now, facts)));
  render(run);
  return {
    ...first,
    other: second,
    card: () => host.querySelector<HTMLElement>(".vf-header-card"),
    frames: () => frames,
    render,
  };
}
