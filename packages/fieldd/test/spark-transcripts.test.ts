import { createHmac } from "node:crypto";
import fs, {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  canonicalJson,
  RECORD_STORES,
  SPARK_KEPT_FORMAT,
  SPARK_TRANSCRIPT,
  SPARK_TRANSCRIPT_FORMAT,
  SPARK_TRANSCRIPT_SERVICE,
  type SparkKeptRecord,
  sparkTranscriptLineOf,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { createAgentRuntime } from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RpcCallError } from "../src/native-link";
import { RecordSigner, UNREADABLE_WORDS } from "../src/signed-record";
import {
  pastedWords,
  SparkTranscriptRecorder,
  SparkTranscripts,
  type TranscriptAgent,
  type TranscriptPreview,
} from "../src/spark-transcripts";
import { SparkCrews } from "../src/tool-plane/crews";
import {
  expectPrivatePath,
  exposeFile,
  privateTempDir,
  restrictDirectory,
  restrictFileRead,
} from "./native-fs";
import { sparksHomeIn } from "./sparks-home";

// TH-1 (step0-th.md §4.1, §4.2; TH0-Q1 = O1) — the spark's transcript, kept: one JSONL file per run in the spark's own
// folder (item 159's, LAYOUT.SPARK_FILES_DIR), 0600 in 0700, each line MAC'd by the folder's one key over
// {spark, run, line}, so a line an edit touched, or one copied from another run or spark, is dropped and counted, never
// served; a file the disk will not hand over is never written over (item 172's rule). The recorder writes it from a
// spark's own run's events and from VibeField's own facts. The ticket and the worker that serves it are
// spark-transcript-ticket.test.ts's; the say's line is compose-say's.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      chmodSync(dir, 0o700);
    } catch {
      // gone already
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

type Logged = { event: string; attrs: LogFields | undefined };
function capture(events: Logged[]): Logger {
  const logger: Logger = {
    child: () => logger,
    trace: () => undefined,
    debug: () => undefined,
    info: (event, _m, attrs) => void events.push({ event, attrs }),
    warn: (event, _m, attrs) => void events.push({ event, attrs }),
    error: (event, _m, _e, attrs) => void events.push({ event, attrs }),
    fatal: () => undefined,
    isLevelEnabled: () => true,
  };
  return logger;
}

const VELA = "sp-vela00000000";
const KIWI = "sp-kiwi00000000";
const RUN = "run-vela-1";
const AT = "2026-11-05T04:00:00.000Z";

function harness() {
  const root = privateTempDir(join(tmpdir(), "vf-transcripts-"));
  dirs.push(root);
  const dir = join(root, "spark-files");
  const keyPath = join(root, "spark-files.key");
  const events: Logged[] = [];
  let clock = Date.parse(AT);
  const open = () =>
    new SparkTranscripts({
      home: sparksHomeIn(root),
      keyPath,
      logger: capture(events),
      now: () => {
        clock += 1000;
        return new Date(clock);
      },
    });
  const file = (spark: string, run: string) => join(dir, spark, `${run}.jsonl`);
  /** That the store kept a run's file: asserted before the row reads or touches it, so a store that kept nothing
   * fails the row by this assertion, never by the row's own fs call. */
  const kept = (spark: string, run: string) =>
    expect(existsSync(file(spark, run)), `${run}'s file is kept in ${spark}'s folder`).toBe(true);
  const raw = (spark: string, run: string) => {
    kept(spark, run);
    return readFileSync(file(spark, run), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  };
  return { root, dir, keyPath, events, open, file, kept, raw };
}

/** What a call answered, or what it threw as a door would answer it: an RpcCallError's kind, retryability, words and
 * details. */
function answerOf(call: () => unknown): unknown {
  try {
    return { answered: call() };
  } catch (error) {
    return error instanceof RpcCallError
      ? {
          kind: error.kind,
          retryable: error.retryable,
          message: error.message,
          details: error.details,
        }
      : { threw: String(error) };
  }
}

/** Item 172's refusal, the transcript store's: UNAVAILABLE {spark-transcripts, records-unreadable}, in DESIGN.md §8's
 * words, retryable (the store reads at each ask). Read when a row asks, never at the file's load. */
const unreadable = () => ({
  kind: "UNAVAILABLE",
  retryable: true,
  message: UNREADABLE_WORDS.transcripts,
  details: { service: SPARK_TRANSCRIPT_SERVICE.SERVICE, state: RECORD_STORES.STATE_UNREADABLE },
});

/** Item 227 — a run through puppeteer's OWN runtime: the binding names its observation level, and `send` hands the
 * runtime what an adapter publishes. What `agent.on` then hears is the runtime's own gate (the transcript's copy of a
 * message is withheld from a run whose hooks are live), never this file's model of it. */
async function liveRun(first: "native-hooks" | "native-log") {
  let level: string = first;
  const root = privateTempDir(join(tmpdir(), "vf-transcript-run-"));
  dirs.push(root);
  const adapter = new Set<(candidate: unknown) => void>();
  const runtime = createAgentRuntime({
    host: {
      spawnTerminal: async () => {
        throw new Error("this binding spawns nothing");
      },
      automateTerminal: async () => ({ accepted: true }),
    },
    defaultCwd: root,
    providers: [
      {
        descriptor: { id: "live", label: "Live" },
        createSession: async () => ({
          sessionId: "native-vela",
          runtimeSessionId: "pty-vela",
          observationLevel: () => level,
          events: {
            onCandidate: (listener: (candidate: unknown) => void) => {
              adapter.add(listener);
              return () => adapter.delete(listener);
            },
          },
          services: { prompt: { submit: async () => ({ status: "confirmed" }) } },
          dispose: async () => undefined,
        }),
      },
    ],
  } as unknown as Parameters<typeof createAgentRuntime>[0]);
  const created = await runtime.createSession({ agent: "live", cwd: root });
  if ("error" in created) throw new Error(`the run was refused: ${JSON.stringify(created)}`);
  const agent = runtime.agent(created.terminalSessionId) as unknown as TranscriptAgent;
  const send = (source: string, event: { type: string } & Record<string, unknown>) => {
    for (const listener of adapter)
      listener({
        type: event.type,
        sessionId: "native-vela",
        timestamp: AT,
        monotonicTime: performance.now(),
        source,
        confidence: "authoritative",
        event,
      });
  };
  return {
    agent,
    send,
    /** the level a run moves to at its first hook */
    hooked: () => {
      level = "native-hooks";
    },
    dispose: () => runtime.dispose(),
  };
}

/** A run as puppeteer's Agent hands it to the recorder: its `.on` surface, and its monitor's evidence. */
function fakeAgent(lastEvidenceAt?: string) {
  const listeners = new Map<string, Set<(envelope: unknown) => void>>();
  let sequence = 0;
  const agent = {
    on: (selector: string, listener: (envelope: unknown) => void) => {
      const set = listeners.get(selector) ?? new Set();
      set.add(listener);
      listeners.set(selector, set);
      return () => set.delete(listener);
    },
    monitor: { freshness: lastEvidenceAt === undefined ? {} : { lastEvidenceAt } },
  } as unknown as TranscriptAgent;
  const emit = (
    type: string,
    event: Record<string, unknown>,
    envelope: Record<string, unknown> = {},
  ) => {
    const env = {
      type,
      category: type.split(":")[0],
      sequence: ++sequence,
      sessionId: "pty-vela",
      timestamp: AT,
      monotonicTime: sequence,
      source: "hook",
      confidence: "high",
      event: { type, ...event },
      ...envelope,
    };
    for (const selector of ["*", `${type.split(":")[0]}:*`, type])
      for (const listener of listeners.get(selector) ?? []) listener(env);
  };
  return { agent, emit };
}

describe("the spark's transcript, kept (TH-1)", () => {
  it("appends each line in the spark's own folder, 0600 in 0700, its seq the next, MAC'd over {spark, run, line}", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    store.append(VELA, RUN, { kind: "you", via: "terminal", text: "run the tests" });
    const lines = h.raw(VELA, RUN);
    expect(lines.map((line) => [line["seq"], line["kind"], line["v"]])).toEqual([
      [1, "run", SPARK_TRANSCRIPT_FORMAT],
      [2, "you", SPARK_TRANSCRIPT_FORMAT],
    ]);
    // every line is one of the contract's, read as the window reads it
    for (const line of lines) expect(sparkTranscriptLineOf(line)).toBeDefined();
    // the MAC is the folder's one signer's, over the spark, the run and the line without its own mac
    const signer = new RecordSigner({ keyPath: h.keyPath });
    for (const { mac, ...line } of lines)
      expect(signer.verifies({ spark: VELA, run: RUN, line }, String(mac))).toBe(true);
    expectPrivatePath(h.file(VELA, RUN), 0o600);
    expectPrivatePath(join(h.dir, VELA), 0o700);
    // the key a worker of fieldd's own verifies with, handed on its pipe (EL7)
    const [first] = lines;
    expect(first, "the run's first line").toBeDefined();
    const { mac, ...unsigned } = first ?? {};
    expect(
      createHmac("sha256", store.secret())
        .update(canonicalJson({ spark: VELA, run: RUN, line: unsigned }))
        .digest("hex"),
    ).toBe(mac);
  });

  it("reads back the lines that verify, in order; one an edit touched, one copied from another run or spark, and a replayed seq are dropped and counted, never served", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    store.append(VELA, RUN, { kind: "reply", messageId: "m-1", text: "On it." });
    store.append(VELA, RUN, { kind: "turn", edge: "end" });
    store.append(KIWI, "run-kiwi-1", { kind: "run", runtimeRunId: "run-kiwi-1", fresh: true });
    store.append(KIWI, "run-kiwi-1", { kind: "reply", messageId: "m-9", text: "Kiwi's words" });
    h.kept(VELA, RUN);
    h.kept(KIWI, "run-kiwi-1");
    const text = readFileSync(h.file(VELA, RUN), "utf8").split("\n");
    const kiwis = readFileSync(h.file(KIWI, "run-kiwi-1"), "utf8").split("\n");
    // an edit: the reply's words changed, its MAC kept
    const edited = text[1]?.replace("On it.", "Done, all green.");
    // a line copied in from Kiwi's run, and the first line again
    writeFileSync(h.file(VELA, RUN), [text[0], edited, text[2], kiwis[1], text[0], ""].join("\n"), {
      mode: 0o600,
    });
    const read = store.read(VELA, RUN);
    expect(read, "the run's file, read").toHaveProperty("lines");
    const held = "lines" in read ? read : { lines: [], dropped: 0 };
    expect(held.lines.map((line) => [line.seq, line.kind])).toEqual([
      [1, "run"],
      [3, "turn"],
    ]);
    expect(held.dropped).toBe(3);
  });

  it("continues a run's seq across a restart, reading the file first, and never skips a number", () => {
    const h = harness();
    h.open().append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: false });
    h.open().append(VELA, RUN, { kind: "turn", edge: "start" });
    h.open().append(VELA, RUN, { kind: "turn", edge: "end" });
    expect(h.raw(VELA, RUN).map((line) => line["seq"])).toEqual([1, 2, 3]);
  });

  // 2026-12-16: the next line was glued to what a crash left of the one before, and both were lost
  it("starts the next line on a line of its own after a piece a crash left, and loses no line but that one", () => {
    const h = harness();
    const path = h.file(VELA, RUN);
    const first = h.open();
    first.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    const whole = readFileSync(path).length;
    first.append(VELA, RUN, { kind: "turn", edge: "start" });
    truncateSync(path, whole + 25);
    const next = h.open();
    expect(next.append(VELA, RUN, { kind: "turn", edge: "end" })?.seq).toBe(2);
    expect(next.append(VELA, RUN, { kind: "reply", messageId: "m-1", text: "On it." })?.seq).toBe(
      3,
    );
    expect(next.read(VELA, RUN)).toMatchObject({
      dropped: 1,
      lines: [{ kind: "run" }, { kind: "turn", edge: "end" }, { kind: "reply" }],
    });
    // a line whole but for its newline is a line: nothing of it is dropped, and its seq is taken
    truncateSync(path, readFileSync(path).length - 1);
    expect(h.open().append(VELA, RUN, { kind: "turn", edge: "start" })?.seq).toBe(4);
    expect(h.open().read(VELA, RUN)).toMatchObject({ dropped: 1, lines: { length: 4 } });
  });

  it("does the same after a write of its own the disk took a piece of", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    const real = fs.appendFileSync;
    const full = vi.spyOn(fs, "appendFileSync").mockImplementationOnce(((
      path: string,
      text: string,
      options: object,
    ) => {
      real(path, text.slice(0, 20), options);
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    }) as typeof fs.appendFileSync);
    try {
      syncBuiltinESMExports();
      expect(store.append(VELA, RUN, { kind: "turn", edge: "start" })).toBeUndefined();
      expect(store.append(VELA, RUN, { kind: "turn", edge: "end" })?.seq).toBe(2);
    } finally {
      full.mockRestore();
      syncBuiltinESMExports();
    }
    expect(store.read(VELA, RUN)).toMatchObject({
      dropped: 1,
      lines: [{ kind: "run" }, { kind: "turn", edge: "end" }],
    });
  });

  it("lists a run whose very first line was cut, by the first line after it", () => {
    const h = harness();
    h.open().append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    truncateSync(h.file(VELA, RUN), 30);
    const next = h.open();
    expect(next.runs(VELA)).toEqual({ runs: [] });
    expect(next.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: false })?.seq).toBe(1);
    expect(next.runs(VELA).runs.map((run) => [run.runtimeRunId, run.fresh])).toEqual([
      [RUN, false],
    ]);
  });

  it("lists a spark's runs oldest first, each by its run line: its id, when it began, and whether it began a conversation", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, "run-vela-2", { kind: "run", runtimeRunId: "run-vela-2", fresh: false });
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    h.kept(VELA, "run-vela-2");
    h.kept(VELA, RUN);
    // the first written began later: its run line says when
    const runs = store.runs(VELA);
    expect(runs.runs.map((run) => [run.runtimeRunId, run.fresh])).toEqual([
      ["run-vela-2", false],
      [RUN, true],
    ]);
    expect((runs.runs[0]?.startedAt ?? "") < (runs.runs[1]?.startedAt ?? "")).toBe(true);
    // a spark with no folder has no runs, and that is no failure
    expect(store.runs(KIWI)).toEqual({ runs: [] });
  });

  it("never writes over a run's file the disk will not hand over, and refuses a file or a folder it cannot read in fieldd's words, never with an empty list (item 172's rule)", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    h.kept(VELA, RUN);
    // a run's file the disk will not hand over (EACCES, every try): a fresh store must not begin its seq again over it
    const restoreFile = restrictFileRead(h.file(VELA, RUN));
    try {
      expect(
        h.open().append(VELA, RUN, { kind: "turn", edge: "start" }),
        "a line written over a file the store could not read",
      ).toBeUndefined();
      expect(
        h.events.map((event) => event.event),
        "the store says it could not read the run's file",
      ).toContain("fieldd.transcripts.unreadable");
      // the door's listing: item 172's refusal, the store's own, in fieldd's words
      expect(answerOf(() => h.open().runs(VELA))).toEqual(unreadable());
    } finally {
      restoreFile();
    }
    // a folder the disk refuses: the same refusal, never an empty list
    const restoreDir = restrictDirectory(join(h.dir, VELA), 0o000);
    try {
      expect(answerOf(() => h.open().runs(VELA))).toEqual(unreadable());
    } finally {
      restoreDir();
    }
    expect(h.raw(VELA, RUN)).toHaveLength(1);
    // fieldd's words are DESIGN.md's (§9 "What VibeField keeps", and §8 "Chat's thread"), quoted whole
    const design = readFileSync(join(import.meta.dirname, "../../../DESIGN.md"), "utf8");
    expect(design.replace(/\s+/g, " ")).toContain(`"${UNREADABLE_WORDS.transcripts}"`);
  });

  it("sets aside what is not a record (a folder where a run's file is), and keeps a run a newer VibeField wrote in for it, never written to (item 172's rule)", () => {
    const h = harness();
    const store = h.open();
    // a folder where a run's file is: set aside beside itself, said, and the run begins its file anew
    mkdirSync(join(h.dir, VELA, "run-vela-dir.jsonl"), { recursive: true, mode: 0o700 });
    expect(
      store.append(VELA, "run-vela-dir", { kind: "run", runtimeRunId: "run-vela-dir", fresh: true })
        ?.seq,
      "the run's first line, written anew",
    ).toBe(1);
    expect(
      readdirSync(join(h.dir, VELA)).filter((name) =>
        name.startsWith("run-vela-dir.jsonl.unreadable-"),
      ),
      "the folder, set aside beside itself",
    ).toHaveLength(1);
    // a run whose file holds a line a newer VibeField wrote: kept for it, never written to, said once
    const line = {
      v: SPARK_TRANSCRIPT_FORMAT + 1,
      seq: 1,
      kind: "run",
      at: AT,
      runtimeRunId: RUN,
      fresh: true,
    };
    const mac = new RecordSigner({ keyPath: h.keyPath }).sign({ spark: VELA, run: RUN, line });
    writeFileSync(h.file(VELA, RUN), `${JSON.stringify({ ...line, mac })}\n`, { mode: 0o600 });
    const fresh = h.open();
    expect(
      fresh.append(VELA, RUN, { kind: "turn", edge: "start" }),
      "a line written to a newer VibeField's run",
    ).toBeUndefined();
    expect(fresh.append(VELA, RUN, { kind: "turn", edge: "end" }), "nor the next").toBeUndefined();
    expect(
      h.events.filter((event) => event.event === "fieldd.records.newer"),
      "said once",
    ).toHaveLength(1);
    expect(h.raw(VELA, RUN)).toHaveLength(1);
    // never served: its format is not this build's
    expect(fresh.read(VELA, RUN)).toEqual({ lines: [], dropped: 0 });
  });

  it("sets a run's file other users could read aside, never served; the run's next line begins its file again", () => {
    const h = harness();
    const store = h.open();
    store.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
    h.kept(VELA, RUN);
    exposeFile(h.file(VELA, RUN));
    const fresh = h.open();
    expect(fresh.read(VELA, RUN)).toEqual({ absent: true });
    expect(h.events.some((event) => event.event === "fieldd.transcripts.set_aside")).toBe(true);
    expect(fresh.runs(VELA)).toEqual({ runs: [] });
    // the next line begins again at 1, 0600, and the run is listed by it as a continuation
    expect(fresh.append(VELA, RUN, { kind: "turn", edge: "start" })?.seq).toBe(1);
    expectPrivatePath(h.file(VELA, RUN), 0o600);
    const runs = fresh.runs(VELA);
    expect("runs" in runs && runs.runs.map((run) => [run.runtimeRunId, run.fresh])).toEqual([
      [RUN, false],
    ]);
  });

  it("keeps a run only under an id it can name a file by, and a spark only by its id (EL7)", () => {
    const h = harness();
    const store = h.open();
    expect(store.append(VELA, "../escape", { kind: "turn", edge: "start" })).toBeUndefined();
    expect(store.append("not-a-spark", RUN, { kind: "turn", edge: "start" })).toBeUndefined();
    expect(() => statSync(join(h.root, "escape.jsonl"))).toThrow();
  });
});

// HR-V5b (vct-8, 2026-11-28; S18 as amended, settle-4 AFTER vf-doors.1 row 1) — a reply as it streams, handed to the
// transcript worker as frames: the text so far at a floor of PARTIAL_FLOOR_MS, the trailing edge always sent, a
// message's final text at once and marked `final`, its turn's start and its place among the turn's messages, never
// past PARTIAL_MAX_CHARS; a turn's end, a new turn and the run's end send `partial-clear`. The file is the same, line
// for line, with the frames handed on or not.
describe("the recorder's streamed reply (HR-V5b, S18)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const stream = (withPreviews: boolean, runtimeRunId: string) => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const frames: TranscriptPreview[] = [];
    if (withPreviews) recorder.previews((frame) => frames.push(frame));
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId, begun: "spawn" });
    return { h, recorder, frames, run };
  };
  const words = (raw: Record<string, unknown>[]) =>
    raw.map(({ mac: _mac, at: _at, ...line }) => line);

  it("sends the text so far at the floor, the trailing edge, the final at once and marked; the turn's end clears it; the file is unchanged", () => {
    vi.useFakeTimers({ now: Date.parse(AT) });
    const plays = (w: ReturnType<typeof stream>) => {
      w.run.emit("turn:started", { turnId: "t-1" }, { timestamp: "2026-11-05T04:00:01.000Z" });
      w.run.emit("conversation:assistant-message", { messageId: "m-1", text: "The", final: false });
      w.run.emit("conversation:assistant-message", {
        messageId: "m-1",
        text: "The badge",
        final: false,
      });
      w.run.emit("conversation:assistant-message", {
        messageId: "m-1",
        text: "The badge took",
        final: false,
      });
      vi.advanceTimersByTime(SPARK_TRANSCRIPT.PARTIAL_FLOOR_MS);
      w.run.emit("conversation:assistant-message", {
        messageId: "m-1",
        text: "The badge took its ink.",
        final: true,
      });
      // the second message, right after the final: held by the floor, sent at its trailing edge
      w.run.emit("conversation:assistant-message", {
        messageId: "m-2",
        text: "Next",
        final: false,
      });
      vi.advanceTimersByTime(SPARK_TRANSCRIPT.PARTIAL_FLOOR_MS);
      // a third held back when the turn ends is dropped: the turn's end clears the stream
      w.run.emit("conversation:assistant-message", {
        messageId: "m-2",
        text: "Next one",
        final: false,
      });
      w.run.emit("turn:completed", { turnId: "t-1" });
    };
    const on = stream(true, RUN);
    plays(on);
    const sent = on.frames.map((frame) =>
      frame.t === "partial"
        ? [frame.message, frame.index, frame.text, frame.final === true, frame.turn, frame.turnAt]
        : [frame.t],
    );
    expect(sent).toEqual([
      // the first at once; the second held back by the floor and replaced by the third, sent at its trailing edge
      ["m-1", 0, "The", false, "t-1", "2026-11-05T04:00:01.000Z"],
      ["m-1", 0, "The badge took", false, "t-1", "2026-11-05T04:00:01.000Z"],
      // the final at once, marked
      ["m-1", 0, "The badge took its ink.", true, "t-1", "2026-11-05T04:00:01.000Z"],
      // the turn's second distinct message
      ["m-2", 1, "Next", false, "t-1", "2026-11-05T04:00:01.000Z"],
      // the turn's end
      ["partial-clear"],
    ]);
    expect(on.frames.every((frame) => frame.spark === VELA && frame.run === RUN)).toBe(true);
    // the file, line for line, as without the frames
    const off = stream(false, RUN);
    plays(off);
    expect(off.frames).toEqual([]);
    expect(words(on.h.raw(VELA, RUN))).toEqual(words(off.h.raw(VELA, RUN)));
  });

  it("never past PARTIAL_MAX_CHARS, never a replay's or a child's message; a new turn and the run's end clear what streams", () => {
    vi.useFakeTimers({ now: Date.parse(AT) });
    const w = stream(true, RUN);
    w.run.emit("turn:started", { turnId: "t-1" });
    w.run.emit("conversation:assistant-message", {
      messageId: "m-big",
      text: "x".repeat(SPARK_TRANSCRIPT.PARTIAL_MAX_CHARS + 1),
      final: false,
    });
    w.run.emit(
      "conversation:assistant-message",
      { messageId: "m-r", text: "old", final: false },
      { replay: true },
    );
    w.run.emit(
      "conversation:assistant-message",
      { messageId: "m-c", text: "child", final: false },
      { agentId: "sub-1" },
    );
    expect(w.frames).toEqual([]);
    w.run.emit("conversation:assistant-message", { messageId: "m-1", text: "Half", final: false });
    // a new turn ends the last one's stream, and its messages count from 0 again
    w.run.emit("turn:started", { turnId: "t-2" });
    vi.advanceTimersByTime(SPARK_TRANSCRIPT.PARTIAL_FLOOR_MS);
    w.run.emit("conversation:assistant-message", { messageId: "m-9", text: "Again", final: false });
    // the run ends while it streams: cleared
    w.recorder.forget(RUN);
    expect(
      w.frames.map((frame) => (frame.t === "partial" ? [frame.message, frame.index] : [frame.t])),
    ).toEqual([["m-1", 0], ["partial-clear"], ["m-9", 0], ["partial-clear"]]);
    // nothing is sent once the run is let go, and a held trailing frame never leaves after a clear
    vi.advanceTimersByTime(1_000);
    expect(w.frames).toHaveLength(4);
  });
});

describe("the recorder (TH-1; a spark's own run's events, and VibeField's own facts)", () => {
  it("writes a birth's run line as a new conversation and a resume's as its continuation; a re-attach writes a gap only on evidence the run moved", () => {
    const h = harness();
    const store = h.open();
    const recorder = new SparkTranscriptRecorder(store);
    recorder.entered({ agent: fakeAgent().agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    recorder.entered({
      agent: fakeAgent().agent,
      spark: VELA,
      runtimeRunId: "run-vela-2",
      begun: "resume",
    });
    expect(h.raw(VELA, RUN).map((line) => [line["kind"], line["fresh"]])).toEqual([["run", true]]);
    expect(h.raw(VELA, "run-vela-2").map((line) => [line["kind"], line["fresh"]])).toEqual([
      ["run", false],
    ]);
    // fieldd restarted: the same run again, its evidence no newer than its last line, so no gap
    const quiet = new SparkTranscriptRecorder(h.open());
    quiet.entered({
      agent: fakeAgent("2026-11-05T03:00:00.000Z").agent,
      spark: VELA,
      runtimeRunId: RUN,
      begun: "reattach",
    });
    expect(h.raw(VELA, RUN).map((line) => line["kind"])).toEqual(["run"]);
    // …and once more, the run having moved while fieldd was away: a gap from the last line it holds
    const moved = new SparkTranscriptRecorder(h.open());
    moved.entered({
      agent: fakeAgent("2026-11-05T05:00:00.000Z").agent,
      spark: VELA,
      runtimeRunId: RUN,
      begun: "reattach",
    });
    const lines = h.raw(VELA, RUN);
    expect(lines.map((line) => line["kind"])).toEqual(["run", "gap"]);
    expect(lines[1]?.["since"]).toBe(lines[0]?.["at"]);
  });

  it("writes the spark's replies whole, its turns' edges and each tool by its kind and detail — never a display-only or unfinished reply, a tool's name or title, a subagent's or a replay's", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("conversation:assistant-message", {
      messageId: "m-0",
      text: "thinking out loud",
      displayOnly: true,
    });
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "Half", final: false });
    run.emit("tool:requested", {
      toolCallId: "c-1",
      tool: "Bash",
      presentation: { kind: "command", title: "Using Bash", detail: "pnpm test" },
    });
    run.emit(
      "tool:requested",
      { toolCallId: "c-2", tool: "Read", presentation: { kind: "file-read", title: "Read" } },
      { agentId: "sub-1" },
    );
    run.emit("conversation:assistant-message", { messageId: "m-x", text: "old" }, { replay: true });
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "Half done, all green." });
    run.emit("turn:completed", { turnId: "t-1" });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => line["kind"])).toEqual(["turn", "tool", "reply", "turn"]);
    expect(lines[0]).toMatchObject({ edge: "start", turn: "t-1" });
    expect(lines[1]).toMatchObject({ toolCallId: "c-1", toolKind: "command", detail: "pnpm test" });
    expect(JSON.stringify(lines[1])).not.toContain("Bash");
    expect(lines[2]).toMatchObject({ messageId: "m-1", text: "Half done, all green." });
    expect(lines[3]).toMatchObject({ edge: "end", turn: "t-1" });
  });

  it("writes a live run's reply from its turn's end when neither copy of the message can be kept: the transcript's withheld at native-hooks, the hook's display-only (item 227)", async () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = await liveRun("native-hooks");
    try {
      recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
      const message = { type: "conversation:assistant-message", text: "Hello there.", final: true };
      run.send("native-hook", { type: "turn:started", turnId: "t-1" });
      run.send("native-hook", { ...message, messageId: "m-1", turnId: "t-1", displayOnly: true });
      run.send("native-hook", {
        type: "turn:completed",
        turnId: "t-1",
        lastAssistantMessage: "Hello there.",
      });
      run.send("native-transcript", {
        ...message,
        messageId: "m-1",
        turnId: "t-file",
        displayOnly: false,
      });
      const lines = h.raw(VELA, RUN).slice(1);
      expect(lines.map((line) => line["kind"])).toEqual(["turn", "reply", "turn"]);
      expect(lines[1]).toMatchObject({ text: "Hello there.", turn: "t-1" });
      expect(lines[1]?.["messageId"]).not.toMatch(/^seq-/);
      expect(lines[2]).toMatchObject({ edge: "end", turn: "t-1" });
    } finally {
      await run.dispose();
    }
  });

  it("writes a run's reply once when its turn's end repeats what it already heard (item 227)", async () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = await liveRun("native-log");
    try {
      recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
      run.send("native-hook", { type: "turn:started", turnId: "t-1" });
      run.send("native-transcript", {
        type: "conversation:assistant-message",
        messageId: "m-1",
        turnId: "t-1",
        text: "Hello there.",
        final: true,
        displayOnly: false,
      });
      run.send("native-hook", {
        type: "turn:completed",
        turnId: "t-1",
        lastAssistantMessage: "Hello there.",
      });
      const lines = h.raw(VELA, RUN).slice(1);
      expect(lines.map((line) => line["kind"])).toEqual(["turn", "reply", "turn"]);
      expect(lines[1]).toMatchObject({ messageId: "m-1", text: "Hello there." });
    } finally {
      await run.dispose();
    }
  });

  it("keeps a turn's last words when a re-attached run's narration was heard first, the run's level moving under it (item 227)", async () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = await liveRun("native-log");
    try {
      recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "reattach" });
      const message = { type: "conversation:assistant-message", final: true, displayOnly: false };
      run.send("native-transcript", { ...message, messageId: "m-1", text: "Let me look." });
      run.hooked();
      run.send("native-transcript", { ...message, messageId: "m-2", text: "The answer." });
      run.send("native-hook", {
        type: "turn:completed",
        turnId: "t-1",
        lastAssistantMessage: "The answer.",
      });
      const lines = h.raw(VELA, RUN).slice(1);
      expect(lines.map((line) => line["kind"])).toEqual(["reply", "reply", "turn"]);
      expect(lines.map((line) => line["text"]).slice(0, 2)).toEqual([
        "Let me look.",
        "The answer.",
      ]);
    } finally {
      await run.dispose();
    }
  });

  it("writes both ends of a turn a Stop hook of the person's held open: the first words are not its last (item 227)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "First words." });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "The real end." });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => line["kind"])).toEqual(["turn", "reply", "turn", "reply", "turn"]);
    expect(lines[3]).toMatchObject({ text: "The real end." });
  });

  it("writes an end with no live start: the turn before it says nothing of this one (item 227)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "One." });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "One." });
    run.emit("turn:completed", { turnId: "t-2", lastAssistantMessage: "Two.\n" });
    const replies = h.raw(VELA, RUN).filter((line) => line["kind"] === "reply");
    expect(replies.map((line) => line["text"])).toEqual(["One.", "Two.\n"]);
  });

  it("adds no second reply for an end whose words equal the reply's, their ends trimmed either way (item 227)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "  Hello there.\n" });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "Hello there." });
    run.emit("turn:started", { turnId: "t-2" });
    run.emit("conversation:assistant-message", { messageId: "m-2", text: "Goodbye." });
    run.emit("turn:completed", { turnId: "t-2", lastAssistantMessage: "\n Goodbye.  " });
    const replies = h.raw(VELA, RUN).filter((line) => line["kind"] === "reply");
    expect(replies.map((line) => line["text"])).toEqual(["  Hello there.\n", "Goodbye."]);
  });

  it("writes the end's words when the reply heard before them was not kept (item 227)", () => {
    const h = harness();
    const store = h.open();
    const recorder = new SparkTranscriptRecorder(store);
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    const refused = vi.spyOn(store, "append").mockReturnValueOnce(undefined);
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "Hello." });
    refused.mockRestore();
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "Hello." });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => line["kind"])).toEqual(["turn", "reply", "turn"]);
    expect(lines[1]?.["messageId"]).toMatch(/^seq-/);
  });

  it("asks each turn for its own reply, even in the last turn's words (item 227)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("conversation:assistant-message", { messageId: "m-1", text: "Done." });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "Done." });
    run.emit("turn:started", { turnId: "t-2" });
    run.emit("turn:completed", { turnId: "t-2", lastAssistantMessage: "Done." });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => line["kind"])).toEqual([
      "turn",
      "reply",
      "turn",
      "turn",
      "reply",
      "turn",
    ]);
    expect(lines[4]).toMatchObject({ text: "Done.", turn: "t-2" });
    expect(lines[4]?.["messageId"]).toMatch(/^seq-/);
  });

  it("writes a turn's end words after the tools it flushed, and none for an end with no words, a failed turn, a subagent's or a replay (item 227)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("tool:requested", {
      toolCallId: "c-1",
      tool: "mcp",
      presentation: { kind: "mcp", title: "Using a tool" },
    });
    run.emit("turn:completed", { turnId: "t-1", lastAssistantMessage: "Done." });
    expect(
      h
        .raw(VELA, RUN)
        .slice(1)
        .map((line) => line["kind"]),
    ).toEqual(["turn", "tool", "reply", "turn"]);
    const after = h.raw(VELA, RUN).length;
    run.emit("turn:started", { turnId: "t-2" });
    run.emit("turn:completed", { turnId: "t-2", lastAssistantMessage: " \n " });
    run.emit("turn:started", { turnId: "t-3" });
    run.emit("turn:completed", { turnId: "t-3" });
    run.emit("turn:started", { turnId: "t-4" });
    run.emit("turn:failed", { turnId: "t-4" });
    run.emit("turn:started", { turnId: "t-5" });
    run.emit("turn:completed", { lastAssistantMessage: "Theirs." }, { agentId: "sub-1" });
    run.emit("turn:completed", { lastAssistantMessage: "Old." }, { replay: true });
    expect(
      h
        .raw(VELA, RUN)
        .slice(after)
        .filter((line) => line["kind"] === "reply"),
    ).toEqual([]);
  });

  it("binds a prompt to the input fieldd pasted, and writes a prompt nothing of fieldd's pasted as yours via the terminal", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    recorder.said(VELA, RUN, {
      text: "carry on with the migration",
      input: "in-1",
      requestId: "say-000000000001",
      state: "queued",
    });
    // the queue pastes it at Vela's next idle, and her turn starts on it: no second line for it
    recorder.expectPrompt(RUN, "carry on with the migration");
    run.emit("turn:started", { turnId: "t-1", prompt: "carry on with the migration" });
    // a prompt typed into her pane in Godview: yours, via the terminal
    run.emit("turn:started", { turnId: "t-2", prompt: "/compact" });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => [line["kind"], line["via"] ?? line["edge"]])).toEqual([
      ["you", "chat"],
      ["turn", "start"],
      ["you", "terminal"],
      ["turn", "start"],
    ]);
    expect(lines[2]).toMatchObject({ text: "/compact" });
  });

  // Spark QA F3 (2026-11-25) — found in real use: Claude Code 2.1.332 hands a long paste to its hooks inside
  // `<pasted_content id="…">`, and an 802-character message from Chat was kept twice, the second time with the tags
  it("a long say the agent hands back inside its own paste wrapper is the say's, and a wrapped paste in the pane is kept as its words", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    const long = `Start three agents in the folder.\n${"Watch them. ".repeat(60)}`;
    recorder.said(VELA, RUN, {
      text: long,
      input: "in-1",
      requestId: "say-000000000009",
      state: "queued",
    });
    recorder.expectPrompt(RUN, long);
    run.emit("turn:started", {
      turnId: "t-1",
      prompt: `\n\n<pasted_content id="d2c1">\n${long}\n</pasted_content id="d2c1">\n`,
    });
    // a long paste a person made in the pane: theirs, via the terminal, as its words
    run.emit("turn:started", {
      turnId: "t-2",
      prompt: '<pasted_content id="a64d">\nline one\nline two\n</pasted_content id="a64d">',
    });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines.map((line) => [line["kind"], line["via"] ?? line["edge"]])).toEqual([
      ["you", "chat"],
      ["turn", "start"],
      ["you", "terminal"],
      ["turn", "start"],
    ]);
    expect(lines[2]).toMatchObject({ text: "line one\nline two" });
  });

  it("pastedWords reads a wrapper that holds the whole prompt, and no other", () => {
    expect(pastedWords("plain words")).toBe("plain words");
    expect(
      pastedWords('\n\n<pasted_content id="d2c1">\nthe words\n</pasted_content id="d2c1">\n'),
    ).toBe("the words");
    expect(pastedWords('<pasted_content id="d2c1">\r\nthe words\r\n</pasted_content>')).toBe(
      "the words",
    );
    // words that hold the tags themselves are read to the LAST close
    const inner = 'a\n</pasted_content id="d2c1">\nb';
    expect(pastedWords(`<pasted_content id="d2c1">\n${inner}\n</pasted_content id="d2c1">`)).toBe(
      inner,
    );
    // a draft before the paste, another id on the close, or words after it: the prompt as it is
    for (const mixed of [
      'a draft\n\n<pasted_content id="a64d">\nthe words\n</pasted_content id="a64d">\n',
      '<pasted_content id="a64d">\nthe words\n</pasted_content id="ffff">',
      '<pasted_content id="a64d">\nthe words\n</pasted_content id="a64d">\nand more',
    ])
      expect(pastedWords(mixed)).toBe(mixed);
  });

  it("writes your words via chat with their input, request id, receipt and chips, then what became of them as the queue told it", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    recorder.entered({ agent: fakeAgent().agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    recorder.said(VELA, RUN, {
      text: "ask Claude Code in vibe-field (session run-his) to rebase",
      input: "in-1",
      requestId: "say-000000000002",
      state: "waking",
      chips: [{ start: 4, length: 42, kind: "session" }],
    });
    recorder.outcome(RUN, "in-1", "delivered");
    recorder.outcome(RUN, "in-2", "uncertain", "restarted");
    const lines = h.raw(VELA, RUN).slice(1);
    expect(lines[0]).toMatchObject({
      kind: "you",
      via: "chat",
      input: "in-1",
      requestId: "say-000000000002",
      state: "waking",
      chips: [{ start: 4, length: 42, kind: "session" }],
    });
    expect(lines.slice(1)).toMatchObject([
      { kind: "outcome", of: "in-1", state: "delivered" },
      { kind: "outcome", of: "in-2", state: "uncertain", reason: "restarted" },
    ]);
    // a run the recorder never entered names no spark: nothing is written for it
    recorder.outcome("run-unknown", "in-3", "delivered");
    expect(h.raw(VELA, RUN)).toHaveLength(4);
  });

  it("writes VibeField's own acts, and marks an MCP tool fieldd served in that turn as ours", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    recorder.act(VELA, RUN, "notify", "the build is green");
    run.emit("turn:started", { turnId: "t-1" });
    run.emit("tool:requested", {
      toolCallId: "c-1",
      tool: "mcp__vibefield__agent_send",
      presentation: { kind: "mcp", title: "mcp__vibefield__agent_send" },
    });
    recorder.served(RUN);
    run.emit("tool:completed", { toolCallId: "c-1", tool: "mcp__vibefield__agent_send" });
    run.emit("tool:requested", {
      toolCallId: "c-2",
      tool: "mcp__github__list_issues",
      presentation: { kind: "mcp", title: "mcp__github__list_issues" },
    });
    run.emit("turn:completed", { turnId: "t-1" });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(
      lines.map((line) => [line["kind"], line["what"] ?? line["toolCallId"] ?? line["edge"]]),
    ).toEqual([
      ["act", "notify"],
      ["turn", "start"],
      ["tool", "c-1"],
      ["tool", "c-2"],
      ["turn", "end"],
    ]);
    expect(lines[2]?.["ours"]).toBe(true);
    expect(lines[3]?.["ours"]).toBeUndefined();
    expect(JSON.stringify(lines)).not.toContain("mcp__");
  });
  it("CP-5c — writes a tool once, by an agent that says only that it started, and by one that says both", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    const command = {
      tool: "command",
      presentation: { kind: "command", title: "Running command" },
    };
    const mcp = { tool: "agents_list", presentation: { kind: "mcp", title: "Using MCP tool" } };
    run.emit("turn:started", { turnId: "t-1" });
    // the start alone, as an app-server's items say it
    run.emit("tool:started", { toolCallId: "c-1", ...command });
    run.emit("tool:completed", { toolCallId: "c-1", ...command });
    run.emit("tool:started", { toolCallId: "c-2", ...mcp });
    recorder.served(RUN);
    run.emit("tool:completed", { toolCallId: "c-2", ...mcp });
    // both words of one call
    run.emit("tool:requested", { toolCallId: "c-3", ...command });
    run.emit("tool:started", { toolCallId: "c-3", ...command });
    run.emit("tool:completed", { toolCallId: "c-3", ...command });
    run.emit("tool:requested", { toolCallId: "c-4", ...mcp });
    run.emit("tool:started", { toolCallId: "c-4", ...mcp });
    run.emit("turn:completed", { turnId: "t-1" });
    // an id used again in a later turn is another call
    run.emit("turn:started", { turnId: "t-2" });
    run.emit("tool:started", { toolCallId: "c-1", ...command });
    run.emit("turn:completed", { turnId: "t-2" });
    const tools = h.raw(VELA, RUN).filter((line) => line["kind"] === "tool");
    expect(tools.map((line) => [line["toolCallId"], line["ours"] ?? false])).toEqual([
      ["c-1", false],
      ["c-2", true],
      ["c-3", false],
      ["c-4", false],
      ["c-1", false],
    ]);
  });

  it("writes a crew's act line, naming its crew, into the run the crew was made in, and again as its words change (SP-1e2; item 180)", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    let record: SparkKeptRecord = { format: SPARK_KEPT_FORMAT, spark: VELA, updatedAt: AT };
    const crews = new SparkCrews({
      store: {
        get: () => record,
        list: () => [record],
        update: (_spark, fn) => {
          record = fn(record);
          return record;
        },
      },
      // daemon.ts's wire, as it is written there
      act: (spark, sparkRun, crew, text) => recorder.act(spark, sparkRun, "crew", text, { crew }),
    });
    const crew = crews.join(VELA, RUN);
    crews.started(VELA, { id: crew, sparkRun: RUN }, { runtimeRunId: "run-21", agent: "claude" });
    crews.started(VELA, { id: crew, sparkRun: RUN }, { runtimeRunId: "run-22", agent: "claude" });
    const lines = h.raw(VELA, RUN);
    expect(lines.map((line) => [line["kind"], line["what"], line["crew"], line["text"]])).toEqual([
      ["act", "crew", crew, "Started 1 agent"],
      ["act", "crew", crew, "Started 2 agents"],
    ]);
    for (const line of lines)
      expect(sparkTranscriptLineOf(line)).toMatchObject({ kind: "act", crew });
    // VibeField's other acts name no crew, as before
    recorder.act(VELA, RUN, "notify", "the build is green");
    expect(h.raw(VELA, RUN).at(-1)).not.toHaveProperty("crew");
  });

  it("reads the input queue's outcomes: yours as outcome lines, fieldd's line told as a wake, a paste turned away let go", () => {
    const h = harness();
    const recorder = new SparkTranscriptRecorder(h.open());
    const run = fakeAgent();
    recorder.entered({ agent: run.agent, spark: VELA, runtimeRunId: RUN, begun: "spawn" });
    h.kept(VELA, RUN);
    const at = "2026-11-05T04:00:00.000Z";
    const yours = { id: "in-1", text: "rebase it", from: { kind: "you" as const }, at };
    const facts = { id: "in-2", text: "claude·2 finished", from: { kind: "fieldd" as const }, at };
    recorder.heard(RUN, yours, "waiting", "it is busy");
    recorder.heard(RUN, yours, "delivered");
    // fieldd's line: pasted marked, told once delivered, as VibeField's act
    recorder.expectPrompt(RUN, "VibeField: claude·2 finished");
    recorder.heard(RUN, facts, "delivered");
    run.emit("turn:started", { turnId: "t-1", prompt: "VibeField: claude·2 finished" });
    // a paste turned away is let go: the same words typed into the pane later are yours via the terminal
    recorder.expectPrompt(RUN, "VibeField: claude·2 failed");
    recorder.heard(RUN, { ...facts, id: "in-3", text: "claude·2 failed" }, "waiting");
    run.emit("turn:started", { turnId: "t-2", prompt: "VibeField: claude·2 failed" });
    const lines = h.raw(VELA, RUN).slice(1);
    expect(
      lines.map((line) => [
        line["kind"],
        line["state"] ?? line["what"] ?? line["via"] ?? line["edge"],
      ]),
    ).toEqual([
      ["outcome", "waiting"],
      ["outcome", "delivered"],
      ["act", "wake"],
      ["turn", "start"],
      ["you", "terminal"],
      ["turn", "start"],
    ]);
    expect(lines[0]).toMatchObject({ of: "in-1", reason: "it is busy" });
    expect(lines[2]).toMatchObject({ text: "claude·2 finished" });
  });
});
