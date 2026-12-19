import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IndexDiscoveriesResult } from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { afterAll, describe, expect, it } from "vitest";
import { IndexService } from "../src/agent-index";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import { testRecord } from "./index-record-fixture";

// The roll call's counts (2026-12-19): `IndexService.discoveries` over rosetta's `GET /api/discoveries`. What is under
// test is the projection of rosetta's two counts of 0.1.16, `conversations` and `held`: a count stays a count, "cannot
// say" stays `null`, a daemon before the counts leaves them out, and nothing unreadable ever becomes a number. The
// daemon is a scripted `fetchFn`, like the neighbouring suites.

const PROTOCOL = 30;
const ORIGIN = "http://127.0.0.1:65000";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** rosetta's roll-call row as the wire spells it; `counts` are the columns under test, as written. */
const row = (kind: string, counts: Record<string, unknown> = {}) => ({
  kind,
  data_root: `~/.${kind}`,
  installed: true,
  files: 12,
  sessions: 9,
  bytes: 4096,
  newest_modified_ms: 1_700_000_000_000,
  enabled: false,
  ...counts,
});

/** What the scripted daemon answers each route with. */
interface Script {
  discoveries: unknown[];
}

const service = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vf-discoveries-")));
  dirs.push(dir);
  const logger = createNoopLogger();
  const script: Script = { discoveries: [] };
  const asked: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url,
    );
    asked.push(url.pathname);
    if (url.pathname !== "/api/discoveries") throw new Error(`unexpected ask: ${url.pathname}`);
    return new Response(JSON.stringify({ discoveries: script.discoveries }), {
      status: 200,
      headers: { "x-rosetta-protocol-version": String(PROTOCOL) },
    });
  };
  const health = { phase: "ready", detail: null, pid: 4242, protocolVersion: PROTOCOL };
  const supervisor = {
    health: () => health,
    state: () => ({ ...health, origin: ORIGIN, announce: null }),
  } as unknown as RosettadSupervisor;
  const index = new IndexService({
    supervisor,
    record: testRecord(join(dir, "enrollment.json"), { logger, seeded: true }),
    expectedProtocolVersion: PROTOCOL,
    fetchFn,
    logger,
  });
  return { index, script, asked };
};

describe("index.discoveries — the roll call's counts", () => {
  it("carries how many conversations each agent's folder holds and how many History holds already, as rosetta counted them", async () => {
    const { index, script } = service();
    script.discoveries = [
      row("claude-code", { conversations: 353, held: 312 }),
      // nothing held yet, and an agent with no conversation at all: zero is a count
      row("codex", { conversations: 41, held: 0 }),
      row("pi", { conversations: 0, held: 0 }),
    ];
    const answer = await index.discoveries();
    expect(answer.discoveries.map((d) => [d.kind, d.conversations, d.held])).toEqual([
      ["claude-code", 353, 312],
      ["codex", 41, 0],
      ["pi", 0, 0],
    ]);
    // the door's own contract reads it
    expect(IndexDiscoveriesResult.parse(answer).discoveries[0]).toMatchObject({
      kind: "claude-code",
      dataRoot: "~/.claude-code",
      files: 12,
      conversations: 353,
      held: 312,
    });
  });

  it("keeps 'cannot say' as null, never a zero: an agent whose sessions are rows of a database", async () => {
    const { index, script } = service();
    script.discoveries = [row("opencode", { conversations: null, held: null })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).toMatchObject({ conversations: null, held: null });
  });

  it("a daemon before the counts leaves them out, and the row reads as it always did", async () => {
    const { index, script } = service();
    script.discoveries = [row("claude-code")];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).not.toHaveProperty("conversations");
    expect(only).not.toHaveProperty("held");
    expect(only).toMatchObject({ kind: "claude-code", installed: true, files: 12, bytes: 4096 });
  });

  it.each([
    ["a negative count", -1],
    ["a fraction", 1.5],
    ["a word", "many"],
    ["an object", { count: 3 }],
  ])("reads %s as 'cannot say', never as a number", async (_name, bad) => {
    const { index, script } = service();
    script.discoveries = [row("claude-code", { conversations: bad, held: bad })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).toMatchObject({ conversations: null, held: null });
  });

  it("reads each count on its own: one said beside one that is not", async () => {
    const { index, script } = service();
    script.discoveries = [row("claude-code", { conversations: 7 })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only?.conversations).toBe(7);
    expect(only).not.toHaveProperty("held");
  });
});
