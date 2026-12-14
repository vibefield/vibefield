// NF-3 end-to-end over the REAL floor: fieldd (TypeScript) against the real
// field-native (Rust) — the pairing hello delivers the endpoints, a free shell
// is born over the product plane, the observed inventory carries it back, a D6
// ticket attaches an external ghosttea client, the epoch path accepts
// automation input, and terminate runs the real ladder. This is the seam half
// of the spec's §9 NF-3 gate; the kill matrix proper is NF-4.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GhostteaAutomationClient } from "@vibecook/ghosttea-client";
import type { TerminalEndpoints, TerminalInfo, TerminalRuntimeSession } from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddConfig, type FielddDaemon } from "../src/index";
import {
  endRow,
  type FloorScene,
  nativeBinPath,
  type RowFloor,
  shortTmpRoot,
  waitForMgmtEndpoint,
  waitWithEvidence,
} from "./native-harness";
import { helloAs, type RpcErrorShape, WsRpc } from "./ws-rpc";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const BIN = nativeBinPath(ROOT);
// /bin/cat holds the PTY open reading stdin on unix; an interactive cmd.exe is
// its Windows equivalent (WIN-6 — the ConPTY spike proved both halves on the box).
const SHELL =
  process.platform === "win32"
    ? (process.env["COMSPEC"] ?? "C:\\Windows\\System32\\cmd.exe")
    : "/bin/cat";

let floors: RowFloor[] = [];
let roots: string[] = [];
let cleanup: Array<() => void | Promise<void>> = [];
/** Item 68 — the row's latest daemon over its floor, for every wait's evidence (`boot` sets it), and when each floor
 * was spawned. */
let scene: FloorScene | undefined;
const spawnedAt = new Map<string, number>();

afterEach(async () => {
  scene = undefined;
  spawnedAt.clear();
  // Item 363: the row's end is native-harness's endRow (its stops error-isolated, so a rejecting cleanup does not
  // leak the daemons behind it).
  const row = { stops: cleanup, floors, roots };
  cleanup = [];
  floors = [];
  roots = [];
  await endRow(row);
});

async function spawnNative(): Promise<string> {
  // the short-root rule (and why unix keeps /tmp) lives in native-harness.ts
  const dir = shortTmpRoot("vf-seam-");
  roots.push(dir);
  spawnedAt.set(dir, Date.now());
  const child = spawn(BIN, [], {
    env: {
      ...process.env,
      FIELD_NATIVE_DATA_DIR: dir,
      FIELD_LOG_DIR: join(dir, "logs"),
      FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
    },
    stdio: "ignore",
  });
  floors.push({ name: "the seam's floor", child });
  await waitForMgmtEndpoint(dir, 15_000);
  return dir;
}

/** A daemon over the row's floor (item 68): fieldd's own log beside the floor's, and the scene every wait's evidence
 * reads. Every row boots through here. */
async function boot(config: FielddConfig): Promise<FielddDaemon> {
  const daemon = await bootstrap({ logRoot: join(config.dataDir, "logs"), ...config });
  // a wait that gives up must not leak the daemon (stop is idempotent; the rows push their own as well)
  cleanup.push(() => daemon.stop());
  scene = {
    dataDir: config.dataDir,
    spawnedAt: spawnedAt.get(config.dataDir),
    link: daemon.native,
  };
  // Item 122 — the floor's terminal endpoints reach the daemon over the management link AFTER `bootstrap` resolves,
  // so a row that creates at once is refused UNAVAILABLE "the terminal floor is not available" (run 27b, 2026-10-31,
  // load 48.7). Wait for them as a window would, and as agent-session's setup and agent-gateway-floor's `floor()` do
  // (ec0118067): 30 s, inside every row's own budget, so a floor that never sends them fails HERE with its evidence.
  await poll(
    async () => (daemon.native.terminalEndpoints !== undefined ? true : undefined),
    30_000,
    "the floor's terminal endpoints reaching the daemon",
  );
  return daemon;
}

/** Every wait in the seam's rows (item 68): at its deadline it says what was awaited, what the row last `seen`, and
 * the row's floor and fieldd logs with the link view. The budgets are the rows' own. */
async function poll<T>(
  fn: (seen: (value: unknown) => void) => Promise<T | undefined>,
  ms = 5_000,
  what = "the row's condition",
): Promise<T> {
  return await waitWithEvidence(what, fn, ms, () => scene);
}

// WIN-6: ConPTY terminal hosting is live on Windows (the kill matrix runs on the
// box in field-native/tests/terminal_unit.rs), so this seam runs on both platforms.
describe("the terminal seam (NF-3, real field-native)", () => {
  it("correlates the first inventory birth and conditionally releases only a lifetime-unused shell", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    const grant = daemon.tokens.mint(["terminal.attach"], "lifecycle-seam");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);
    const shell = process.platform === "win32" ? SHELL : "/bin/sh";
    // Observe the actual floor's answer. The RPC acknowledges enqueueing,
    // so a read after that alone cannot tell whether the release was checked.
    const releases = vi.spyOn(GhostteaAutomationClient.prototype, "releaseSession");
    cleanup.push(() => {
      releases.mockRestore();
    });
    const checked = (id: string, state: "busy" | "released" | "used") =>
      poll(
        async (seen) => {
          const replies = releases.mock.settledResults.flatMap((reply, index) => {
            const call = releases.mock.calls[index];
            return call?.[0] === id && call[1] === "unused" && reply.type === "fulfilled"
              ? [reply.value]
              : [];
          });
          seen(replies);
          return replies.includes(state) ? true : undefined;
        },
        10_000,
        `the conditional release result ${state}`,
      );
    const created = (await rpc.call("terminal.create", {
      shell,
      creationId: "handoff-one",
      ...(process.platform === "win32" ? { persistence: "keep-until-explicit-close" } : {}),
    })) as { sessionId: string; session: TerminalRuntimeSession };
    expect(created.session).toMatchObject({
      creationId: "handoff-one",
      inputUsed: false,
      programKind: "interactive-shell",
    });
    const row = await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as { terminals: TerminalInfo[] };
      return terminals.find((item) => item.sessionId === created.sessionId);
    });
    expect(row).toMatchObject({ creationId: "handoff-one", inputUsed: false });
    expect(
      await rpc.call("terminal.release", { sessionId: created.sessionId, condition: "unused" }),
    ).toEqual({ accepted: true });
    if (process.platform === "win32") {
      // ConPTY cannot observe a foreground process group. The live shell
      // must stay busy, even without input. End just our test shell from
      // outside the PTY, leaving its retained session for the pending
      // release to inspect again. No input or unconditional release.
      await checked(created.sessionId, "busy");
      const { sessions } = (await rpc.call("terminal.sessions", {})) as {
        sessions: TerminalRuntimeSession[];
      };
      const retained = sessions.find((item) => item.id === created.sessionId);
      expect(retained).toMatchObject({
        activity: { kind: "unknown", source: "unsupported" },
        exited: false,
        inputUsed: false,
        pid: created.session.pid,
        persistence: "keep-until-explicit-close",
      });
      const pid = created.session.pid;
      if (!pid || pid <= 1 || pid !== row.pid || pid === process.pid) {
        throw new Error("expected a matching child PID for the unused test shell");
      }
      process.kill(pid, "SIGTERM");
    }
    await checked(created.sessionId, "released");
    await poll(
      async () => {
        const { sessions } = (await rpc.call("terminal.sessions", {})) as {
          sessions: Array<{ id: string }>;
        };
        return sessions.some((item) => item.id === created.sessionId) ? undefined : true;
      },
      10_000,
      "conditional native cleanup of the unused shell",
    );

    const used = (await rpc.call("terminal.create", { shell })) as { sessionId: string };
    expect(
      await daemon.terminals.automate(used.sessionId, { kind: "text", text: "echo lifecycle\n" }),
    ).toEqual({ accepted: true });
    await poll(async () => {
      const { sessions } = (await rpc.call("terminal.sessions", {})) as {
        sessions: Array<{ id: string; inputUsed: boolean }>;
      };
      return sessions.find((item) => item.id === used.sessionId && item.inputUsed);
    });
    expect(
      await rpc.call("terminal.release", { sessionId: used.sessionId, condition: "unused" }),
    ).toEqual({ accepted: true });
    await checked(used.sessionId, "used");
    // A later create/read goes through the same owner after the conditional request.
    const retained = (await rpc.call("terminal.sessions", {})) as {
      sessions: Array<{ id: string }>;
    };
    expect(retained.sessions.some((item) => item.id === used.sessionId)).toBe(true);
    await rpc.call("terminal.terminate", { sessionId: used.sessionId });
  }, 60_000);

  it("create → observe → ticket-attach → automate → terminate, one authority", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());

    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    // the free-shell door (an explicit program: quiet, portable, no login shell)
    const created = (await rpc.call("terminal.create", { shell: SHELL })) as {
      sessionId: string;
    };
    expect(created.sessionId).toBeTruthy();

    // the observed inventory carries it back within the backstop (<2s law)
    const row = await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as {
        terminals: TerminalInfo[];
      };
      return terminals.find((t) => t.sessionId === created.sessionId);
    });
    expect(row.pid).toBeGreaterThan(0);

    // TP-S3e: the product mint is ROUTED (doors + grants); the EXTERNAL
    // ghosttea client attaches over the fieldd-plane UDS endpoints instead
    const ticket = (await rpc.call("terminal.openTicket", {
      sessionId: created.sessionId,
    })) as { endpoints: { controlUrl: string } };
    expect(ticket.endpoints.controlUrl).toMatch(/^ws:/);
    const uds = daemon.native.terminalEndpoints as TerminalEndpoints;
    const client = new GhostteaAutomationClient(
      { controlSocket: uds.controlSocket, authToken: uds.authToken },
      { clientBuild: "vibefield-seam-test" },
    );
    cleanup.push(() => client.dispose());
    await client.connect();
    const sessions = await client.listSessions();
    expect(sessions.map((s) => s.id)).toContain(created.sessionId);

    // the epoch path accepts automation input (paste+submit is one atomic op)
    const input = await client.pasteAndSubmit(created.sessionId, "hello-floor");
    expect(input.accepted).toBe(true);

    // terminate over the product plane: the real ladder runs on the floor
    const term = (await rpc.call("terminal.terminate", {
      sessionId: created.sessionId,
    })) as { terminated: boolean };
    expect(term.terminated).toBe(true);
    await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as {
        terminals: TerminalInfo[];
      };
      return terminals.some((t) => t.sessionId === created.sessionId) ? undefined : true;
    }, 10_000);

    // terminate is idempotent: the gone session is the normal race, not an error
    const again = (await rpc.call("terminal.terminate", {
      sessionId: created.sessionId,
    })) as { terminated: boolean };
    expect(again.terminated).toBe(false);
  }, 60_000);

  it("create answers with a ticket that attaches immediately — no observe window (GT-1)", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());

    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    const created = (await rpc.call("terminal.create", { shell: SHELL })) as {
      sessionId: string;
      route: { cellBootId: string };
      endpoints: { controlUrl: string };
    };
    // NOT polled, NOT retried: the very next statement attaches. GT-0 measured
    // this window at 62-117ms of NOT_FOUND from openTicket, and the retry loop
    // that hid it is deleted — the routed create ticket is minted ATOMICALLY
    // with the birth (never through the observed inventory), and the UDS
    // endpoints were paired at boot, so the attach has nothing to wait on.
    expect(created.endpoints.controlUrl).toMatch(/^ws:/);
    const uds = daemon.native.terminalEndpoints as TerminalEndpoints;
    const client = new GhostteaAutomationClient(
      { controlSocket: uds.controlSocket, authToken: uds.authToken },
      { clientBuild: "vibefield-seam-test" },
    );
    cleanup.push(() => client.dispose());
    await client.connect();
    const sessions = await client.listSessions();
    expect(sessions.map((s) => s.id)).toContain(created.sessionId);

    // fieldd's OWN inventory has not necessarily caught up yet — that is the
    // whole asymmetry, and openTicket still honestly refuses what it has not
    // seen. Both answers are correct at the same instant. The observation may
    // land between the list and the mint (a gate red, 2026-10-12): then the
    // mint rightly succeeds, and what it must never do is succeed for a
    // session fieldd still does not list.
    const listed = async () =>
      ((await rpc.call("terminal.list", {})) as { terminals: TerminalInfo[] }).terminals.some(
        (t) => t.sessionId === created.sessionId,
      );
    if (!(await listed())) {
      const minted = await rpc.call("terminal.openTicket", { sessionId: created.sessionId }).then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      if (minted.ok) {
        expect(await listed(), "a ticket for a session fieldd does not list").toBe(true);
      } else {
        // the refusal is the not-yet-observed one
        expect((minted.error as { rpc?: RpcErrorShape }).rpc?.data?.kind).toBe("NOT_FOUND");
      }
    }

    // and once observed, the attach-to-existing door works as it always did
    await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as {
        terminals: TerminalInfo[];
      };
      return terminals.some((t) => t.sessionId === created.sessionId) ? true : undefined;
    });
    const attach = (await rpc.call("terminal.openTicket", {
      sessionId: created.sessionId,
    })) as { route: { cellBootId: string }; endpoints: { controlUrl: string } };
    // the attach-to-existing mint names the SAME cell and the same doors the
    // atomic create ticket did
    expect(attach.route.cellBootId).toBe(created.route.cellBootId);
    expect(attach.endpoints).toEqual(created.endpoints);

    await rpc.call("terminal.terminate", { sessionId: created.sessionId });
  }, 60_000);

  it("a default create (no shell) spawns the platform shell (WIN-6, GT-D10)", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());
    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    // no `shell` → defaultShell(): COMSPEC on Windows, the login shell on unix.
    // Before WIN-6 the Windows arm fell to /bin/sh and every default create died
    // at SPAWN_REFUSAL; here it must produce a live PTY on both platforms.
    const created = (await rpc.call("terminal.create", {})) as { sessionId: string };
    const row = await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as {
        terminals: TerminalInfo[];
      };
      return terminals.find((t) => t.sessionId === created.sessionId);
    });
    expect(row.pid).toBeGreaterThan(0);
    await rpc.call("terminal.terminate", { sessionId: created.sessionId });
  }, 60_000);

  it("a classed create rides protocol 1.15 to the real floor (G16, TC-D6c)", async () => {
    // End-to-end enforcement proof against the REAL 0.10.0 floor: the pinned
    // client only sends `scrollbackBytes` after the hello negotiates ≥1.15,
    // and the floor validates the value (reject-not-clamp) before the PTY is
    // born — so a live session under a declared class means the whole ladder
    // held: contracts table → create option → minor gate → floor validation.
    // Depth semantics (an agent session retains ≤2MiB) are upstream's own
    // pinned rows; this seam owns the option's safe passage.
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());
    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    const created = (await rpc.call("terminal.create", { workloadClass: "agent" })) as {
      sessionId: string;
    };
    const row = await poll(async () => {
      const { terminals } = (await rpc.call("terminal.list", {})) as {
        terminals: TerminalInfo[];
      };
      return terminals.find((t) => t.sessionId === created.sessionId);
    });
    expect(row.pid).toBeGreaterThan(0);
    await rpc.call("terminal.terminate", { sessionId: created.sessionId });
  }, 60_000);

  it("the death of an ATTACHED session also reaches the negotiated leg (TP-S3f — the deck pane case)", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());

    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    const created = (await rpc.call("terminal.create", { shell: SHELL })) as {
      sessionId: string;
      endpoints: { controlUrl: string };
      transportGrant: Record<string, unknown>;
      attachGrant: Record<string, unknown>;
    };

    const leg = new WebSocket(created.endpoints.controlUrl);
    await new Promise<void>((resolve, reject) => {
      leg.once("open", resolve);
      leg.once("error", reject);
    });
    cleanup.push(() => leg.close());
    const inbox: Record<string, unknown>[] = [];
    const wake: Array<() => void> = [];
    leg.on("message", (data) => {
      inbox.push(JSON.parse(String(data)) as Record<string, unknown>);
      for (const w of wake.splice(0)) w();
    });
    const nextMatching = async (
      predicate: (m: Record<string, unknown>) => boolean,
      what: string,
      timeoutMs = 20_000,
    ): Promise<Record<string, unknown>> => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = inbox.find(predicate);
        if (found !== undefined) return found;
        if (Date.now() >= deadline) {
          throw new Error(
            `${what}: nothing matched within ${timeoutMs}ms — saw ${JSON.stringify(inbox)}`,
          );
        }
        await new Promise<void>((resolve) => {
          wake.push(resolve);
          setTimeout(resolve, 250);
        });
      }
    };

    leg.send(
      JSON.stringify({
        type: "ConnectionHello",
        protocolMajor: 1,
        protocolMinor: 0,
        channel: "control",
        transportGrant: created.transportGrant,
        capabilities: ["session-events"],
      }),
    );
    await nextMatching(
      (m) => m["type"] === "ConnectionAccepted",
      "the control hello to be accepted",
    );

    // The deck-pane shape: an ACTIVE attachment on the session being killed.
    // This is the state the godview ladder kills in, and the state the
    // unattached witness above cannot cover.
    leg.send(
      JSON.stringify({
        type: "AttachControlLeg",
        activationId: "act-seam-attached-1",
        attachGrant: created.attachGrant,
        initialDemand: { mode: "live" },
      }),
    );
    await nextMatching(
      (m) => m["type"] === "ControlLegAttached" && m["activationId"] === "act-seam-attached-1",
      "the control attach to land",
    );

    await rpc.call("terminal.terminate", { sessionId: created.sessionId });
    const isEventFor = (m: Record<string, unknown>, kind: string): boolean => {
      if (m["type"] !== "SessionEvent") return false;
      const event = m["event"] as Record<string, unknown> | undefined;
      return event?.["kind"] === kind && event?.["sessionId"] === created.sessionId;
    };
    await nextMatching((m) => isEventFor(m, "exited"), "the death to reach the ATTACHED leg");
    await nextMatching((m) => isEventFor(m, "removed"), "the removal to follow");
  }, 60_000);

  it("a floor-side death reaches a negotiated control leg as SessionEvent (TP-S3f, G24)", async () => {
    const dataDir = await spawnNative();
    const daemon = await boot({ dataDir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());

    const grant = daemon.tokens.mint(["terminal.attach"], "seam-test");
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cleanup.push(() => ws.close());
    const rpc = new WsRpc(ws);
    await helloAs(rpc, grant.token);

    const created = (await rpc.call("terminal.create", { shell: SHELL })) as {
      sessionId: string;
      endpoints: { controlUrl: string };
      transportGrant: Record<string, unknown>;
    };

    // A raw negotiated control leg on the CELL's own door — the exact plane
    // the godview deck rides. The hello advertises `session-events`; the cell
    // must echo it and then carry the floor-side death to this leg.
    const leg = new WebSocket(created.endpoints.controlUrl);
    await new Promise<void>((resolve, reject) => {
      leg.once("open", resolve);
      leg.once("error", reject);
    });
    cleanup.push(() => leg.close());
    const inbox: Record<string, unknown>[] = [];
    const wake: Array<() => void> = [];
    leg.on("message", (data) => {
      inbox.push(JSON.parse(String(data)) as Record<string, unknown>);
      for (const w of wake.splice(0)) w();
    });
    const nextMatching = async (
      predicate: (m: Record<string, unknown>) => boolean,
      what: string,
      timeoutMs = 20_000,
    ): Promise<Record<string, unknown>> => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = inbox.find(predicate);
        if (found !== undefined) return found;
        if (Date.now() >= deadline) {
          throw new Error(
            `${what}: nothing matched within ${timeoutMs}ms — saw ${JSON.stringify(inbox)}`,
          );
        }
        await new Promise<void>((resolve) => {
          wake.push(resolve);
          setTimeout(resolve, 250);
        });
      }
    };

    leg.send(
      JSON.stringify({
        type: "ConnectionHello",
        protocolMajor: 1,
        protocolMinor: 0,
        channel: "control",
        transportGrant: created.transportGrant,
        capabilities: ["resume", "session-events"],
      }),
    );
    const accepted = await nextMatching(
      (m) => m["type"] === "ConnectionAccepted",
      "the control hello to be accepted",
    );
    expect(accepted["capabilities"]).toEqual(["session-events"]);

    await rpc.call("terminal.terminate", { sessionId: created.sessionId });
    const isEventFor = (m: Record<string, unknown>, kind: string): boolean => {
      if (m["type"] !== "SessionEvent") return false;
      const event = m["event"] as Record<string, unknown> | undefined;
      return event?.["kind"] === kind && event?.["sessionId"] === created.sessionId;
    };
    const exited = await nextMatching(
      (m) => isEventFor(m, "exited"),
      "the death to reach the negotiated leg",
    );
    const facts = exited["event"] as Record<string, unknown>;
    expect(typeof facts["exitOutcome"]).toBe("string");
    // The ordinary process-exit path publishes the removal after the exit.
    await nextMatching((m) => isEventFor(m, "removed"), "the removal to follow the exit");
  }, 60_000);
});
