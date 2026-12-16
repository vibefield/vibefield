import type { AgentHalf } from "@vibefield/plugin-sdk/desk";
import { typeDefinition } from "../../../plugin-host/build-widget";

// AN OBJECT'S AGENT HALF (OB-3c; MK-S1, 2026-12-16): the handlers its binding carries for the tools its row declares. Every
// object's comes from its pack, as a plugin's always did: a kind's binding, or for an object the engine draws (the Essential
// pack's image, note, whiteboard and mini mat) the half its pack binds beside the engine's type. So this reads the window's
// own reading of the type (`typeDefinition`, build-widget.ts) and nothing beside it: a type no pack bound has none.

/** What an agent can do with an object of `type`, or undefined when no pack read here binds it. */
export function agentHalfOf(type: string): AgentHalf | undefined {
  return typeDefinition(type)?.binding?.agent;
}
