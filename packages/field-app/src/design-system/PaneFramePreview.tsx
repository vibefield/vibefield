import {
  PaneFrame,
  PaneFrameChrome,
  type PaneFrameSession,
  type PaneFrameVerbs,
  paneFrameModel,
} from "@vibefield/puppeteer-views";
import { type CSSProperties, type ReactElement, useState } from "react";
import { DEFAULT_DECK_APPEARANCE } from "../godview/deck-appearance";
import { godviewTerminalTheme, terminalGround } from "../godview/deck-theme";
import type { ChromeRun } from "../godview/monitor/chrome-facts";
import {
  type PaneRan,
  paneFrameAgentFacts,
  paneFrameClocks,
  ranBySession,
} from "../godview/monitor/pane-frame-facts";
import { PaneMakeCard } from "../godview/pane-card/PaneMakeCard";

/**
 * THE PANE FRAME, as the deck ships it (GT-6, record §07).
 *
 * The frame is the views package's since PU-14 and it is mounted here whole:
 * this file owns no markup of its own and no stylesheet — `PaneFrameChrome` is
 * the shipping component, `paneFrameModel` the shipping model, and
 * `paneFrameAgentFacts` the shipping projection VibeField feeds it with. What
 * the catalog supplies is exactly what a HOST supplies (docs/UI_SYSTEM.md's
 * fixture-adapter rule): a pane element to draw in, a pane colour, the terminal
 * ground the frame mixes its ink from, and runs that never existed — each a run's
 * row of the model board, with the chrome's facts beside it (MV-3d), as the
 * window receives one.
 *
 * The pane wrapper carries ghosttea's own class and the deck's
 * `vf-deck-framed` scope because the package's stylesheet keys the safe areas,
 * the radius and the hover on them — standing in for the pane, not redrawing
 * the frame. The verbs are no-ops: the catalog has no daemon to interrupt, and
 * a fixture that dialled one would be a second host.
 */

/** A fixed clock, so the stop verb's elapsed reads the same in every capture. */
const NOW = Date.parse("2026-09-13T21:00:00.000Z");

const VERBS: PaneFrameVerbs = {
  stop: () => ({ accepted: true }),
  resume: () => undefined,
  zoom: () => undefined,
  zoomShortcut: "⌘⇧↵",
};

interface RunRowOptions {
  kind: string;
  label: string;
  status: ChromeRun["status"];
  cwd: string;
  alive?: boolean;
  statusSinceMs?: number;
  model?: { id: string; displayName?: string };
  effort?: { value: string; intent: string };
  contextPercent?: number;
  percentageSource?: string;
  /** PF-21 — the session's running time as fieldd says it (`local.ran`); absent: nothing came before this run. */
  ran?: PaneRan;
  /** A run before its first monitor state: no facts, and the bare badge. */
  monitor?: false;
}

/** One run of this desktop, shaped as its row of the model board reaches the
 * window (`agent.subscribe {projection: "model"}`): the desk row, and the
 * chrome's facts fieldd writes beside it (`local` — the working directory, and
 * the mirror's own words once the provider has spoken). */
function runRow(options: RunRowOptions): ChromeRun {
  const statusSince = new Date(options.statusSinceMs ?? NOW).toISOString();
  const spoken = options.monitor !== false;
  return {
    runtimeRunId: "run-1",
    revision: 1,
    kind: options.kind,
    label: options.label,
    tier: "managed",
    device: "this-device",
    status: options.status,
    statusSince,
    stateChangedAt: statusSince,
    createdAt: statusSince,
    alive: options.alive ?? true,
    blockers: [],
    ...(spoken && options.model !== undefined ? { model: options.model } : {}),
    ...(spoken && options.effort !== undefined ? { effort: options.effort } : {}),
    ...(spoken && options.contextPercent !== undefined
      ? { context: { usedPercent: options.contextPercent } }
      : {}),
    terminal: { hosted: "local", runtimeSessionId: "pty-1" },
    local: {
      nativeSessionId: "native-1",
      cwd: options.cwd,
      ran: { ...(options.ran ?? { beforeMs: 0 }) },
      ...(spoken
        ? {
            mirror: {
              alive: options.alive ?? true,
              ...(options.percentageSource !== undefined
                ? { contextSource: options.percentageSource }
                : {}),
            },
          }
        : {}),
    },
  };
}

interface FrameSpecimen {
  id: string;
  caption: string;
  session: PaneFrameSession;
  /** PF-21 — when the pane's terminal was born (Ghosttea's `createdAtMs`); absent: the pane says no running time. */
  bornMs?: number;
  row?: ChromeRun;
  remote?: string;
  color?: string;
  zoomed?: boolean;
  stopping?: boolean;
  narrow?: boolean;
}

const SHELL: PaneFrameSession = { id: "pty-1", exited: false, cwd: "/Users/j/src/vibe-field" };

const SPECIMENS: readonly FrameSpecimen[] = [
  {
    id: "shell",
    caption: "a bare shell — the folder, how long it has run, and nothing it cannot say",
    session: SHELL,
    bornMs: NOW - 12 * 60_000,
  },
  {
    id: "starting",
    caption: "a run before its first state — still the bare badge, never an invented readout",
    session: SHELL,
    row: runRow({
      kind: "claude",
      label: "Claude",
      status: "unknown",
      cwd: "/Users/j/src/vibe-field",
      monitor: false,
    }),
    color: "oklch(0.62 0.15 250)",
  },
  {
    id: "working",
    caption:
      "working — the turn's time on the stop verb, the context ring past 80%, a resumed session's time going on",
    session: SHELL,
    bornMs: NOW - 4 * 60_000,
    color: "oklch(0.62 0.15 250)",
    row: runRow({
      ran: { beforeMs: 3 * 3_600_000 + 9 * 60_000 },
      kind: "claude",
      label: "Claude",
      status: "working",
      cwd: "/Users/j/src/vibe-field",
      statusSinceMs: NOW - 102_000,
      model: { id: "claude-opus-5", displayName: "Opus 5" },
      effort: { value: "high", intent: "configured" },
      contextPercent: 86,
    }),
  },
  {
    id: "stopping",
    caption: "stop pressed, nothing confirmed yet — the square hollow until the run leaves working",
    session: SHELL,
    color: "oklch(0.62 0.15 250)",
    stopping: true,
    row: runRow({
      kind: "claude",
      label: "Claude",
      status: "working",
      cwd: "/Users/j/src/vibe-field",
      statusSinceMs: NOW - 9_000,
      model: { id: "claude-opus-5", displayName: "Opus 5" },
      contextPercent: 41,
    }),
  },
  {
    id: "exited",
    caption: "the process has ended — one verb, resume, and its clock stopped where it ended",
    session: { id: "pty-2", exited: true, cwd: "/Users/j/src/rosetta" },
    bornMs: NOW - 50 * 60_000,
    color: "oklch(0.7 0.14 150)",
    row: runRow({
      ran: { beforeMs: 0, totalMs: 47 * 60_000 },
      kind: "codex",
      label: "Codex",
      status: "idle",
      cwd: "/Users/j/src/rosetta",
      alive: false,
      model: { id: "gpt-5-codex" },
      contextPercent: 12,
    }),
  },
  {
    id: "remote",
    caption: "a peer's session — the tether says elsewhere, and names the device",
    session: { id: "replica-1", exited: false, cwd: "/Users/j/src/truffle" },
    remote: "mini",
    color: "oklch(0.66 0.13 60)",
    row: runRow({
      kind: "claude",
      label: "Claude",
      status: "idle",
      cwd: "/Users/j/src/truffle",
      model: { id: "claude-sonnet-5", displayName: "Sonnet 5" },
      effort: { value: "medium", intent: "observed" },
      contextPercent: 34,
      percentageSource: "derived",
    }),
  },
  {
    id: "narrow",
    caption: "narrow — the readout goes, the stop verb keeps its square",
    session: SHELL,
    narrow: true,
    color: "oklch(0.62 0.15 250)",
    row: runRow({
      kind: "claude",
      label: "Claude",
      status: "working",
      cwd: "/Users/j/src/vibe-field",
      statusSinceMs: NOW - 384_000,
      model: { id: "claude-opus-5", displayName: "Opus 5" },
      contextPercent: 62,
    }),
  },
  {
    id: "unavailable-share",
    caption: "a provider that cannot say how full its window is — no ring, no invented figure",
    session: SHELL,
    bornMs: NOW - 26 * 3_600_000,
    color: "oklch(0.62 0.15 250)",
    row: runRow({
      kind: "gemini",
      label: "Gemini",
      status: "idle",
      cwd: "/Users/j/src/vibe-field",
      model: { id: "gemini-3-pro" },
      contextPercent: 44,
      percentageSource: "unavailable",
    }),
  },
];

/** The host's pane, standing in for ghosttea's, with the shipping frame
 * portalled into it: the class the frame's stylesheet scopes to, the colour the
 * workspace sets, and whatever box and ground its place gives it (`style`). */
function FramedPane({
  specimen,
  active,
  style,
}: {
  specimen: FrameSpecimen;
  /** the deck's selected pane: the frame's line and glow, and its radius */
  active: boolean;
  style: CSSProperties;
}): ReactElement {
  const agent = specimen.row === undefined ? undefined : paneFrameAgentFacts(specimen.row);
  // PF-21 — the pane's clock by the deck's own rule: the run's `local.ran` joined to the terminal's birth, and
  // none for another desktop's session
  const sessionId = specimen.session.id;
  const clock = paneFrameClocks(
    [{ id: sessionId, exited: specimen.session.exited, createdAtMs: specimen.bornMs }],
    ranBySession(new Map(specimen.row === undefined ? [] : [[sessionId, specimen.row]])),
    () => specimen.remote !== undefined,
  ).get(sessionId);
  /** The pane element the frame is PORTALLED into, exactly as the deck hands
   * ghosttea's over. Held in state rather than a ref so the portal mounts on
   * the render after the element exists. */
  const [pane, setPane] = useState<HTMLElement | null>(null);
  return (
    <div
      ref={setPane}
      className={`ghostty-pane${active ? " is-active" : ""}`}
      data-pane-id={specimen.id}
      // Ghosttea's accent layer exists only for a pane the host dealt a
      // colour, and since PU-14b that is what decides whether the frame's
      // line and glow are the project's or the terminal's ink — so the bare
      // shell carries no accent here either.
      {...(specimen.color !== undefined ? { "data-pane-accent": "" } : {})}
      style={
        {
          position: "relative",
          ...style,
          "--ghostty-pane-color": specimen.color ?? "",
        } as CSSProperties
      }
    >
      {specimen.stopping ? (
        // The ONE specimen the portal cannot hold still: `stopping` is state
        // inside `PaneFrame`, set by a press and cleared when the run leaves
        // `working`, so the markup half is mounted with it forced. Same
        // shipping component underneath — `PaneFrame` renders this.
        <PaneFrameChrome
          sessionId={specimen.session.id}
          model={paneFrameModel({
            session: specimen.session,
            ...(agent ? { agent } : {}),
            ...(clock ? { clock } : {}),
            nowMs: NOW,
          })}
          {...(specimen.color !== undefined ? { color: specimen.color } : {})}
          zoomed={specimen.zoomed === true}
          stopping
          verbs={VERBS}
          onStop={() => undefined}
          onResume={() => undefined}
          onZoom={() => undefined}
        />
      ) : pane === null ? null : (
        <>
          <PaneFrame
            pane={pane}
            session={specimen.session}
            {...(agent ? { agent } : {})}
            {...(clock ? { clock } : {})}
            {...(specimen.remote !== undefined ? { remote: specimen.remote } : {})}
            {...(specimen.color !== undefined ? { color: specimen.color } : {})}
            zoomed={specimen.zoomed === true}
            nowMs={NOW}
            verbs={VERBS}
          />
          {/* CF (2026-12-16) — Make a card among the band's verbs, in the stock of the pane's card; the page has no hand to
              deal into, so its press does nothing */}
          <PaneMakeCard pane={pane} agent={agent !== undefined} onMake={() => undefined} />
        </>
      )}
    </div>
  );
}

function PaneSpecimen({
  specimen,
  ground,
}: {
  specimen: FrameSpecimen;
  ground: { background: string; ink: string };
}): ReactElement {
  return (
    <figure className="vf-ds-pane-frame-figure">
      {/* A real WIDTH — the narrow specimen is 200px and the package's own
          observer decides what that means, rather than this fixture writing
          `data-vf-narrow` by hand and calling it a state. The ground the
          terminal draws on, opaque: a specimen stands on the page, not in a
          deck. */}
      <FramedPane
        specimen={specimen}
        active
        style={{
          width: specimen.narrow ? 200 : 320,
          height: 132,
          background: ground.background,
        }}
      />
      <figcaption>{specimen.caption}</figcaption>
    </figure>
  );
}

/** The panes a deck fixture holds, left to right: a bare shell (selected), a
 * working agent, and one whose process has ended. */
const DECK_PANES = ["shell", "working", "exited"] as const;

/**
 * A DECK OF THEM, for a stage to hold (round 3 — the Lip's specimen): three of
 * the specimens above as a deck's panes, side by side, filling the box
 * `GodviewStage` hands its deck. This file still owns no markup of the frame's
 * and none of the stage's: the stage draws the Lip, the groove and the well
 * (`godview.css`), and these are what sits in the well.
 *
 * Each pane paints the terminal's ground at the viewer's PANE OPACITY — the
 * deck's default, 82% — as ghosttea paints a real pane's, because that is what
 * the well is judged by: the frame's tone reads through a pane by exactly as
 * much here as it does in the product.
 */
export function PaneFrameDeck({ theme }: { theme: "light" | "dark" }): ReactElement {
  const ground = terminalGround(godviewTerminalTheme(DEFAULT_DECK_APPEARANCE, theme));
  const glass = `${Math.round(DEFAULT_DECK_APPEARANCE.opacity * 100)}%`;
  return (
    <div
      className="vf-deck-framed vf-ds-pane-deck"
      style={
        {
          "--vf-godview-terminal-ink": ground.ink,
          // PF-2: the mode's two badge values, said here too so the deck reads them wherever it is mounted
          "--vf-pane-badge-ink": `var(--vf-godview-${theme}-pane-badge-ink)`,
          "--vf-pane-badge-shade": `var(--vf-godview-${theme}-pane-badge-shade)`,
        } as CSSProperties
      }
    >
      {DECK_PANES.map((id, index) => {
        const specimen = SPECIMENS.find((entry) => entry.id === id);
        return specimen === undefined ? null : (
          <FramedPane
            key={id}
            specimen={specimen}
            active={index === 0}
            style={{
              minWidth: 0,
              height: "100%",
              flex: "1 1 0",
              background: `color-mix(in srgb, ${ground.background} ${glass}, transparent)`,
            }}
          />
        );
      })}
    </div>
  );
}

export function PaneFramePreview(): ReactElement {
  const light = terminalGround(godviewTerminalTheme(DEFAULT_DECK_APPEARANCE, "light"));
  const dark = terminalGround(godviewTerminalTheme(DEFAULT_DECK_APPEARANCE, "dark"));
  return (
    <div className="vf-ds-pane-frames">
      {[
        { id: "light", ground: light },
        { id: "dark", ground: dark },
      ].map((theme) => (
        <div
          key={theme.id}
          className="vf-deck-framed vf-ds-pane-frame-deck"
          style={
            {
              "--vf-godview-terminal-ink": theme.ground.ink,
              // PF-2 (DESIGN.md §2.7 "The pane frame's capsules"): the two values a Godview mode hands the frame's
              // selected badge, as the deck's own theme block hands them
              "--vf-pane-badge-ink": `var(--vf-godview-${theme.id}-pane-badge-ink)`,
              "--vf-pane-badge-shade": `var(--vf-godview-${theme.id}-pane-badge-shade)`,
            } as CSSProperties
          }
        >
          {SPECIMENS.map((specimen) => (
            <PaneSpecimen key={specimen.id} specimen={specimen} ground={theme.ground} />
          ))}
        </div>
      ))}
    </div>
  );
}
