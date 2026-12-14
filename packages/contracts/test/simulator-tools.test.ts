import { describe, expect, it } from "vitest";
import {
  ShellSimulatorControlParams,
  ShellSimulatorControlResult,
  SIMULATOR_SCHEMAS,
} from "../src/simulator-tools";
import { TOOL_SCHEMAS } from "../src/tools";

const ref = "vf:obj/abcd1234";
const config = {
  deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
  runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-5",
};

describe("agent simulator schemas", () => {
  it("keeps identity, file destinations and raw commands out of every public tool", () => {
    for (const [name, schema] of Object.entries(SIMULATOR_SCHEMAS)) {
      expect(TOOL_SCHEMAS[name as keyof typeof TOOL_SCHEMAS]).toBe(schema);
      expect(
        schema.input.safeParse({ ref, udid: "booted", folder: "/path", command: "io" }).success,
      ).toBe(false);
    }
    expect(SIMULATOR_SCHEMAS.simulator_open.input.parse(config)).toEqual(config);
    expect(
      SIMULATOR_SCHEMAS.simulator_open.input.safeParse({ ...config, dedicated: false }).success,
    ).toBe(false);
    expect(SIMULATOR_SCHEMAS.simulator_open.input.safeParse({ runtime: "booted" }).success).toBe(
      false,
    );
    expect(
      SIMULATOR_SCHEMAS.simulator_screenshot.input.safeParse({ ref, folder: "/tmp" }).success,
    ).toBe(false);
  });
  it("bounds screen coordinates, gesture times, keys and printable text before sending input", () => {
    const tap = SIMULATOR_SCHEMAS.simulator_tap.input;
    expect(tap.parse({ ref, x: 0, y: 1 })).toEqual({ ref, x: 0, y: 1 });
    for (const args of [
      { x: -0.001 },
      { y: 1.01 },
      { x: NaN },
      { durationMs: 0 },
      { durationMs: 30.2 },
      { durationMs: 2001 },
    ])
      expect(tap.safeParse({ ref, x: 0.1, y: 0.5, ...args }).success).toBe(false);
    for (const text of ["", "a\n", "naïve", "🔑", "x".repeat(257)])
      expect(SIMULATOR_SCHEMAS.simulator_type.input.safeParse({ ref, text }).success).toBe(false);
    expect(SIMULATOR_SCHEMAS.simulator_type.input.safeParse({ ref, text: ' "a?@#~' }).success).toBe(
      true,
    );
    expect(
      SIMULATOR_SCHEMAS.simulator_press.input.safeParse({ ref, key: "MetaLeft" }).success,
    ).toBe(false);
  });
  it("checks internal commands and rejects private device fields on the way back", () => {
    const request = {
      op: "device",
      key: "desk-key",
      ...config,
      command: { action: "simulator_tap", x: 0.1, y: 0.5 },
    };
    expect(ShellSimulatorControlParams.parse(request)).toEqual(request);
    expect(ShellSimulatorControlParams.safeParse({ ...request, udid: "booted" }).success).toBe(
      false,
    );
    expect(
      ShellSimulatorControlParams.safeParse({
        ...request,
        command: { action: "simulator_type", text: "x\n" },
      }).success,
    ).toBe(false);
    expect(ShellSimulatorControlResult.safeParse({ result: "sent", udid: "booted" }).success).toBe(
      false,
    );
  });
});
