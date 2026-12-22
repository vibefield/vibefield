import {
  type AgentModelChoice,
  type AgentModelSelection,
  AgentModelsResult,
  type AgentProfileSet,
  type AgentProviderSummary,
  AgentProvidersResult,
  AgentsProfileSetsListResult,
  ComposeSparksHatchResult,
  personaSetsOf,
  profileSetOfRun,
  type RunProfileFacts,
  type SparkSummary,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import type { CSSProperties } from "react";

// THE NEW SPARK SHEET'S MODEL (SP-1c; DESIGN.md §8 "The New spark sheet"; NS-D1 A, NS-D2 B, NS-D5). Pure but for the
// port at its foot: what the sheet suggests, which agents can be a spark, what Create sends, and where a refusal is
// said. Every agent id is the catalog's and opaque (AR-L1): a spark's agent is whichever row of `agent.providers` the
// catalog lets be one (`offers.spark`, CP-5a), never a name compared here.

/** The names the sheet suggests, each a star (the Sparks page's list). Each suggestion lands in a different palette
 * from the last on the page; here the face is dealt apart (NS-D2 B), so the list is only names. */
export const STAR_NAMES = [
  "Polaris",
  "Capella",
  "Altair",
  "Deneb",
  "Io",
  "Castor",
  "Maia",
  "Spica",
  "Mira",
  "Kai",
  "Elara",
  "Ariel",
] as const;

/** The first star name no spark holds, compared without case (names are unique per user, `SparkName`). */
export function suggestName(taken: readonly string[]): string {
  const held = new Set(taken.map((name) => name.toLowerCase()));
  return STAR_NAMES.find((name) => !held.has(name.toLowerCase())) ?? `Spark ${taken.length + 1}`;
}

/** A face, dealt: a seed in the engine's 32-bit range (`SparkFace.seed`). ↻ deals another (NS-D2 B). */
export function dealSeed(random: () => number = Math.random): number {
  return Math.floor(random() * 0x1_0000_0000) >>> 0;
}

/** One agent as the sheet's menu offers it: one a spark can think with, or one disabled with why. */
export interface SparkAgent {
  readonly id: string;
  readonly label: string;
  readonly takes: boolean;
  /** why it cannot be a spark yet, when it cannot */
  readonly why?: string;
}

/** The words for an agent that cannot take the briefing yet (DESIGN.md §8). */
export const CANNOT_TAKE_TOOLS = "can't take VibeField's tools yet";

/** The words for agents that can't be read (DESIGN.md §8 "The New spark sheet", §9): said at the sheet's foot, and by
 * @'s list in Chat when its profiles can't be read. */
export const CANNOT_LIST_AGENTS = "VibeField can't list its agents right now";

/** The words for Agent Profiles that can't be read (DESIGN.md §8 "The New spark sheet", item 149): said at the sheet's
 * foot, since Create waits on the profile the spark thinks under and never waits in silence. */
export const CANNOT_LIST_PROFILES = "VibeField can't list your Agent Profiles right now";

/** The agents the sheet lists (CP5-Q1 (b), DESIGN.md §8): the ones the catalog lets be a spark first, then the ones
 * installed here it does not let yet, disabled with why; one not installed here is not listed. Each keeps
 * `agent.providers`' order inside its kind. */
export function sparkAgentsOf(providers: readonly AgentProviderSummary[]): SparkAgent[] {
  const installed = providers.filter((provider) => provider.available);
  const sparks = installed.filter(canBeSpark);
  const notYet = installed.filter((provider) => !canBeSpark(provider));
  return [
    ...sparks.map((provider) => ({ id: provider.id, label: provider.label, takes: true })),
    ...notYet.map((provider) => ({
      id: provider.id,
      label: provider.label,
      takes: false,
      why: CANNOT_TAKE_TOOLS,
    })),
  ];
}

/** Whether the catalog lets the agent be a spark here: `offers.spark`, fieldd's word on the claim for this device (the
 * hatch's own verdict, CP-5a). A row with no key comes from a daemon older than the claim, whose own hatch reads the
 * facts alone, so the sheet reads them too, as THAT hatch does: all three briefing fields, and a pane's process
 * (CP-1d). It stays `terminal` though today's gate takes a helper of the run's own as well (2026-12-22): that process
 * came after the claim (OB-3d, 2026-11-09), so a daemon that declares one with no claim never let a spark hold it, and
 * its Create would be refused. This fallback retires once no older daemon can be adopted. The sheet's and the empty
 * night's one reading (track ES, `night-agents.ts`). */
export function canBeSpark(provider: AgentProviderSummary): boolean {
  const claim = provider.offers?.spark;
  if (typeof claim === "boolean") return claim;
  const briefing = provider.briefing;
  return (
    briefing?.mcpServers === true &&
    briefing.allowTools === true &&
    briefing.instructions === true &&
    briefing.mcpServerProcess === "terminal"
  );
}

/** The default Agent Profile: the one marked default, else the first (This Mac on a fresh install). */
export function defaultProfileOf(sets: readonly AgentProfileSet[]): AgentProfileSet | undefined {
  return sets.find((set) => set.default) ?? sets[0];
}

/** A chosen model in words: its label, and its effort once one is chosen ("Opus 5.5", "high"); none while untouched.
 * THE one spelling of a model and its effort — the New spark sheet's pill and Chat's agent chip (SP-1d, DESIGN.md §8
 * "Chat's composer") both say it. */
export function modelWords(
  model: AgentModelChoice | undefined,
  selection: AgentModelSelection | undefined,
): string[] {
  if (model === undefined || selection === undefined) return [];
  const effort = model.controls.find((control) => control.role === "effort");
  const value =
    effort === undefined
      ? undefined
      : effort.values.find((candidate) => candidate.id === selection.controls?.[effort.id]);
  return value === undefined ? [model.label] : [model.label, value.label];
}

/** What the agent pill says: the agent, and the model and effort once one is chosen (NS-D1 A's "Claude Code · Opus 5.5 ·
 * high"); untouched, the agent alone — it thinks at its own model. */
export function agentLine(
  agent: SparkAgent | undefined,
  model: AgentModelChoice | undefined,
  selection: AgentModelSelection | undefined,
): string {
  if (agent === undefined) return "No agent can be a spark yet";
  return [agent.label, ...modelWords(model, selection)].join(" · ");
}

/** Where the sheet says a refusal (DESIGN.md §8): under what it asked. */
export type RefusalPlace = "name" | "agent" | "profiles" | "foot";

export interface SheetRefusal {
  readonly at: RefusalPlace;
  readonly words: string;
}

/** A hatch's refusal, placed by fieldd's reason (`compose.sparks.hatch`: `name-taken`, `no-sign-in`,
 * `unknown-profile`) and said in the sheet's words; anything else under the foot, in fieldd's. */
export function refusalOf(
  error: unknown,
  ask: { readonly name: string; readonly agent?: string; readonly profile?: string },
): SheetRefusal {
  const details = (error as { details?: { reason?: unknown } } | null)?.details;
  const reason = typeof details?.reason === "string" ? details.reason : undefined;
  const message = error instanceof Error ? error.message : String(error);
  switch (reason) {
    case "name-taken":
      return { at: "name", words: `${ask.name} is taken` };
    case "no-sign-in":
      return {
        at: "agent",
        words:
          ask.profile !== undefined && ask.agent !== undefined
            ? `${ask.profile} has no ${ask.agent} sign-in`
            : message,
      };
    case "unknown-profile":
      return { at: "profiles", words: "That profile is gone" };
    default:
      return { at: "foot", words: message };
  }
}

/** An agent's own picker as the menu holds it: being read, read (`agent.models`' answer), or why the read failed. */
export type ModelsReading =
  | { readonly state: "reading" }
  | { readonly state: "read"; readonly answer: AgentModelsResult }
  | { readonly state: "failed"; readonly words: string };

/** One row of the agent menu: an agent's head, a model of its picker, or a word in place of the picker. */
export type AgentMenuRow =
  | {
      readonly kind: "agent";
      readonly agent: SparkAgent;
      /** the profile whose sign-in it thinks under, on that agent's head */
      readonly under?: string;
    }
  | {
      readonly kind: "model";
      readonly id: string | null;
      readonly label: string;
      readonly on: boolean;
    }
  | { readonly kind: "note"; readonly words: string };

/** The agent menu (DESIGN.md §8): every agent's head, disabled with why when it cannot be a spark; under the chosen
 * one, its own model first, then its picker's models, or a word while they are read or why they could not be. `under`
 * is the profile it thinks under, said on the chosen agent's head once there is more than This Mac. */
export function agentMenuOf(
  agents: readonly SparkAgent[],
  chosen: string | undefined,
  picker: ModelsReading | undefined,
  selection: AgentModelSelection | undefined,
  under?: string,
): AgentMenuRow[] {
  return agents.flatMap((agent): AgentMenuRow[] => {
    const mine = agent.takes && agent.id === chosen;
    const head: AgentMenuRow = {
      kind: "agent",
      agent,
      ...(mine && under !== undefined ? { under } : {}),
    };
    if (!mine) return [head];
    const rows: AgentMenuRow[] = [
      { kind: "model", id: null, label: "Its own model", on: selection === undefined },
    ];
    if (picker === undefined || picker.state === "reading")
      rows.push({ kind: "note", words: `Reading ${agent.label}'s models…` });
    else if (picker.state === "failed") rows.push({ kind: "note", words: picker.words });
    else if (picker.answer.catalog === undefined)
      rows.push({
        kind: "note",
        words: picker.answer.failure?.message ?? `${agent.label} lists no models`,
      });
    else
      for (const choice of picker.answer.catalog.models)
        rows.push({
          kind: "model",
          id: choice.id,
          label: choice.label,
          on: selection?.modelId === choice.id,
        });
    return [head, ...rows];
  });
}

/** The chosen model's Effort, as the menu's segmented control. */
export interface EffortChoice {
  readonly label: string;
  readonly values: readonly { readonly id: string; readonly label: string; readonly on: boolean }[];
}

/** The Effort a chosen model offers; none until a model is chosen, since untouched it thinks at its agent's own. */
export function effortOf(
  model: AgentModelChoice | undefined,
  selection: AgentModelSelection | undefined,
): EffortChoice | undefined {
  const control = model?.controls.find((candidate) => candidate.role === "effort");
  if (control === undefined || selection === undefined) return undefined;
  const value = selection.controls?.[control.id] ?? control.defaultValue;
  return {
    label: control.label,
    values: control.values.map((choice) => ({
      id: choice.id,
      label: choice.label,
      on: choice.id === value,
    })),
  };
}

/** How many columns Effort's values stand in under its label, across the menu (DESIGN.md §8, the agent menu; CP-5c,
 * 2026-12-22): five in one row, and past five in rows of at most four. Undefined for up to four, which stand beside it. */
export function effortColumns(count: number): number | undefined {
  if (count <= 4) return undefined;
  return count === 5 ? 5 : Math.ceil(count / Math.ceil(count / 4));
}

/** The same, as Effort's row says it to its stylesheet: the sheet's agent menu, and an agent's menu in Chat's @. */
export function effortPlace(count: number): {
  readonly "data-under"?: "true";
  readonly style?: CSSProperties;
} {
  const columns = effortColumns(count);
  if (columns === undefined) return {};
  return { "data-under": "true", style: { "--vf-effort-columns": columns } as CSSProperties };
}

/** One chip of the profiles row (NS-D5). */
export interface ProfileChip {
  readonly id: string;
  readonly label: string;
  readonly checked: boolean;
  /** the one it thinks under: always checked, never unchecked */
  readonly home: boolean;
}

/** The profiles row: every profile, the chosen ones checked, and the one it thinks under checked and locked. */
export function profileChipsOf(
  sets: readonly AgentProfileSet[],
  chosen: readonly string[],
  thinksUnder: string | undefined,
): ProfileChip[] {
  return sets.map((set) => ({
    id: set.id,
    label: set.label,
    checked: chosen.includes(set.id) || set.id === thinksUnder,
    home: set.id === thinksUnder,
  }));
}

/** The agents a spark of these profiles can start: each one signed in under one of them, by its label. */
export function startsOf(
  sets: readonly AgentProfileSet[],
  chosen: readonly string[],
  thinksUnder: string | undefined,
  agents: readonly SparkAgent[],
): string[] {
  const providers = sets
    .filter((set) => chosen.includes(set.id) || set.id === thinksUnder)
    .flatMap((set) => set.personas.filter((persona) => persona.identity?.loggedIn === true))
    .map((persona) => persona.provider);
  return [...new Set(providers)].map(
    (provider) => agents.find((agent) => agent.id === provider)?.label ?? provider,
  );
}

/** How many of the person's live sessions these profiles let a spark see: each session placed by the one rule
 * (`profileSetOfRun`, as the talk room and @ place it) and counted when its profile is chosen, so the count is what @
 * offers and `agent_send` takes. Null until the board is read. */
export function sessionsSeenOf(
  sessions: readonly RunProfileFacts[] | null,
  sets: readonly AgentProfileSet[],
  chosen: readonly string[],
): number | null {
  if (sessions === null) return null;
  const personaSets = personaSetsOf(sets);
  return sessions.filter((session) => {
    const profile = profileSetOfRun(session, personaSets);
    return profile !== undefined && chosen.includes(profile);
  }).length;
}

/** The line under the chips (DESIGN.md §8): how many of the person's sessions its profiles let it see, then what it
 * can start. The count waits for the field board's first reading. */
export function reachOf(sessions: number | null, starts: readonly string[]): string {
  const start =
    starts.length === 0
      ? "starts no agent yet: none of these profiles holds a sign-in"
      : `starts ${listWords(starts)}`;
  if (sessions === null) return `${start.charAt(0).toUpperCase()}${start.slice(1)}`;
  return `Sees ${sessions} ${sessions === 1 ? "session" : "sessions"} · ${start}`;
}

/** "Claude Code", "Claude Code and Codex", "Claude Code, Codex and Grok". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** What the sheet asks of fieldd, through the window's client in the product and a fixture in the catalog. */
export interface NewSparkPort {
  providers(): Promise<readonly AgentProviderSummary[]>;
  profileSets(): Promise<readonly AgentProfileSet[]>;
  /** the agent's own picker, under a profile's sign-in (`agent.models`) */
  models(provider: string, profileSet: string): Promise<AgentModelsResult>;
  hatch(params: {
    readonly name: string;
    readonly face: { readonly seed: number };
    readonly agent: string;
    readonly modelSelection?: AgentModelSelection;
    readonly profiles: readonly string[];
    readonly thinksUnder: string;
  }): Promise<SparkSummary>;
}

export function newSparkPortOver(client: FielddClient): NewSparkPort {
  return {
    providers: async () =>
      AgentProvidersResult.parse(await client.request("agent.providers", {})).providers,
    profileSets: async () =>
      AgentsProfileSetsListResult.parse(await client.request("agents.profileSets.list", {})).sets,
    models: async (provider, profileSet) =>
      AgentModelsResult.parse(await client.request("agent.models", { provider, profileSet })),
    hatch: async (params) =>
      ComposeSparksHatchResult.parse(await client.request("compose.sparks.hatch", params)).spark,
  };
}
