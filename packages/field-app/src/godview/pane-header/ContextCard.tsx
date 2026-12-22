import {
  type AgentContextPart,
  type AgentContextRow,
  NATIVE_PROFILE_SET_ID,
} from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import { formatPercent, formatTokens } from "@vibefield/puppeteer-view-sdk/toolkit";
import { type CSSProperties, type ReactElement, type ReactNode, useEffect, useRef } from "react";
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
// legend. A part pressed in either has the bar and the list to itself.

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
  const opened = parts.find((part) => part.id === into);

  // a later answer may not have the part that is opened
  const gone = answer !== undefined && into !== undefined && opened === undefined;
  useEffect(() => {
    if (gone) header.back();
  }, [gone, header]);

  const open = (part: AgentContextPart): void => {
    if (opened === undefined && part.rows.length > 0) header.enter(part.id);
  };
  const coloured = parts.some((part) => part.tokens);
  const { settings } = ways;
  return (
    <div className="vf-header-opens vf-header-context" {...root} {...light}>
      <div className="vf-header-head">
        {opened ? (
          <p>
            <HeaderBack word={opened.name} to="the whole window" />
            {opened.tokens === undefined ? opened.count : `${formatTokens(opened.tokens)} tokens`}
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
      <WindowBar answer={answer} percent={percent ?? 0} opened={opened} lit={lit} onOpen={open} />
      {parts.length > 0 && (
        <HeaderRows key={into}>
          {opened
            ? opened.rows.map((row, at) => (
                <ThingRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: two rows may share a name, and the bar lights them by their place
                  key={at}
                  at={at}
                  lit={lit === at}
                  part={opened}
                  row={row}
                  agent={run.kind}
                />
              ))
            : parts.map((part, at) => (
                <PartRow
                  key={part.id}
                  at={at}
                  lit={lit === at}
                  part={part}
                  coloured={coloured}
                  onOpen={open}
                />
              ))}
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

interface InList {
  at: number;
  lit: boolean;
}
/** What every row of the card's list is: walked by the arrows, one of them Tab's stop, lit with its piece of the bar. */
const rowOf = ({ at, lit }: InList) => ({
  className: "vf-header-row",
  "data-header-row": "",
  "data-piece": at,
  "data-lit": lit ? "" : undefined,
  tabIndex: at === 0 ? 0 : -1,
});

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
  onOpen,
  ...inList
}: InList & {
  part: AgentContextPart;
  /** the bar has a colour for each part, and the list says whose it is */
  coloured: boolean;
  onOpen: (part: AgentContextPart) => void;
}): ReactElement {
  const thing = THINGS[part.id];
  const empty = holdsNothing(part);
  const words = (
    <>
      {coloured || !thing ? <Swatch /> : <FieldGlyph name={thing.mark} size={14} />}
      <Named name={part.name} after={empty ? undefined : part.count} />
      {part.tokens !== undefined && <b>{formatTokens(part.tokens)}</b>}
    </>
  );
  const row = { ...rowOf(inList), "data-part": part.id };
  if (part.rows.length > 0) {
    return (
      <li>
        <button type="button" {...row} data-opens={part.id} onClick={() => onOpen(part)}>
          {words}
          <FieldGlyph name="chevron" size={11} />
        </button>
      </li>
    );
  }
  return (
    <li {...row} data-off={empty ? "" : undefined}>
      {words}
      {empty && <em>None</em>}
    </li>
  );
}

function ThingRow({
  part,
  row,
  agent,
  ...inList
}: InList & { part: AgentContextPart; row: AgentContextRow; agent: string }): ReactElement {
  const thing = THINGS[part.id];
  const mark = markOf(thing, row, agent) ?? <Swatch shade={shadeOf(inList.at)} />;
  const names = [...new Set(row.holds?.map(({ name }) => name))];
  const unnamed = (row.count ?? 0) - (row.holds?.length ?? 0);
  const more = names.length > 0 && unnamed > 0 ? `and ${unnamed} more` : undefined;
  const said = useSaid(
    names.length > 0 ? (
      <Held key={inList.at} mark={mark} thing={thing} row={row} names={names} more={more} />
    ) : (
      row.path && <Pieces joint="/">{row.path}</Pieces>
    ),
    names.length > 0,
  );
  return (
    <li
      {...rowOf(inList)}
      data-off={row.off ? "" : undefined}
      aria-description={[...names, more ?? row.path].filter(Boolean).join(", ") || undefined}
      {...said}
    >
      {mark}
      <Named name={row.name} after={row.count ?? row.of} code={thing?.code} />
      {row.off ? <em>{row.off}</em> : row.tokens !== undefined && <b>{formatTokens(row.tokens)}</b>}
    </li>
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

/** What a server or a source of skills holds, a name to a line. */
function Held({
  mark,
  thing,
  row: { name, count, tokens },
  names,
  more,
}: {
  mark: ReactNode;
  thing: Thing | undefined;
  row: AgentContextRow;
  names: readonly string[];
  more: string | undefined;
}): ReactElement {
  const many = count ?? names.length;
  const list = useRef<HTMLDivElement>(null);
  useOverflowMark(list, true, names.length);
  return (
    <>
      <header>
        {mark}
        <b>{name}</b>
        <small>
          <span>
            {many} {thing?.holds}
            {many === 1 ? "" : "s"}
          </span>
          {tokens !== undefined && <span> · {formatTokens(tokens)} tokens</span>}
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
