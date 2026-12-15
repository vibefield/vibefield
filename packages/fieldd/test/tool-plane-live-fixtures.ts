import type {
  NativeDoorOpen,
  ObjectIntent,
  ShellSurfacesControlParams,
} from "@vibefield/contracts";
import { AuditActionV1 } from "@vibefield/contracts/diagnostics";
import type { DeskKind } from "../src/objects/kinds";
import { type ToolPlaneAudit, ToolPlaneService } from "../src/tool-plane";
import { MCP_MODERN } from "../src/tool-plane/mcp";
import { BROWSER_KIND, type PagesDeps } from "../src/tool-plane/rooms/pages/verbs";
import type { SimulatorDeps } from "../src/tool-plane/rooms/simulator/verbs";
import { type Answer, NOTE, ordinaryWindow, world } from "./desk-fixtures";

export const STILLS_DIR =
  process.platform === "win32" ? "C:\\Users\\u\\stills\\run-a" : "/Users/u/stills/run-a";

const BROWSER: DeskKind = {
  kind: BROWSER_KIND,
  title: "Browser",
  placeable: true,
  concurrency: "many",
  version: 1,
  tools: [],
};

const META = {
  "io.modelcontextprotocol/protocolVersion": MCP_MODERN,
  "io.modelcontextprotocol/clientCapabilities": {},
};
const DOOR: NativeDoorOpen = {
  connId: "c-plain",
  laneId: 1,
  state: "open",
  caller: { pid: 4242, startedAtMs: 1793270000000 },
  pane: { terminalSessionId: "sess-plain", depth: 1 },
};

/** What the plane answers a tools/call, as the tests read it. */
type McpAnswer = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: { type: string; text?: string; uri?: string; name?: string; mimeType?: string }[];
};

/** A window that places each made pane under a key of its own, bound to the surface the place names. */
const pagesWindow = (intent: ObjectIntent): Answer | undefined => {
  if (intent.op !== "place") return ordinaryWindow(intent);
  const key = `k-${String((intent as { made?: unknown }).made)}`;
  return {
    ok: true,
    value: { key, kind: intent.kind, title: "Page", now: "", heldByUser: false, onScreen: true },
    inverse: { remove: key },
  };
};

/** `pages: false`: a plane given no pages room. */
export function liveToolHarness(
  opts: {
    pages?: boolean;
    simulator?: SimulatorDeps;
    phone?: DeskKind;
    window?: typeof pagesWindow;
  } = {},
) {
  const h = world({ kinds: [BROWSER, NOTE, ...(opts.phone ? [opts.phone] : [])] });
  const { seen } = h.window(opts.window ?? pagesWindow);
  const handlers = new Map<number, (p: Uint8Array) => void>();
  const sent = new Map<number, string>();
  const audited: { action: string; attrs?: Record<string, unknown> }[] = [];
  const failures: string[] = [];
  const audit: ToolPlaneAudit = {
    required: async (_ctx, mutation, effect, _describe, _rollback, resolveFailure) => {
      AuditActionV1.parse(mutation.action);
      audited.push({
        action: mutation.action,
        ...(mutation.attrs ? { attrs: mutation.attrs } : {}),
      });
      try {
        return await effect();
      } catch (error) {
        failures.push(resolveFailure?.(error) ?? "failed");
        throw error;
      }
    },
  };
  const calls: ShellSurfacesControlParams[] = [];
  const answers: ((params: ShellSurfacesControlParams) => unknown)[] = [];
  const pages: PagesDeps = {
    objects: h.desk,
    control: async (params) => {
      calls.push(params);
      return (answers.shift() ?? (() => ({ status: "done", output: { success: true, data: {} } })))(
        params,
      );
    },
    stills: { folderFor: () => STILLS_DIR, used: () => 0, holds: () => true },
  };
  const plane = new ToolPlaneService({
    native: {
      subscribe: async () => ({ snapshot: { doors: [DOOR] }, dispose: () => undefined }),
      request: async () => ({ closed: true }),
    },
    lanes: {
      onLane: (id, f) => handlers.set(id, f),
      offLane: (id) => handlers.delete(id),
      send: (id, p) => {
        sent.set(id, (sent.get(id) ?? "") + new TextDecoder().decode(p));
        return true;
      },
      flush: async () => undefined,
    },
    runForTerminal: () => ({ runtimeRunId: "run-a", verified: true, profileSet: "work" }),
    personaSets: () => new Map(),
    spark: () => undefined,
    verbs: {
      profileSets: async () => [],
      personaSets: () => new Map(),
      agentLabel: () => undefined,
      models: async () => {
        throw new Error("unused");
      },
      runs: () => [],
      runFacts: () => undefined,
      projects: () => [],
      indexSessionFor: async () => undefined,
      indexPhase: async () => "live",
      indexSessionProfile: async () => ({}),
      timeline: async () => {
        throw new Error("unused");
      },
      search: async () => {
        throw new Error("unused");
      },
    },
    desk: { objects: h.desk },
    ...(opts.pages === false ? {} : { pages }),
    ...(opts.simulator ? { simulator: opts.simulator } : {}),
    audit,
    version: "0.1.0",
    now: () => 1_000_000,
  });
  const answered = (id: number): McpAnswer | undefined =>
    (sent.get(1) ?? "")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .find((line: { id: number }) => line.id === id)?.result;
  /** One request on the lane, and its answer. */
  const ask = async (
    id: number,
    method: string,
    params: object,
  ): Promise<McpAnswer | undefined> => {
    handlers.get(1)?.(
      new TextEncoder().encode(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`),
    );
    for (let i = 0; i < 200 && answered(id) === undefined; i += 1)
      await new Promise((r) => setTimeout(r, 0));
    return answered(id);
  };
  /** A call in the modern protocol, its version and capabilities on the request. */
  const call = (id: number, name: string, args: object) =>
    ask(id, "tools/call", { _meta: META, name, arguments: args });
  const next = (answer: (params: ShellSurfacesControlParams) => unknown) => answers.push(answer);
  return { h, plane, call, ask, audited, calls, next, seen, failures };
}
