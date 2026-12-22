import {
  AGENT_SPEND,
  type AgentSpendMember,
  type AgentSpendResult,
  type AgentSpendStep,
} from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { formatShort, formatTokens } from "@vibefield/puppeteer-view-sdk/toolkit";
import {
  clockRanMs,
  formatRunTime,
  type PaneFrameClock,
  SPEND_MANIFEST,
  ViewMark,
} from "@vibefield/puppeteer-views";
import { type ReactElement, type ReactNode, useMemo, useState } from "react";
import type { ChromeRun } from "../monitor/chrome-facts";
import { useSaid } from "./HeaderBubble";
import { HeaderRows } from "./HeaderRows";
import { HeaderBack, HeaderWay, type HeaderWays, HistoryWay } from "./HeaderWay";
import { useHeaderWord, usePaneHeader } from "./header-store";
import {
  CENT,
  dollarWords,
  moneySpoken,
  moneyWords,
  type Used,
  usedOf,
  usedOfRun,
} from "./header-words";
import { SpendPicture } from "./SpendPicture";
import { type Amount, KINDS, type Kind, laidOut, openTimeOf, stoodAt } from "./session-climb";
import { useLit, useOpened } from "./use-opened";
import { useRead } from "./use-read";
import "./spend-card.css";

// THE TIME AND COST CARD (DESIGN.md §8 "Time and cost"): what a session used, climbing over the time it was open. Now is
// the header's own figures; any other moment is worked out of the steps `agent.spend` answers.

const MINUTE = 60_000;
/** The daemon lays together every conversation the pane has held, so it isn't asked for each cent. */
const RESTS_MS = 5_000;
/** how many steps the time so far is asked in */
const STEPS = 120;
/** what a moment says before anything was used */
const NOTHING = "nothing yet";
/** under a minute isn't none */
const workedTime = (ms: number): string => (ms > 0 && ms < MINUTE ? "<1m" : formatRunTime(ms));

const KIND_WORDS: Readonly<Record<Kind, readonly [name: string, says: string]>> = {
  input: ["Input", "New text sent to the model"],
  cacheWrite: ["Cache writes", "Text kept for the next request"],
  cacheRead: ["Cache reads", "Text read again from the cache"],
  output: ["Output", "What the model writes, its thinking too"],
  other: ["Other", "What isn't counted in tokens, like a web search"],
};

export function SpendCard({
  run,
  clock,
  ways,
}: {
  run: ChromeRun;
  clock: PaneFrameClock | undefined;
  ways: HeaderWays;
}): ReactElement {
  const header = usePaneHeader();
  const ran = useRan(clock);
  const now = usedOfRun(run);
  const stepMs = Math.max(AGENT_SPEND.MIN_STEP_MS, Math.ceil((ran ?? STEPS * MINUTE) / STEPS));
  const { answer, failed } = useRead(
    () => header.port.spend(run.runtimeRunId, stepMs),
    `${now.usd} ${now.tokens} ${now.partial}`,
    RESTS_MS,
  );
  const session = useMemo(() => answer && layOut(answer, ran), [answer, ran]);
  const inside = useOpened();
  const { lit, light } = useLit();
  const [moment, setMoment] = useState<number>();

  const opened = inside.into.length > 0;
  const shown = session && (opened ? session.subagents : session.steps);
  const stood = shown && stoodAt(shown, moment);
  const priced = now.usd !== undefined;
  /** a part of the session by the header's rules: where the whole has no price at all, a part of it says none */
  const words = ({ tokens, usd }: Amount, partial = now.partial): Used =>
    usedOf(tokens, priced ? usd : undefined, partial);
  const used =
    stood === undefined || (moment === undefined && !opened)
      ? now
      : words(stood, opened ? session?.partial : undefined);
  const time = moment ?? ran ?? session?.time.length;
  const whole = session && stoodAt(session.steps).kinds;
  // one that comes to less than a cent has no row, and one whose price isn't known has its tokens to say
  const kinds = KINDS.filter((kind) => {
    const { tokens, usd } = words(whole?.[kind] ?? { tokens: 0 });
    return usd === undefined ? tokens > 0 : usd >= CENT;
  });
  return (
    <div className="vf-header-opens vf-header-spend" {...inside.root} {...light}>
      <div className="vf-header-head">
        {opened ? (
          <p>
            <HeaderBack word="Subagents" to="the whole session" />
            {moneyWords(used) || NOTHING}
            {!used.usd && used.tokens > 0 && " tokens"}
          </p>
        ) : (
          <p>
            {time !== undefined && (
              <Figure figure={formatRunTime(time)}>
                {stood && (
                  <>
                    <i className="vf-spend-dash" />
                    {workedTime(stood.workedMs)} working
                  </>
                )}
              </Figure>
            )}
            {(now.usd ?? now.tokens) > 0 && <Money used={used} />}
          </p>
        )}
        <HistoryWay run={run} ways={ways} />
        <HeaderWay
          word="Open in Spend"
          mark={<ViewMark mark={SPEND_MANIFEST.mark} fallback="" />}
          onGo={ways.spend}
        />
      </div>
      {!answer && !failed && (
        <div className="vf-spend-picture">
          <div className="vf-spend-worked" />
        </div>
      )}
      {session && shown && (
        <SpendPicture
          laid={shown}
          time={session.time}
          of={priced ? "usd" : "tokens"}
          now={opened ? 0 : (now.usd ?? now.tokens)}
          lit={opened || lit === undefined ? undefined : kinds[lit]}
          moment={moment}
          said={
            moment === undefined
              ? "Now"
              : `${formatRunTime(moment)} in, ${moneySpoken(used) || NOTHING}`
          }
          onRead={setMoment}
        />
      )}
      {session && stood && (
        <HeaderRows key={inside.into[0]}>
          {opened
            ? session.members.map(({ member, steps }, at) => (
                <MemberRow key={member.id ?? "others"} at={at} member={member}>
                  <Figures
                    used={words(stoodAt(steps, moment), member.coverage === "partial")}
                    priced={priced}
                  />
                </MemberRow>
              ))
            : kinds.map((kind, at) => (
                <KindRow key={kind} at={at} kind={kind} lit={lit === at}>
                  <Figures used={words(stood.kinds[kind])} priced={priced} />
                </KindRow>
              ))}
          {!opened && session.members.length > 0 && (
            <li className="vf-spend-subagents">
              <button
                type="button"
                className="vf-header-row"
                data-header-row=""
                data-opens="subagents"
                tabIndex={kinds.length === 0 ? 0 : -1}
                onClick={() => header.enter("subagents")}
              >
                <FieldGlyph name="agents" size={14} />
                <span className="vf-header-name">
                  Subagents
                  <small>{session.count}</small>
                  <FieldGlyph name="chevron" size={11} />
                </span>
                <Figures
                  used={words(stoodAt(session.subagents, moment), session.partial)}
                  priced={priced}
                />
              </button>
            </li>
          )}
        </HeaderRows>
      )}
      {!session && (answer || failed) && (
        <p className="vf-header-line">
          {failed ? "History can't be read right now." : "History hasn't read this session."}
        </p>
      )}
    </div>
  );
}

/** An answer's session along the time it was open, and its subagents beside it; none where History hasn't read it. */
function layOut(
  { sessions: [session], sinceMs, untilMs, stepMs = 0 }: AgentSpendResult,
  ran: number | undefined,
) {
  if (session === undefined) return undefined;
  const span = untilMs - sinceMs;
  const whole = { fromMs: sinceMs, toMs: untilMs, openMs: Math.min(ran ?? span, span) };
  const time = openTimeOf(session.open?.length ? session.open : [whole], ran ?? 0);
  const lay = (steps: readonly AgentSpendStep[] = []) => laidOut(steps, stepMs, time);
  const subagents = (session.members ?? []).filter((member) => !member.root);
  return {
    time,
    steps: lay(session.steps),
    members: subagents.map((member) => ({ member, steps: lay(member.steps) })),
    subagents: lay(subagents.flatMap(({ steps = [] }) => steps)),
    count: subagents.reduce((sum, { others = 1 }) => sum + others, 0),
    partial: subagents.some(({ coverage }) => coverage === "partial"),
  };
}

/** How long it has run, read when its header read it. It draws again as the header's words change. */
function useRan(clock: PaneFrameClock | undefined): number | undefined {
  const { now } = usePaneHeader();
  const ran = (): number | undefined => clock && clockRanMs(clock, now());
  useHeaderWord(() => formatRunTime(ran() ?? 0));
  return ran();
}

const Figure = ({
  figure,
  children,
  ...said
}: { figure: string; children: ReactNode } & ReturnType<typeof useSaid>): ReactElement => (
  <span className="vf-spend-figure" {...said}>
    <b className="vf-header-figure">{figure}</b>
    <small>{children}</small>
  </span>
);

/** What it used in money, or in tokens where nothing has a price. */
function Money({ used }: { used: Used }): ReactElement {
  const { tokens, usd = 0, partial } = used;
  const said = useSaid(
    usd > 0 &&
      `An estimate at the provider's API price list. A subscription isn't billed for it.${
        partial ? " Part of it has no price." : ""
      }`,
  );
  const figure = moneyWords(used);
  if (!figure) return <span className="vf-spend-figure">{NOTHING}</span>;
  return (
    <Figure figure={figure} {...said}>
      {usd > 0 ? `${formatTokens(tokens)} tokens, at API prices` : "tokens"}
    </Figure>
  );
}

/** A row's tokens and its dollars, in two columns; one where the session has no price. */
const Figures = ({
  used: { tokens, usd },
  priced,
}: {
  used: Used;
  priced: boolean;
}): ReactElement => (
  <>
    {(tokens > 0 || !priced) && <b className="vf-spend-tokens">{formatTokens(tokens)}</b>}
    {priced && <b className="vf-spend-dollars">{usd !== undefined && dollarWords(usd)}</b>}
  </>
);

function KindRow({
  at,
  lit,
  kind,
  children,
}: {
  at: number;
  lit: boolean;
  kind: Kind;
  children: ReactNode;
}): ReactElement {
  const [name, says] = KIND_WORDS[kind];
  const said = useSaid(says);
  return (
    <li
      className="vf-header-row"
      data-header-row=""
      data-piece={at}
      data-lit={lit ? "" : undefined}
      tabIndex={at === 0 ? 0 : -1}
      aria-description={says}
      {...said}
    >
      <i className="vf-spend-swatch" data-kind={kind} />
      <span className="vf-header-name">{name}</span>
      {children}
    </li>
  );
}

/** One subagent, or the rest of them. */
function MemberRow({
  at,
  member: { kind, others, model, workedMs },
  children,
}: {
  at: number;
  member: AgentSpendMember;
  children: ReactNode;
}): ReactElement {
  const says = [model, workedMs && formatShort(workedMs)].filter(Boolean).join(", ");
  const said = useSaid(says);
  return (
    <li
      className="vf-header-row"
      data-header-row=""
      tabIndex={at === 0 ? 0 : -1}
      aria-description={says || undefined}
      {...said}
    >
      <FieldGlyph name="agents" size={14} />
      <span className="vf-header-name">
        {others === undefined ? (kind ?? "Subagent") : `${others} more`}
      </span>
      {children}
    </li>
  );
}
