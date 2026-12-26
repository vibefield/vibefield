import type { AgentModelSelection } from "@vibefield/contracts";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  bloomOf,
  type Destination,
  dragLabelOf,
  faceOf,
  landing,
} from "../frame/cards/card-landing";
import { type CardTargets, cardTargets, cornerOf, TARGET_LAYER } from "../frame/cards/card-targets";
import { paneTextOf } from "../frame/cards/card-text";
import type { Card } from "../frame/cards/cards-model";
import { OUTCOME_WORDS } from "../frame/cards/cards-words";
import { readyFace } from "../frame/cards/face-ready";
import { type FrameSurface, foldSurface } from "../frame/frame-surface";
import { sayOnLine } from "../frame/line-door";
import { agentChipMenuOf, menuRowId, modelsOf } from "./agent-chip-menu";
import { type AtRow, atDefaultHot, atMove, atRow, atRowsOf } from "./at-rows";
import { type AtShown, ChatComposerView } from "./ChatComposerView";
import {
  type AgentChip,
  atQueryBefore,
  type DraftChip,
  type DraftMessage,
  type DraftPart,
  draftAfterSend,
  draftBlank,
  draftCarried,
  draftMessage,
  draftOffset,
  draftSendable,
  draftStills,
  insertChipAt,
  normalizeDraft,
  type SendCarried,
  spliceDraft,
} from "./composer-draft";
import {
  atAnchor,
  atLeftAt,
  caretOf,
  caretPlace,
  insertPlainText,
  placeCaret,
  readEditor,
} from "./composer-editor";
import { type ModelsReading, modelWords, type NewSparkPort } from "./new-spark";
import type { ProfileSets } from "./profile-sets";
import type { SparkEntry } from "./spark-status";
import { useBoardRows } from "./sparks-feed";
import { sendNote, type ThreadSendOutcome } from "./thread-send";

// CHAT'S COMPOSER, THE CONTROLLER (SP-1d; DESIGN.md §8 "Chat's composer"; LN-D3). It owns what the composer does — the
// draft and its chips, @'s list and its hot row, an agent's menu, Send, and the hand's place for cards on it — and
// nothing it shows, which is `ChatComposerView`'s. Which of the frame's surfaces is open is not its own: @'s list is
// the frame's surface `at`, and this asks the one owner (FieldView, `frame-surface.ts`).
//
// The draft is an editor (D1: chips inline in the sentence), so while a person types the editor's DOM is the truth:
// every input is read back into parts, and the controller writes parts back only when it changes the draft itself — a
// chip landing, an @ taken, a model chosen, a send — by handing the view a new seed and a new revision, after which
// the caret is put where the change leaves it. Restored from the line's controller in git
// (`0e2ad08bc:packages/field-app/src/frame/Composer.tsx`, its editor, @ and send halves); its create, its keys, Send
// to…'s landing and its clipboard road did not come back. The draft is the thread's, and Chat keeps it (`parked`, the
// one copy): every change of it is parked there (`onPark`), and on unmount, so leaving the thread or Chat keeps it; a
// send's clearing is made there, to the draft as the thread holds it then; and the editor follows a draft the thread
// holds that this composer did not write — a send that was queued after the thread was left and chosen again.

/** What @'s rows read: the Agent Profiles fieldd offers, which the thread's controller reads (`useProfileSets`), and an
 * agent's own picker, which the composer reads (the New spark sheet's doors). Its agents are said by the catalog's
 * labels, so `agent.providers` is not read. */
export type ComposerPort = Pick<NewSparkPort, "profileSets" | "models">;

export interface ChatComposerProps {
  /** the spark whose thread this is: who a message goes to */
  entry: SparkEntry;
  /** Chat is the view: the composer is the hand's place for cards while it is */
  active: boolean;
  /** the thread's draft as Chat keeps it: drawn at mount, and followed when it changes from outside. It is the one
   * copy, so an array this composer did not park is a new draft: hand back what `onPark` kept, never a fresh one */
  parked: readonly DraftPart[];
  /** the draft changed here (and on unmount), or — a function of the thread's draft as it stands — a send's clearing:
   * the thread keeps the result */
  onPark: (next: SetStateAction<readonly DraftPart[]>) => void;
  /** the frame's open surface, from its one owner */
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  /** the Agent Profiles @'s rows read, as the thread's controller reads them (`useProfileSets`): @ opening asks
   * again */
  profiles: ProfileSets;
  /** an agent's own picker, read as its menu opens */
  port: Pick<ComposerPort, "models">;
  /** Send, queued to the thread's spark as yours (`thread-send.ts`, over Chat's world; TH-1): null while another act
   * holds the thread, which turns the press away (Chat's one guard), so nothing is said and the draft stays */
  send: (
    message: DraftMessage,
    stills: readonly string[],
    carried?: SendCarried,
  ) => Promise<ThreadSendOutcome | null>;
  /** another act holds this thread — a send into it, Send's or a starter's, or a wake (Chat's one at a time per
   * thread): Send waits, busy, as for its own */
  threadSending?: boolean | undefined;
  /** where an outcome is said (undefined: the line's note) */
  say?: ((text: string) => boolean) | undefined;
  /** CP-3 — counted: each time it moves, the draft takes the keyboard, its caret where it last stood (a needs-you card
   * that held the keyboard left, and none took its place: DESIGN.md §8 "Chat's thread", the keyboard) */
  takeKeyboard?: number | undefined;
  /** the hand's registry of places (undefined: the window's) */
  targets?: CardTargets | undefined;
}

let chipSeq = 0;
const nextChipId = (): string => {
  chipSeq += 1;
  return `chip-${chipSeq}`;
};

/** The chips a draft holds, by id: what the editor reads its chips' elements back into. */
function chipsOf(parts: readonly DraftPart[]): Map<string, DraftChip> {
  const chips = new Map<string, DraftChip>();
  for (const part of parts) if (part.kind === "chip") chips.set(part.chip.id, part.chip);
  return chips;
}

/** How many places a draft is long, as the caret moves. */
const placesIn = (parts: readonly DraftPart[]): number => draftOffset(parts, parts.length, 0);

/** The agent's menu while it stands in @'s box: whose chip, its hot model row, and where the box grew from. */
interface MenuOpen {
  readonly chip: string;
  readonly hot: string | null;
  readonly left: number;
}

export function ChatComposer({
  entry,
  active,
  parked,
  onPark,
  surface,
  onSurfaceChange,
  profiles,
  port,
  send,
  threadSending = false,
  say = sayOnLine,
  targets = cardTargets,
  takeKeyboard = 0,
}: ChatComposerProps): ReactElement {
  const { spark } = entry;
  const name = spark.name;
  const boxRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const chips = useRef<Map<string, DraftChip>>(chipsOf(parked));
  const pendingCaret = useRef<number | null>(null);
  /** the caret the draft last held, wherever the focus went since: a card played on the composer lands there */
  const caretMemo = useRef<number | null>(null);
  /** the editor is being drawn again: the blur its old element gives is not the person leaving it */
  const redrawing = useRef(false);
  const [seed, setSeed] = useState<readonly DraftPart[]>(parked);
  const [revision, setRevision] = useState(0);
  const [parts, setParts] = useState<readonly DraftPart[]>(() => normalizeDraft(parked));
  const [at, setAt] = useState<{ readonly query: string; readonly left: number } | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuOpen | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const live = useRef(true);

  // ── THE DRAFT IS THE THREAD'S: parked on every change, and as the composer goes; followed when it changes from
  // outside ──
  const onParkRef = useRef(onPark);
  onParkRef.current = onPark;
  const partsRef = useRef(parts);
  partsRef.current = parts;
  /** the drafts this composer parked, or took from the thread: the thread handing one back is no change to follow,
   * however its parks and its keystrokes interleave */
  const known = useRef(new WeakSet<readonly DraftPart[]>([parked]));
  const park = useCallback((next: readonly DraftPart[]) => {
    if (known.current.has(next)) return;
    known.current.add(next);
    onParkRef.current(next);
  }, []);
  useEffect(() => park(parts), [park, parts]);
  const surfaceRef = useRef(surface);
  surfaceRef.current = surface;
  const onSurfaceChangeRef = useRef(onSurfaceChange);
  onSurfaceChangeRef.current = onSurfaceChange;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      park(partsRef.current);
      // a thread left with @ open leaves no @ standing over the next
      if (surfaceRef.current === "at") onSurfaceChangeRef.current(null);
    };
  }, [park]);

  // ── WHAT @ OFFERS: the profiles as Chat reads them, asked again each time @ opens (`profile-sets.ts`), and an
  // agent's picker as its menu opens ──
  const sets = profiles.sets;
  const askProfiles = profiles.ask;
  const [models, setModels] = useState<ReadonlyMap<string, ModelsReading>>(new Map());
  const rows = useBoardRows();
  const list = useMemo(
    () => atRowsOf({ spark, query: at?.query ?? "", sets, rows }),
    [spark, at, sets, rows],
  );
  const pointed = atRow(list, hot);
  const hotId = pointed !== null ? hot : atDefaultHot(list);

  // ── AN AGENT'S MENU, in @'s box: the New spark sheet's agent menu for the one agent (CH-D5 A) ──
  const menuChip = menu === null ? undefined : chips.current.get(menu.chip);
  const agentChip = menuChip?.kind === "agent" ? menuChip : undefined;
  const pickerKey = agentChip === undefined ? null : `${agentChip.agent}|${agentChip.profile.id}`;
  useEffect(() => {
    if (pickerKey === null || agentChip === undefined || models.has(pickerKey)) return;
    setModels((held) => new Map(held).set(pickerKey, { state: "reading" }));
    port.models(agentChip.agent, agentChip.profile.id).then(
      (answer) => setModels((held) => new Map(held).set(pickerKey, { state: "read", answer })),
      (error: unknown) =>
        setModels((held) =>
          new Map(held).set(pickerKey, {
            state: "failed",
            words: error instanceof Error ? error.message : String(error),
          }),
        ),
    );
  }, [agentChip, models, pickerKey, port]);
  const picker = pickerKey === null ? undefined : models.get(pickerKey);
  const selection = agentChip?.model?.selection;
  const chipMenu =
    agentChip === undefined ? undefined : agentChipMenuOf(agentChip, picker, menu?.hot ?? null);
  const model = chipMenu?.model;

  /** Brings a row of @'s box into it, where the window is too low for the whole box and it scrolls (a chat over another
   * view, SA-7): by the box's own scroll, so nothing around it moves. The first row brings what stands over it (the
   * group's words, the agent's name), the last what stands under it (Effort). 6 is the box's padding. */
  const showRow = useCallback((id: string | null) => {
    const box = boxRef.current?.querySelector<HTMLElement>(".vf-chat-at");
    const rows = [...(box?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    const row = rows.find((each) => each.dataset["row"] === id);
    if (box === null || box === undefined || row === undefined) return;
    const top = row === rows[0] ? 0 : row.offsetTop - 6;
    const foot = row === rows.at(-1) ? box.scrollHeight : row.offsetTop + row.offsetHeight + 6;
    box.scrollTop = Math.min(top, Math.max(box.scrollTop, foot - box.clientHeight));
  }, []);

  const atOpen = surface === "at" && (at !== null || agentChip !== undefined);
  const shownAt: AtShown | null = !atOpen
    ? null
    : chipMenu !== undefined && menu !== null
      ? {
          kind: "menu",
          left: menu.left,
          rows: chipMenu.rows,
          effort: chipMenu.effort,
          hot: chipMenu.hot,
        }
      : at === null
        ? null
        : { kind: "rows", left: at.left, list, hot: hotId };
  // The row Return takes stands in sight as the box opens and as its rows change, until one is pointed at. An arrow
  // brings its row in itself (`onKeyDown`); the pointer's is under it already, and a list that moved for it would move
  // under the wheel.
  const unmoved = shownAt?.kind === "menu" ? menu?.hot === null : pointed === null;
  const marked = shownAt !== null && unmoved ? shownAt.hot : null;
  const drawn = shownAt?.kind === "menu" ? chipMenu?.rows.length : list;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `drawn` says that the rows changed, which are read in the page
  useLayoutEffect(() => {
    if (marked !== null) showRow(marked);
  }, [marked, drawn, showRow]);

  // Another surface folded @'s list (the palette, a view change): the @ being typed is just text again.
  useEffect(() => {
    if (surface === "at") return;
    setAt(null);
    setMenu(null);
  }, [surface]);

  /** Gives the draft the keyboard, the caret where it last stood. */
  const focusDraft = useCallback(() => {
    const editor = editorRef.current;
    if (editor === null) return;
    editor.focus({ preventScroll: true });
    placeCaret(editor, caretMemo.current ?? Number.POSITIVE_INFINITY);
  }, []);

  /** Redraw the editor from `next` and put the caret `caret` places in (null: leave the keyboard where it is). */
  const redraw = useCallback((next: readonly DraftPart[], caret: number | null) => {
    pendingCaret.current = caret;
    redrawing.current = true;
    setSeed(next);
    setParts(normalizeDraft(next));
    setRevision((count) => count + 1);
  }, []);
  useLayoutEffect(() => {
    redrawing.current = false;
    const editor = editorRef.current;
    const caret = pendingCaret.current;
    if (editor === null || caret === null || revision === 0) return;
    pendingCaret.current = null;
    editor.focus();
    placeCaret(editor, caret);
  }, [revision]);

  // The keyboard stays in the composer when what held it goes with a commit (SA-7, 2026-12-26): a draft drawn anew is a
  // new editor, as what you sent leaves it. A browser gives the keyboard to nothing then, and what you type next is the
  // desk's. Read as this renders, while what holds it still stands.
  const holder = useRef<Element | null>(null);
  holder.current = boxRef.current?.contains(document.activeElement) ? document.activeElement : null;
  useLayoutEffect(() => {
    if (holder.current?.isConnected === false && document.activeElement === document.body)
      focusDraft();
  });

  // The thread's draft changed from outside — a send queued after this composer was drawn again in its place cleared
  // what it carried: the editor follows it, the keyboard left where it is.
  useEffect(() => {
    if (known.current.has(parked)) return;
    known.current.add(parked);
    // what a send carried goes from the draft's front, so the caret's place is counted from the draft's end
    if (caretMemo.current !== null) {
      const fromEnd = placesIn(partsRef.current) - caretMemo.current;
      caretMemo.current = Math.max(0, placesIn(parked) - fromEnd);
    }
    chips.current = chipsOf(parked);
    redraw(parked, null);
  }, [parked, redraw]);

  // asked to take the keyboard (CP-3): only when the count moves after the composer is up, never as it mounts
  const keyboardAsked = useRef(takeKeyboard);
  useEffect(() => {
    if (keyboardAsked.current === takeKeyboard) return;
    keyboardAsked.current = takeKeyboard;
    focusDraft();
  }, [takeKeyboard, focusDraft]);

  // the caret the draft last held: where a card played on the composer lands
  useEffect(() => {
    const onSelection = (): void => {
      const editor = editorRef.current;
      const selection = editor?.ownerDocument.getSelection();
      if (editor === null || editor === undefined || selection === null || selection === undefined)
        return;
      if (selection.rangeCount === 0 || !editor.contains(selection.anchorNode)) return;
      const place = caretPlace(readEditor(editor, chips.current));
      if (place !== null) caretMemo.current = place;
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  const closeAt = useCallback(() => {
    setAt(null);
    setHot(null);
    setMenu(null);
    if (surface === "at") onSurfaceChange(null);
  }, [onSurfaceChange, surface]);

  const onInput = useCallback(() => {
    const editor = editorRef.current;
    if (editor === null) return;
    const read = readEditor(editor, chips.current);
    setParts(normalizeDraft(read.parts));
    const place = caretPlace(read);
    if (place !== null) caretMemo.current = place;
    // writing folds an agent's menu; an @ typed opens @'s list in its box
    setMenu(null);
    const part = read.caret === null ? undefined : read.parts[read.caret.index];
    const typed =
      read.caret !== null && part?.kind === "text"
        ? atQueryBefore(part.text.slice(0, read.caret.offset))
        : null;
    const box = boxRef.current;
    if (typed !== null && read.caret !== null && box !== null) {
      setAt({ query: typed.query, left: atAnchor(box, editor, read.caret.offset - typed.at) });
      setHot(null);
      if (surface !== "at") {
        onSurfaceChange("at");
        askProfiles();
      }
    } else if (at !== null || surface === "at") closeAt();
  }, [askProfiles, at, closeAt, onSurfaceChange, surface]);

  /** The @ and what was typed after it, taken out of the draft — with a chip set in its place when one is given.
   * Returns the new parts and the caret. */
  const spliceAt = useCallback((chip?: DraftChip): { parts: DraftPart[]; caret: number } | null => {
    const editor = editorRef.current;
    if (editor === null) return null;
    const read = readEditor(editor, chips.current);
    const part = read.caret === null ? undefined : read.parts[read.caret.index];
    if (read.caret === null || part?.kind !== "text") return null;
    const typed = atQueryBefore(part.text.slice(0, read.caret.offset));
    if (typed === null) return null;
    const start = caretPlace({
      parts: read.parts,
      caret: { index: read.caret.index, offset: typed.at },
    });
    return {
      parts: spliceDraft(read.parts, read.caret.index, typed.at, read.caret.offset, chip),
      caret: (start ?? 0) + (chip === undefined ? 0 : 2),
    };
  }, []);

  /** Set a chip in the sentence where the caret is, or where it last stood, else at the draft's end. */
  const placeChip = useCallback(
    (chip: DraftChip) => {
      chips.current.set(chip.id, chip);
      const editor = editorRef.current;
      const read = editor === null ? { parts, caret: null } : readEditor(editor, chips.current);
      const memo = caretMemo.current;
      const where = read.caret ?? (memo === null ? null : caretOf(read.parts, memo));
      const next = insertChipAt(read.parts, where, chip);
      redraw(next.parts, next.caret);
    },
    [parts, redraw],
  );

  /** Set a chip taken from @'s list where the @ was (the @ and its query go), else as `placeChip` does. */
  const setChip = useCallback(
    (chip: DraftChip) => {
      chips.current.set(chip.id, chip);
      const fromAt = spliceAt(chip);
      if (fromAt === null) placeChip(chip);
      else redraw(fromAt.parts, fromAt.caret);
    },
    [placeChip, redraw, spliceAt],
  );

  /** A chip in the draft changed (an agent's model or effort): the editor is drawn again with it, the caret kept. */
  const updateChip = useCallback(
    (chip: DraftChip) => {
      chips.current.set(chip.id, chip);
      const editor = editorRef.current;
      if (editor === null) return;
      const read = readEditor(editor, chips.current);
      redraw(read.parts, caretPlace(read) ?? caretMemo.current);
    },
    [redraw],
  );

  const take = useCallback(
    (row: AtRow) => {
      if (row.kind === "session") {
        setChip({
          id: nextChipId(),
          kind: "session",
          session: row.session,
          agent: row.agent,
          label: row.label,
          handle: row.handle,
          project: row.project,
        });
        closeAt();
        return;
      }
      // an agent becomes a chip, and @'s list turns into its menu, in the list's own box (CH-D5 A)
      const chip: AgentChip = {
        id: nextChipId(),
        kind: "agent",
        agent: row.agent,
        label: row.label,
        profile: row.profile,
        named: row.pill !== null,
        model: null,
      };
      const left = at?.left ?? 8;
      setChip(chip);
      setAt(null);
      setHot(null);
      setMenu({ chip: chip.id, hot: null, left });
    },
    [at, closeAt, setChip],
  );

  /** A model of the agent's menu chosen (null: Its own model): its chip says it, its Effort at the model's own. */
  const chooseModel = useCallback(
    (modelId: string | null) => {
      if (agentChip === undefined) return;
      setMenu((open) => (open === null ? open : { ...open, hot: menuRowId(modelId) }));
      if (modelId === null) {
        if (agentChip.model !== null) updateChip({ ...agentChip, model: null });
        return;
      }
      if (agentChip.model?.selection.modelId === modelId) return;
      const chosen: AgentModelSelection = { modelId };
      const choice = modelsOf(picker).find((candidate) => candidate.id === modelId);
      updateChip({ ...agentChip, model: { selection: chosen, words: modelWords(choice, chosen) } });
    },
    [agentChip, picker, updateChip],
  );

  const chooseEffort = useCallback(
    (value: string) => {
      const control = model?.controls.find((candidate) => candidate.role === "effort");
      if (agentChip === undefined || selection === undefined || control === undefined) return;
      const next: AgentModelSelection = {
        ...selection,
        controls: { ...selection.controls, [control.id]: value },
      };
      updateChip({ ...agentChip, model: { selection: next, words: modelWords(model, next) } });
    },
    [agentChip, model, selection, updateChip],
  );

  /** The agent's menu folds, its chip as it stands. */
  const foldMenu = useCallback(() => {
    setMenu(null);
    onSurfaceChange(foldSurface(surface, "at"));
  }, [onSurfaceChange, surface]);

  // ── SEND (DESIGN.md §8 "Chat's composer"; TH-1): queued to the spark as yours, Send its Return ──
  const sendNow = useCallback(async () => {
    const sent = parts;
    if (sending.current || threadSending || !draftSendable(sent, null)) return;
    sending.current = true;
    setBusy(true);
    let outcome: ThreadSendOutcome | null;
    try {
      const message = draftMessage(sent);
      const stills = draftStills(sent);
      const carried = draftCarried(sent);
      outcome = await (carried === null ? send(message, stills) : send(message, stills, carried));
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
    if (outcome === null) return;
    // queued, the note says nothing: its bubble and its receipt say it
    const note = sendNote(outcome, name);
    if (note !== null) say(note);
    if (outcome.state !== "queued") return;
    // Sent: what it carried leaves the thread's draft as the thread holds it now — this editor's, parked first, or,
    // if the thread was left and chosen again while it ran, the one drawn in its place — and what was typed or added
    // meanwhile stays (changed within what was sent, it stays whole). The editor standing follows.
    if (live.current) park(partsRef.current);
    onParkRef.current((now) => draftAfterSend(sent, now));
  }, [park, parts, name, say, send, threadSending]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (atOpen && shownAt?.kind === "menu" && chipMenu !== undefined) {
        const { stops, hot: menuHot, effort } = chipMenu;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const index = stops.indexOf(menuHot);
          const next =
            event.key === "ArrowUp"
              ? Math.max(0, index - 1)
              : Math.min(stops.length - 1, index < 0 ? 0 : index + 1);
          const id = stops[next];
          if (id === undefined) return;
          setMenu((open) => (open === null ? open : { ...open, hot: id }));
          showRow(id);
          return;
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          if (effort === undefined) return;
          event.preventDefault();
          const on = effort.values.findIndex((value) => value.on);
          const step = event.key === "ArrowLeft" ? -1 : 1;
          const value = effort.values[Math.min(effort.values.length - 1, Math.max(0, on + step))];
          if (value !== undefined && !value.on) chooseEffort(value.id);
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          if (stops.includes(menuHot)) chooseModel(menuHot === "" ? null : menuHot);
          foldMenu();
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          foldMenu();
          return;
        }
      }
      if (atOpen && shownAt?.kind === "rows") {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const to = atMove(list, hotId, event.key === "ArrowUp" ? "up" : "down");
          setHot(to);
          showRow(to);
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const row = atRow(list, hotId);
          if (row !== null) take(row);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeAt();
          return;
        }
      }
      if (event.key === "Enter") {
        // Return sends; ⇧Return types nothing: the draft is one line
        event.preventDefault();
        if (!event.shiftKey) void sendNow();
        return;
      }
      // CB-2: Escape gives the keyboard back to the view
      if (event.key === "Escape") event.currentTarget.blur();
    },
    [
      atOpen,
      chipMenu,
      chooseEffort,
      chooseModel,
      closeAt,
      foldMenu,
      hotId,
      list,
      sendNow,
      showRow,
      shownAt?.kind,
      take,
    ],
  );

  /** × on a chip: it goes, and the caret stays where it was. An agent's chip pressed opens its menu again. */
  const onMouseDown = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const target = event.target as Element;
      const editor = editorRef.current;
      const box = boxRef.current;
      if (editor === null || box === null) return;
      const remove = target.closest?.("[data-chip-remove]")?.getAttribute("data-chip-remove");
      if (remove !== null && remove !== undefined) {
        event.preventDefault();
        const read = readEditor(editor, chips.current);
        const index = read.parts.findIndex(
          (part) => part.kind === "chip" && part.chip.id === remove,
        );
        if (index === -1) return;
        chips.current.delete(remove);
        if (menu?.chip === remove) foldMenu();
        redraw(
          normalizeDraft(read.parts.filter((_, i) => i !== index)),
          caretPlace({ parts: read.parts, caret: { index, offset: 0 } }),
        );
        return;
      }
      const pressed = target.closest?.<HTMLElement>('[data-chip="agent"]');
      const id = pressed?.dataset["chipId"];
      if (pressed === null || pressed === undefined || id === undefined) return;
      event.preventDefault();
      setAt(null);
      setHot(null);
      setMenu({ chip: id, hot: null, left: atLeftAt(box, pressed.getBoundingClientRect().left) });
      if (surface !== "at") onSurfaceChange("at");
    },
    [foldMenu, menu, onSurfaceChange, redraw, surface],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      event.preventDefault();
      const editor = editorRef.current;
      if (editor !== null)
        insertPlainText(editor, event.clipboardData.getData("text/plain"), onInput);
    },
    [onInput],
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      const text = event.dataTransfer.getData("text/plain");
      event.preventDefault();
      const editor = editorRef.current;
      if (text === "" || editor === null) return;
      const doc = event.currentTarget.ownerDocument;
      const range = doc.caretRangeFromPoint?.(event.clientX, event.clientY) ?? null;
      if (range !== null) {
        const selection = doc.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      insertPlainText(editor, text, onInput);
    },
    [onInput],
  );

  // ── THE HAND'S PLACE ON THE COMPOSER (DESIGN.md §8 "The hand", "Chat's composer"): a card let go on it lands as a
  // chip at the caret, or at the draft's end, carrying the whole card; it stays in the hand (HN-D4) ──
  const nameRef = useRef(name);
  nameRef.current = name;
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const playRef = useRef<(card: Card, face: string, text: string, file?: string) => void>(
    () => undefined,
  );
  playRef.current = (card, face, text, file) =>
    placeChip({
      id: nextChipId(),
      kind: "card",
      card,
      text,
      ...(face === card.faces[0].id ? {} : { face }),
      ...(file === undefined ? {} : { file }),
    });
  useEffect(() => {
    if (!active) return;
    const chatDestination = (): Destination => ({
      at: "chat",
      spark: entryRef.current.spark.id,
      handle: nameRef.current,
    });
    return targets.register({
      id: "chat-composer",
      kind: "prompt",
      layer: TARGET_LAYER.prompt,
      rect: () => {
        const box = boxRef.current;
        // under another view's cover the thread is inert: it takes no card there
        return box === null || box.closest("[inert]") !== null ? null : box.getBoundingClientRect();
      },
      element: () => boxRef.current,
      destination: chatDestination,
      // a card from another app says what it holds only once it is let go; a yes rings the composer at its own
      // corners, as its stylesheet draws them
      answer: (card) => {
        const said = dragLabelOf(bloomOf(card, chatDestination()), nameRef.current);
        if (!said.ok) return { ok: false, label: said.label };
        const corner = cornerOf(boxRef.current);
        return corner === null
          ? { ok: true, label: said.label }
          : { ok: true, label: said.label, corner };
      },
      play: async (card, faceId) => {
        const chosen = faceOf(card, faceId);
        const verdict = landing(chosen, chatDestination());
        if (!verdict.lands) return { ok: false, note: verdict.reason };
        const ready = await readyFace(chosen);
        if (!ready.ok) return { ok: false, note: ready.note };
        const text = paneTextOf(card, ready.face);
        if (text === null) return { ok: false, note: OUTCOME_WORDS.pictureNotWritten };
        // a path written for this play, which the hand keeps twelve of: the send asks it is still there (OB-D10 A)
        const made =
          ready.face !== chosen && (ready.face.type === "image" || ready.face.type === "file")
            ? ready.face.path
            : undefined;
        playRef.current(card, faceId, text, made);
        return { ok: true, note: OUTCOME_WORDS.added(nameRef.current) };
      },
    });
  }, [active, targets]);

  return (
    <ChatComposerView
      name={name}
      seed={seed}
      revision={revision}
      blank={draftBlank(parts)}
      armed={draftSendable(parts, at === null ? null : `@${at.query}`)}
      busy={busy || threadSending}
      at={shownAt}
      boxRef={boxRef}
      editorRef={editorRef}
      editor={{
        onInput,
        onKeyDown,
        onPaste,
        onDrop,
        onMouseDown,
        onBlur: () => {
          if (atOpen && !redrawing.current) closeAt();
        },
      }}
      onSend={() => void sendNow()}
      onTake={take}
      onHot={(id) => {
        if (shownAt?.kind === "menu")
          setMenu((open) => (open === null ? open : { ...open, hot: id }));
        else setHot(id);
      }}
      onModel={chooseModel}
      onEffort={chooseEffort}
    />
  );
}
