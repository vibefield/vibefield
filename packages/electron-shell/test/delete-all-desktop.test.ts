import { describe, expect, it, vi } from "vitest";
import { deletionStop } from "../src/main/delete-all-desktop";
import { FielddHandleCoordinator } from "../src/main/fieldd-handle-coordinator";

// Delete all data (2026-12-19) — the stop a deletion begins with, on a real coordinator over a fake pair. No process
// is signalled or looked for: whether a pid is gone is answered by the test.

function pair(answers: readonly unknown[]) {
  const request = vi.fn();
  for (const answer of answers) {
    if (answer instanceof Error) request.mockRejectedValueOnce(answer);
    else request.mockResolvedValueOnce(answer);
  }
  const handle = {
    info: { userId: "ada", pid: 9011, nativePid: 9012 },
    liveness: { kind: "responsive" },
    client: { status: "ready", request, close: vi.fn(), onStatusChange: () => () => {} },
    onLiveness: () => () => {},
  };
  const upstreamEnsure = vi.fn().mockResolvedValue(handle);
  const handles = new FielddHandleCoordinator({ upstreamEnsure } as never);
  return { handle, handles, request, upstreamEnsure };
}
const terminals = (...ids: string[]) => ({
  terminals: ids.map((sessionId) => ({ sessionId, title: sessionId, cwd: "/", live: true })),
});

describe("the pair's stop for a deletion", () => {
  it("names the terminals that live, asks as a person's quit does, and waits for both daemons to be gone", async () => {
    const { handle, handles, request } = pair([
      terminals("t1", "t2"),
      { stopping: true, native: "closed" },
    ]);
    await handles.ensure();
    let asked = 0;
    const stop = deletionStop({
      handles,
      userId: "ada",
      current: () => true,
      quitting: () => false,
      exited: () => {
        asked += 1;
        return asked > 2;
      },
    });
    await stop.stop();
    expect(request.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ["terminal.list", {}],
      ["system.shutdown", { reason: "quit", native: { stop: true, sessions: ["t1", "t2"] } }],
    ]);
    expect(asked).toBeGreaterThan(2);
    expect(handle.client.close).toHaveBeenCalledOnce();
    // nothing starts the deleted person's pair again
    expect(handles.isHeld).toBe(true);
    handles.dispose();
  });

  it("reads the census again when a session was born after it", async () => {
    const born = Object.assign(new Error("the live sessions differ"), {
      details: { live: ["t1", "t2"] },
    });
    const { handles, request } = pair([
      terminals("t1"),
      born,
      terminals("t1", "t2"),
      { stopping: true, native: "closed" },
    ]);
    await handles.ensure();
    await deletionStop({
      handles,
      userId: "ada",
      current: () => true,
      quitting: () => false,
      exited: () => true,
    }).stop();
    expect(request.mock.calls.map((call) => call[0])).toEqual([
      "terminal.list",
      "system.shutdown",
      "terminal.list",
      "system.shutdown",
    ]);
    expect(request.mock.calls[3]?.[1]).toMatchObject({ native: { sessions: ["t1", "t2"] } });
    handles.dispose();
  });

  it.each([
    ["a floor that had to be forced", [terminals(), { stopping: true, native: "forced" }]],
    ["a fieldd that did not stop", [terminals(), { stopping: false }]],
    ["a census nobody could read", [new Error("timeout")]],
  ] as const)("refuses %s, and the pair starts again on resume", async (_, answers) => {
    const { handles, upstreamEnsure } = pair(answers);
    await handles.ensure();
    const stop = deletionStop({
      handles,
      userId: "ada",
      current: () => true,
      quitting: () => false,
      exited: () => true,
    });
    await expect(stop.stop()).rejects.toThrow();
    expect(handles.isHeld).toBe(true);
    await stop.resume();
    expect(handles.isHeld).toBe(false);
    expect(upstreamEnsure).toHaveBeenLastCalledWith({ person: true });
    handles.dispose();
  });

  it("refuses a pair that is not this person's, or a window that changed, before anything is asked", async () => {
    const { handles, request } = pair([]);
    await handles.ensure();
    const base = { handles, quitting: () => false, exited: () => true };
    const other = deletionStop({ ...base, userId: "grace", current: () => true });
    await expect(other.stop()).rejects.toThrow("not this person's");
    await other.resume();
    const changed = deletionStop({ ...base, userId: "ada", current: () => false });
    await expect(changed.stop()).rejects.toThrow("not this person's");
    await changed.resume();
    expect(request).not.toHaveBeenCalled();
    handles.dispose();
  });

  it("refuses daemons that do not exit in their time, and never signals one", async () => {
    const { handles } = pair([terminals(), { stopping: true, native: "closed" }]);
    await handles.ensure();
    const kill = vi.spyOn(process, "kill");
    const stop = deletionStop({
      handles,
      userId: "ada",
      current: () => true,
      quitting: () => false,
      exited: () => false,
      departureMs: 250,
    });
    await expect(stop.stop()).rejects.toThrow("did not exit");
    expect(kill).not.toHaveBeenCalled();
    kill.mockRestore();
    handles.dispose();
  });

  it("starts nothing on resume while VibeField quits", async () => {
    const { handles, upstreamEnsure } = pair([new Error("timeout")]);
    await handles.ensure();
    const stop = deletionStop({
      handles,
      userId: "ada",
      current: () => true,
      quitting: () => true,
      exited: () => true,
    });
    await expect(stop.stop()).rejects.toThrow();
    await stop.resume();
    expect(upstreamEnsure).toHaveBeenCalledOnce();
    handles.dispose();
  });
});
