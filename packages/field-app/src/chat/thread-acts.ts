import type { SparkId, SparkSummary } from "@vibefield/contracts";
import { handOver } from "../frame/cards/hand-over";
import { sayOnLine } from "../frame/line-door";
import { handFileKept, stillKept } from "../host";
import type { DraftMessage, SendCarried } from "./composer-draft";
import { settlePendingSay, standPendingSay } from "./pending-says";
import type { SparkEntry } from "./spark-status";
import { type SparkOpener, type SparkSayer, whenSparkEntry } from "./sparks-feed";
import { type ChatAct, freeThread, holdThread, setThreadAct } from "./thread-keep";
import {
  handToSpark,
  sayRequestId,
  sendNote,
  sendToThread,
  type ThreadSendOutcome,
} from "./thread-send";

// THE THREAD'S ACTS (SP-1d, TH-1, NS-D4; DESIGN.md §8 "Chat's thread", "Chat's composer"): Wake, Send and a starter, over
// what the thread keeps (`thread-keep.ts`), so an act pressed in one place the thread is drawn holds it in every other.
// One act at a time into a thread: a Send into a thread Wake is waking would wake the spark a second time. While one
// runs the others wait, and a press of any does nothing: `holdThread` is the one guard, which each takes first. Moved
// here from Chat's controller with what the thread keeps (SA-7, 2026-12-24).

/** How long a send waits for a spark just woken to show a session before it says it has none (OB-L1). */
const HAND_RUN_WAIT_MS = 5_000;

const IDLE: ChatAct = { state: "idle" };
const BUSY: ChatAct = { state: "busy" };

/** What a send goes through: the feed's one wake (`compose.sparks.open`) and its say (`compose.sparks.say`). */
export interface ThreadDoors {
  readonly open: SparkOpener;
  readonly say: SparkSayer;
}

/** Wake, in Chat's head (TH-2; on the line under it before): it holds the thread while it runs, and its refusal is said
 * once, in fieldd's words, in the status's place. */
export async function wakeThread(spark: SparkId, open: SparkOpener): Promise<void> {
  if (!holdThread(spark)) return;
  setThreadAct(spark, BUSY);
  try {
    await open(spark);
    setThreadAct(spark, IDLE);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    setThreadAct(spark, { state: "refused", reason });
  } finally {
    freeThread(spark);
  }
}

/** Send (`thread-send.ts`, TH-1): queued to the spark as yours through the feed's say, after the same wake for a spark
 * asleep or not started. Its bubble stands once the window's own checks pass ("Waking Vela…" while it wakes), takes the
 * say's receipt, and leaves if the send is not taken; a refusal is the send's note, said once. While another act holds
 * the thread it does nothing and answers null, so nothing is said and nothing let go. */
export async function sendIntoThread(
  entry: SparkEntry,
  doors: ThreadDoors,
  message: DraftMessage,
  stills: readonly string[],
  carried?: SendCarried,
): Promise<ThreadSendOutcome | null> {
  const spark = entry.spark.id;
  if (!holdThread(spark)) return null;
  // asleep or not started: its session does not run, so the send wakes it first
  const needsWake = !entry.awake;
  const requestId = sayRequestId();
  // the wake's own answer (item 293): its session is the run the wake started or resumed. The list may still say the
  // record's ended session for a while, so a send that woke the spark hands to this run, or to none
  let woken: SparkSummary | null = null;
  let outcome: ThreadSendOutcome;
  try {
    outcome = await sendToThread(
      {
        needsWake,
        wake: async () => {
          setThreadAct(spark, BUSY);
          try {
            woken = await doors.open(spark);
          } finally {
            setThreadAct(spark, IDLE);
          }
        },
        say: ({ chips, ...ask }) =>
          doors.say({ spark, ...ask, ...(chips.length > 0 ? { chips: [...chips] } : {}) }),
        stillKept,
        handFileKept: (path) => handFileKept(path),
        // a spark this send woke: the run its wake answered, or none (noRun's words), never the list's older entry; one
        // already awake: its live session, read from the feed (§4.3, OB-L1)
        hand: handToSpark(async () => {
          if (needsWake) return woken?.session?.runtimeRunId;
          const now = await whenSparkEntry(
            spark,
            (current) => current.ownRuns.length > 0,
            HAND_RUN_WAIT_MS,
          );
          return now?.spark.session?.runtimeRunId ?? now?.ownRuns[0];
        }, handOver),
        sending: () =>
          standPendingSay(spark, {
            requestId,
            text: message.text,
            chips: message.chips,
            at: new Date().toISOString(),
            ...(needsWake ? { state: "waking" } : {}),
          }),
      },
      message,
      stills,
      requestId,
      carried,
    );
  } finally {
    freeThread(spark);
  }
  settlePendingSay(spark, requestId, outcome.state === "queued" ? outcome.receipt.state : null);
  return outcome;
}

/** A starter pressed, or a hatched spark's first job: sent as Send sends (no chips, no stills), its outcome said in
 * Send's own words, never while an act holds its thread (the send's own guard). */
export async function startThread(
  entry: SparkEntry,
  doors: ThreadDoors,
  words: string,
): Promise<void> {
  const outcome = await sendIntoThread(entry, doors, { text: words, chips: [] }, []);
  const note = outcome === null ? null : sendNote(outcome, entry.spark.name);
  if (note !== null) sayOnLine(note);
}
