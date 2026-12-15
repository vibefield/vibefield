import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  PAGES_RUN_STILLS_MAX_BYTES,
  type PluginRecord,
  type ShellSimulatorControlParams,
  SIMULATOR_OBJECT,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { pluginDeskKinds } from "../src/objects/kinds";
import type { SimulatorDeps } from "../src/tool-plane/rooms/simulator/verbs";
import { cleanupWorlds, NOTE, ordinaryWindow } from "./desk-fixtures";
import { liveToolHarness as harness, STILLS_DIR } from "./tool-plane-live-fixtures";

afterEach(cleanupWorlds);

const root = join(import.meta.dirname, "../../../plugins/simulator");
const manifest = JSON.parse(readFileSync(join(root, "vibefield.plugin.json"), "utf8")) as {
  id: string;
  title: string;
  capabilities: string[];
  contributes: PluginRecord["contributions"];
};

// Same MCP lane, desk and audit as the browser. Only the local window and Electron are scripted.
describe("Simulator tools through the plane", () => {
  const binding = {
    deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
    runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-5",
  };
  const setup = {
    stage: "ready",
    configurations: [
      {
        runtime: binding.runtime,
        models: [{ deviceType: binding.deviceType, name: "iPhone 17 Pro" }],
      },
    ],
  };
  const folder = STILLS_DIR;
  const screenshot = {
    result: "screenshot",
    file: join(folder, "phone.png"),
    mime: "image/png",
    width: 1206,
    height: 2622,
    bytes: 2100,
  };
  const key = "phone-a";
  async function simulator(
    options: {
      disabled?: boolean;
      personal?: boolean;
      held?: boolean;
      offscreen?: boolean;
      used?: number;
      control?: SimulatorDeps["control"];
    } = {},
  ) {
    const requests: ShellSimulatorControlParams[] = [];
    const [phone] = pluginDeskKinds(
      [
        {
          id: manifest.id,
          title: manifest.title,
          source: "bundled",
          enabled: true,
          requestedCapabilities: manifest.capabilities,
          grantedCapabilities: options.disabled ? [] : manifest.capabilities,
          contributions: manifest.contributes,
        } as unknown as PluginRecord,
      ],
      () => root,
    );
    if (!phone) throw new Error("Missing Simulator plugin");
    const f = harness({
      phone,
      window: (intent) => {
        const value = {
          kind: SIMULATOR_OBJECT,
          title: "iPhone",
          now: { bound: true, device: "its own" },
          heldByUser: !!options.held,
          onScreen: !options.offscreen,
        };
        if (intent.op === "place")
          return { ok: true, value: { ...value, key }, inverse: { remove: key } };
        // The display summary deliberately stays the same even for a personal device.
        if (intent.op === "open")
          return {
            ok: true,
            value: { ...value, ...(!options.personal ? { simulator: binding } : {}) },
          };
        return ordinaryWindow(intent);
      },
      simulator: {
        control: async (params, signal) => {
          requests.push(params);
          if (options.control) return options.control(params, signal);
          if (params.op === "models") return { result: "models", setup };
          if (params.command.action === "simulator_status")
            return { result: "status", condition: "streaming", ready: true };
          if (params.command.action === "simulator_screenshot") return screenshot;
          return { result: "sent" };
        },
        stills: {
          folderFor: () => folder,
          used: () => options.used ?? 0,
          holds: (run, path) => run === "run-a" && path === screenshot.file,
        },
      },
    });
    await f.plane.ensureStarted();
    return {
      ...f,
      requests,
      hand: () => {
        const ref = f.h.refOf(key, SIMULATOR_OBJECT);
        f.h.desk.hand(ref, "run-a");
        return ref;
      },
    };
  }

  it("points to the room from canvas_kinds and includes the bundled agent guide on open", async () => {
    const { call, hand } = await simulator();
    expect((await call(1, "canvas_kinds", {}))?.structuredContent?.kinds).toContainEqual(
      expect.objectContaining({ kind: SIMULATOR_OBJECT, tools: true, placeWith: "simulator_open" }),
    );
    const ref = hand();
    expect((await call(2, "object_open", { ref }))?.structuredContent?.guide).toContain(
      "simulator_tap",
    );
    expect((await call(3, "object_read", { ref, tool: "tap" }))?.content?.[0]?.text).toContain(
      "simulator_tap",
    );
  });

  it("discovers, places, inspects and controls one phone through its ref without auditing typed text", async () => {
    const { call, seen, audited, requests } = await simulator();
    expect((await call(1, "simulator_models", {}))?.structuredContent).toEqual({ setup });
    const opened = await call(2, "simulator_open", {});
    const ref = opened?.structuredContent?.ref;
    expect(ref).toMatch(/^vf:obj\//);
    expect(opened?.structuredContent).toEqual({ ref, ...binding });
    expect(seen[0]).toMatchObject({
      op: "place",
      kind: SIMULATOR_OBJECT,
      props: { model: binding.deviceType, binding: { ...binding, dedicated: true } },
    });
    expect((await call(3, "simulator_status", { ref }))?.structuredContent).toEqual({
      ref,
      ...binding,
      condition: "streaming",
      ready: true,
    });
    const picture = await call(4, "simulator_screenshot", { ref });
    expect(picture?.content?.[1]).toMatchObject({
      type: "resource_link",
      uri: pathToFileURL(screenshot.file).href,
      mimeType: "image/png",
    });
    expect(requests[3]).toMatchObject({
      op: "device",
      key,
      ...binding,
      command: { action: "simulator_screenshot", folder },
    });
    for (const [i, [action, params]] of (
      [
        ["simulator_tap", { x: 0.45, y: 0.72 }],
        ["simulator_swipe", { fromX: 0.5, fromY: 0.9, toX: 0.5, toY: 0.1 }],
        ["simulator_type", { text: "private draft" }],
        ["simulator_press", { key: "Enter" }],
      ] as const
    ).entries()) {
      expect((await call(5 + i, action, { ref, ...params }))?.structuredContent).toEqual({
        ref,
        sent: true,
      });
      expect(requests.at(-1)).toEqual({
        op: "device",
        key,
        ...binding,
        command: { action, ...params },
      });
    }
    expect(audited.find((line) => line.action === "tools.simulator_type")?.attrs).toMatchObject({
      ref,
    });
    expect(JSON.stringify(audited)).not.toContain("private draft");
  });

  it("refuses unmet setup, incompatible models and caller-supplied device identities before placement", async () => {
    const { call, seen, requests } = await simulator();
    expect(
      (await call(1, "simulator_open", { runtime: "com.apple.CoreSimulator.SimRuntime.iOS-18-0" }))
        ?.isError,
    ).toBe(true);
    expect((await call(2, "simulator_open", { udid: "booted" }))?.isError).toBe(true);
    expect(requests).toHaveLength(1);
    expect(seen).toEqual([]);
    const missing = await simulator({
      control: async () => ({ result: "models", setup: { stage: "install-runtime" } }),
    });
    expect((await missing.call(3, "simulator_open", {}))?.content?.[0]?.text).toContain(
      "install-runtime",
    );
    expect(missing.seen).toEqual([]);
  });

  it("denies guessed refs, other kinds and held phones before they can reach main", async () => {
    const { call, h, requests, hand } = await simulator();
    const guessed = h.refOf(key, SIMULATOR_OBJECT);
    expect((await call(1, "simulator_status", { ref: guessed }))?.content?.[0]?.text).toContain(
      "not-handed",
    );
    const note = h.refOf("note", NOTE.kind);
    h.desk.hand(note, "run-a");
    expect((await call(2, "simulator_screenshot", { ref: note }))?.isError).toBe(true);
    const ref = hand();
    h.desk.presence.hold(ref, true);
    expect((await call(3, "simulator_press", { ref, key: "Home" }))?.content?.[0]?.text).toContain(
      "held",
    );
    expect(requests).toEqual([]);
  });

  it.each([{ disabled: true }, { personal: true }, { held: true }])(
    "refuses input before addressing the shell for %o",
    async (options) => {
      const { call, hand, requests } = await simulator(options);
      expect((await call(1, "simulator_tap", { ref: hand(), x: 0, y: 1 }))?.isError).toBe(true);
      expect(requests).toEqual([]);
    },
  );

  it("reports a parked phone without using a potentially stale session", async () => {
    const { call, hand, requests } = await simulator({ offscreen: true });
    const ref = hand();
    expect((await call(1, "simulator_status", { ref }))?.structuredContent).toMatchObject({
      condition: "parked",
      ready: false,
    });
    expect((await call(2, "simulator_screenshot", { ref }))?.isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it("transfers the grant and cancels the previous agent on a handoff", async () => {
    const { call, hand, h } = await simulator({
      control: async (_params, signal) => {
        h.desk.hand(ref, "run-b");
        return signal?.aborted ? { result: "refused", fact: "interrupted" } : { result: "sent" };
      },
    });
    const ref = hand();
    expect((await call(1, "simulator_press", { ref, key: "Enter" }))?.content?.[0]?.text).toContain(
      "partially",
    );
    expect((await call(2, "simulator_status", { ref }))?.content?.[0]?.text).toContain(
      "not-handed",
    );
  });

  it("signals an in-flight gesture to stop when the user takes hold", async () => {
    const { call, hand, h, failures } = await simulator({
      control: async (_params, signal) => {
        h.desk.presence.hold(ref, true);
        return { result: "refused", fact: signal?.aborted ? "interrupted" : "unavailable" };
      },
    });
    const ref = hand();
    expect((await call(1, "simulator_tap", { ref, x: 0.2, y: 0.3 }))?.content?.[0]?.text).toContain(
      "partially",
    );
    expect(failures).toEqual(["effect-unknown"]);
  });

  it("shares the run's still budget and never links a file outside the run", async () => {
    const full = await simulator({ used: PAGES_RUN_STILLS_MAX_BYTES });
    expect((await full.call(1, "simulator_screenshot", { ref: full.hand() }))?.isError).toBe(true);
    expect(full.requests).toEqual([]);
    for (const result of [
      screenshot,
      { ...screenshot, file: "/Users/u/stills/other/private.png" },
    ]) {
      const f = await simulator({
        used: result === screenshot ? PAGES_RUN_STILLS_MAX_BYTES - 1 : 0,
        control: async () => result,
      });
      const answer = await f.call(1, "simulator_screenshot", { ref: f.hand() });
      expect(answer?.isError).toBe(true);
      expect(JSON.stringify(answer)).not.toContain(result.file);
    }
  });
});
