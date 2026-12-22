import {
  type AgentContextItem,
  type AgentContextPart,
  type AgentContextRow,
  NATIVE_PROFILE_SET_ID,
} from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import { formatPercent, formatTokens } from "@vibefield/puppeteer-view-sdk/toolkit";
import {
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import type { ChromeRun } from "../monitor/chrome-facts";
import { paneFrameAgentFacts } from "../monitor/pane-frame-facts";
import { useOverflowMark } from "../profiles-column/column-parts";
import { useSaid } from "./HeaderBubble";
import { HeaderRows } from "./HeaderRows";
import { HeaderBack, HeaderWay, type HeaderWays, HistoryWay } from "./HeaderWay";
import { profileOf, usePaneHeader } from "./header-store";
import { useLit, useOpened } from "./use-opened";
import { useRead } from "./use-read";
import { WindowBar } from "./WindowBar";
import { holdsNothing, shadeOf } from "./window-parts";
import "./context-card.css";

// THE CONTEXT CARD (DESIGN.md §8 "Context"): one bar for the whole window, a colour for each part, and the list that is its
// legend. A part pressed in either has the bar and the list to itself, and so has a server or a source of skills in it.

/** The agent itself may be what answers, so it isn't asked at every step it takes. */
const RESTS_MS = 2_000;

interface Thing {
  readonly mark: GlyphName;
  /** the mark of one whose owner says more than what it is, by the row's kind */
  readonly whose?: Readonly<Record<string, GlyphName>>;
  /** its rows' names are code */
  readonly code?: true;
  /** what one of its rows holds */
  readonly holds?: string;
}
/** The parts whose rows are things, not messages. */
const THINGS: Readonly<Record<string, Thing>> = {
  mcp: { mark: "link", whose: { vibefield: "sparkle" }, code: true, holds: "tool" },
  skills: {
    mark: "plugin",
    whose: { vibefield: "sparkle", yours: "person", project: "folder" },
    holds: "skill",
  },
  instructions: { mark: "document", code: true },
};

/** A row of a part, or a tool or a skill that such a row holds. */
type Inside = AgentContextRow & Pick<AgentContextItem, "about">;

export function ContextCard({ run, ways }: { run: ChromeRun; ways: HeaderWays }): ReactElement {
  const header = usePaneHeader();
  const percent = paneFrameAgentFacts(run)?.contextPercent;
  const { answer, failed } = useRead(
    () => header.port.context(run.runtimeRunId),
    percent,
    RESTS_MS,
  );
  const { into, root } = useOpened();
  const { lit, light } = useLit();
  const parts = answer?.parts ?? [];
  const part = parts.find(({ id }) => id === into[0]);
  const holder = part?.rows.find((row) => row.name === into[1] && row.holds?.length);
  const opened = holder ?? part;

  // a later answer may not have what was gone into: out of it, a step at a time
  const astray = answer ? into.length - (holder ? 2 : part ? 1 : 0) : 0;
  useEffect(() => {
    if (astray > 0) header.back();
  }, [astray, header]);

  const rows: readonly Inside[] = holder?.holds ?? part?.rows ?? [];
  const opens = part
    ? rows.map(({ name, holds }) => (holds?.length ? name : undefined))
    : parts.map(({ id, rows: { length } }) => (length > 0 ? id : undefined));
  const press = (at: number): void => {
    const step = opens[at];
    if (step !== undefined) header.enter(step);
  };
  const inList = (at: number): InList => ({
    at,
    lit: lit === at,
    opens: opens[at],
    onPress: press,
  });
  const thing = part && THINGS[part.id];
  // with no figures there is nothing for a bar to divide, nor for the list to be the legend of
  const figured = (part ? rows : parts).some(({ tokens }) => tokens);
  const more = holder && moreOf(holder);
  const { settings } = ways;
  return (
    <div className="vf-header-opens vf-header-context" {...root} {...light}>
      <div className="vf-header-head">
        {part && opened ? (
          <p>
            <HeaderBack word={opened.name} to={holder ? part.name : "the whole window"} />
            {opened.tokens !== undefined
              ? `${formatTokens(opened.tokens)} tokens`
              : holder
                ? manyOf(holder, thing)
                : part.count}
          </p>
        ) : (
          <p>
            <b className="vf-header-figure">{formatPercent(percent)}</b>
            {standsOf(run)}
          </p>
        )}
        <HistoryWay run={run} ways={ways} />
        <HeaderWay
          word="Settings"
          mark={<FieldGlyph name="gear" size={13} />}
          onGo={settings && (() => settings(profileOf(run) ?? NATIVE_PROFILE_SET_ID))}
        />
      </div>
      {(!part || figured) && (
        <WindowBar
          answer={answer}
          percent={percent ?? 0}
          inPart={part}
          inRow={holder}
          lit={lit}
          opens={opens}
          onPress={press}
        />
      )}
      {parts.length > 0 && (
        <HeaderRows key={String(into)}>
          {part
            ? rows.map((row, at) => (
                <InsideRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: two rows may share a name, and the bar lights them by their place
                  key={at}
                  {...inList(at)}
                  row={row}
                  thing={thing}
                  mark={
                    (!holder && markOf(thing, row, run.kind)) ||
                    (figured && <Swatch shade={shadeOf(at)} />)
                  }
                />
              ))
            : parts.map((one, at) => (
                <PartRow key={one.id} {...inList(at)} part={one} coloured={figured} />
              ))}
          {more && (
            <Row {...inList(rows.length)}>
              <em>{more}</em>
            </Row>
          )}
        </HeaderRows>
      )}
      {parts.length === 0 && (failed || (answer && answer.reason !== "unread")) && (
        <p className="vf-header-line">What's in it can't be read here.</p>
      )}
    </div>
  );
}

/** "92k of 400k", by the run's own row, as the ring's percent beside it is: the reading may be of another moment. */
function standsOf({ context }: ChromeRun): string | undefined {
  const { usedTokens, windowTokens } = { ...context } as Record<string, unknown>;
  return typeof usedTokens === "number" && typeof windowTokens === "number"
    ? `${formatTokens(usedTokens)} of ${formatTokens(windowTokens)}`
    : undefined;
}

/** "3 tools" */
function manyOf({ count, holds = [] }: AgentContextRow, thing: Thing | undefined): string {
  const many = count ?? holds.length;
  return thing?.holds ? `${many} ${thing.holds}${many === 1 ? "" : "s"}` : `${many}`;
}

/** What a row counts beyond the things it names. */
function moreOf({ count = 0, holds = [] }: AgentContextRow): string | undefined {
  const more = count - holds.length;
  return holds.length > 0 && more > 0 ? `and ${more} more` : undefined;
}

interface InList {
  readonly at: number;
  readonly lit: boolean;
  /** what a press on it goes into */
  readonly opens: string | undefined;
  readonly onPress: (at: number) => void;
}

/** A row of the card's list: walked by the arrows, one of them Tab's stop, lit with its piece of the bar. */
function Row({
  at,
  lit,
  opens,
  onPress,
  children,
  ...more
}: InList & HTMLAttributes<HTMLElement>): ReactElement {
  const row = {
    ...more,
    className: "vf-header-row",
    "data-header-row": "",
    "data-piece": at,
    "data-lit": lit ? "" : undefined,
    tabIndex: at === 0 ? 0 : -1,
  };
  if (opens === undefined) return <li {...row}>{children}</li>;
  return (
    <li>
      <button type="button" {...row} data-opens={opens} onClick={() => onPress(at)}>
        {children}
        <FieldGlyph name="chevron" size={11} />
      </button>
    </li>
  );
}

const Named = ({
  name,
  after,
  code,
}: {
  name: string;
  after: string | number | undefined;
  code?: boolean | undefined;
}): ReactElement => (
  <span className="vf-header-name" data-code={code ? "" : undefined}>
    {name}
    {after !== undefined && <small>{after}</small>}
  </span>
);

const Swatch = ({ shade }: { shade?: number }): ReactElement => (
  <i className="vf-context-swatch" style={{ "--shade": shade } as CSSProperties} />
);

function PartRow({
  part,
  coloured,
  ...inList
}: InList & {
  part: AgentContextPart;
  /** the bar has a colour for each part, and the list says whose it is */
  coloured: boolean;
}): ReactElement {
  const thing = THINGS[part.id];
  const empty = holdsNothing(part);
  return (
    <Row {...inList} data-part={part.id} data-off={empty ? "" : undefined}>
      {coloured || !thing ? <Swatch /> : <FieldGlyph name={thing.mark} size={14} />}
      <Named name={part.name} after={empty ? undefined : part.count} />
      {empty ? <em>None</em> : part.tokens !== undefined && <b>{formatTokens(part.tokens)}</b>}
    </Row>
  );
}

function InsideRow({
  row,
  thing,
  mark,
  ...inList
}: InList & { row: Inside; thing: Thing | undefined; mark: ReactNode }): ReactElement {
  const header = usePaneHeader();
  const { name, tokens, count, of, off, about, path } = row;
  const pressed = useRef(false);
  const names = [...new Set(row.holds?.map((one) => one.name))];
  const more = moreOf(row);
  const said = useSaid(
    names.length > 0 ? (
      <Held key={inList.at} mark={mark} thing={thing} row={row} names={names} more={more} />
    ) : (
      (about || path) && <Says about={about} path={path} />
    ),
    names.length > 0,
  );
  return (
    <Row
      {...inList}
      {...said}
      {...(path && {
        // both presses are on it: the first of a double-click may have been on what brought it here
        onClick: () => {
          pressed.current = true;
        },
        onDoubleClick: () => pressed.current && header.openFile(path),
        onKeyDown: ({ key }: KeyboardEvent) => key === "Enter" && header.openFile(path),
        "aria-keyshortcuts": "Enter",
      })}
      data-off={off ? "" : undefined}
      aria-description={[...names, more, about || path].filter(Boolean).join(", ") || undefined}
    >
      {mark}
      <Named name={name} after={count ?? of} code={thing?.code} />
      {off ? <em>{off}</em> : tokens !== undefined && <b>{formatTokens(tokens)}</b>}
    </Row>
  );
}

function markOf(
  thing: Thing | undefined,
  { kind = "" }: AgentContextRow,
  agent: string,
): ReactElement | undefined {
  if (thing === undefined) return undefined;
  if (kind === "agent" && thing.holds) {
    return (
      <span className="vf-header-agent">
        <AgentIcon providerId={agent} />
      </span>
    );
  }
  return <FieldGlyph name={thing.whose?.[kind] ?? thing.mark} size={14} />;
}

/** A name in its pieces, each with the joint it ends at: it goes on to a second line between two of them, never inside one. */
const Pieces = ({ joint, children }: { joint: "_" | "/"; children: string }): ReactElement => (
  <>
    {children.split(new RegExp(`(?<=${joint})`, "u")).map((piece, at) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: one name's own pieces, in their order
      <span key={at} className="vf-header-piece">
        {piece}
      </span>
    ))}
  </>
);

/** What the author of a tool or a skill says of it, or else where its file is: a bubble says one thing. Then how to open
 * the file. */
const Says = ({ about, path }: Pick<Inside, "about" | "path">): ReactElement => (
  <span className="vf-header-says">
    {about || (path && <Pieces joint="/">{path}</Pieces>)}
    {path && (
      <>
        <br />
        <small>Double-click to open</small>
      </>
    )}
  </span>
);

/** What a server or a source of skills holds, a name to a line. */
function Held({
  mark,
  thing,
  row,
  names,
  more,
}: {
  mark: ReactNode;
  thing: Thing | undefined;
  row: AgentContextRow;
  names: readonly string[];
  more: string | undefined;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useOverflowMark(list, true, names.length);
  return (
    <>
      <header>
        {mark}
        <b>{row.name}</b>
        <small>
          <span>{manyOf(row, thing)}</span>
          {row.tokens !== undefined && <span> · {formatTokens(row.tokens)} tokens</span>}
        </small>
      </header>
      <div ref={list} className="vf-header-held">
        <ul
          data-code={thing?.code ? "" : undefined}
          style={{ columns: `150px ${names.length > 16 ? 3 : names.length > 5 ? 2 : 1}` }}
        >
          {names.map((one) => (
            <li key={one}>
              <Pieces joint="_">{one}</Pieces>
            </li>
          ))}
          {more && <li className="vf-header-more">{more}</li>}
        </ul>
      </div>
    </>
  );
}
