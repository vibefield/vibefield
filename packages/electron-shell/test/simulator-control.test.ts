import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  sendSimulatorGesture,
  simulatorScreenshot,
} from "../src/main/live-surfaces/simulator-control";
import type { SimulatorInput } from "../src/main/live-surfaces/simulator-input";

describe("simulator gestures", () => {
  const signal = new AbortController().signal;
  it("uses normalized single-finger gestures with a final release", async () => {
    const events: SimulatorInput[] = [];
    const send = (event: SimulatorInput) => {
      events.push(event);
    };
    await sendSimulatorGesture(
      { action: "simulator_tap", x: 0.1, y: 0.2, durationMs: 30 },
      send,
      signal,
    );
    expect(events).toEqual([
      { kind: "touch", phase: "down", x: 0.1, y: 0.2 },
      { kind: "touch", phase: "up", x: 0.1, y: 0.2 },
    ]);
    events.length = 0;
    await sendSimulatorGesture(
      { action: "simulator_swipe", fromX: 0, fromY: 1, toX: 1, toY: 0, durationMs: 50 },
      send,
      signal,
    );
    expect(events[0]).toEqual({ kind: "touch", phase: "down", x: 0, y: 1 });
    expect(events[2]).toEqual({ kind: "touch", phase: "move", x: 0.5, y: 0.5 });
    expect(events.at(-1)).toEqual({ kind: "touch", phase: "up", x: 1, y: 0 });
  });
  it("preflights every character and sends matched HID key pairs, including Shift", async () => {
    const events: SimulatorInput[] = [];
    const send = (event: SimulatorInput) => {
      events.push(event);
    };
    await expect(
      sendSimulatorGesture({ action: "simulator_type", text: "abc🦊" }, send, signal),
    ).rejects.toThrow();
    expect(events).toEqual([]);
    await sendSimulatorGesture({ action: "simulator_type", text: "Az@ " }, send, signal);
    await sendSimulatorGesture({ action: "simulator_press", key: "Enter" }, send, signal);
    expect(events.map((e) => (e.kind === "key" ? (e.down ? e.usage : -e.usage) : 0))).toEqual([
      225, 4, -4, -225, 29, -29, 225, 31, -31, -225, 44, -44, 40, -40,
    ]);
  });
});

describe.skipIf(process.platform === "win32")("simulator screenshot storage", () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  it("writes a private, uniquely named PNG and cleans up on cancellation", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "vf-phone-")));
    try {
      const command = { action: "simulator_screenshot", folder, budget: png.length } as const;
      const capture = vi.fn(async () => png);
      const answer = await simulatorScreenshot(command, capture, () => {});
      expect(answer).toMatchObject({
        result: "screenshot",
        mime: "image/png",
        width: 1,
        height: 1,
        bytes: png.length,
      });
      if (answer.result !== "screenshot") throw new Error("expected screenshot");
      expect(answer.file.startsWith(`${folder}/still-`)).toBe(true);
      expect(statSync(answer.file).mode & 0o777).toBe(0o600);
      expect(readFileSync(answer.file)).toEqual(png);
      await expect(
        simulatorScreenshot(command, capture, () => {
          if (readdirSync(folder).length > 1) throw new Error("cancelled");
        }),
      ).rejects.toThrow("cancelled");
      expect(readdirSync(folder)).toHaveLength(1);
      expect(await simulatorScreenshot({ ...command, budget: 1 }, capture, () => {})).toMatchObject(
        { fact: "limit" },
      );
      expect(
        await simulatorScreenshot(
          command,
          async () => Buffer.from("invalid"),
          () => {},
        ),
      ).toMatchObject({ result: "refused" });
      chmodSync(folder, 0o755);
      capture.mockClear();
      expect(await simulatorScreenshot(command, capture, () => {})).toMatchObject({
        result: "refused",
      });
      expect(capture).not.toHaveBeenCalled();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
