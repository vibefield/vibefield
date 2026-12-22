import type { AgentContextPart, AgentContextResult, AgentContextRow } from "@vibefield/contracts";
import { formatPercent, formatTokens } from "@vibefield/puppeteer-view-sdk/toolkit";
import { type CSSProperties, type MouseEvent, type ReactElement, useState } from "react";
import { useSaid } from "./HeaderBubble";
import { placeOf } from "./use-opened";
import { piecesOf, type Shade, shadesOf } from "./window-parts";

const stand = (left: number, width: number): CSSProperties =>
  ({ "--left": `${left}%`, "--width": `${width}%` }) as CSSProperties;
const wear = ({ share, shade }: Shade): CSSProperties =>
  ({ "--share": `${share}%`, "--shade": shade }) as CSSProperties;

const figures = (of: readonly { name: string; tokens?: number | undefined }[]): string =>
  of.flatMap(({ name, tokens }) => (tokens ? [`${name} ${formatTokens(tokens)}`] : [])).join(", ");

/** The whole window, or what is gone into: a part of it, then a row of that. Until its parts are read it is the total alone. */
export function WindowBar({
  answer,
  percent,
  inPart,
  inRow,
  lit,
  opens,
  onPress,
}: {
  answer: AgentContextResult | undefined;
  percent: number;
  inPart: AgentContextPart | undefined;
  inRow: AgentContextRow | undefined;
  /** which row of the list under it the pointer or the keyboard rests on, and what each of them goes into */
  lit: number | undefined;
  opens: readonly (string | undefined)[];
  onPress: (at: number, press: MouseEvent) => void;
}): ReactElement {
  const {
    parts = [],
    windowTokens = 1,
    compactsAtTokens: compactsAt,
  }: Partial<AgentContextResult> = answer ?? {};
  const [fromTotal] = useState(answer === undefined);
  const hatch = useSaid(compactsAt && `Compacts here, at ${formatTokens(compactsAt)}`);
  const pieces = piecesOf(parts, windowTokens);
  const opened = inRow ?? inPart;
  const legend = (of: AgentContextPart | AgentContextRow | undefined, at: number | undefined) =>
    of === opened && at !== undefined
      ? {
          "data-piece": at,
          "data-lit": lit === at ? "" : undefined,
          "data-opens": opens[at] === undefined ? undefined : "",
        }
      : undefined;
  const said = inPart
    ? figures(inRow?.holds ?? inPart.rows)
    : [
        figures(parts) || `${formatPercent(percent)} full`,
        ...(compactsAt ? [`Compacts at ${formatTokens(compactsAt)}`] : []),
      ].join(". ");
  return (
    // biome-ignore lint/a11y: the pointer's short way to what the list's own buttons go into
    <div
      className="vf-context-bar"
      role="img"
      aria-label={said}
      data-from-total={fromTotal ? "" : undefined}
      data-in={inPart ? "" : undefined}
      onClick={(press) => {
        const at = placeOf(press.target);
        if (at !== undefined) onPress(at, press);
      }}
    >
      {compactsAt && (
        <i
          className="vf-context-hatch"
          style={{ left: `${(compactsAt / windowTokens) * 100}%` }}
          {...hatch}
        />
      )}
      {pieces.length === 0 && (
        <span className="vf-context-piece" style={stand(0, Math.min(100, percent))}>
          <i />
        </span>
      )}
      {pieces.map(({ part, left, width }) => (
        <span
          key={part.id}
          className="vf-context-piece"
          data-part={part.id}
          data-opened={part === inPart ? "" : undefined}
          style={stand(left, width)}
          {...legend(undefined, parts.indexOf(part))}
        >
          {shadesOf(part.rows).map((shade) => {
            const row = shade.row === undefined ? undefined : part.rows[shade.row];
            return (
              <i
                key={shade.row ?? "all"}
                data-opened={row && row === inRow ? "" : undefined}
                style={wear(shade)}
                {...legend(part, shade.row)}
              >
                {shadesOf(row?.holds ?? []).map((held) => (
                  <i key={held.row ?? "all"} style={wear(held)} {...legend(row, held.row)} />
                ))}
              </i>
            );
          })}
        </span>
      ))}
    </div>
  );
}
