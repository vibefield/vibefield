// CP-5c (2026-12-22) — the end of an agent a spark started, on the real floor (run-helper-world.ts): the spark is told
// of it, as CP2-D6 rules (finished, asking, failed, ended), and there and in the spark's crew the agent has the name it
// had while it lived. Its row left the fold before anyone was told of the end, so nobody knew who had started it, the
// spark heard nothing, and its crew kept a run's id for a name.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT, SPARK_KEPT_FILE, type SparkCrewMember } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { type HelperBirth, HelperWorld, UNNAMED } from "./run-helper-world";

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

/** An agent the spark starts with its tasks: its run, and its birth once the first of them is in it. */
async function started(
  on: HelperWorld,
  spark: { birth: HelperBirth },
  tasks: readonly [string, ...string[]],
): Promise<{ agent: string; born: HelperBirth }> {
  const answer = await on.until("the agent started", async () => {
    const said = await spark.birth.bridge?.call("agent_spawn", {
      agent: SCRIPTED_ROW.id,
      cwd: on.folder,
      tasks: [...tasks],
    });
    return said === undefined || UNNAMED.test(said.text) ? undefined : said;
  });
  expect(answer.refused, answer.text).toBe(false);
  const born = await on.until("its task in it", () =>
    on.births.find((birth) => birth.typed.some((text) => text.includes(tasks[0]))),
  );
  return { agent: (JSON.parse(answer.text) as { session: string }).session, born };
}

/** What the pane born with `interrupts` has written there. */
const noted = (on: HelperWorld, word: "up" | "interrupted") => {
  const path = on.interrupts as string;
  return on.until(`its pane ${word}`, () =>
    existsSync(path) && readFileSync(path, "utf8") === word ? true : undefined,
  );
};

describe("CP-5c — an agent a spark started", () => {
  it("is told of when it ends, by the name it had, and its crew keeps that name", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    const spark = await on.hatch(win, "Vela");
    const { agent, born } = await started(on, spark, ["count the stones"]);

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

  it("leaves words the spark sent it untaken when it ends at work, and the spark is told so, once", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    const spark = await on.hatch(win, "Vela");
    on.turns = "work";
    const { born } = await started(on, spark, ["count the stones", "paint them", "sell them"]);

    await win.call("terminal.terminate", { sessionId: born.runtimeSessionId });

    const told = await on.until("the untaken words told", () => spark.birth.typed[0]);
    expect(told).toBe(
      `VibeField: your words to ${SCRIPTED_ROW.label} in work were not delivered: its session ended before it took them`,
    );
    expect(born.typed).toHaveLength(1);
    // one end is one fact, and one turn of the spark's: no other waits behind it
    const queue = join(on.dataDir, ...LAYOUT.AGENT_INPUTS_DIR, `${spark.runId}.json`);
    await on.until("nothing more for the spark", () => (existsSync(queue) ? undefined : true));
  }, 120_000);

  // The floor ends a session by steps, an interrupt first. An agent's screen lives through that one: its turn stops,
  // and for two seconds it reads idle. That was the spark's word that it had finished, and the queue's to hand it what
  // waited. The floor refuses a paste into a pane it is ending; an agent whose words go to its helper took them.
  it.each(["pane", "helper"] as const)(
    "takes none of the words that waited once its end is asked for, and its end alone is told: words by its %s",
    async (words) => {
      const on = await HelperWorld.open();
      world = on;
      const win = await on.window();
      const spark = await on.hatch(win, "Vela");
      on.words = words;
      on.turns = "work";
      on.interrupts = join(on.root, "interrupts");
      const { agent, born } = await started(on, spark, [
        "count the stones",
        "paint them",
        "sell them",
      ]);
      on.turns = "end";
      await noted(on, "up");

      await win.call("terminal.terminate", { sessionId: born.runtimeSessionId });
      await noted(on, "interrupted");
      born.tell({ type: "turn:completed", lastAssistantMessage: "Interrupted." });
      await on.until("its turn over, while it lives", async () =>
        (await on.row(win, agent))?.status === "idle" ? true : undefined,
      );
      await on.until("its end", async () => ((await on.row(win, agent)) ? undefined : true));

      expect(born.typed.slice(1), "what it was handed while it ended").toEqual([]);
      const queue = join(on.dataDir, ...LAYOUT.AGENT_INPUTS_DIR, `${spark.runId}.json`);
      await on.until("the spark told, and nothing more for it", () =>
        spark.birth.typed.length > 0 && !existsSync(queue) ? true : undefined,
      );
      expect(spark.birth.typed).toEqual([
        `VibeField: your words to ${SCRIPTED_ROW.label} in work were not delivered: its session ended before it took them`,
      ]);
    },
    120_000,
  );

  it.each(["pane", "helper"] as const)(
    "takes none of them either once a Quit ends it: words by its %s",
    async (words) => {
      const on = await HelperWorld.open();
      world = on;
      const spark = await on.hatch(await on.window(), "Vela");
      on.words = words;
      on.turns = "work";
      on.interrupts = join(on.root, "interrupts");
      const { born } = await started(on, spark, ["count the stones", "paint them", "sell them"]);
      on.turns = "end";
      await noted(on, "up");

      const quit = on.quit();
      await noted(on, "interrupted");
      born.tell({ type: "turn:completed", lastAssistantMessage: "Interrupted." });
      await quit;
      expect(born.typed.slice(1), "what it was handed while it ended").toEqual([]);
    },
    120_000,
  );

  it("takes none of them once fieldd's own stop is asked for, which ends its helper: they wait with its conversation", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    const spark = await on.hatch(win, "Vela");
    on.turns = "work";
    const { agent, born } = await started(on, spark, ["count the stones", "paint them"]);
    on.turns = "end";

    await on.askFielddToStop();
    born.tell({ type: "turn:completed", lastAssistantMessage: "Counted." });
    await on.until("its turn over", async () =>
      (await on.row(win, agent))?.status === "idle" ? true : undefined,
    );
    const queue = join(on.dataDir, ...LAYOUT.AGENT_INPUTS_DIR, `${agent}.json`);
    await on.stopFieldd();
    expect(born.typed.slice(1), "what it was handed as fieldd went").toEqual([]);
    expect(readFileSync(queue, "utf8")).toContain("paint them");
  }, 120_000);

  it("is told of in the spark's next session when the spark's own is ending as well: a line in that one would go with it", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    on.interrupts = join(on.root, "interrupts");
    const spark = await on.hatch(win, "Vela");
    await noted(on, "up");
    on.interrupts = undefined;
    on.turns = "work";
    const { born } = await started(on, spark, ["count the stones", "paint them"]);
    on.turns = "end";

    // the spark lives through its interrupt, for two seconds; the agent does not
    await win.call("terminal.terminate", { sessionId: spark.birth.runtimeSessionId });
    await win.call("terminal.terminate", { sessionId: born.runtimeSessionId });
    await on.until("the spark's end", async () =>
      (await on.row(win, spark.runId)) ? undefined : true,
    );

    const woken = await on.wake(win, spark.id);
    const told = await on.until("the untaken words told", () => woken.birth.typed[0]);
    expect(told).toContain(
      `your words to ${SCRIPTED_ROW.label} in work were not delivered: its session ended before it took them`,
    );
  }, 120_000);

  it.each([
    ["the name it had", true, `${SCRIPTED_ROW.label} in work`],
    ["no name, never its id, when its record cannot be read", false, "an agent"],
  ])(
    "has %s in what is told after it is gone: words on their way to it when it ended",
    async (_what, readable, name) => {
      const on = await HelperWorld.open();
      world = on;
      const win = await on.window();
      const spark = await on.hatch(win, "Vela");
      let sent = false;
      let answer: (receipt: { status: "rejected"; reason: string }) => void = () => undefined;
      on.beforeWords = (text) => {
        if (!text.includes("paint them")) return undefined;
        sent = true;
        return new Promise((resolve) => {
          answer = resolve;
        });
      };
      const { agent, born } = await started(on, spark, ["count the stones", "paint them"]);
      await on.until("the second on its way", () => (sent ? true : undefined));

      await win.call("terminal.terminate", { sessionId: born.runtimeSessionId });
      await on.until("its row gone", async () => ((await on.row(win, agent)) ? undefined : true));
      if (!readable) on.stops.push(on.unreadable(agent));
      answer({ status: "rejected", reason: "the session is gone" });

      const told = await on.until("the untaken words told", () =>
        spark.birth.typed.find((text) => text.includes("your words to")),
      );
      expect(told).toContain(
        `your words to ${name} were not delivered: its session ended before it took them`,
      );
    },
    120_000,
  );

  it("has that name too when a restart broke into the sending and it never came back", async () => {
    const on = await HelperWorld.open();
    world = on;
    const win = await on.window();
    const spark = await on.hatch(win, "Vela");
    let sent = false;
    on.beforeWords = (text) => {
      if (!text.includes("paint them")) return undefined;
      sent = true;
      return new Promise(() => undefined);
    };
    await started(on, spark, ["count the stones", "paint them"]);
    await on.until("the second on its way", () => (sent ? true : undefined));

    await on.crashFieldd();
    await on.stopFloor();
    await on.startFloor();
    await on.bootFieldd();
    const woken = await on.wake(await on.window(), spark.id);

    const told = await on.until("the broken sending told", () =>
      woken.birth.typed.find((text) => text.includes("were being sent")),
    );
    expect(told).toContain(
      `VibeField restarted while your words to ${SCRIPTED_ROW.label} in work were being sent`,
    );
  }, 120_000);
});
