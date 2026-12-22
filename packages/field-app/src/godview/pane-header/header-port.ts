import {
  AgentContextResult,
  AgentModelsResult,
  AgentSpendResult,
  type AgentSwitchModelChange,
  AgentSwitchModelResult,
} from "@vibefield/contracts";
import type { DoorClient } from "../monitor/doors";

/** What the pane header's cards ask of fieldd: the deck's client in the product, a fixture in the catalog. */
export interface HeaderPort {
  /** the models an agent offers under one Agent Profile, as fieldd last read them */
  models(provider: string, profileSet: string | undefined): Promise<AgentModelsResult>;
  switchModel(
    runtimeRunId: string,
    change: AgentSwitchModelChange,
  ): Promise<AgentSwitchModelResult>;
  /** what stands in a run's context window */
  context(runtimeRunId: string): Promise<AgentContextResult>;
  /** what a run has used in the whole of its life, in steps of `stepMs` */
  spend(runtimeRunId: string, stepMs: number): Promise<AgentSpendResult>;
}

export function headerPortOver(client: Pick<DoorClient, "request">): HeaderPort {
  return {
    models: async (provider, profileSet) =>
      AgentModelsResult.parse(
        await client.request("agent.models", { provider, ...(profileSet ? { profileSet } : {}) }),
      ),
    switchModel: async (runtimeRunId, change) =>
      AgentSwitchModelResult.parse(
        await client.request("agent.switchModel", { runtimeRunId, change }),
      ),
    context: async (runtimeRunId) =>
      AgentContextResult.parse(await client.request("agent.context", { runtimeRunId })),
    spend: async (runtimeRunId, stepMs) =>
      AgentSpendResult.parse(
        await client.request("agent.spend", { runtimeRunId, sinceMs: 0, stepMs }),
      ),
  };
}
