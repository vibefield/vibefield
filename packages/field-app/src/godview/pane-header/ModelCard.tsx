import type { AgentModelChoice } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { type ReactElement, useEffect, useRef } from "react";
import { lookOf } from "../../components/effort-control/agent-looks";
import { EffortControl } from "../../components/effort-control/EffortControl";
import { EffortDots } from "../../components/effort-control/EffortDots";
import type { ChromeRun } from "../monitor/chrome-facts";
import { useOverflowMark } from "../profiles-column/column-parts";
import { useSaid } from "./HeaderBubble";
import { useHeaderWord, usePaneHeader } from "./header-store";
import { askModel, askValue, chosenOf, controlOf, EFFORT, MODEL, standsAt } from "./switch-rules";
import "./model-card.css";

// THE MODEL AND EFFORT CARD (DESIGN.md §8 "Model and effort"): the agent's own models, and under them the levels of the one
// chosen. A press asks at once and the card stays open; what stands is the run's own row's to say.

export function ModelCard({ run }: { run: ChromeRun }): ReactElement {
  const header = usePaneHeader();
  const id = run.runtimeRunId;
  const { models, words } = useHeaderWord(() => header.models(run));
  const asks = useHeaderWord(() => header.asks(id));
  const refused = useHeaderWord(() => header.refused(id));
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once, as the card opens on this run
  useEffect(() => header.readModels(run), [header, id]);

  const offer = run.local?.modelSwitch;
  const chosen = chosenOf(models, run, asks);
  const offered = (role: string) =>
    offer?.controls.includes(role) ? controlOf(models, chosen, role) : undefined;
  const effort = offered(EFFORT);
  const level = standsAt(EFFORT, run, models, asks);
  const { setting, session } = lookOf(run.kind);
  const mode = setting && offered(setting.role);
  const set = setting && standsAt(setting.role, run, models, asks);
  const all = useRef<HTMLDivElement>(null);
  useOverflowMark(all, true, models.length);
  return (
    <div ref={all} className="vf-header-switch">
      {offer?.model && (
        <>
          <Heading
            word="Model"
            note={offer.persistence === "default" ? "Also for new sessions" : undefined}
          />
          {words && <p className="vf-header-line">{words}</p>}
          <div className="vf-header-models" role="radiogroup" aria-label="Model">
            {models.map((choice) => (
              <ModelRow
                key={choice.id}
                agent={run.kind}
                choice={choice}
                on={choice === chosen}
                asked={asks.some((ask) => ask.part === MODEL)}
                stop={choice === (chosen ?? models[0])}
                onPick={() => header.ask(id, askModel(choice))}
              />
            ))}
          </div>
        </>
      )}
      {effort && (
        <div className="vf-header-effort-part">
          <Heading
            word="Effort"
            note={level !== undefined && level.value === session ? "This session only" : undefined}
          />
          <EffortControl
            agent={run.kind}
            control={effort}
            level={level?.value}
            asked={level?.asked === true}
            setting={
              setting &&
              mode && {
                label: setting.word,
                line: setting.line,
                on: set && set.value === "on",
                asked: set?.asked,
                onChange: (on) => header.ask(id, askValue(mode, on ? "on" : "off")),
              }
            }
            onLevel={(value) => header.ask(id, askValue(effort, value))}
          />
        </div>
      )}
      <div className="vf-header-foot" role="status">
        {asks.some((ask) => ask.state === "waits") && (
          <p>{run.label} takes it when this turn ends.</p>
        )}
        {refused && <p data-refused="">{refused}</p>}
      </div>
    </div>
  );
}

const Heading = ({ word, note }: { word: string; note: string | undefined }): ReactElement => (
  <h3 className="vf-header-heading">
    {word}
    {note && <small>{note}</small>}
  </h3>
);

function ModelRow({
  agent,
  choice,
  on,
  asked,
  stop,
  onPick,
}: {
  agent: string;
  choice: AgentModelChoice;
  on: boolean;
  asked: boolean;
  /** the list's one stop for Tab; the arrows walk the rest */
  stop: boolean;
  onPick: () => void;
}): ReactElement {
  const said = useSaid(choice.description);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a drawn row in the radio role; a press asks, and what is chosen is the run's to say
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-description={choice.description}
      className="vf-header-choice"
      data-header-row=""
      tabIndex={stop ? 0 : -1}
      onClick={onPick}
      {...said}
    >
      <span data-asked={on && asked ? "" : undefined}>{choice.label}</span>
      <EffortDots agent={agent} control={controlOf([choice], choice, EFFORT)} />
      {on ? <FieldGlyph name="check" size={12} /> : <i />}
    </button>
  );
}
