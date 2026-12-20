// smoke:godview's agent-session rung (testing/history-project-rungs.ts), its one precondition (2026-12-19): fieldd's
// list must say the agent holds the seeded session before the rung takes its transcript. One ask of the index that
// outlasts its bound says nothing that once, so the rung waits for it, bounded, as the folder rung waits for its own.
// No window is reached here: the staged transcript is not there, so the rung stops at its next check, which it reaches
// only past the precondition.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FielddHandle } from "@vibefield/fieldd-supervisor";
import type { BrowserWindow } from "electron";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { historyGoneSessionRung } from "../src/testing/history-project-rungs";
import type { StagedTypedAgent } from "../src/testing/typed-agent";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
});

const NATIVE = "5f0c2a1e-7b3d-4c11-9a2e-3b6d8e1f4a20";

/** The rung's options over a fieldd whose list answers `says` in turn (the last one again after that). */
function rungOf(says: ReadonlyArray<boolean | undefined | "unlisted">) {
  const person = mkdtempSync(join(tmpdir(), "vf-rung-person-"));
  dirs.push(person);
  let asked = 0;
  const request = vi.fn(async (method: string) => {
    if (method !== "index.sessions") throw new Error(`${method} is not scripted`);
    const said = says[Math.min(asked, says.length - 1)];
    asked += 1;
    if (said === "unlisted") return { rows: [] };
    return {
      rows: [
        {
          sessionId: "s-seeded",
          nativeSessionId: NATIVE,
          rootSessionId: "s-seeded",
          activity: null,
          streamState: "live",
          ...(said === undefined ? {} : { agentSessionExists: said }),
        },
      ],
    };
  });
  const staged = {
    person,
    work: join(person, "work"),
    calls: join(person, "calls.jsonl"),
    history: { kind: "claude-code", nativeSessionId: NATIVE },
  } as unknown as StagedTypedAgent;
  const run = () =>
    historyGoneSessionRung({} as BrowserWindow, {
      handle: { client: { request } } as unknown as FielddHandle,
      staged,
      byProject: { checked: true, name: "work" },
      pressViewKey: () => undefined,
    });
  return { run, asks: () => request.mock.calls.length };
}

describe("the agent-session rung waits for its precondition", () => {
  it("a list that says nothing at first, then that the agent holds the session, passes it", async () => {
    const rung = rungOf([undefined, undefined, true]);
    await expect(rung.run()).rejects.toThrow(/the seeded session's transcript is not at /);
    expect(rung.asks()).toBe(3);
  });

  it("a list that never says so fails within the bound, saying what it read last", async () => {
    vi.useFakeTimers();
    const rung = rungOf([undefined, false]);
    const failed = rung.run().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(31_000);
    const error = (await failed) as Error;
    expect(error.message).toMatch(
      /^before its transcript is taken, fieldd's list says agentSessionExists false of the seeded session, after 30000ms$/,
    );
    expect(rung.asks()).toBeGreaterThan(2);
  });

  it("a session never listed fails as not listed", async () => {
    vi.useFakeTimers();
    const rung = rungOf(["unlisted"]);
    const failed = rung.run().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(((await failed) as Error).message).toBe("the seeded session is not listed");
  });
});
