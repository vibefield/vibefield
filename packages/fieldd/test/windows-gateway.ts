import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readRendezvous } from "@vibefield/puppeteer-runtime/spawn-through";
import { expect } from "vitest";
import { TYPED_COMMAND } from "./agent-gateway-fixture";
import {
  FLOOR_WAIT_MS,
  type Floor,
  openPane,
  type Pane,
  poll,
  typedRow,
  type as typeLine,
} from "./agent-gateway-floor";

export async function expectNoLaunchers(box: Floor): Promise<void> {
  expect(box.daemon.agentGateway?.state()).toEqual({
    home: box.home,
    listening: false,
    names: [],
    launcher: {
      reason: "the launchers are POSIX only: the shim execs in place, which win32 cannot",
    },
  });
  expect(box.daemon.agentGateway?.launchers().size).toBe(0);
  expect(box.daemon.agentGateway?.shellIntegration("cmd.exe")).toBeUndefined();
  expect(await readRendezvous(box.home)).toBeUndefined();
  expect(existsSync(box.home)).toBe(false);
}

/** A real ConPTY shell must run the person's own command unchanged. Its
 * output witnesses both the invocation and the absence of injected settings. */
export async function windowsCommand(box: Floor, name = TYPED_COMMAND): Promise<Pane> {
  await expectNoLaunchers(box);
  const result = join(box.work, `${name}.result`);
  writeFileSync(
    join(box.work, `${name}.cmd`),
    ["@echo off", "if defined PUPPETEER_SHIM_DIR (echo injected) else (echo direct)", ""].join(
      "\r\n",
    ),
  );
  const pane = await openPane(box, { path: false });
  await typeLine(box, pane, `${name}.cmd > ${name}.result`);
  const output = await poll(
    () => (existsSync(result) ? readFileSync(result, "utf8").trim() || undefined : undefined),
    FLOOR_WAIT_MS,
    "the shell running its own command",
  );
  expect(output).toBe("direct");
  expect(typedRow(box, pane)).toBeUndefined();
  await expectNoLaunchers(box);
  return pane;
}
