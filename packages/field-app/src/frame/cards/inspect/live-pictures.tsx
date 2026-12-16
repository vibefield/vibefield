import type { AgentFieldRow } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useCallback, useMemo, useSyncExternalStore } from "react";
import { sessionWord } from "../../../chat/at-rows";
import { rowFactsOf } from "../../../chat/crew-card";
import {
  type BoardRows,
  SPARKS_UNREADABLE,
  useBoardRows,
  useSparksReading,
} from "../../../chat/sparks-feed";
import type { StreamHeld } from "../../../chat/thread-stream";
import { FLOW_WORDS } from "../../../chat/thread-words";
import {
  type InlineRun,
  type MarkdownBlock,
  markdownBlocksOf,
} from "../../../chat/transcript-markdown";
import {
  type TranscriptReading,
  transcriptDoorOver,
  useSparkTranscript,
} from "../../../chat/transcript-port";
import { terminalPoolConfigured, useTerminalPool } from "../../../terminal/pool";
import { LivePeekPane } from "../../peek-pane/LivePeekPane";
import type { SessionFace } from "../cards-model";
import { INSPECT_WORDS } from "./inspect-words";
import { type LivePicture, NoPicture, type PaneFacts, PanePicture, SparkPicture } from "./pictures";

/**
 * THE INSPECT'S LIVE PICTURES, READ (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): the product's side of
 * `LivePicture`, mounted only while a card is picked up and gone with it. An agent's and a terminal's is its pane,
 * watched: the search popup's own live pane, which types nothing, claims no size and takes no focus, under the facts the
 * window's field board says of the run. A spark's is its thread's head and its last words, from Chat's own readings. What
 * cannot be shown is said in the picture's place, never a blank.
 */

type PaneFace = Extract<SessionFace, { who: "agent" | "terminal" }>;
type SparkCardFace = Extract<SessionFace, { who: "spark" }>;

export const livePicture: LivePicture = (face) =>
  face.who === "spark" ? <LiveSpark face={face} /> : <LivePane face={face} />;

/** The run a card's session is, on the window's board: its own run, else whatever its pane runs. */
function rowOf(face: PaneFace, rows: BoardRows): AgentFieldRow | null {
  if (face.who === "terminal" || !Array.isArray(rows)) return null;
  const board: readonly AgentFieldRow[] = rows;
  const own = face.run === undefined ? undefined : board.find((r) => r.runtimeRunId === face.run);
  if (own !== undefined) return own;
  const { terminal } = face;
  if (terminal === undefined) return null;
  return board.find((r) => r.terminal?.runtimeSessionId === terminal) ?? null;
}

/** What its pane's band says of a run now. A run the board does not hold says nothing. PURE. */
export function paneFactsOf(face: PaneFace, rows: BoardRows): PaneFacts {
  const row = rowOf(face, rows);
  if (row === null) return {};
  const word = row.alive ? sessionWord(row) : "Ended";
  const { model, effort } = rowFactsOf(row);
  const readout = [model, effort].filter((part) => part !== undefined).join(" · ");
  const used = row.context?.usedPercent;
  return {
    ...(word === null ? {} : { state: word }),
    ...(word === "Working" ? { tone: "working" as const } : {}),
    ...(word === "Needs you" ? { tone: "attention" as const } : {}),
    ...(readout === "" ? {} : { readout: readout.toLowerCase() }),
    ...(used === undefined || !Number.isFinite(used) ? {} : { context: used }),
  };
}

function LivePane({ face }: { readonly face: PaneFace }): ReactElement {
  const rows = useBoardRows();
  return (
    <PanePicture face={face} facts={paneFactsOf(face, rows)}>
      <WatchedScreen terminal={face.terminal} />
    </PanePicture>
  );
}

/** Its screen, watched; or why it cannot be. A window with no terminals at all, and a session the floor no longer
 * holds, the watched pane says itself. */
function WatchedScreen({ terminal }: { readonly terminal: string | undefined }): ReactElement {
  const { phase } = useTerminalPool();
  if (terminal === undefined) return <NoPicture words={INSPECT_WORDS.noPane} />;
  if (terminalPoolConfigured() && phase === "failed")
    return <NoPicture words={INSPECT_WORDS.cannotWatch} />;
  return <LivePeekPane sessionId={terminal} />;
}

const plain = (runs: readonly InlineRun[]): string =>
  runs
    .map((run) => (run.kind === "text" || run.kind === "code" ? run.text : plain(run.runs)))
    .join("");

function plainBlock(block: MarkdownBlock): string {
  switch (block.kind) {
    case "paragraph":
      return block.lines.map(plain).join(" ");
    case "code":
      return block.text;
    case "list":
      return block.items.map((item) => item.map(plain).join(" ")).join(" ");
    case "quote":
      return block.blocks.map(plainBlock).join(" ");
    case "table":
      return block.head.map(plain).join(" ");
  }
}

/** The most of its words the picture sets: past this its lines are full. */
const WORDS_SHOWN = 600;

/** The last thing a spark said, its words without their marks: the reply it is writing now, else the newest one its
 * record holds; null for one that has said nothing in its conversation. PURE. */
export function lastWordsOf(
  reading: TranscriptReading,
  writing: ReadonlyMap<string, StreamHeld>,
): string | null {
  if (reading.state !== "ready") return null;
  const kept = [...reading.lines.values()].flat().filter((line) => line.kind === "reply");
  const now = [...writing.values()].filter((reply) => reply.clearedAt === null);
  const said = [...kept, ...now].filter(({ text }) => text.trim() !== "");
  const [first, ...rest] = said;
  if (first === undefined) return null;
  const last = rest.reduce((a, b) => (Date.parse(b.at) >= Date.parse(a.at) ? b : a), first);
  return markdownBlocksOf(last.text).map(plainBlock).join(" ").trim().slice(0, WORDS_SHOWN);
}

const NOTHING_WRITTEN: ReadonlyMap<string, StreamHeld> = new Map();
const NEVER = (): (() => void) => () => undefined;

function LiveSpark({ face }: { readonly face: SparkCardFace }): ReactElement {
  const sparks = useSparksReading();
  const entry =
    sparks.state === "ready"
      ? (sparks.entries.find((each) => each.spark.id === face.spark) ?? null)
      : null;
  // its record, read as Chat's thread reads it: on a ticket of the window's own, for as long as the card is up
  const client = useFielddClient();
  const door = useMemo(() => transcriptDoorOver(client), [client]);
  const record = useSparkTranscript(entry?.spark.id ?? null, door, false);
  const stream = record?.state === "ready" ? record.stream : undefined;
  const writing = useSyncExternalStore(
    useCallback((heard: () => void) => stream?.subscribe(heard) ?? NEVER(), [stream]),
    () => stream?.current() ?? NOTHING_WRITTEN,
  );
  const words = (): string => {
    if (sparks.state === "opening") return INSPECT_WORDS.sparks;
    if (sparks.state === "unavailable") return `${SPARKS_UNREADABLE}: ${sparks.reason}`;
    if (entry === null || record === null) return INSPECT_WORDS.noSpark(face.name);
    const { name } = entry.spark;
    if (record.state === "reading") return FLOW_WORDS.reading(name);
    if (record.state === "unreadable") return FLOW_WORDS.unreadable(name, record.reason);
    return lastWordsOf(record, writing) ?? INSPECT_WORDS.quiet(name);
  };
  return (
    <SparkPicture
      name={entry?.spark.name ?? face.name}
      seed={entry?.spark.face.seed ?? face.seed}
      status={entry?.status ?? null}
    >
      {words()}
    </SparkPicture>
  );
}
