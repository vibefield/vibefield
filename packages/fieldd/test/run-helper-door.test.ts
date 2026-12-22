// CP-5c (2026-12-22) — who a door is when an agent's tool servers run under a HELPER of its own, on the real floor and
// through the real fieldd (run-helper-world.ts; run-helper-restart.test.ts is the same agent across a restart).
//
// The floor walks a caller up its parents to a root fieldd named, by the kernel's word (OB-3d), and fieldd maps that root
// to the one run it named it for. So the question is EL7's: which programs of the same user can be taken for a spark,
// for WHICH spark, and for how long. What each call was taken for is read where nothing can soften it, its audit line.
import { SERVED_TOOLS } from "@vibefield/contracts/tools";
import { afterEach, describe, expect, it } from "vitest";
import { type HelperBridge, HelperWorld, UNNAMED } from "./run-helper-world";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

const EVERY_ROW = SERVED_TOOLS.map((tool) => tool.name);
const AGENT_ROWS = SERVED_TOOLS.filter((tool) => tool.audience === "agent").map(
  (tool) => tool.name,
);

/** A door is served once its run's record stands, and is asked again at most once a second: wait for it. */
async function named(on: HelperWorld, bridge: HelperBridge | undefined): Promise<HelperBridge> {
  if (bridge === undefined) throw new Error("the birth carried no door");
  await on.until("the door named", async () =>
    UNNAMED.test((await bridge.call("agents_list")).text) ? undefined : true,
  );
  return bridge;
}

/** Who fieldd took each call of `agents_list` for, in order (a door it had not named leaves no line). */
const callers = (on: HelperWorld): string[] =>
  on
    .audit("tools.agents_list")
    .filter((line) => line.phase === "attempt")
    .map((line) => `${line.target.kind}:${line.target.id}`);

describe("CP-5c — a spark whose tool servers run under a helper (the real floor)", () => {
  it("holds its brief and lists every row a spark is served from inside its birth; its calls are answered once its record stands, over the same door", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const vela = await world.hatch(win, "Vela");

    // what the agent was started with: the brief, the door, and the allowance over it
    expect(vela.birth.briefing.instructions).toContain("You are Vela");
    expect(vela.birth.briefing.allowTools).toEqual(["vibefield/*"]);
    // what its bridge met INSIDE the birth: an agent that lists its tools once, there, holds every one of them
    expect(vela.birth.bridge?.instructions).toContain("VibeField's tools let you");
    expect(vela.birth.inside?.tools).toEqual(EVERY_ROW);
    expect(vela.birth.inside?.call).toEqual({
      refused: true,
      text: expect.stringMatching(UNNAMED),
    });

    const door = await named(world, vela.birth.bridge);
    expect(await door.call("agents_list")).toMatchObject({ refused: false });
    expect(await door.tools()).toEqual(EVERY_ROW);
    expect(new Set(callers(world))).toEqual(new Set([`spark:${vela.id}`]));
  }, 90_000);

  it("two sparks at once and a plain run beside them: a door of each, its own or a shell's below it, is its own run's and never another's", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const vela = await world.hatch(win, "Vela");
    const lyra = await world.hatch(win, "Lyra");
    const plain = await world.spawn(win);
    // a plain run's birth is listed a plain run's rows, never a spark's
    expect(plain.birth.inside?.tools).toEqual(AGENT_ROWS);

    const doors: [HelperBridge, string][] = [];
    for (const [run, who] of [
      [vela, `spark:${vela.id}`],
      [lyra, `spark:${lyra.id}`],
      [plain, `run:${plain.runId}`],
    ] as const) {
      const { helper, bridge, server } = run.birth;
      if (server === undefined) throw new Error("the birth carried no door");
      doors.push([await named(world, bridge), who]);
      doors.push([await named(world, await helper.open(server, { shell: true })), who]);
    }
    // in turn, one door of each run after another's: the names follow the doors, never the order
    const order = [0, 2, 4, 1, 3, 5, 4, 0, 3].map((at) => doors[at] as [HelperBridge, string]);
    const before = callers(world).length;
    for (const [door] of order) await door.call("agents_list");
    expect(callers(world).slice(before)).toEqual(order.map(([, who]) => who));
  }, 120_000);

  it("another program of the same user holds nothing, a child of fieldd's own included, though it dials with the spark's own command", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const vela = await world.hatch(win, "Vela");
    await named(world, vela.birth.bridge);
    const before = callers(world).length;

    if (vela.birth.server === undefined) throw new Error("the birth carried no door");
    const stranger = await world.stranger();
    const door = await stranger.open(vela.birth.server);
    expect(door.instructions).toMatch(/^VibeField has not named this session/);
    expect(await door.tools()).toEqual([]);
    expect(await door.call("agents_list")).toEqual({
      refused: true,
      text: expect.stringMatching(/^forbidden: /),
    });
    // no call of it was taken for anyone's, and the door left its one line, as nobody's
    expect(callers(world)).toHaveLength(before);
    expect(world.audit("tools.door.plain").map((line) => line.attrs?.["caller"])).toContain(
      "outside",
    );
    // and it can be no run's helper: the floor's roots are fieldd's to name, over a paired link of its own
    expect(world.daemon.agents.runForRoot("probe")).toBeUndefined();
  }, 90_000);

  it("a door that outlives its run holds nothing: what a command left behind is asked again at the run's end, and what it opens after is nobody's", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const vela = await world.hatch(win, "Vela");
    const { helper, server, runtimeSessionId } = vela.birth;
    if (server === undefined) throw new Error("the birth carried no door");
    const left = await world.leftBy(helper);
    // below the helper it is the spark's, as every command an agent runs is (TL-D5)
    const kept = await named(world, await left.open(server));
    expect(await kept.call("agents_list")).toMatchObject({ refused: false });

    await win.call("terminal.terminate", { sessionId: runtimeSessionId });
    await world.until("the helper ending with its run", () => (helper.alive() ? undefined : true));
    expect(left.alive(), "the process it left behind lives on").toBe(true);
    const before = callers(world).length;
    expect(await kept.call("agents_list")).toEqual({
      refused: true,
      text: expect.stringMatching(UNNAMED),
    });
    expect(await kept.tools()).toEqual([]);
    const after = await left.open(server);
    expect(await after.tools()).toEqual([]);
    expect(await after.call("agents_list")).toMatchObject({ refused: true });
    expect(callers(world)).toHaveLength(before);
    // the floor holds no root of the ended run: the helper's pid is free to say so
    expect(await world.rootRefusal(helper.pid)).toBe("pid-unreadable");
  }, 90_000);

  it("a helper that dies takes its doors with it; Stop, then Wake, gives the spark a helper and its tools again", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const vela = await world.hatch(win, "Vela");
    await named(world, vela.birth.bridge);

    await vela.birth.helper.stop("SIGKILL");
    // nothing else is told that it died, so the run stands, holding nothing, until a person stops it
    expect((await world.row(win, vela.runId))?.continuation?.exited).not.toBe(true);
    await win.call("terminal.terminate", { sessionId: vela.birth.runtimeSessionId });
    const { runId } = vela;
    await world.until("the run ended", () => (world?.record(runId).exited ? true : undefined));

    const woken = await world.wake(win, vela.id);
    expect(woken.id).toBe(vela.id);
    expect(woken.runId).not.toBe(vela.runId);
    expect(woken.birth.resume).toBe(vela.birth.sessionId);
    expect(woken.birth.helper.pid).not.toBe(vela.birth.helper.pid);
    expect(woken.birth.inside?.tools).toEqual(EVERY_ROW);
    const door = await named(world, woken.birth.bridge);
    expect(await door.call("agents_list")).toMatchObject({ refused: false });
    expect(callers(world).at(-1)).toBe(`spark:${vela.id}`);
  }, 120_000);
});
