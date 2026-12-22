import type { AgentContextPart, AgentContextResult } from "@vibefield/contracts";
import { formatPercent, formatTokens } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { CSSProperties, ReactElement } from "react";
import { useSaid } from "./HeaderBubble";
import { piecesOf, shadesOf } from "./window-parts";

const stand = (left: number, width: number): CSSProperties =>
  ({ "--left": `${left}%`, "--width": `${width}%` }) as CSSProperties;

const figures = (of: readonly { name: string; tokens?: number | undefined }[]): string =>
  of.flatMap(({ name, tokens }) => (tokens ? [`${name} ${formatTokens(tokens)}`] : [])).join(", ");

/** The whole window, or the part of it that is opened. Until its parts are read it is the total alone. */
export function WindowBar({
  answer,
  percent,
  opened,
  lit,
  onOpen,
}: {
  answer: AgentContextResult | undefined;
  percent: number;
  opened: AgentContextPart | undefined;
  /** which part, or which row of the opened one, the pointer or the keyboard rests on */
  lit: number | undefined;
  onOpen: (part: AgentContextPart) => void;
}): ReactElement {
  const {
    parts = [],
    windowTokens = 1,
    compactsAtTokens: compactsAt,
  }: Partial<AgentContextResult> = answer ?? {};
  const hatch = useSaid(compactsAt && `Compacts here, at ${formatTokens(compactsAt)}`);
  const pieces = piecesOf(parts, windowTokens);
  const given = pieces.some(({ part }) => part === opened);
  const said = opened
    ? figures(opened.rows) || opened.name
    : [
        figures(parts) || `${formatPercent(percent)} full`,
        ...(compactsAt ? [`Compacts at ${formatTokens(compactsAt)}`] : []),
      ].join(". ");
  return (
    <div className="vf-context-bar" role="img" aria-label={said} data-in={given ? "" : undefined}>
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
      {pieces.map(({ part, left, width }) => {
        const at = parts.indexOf(part);
        return (
          // biome-ignore lint/a11y: the pointer's short way to what the part's own button in the list opens
          <span
            key={part.id}
            className="vf-context-piece"
            data-part={part.id}
            data-opens={!given && part.rows.length > 0 ? "" : undefined}
            data-piece={given ? undefined : at}
            data-lit={!given && lit === at ? "" : undefined}
            data-opened={part === opened ? "" : undefined}
            style={stand(left, width)}
            onClick={() => onOpen(part)}
          >
            {shadesOf(part).map(({ row, tokens, shade }) => (
              <i
                key={row ?? "all"}
                data-piece={given ? row : undefined}
                data-lit={part === opened && row !== undefined && lit === row ? "" : undefined}
                style={{ flexGrow: tokens, "--shade": shade } as CSSProperties}
              />
            ))}
          </span>
        );
      })}
    </div>
  );
}
