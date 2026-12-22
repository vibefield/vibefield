import type { AgentRecordedLanesResult } from "@vibefield/contracts";
import type { MonitorHistory } from "@vibefield/puppeteer-view-sdk";
import { HISTORY_WINDOW_MS, keepPast, lendHistory } from "@vibefield/puppeteer-view-sdk/host";
import type { MonitorEndedRow, MonitorPastSnapshot } from "@vibefield/puppeteer-view-sdk/model";
import { projectColourFor } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { MonitorPalette } from "@vibefield/puppeteer-views";
import { useEffect, useMemo, useRef, useState } from "react";
import { sdkOsMark } from "./model-board";
import { lendEndedLanes, type RecordedSessionRow } from "./open-ended-lane";

// TL (docket v9, RULED 2026-10-09; B-D6 (a); TIMELINE SHAPES v2) — THE
// RECORD'S PAST, LENT TO A VIEW (capability `history`). The backend beside the
// runtime derives each lane's past from rosettad's record (`agent.recordedLanes`);
// this window only reads it, keeps it, and colours and recedes its ended lanes
// as it does the model's rows (L7).
//
// When it reads (PF6): only while the mounted view's MANIFEST declares
// `capabilities.optional: ['history']` — the view asks nothing itself — over the
// fixed day `[now − 24 h, now]` (T2). A closed Godview unmounts this hook with
// the stage; a switched-away view stops the reads.
//
// Identity (v2 item 5): the snapshot is kept as the SAME object while a re-read
// brings nothing new (`keepPast`; a changed `readAt` alone is nothing new), and
// the view's `MonitorHistory` is built from it once — never per publish — so
// the capabilities memo, and the view's caches keyed on it, hold.
//
// Re-reads (v2 item 8): a row leaving the model reads again after
// HISTORY_LEFT_DEBOUNCE_MS (its ended lane appears in a second, not thirty); a
// row's status moving past its seam, or a new agent row, at most every
// HISTORY_REFRESH_MIN_MS (the view draws "not recorded" between the seam and a
// newer status until then). ONE re-read is pending at a time and a later
// publish never drops it or puts it off: a leaving takes a pending read with
// it, a seam or an arrival is served by the one already wanted.
//
// This desktop's mark: `device.self` never travels, and which desktop is here
// is learned by asks of its own (the roster's row, else the board's first
// desktop), which nothing orders before the past's answer. So the snapshot is
// kept as it was read, and the mark is said over it from `here`: once per
// snapshot and once when `here` arrives — never per publish, never by a new
// read — and the SAME object when no lane's mark moves.
//
// Honest states (v2 items 3, 9): before the first answer the capability is
// absent (the view draws today's floor). A record that cannot be read now is
// lent as `unavailable` with its words — unless a good past was read before,
// which is KEPT, marked `partial` with one sentence, never emptied. A desktop
// that keeps no record (the door's NOT_FOUND `no-record`) lends nothing, and is
// not asked again.

/** The floor between two reads the rows' seams ask for. */
export const HISTORY_REFRESH_MIN_MS = 30_000;
/** How long a row's leaving waits for others before the past is read again. */
export const HISTORY_LEFT_DEBOUNCE_MS = 1_000;

/** The sentence a kept past carries when the record could not be read again. */
export const KEPT_PAST_DETAIL =
  "The record could not be read again; this is the last of it that was read.";

/** The backend's door, as the window reads it (`doors.ts` `recordedLanesPortOver`). */
export interface RecordedLanesPort {
  read(window: { sinceMs: number; untilMs: number }): Promise<AgentRecordedLanesResult>;
  /** TV-8 — which of the index's sessions these native ids are (`index.sessions`'
   * lookup): what an ended lane opens in History by (`open-ended-lane.ts`). A
   * refusal propagates, and is said. */
  sessions(nativeSessionIds: readonly string[]): Promise<readonly RecordedSessionRow[]>;
  /** HR-V3 (2026-11-27) — whether an agent's sessions from outside VibeField are brought in, by its catalog id
   * (`index.bulks`: its `outside` bulk `waiting` is not; `undefined` where History cannot say). An ended lane with no
   * recorded session asks it (`open-ended-lane.ts`, the unseen line); a door without it keeps today's refusal. */
  broughtIn?(agent: string): Promise<boolean | undefined>;
}

/** The backend's answer as the SDK's snapshot: the OS mark kept only when it is
 * the SDK's word, and NO lane marked this desktop's yet — `device.self` never
 * travels, and this reader says it afterwards (`selfMarked`), because which
 * desktop is here may not be known when the answer comes. */
export function snapshotFrom(answer: AgentRecordedLanesResult): MonitorPastSnapshot {
  return {
    ...answer,
    ended: answer.ended.map((lane) => ({
      ...lane,
      device: {
        id: lane.device.id,
        name: lane.device.name,
        ...(sdkOsMark(lane.device.os) !== undefined ? { os: sdkOsMark(lane.device.os) } : {}),
        self: false,
      },
    })),
  } as MonitorPastSnapshot;
}

/**
 * `device.self` said by this reader, as it says it for the model's rows (`modelRowFrom`): a lane is this desktop's
 * when its device is `here`. The SAME snapshot when no lane's mark moves (no lane is here's, or `here` is not known),
 * so identity holds.
 */
export function selfMarked(
  snapshot: MonitorPastSnapshot,
  here: string | undefined,
): MonitorPastSnapshot {
  let moved = false;
  const ended = snapshot.ended.map((lane) => {
    const self = lane.device.id === here;
    if (lane.device.self === self) return lane;
    moved = true;
    return { ...lane, device: { ...lane.device, self } };
  });
  return moved ? { ...snapshot, ended } : snapshot;
}

/** A refusal the door means as "there is no record here", not "not now". */
export function isNoRecord(error: unknown): boolean {
  const data = (error as { rpc?: { data?: { kind?: string; details?: { state?: string } } } })?.rpc
    ?.data;
  const direct = error as { kind?: string; details?: { state?: string } };
  const kind = data?.kind ?? direct?.kind;
  const state = data?.details?.state ?? direct?.details?.state;
  return kind === "NOT_FOUND" && state === "no-record";
}

/** The desktop an ended lane lives on, as `deviceOfRow` says it for a live row. */
function deskOf(lane: MonitorEndedRow, here: string | undefined): string | undefined {
  return lane.device.self ? here : lane.device.id;
}

/**
 * The past narrowed to the chosen desktop, as the live rows are (`narrowToDevice`): the ended lanes elsewhere leave
 * the snapshot BEFORE it is lent. The SAME snapshot when nothing is narrowed or nothing leaves, so identity holds.
 */
export function narrowPast(
  snapshot: MonitorPastSnapshot,
  desk: string | null,
  here: string | undefined,
): MonitorPastSnapshot {
  if (desk === null) return snapshot;
  const kept = snapshot.ended.filter((lane) => deskOf(lane, here) === desk);
  return kept.length === snapshot.ended.length ? snapshot : { ...snapshot, ended: kept };
}

/** What moves a re-read: which agent rows the model holds, and when each one's
 * current status began. */
export function historyRowsKey(
  rows: readonly { readonly id: string; readonly kind: string; readonly statusSince: number }[],
): string {
  return rows
    .filter((row) => row.kind === "agent")
    .map((row) => `${row.id}@${row.statusSince}`)
    .join("\n");
}

function parseRowsKey(key: string): Map<string, number> {
  const rows = new Map<string, number>();
  if (key === "") return rows;
  for (const line of key.split("\n")) {
    const at = line.lastIndexOf("@");
    rows.set(line.slice(0, at), Number(line.slice(at + 1)));
  }
  return rows;
}

export interface MonitorHistoryOptions {
  /** absent: this door has no record (the catalog, an older fieldd) */
  readonly port: RecordedLanesPort | undefined;
  /** the mounted view declares `history` (`viewWantsHistory`) */
  readonly wants: boolean;
  readonly rows: readonly {
    readonly id: string;
    readonly kind: string;
    readonly statusSince: number;
  }[];
  /** this desktop's id: the rows whose `device.self` is true */
  readonly here: string | undefined;
  readonly palette: Pick<MonitorPalette, "tint" | "neutral">;
  /** the window's rule for a lane drawn faint — the RECEDING filters (the chosen profile: the profiles column's ring,
   * one state with Live now's profile token, SE-D2); keep it stable */
  readonly receded: (lane: MonitorEndedRow) => boolean;
  /** the chosen desktop (Live now's desktop token in the Peek's field, SE-D1), which NARROWS: an ended lane elsewhere
   * leaves, as a live row does. Null: all */
  readonly desk: string | null;
  /** test seam */
  readonly now?: (() => number) | undefined;
}

/** `capabilities.history` for the mounted view, read only while it declares it. */
export function useMonitorHistory(options: MonitorHistoryOptions): MonitorHistory | undefined {
  const { port, wants, rows, here, palette, receded, desk } = options;
  const now = options.now ?? Date.now;
  const asking = wants && port !== undefined;
  /** the snapshot as read, kept as one object while nothing moves; no lane says `self` in it (`selfMarked`) */
  const [snapshot, setSnapshot] = useState<MonitorPastSnapshot | undefined>(undefined);
  /** the door said there is no record here: lend nothing, ask no more */
  const [noRecord, setNoRecord] = useState(false);
  /** bumped to read again */
  const [generation, setGeneration] = useState(0);
  // The rows are watched only while a read could follow, and walked once per
  // publish: no view pays for a past it does not draw, and a desktop with no
  // record pays nothing. Undefined: not watching.
  const watching = asking && !noRecord;
  const rowsKey = useMemo(() => (watching ? historyRowsKey(rows) : undefined), [watching, rows]);
  const lastRead = useRef(0);
  const lastGood = useRef<MonitorPastSnapshot | undefined>(undefined);
  const nowRef = useRef(now);
  nowRef.current = now;
  const seams = useRef<ReadonlyMap<string, number>>(new Map());
  /** the one re-read the rows asked for and that has not begun */
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // a new door forgets what the old one said, and what was wanted of it; so does a closed stage
  useEffect(() => {
    setNoRecord(false);
    setSnapshot(undefined);
    lastGood.current = undefined;
    return () => {
      clearTimeout(again.current);
      again.current = undefined;
    };
  }, [port]);

  // read: at once while the view asks, again for each generation the rows asked for
  useEffect(() => {
    if (!asking || noRecord) {
      if (!asking) {
        setSnapshot(undefined);
        lastGood.current = undefined;
      }
      return;
    }
    const untilMs = nowRef.current();
    const window = { sinceMs: untilMs - HISTORY_WINDOW_MS, untilMs };
    let live = true;
    lastRead.current = untilMs;
    const keep = (next: MonitorPastSnapshot): void => {
      setSnapshot((previous) => keepPast(previous, next));
    };
    // a record that cannot be read now: the last good past stays, said partial
    const fail = (unavailable: MonitorPastSnapshot): void => {
      const good = lastGood.current;
      keep(
        good === undefined ? unavailable : { ...good, state: "partial", detail: KEPT_PAST_DETAIL },
      );
    };
    port!.read(window).then(
      (answer) => {
        if (!live) return;
        const next = snapshotFrom(answer);
        if (next.state === "unavailable") {
          fail(next);
          return;
        }
        lastGood.current = next;
        keep(next);
      },
      (error: unknown) => {
        if (!live) return;
        if (isNoRecord(error)) {
          setNoRecord(true);
          setSnapshot(undefined);
          return;
        }
        fail({
          ...window,
          readAt: untilMs,
          fidelity: "bounds",
          state: "unavailable",
          detail: "The record of past runs could not be read",
          live: [],
          ended: [],
        });
      },
    );
    return () => {
      live = false;
    };
  }, [port, asking, noRecord, generation]);

  // the seams the snapshot was read at, for the rows' movement below
  useEffect(() => {
    seams.current = new Map((snapshot?.live ?? []).map((lane) => [lane.id, lane.seamAt]));
  }, [snapshot]);

  // the rows moved while the view asks: a row left → read again within a
  // second; a seam moved or a row arrived → no sooner than the floor. The rows
  // a watch begins with are its baseline: the read that began it holds them.
  const watched = useRef<string | undefined>(undefined);
  useEffect(() => {
    const before = watched.current;
    watched.current = rowsKey;
    const readAgainIn = (wait: number): void => {
      clearTimeout(again.current);
      again.current = setTimeout(() => {
        again.current = undefined;
        setGeneration((value) => value + 1);
      }, wait);
    };
    if (rowsKey === undefined) {
      // the watch ended (the view went, or the door has no record): nothing is wanted
      clearTimeout(again.current);
      again.current = undefined;
      return;
    }
    if (before === undefined || before === rowsKey) return;
    const was = parseRowsKey(before);
    const is = parseRowsKey(rowsKey);
    if ([...was.keys()].some((id) => !is.has(id))) {
      // a leaving waits a second for others leaving with it, and takes a read already wanted with it
      readAgainIn(HISTORY_LEFT_DEBOUNCE_MS);
      return;
    }
    // a read already wanted serves a seam or an arrival too, and neither puts it off
    if (again.current !== undefined) return;
    const moved = [...is].some(([id, since]) => {
      if (!was.has(id)) return true;
      const seam = seams.current.get(id);
      return seam !== undefined && since > seam;
    });
    if (moved) {
      readAgainIn(Math.max(0, lastRead.current + HISTORY_REFRESH_MIN_MS - nowRef.current()));
    }
  }, [rowsKey]);

  const tintL = palette.tint.l;
  const tintC = palette.tint.c;
  const neutral = palette.neutral;
  // this desktop's mark first, keyed on the snapshot's identity and `here`: an
  // answer read before `here` was known is marked the moment it is, with no new read
  const marked = useMemo(
    () => (snapshot === undefined ? undefined : selfMarked(snapshot, here)),
    [snapshot, here],
  );
  // then the narrowing filter, keyed on the marked snapshot's identity and the choice
  const narrowed = useMemo(
    () => (marked === undefined ? undefined : narrowPast(marked, desk, here)),
    [marked, desk, here],
  );
  // built once per narrowed snapshot (and per theme or receding filter), never per publish
  const history = useMemo(() => {
    if (!asking || noRecord || narrowed === undefined) return undefined;
    const colourFor = projectColourFor({ tint: { l: tintL, c: tintC }, neutral });
    return lendHistory(narrowed, { colourFor, receded });
  }, [asking, noRecord, narrowed, tintL, tintC, neutral, receded]);
  // TV-8 — what the view is lent, an opening is lent too (`openEndedLane`): the
  // same lanes, and the door that read them. Keyed on the lent object, so it
  // moves only when the past does; taken back when the past or the stage goes.
  useEffect(
    () =>
      history === undefined || port === undefined
        ? undefined
        : lendEndedLanes({ ended: history.ended, port }),
    [history, port],
  );
  return history;
}
