import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import { agentMark } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { ReactElement } from "react";
import { TITLE, titleOnCard } from "../card-fit";
import { type AgentSession, sessionName } from "../cards-model";
import { MiddleLine } from "./MiddleLine";
import { MIDDLE } from "./middle";

/** The agent's mark: the SDK's own when it has one for this agent (branding, never behaviour: AR-L1), else the kit's
 * `agents` glyph. */
function AgentMark({ agent }: { readonly agent: string | undefined }): ReactElement {
  if (agent !== undefined && agentMark(agent).kind === "path") {
    return <AgentIcon providerId={agent} />;
  }
  return <FieldGlyph name="agents" size={MIDDLE.agent} />;
}

/** AN AGENT (DESIGN.md §8 "A card"): its mark, and under it what its session is: its title, its project, its model and
 * effort. Never what it is doing: a card is stateless. */
export function AgentCard({ session }: { readonly session: AgentSession }): ReactElement {
  const run = [session.model, session.effort]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ")
    .toLowerCase();
  const title = titleOnCard(sessionName(session).replace(/\s+/gu, " ").trim());
  const { project } = session;
  const placed = project !== undefined && project !== "";
  return (
    <>
      <i
        className="vf-card-mark"
        style={{
          left: MIDDLE.x - MIDDLE.agent / 2,
          top: MIDDLE.mark - MIDDLE.agent / 2,
          width: MIDDLE.agent,
          height: MIDDLE.agent,
        }}
      >
        <AgentMark agent={session.agent} />
      </i>
      {title.map((line, at) => {
        const baseline = MIDDLE.name - (title.length - 1 - at) * TITLE.pitch;
        return (
          <MiddleLine key={baseline} as="title" baseline={baseline}>
            {line}
          </MiddleLine>
        );
      })}
      {placed && (
        <MiddleLine as="place" baseline={MIDDLE.place}>
          {project}
        </MiddleLine>
      )}
      {run !== "" && (
        <MiddleLine as="run" baseline={placed ? MIDDLE.run : MIDDLE.place}>
          {run}
        </MiddleLine>
      )}
    </>
  );
}
