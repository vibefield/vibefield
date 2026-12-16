import type { AgentHalf } from "@vibefield/plugin-sdk/desk";

// THE IMAGE, for an agent: what it is, never the picture's bytes (EL2 — the picture face is a file).

export const imageAgent: AgentHalf = {
  summary: (api) => {
    const { width, height } = api.props();
    return { width, height };
  },
};
