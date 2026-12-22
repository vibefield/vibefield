import type { AgentModelControl } from "@vibefield/contracts";
import type { ReactElement } from "react";
import { lookOf, signsOf } from "./agent-looks";
import "./effort-control.css";

/** How many efforts a model has, at a glance: a dot for each, its agent's own sign for the ones that have one. */
export function EffortDots({
  agent,
  control,
}: {
  agent: string;
  control: AgentModelControl | undefined;
}): ReactElement {
  const { held } = lookOf(agent);
  return (
    <span className="vf-effort-dots" data-signs={signsOf(agent)} aria-hidden="true">
      {control?.values.map(({ id }) => (
        <i key={id} data-level={id}>
          {id === held && "∞"}
        </i>
      ))}
    </span>
  );
}
