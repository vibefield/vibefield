// The plugin summarizes local props for object_open. The simulator room controls the live
// display separately. No native device identifier is part of a desk object's summary.

import type { AgentHalf, AgentReadApi } from "@vibefield/plugin-sdk/desk";
import { bindingOf } from "./binding";
import { deviceName } from "./face";
import { modelPropOf } from "./kind";
import { modelOf } from "./law";
import { iosLabel } from "./setup";

/** Whose device a phone shows: none yet (unbound), a device of its own (setup's, item 568), or one of the user's (a binding
 * written before setup made each phone its own). */
export type SimulatorDevice = "none" | "its own" | "the user's";

/** What `object_open` shows of a phone now: small and bounded (its names are a catalog's, at most 128 characters each). */
export interface SimulatorSummary {
  /** the iPhone it is: its bound device type's name, else its model's */
  readonly model: string;
  /** the iOS version it is set to ("iOS 26.1"); absent while it is unbound */
  readonly ios?: string;
  readonly bound: boolean;
  readonly device: SimulatorDevice;
}

/** The longest a summary's name is, characters: the props' own bound (ids.ts `MODEL_ID_MAX`). */
const NAME_MAX = 128;

export function simulatorSummary(api: AgentReadApi): SimulatorSummary {
  const props = api.props();
  const model = modelOf(modelPropOf(props));
  const binding = bindingOf(props);
  if (binding === undefined) return { model: model.name, bound: false, device: "none" };
  return {
    model: deviceName(binding, model).slice(0, NAME_MAX),
    ios: iosLabel(binding.runtime).slice(0, NAME_MAX),
    bound: true,
    device: binding.dedicated === true ? "its own" : "the user's",
  };
}

/** The Live face is the object itself. */
export const simulatorAgent: AgentHalf = { summary: simulatorSummary };
