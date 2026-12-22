import type { ReactElement } from "react";
import { lookOf, signsOf } from "./agent-looks";
import "./effort-control.css";

/** A level as a word in a line of text: the agent's own word for it, and its sign where it is one of the top ones. */
export function EffortWord({ agent, level }: { agent: string; level: string }): ReactElement {
  return (
    <span className="vf-effort-word" data-signs={signsOf(agent)} data-level={level}>
      {level === lookOf(agent).held && <i aria-hidden="true">∞</i>}
      {level}
    </span>
  );
}
