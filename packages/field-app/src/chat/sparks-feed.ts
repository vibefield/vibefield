import {
  AgentFieldRow,
  AgentInterruptResult,
  ComposeSparksListResult,
  ComposeSparksOpenResult,
  ComposeSparksPinResult,
  type ComposeSparksSayParams,
  ComposeSparksSayResult,
  NeedsAnswerResult,
  NeedsItem,
  type NeedsItemId,
  pinnedSparks,
  type RunProfileFacts,
  type SparkId,
  SparkSummary,
  TerminalTerminateResult,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { useSyncExternalStore } from "react";
import { askAgain, onReconnectedOver } from "../reconnect";
import type { SparkPauser } from "./head-act";
import { type SparkEntry, sparkEntriesOf } from "./spark-status";
import { cellMarkOf, ThreadLedger, type ThreadMark, threadMarksOf } from "./thread-marks";

// CHAT'S FEED (SP-1b, SP-1d, CP-3; DESIGN.md §8 "Chat's list"). The window's one reading of its sparks, started by the
// frame's host for the window's life so Chat's cell can say a spark needs you from any view: the sparks fieldd keeps
// (`compose.sparks.list`), the field board (`agent.subscribe {projection: "field"}` — content-free, a snapshot then
// deltas at its floor), whose rows say whose session a run is (`spark`) and who started it (`origin`), and since CP-3
// the needs-you queue (`needs.subscribe` — its open items, whole, at each change), which says what waits on you for
// each spark, and is answered through the same feed (`needs.answer`, by an act's place). The list is asked again
// when the board's sparks change — one appears, one's run leaves, or one's own run first works (TU-1: so the spark's
// own `turnedAt` follows its row's within a round trip) — never on a timer. A fieldd without the queue
// (one before CP-3) refuses its subscribe, and the list stands on the board: no item, said by nothing, never a guess.
// It holds the window's one ledger of each thread's mark (`thread-marks.ts`): Chat says which thread is on screen
// (`showThread`), and every reading latches what happened in the others. A module store, as the status line's is:
// only what reads it redraws when the board moves.
//
// SA-5 (2026-12-24): the list is heard as well as asked for (`compose.sparks.subscribe` — the sparks, whole, at each
// change of their records), so what another window or a phone changed shows in this one: a pin, which the row in every
// view reads (`useSparkPins`), or a spark hatched there. A frame and an answered ask each bring the list as fieldd read
// it in that turn, over one socket, so the one that comes last was read last, and it stands. That needs a frame after
// every change, one made and undone within the stream's floor too: without it, an ask answered between the two would
// stand, wrong, until the next frame or ask. The list is still asked for on the board's word, since a session that ends
// changes no record and no frame says it, and after this window's own hatch, wake or pin, so what it did shows at once.
// A fieldd without the stream refuses it, and the list stands as asked for.
//
// A fieldd restart replaces the window's document (main's boot fence: `FielddDaemonBootFence` →
// `requestAllReplacements`), so the feed, its ledger and its list start again ("Opening Chat…"), and the new feed asks
// for the board afresh. What the feed outlives is a connection drop while the same fieldd stays up: the client
// reconnects and replays the board's, the queue's and the sparks' subscriptions with fresh snapshots, and where there
// is no stream of the sparks the list stands as last read. A subscription refused because the socket closed under the
// ask is never replayed, so it is asked again when the window's client is connected again
// (`SparksPort.onReconnected`); a refusal for good stands until the feed starts again. fieldd also refuses the sparks'
// stream while it can't read their records, and no reconnect ends that, so it is asked again once a list is read. What
// the board's or the queue's first reading finds is no news, whenever that reading comes.

/** What the feed reads: the window's fieldd client in the product (`sparksPortOver`), a fixture in a test. */
export interface SparksPort {
  list(): Promise<readonly SparkSummary[]>;
  /** The field board: its snapshot, then its deltas, in order. Resolves to the way to stop; rejects with fieldd's
   * refusal, `retryable` (a FielddRpcError's) when asking again may be answered, as when the connection closed under
   * the ask. */
  watch(onFrame: (payload: unknown, kind: "snapshot" | "delta") => void): Promise<() => void>;
  /** CP-3 — the needs-you queue's open items, oldest first: its snapshot, then each change, whole, in order. Resolves
   * to the way to stop; rejects with fieldd's refusal where fieldd has no queue, `retryable` (as the board's) when
   * asking again may be answered. */
  watchNeeds(onItems: (items: readonly NeedsItem[]) => void): Promise<() => void>;
  /** SA-5 — this desktop's sparks as they change (`compose.sparks.subscribe`): the list as it stands, then whole again
   * at each change of a record, in order. One stream for the window's life, as the needs queue's is. Resolves to the
   * way to stop; rejects with fieldd's refusal, `retryable` when asking again may be answered: the connection closed
   * under the ask, or fieldd can't read its sparks now. */
  watchSparks(onSparks: (sparks: readonly SparkSummary[]) => void): Promise<() => void>;
  /** CP-3 — answer an item by its act's place among the item's acts (`needs.answer`): the answered item, or fieldd's
   * refusal thrown. The queue's next frame says it for every window. */
  answer(item: NeedsItemId, choice: number): Promise<NeedsItem>;
  /** Heard each time the window's client turns `ready` again: after its socket closed while the same fieldd stayed up,
   * reconnected on the token fieldd still holds. Never after a fieldd restart, which refuses that token and replaces
   * the window's document. The answer stops it. */
  onReconnected(listener: () => void): () => void;
  /** Wake a spark: its last session resumes; a live one is answered as it is (CR-D11). */
  open(spark: SparkId): Promise<SparkSummary>;
  /** SA-5 — pin a spark, or take its pin off (`compose.sparks.pin`), on or off said outright, so the same ask twice is
   * one change: the spark as it stands then, or fieldd's refusal thrown, RESOURCE_EXHAUSTED when `SPARK_PINS_MAX` are
   * pinned already. */
  pin(spark: SparkId, pinned: boolean): Promise<SparkSummary>;
  /** TH-1 — your words to a spark, queued as yours (`compose.sparks.say`, IOS-12a's door): its receipt, or fieldd's
   * refusal thrown, `retryable` when the connection closed under it. */
  say(params: ComposeSparksSayParams): Promise<ComposeSparksSayResult>;
  /** TH-2 — pause a run's current turn (`agent.pause`, Godview's pane's door): fieldd's answer, accepted when the
   * cancellation was delivered, never when the agent obeyed it; or its refusal thrown. */
  pause(runtimeRunId: string): Promise<AgentInterruptResult>;
  /** SP-1e4 — end a run's terminal (`terminal.terminate` on its floor session, a pane's Stop agent's door): fieldd's
   * answer, `terminated: false` when the session was already gone (the end it asks for holds); or its refusal thrown,
   * UNAVAILABLE when the floor cannot be asked. */
  terminate(sessionId: string): Promise<TerminalTerminateResult>;
}

const FIELD_ASK = { projection: "field" } as const;

export function sparksPortOver(client: FielddClient): SparksPort {
  return {
    list: async () =>
      ComposeSparksListResult.parse(await client.request("compose.sparks.list", {})).sparks,
    watch: (onFrame) => subscribeInOrder(client, "agent.subscribe", FIELD_ASK, onFrame),
    watchNeeds: (onItems) =>
      subscribeInOrder(client, "needs.subscribe", {}, (payload) => onItems(needsItemsOf(payload))),
    watchSparks: (onSparks) =>
      subscribeInOrder(client, "compose.sparks.subscribe", {}, (payload) => {
        const sparks = sparksOf(payload);
        if (sparks !== null) onSparks(sparks);
      }),
    answer: async (item, choice) =>
      NeedsAnswerResult.parse(await client.request("needs.answer", { item, choice })).item,
    onReconnected: onReconnectedOver(client),
    open: async (spark) =>
      ComposeSparksOpenResult.parse(await client.request("compose.sparks.open", { spark })).spark,
    pin: async (spark, pinned) =>
      ComposeSparksPinResult.parse(await client.request("compose.sparks.pin", { spark, pinned }))
        .spark,
    say: async (params) =>
      ComposeSparksSayResult.parse(await client.request("compose.sparks.say", params)),
    pause: async (runtimeRunId) =>
      AgentInterruptResult.parse(await client.request("agent.pause", { runtimeRunId })),
    terminate: async (sessionId) =>
      TerminalTerminateResult.parse(await client.request("terminal.terminate", { sessionId })),
  };
}

/** A subscription heard in order: the subscribe answers its snapshot, and a frame heard before that answer waits
 * behind it. Resolves to the way to stop. */
async function subscribeInOrder(
  client: FielddClient,
  method: string,
  params: unknown,
  onFrame: (payload: unknown, kind: "snapshot" | "delta") => void,
): Promise<() => void> {
  let ready = false;
  const early: [unknown, "snapshot" | "delta"][] = [];
  const subscription = await client.subscribe(method, params, (payload, kind) => {
    if (ready) onFrame(payload, kind);
    else early.push([payload, kind]);
  });
  onFrame(subscription.snapshot, "snapshot");
  ready = true;
  for (const [payload, kind] of early) onFrame(payload, kind);
  return () => subscription.unsubscribe();
}

/** The queue's open items as one frame says them (needs.subscribe's snapshot and every change: the list, whole). Each
 * is read on its own, so one this build cannot read is passed over and the rest stand (the tolerant reader); a frame
 * with no list says none. */
export function needsItemsOf(payload: unknown): NeedsItem[] {
  if (!isRecord(payload) || !Array.isArray(payload["items"])) return [];
  const items: NeedsItem[] = [];
  for (const candidate of payload["items"]) {
    const read = NeedsItem.safeParse(candidate);
    if (read.success) items.push(read.data);
  }
  return items;
}

/** The desktop's sparks as one frame says them (compose.sparks.subscribe's snapshot and every change: the list, whole).
 * Each is read on its own, as the queue's items are. A frame with no list says nothing of the sparks, so null: an empty
 * list is a desktop with none, for which Chat draws its night. */
function sparksOf(payload: unknown): SparkSummary[] | null {
  if (!isRecord(payload) || !Array.isArray(payload["sparks"])) return null;
  const sparks: SparkSummary[] = [];
  for (const candidate of payload["sparks"]) {
    const read = SparkSummary.safeParse(candidate);
    if (read.success) sparks.push(read.data);
  }
  return sparks;
}

/**
 * The field board as one window reads it (MF-1): a snapshot, then deltas on top of its `since`. Each row is read on
 * its own, so one this build cannot read is passed over and the rest stand (the tolerant reader); an unreadable
 * upsert drops the row it would have replaced rather than leave it stale.
 */
export class FieldBoard {
  #revision: number | null = null;
  #epoch: string | undefined;
  readonly #rows = new Map<string, AgentFieldRow>();

  /** One frame. False is a gap — a delta not on top of what this board holds — and the reader asks again. */
  apply(payload: unknown, kind: "snapshot" | "delta"): boolean {
    if (!isRecord(payload) || typeof payload["revision"] !== "number") return true;
    const epoch = typeof payload["epoch"] === "string" ? payload["epoch"] : undefined;
    if (kind === "snapshot") {
      this.#rows.clear();
      this.#upsert(payload["rows"]);
      this.#revision = payload["revision"];
      this.#epoch = epoch;
      return true;
    }
    if (this.#revision === null || payload["since"] !== this.#revision) return false;
    if (epoch !== undefined && epoch !== this.#epoch) return false;
    if (Array.isArray(payload["removed"])) {
      for (const id of payload["removed"]) if (typeof id === "string") this.#rows.delete(id);
    }
    this.#upsert(payload["upserts"]);
    this.#revision = payload["revision"];
    return true;
  }

  rows(): AgentFieldRow[] {
    return [...this.#rows.values()];
  }

  #upsert(rows: unknown): void {
    if (!Array.isArray(rows)) return;
    for (const candidate of rows) {
      const read = AgentFieldRow.safeParse(candidate);
      if (read.success) this.#rows.set(read.data.runtimeRunId, read.data);
      else if (isRecord(candidate) && typeof candidate["runtimeRunId"] === "string") {
        this.#rows.delete(candidate["runtimeRunId"]);
      }
    }
  }
}

/** The field board's rows as the window reads them: null before the board is read, "failed" while it can't be. */
export type BoardRows = readonly AgentFieldRow[] | "failed" | null;

/** Chat's reading, as the frame and the view draw it: honest states, never a blank. */
export type SparksReading =
  | { readonly state: "opening" }
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "ready"; readonly entries: readonly SparkEntry[] };

/** What Chat says while its list cannot be read (DESIGN.md §8 "Chat's list"), fieldd's words under it; Send says the
 * same when it cannot go on while the list says it (§8 "Chat's composer"). */
export const SPARKS_UNREADABLE = "Chat can't read your sparks";

interface FeedState {
  readonly reading: SparksReading;
  /** the sparks that need you, or null before the first reading of the list, the board and the queue, each (so what
   * needed you then is no news) */
  readonly needing: readonly SparkEntry[] | null;
  /** the person's live sessions as the board files them, or null before the board is read: the New spark sheet's
   * "Sees N sessions" (SP-1c), placed by the one rule (`profileSetOfRun`) */
  readonly sessions: readonly RunProfileFacts[] | null;
  /** the field board's rows as last read, null before the board is read, or "failed" while it can't be (its
   * subscription refused): @'s sessions in Chat's composer (SP-1d) */
  readonly rows: BoardRows;
  /** Wake, through the feed that reads this window's sparks; null while none does, so no act that wakes is drawn */
  readonly open: SparkOpener | null;
  /** SA-5 — Pin and Unpin, through the same feed; null while none runs, so neither is drawn */
  readonly pin: SparkPinner | null;
  /** An answer, through the same feed (CP-3); null while none reads the queue, so nothing is answered */
  readonly answer: NeedsAnswerer | null;
  /** TH-1 — Send, through the same feed; null while none runs, so nothing is sent */
  readonly say: SparkSayer | null;
  /** TH-2 — the head's Pause, through the same feed; null while none runs, so nothing is paused */
  readonly pause: SparkPauser | null;
  /** SP-1e4 — a crew card's Stop all, through the same feed; null while none runs, so nothing is ended */
  readonly terminate: SparkStopper | null;
  /** the needs that stood when the board or the queue was first read, while they stand (CP-3): what a first reading
   * finds is no news, even one that comes only after a refusal the feed asked past */
  readonly noNews: ReadonlySet<string>;
  /** each thread's mark on the reading (SP-1d): a needs-you dot, or unread; empty before the first reading */
  readonly marks: ReadonlyMap<SparkId, ThreadMark>;
  /** Chat's cell's mark, which the views track draws in another view: needs while any needs-you dot stands, else
   * unread while a thread is */
  readonly cell: ThreadMark | null;
  /** SA-5 — the pinned sparks' ids, in the order they were pinned: the same array while no pin moves, and empty before
   * the first list */
  readonly pins: readonly SparkId[];
}

/** Wake a spark (`compose.sparks.open`): its last session resumes; a live one is answered as it is (CR-D11). It
 * answers the record the wake left, whose session is the run the spark has now (item 293: a send that woke it hands
 * to that run, never to the list's older entry), and throws its refusal, in fieldd's words, for the act that asked
 * to say once, where it was asked (DESIGN.md §8 "Chat's list", the thread's column as SP-1d built it). THE one wake
 * for every act that asks for one: Wake on the thread's line, and Send. */
export type SparkOpener = (spark: SparkId) => Promise<SparkSummary>;

/** Pin a spark, or take its pin off (`compose.sparks.pin`, SA-5): the spark as fieldd left it, or its refusal thrown in
 * fieldd's words, for the act that asked to say. */
export type SparkPinner = (spark: SparkId, pinned: boolean) => Promise<SparkSummary>;

/** Answer one of the queue's items by its act's place (`needs.answer`, CP-3): the item fieldd handed back with its
 * answer, or its refusal thrown in fieldd's words, for the card that asked to say. */
export type NeedsAnswerer = (item: NeedsItemId, choice: number) => Promise<NeedsItem>;

/** Queue your words to a spark (`compose.sparks.say`, TH-1): its receipt, or its refusal thrown in fieldd's words. */
export type SparkSayer = (params: ComposeSparksSayParams) => Promise<ComposeSparksSayResult>;

/** End a run's terminal by its floor session (`terminal.terminate`, SP-1e4): fieldd's answer, or its refusal thrown in
 * fieldd's words. A crew card's Stop all, which ends each member as a pane's Stop agent ends one. */
export type SparkStopper = (sessionId: string) => Promise<TerminalTerminateResult>;

const NO_MARKS: ReadonlyMap<SparkId, ThreadMark> = new Map();
const NO_NEWS: ReadonlySet<string> = new Set();
const NO_PINS: readonly SparkId[] = [];

const OPENING: FeedState = {
  reading: { state: "opening" },
  needing: null,
  sessions: null,
  rows: null,
  open: null,
  pin: null,
  answer: null,
  say: null,
  pause: null,
  terminate: null,
  noNews: NO_NEWS,
  marks: NO_MARKS,
  cell: null,
  pins: NO_PINS,
};
let state: FeedState = OPENING;
const listeners = new Set<() => void>();

/** The thread on screen (SP-1d): the one Chat shows while Chat is the view, else null. Chat says it (`showThread`);
 * it outlives any one feed, so a feed started later knows it. */
let onScreen: SparkId | null = null;

function publish(next: FeedState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The sparks on the board with a live run, each marked once its run has worked, as one key: the list is asked again
 * when a spark's run appears or leaves, and when its own run first works, so the spark's own fact follows the row's
 * push within a round trip (TU-1). */
function boardSparksKey(rows: readonly AgentFieldRow[]): string {
  const live = rows.filter((row) => row.alive && row.spark);
  return [
    ...new Set(
      live.map((row) => `${row.spark}${typeof row.turnedAt === "string" ? "·turned" : ""}`),
    ),
  ]
    .sort()
    .join(" ");
}

/** The same threads with the same marks: what draws the dots redraws only when this changes. */
function sameMarks(
  a: ReadonlyMap<SparkId, ThreadMark>,
  b: ReadonlyMap<SparkId, ThreadMark>,
): boolean {
  return a.size === b.size && [...b].every(([spark, mark]) => a.get(spark) === mark);
}

/** The same pins in the same places: the row in every view redraws only when this changes. */
function samePins(a: readonly SparkId[], b: readonly SparkId[]): boolean {
  return a.length === b.length && a.every((spark, place) => spark === b[place]);
}

/** The same sparks needing you in the same words, for the same needs: the frame's note changes only when this does. */
function sameNeeds(a: readonly SparkEntry[] | null, b: readonly SparkEntry[]): boolean {
  if (a === null || a.length !== b.length) return false;
  return a.every((entry, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      entry.spark.id === other.spark.id &&
      entry.status === other.status &&
      entry.spark.name === other.spark.name &&
      entry.needs.length === other.needs.length &&
      entry.needs.every((need, at) => need === other.needs[at])
    );
  });
}

class RunningFeed {
  #sparks: readonly SparkSummary[] | null = null;
  #failed: string | null = null;
  #rows: readonly AgentFieldRow[] = [];
  #boardRead = false;
  /** the board has had its first reading, or cannot be read: what it shows then is no news */
  #boardSettled = false;
  /** the queue's open items as last read (CP-3); none while it has not answered, or where fieldd has none */
  #items: readonly NeedsItem[] = [];
  /** the queue has answered once: a frame after that is no first reading */
  #needsRead = false;
  /** the queue has had its first reading, or cannot be read */
  #needsSettled = false;
  #stopNeeds: (() => void) | null = null;
  /** the queue's subscription was refused, as the board's can be: "again", asked again when the window's client is
   * connected again; "for-good" (a fieldd with no queue), never asked again by this feed */
  #needsRefused: "again" | "for-good" | null = null;
  #stopSparks: (() => void) | null = null;
  /** SA-5 — the sparks' stream was refused, as the queue's can be: "again", asked again when the window's client is
   * connected again and once a list is read; "for-good" (a fieldd without it), never asked again by this feed */
  #sparksRefused: "again" | "for-good" | null = null;
  /** the needs (`SparkEntry.needs`' keys) standing on the last reading */
  #standing: ReadonlySet<string> = NO_NEWS;
  /** those of them found by the board's or the queue's first reading, kept while they stand (`FeedState.noNews`) */
  #noNews: ReadonlySet<string> = NO_NEWS;
  /** the board's subscription was refused: "again" when the refusal is retryable (the socket closed under the ask),
   * asked again when the window's client is connected again (`SparksPort.onReconnected`); "for-good" for any other
   * refusal, never asked again by this feed */
  #boardRefused: "again" | "for-good" | null = null;
  #asked = 0;
  #generation = 0;
  #stop: (() => void) | null = null;
  readonly #offReconnected: () => void;
  #open = true;
  #onBoard = "";
  /** each thread's mark, for the feed's life (the window's) and written nowhere (HN-D9's rule) */
  readonly #ledger = new ThreadLedger();
  /** the last reading's entries, which a thread shown is read on */
  #entries: readonly SparkEntry[] = [];

  constructor(readonly port: SparksPort) {
    this.#ledger.show(onScreen, []);
    this.refresh();
    this.#watch();
    this.#watchNeeds();
    this.#watchSparks();
    this.#offReconnected = port.onReconnected(() => {
      if (!this.#open) return;
      if (this.#boardRefused === "again") this.#watch();
      if (this.#needsRefused === "again") this.#watchNeeds();
      if (this.#sparksRefused === "again") this.#watchSparks();
    });
  }

  /** A thread came on screen, or left it: opening it reads it, and the reading stands as it was. */
  show(spark: SparkId | null): void {
    this.#ledger.show(spark, this.#entries);
    if (state.reading.state === "ready") publish({ ...state, ...this.#marked() });
  }

  /** The ledger's marks on the last reading, kept as they were while nothing changed. */
  #marked(): Pick<FeedState, "marks" | "cell"> {
    const marks = threadMarksOf(this.#entries, this.#ledger);
    return sameMarks(state.marks, marks)
      ? { marks: state.marks, cell: state.cell }
      : { marks, cell: cellMarkOf(marks) };
  }

  /** The feed's answer: the queue's next frame says what it did, for every window. */
  readonly answer: NeedsAnswerer = (item, choice) => this.port.answer(item, choice);

  /** The feed's say (TH-1): the spark's record says what it did, for every window. */
  readonly say: SparkSayer = (params) => this.port.say(params);

  /** The feed's pause (TH-2): the board's row says what came of it (its `stop`), for every window. */
  readonly pause: SparkPauser = (runtimeRunId) => this.port.pause(runtimeRunId);

  /** The feed's terminate (SP-1e4): the board's row says what came of it (it leaves, or is no longer alive). */
  readonly terminate: SparkStopper = (sessionId) => this.port.terminate(sessionId);

  /** The feed's wake: the record the door answered, and the list asked again whether it woke or not, since the record
   * says what the door did. The list's answer lands later, so whatever needs the woken run reads it here (item 293). */
  readonly open: SparkOpener = async (spark) => {
    try {
      return await this.port.open(spark);
    } finally {
      refreshSparks();
    }
  };

  /** The feed's pin (SA-5): the spark the door answered, and the list asked again whether it was taken or refused, as a
   * wake asks: this window shows how the pins stand at once, ahead of the stream's next frame, and with no stream. */
  readonly pin: SparkPinner = async (spark, pinned) => {
    try {
      return await this.port.pin(spark, pinned);
    } finally {
      refreshSparks();
    }
  };

  refresh(): void {
    const ask = ++this.#asked;
    this.port.list().then(
      (listed) => {
        if (!this.#open || ask !== this.#asked) return;
        this.#sparks = listed;
        this.#failed = null;
        this.#derive();
        // SA-5: the sparks can be read again, so a stream refused while they couldn't may stand now
        if (this.#sparksRefused === "again") this.#watchSparks();
      },
      (error: unknown) => {
        if (!this.#open || ask !== this.#asked) return;
        this.#failed = error instanceof Error ? error.message : String(error);
        this.#derive();
      },
    );
  }

  close(): void {
    this.#open = false;
    this.#offReconnected();
    this.#stop?.();
    this.#stop = null;
    this.#stopNeeds?.();
    this.#stopNeeds = null;
    this.#stopSparks?.();
    this.#stopSparks = null;
  }

  /** The board, for the feed's life; a gap asks for a fresh snapshot, and so does the window's client reconnected after
   * a refusal the closed socket caused. */
  #watch(): void {
    const mine = ++this.#generation;
    const board = new FieldBoard();
    this.#stop?.();
    this.#stop = null;
    // a board asked again is said as being read, never as the refusal it asks past (rows read before stand meanwhile)
    if (this.#boardRefused !== null) {
      this.#boardRefused = null;
      this.#derive();
    }
    this.port
      .watch((payload, kind) => {
        if (!this.#open || mine !== this.#generation) return;
        if (!board.apply(payload, kind)) {
          this.#watch();
          return;
        }
        this.#rows = board.rows();
        const first = !this.#boardRead;
        this.#boardRead = true;
        this.#boardSettled = true;
        const key = boardSparksKey(this.#rows);
        if (key !== this.#onBoard) {
          this.#onBoard = key;
          this.refresh();
        }
        this.#derive(first);
      })
      .then(
        (unsubscribe) => {
          if (this.#open && mine === this.#generation) this.#stop = unsubscribe;
          else unsubscribe();
        },
        // without the board the list stands on its records and the queue (Asleep, Hello, never a guess), and @ says it
        // can't read what is running rather than read it for good (DESIGN.md §8 "Chat's composer")
        (refusal: unknown) => {
          if (!this.#open || mine !== this.#generation) return;
          this.#boardRefused = askAgain(refusal) ? "again" : "for-good";
          this.#boardSettled = true;
          this.#derive();
        },
      );
  }

  /** The queue, for the feed's life (CP-3). Each frame is the whole list, so no frame can be missed; a reconnect's
   * fresh snapshot comes to the same listener. A fieldd without it refuses for good: the list stands on the board. One
   * refused as the socket closed under the ask is asked again on the board's seam, once the client reconnects. */
  #watchNeeds(): void {
    this.#needsRefused = null;
    this.port
      .watchNeeds((items) => {
        if (!this.#open) return;
        this.#items = items;
        const first = !this.#needsRead;
        this.#needsRead = true;
        this.#needsSettled = true;
        this.#derive(first);
      })
      .then(
        (unsubscribe) => {
          if (this.#open) this.#stopNeeds = unsubscribe;
          else unsubscribe();
        },
        (refusal: unknown) => {
          if (!this.#open) return;
          this.#needsRefused = askAgain(refusal) ? "again" : "for-good";
          if (this.#needsSettled) return;
          this.#needsSettled = true;
          this.#derive();
        },
      );
  }

  /** The sparks' stream, for the feed's life (SA-5). Each frame is the list whole, in the place of the one asked for. A
   * refusal is said by nothing: the list stands as it is asked for. */
  #watchSparks(): void {
    this.#sparksRefused = null;
    this.port
      .watchSparks((sparks) => {
        if (!this.#open) return;
        this.#sparks = sparks;
        this.#failed = null;
        this.#derive();
      })
      .then(
        (unsubscribe) => {
          if (this.#open) this.#stopSparks = unsubscribe;
          else unsubscribe();
        },
        (refusal: unknown) => {
          this.#sparksRefused = askAgain(refusal) ? "again" : "for-good";
        },
      );
  }

  /** One reading published. `first`: it follows the board's or the queue's first reading, whose needs are no news. */
  #derive(first = false): void {
    const sessions = this.#boardRead ? personSessionsOf(this.#rows) : null;
    const rows = this.#boardRefused !== null ? "failed" : this.#boardRead ? this.#rows : null;
    if (this.#sparks === null) {
      publish({
        reading:
          this.#failed === null
            ? { state: "opening" }
            : { state: "unavailable", reason: this.#failed },
        needing: null,
        sessions,
        rows,
        open: this.open,
        pin: this.pin,
        answer: this.answer,
        say: this.say,
        pause: this.pause,
        terminate: this.terminate,
        noNews: this.#noNews,
        marks: NO_MARKS,
        cell: null,
        pins: NO_PINS,
      });
      return;
    }
    const entries = sparkEntriesOf(this.#sparks, this.#rows, { items: this.#items });
    this.#entries = entries;
    this.#ledger.read(entries);
    const needing = entries.filter((entry) => entry.needsYou);
    // what the list, the board and the queue each say on their first reading is no news: the note waits for all three,
    // and a first reading that comes after them (the board or the queue asked again past a refusal) hands what it
    // finds as already seen
    const read = this.#boardSettled && this.#needsSettled;
    const standing = new Set(needing.flatMap((entry) => entry.needs));
    this.#noNews = noNewsOf(this.#noNews, this.#standing, standing, first);
    this.#standing = standing;
    const pins = pinnedSparks(this.#sparks).map((spark) => spark.id);
    publish({
      reading: { state: "ready", entries },
      needing: !read ? null : sameNeeds(state.needing, needing) ? state.needing : needing,
      sessions,
      rows,
      open: this.open,
      pin: this.pin,
      answer: this.answer,
      say: this.say,
      pause: this.pause,
      terminate: this.terminate,
      noNews: this.#noNews,
      ...this.#marked(),
      pins: samePins(state.pins, pins) ? state.pins : pins,
    });
  }
}

let running: RunningFeed | null = null;

/** Start the window's feed over `port` (its host does, once); the answer stops it. */
export function startSparksFeed(port: SparksPort): () => void {
  running?.close();
  const feed = new RunningFeed(port);
  running = feed;
  return () => {
    feed.close();
    if (running !== feed) return;
    running = null;
    publish(OPENING);
  };
}

/** Chat chooses a spark it was asked to (the New spark sheet's, once hatched; a star's of the row, or its key): one
 * request at a time, counted, so the same spark asked again is chosen again. */
interface ChooseRequest {
  readonly spark: SparkId;
  readonly seq: number;
  /** by a star or its key: the message has the caret then, as in a spark's chat opened so over another view */
  readonly byHand: boolean;
}
let chooseRequest: ChooseRequest | null = null;
const choosers = new Set<() => void>();
/** Track ES (ES-2) — the first job a hatch carried, by its spark, until Chat takes it to send: once, as Send sends. */
const firstJobs = new Map<SparkId, string>();

/** `firstJob`: the job the sheet carried from Chat's empty night (DESIGN.md §8 "The New spark sheet", Its first job),
 * handed over only after the hatch. */
export function chooseSpark(spark: SparkId, firstJob?: string): void {
  if (firstJob !== undefined) firstJobs.set(spark, firstJob);
  askFor(spark, false);
}

/** A star of the row, or its key, pressed in Chat's own view. */
export function chooseSparkByHand(spark: SparkId): void {
  askFor(spark, true);
}

function askFor(spark: SparkId, byHand: boolean): void {
  chooseRequest = { spark, seq: (chooseRequest?.seq ?? 0) + 1, byHand };
  for (const listener of choosers) listener();
}

/** The first job a hatch carried for `spark`, taken once: null when there is none, or it was taken. Null too while the
 * spark is listed with no session of its own, by its record or the board (SA-5, 2026-12-24): the stream tells a new
 * spark before its first session starts, and the hatch can answer before the list names that session. Sent on that
 * reading, the job would ask to wake a spark that is up, so it waits for the next one, which the sheet has asked for. */
export function takeFirstJob(spark: SparkId): string | null {
  const job = firstJobs.get(spark);
  if (job === undefined || sparkEntryNow(spark)?.ownRuns.length === 0) return null;
  firstJobs.delete(spark);
  return job;
}

export function useChooseRequest(): ChooseRequest | null {
  return useSyncExternalStore(
    (listener) => {
      choosers.add(listener);
      return () => choosers.delete(listener);
    },
    () => chooseRequest,
  );
}

/** Test seam: nothing has been asked of Chat. */
export function resetChooseRequestForTest(): void {
  chooseRequest = null;
  firstJobs.clear();
}

/** Ask for the list again (after a hatch, a wake or a pin, which change the spark's record). */
export function refreshSparks(): void {
  running?.refresh();
}

export function useSparksReading(): SparksReading {
  return useSyncExternalStore(subscribe, () => state.reading);
}

/** Wake, through the feed that published the reading: null while no feed runs, when no reading is ready and so no act
 * that wakes is drawn. */
export function useSparkOpener(): SparkOpener | null {
  return useSyncExternalStore(subscribe, () => state.open);
}

/** Pin and Unpin, through the feed that published the reading (SA-5): null while no feed runs, so neither is drawn. */
export function useSparkPinner(): SparkPinner | null {
  return useSyncExternalStore(subscribe, () => state.pin);
}

/** Send, through the feed that published the reading (TH-1): null while no feed runs, so no Send is drawn. */
export function useSparkSayer(): SparkSayer | null {
  return useSyncExternalStore(subscribe, () => state.say);
}

/** The head's Pause, through the feed that published the reading (TH-2): null while no feed runs, so no Pause is
 * pressed. */
export function useSparkPauser(): SparkPauser | null {
  return useSyncExternalStore(subscribe, () => state.pause);
}

/** A crew card's Stop all, through the feed that published the reading (SP-1e4): null while no feed runs, so nothing
 * is ended. */
export function useSparkStopper(): SparkStopper | null {
  return useSyncExternalStore(subscribe, () => state.terminate);
}

/** Answer the queue's items through the feed that reads them (CP-3): null while no feed runs, when no reading is ready
 * and so no card stands. */
export function useNeedsAnswerer(): NeedsAnswerer | null {
  return useSyncExternalStore(subscribe, () => state.answer);
}

/** The sparks that need you (S-4), or null before the first reading of the list, the board and the queue: the views
 * track's note over Chat's cell, said for each need new since the last reading (`SparkEntry.needs`) and not among
 * `useNeedsNoNews`'s. */
export function useSparksNeedingYou(): readonly SparkEntry[] | null {
  return useSyncExternalStore(subscribe, () => state.needing);
}

/** The needs (`SparkEntry.needs`' keys) that stood when the board or the queue was first read, while they stand: no
 * news, whenever that reading came (CP-3; DESIGN.md §8 "Chat's list", Needs you). */
export function useNeedsNoNews(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => state.noNews);
}

/** Chat says which thread is on screen (SP-1d; DESIGN.md §8 "Chat's list"): the one it shows while Chat is the view,
 * else null. Opening a thread reads it: its needs-you dot and its unread go. */
export function showThread(spark: SparkId | null): void {
  if (spark === onScreen) return;
  onScreen = spark;
  running?.show(spark);
}

/** The thread on screen now, as Chat last said it (`showThread`), or null: for Send, which asks it when no pane of
 * its thread settled (DESIGN.md §8 "Chat's composer"). */
export function threadOnScreen(): SparkId | null {
  return onScreen;
}

/** The same, for what goes as a thread comes on screen: the note over Chat's cell (SA-10, 2026-12-24). */
export function useThreadOnScreen(): SparkId | null {
  return useSyncExternalStore(subscribe, threadOnScreen);
}

/** Each thread's mark (SP-1d), by its spark: a needs-you dot while the need stands or since it stood off screen,
 * else unread since its spark's own turn ended off screen. Empty before the first reading. Chat's rows draw it. */
export function useThreadMarks(): ReadonlyMap<SparkId, ThreadMark> {
  return useSyncExternalStore(subscribe, () => state.marks);
}

/** The pinned sparks' ids, left to right as the row stands them, the first on ⌘5 (SA-5; DESIGN.md §8 "The sparks' row"):
 * the same array while no pin moves, so what reads it alone is not drawn again by the board's deltas, nor by a list
 * read again. Empty before the first list, and while no feed runs. */
export function useSparkPins(): readonly SparkId[] {
  return useSyncExternalStore(subscribe, () => state.pins);
}

/** Chat's cell's mark (SP-1d): "needs" while any thread's needs-you dot stands, else "unread" while any thread is
 * unread, else null (and before the first reading). It does not know the view: the frame draws it in another view
 * only, where nothing is on screen. A spark's need, however it is read into `SparkEntry.needsYou`, is a needs mark. */
export function useCellMark(): ThreadMark | null {
  return useSyncExternalStore(subscribe, () => state.cell);
}

/** The person's live sessions as the board files them, or null before the board is read. */
export function usePersonSessions(): readonly RunProfileFacts[] | null {
  return useSyncExternalStore(subscribe, () => state.sessions);
}

/** The field board's rows as last read, null before the board is read, or "failed" while it can't be (@'s sessions,
 * SP-1d). */
export function useBoardRows(): BoardRows {
  return useSyncExternalStore(subscribe, () => state.rows);
}

/** How Chat's list stands now — read, opening, or unreadable — as its panel draws it: for Send, which asks it where it
 * cannot go on and says it as the list does (DESIGN.md §8 "Chat's composer"). While it is not read no thread is drawn.
 * A send is pressed only on a list read, so Send reads it unread only when the window's feed starts again under the
 * send. A fieldd restart never does that: it replaces the window's document, and the send with it (main's boot
 * fence). Within one document the feed starts once, so today that only guards a feed restarted in place. */
export function sparksReadingNow(): SparksReading["state"] {
  return state.reading.state;
}

/** The board's row for `runtimeRunId` as the feed reads it now, or null while the board does not hold it (or is not
 * read): what Jump to and the card's Show read at the press (TH-2, `reveal-run.ts`). */
export function boardRowNow(runtimeRunId: string): AgentFieldRow | null {
  const rows = state.rows;
  if (rows === null || rows === "failed") return null;
  return rows.find((row) => row.runtimeRunId === runtimeRunId) ?? null;
}

/** The field board's rows as the window reads them now (`useBoardRows`, outside React). */
export function boardRowsNow(): BoardRows {
  return state.rows;
}

/** Hear every reading the feed publishes, outside React. The answer stops it. */
export function followSparksFeed(heard: () => void): () => void {
  return subscribe(heard);
}

/** `spark`'s entry as the feed reads it now, or null while the list does not hold it. */
export function sparkEntryNow(spark: SparkId): SparkEntry | null {
  return state.reading.state === "ready"
    ? (state.reading.entries.find((entry) => entry.spark.id === spark) ?? null)
    : null;
}

/** For Send (SP-1d; DESIGN.md §8 "Chat's composer"): `spark`'s entry once `test` holds for it, heard as the feed
 * publishes — never polled — or null after `timeoutMs`. */
export function whenSparkEntry(
  spark: SparkId,
  test: (entry: SparkEntry) => boolean,
  timeoutMs: number,
): Promise<SparkEntry | null> {
  const held = (): SparkEntry | null => {
    const entry = sparkEntryNow(spark);
    return entry !== null && test(entry) ? entry : null;
  };
  const now = held();
  if (now !== null) return Promise.resolve(now);
  return new Promise((resolve) => {
    const stop = subscribe(() => {
      const entry = held();
      if (entry === null) return;
      clearTimeout(timer);
      stop();
      resolve(entry);
    });
    const timer = setTimeout(() => {
      stop();
      resolve(null);
    }, timeoutMs);
  });
}

/** The person's live sessions, each by its two filing keys; a spark's own session is not one of them. */
function personSessionsOf(rows: readonly AgentFieldRow[]): RunProfileFacts[] {
  return rows
    .filter((row) => row.alive && row.spark === undefined)
    .map(({ profileSet, profileId }) => ({ profileSet, profileId }));
}

/** The needs no news now: those of `before` that still stand, and after a first reading the ones it found (standing
 * now, not on the reading before it). Kept as it was while nothing changed. */
function noNewsOf(
  before: ReadonlySet<string>,
  last: ReadonlySet<string>,
  standing: ReadonlySet<string>,
  first: boolean,
): ReadonlySet<string> {
  const next = new Set(
    [...standing].filter((need) => before.has(need) || (first && !last.has(need))),
  );
  return next.size === before.size && [...next].every((need) => before.has(need)) ? before : next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
