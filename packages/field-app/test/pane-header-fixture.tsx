import { PaneFrame, type PaneFrameSession, type PaneFrameVerbs } from "@vibefield/puppeteer-views";
import { act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ChromeFacts, ChromeRun } from "../src/godview/monitor/chrome-facts";
import {
  type PaneRan,
  paneFrameAgentFacts,
  paneFrameClocks,
} from "../src/godview/monitor/pane-frame-facts";
import { HeaderButtons } from "../src/godview/pane-header/HeaderButtons";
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
  status?: ChromeRun["status"];
  alive?: boolean;
  model?: string;
  modelId?: string;
  effort?: { value: string; intent: string } | undefined;
  usedPercent?: number | undefined;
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
    ...(said.usedPercent === undefined ? {} : { context: { usedPercent: said.usedPercent } }),
    terminal: { hosted: "local", runtimeSessionId: said.sessionId ?? "pty-1" },
    monitorRow: {
      ...(said.cost ? { cost: said.cost } : {}),
      ...(said.tokens === undefined ? {} : { tokens: { total: said.tokens } }),
    },
    local: {
      nativeSessionId: "native-1",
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

export class StillResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

export interface MountedPane {
  readonly pane: HTMLElement;
  readonly input: HTMLTextAreaElement;
  button(card: string): HTMLButtonElement | null;
  /** how many times the frame has drawn */
  frames(): number;
  render(run: ChromeRun): void;
}

const mounted: { root: Root; host: HTMLElement }[] = [];

export function unmountHeaders(): void {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
}

/** One pane with its frame. `beside` is drawn in the deck after the frame, where the deck mounts its cards. */
export function mountPaneHeader(
  header: PaneHeader,
  run: ChromeRun,
  {
    session = { id: "pty-1", exited: false, cwd: "/Users/me/vibe-field" },
    beside,
  }: { session?: PaneFrameSession; beside?: ReactNode } = {},
): MountedPane {
  const host = document.createElement("div");
  host.className = "vf-deck-zoom vf-deck-framed";
  document.body.append(host);
  const pane = document.createElement("div");
  pane.className = "ghostty-pane is-active";
  pane.dataset["paneId"] = "pane-1";
  const input = document.createElement("textarea");
  pane.append(input);
  host.append(pane);
  input.focus();
  const root = createRoot(host.appendChild(document.createElement("div")));
  mounted.push({ root, host });
  let frames = 0;
  const draw = (now: ChromeRun): ReactElement => {
    const agent = paneFrameAgentFacts(now);
    const clock = paneFrameClocks(
      [{ ...session, createdAtMs: NOW - 65 * 60_000 }],
      new Map(now.local?.ran ? [[session.id, now.local.ran]] : []),
    ).get(session.id);
    return (
      <PaneHeaderProvider value={header}>
        <PaneFrame
          pane={pane}
          session={session}
          {...(agent ? { agent } : {})}
          {...(clock ? { clock } : {})}
          zoomed={false}
          nowMs={NOW}
          verbs={VERBS}
          facts={(model) => {
            frames += 1;
            return <HeaderButtons paneId="pane-1" sessionId={session.id} model={model} />;
          }}
        />
        {beside}
      </PaneHeaderProvider>
    );
  };
  const render = (now: ChromeRun): void => act(() => root.render(draw(now)));
  render(run);
  return {
    pane,
    input,
    button: (card) => pane.querySelector<HTMLButtonElement>(`[data-header-card="${card}"]`),
    frames: () => frames,
    render,
  };
}
