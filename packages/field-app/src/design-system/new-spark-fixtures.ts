import {
  AGENT_CATALOG,
  type AgentModelChoice,
  type AgentModelControl,
  type AgentModelSelection,
  type AgentModelsResult,
  type AgentProfileSet,
  type AgentProviderSummary,
  type SparkSummary,
} from "@vibefield/contracts";
import type { NewSparkSheetViewProps } from "../chat/NewSparkSheetView";
import {
  agentLine,
  agentMenuOf,
  effortOf,
  type NewSparkPort,
  profileChipsOf,
  reachOf,
  refusalOf,
  sparkAgentsOf,
  startsOf,
} from "../chat/new-spark";
import { STARTERS } from "../chat/thread-items";
import { FIXTURE_NOW } from "./chat-fixtures";
import { FIXTURE_NATIVE, FIXTURE_WORK } from "./profiles-fixtures";
import { FIXTURE_HATCHED } from "./spark-fixtures";

// The New spark sheet on fixtures (SP-1c; docs/UI_SYSTEM.md): what fieldd would answer the sheet — the agents it
// offers, the Agent Profiles, an agent's picker, a hatch — behind the product's own port (`NewSparkPort`), and the
// sheet's still states read through the product's own helpers (`chat/new-spark.ts`). The catalog's first four agents
// stand in, never a literal id (R23b). As fieldd answers them (CP-5a, CP5-Q1 (b)): the catalog lets the first be a
// spark (`offers.spark`), and since CP-5c (2026-12-22) the second, whose tools run under a helper of its own and whose
// models offer up to seven levels of effort; it does not let the third yet (it declares the briefing on a process the
// door cannot name), so it is listed disabled; and the fourth is not installed here, so the menu leaves it out.

export const NEW_SPARK_STATES = [
  "live",
  "night",
  "menu",
  "levels",
  "profiles",
  "taken",
  "job",
] as const;
export type NewSparkState = (typeof NEW_SPARK_STATES)[number];

export const NEW_SPARK_STATE_LABEL: Record<NewSparkState, string> = {
  live: "Live",
  night: "From the night",
  menu: "Agent menu",
  levels: "Every effort",
  profiles: "Profiles",
  taken: "Name taken",
  job: "Its first job",
};

/** The face the still plates are dealt, so a plate draws the same star every time. */
export const FIXTURE_SEED = FIXTURE_HATCHED.seed;

const THINKER = AGENT_CATALOG[0];
/** …and the one whose tools run under a helper of its own. */
const HELPED = AGENT_CATALOG[1];

const PROVIDERS: AgentProviderSummary[] = [
  {
    id: THINKER.id,
    label: THINKER.label,
    available: true,
    resumable: true,
    personas: [],
    briefing: {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    },
    offers: { spawn: true, spark: true },
  },
  {
    id: HELPED.id,
    label: HELPED.label,
    available: true,
    resumable: true,
    personas: [],
    briefing: {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "run-helper",
    },
    offers: { spawn: true, spark: true },
  },
  {
    id: AGENT_CATALOG[2].id,
    label: AGENT_CATALOG[2].label,
    available: true,
    resumable: false,
    personas: [],
    briefing: {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "helper",
    },
    offers: { spawn: true, spark: false },
  },
  {
    id: AGENT_CATALOG[3].id,
    label: AGENT_CATALOG[3].label,
    available: false,
    resumable: false,
    personas: [],
    offers: { spawn: true, spark: false },
  },
];

const EFFORT: AgentModelControl = {
  id: "effort",
  label: "Effort",
  role: "effort",
  values: [
    { id: "low", label: "Low" },
    { id: "medium", label: "Medium" },
    { id: "high", label: "High" },
  ],
  defaultValue: "medium",
};

/** The second agent's levels, as its own picker spells them: the most a model here offers, and one fewer. */
const LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"] as const;
const effortUpTo = (count: number): AgentModelControl => ({
  ...EFFORT,
  values: LEVELS.slice(0, count).map((id) => ({ id, label: id })),
});

const MODELS_OF: Record<string, readonly AgentModelChoice[]> = {
  [THINKER.id]: [
    { id: "deep", label: "Deep", description: "For the long, hard ones", controls: [EFFORT] },
    { id: "quick", label: "Quick", description: "For the small things", controls: [EFFORT] },
  ],
  [HELPED.id]: [
    { id: "wide", label: "Wide", description: "For the longest work", controls: [effortUpTo(7)] },
    { id: "steady", label: "Steady", description: "For most work", controls: [effortUpTo(6)] },
    { id: "light", label: "Light", description: "For the small things", controls: [effortUpTo(5)] },
  ],
};

function modelsOf(provider: string, profileSet: string): AgentModelsResult {
  return {
    provider,
    profileSet,
    catalog: {
      provider,
      cwd: "/fixture",
      observedAt: new Date(FIXTURE_NOW - 4 * 60_000).toISOString(),
      source: { kind: "native-protocol", freshness: "live" },
      completeness: "complete",
      customModels: false,
      models: [...(MODELS_OF[provider] ?? [])],
    },
    refreshing: false,
  };
}

/** The sheet's doors on fixtures: This Mac alone, or This Mac and Work; a hatch that lands, or one a name refuses. */
export function newSparkFixturePort({
  sets = [FIXTURE_NATIVE],
  refuse,
}: {
  sets?: readonly AgentProfileSet[];
  refuse?: "name-taken";
} = {}): NewSparkPort {
  return {
    providers: async () => PROVIDERS,
    profileSets: async () => sets,
    models: async (provider, profileSet) => modelsOf(provider, profileSet),
    hatch: async (params) => {
      await new Promise((settle) => setTimeout(settle, 600));
      if (refuse !== undefined)
        throw Object.assign(new Error(`${params.name} is taken`), { details: { reason: refuse } });
      const at = new Date(FIXTURE_NOW).toISOString();
      const slug = params.name.toLowerCase().replace(/[^0-9a-z]/g, "");
      const spark: SparkSummary = {
        id: `sp-${slug.padEnd(6, "0").slice(0, 32)}`,
        name: params.name,
        face: { seed: params.face.seed },
        agent: params.agent,
        ...(params.modelSelection === undefined ? {} : { modelSelection: params.modelSelection }),
        profiles: [...params.profiles],
        thinksUnder: params.thinksUnder,
        folder: `/fixture/sparks/${params.name.toLowerCase()}`,
        createdAt: at,
        updatedAt: at,
      };
      return spark;
    },
  };
}

/** A still plate: the shipping view's props, made by the product's own readings of the fixtures. */
export function newSparkPlateOf(
  state: Exclude<NewSparkState, "live" | "night">,
): NewSparkSheetViewProps {
  const agents = sparkAgentsOf(PROVIDERS);
  const thinker = agents[0];
  const base: NewSparkSheetViewProps = {
    name: FIXTURE_HATCHED.name,
    seed: FIXTURE_SEED,
    play: 1,
    agentId: THINKER.id,
    agentLine: agentLine(thinker, undefined, undefined),
    menuOpen: false,
    menu: [],
    refusal: null,
    creating: false,
  };
  // "levels" is the same menu for the agent whose models offer the most (CP-5c)
  if (state === "menu" || state === "levels") {
    const chosen = state === "menu" ? THINKER : HELPED;
    const answer = modelsOf(chosen.id, FIXTURE_NATIVE.id);
    const selection: AgentModelSelection =
      state === "menu"
        ? { modelId: "deep", controls: { effort: "high" } }
        : { modelId: "wide", controls: { effort: "xhigh" } };
    const model = answer.catalog?.models.find((choice) => choice.id === selection.modelId);
    return {
      ...base,
      agentId: chosen.id,
      agentLine: agentLine(
        agents.find((agent) => agent.id === chosen.id),
        model,
        selection,
      ),
      menuOpen: true,
      menu: agentMenuOf(agents, chosen.id, { state: "read", answer }, selection),
      effort: effortOf(model, selection),
    };
  }
  if (state === "profiles") {
    const sets = [FIXTURE_NATIVE, FIXTURE_WORK];
    const chosen = [FIXTURE_NATIVE.id, FIXTURE_WORK.id];
    return {
      ...base,
      profileLabel: FIXTURE_NATIVE.label,
      profiles: {
        chips: profileChipsOf(sets, chosen, FIXTURE_NATIVE.id),
        reach: reachOf(3, startsOf(sets, chosen, FIXTURE_NATIVE.id, agents)),
      },
    };
  }
  // ES-2 — from Chat's empty night, carrying the hello's first starter as its first job (DESIGN.md §8 "The New spark
  // sheet", Its first job)
  if (state === "job") {
    const [first] = STARTERS;
    return first === undefined ? base : { ...base, job: first };
  }
  const taken = Object.assign(new Error("Vela is taken"), { details: { reason: "name-taken" } });
  return { ...base, name: "Vela", refusal: refusalOf(taken, { name: "Vela" }) };
}
