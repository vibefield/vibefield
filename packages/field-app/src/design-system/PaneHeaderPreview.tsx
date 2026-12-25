import {
  PaneFrame,
  type PaneFrameAgent,
  type PaneFrameClock,
  type PaneFrameSession,
  type PaneFrameVerbs,
} from "@vibefield/puppeteer-views";
import {
  type CSSProperties,
  type ReactElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { SparkShown } from "../chat/spark-shown";
import { DEFAULT_DECK_APPEARANCE } from "../godview/deck-appearance";
import { godviewTerminalTheme, terminalGround } from "../godview/deck-theme";
import type { GodviewTheme } from "../godview/GodviewTuningPanel";
import {
  paneFrameAgents,
  paneFrameClocks,
  ranBySession,
  runsByTerminal,
} from "../godview/monitor/pane-frame-facts";
import { HeaderButtons } from "../godview/pane-header/HeaderButtons";
import { HeaderCards } from "../godview/pane-header/HeaderCards";
import type { HeaderPort } from "../godview/pane-header/header-port";
import {
  createPaneHeader,
  type HeaderCard,
  PaneHeaderProvider,
  usePaneHeader,
} from "../godview/pane-header/header-store";
import { type Ask, askModel } from "../godview/pane-header/switch-rules";
import { PaneSparkView, paneSparkOf } from "../godview/pane-spark/PaneSpark";
import {
  HEADER_AGENTS,
  HEADER_NOW,
  HEADER_SPARKS,
  type HeaderAgent,
  headerDeck,
  headerSessionOf,
  SELDOM,
} from "./pane-header-fixtures";

// PF-23, PF-24 (DESIGN.md §2.7, §8 "The pane header's cards") — THE PANE HEADER ON FIXTURES: the SHIPPING buttons in the
// shipping frame, and the shipping cards over them, on decks this file lays out. The first is to press. The others are a
// pane each with its card held open, and `inert`: a card takes the keyboard as it opens and goes at the first press
// outside it, so two dozen of them could not stand on one page otherwise. What fieldd would answer is the fixture's
// (`pane-header-fixtures.ts`), and a way out of a card leads nowhere. A spark's star before the badge is the shipping one
// too (SA-9, 2026-12-24), and opens no chat here.

/** One pane of an agent, and what stands open in it. */
interface Plate {
  readonly id: string;
  readonly caption: string;
  readonly agent: HeaderAgent;
  readonly card?: HeaderCard;
  /** how far into the card */
  readonly into?: readonly string[];
  readonly ask?: Ask;
  /** what fieldd says otherwise */
  readonly answers?: Partial<HeaderPort>;
  /** the pane's width, where that is what it shows */
  readonly width?: number;
  /** the desktop it runs on, when that is another */
  readonly remote?: string;
}

const CARDS: readonly { card: HeaderCard; name: string }[] = [
  { card: "model", name: "Model and effort" },
  { card: "context", name: "Context" },
  { card: "spend", name: "Time and cost" },
];

const { working, blocked, max, ultra, persistent, serverOff, counted, total } = SELDOM;
const { partlyPriced, unpriced, fixed, velas, kiwi } = SELDOM;
const rejected = (reason: string): Partial<HeaderPort> => ({
  switchModel: async () => ({ status: "rejected", reason }),
});
const away = async (): Promise<never> => {
  throw new Error("away");
};
const unread: HeaderPort["spend"] = async () => ({
  sinceMs: 0,
  untilMs: HEADER_NOW,
  truncated: false,
  sessions: [],
});
const FABLE = askModel({ id: "fable", label: "Fable 5.2", controls: [] });

const RARE: readonly Plate[] = [
  {
    id: "waits",
    caption: "A model asked for in the middle of a turn: in italics until the turn ends",
    agent: working,
    card: "model",
    ask: FABLE,
    answers: rejected("working"),
  },
  {
    id: "refused",
    caption: "Refused, in the phone's words, and what serves stands again",
    agent: blocked,
    card: "model",
    ask: FABLE,
    answers: rejected("blocked"),
  },
  {
    id: "max",
    caption: "Claude Code at Max, for this session only, with Ultracode on beside it",
    agent: max,
    card: "model",
  },
  { id: "ultra", caption: "Codex at Ultra", agent: ultra, card: "model" },
  {
    id: "persistent",
    caption: "Codex at Persistent: the track rests under it",
    agent: persistent,
    card: "model",
  },
  {
    id: "no-models",
    caption: "Its models can't be read",
    agent: working,
    card: "model",
    answers: { models: away },
  },
  {
    id: "server-off",
    caption: "A server that can't connect: dim, and why",
    agent: serverOff,
    card: "context",
    into: ["mcp"],
  },
  {
    id: "skills-of-one",
    caption: "One step further in: a source's own skills, each a shade of the bar",
    agent: HEADER_AGENTS[0],
    card: "context",
    into: ["skills", "figma"],
  },
  {
    id: "counted",
    caption: "Counted and not named: three parts have a figure and don't open",
    agent: counted,
    card: "context",
  },
  {
    id: "total",
    caption: "No parts at all: the total alone in one colour",
    agent: total,
    card: "context",
  },
  {
    id: "history-away",
    caption: "History out of reach: the header's two figures and one line",
    agent: HEADER_AGENTS[0],
    card: "spend",
    answers: { spend: away },
  },
  {
    id: "history-unread",
    caption: "A session History hasn't read yet: the same two figures, and it says so",
    agent: HEADER_AGENTS[0],
    card: "spend",
    answers: { spend: unread },
  },
  {
    id: "partly-priced",
    caption: "A price known in part: a + after it, and tokens where there is no price",
    agent: partlyPriced,
    card: "spend",
  },
  {
    id: "unpriced",
    caption: "No price at all: tokens, in the header too",
    agent: unpriced,
    card: "spend",
  },
];

const HEADERS: readonly Plate[] = [
  { id: "at-400", caption: "400 wide: the cost goes", agent: working, width: 400 },
  { id: "at-340", caption: "340: the effort goes", agent: working, width: 340 },
  { id: "at-300", caption: "300: the time goes", agent: working, width: 300 },
  { id: "at-215", caption: "215: the model goes", agent: working, width: 215 },
  {
    id: "fixed",
    caption: "One that can't be switched while it runs: its model is words, not a button",
    agent: fixed,
  },
  {
    id: "remote",
    caption: "An agent of another desktop keeps the frame's own header",
    agent: HEADER_AGENTS[2],
    remote: "Mac mini",
  },
];

/** The star before the badge (SA-9, 2026-12-24): at the widths that decide it, and on a spark's own pane. */
const STARS: readonly Plate[] = [
  {
    id: "at-520",
    caption: "An agent a spark started: its star opens that spark's chat",
    agent: velas,
    width: 520,
  },
  { id: "at-320", caption: "320 wide: the pane's name gives it room", agent: velas, width: 320 },
  { id: "at-280", caption: "280: it has gone, and the time after it", agent: velas, width: 280 },
  { id: "own", caption: "The pane a spark thinks in wears that spark's", agent: kiwi },
];

/** An act the catalog takes for no one. */
const NOTHING = (): void => undefined;
const WAYS = { history: NOTHING, settings: NOTHING, spend: NOTHING };
const VERBS: PaneFrameVerbs = {
  stop: () => ({ accepted: true }),
  resume: NOTHING,
  zoom: NOTHING,
  zoomShortcut: "⌘⇧↵",
};

/** A pane as ghosttea lays one out, with the shipping frame in it and the shipping buttons in the frame's facts' place. */
function HeaderPane({
  agent: { kind, colour },
  session,
  facts,
  clock,
  spark,
  active,
  plate,
  ground,
}: {
  agent: HeaderAgent;
  session: PaneFrameSession;
  facts: PaneFrameAgent | undefined;
  clock: PaneFrameClock | undefined;
  spark: SparkShown | undefined;
  active: boolean;
  plate: Plate | undefined;
  ground: string;
}): ReactElement {
  const [pane, setPane] = useState<HTMLElement | null>(null);
  return (
    <div
      ref={setPane}
      className={`ghostty-pane vf-ds-header-pane${active ? " is-active" : ""}`}
      data-pane-id={kind}
      data-pane-accent=""
      style={{ background: ground, "--ghostty-pane-color": colour } as CSSProperties}
    >
      {pane && (
        <PaneFrame
          pane={pane}
          session={session}
          agent={facts}
          clock={clock}
          color={colour}
          zoomed={false}
          nowMs={HEADER_NOW}
          verbs={VERBS}
          {...(plate?.remote
            ? { remote: plate.remote }
            : {
                facts: (model) => (
                  <HeaderButtons
                    paneId={kind}
                    sessionId={session.id}
                    model={model}
                    nowMs={HEADER_NOW}
                  />
                ),
              })}
        />
      )}
      {pane && spark && <PaneSparkView pane={pane} shown={spark} onOpen={NOTHING} />}
      {pane && plate?.card && <Opened plate={plate} card={plate.card} />}
    </div>
  );
}

/** Opens a plate's card, once its pane has the button the card stands under. */
function Opened({ plate: { agent, into, ask }, card }: { plate: Plate; card: HeaderCard }): null {
  const header = usePaneHeader();
  useEffect(() => {
    if (header.open() !== null) return;
    header.toggle(agent.kind, headerSessionOf(agent).id, card);
    for (const step of into ?? []) header.enter(step);
    if (ask) header.ask(header.open()?.runtimeRunId ?? "", ask);
  }, [header, agent, card, into, ask]);
  return null;
}

/** A deck as `GodviewDeck` mounts one: its panes, and over them the cards their headers open. */
function HeaderDeck({
  agents,
  plate,
  theme,
}: {
  agents: readonly HeaderAgent[];
  plate?: Plate;
  theme: GodviewTheme;
}): ReactElement {
  const deckRef = useRef<HTMLDivElement>(null);
  const [{ chrome, header, panes, colors }] = useState(() => {
    const { chrome, port } = headerDeck(agents, plate?.answers);
    const live = createPaneHeader(port);
    live.follow(chrome);
    return {
      chrome,
      header: plate ? { ...live, close: NOTHING, back: NOTHING } : live,
      panes: agents.map((agent) => ({ id: agent.kind, agent, session: headerSessionOf(agent) })),
      colors: new Map(agents.map(({ kind, colour }) => [kind, colour])),
    };
  });
  const runs = runsByTerminal(useSyncExternalStore(chrome.subscribe, chrome.runs));
  const facts = paneFrameAgents(runs);
  const clocks = paneFrameClocks(
    panes.map(({ session }) => session),
    ranBySession(runs),
    () => plate?.remote !== undefined,
  );
  const sparkOn = (sessionId: string): SparkShown | undefined => {
    const spark = paneSparkOf(runs.get(sessionId));
    return HEADER_SPARKS.find((one) => one.spark === spark);
  };
  const ground = terminalGround(godviewTerminalTheme(DEFAULT_DECK_APPEARANCE, theme));
  return (
    <PaneHeaderProvider value={header}>
      <div
        className="vf-ds-header-deck"
        inert={plate !== undefined}
        style={{ width: plate?.width, maxWidth: "100%" }}
      >
        <div
          ref={deckRef}
          className="vf-deck-framed vf-ds-header-panes"
          style={{ "--vf-godview-terminal-ink": ground.ink } as CSSProperties}
        >
          {panes.map(({ id, agent, session }, at) => (
            <HeaderPane
              key={id}
              agent={agent}
              session={session}
              facts={facts.get(session.id)}
              clock={clocks.get(session.id)}
              spark={sparkOn(session.id)}
              active={at === 0}
              plate={plate}
              ground={ground.background}
            />
          ))}
        </div>
        <HeaderCards
          deckRef={deckRef}
          panes={panes}
          colors={colors}
          clocks={clocks}
          zoomedPaneId={null}
          active
          ways={WAYS}
        />
      </div>
    </PaneHeaderProvider>
  );
}

function PlateView({ plate, theme }: { plate: Plate; theme: GodviewTheme }): ReactElement {
  return (
    <figure data-header-plate={plate.id} data-card={plate.card}>
      <HeaderDeck agents={[plate.agent]} plate={plate} theme={theme} />
      <figcaption>{plate.caption}</figcaption>
    </figure>
  );
}

export function PaneHeaderPreview({ theme }: { theme: GodviewTheme }): ReactElement {
  const each = CARDS.flatMap(({ card, name }) =>
    HEADER_AGENTS.map((agent) => ({
      id: `${card}-${agent.kind}`,
      caption: `${name}: ${agent.label}`,
      agent,
      card,
    })),
  );
  return (
    <div className={`vf-godview vf-ds-headers theme-${theme}`}>
      <figure className="vf-ds-header-live">
        <HeaderDeck agents={HEADER_AGENTS} theme={theme} />
        <figcaption>
          Press one. An instruction file or a skill opens with a double-click. The lower two have no
          room under them, so theirs stand over their buttons.
        </figcaption>
      </figure>
      {[each, RARE, HEADERS].map((plates) => (
        <div key={plates[0]?.id} className="vf-ds-header-plates">
          {plates.map((plate) => (
            <PlateView key={plate.id} plate={plate} theme={theme} />
          ))}
        </div>
      ))}
      <div className="vf-ds-header-plates">
        {STARS.map((plate) => (
          <figure key={plate.id} data-star-plate={plate.id}>
            <HeaderDeck agents={[plate.agent]} plate={plate} theme={theme} />
            <figcaption>{plate.caption}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
