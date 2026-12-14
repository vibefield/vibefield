import { channel } from "node:diagnostics_channel";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processStartedAt } from "@vibefield/puppeteer-runtime/spawn-through";
import { afterEach, describe, expect, it } from "vitest";
import { agentEnvironment } from "../src/agent-host";
import { processStartedAtUnder, readProcesses } from "../src/agent-typed-run";

// EL7: both placement and adoption use the kit's table reader. Its child
// must receive the agent environment. Its dates must match the kit's
// independent single-pid query so a stale pid never proves ownership.

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

/** Set a variable of this process for one row, and put it back after. */
function plant(name: string, value: string): void {
  const previous = process.env[name];
  process.env[name] = value;
  cleanup.push(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

const LSTART = "Tue Nov 18 06:00:00 2026";
const PID = 424242;

/** The Windows reader deliberately bypasses PATH. Observe the real launch
 * through Node's diagnostics, retaining environment names only. */
function recordWindowsQuery(): string[] {
  const launches = channel("tracing:child_process.spawn:start");
  const expected = join(
    process.env["SystemRoot"] ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const seen: string[] = [];
  function record(event: unknown) {
    const { options } = event as { options: { file: string; envPairs: string[] } };
    if (options.file === expected) {
      for (const pair of options.envPairs)
        seen.push(pair.slice(0, pair.indexOf("=")).toUpperCase());
    }
  }
  launches.subscribe(record);
  cleanup.push(() => launches.unsubscribe(record));
  return seen;
}

/** A recording `ps`, first on a PATH the row owns. It writes the NAMES in its environment (never a value), one file
 * per process, and answers the two shapes the kit asks (the whole table, and one pid's start) from ONE start, so
 * both readings read the same text. Any other shape exits 1, as `ps` does for a pid that is gone. */
function stubPs(): { calls: string } {
  const root = mkdtempSync(join(tmpdir(), "vf-537ps-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const calls = join(root, "calls");
  mkdirSync(calls);
  writeFileSync(
    join(root, "ps"),
    [
      "#!/bin/sh",
      `env | awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/ { print $1 }' > '${calls}'/$$`,
      'case "$*" in',
      `  "-A -o pid= -o ppid= -o lstart=") printf '%7d %7d %s\\n' 1 0 '${LSTART}' ${PID} 1 '${LSTART}' ;;`,
      `  "-o lstart= -p ${PID}") printf '%s\\n' '${LSTART}' ;;`,
      "  *) exit 1 ;;",
      "esac",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  plant("PATH", `${root}:${process.env["PATH"] ?? ""}`);
  return { calls };
}

const names = (calls: string): string[] =>
  readdirSync(calls).flatMap((file) =>
    readFileSync(join(calls, file), "utf8")
      .split("\n")
      .filter((name) => name !== ""),
  );

describe("the process table fieldd reads (item 537, EL7)", () => {
  it("runs the process query under the agents' allow-list (item 537, EL7)", async () => {
    const probe = process.platform === "win32" ? recordWindowsQuery() : stubPs();
    plant("FIELDD_537_SENTINEL", "1");
    plant("VF_537_UNLISTED", "1");
    // the snapshot the runtime is handed: taken here as the composition takes it, after the PATH above
    const environment = agentEnvironment();
    const table = await readProcesses(environment);
    if (process.platform === "win32") {
      const row = table?.get(process.pid);
      expect(row).toMatchObject({ pid: process.pid, parentPid: process.ppid });
      expect(row?.startedAt).toMatch(/Z$/);
    } else {
      expect(table?.get(PID)?.startedAt).toBe(new Date(Date.parse(LSTART)).toISOString());
    }
    const seen = Array.isArray(probe) ? probe : names(probe.calls);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((n) => n.startsWith("FIELD_") || n.startsWith("FIELDD_"))).toEqual([]);
    expect(seen).not.toContain("VF_537_UNLISTED");
    expect(seen).toEqual(expect.arrayContaining(["PATH", "HOME"]));
  });

  it("reads the same start time as the kit's processStartedAt for a live pid (item 537, parity)", async () => {
    if (process.platform !== "win32") stubPs();
    const pid = process.platform === "win32" ? process.pid : PID;
    const kit = await processStartedAt(pid);
    if (process.platform === "win32") {
      expect(kit).toBeDefined();
      expect(new Date(kit!).toISOString()).toBe(kit);
    } else {
      expect(kit).toBe(new Date(Date.parse(LSTART)).toISOString());
    }
    const table = await readProcesses(agentEnvironment());
    expect(table?.get(pid)?.startedAt).toBe(kit);
    // …and the one-pid read the gateway's adoption asks, which is that lookup
    expect(await processStartedAtUnder(agentEnvironment(), pid)).toBe(kit);
  });

  it("reports a missing pid consistently in all three readers", async () => {
    if (process.platform !== "win32") stubPs();
    const absent = process.platform === "win32" ? 0x7fffffff : PID + 1;
    const table = await readProcesses(agentEnvironment());
    expect(table).toBeDefined();
    expect(table?.get(absent)).toBeUndefined();
    expect(await processStartedAt(absent)).toBeUndefined();
    expect(await processStartedAtUnder(agentEnvironment(), absent)).toBeUndefined();
  });
});
