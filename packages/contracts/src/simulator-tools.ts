import { z } from "zod";
import {
  LiveSurfaceSimulatorConditionV1,
  SimulatorConfiguration,
  SimulatorSetupStatus,
} from "./live-surfaces";
import { ObjectRef } from "./objects";
import { PAGES_STILL_MAX_BYTES } from "./pages";

// Only these two ids travel from the window to fieldd. The durable object key comes from
// the grant, and the device id is resolved by the active framebuffer session in main.
export const SIMULATOR_OBJECT = "vibefield.simulator";
const fraction = z.number().finite().min(0).max(1);
const tap = { x: fraction, y: fraction, durationMs: z.number().int().min(30).max(2000).optional() };
const swipe = {
  fromX: fraction,
  fromY: fraction,
  toX: fraction,
  toY: fraction,
  durationMs: z.number().int().min(50).max(2000).optional(),
};
const type = {
  text: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[ -~]+$/u, "Use printable ASCII. Send Enter and Tab with simulator_press."),
};
const press = {
  key: z.enum([
    "Home",
    "Enter",
    "Tab",
    "Escape",
    "Backspace",
    "Delete",
    "Space",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
  ]),
};

const target = { ref: ObjectRef };
const sent = z.object({ ...target, sent: z.literal(true) }).strict();
const status = {
  condition: LiveSurfaceSimulatorConditionV1.or(z.enum(["starting", "parked"])),
  ready: z.boolean(),
};
const still = {
  file: z.string().min(1).max(4096),
  mime: z.literal("image/png"),
  width: z.number().int().positive().max(16384),
  height: z.number().int().positive().max(16384),
  bytes: z.number().int().positive().max(PAGES_STILL_MAX_BYTES),
};
const models = { setup: SimulatorSetupStatus };
export const SIMULATOR_SCHEMAS = {
  simulator_models: { input: z.object({}).strict(), output: z.object(models).strict() },
  simulator_open: {
    input: SimulatorConfiguration.partial(),
    output: SimulatorConfiguration.extend(target),
  },
  simulator_status: {
    input: z.object(target).strict(),
    output: SimulatorConfiguration.extend({ ...target, ...status }),
  },
  simulator_screenshot: {
    input: z.object(target).strict(),
    output: z.object({ ...target, ...still }).strict(),
  },
  simulator_tap: { input: z.object({ ...target, ...tap }).strict(), output: sent },
  simulator_swipe: { input: z.object({ ...target, ...swipe }).strict(), output: sent },
  simulator_type: { input: z.object({ ...target, ...type }).strict(), output: sent },
  simulator_press: { input: z.object({ ...target, ...press }).strict(), output: sent },
} as const;
export type SimulatorVerb = keyof typeof SIMULATOR_SCHEMAS;

// Internal only. A tool caller cannot specify a key, folder, device id or command line.
const bound = { key: z.string().min(1).max(512), ...SimulatorConfiguration.shape };
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("simulator_status") }).strict(),
  z
    .object({
      action: z.literal("simulator_screenshot"),
      folder: z.string().min(1).max(4096),
      budget: z.number().int().positive().max(PAGES_STILL_MAX_BYTES),
    })
    .strict(),
  z.object({ action: z.literal("simulator_tap"), ...tap }).strict(),
  z.object({ action: z.literal("simulator_swipe"), ...swipe }).strict(),
  z.object({ action: z.literal("simulator_type"), ...type }).strict(),
  z.object({ action: z.literal("simulator_press"), ...press }).strict(),
]);
export type SimulatorCommand = z.infer<typeof command>;
export const ShellSimulatorControlParams = z.discriminatedUnion("op", [
  z.object({ op: z.literal("models") }).strict(),
  z.object({ op: z.literal("device"), ...bound, command }).strict(),
]);
export type ShellSimulatorControlParams = z.infer<typeof ShellSimulatorControlParams>;
export const ShellSimulatorControlResult = z.discriminatedUnion("result", [
  z.object({ result: z.literal("models"), ...models }).strict(),
  z.object({ result: z.literal("status"), ...status }).strict(),
  z.object({ result: z.literal("screenshot"), ...still }).strict(),
  z.object({ result: z.literal("sent") }).strict(),
  z
    .object({
      result: z.literal("refused"),
      fact: z.enum([
        "held",
        "busy",
        "parked",
        "loading",
        "gone",
        "limit",
        "unavailable",
        "interrupted",
      ]),
    })
    .strict(),
]);
export type ShellSimulatorControlResult = z.infer<typeof ShellSimulatorControlResult>;
