import type { AgentModelControl } from "@vibefield/contracts";

// HOW EACH AGENT DRAWS ITS EFFORTS (DESIGN.md §8 "The effort control"). A level, its order and whether a model has it
// are the agent's own list; what stands here is only the look a person knows from that agent, the words of the two
// agents whose lists say none, and nothing any rule reads. An agent with no row wears the ink. The colours are
// effort-control.css's, by the same key.

/** One level of a model's effort, as `agent.models` lists it. */
export type EffortLevel = AgentModelControl["values"][number];

export interface EffortLook {
  /** names of its own for levels we name otherwise */
  readonly names?: Readonly<Record<string, string>>;
  /** a line for each level, where the agent's list gives none */
  readonly lines?: Readonly<Record<string, string>>;
  /** what its slider says at each end */
  readonly ends?: readonly [string, string];
  /** the level that bursts as it is reached */
  readonly bursts?: string;
  /** the level that is no stop of the track but a button beside it, held to turn on */
  readonly held?: string;
  /** the level it keeps for one session, where it keeps the others for new ones too */
  readonly session?: string;
  /** a control of another role the agent keeps beside its level, on or off: what it is called, and what it does */
  readonly setting?: { readonly role: string; readonly word: string; readonly line: string };
}

const LOOKS: ReadonlyMap<string, EffortLook> = new Map<string, EffortLook>([
  [
    "claude",
    {
      ends: ["Faster", "Smarter"],
      lines: {
        low: "Quick exchanges and small changes",
        medium: "Day-to-day work with a clear scope",
        high: "When edge cases are likely",
        xhigh: "Deeper reasoning, more tokens",
        max: "For hard problems. May use excessive tokens",
      },
      session: "max",
      setting: { role: "mode", word: "Ultracode", line: "Dynamic workflows on every task" },
    },
  ],
  ["codex", { names: { low: "Light", xhigh: "Extra High" }, bursts: "ultra", held: "persistent" }],
  [
    "antigravity",
    {
      names: { xhigh: "Extra" },
      lines: {
        low: "Faster responses, lighter reasoning",
        medium: "Balanced speed and reasoning quality",
        high: "Deeper reasoning for complex work",
        xhigh: "Extra-high reasoning",
      },
    },
  ],
]);

const PLAIN: EffortLook = {};

export const lookOf = (agent: string): EffortLook => LOOKS.get(agent) ?? PLAIN;

/** Whose signs a control or a word wears: the agent's own, or none. */
export const signsOf = (agent: string): string | undefined =>
  LOOKS.has(agent) ? agent : undefined;

/** A level's name: the agent's own where it has one, else its id as a word. */
export function levelName(agent: string, level: Pick<EffortLevel, "id" | "label">): string {
  const own = lookOf(agent).names?.[level.id];
  if (own !== undefined) return own;
  if (level.label !== level.id) return level.label;
  if (level.id === "xhigh") return "Extra high";
  return level.id.charAt(0).toUpperCase() + level.id.slice(1);
}

/** What a level is for, in one line: the agent's own words, else ours where its docs say it, else nothing. */
export function levelLine(agent: string, level: EffortLevel): string {
  return level.description ?? lookOf(agent).lines?.[level.id] ?? "";
}
