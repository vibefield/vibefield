import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { keepTerminalFocus, type PaneFrameModel } from "@vibefield/puppeteer-views";
import { memo, type ReactElement, type ReactNode } from "react";
import { levelName, lookOf } from "../../components/effort-control/agent-looks";
import { EffortWord } from "../../components/effort-control/EffortWord";
import type { ChromeRun } from "../monitor/chrome-facts";
import { type HeaderCard, useHeaderWord, usePaneHeader } from "./header-store";
import { moneySpoken, moneyWords, usedOfRun } from "./header-words";
import "./pane-header.css";

// THE THREE BUTTONS IN A PANE'S HEADER (DESIGN.md §2.7), drawn in the place of the frame's readout, ring and clock for a
// pane whose session runs an agent of this desktop. Their words are the frame's own model. The money is not in it: it
// moves many times a minute, so its button reads it alone.

interface At {
  paneId: string;
  sessionId: string;
}

export function HeaderButtons({
  paneId,
  sessionId,
  model,
}: At & { model: PaneFrameModel }): ReactElement {
  const at = { paneId, sessionId };
  const { readout, context, clock } = model;
  return (
    <span className="vf-header-buttons">
      {readout && (
        <ModelButton
          {...at}
          agent={model.providerId ?? ""}
          model={readout.model}
          effort={readout.effort}
          configured={readout.configured}
          ended={model.verb?.kind === "resume"}
        />
      )}
      {context && <ContextButton {...at} percent={context.percent} hot={context.hot} />}
      <SpendButton {...at} time={clock?.text} running={clock?.running === true} />
    </span>
  );
}

function HeaderButton({
  paneId,
  sessionId,
  card,
  label,
  children,
}: At & { card: HeaderCard; label: string; children: ReactNode }): ReactElement {
  const header = usePaneHeader();
  const open = useHeaderWord(() => {
    const now = header.open();
    return now?.paneId === paneId && now.card === card;
  });
  return (
    <button
      type="button"
      className="vf-header-button"
      data-header-card={card}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={label}
      onPointerDown={keepTerminalFocus}
      onClick={() => header.toggle(paneId, sessionId, card)}
    >
      {children}
    </button>
  );
}

/** Whether anything of a run can be switched while it runs. */
function canSwitch(run: ChromeRun | undefined): boolean {
  const offer = run?.local?.modelSwitch;
  return offer !== undefined && (offer.model || offer.controls.length > 0);
}

const ModelButton = memo(function ModelButton({
  paneId,
  sessionId,
  agent,
  model,
  effort,
  configured,
  ended,
}: At & {
  agent: string;
  model: string;
  effort: string | undefined;
  configured: boolean;
  ended: boolean;
}): ReactElement {
  const header = usePaneHeader();
  const presses = useHeaderWord(() => !ended && canSwitch(header.run(sessionId)));
  const setting = lookOf(agent).setting;
  const set = useHeaderWord(
    () =>
      setting !== undefined &&
      header.run(sessionId)?.local?.modelSwitch?.now?.controls?.[setting.role] === "on",
  );
  const word = effort && <EffortWord agent={agent} level={effort} />;
  const words = (
    <span className="vf-header-readout">
      {model}
      {word && (
        <span className="vf-header-effort">
          <i>·</i>
          {configured ? <em>{word}</em> : word}
        </span>
      )}
      {set && setting && (
        <span className="vf-header-effort">
          <i>·</i>
          <EffortWord agent={agent} level={setting.word.toLowerCase()} />
        </span>
      )}
    </span>
  );
  const said = [
    model,
    ...(effort ? [levelName(agent, { id: effort, label: effort })] : []),
    ...(set && setting ? [setting.word] : []),
  ].join(", ");
  if (!presses) {
    return (
      <span className="vf-header-words" title={said}>
        {words}
      </span>
    );
  }
  return (
    <HeaderButton
      paneId={paneId}
      sessionId={sessionId}
      card="model"
      label={`Model and effort: ${said}`}
    >
      {words}
      <span className="vf-header-updown" aria-hidden="true">
        <FieldGlyph name="chevron" size={10} turn={270} />
        <FieldGlyph name="chevron" size={10} turn={90} />
      </span>
    </HeaderButton>
  );
});

const ContextButton = memo(function ContextButton({
  paneId,
  sessionId,
  percent,
  hot,
}: At & { percent: number; hot: boolean }): ReactElement {
  return (
    <HeaderButton
      paneId={paneId}
      sessionId={sessionId}
      card="context"
      label={`Context: ${percent}% full`}
    >
      <span className="vf-header-ring" data-hot={hot ? "" : undefined}>
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="6" cy="6" r="5" />
          <circle cx="6" cy="6" r="5" pathLength={100} strokeDasharray={`${percent} 100`} />
        </svg>
        {percent}%
      </span>
    </HeaderButton>
  );
});

const SpendButton = memo(function SpendButton({
  paneId,
  sessionId,
  time,
  running,
}: At & { time: string | undefined; running: boolean }): ReactElement | null {
  const header = usePaneHeader();
  const money = useHeaderWord(() => moneyWords(usedOfRun(header.run(sessionId))));
  if (time === undefined && money === "") return null;
  const said = [time, moneySpoken(usedOfRun(header.run(sessionId)))].filter(Boolean).join(", ");
  return (
    <HeaderButton
      paneId={paneId}
      sessionId={sessionId}
      card="spend"
      label={`Time and cost: ${said}`}
    >
      <span className="vf-header-time" data-stopped={running ? undefined : ""}>
        {time}
        {money && (
          <span className={time === undefined ? undefined : "vf-header-money"}>
            {time !== undefined && <i>·</i>}
            {money}
          </span>
        )}
      </span>
    </HeaderButton>
  );
});
