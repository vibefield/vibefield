// CP-5c (2026-12-22) — an adapter's own note on a run (another program it kept out, a brief it could not give, a watcher
// that failed) is heard: fieldd's log has its code, once per code and run. Never its sentence. Some adapters pass on an
// error that quotes the line it failed on, a line of the conversation, or their agent's own words, and the log may hold
// neither (LOG-18).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { HelperWorld } from "./run-helper-world";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

const note = (code: string, message: string) =>
  ({
    type: "adapter:native-event",
    adapter: SCRIPTED_ROW.id,
    nativeType: "watcher.failed",
    diagnostic: { code, message },
  }) as const;

it("an adapter's note is in the log by its code, once for its run, and none of its words are", async () => {
  const on = await HelperWorld.open();
  world = on;
  const win = await on.window();
  const first = await on.spawn(win);
  const second = await on.spawn(win);
  const quoting = `Unexpected token 'p', "please kee"... is not valid JSON`;

  first.birth.tell(note("door-refused", "Another program was refused."));
  first.birth.tell(note("door-refused", "Another program was refused."));
  first.birth.tell(note("OBSERVER_ERROR", quoting));
  // what an adapter did not understand is no note: there is nothing for anyone to do about it
  first.birth.tell({ type: "adapter:native-event", adapter: SCRIPTED_ROW.id, nativeType: "new" });
  second.birth.tell(note("door-refused", "Another program was refused."));

  const said = await on.until("the notes in the log", () => {
    const lines = on.logged("fieldd.agents.adapter_note");
    return lines.some((line) => line.attrs?.["runtimeRunId"] === second.runId) ? lines : undefined;
  });
  expect(said.map(({ level, attrs }) => ({ level, ...attrs }))).toEqual([
    { level: 40, runtimeRunId: first.runId, adapter: SCRIPTED_ROW.id, code: "door-refused" },
    { level: 40, runtimeRunId: first.runId, adapter: SCRIPTED_ROW.id, code: "OBSERVER_ERROR" },
    { level: 40, runtimeRunId: second.runId, adapter: SCRIPTED_ROW.id, code: "door-refused" },
  ]);
  const log = readFileSync(join(on.dataDir, "logs", "system", "fieldd.ndjson"), "utf8");
  expect(log).not.toContain("please kee");
  expect(log).not.toContain("Another program was refused");
}, 120_000);
