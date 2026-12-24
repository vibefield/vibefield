import { type Entity, PrefabId } from "@vibecook/ice";
import type { SparkId } from "@vibefield/contracts";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { sparkEntryNow, useSparksReading } from "../../../chat/sparks-feed";
import { rootToken } from "../../../frame/cards/press/press-colours";
import { openSparkChat } from "../../../frame/spark-chat-door";
import { useCovered } from "../../../frame/view-state";
import { useAppTheme } from "../../../theme";
import { useReducedMotion } from "../bar/bar-motion";
import { currentDesk, plainWords } from "../desk-door";
import { peersHidden } from "../peers/peers-model";
import { useBoardFacts } from "../pegboard/board-door";
import { AtWorkView } from "./AtWorkView";
import { createAtWorkDesk } from "./at-work-desk";
import {
  type AtWorkLayer,
  atWorkPassDeclined,
  countAtWorkRender,
  createAtWorkLayer,
  lentAtWorkSeed,
} from "./at-work-layer";
import { atWorkHostPass } from "./at-work-pass";
import { type AtWorkBoard, useAtWorkBoard } from "./at-work-store";
import {
  type AtWorkChipParts,
  type AtWorkChipState,
  type AtWorkWordSources,
  atWorkChipOf,
  atWorkNamesOf,
} from "./at-work-words";

// AT WORK ON THE MAT, in the desk (item 550, 2026-11-18; GP-6e, 2026-12-04; DESIGN.md §8 "At work on the mat").
// Mounted as `<Desk>`'s child, before the peers, so it lies in the desk's own box under them. It makes the at-work
// layer (`at-work-layer.ts`: what the marks keep, their DOM, the live star's stage) and its keeper on the mounted desk
// (`at-work-desk.ts`: the marks' pass asked of the desk at its first mark — `atWorkHostPass`, drawn in the desk's own
// frame — and the DOM form's step where the pass cannot draw), hands the layer its verdict, the person's reduced motion
// and the app's theme, and renders the view (`AtWorkView.tsx`) only when its SHAPE moves — an element coming or going,
// the form, the verdict — never per frame: the layer writes every place imperatively. The layer stands hidden as the
// peers' does (`peersHidden`): while the desk does not draw, under a cover, while the board is out; never by a peer's
// idle. The names read the board the applier publishes (`atWorkStore`), each spark as Chat's list holds it — its name,
// its seed and its status, the one its star wears (DESIGN.md §2.10: one status on every surface, never one mapped from
// its row) — and an object's name the bar's words for its type (§9: ‹object› as the bar says it). The marks ask for no
// frame at rest (§6 "At rest", M5), so a publish of Chat's list that moves a spark at work on this board — read at
// last, a spark's own new status — touches the layer once (the desk woken for one frame), and a publish that moves none
// of them asks nothing. A press on a spark's own star, or its chip, asks the frame for that spark's chat (SA-8,
// 2026-12-24; `spark-chat-door.ts`), which opens nothing while no frame lends its way in.

/** A spark as Chat's list holds it: its name for the words, its seed for its star, its status for both. */
export interface AtWorkSparkKnown {
  readonly name: string;
  readonly seed: number;
  readonly status: SparkStatus;
}

/** A spark's status as Chat's list holds it now, or null while the list does not hold it (DESIGN.md §2.10): the
 * marks' read, made as they step, outside React's render. */
const sparkStatusNow = (spark: SparkId): SparkStatus | null => sparkEntryNow(spark)?.status ?? null;

/** Item 550 (2026-11-18): what the marks read of the sparks at work on `board`, as one key — a spark's own run's
 * seed and status as Chat's list holds them (its star wears both), a crew run's spark's seed alone (its printed star
 * wears no status). It moves when one of them is read, or a spark's own status changes, and never for a crew spark's
 * status or a spark that is not on the board. PURE. */
export function atWorkSparksKey(
  board: AtWorkBoard,
  known: ReadonlyMap<string, AtWorkSparkKnown>,
): string {
  const ids = new Set<string>();
  const own = new Set<string>();
  for (const object of board.objects.values()) {
    for (const row of object.agents) {
      if (row.spark !== undefined) {
        ids.add(row.spark);
        own.add(row.spark);
      }
      if (row.startedBy !== undefined) ids.add(row.startedBy);
    }
  }
  return [...ids]
    .sort()
    .map((id) => {
      const spark = known.get(id);
      if (spark === undefined) return id;
      return own.has(id) ? `${id}:${spark.seed}:${spark.status}` : `${id}:${spark.seed}`;
    })
    .join("|");
}

/** The layer the sparks were last read for, and what it read of them then. */
interface SparksRead {
  readonly layer: Pick<AtWorkLayer, "touch">;
  readonly key: string;
}

/** Item 550 (2026-11-18): the layer touched ONCE when what the marks read of the sparks at work on `board` moves — a
 * spark read after the first draw, a spark's own new status (DESIGN.md §2.10; §6 "At rest": the marks ask no frame at
 * rest, so Chat's publish must wake the desk) — never at its mount, whose first frame reads them, and never for a
 * publish that moves none of them (M5). */
export function useAtWorkSparkWake(
  layer: Pick<AtWorkLayer, "touch">,
  board: AtWorkBoard,
  known: ReadonlyMap<string, AtWorkSparkKnown>,
): void {
  const key = useMemo(() => atWorkSparksKey(board, known), [board, known]);
  const last = useRef<SparksRead | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = { layer, key };
    if (was !== null && was.layer === layer && was.key !== key) layer.touch();
  }, [layer, key]);
}

/** An object's name as the bar says it (its type's words on this mount), or null for one the desk does not hold. */
function thingOf(key: string): string | null {
  const desk = currentDesk();
  if (desk === null) return null;
  const { world } = desk.engine;
  const e = desk.engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
  if (e === undefined || !world.isAlive(e)) return null;
  const type = world.get(e, PrefabId)?.id;
  if (typeof type !== "string") return null;
  return (desk.words ?? plainWords)(type).title;
}

export function AtWorkOnTheMat({
  drawing,
  docId,
}: {
  drawing: boolean;
  /** the board the stage shows (CanvasStage's `docId`); none: no marks */
  docId?: string | undefined;
}): ReactElement {
  const covered = useCovered();
  const facts = useBoardFacts();
  const hidden = peersHidden({ drawing, covered, boardOut: facts?.open === true });
  const reduced = useReducedMotion();
  const theme = useAppTheme().resolved;
  const sparks = useSparksReading();
  const board = useAtWorkBoard(docId ?? "");

  // the sparks as Chat's list holds them: a name for the words, a seed for a star, a status for both
  const known = useMemo(() => {
    const byId = new Map<string, AtWorkSparkKnown>();
    if (sparks.state === "ready")
      for (const entry of sparks.entries)
        byId.set(entry.spark.id, {
          name: entry.spark.name,
          seed: entry.spark.face.seed,
          status: entry.status,
        });
    return byId;
  }, [sparks]);
  const knownRef = useRef(known);
  knownRef.current = known;
  /** a spark's face seed: one door for the layer and the view alike, read as Chat reads it now, else a smoke's lent one
   * (the product lends none) */
  const seedOf = useCallback(
    (spark: SparkId): number | null => knownRef.current.get(spark)?.seed ?? lentAtWorkSeed(spark),
    [],
  );

  const layer = useMemo(
    () =>
      createAtWorkLayer({
        now: () => performance.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
        token: rootToken,
        sparkSeed: seedOf,
        sparkStatus: sparkStatusNow,
      }),
    [seedOf],
  );
  // the keeper on the mounted desk: the pass asked at its first mark (a smoke's DOM row declines it)
  const desk = useMemo(
    () =>
      createAtWorkDesk({
        layer,
        now: () => performance.now(),
        program: atWorkHostPass,
        declined: atWorkPassDeclined,
      }),
    [layer],
  );
  useEffect(() => desk.attach(), [desk]);
  // a layer this mount made is let go with it
  useEffect(() => () => layer.dispose(), [layer]);
  useLayoutEffect(() => layer.setHidden(hidden), [layer, hidden]);
  useLayoutEffect(() => layer.setReducedMotion(reduced), [layer, reduced]);
  // the tokens read again once a theme's turn has reached the root
  useEffect(() => layer.setTheme(theme), [layer, theme]);
  const shape = useSyncExternalStore(layer.subscribe, layer.shape, layer.shape);
  useAtWorkSparkWake(layer, board, known);

  const sources = useMemo<AtWorkWordSources>(
    () => ({
      sparkName: (spark) => known.get(spark)?.name ?? null,
      thingOf,
      sparkStatus: (spark) => known.get(spark)?.status ?? null,
    }),
    [known],
  );
  const names = useMemo(() => atWorkNamesOf(board, sources), [board, sources]);
  const chipOf = (key: string, run: string, state: AtWorkChipState): AtWorkChipParts | null => {
    const row = board.objects.get(key)?.agents.find((agent) => agent.run === run);
    return row === undefined ? null : atWorkChipOf(row, state, sources);
  };

  countAtWorkRender();
  return (
    <AtWorkView
      shape={shape}
      names={names}
      chipOf={chipOf}
      seedOf={seedOf}
      nameOf={sources.sparkName}
      onOpenSpark={openSparkChat}
      theme={theme}
      refOf={layer.ref}
      stageRef={layer.host}
    />
  );
}
