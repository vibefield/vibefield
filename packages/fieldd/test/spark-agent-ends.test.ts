// CP-5c (2026-12-22) — the end of an agent a spark started, on the real floor (run-helper-world.ts): the spark is told
// of it, as CP2-D6 rules (finished, asking, failed, ended), and there and in the spark's crew the agent has the name it
// had while it lived. Its row left the fold before anyone was told of the end, so nobody knew who had started it, the
// spark heard nothing, and its crew kept a run's id for a name.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT, SPARK_KEPT_FILE, type SparkCrewMember } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { HelperWorld, UNNAMED } from "./run-helper-world";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

/** The agents a spark's kept record holds, over every crew. */
function crewOf(on: HelperWorld, spark: string): SparkCrewMember[] {
  const path = join(on.dataDir, ...LAYOUT.SPARK_FILES_DIR, spark, SPARK_KEPT_FILE);
  if (!existsSync(path)) return [];
  const kept = JSON.parse(readFileSync(path, "utf8")) as {
    crews?: { members: SparkCrewMember[] }[];
  };
  return (kept.crews ?? []).flatMap((crew) => crew.members);
}

describe("CP-5c — an agent a spark started", () => {
  it("is told of when it ends, by the name it had, and its crew keeps that name", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    const spark = await on.hatch(win, "Vela");
    const started = await on.until("the agent started", async () => {
      const said = await spark.birth.bridge?.call("agent_spawn", {
        agent: SCRIPTED_ROW.id,
        cwd: on.folder,
        tasks: ["count the stones"],
      });
      return said === undefined || UNNAMED.test(said.text) ? undefined : said;
    });
    expect(started.refused, started.text).toBe(false);
    const agent = (JSON.parse(started.text) as { session: string }).session;
    const born = await on.until("its task in it", () =>
      on.births.find((birth) => birth.typed.some((text) => text.includes("count the stones"))),
    );

    await win.call("terminal.terminate", { sessionId: born.runtimeSessionId });

    const told = await on.until("its end told", () =>
      spark.birth.typed.find((text) => text.includes(" ended")),
    );
    expect(told).toContain(`${SCRIPTED_ROW.label} in work ended`);
    const member = await on.until("its end in the crew", () =>
      crewOf(on, spark.id).find((one) => one.runtimeRunId === agent && one.endedAt !== undefined),
    );
    expect(member.name).toBe(`${SCRIPTED_ROW.label} in work`);
  }, 120_000);
});
