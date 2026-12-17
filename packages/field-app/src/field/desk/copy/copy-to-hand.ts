import { type CanvasEngine, type Entity, PrefabId, selectedEntities } from "@vibecook/ice";
import type { DeskLayerHandle } from "@vibecook/ice/desk";
import { isServedTool, type ObjectRef, TOOLS } from "@vibefield/contracts";
import { type CardDrawing, isEngineBinding } from "@vibefield/plugin-sdk/desk";
import {
  blobUrlsOf,
  type Card,
  type CardOrigin,
  type Face,
  type ImageFace,
  pictureCardOf,
  pictureFaceOf,
  textCardOf,
} from "../../../frame/cards/cards-model";
import { type CardStore, cardsStore, type DealFrom } from "../../../frame/cards/cards-store";
import { COPY_DOOR_WORDS, COPY_WORDS } from "../../../frame/cards/cards-words";
import { type CopyDeps, type CopyHost, copyToHand } from "../../../frame/cards/copy-door";
import { handMetrics } from "../../../frame/cards/face/hand-face";
import { type RefAsk, refFor } from "../../../frame/cards/hand-over";
import { sayOnLine } from "../../../frame/line-door";
import { typeDefinition } from "../../../plugin-host/build-widget";
import { agentHalfOf } from "../agent/agent-half";
import { declaredProps } from "../agent/applier";
import { type AtWorkDeskReads, deskReadsOf } from "../at-work/at-work-desk";
import { heldNow, type MountedDesk, plainWords } from "../desk-door";
import { encodePng, type PngEncoder } from "../desk-stills";
import { propsHere } from "../homes/home-props";
import { kindStock } from "../kind-stock";
import {
  type CopiedAgent,
  type CopiedObject,
  cardObjectOf,
  copiedWords,
  copyName,
  drawingOf,
  type KindCard,
  kindFacesOf,
  noteWords,
} from "./copy-face";
import { beginCopyRecord, type CopyFrom, noteCopy, type ViewBox } from "./copy-record";
import { seenOnTheDesk } from "./desk-things";

// THE DESK'S COPY — THE ACT (HN-D3, HN-D2; DESIGN.md §8 "Make a card"; R15, DK-D26; plan addendum (50); ICE I23,
// I40). Pressed on the bar, in the bar grown into its menu, on the tools in hand, or by ⌘C over the desk, the selection —
// or the object in hand — is dealt into the hand as ONE card, flying from the objects' own box, through the one copy
// door (`copyToHand`, HN-5): a lone NOTE is a TEXT card of its writing; anything else a PICTURE card titled by its name
// (copy-face.ts). Each is dealt as the faces its kind declares, printed on its kind's stock with its own preview (CF,
// 2026-12-16: `Card.object`), which its kind may draw itself. The still is taken through the desk's capture door of the
// OBJECTS — drawn WITHOUT the selection's marks (`capture({ rect, marks: false })`, ICE I40, desk.6). The selection is
// never touched: no clear, no restore, no blink a peer could see (DK-17b):
//   ON THE DESK — the rect is the anchor's box WITHOUT the brackets' outset (6 for one object, the union's 10 for
//   several), taken of the last presented frame at once;
//   IN HAND — the object STAYS in hand (addendum (50)): the card flies from where the desk DRAWS it (the held pose
//   seam's frame, `__vfDesk.held()`), and the still is that drawn box — the hand is drawn out of the marks (D4b).
// What the card holds goes on the system clipboard FIRST (HN-5, LC-9): a note's words through the host's copy door; a
// picture's PNG through the clipboard's picture door, with the words the objects keep beside it in the SAME one write
// (LC-19) — two writes would leave only the second — so a paste takes the words or the picture, whichever its place
// reads. The card is dealt only once the clipboard took it, so the newest card is what the clipboard holds; a refusal
// deals nothing, and the line says why. The picture card keeps its PNG too (LC-7): a Blob in this
// renderer, shown through a `blob:` URL (the packaged `img-src` admits `blob:` — DK-4), with no file on disk for a
// pane to take. Where no picture can be taken — nothing of the box on the view, a desk that cannot draw — no card is
// dealt, and the line says why.

/** The brackets' outset around the selection (ICE's marks: 6 out for one object, the union's 10 for several). */
export const BRACKETS = { one: 6, several: 10 } as const;

/** The anchor's box less the brackets' outset: the objects' own box. */
export function insetBox(box: ViewBox, count: number): ViewBox {
  const m = count > 1 ? BRACKETS.several : BRACKETS.one;
  return { x0: box.x0 + m, y0: box.y0 + m, x1: box.x1 - m, y1: box.y1 - m };
}

/** A box as the capture door's rect, cut to the view — null when nothing of it is on the view. */
export function captureRect(
  box: ViewBox,
  view: { readonly width: number; readonly height: number },
): { x: number; y: number; width: number; height: number } | null {
  const x0 = Math.max(0, box.x0);
  const y0 = Math.max(0, box.y0);
  const x1 = Math.min(view.width, box.x1);
  const y1 = Math.min(view.height, box.y1);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** An object's durable props: the cells of its type's groups, merged (what `__vfDesk.objects` reads). WO mend B
 * (2026-11-28): read as this desktop reads it (homes/home-props.ts `propsHere`): a where-made object's props that stay
 * are what this desktop keeps for it where it lives, and their defaults where it does not, never the board's. */
export function objectProps(engine: CanvasEngine, entity: Entity): Record<string, unknown> {
  const type = engine.world.get(entity, PrefabId)?.id;
  const widget = typeof type === "string" ? engine.catalog.widget(type) : undefined;
  const props: Record<string, unknown> = {};
  for (const group of widget?.groups ?? [])
    Object.assign(props, (engine.world.get(entity, group.component) as object | undefined) ?? {});
  return propsHere(engine, entity, props);
}

/** An object's props as its kind declares them, read now (`AgentReadApi`'s promise: a `json` prop parsed); null once it has gone
 * or a cell will not parse. */
export function propsNow(
  engine: CanvasEngine,
  object: { readonly key?: string },
): Readonly<Record<string, unknown>> | null {
  if (object.key === undefined) return null;
  const entity = engine.docs.current()?.store.resolve(object.key as never) as Entity | undefined;
  if (entity === undefined) return null;
  try {
    // WO mend B (2026-11-28): as this desktop reads it, never the board's props that stay
    return propsHere(engine, entity, declaredProps(engine, entity));
  } catch {
    return null;
  }
}

/** What a kind offers an agent: its pack's row's faces, and its handlers (MK-S1: an object the engine draws as a plugin's
 * kind). Absent without both. */
function agentOf(type: string): CopiedAgent | undefined {
  const faces = typeDefinition(type)?.agent?.faces;
  const half = agentHalfOf(type);
  return faces === undefined || half === undefined ? undefined : { faces, half };
}

/** The tools an agent is given with a kind: its own, and its room's rows when its tools are a room's (R-2). */
const roomRows = (type: string): number =>
  TOOLS.filter((row) => row.object === type && isServedTool(row.name)).length;

/** How a kind's card is printed (CF, 2026-12-16; DESIGN.md §8 "A card"): its stock as its pack's row names it, the house
 * paper when it names none; the tools its agent half gives, absent with none; and what draws it, where its kind does. */
export function kindCardOf(type: string): KindCard {
  const { agent, binding } = typeDefinition(type) ?? {};
  const own = agent?.tools.length;
  const draw = binding === undefined || isEngineBinding(binding) ? undefined : binding.card;
  return {
    stock: kindStock(type),
    ...(own === undefined ? {} : { tools: own + roomRows(type) }),
    ...(typeof draw === "function" ? { draw } : {}),
  };
}

/** An object's corner as the desk drew it (CF, 2026-12-16; DESIGN.md §8 "A card", a desk object's still cut to its
 * shape): the silhouette the desk's marks go round (its kind's `frame` over the geometry last resolved), in hand the held
 * frame's own, its corner over its long side, at most half. 0 where the desk never resolved it: its rect, square. PURE
 * but for `reads`. */
export function cornerOf(reads: AtWorkDeskReads, e: Entity, inHand: boolean): number {
  const world = reads.worldFrame(e);
  if (world === null) return 0;
  const frame = (inHand ? reads.heldFrame(e, world) : null) ?? world;
  const long = 2 * Math.max(frame.hx, frame.hy);
  return long > 0 ? Math.min(Math.max(frame.r, 0) / long, 0.5) : 0;
}

/** The selected objects as the host reads them (§8 "The doors"): type, words, durable props — in selection order — and,
 * for one showing a live page (PT-4), what the mount's LIVE service calls that page, by the object's durable key; and
 * each one's corner as the desk drew it, the object in hand (`held`) as the hand draws it. */
export function copiedObjects(
  desk: MountedDesk,
  entities: readonly Entity[],
  held?: Entity,
): CopiedObject[] {
  const words = desk.words ?? plainWords;
  const store = desk.engine.docs.current()?.store;
  const reads = deskReadsOf(desk);
  const out: CopiedObject[] = [];
  for (const e of entities) {
    const type = desk.engine.world.get(e, PrefabId)?.id;
    if (typeof type !== "string") continue;
    const key = store?.keyOf(e) as string | undefined;
    const live = key === undefined ? undefined : desk.live?.label(key);
    const agent = agentOf(type);
    out.push({
      type,
      words: words(type),
      props: objectProps(desk.engine, e),
      card: kindCardOf(type),
      corner: cornerOf(reads, e, e === held),
      ...(live === undefined ? {} : { live }),
      ...(key === undefined ? {} : { key }),
      ...(agent === undefined ? {} : { agent }),
    });
  }
  return out;
}

/** The desk's own element — its view's origin on the window (the layer's canvas lies in it). */
function viewOrigin(desk: MountedDesk): { left: number; top: number } {
  const canvas = (desk.handle as Partial<DeskLayerHandle>).canvas;
  const el =
    canvas instanceof HTMLElement
      ? ((canvas.closest("[data-ice-canvas]") as HTMLElement | null) ?? canvas.parentElement)
      : null;
  const rect = el?.getBoundingClientRect();
  return { left: rect?.left ?? 0, top: rect?.top ?? 0 };
}

/** A picture of the objects: its PNG — as the card keeps it, and as the clipboard's picture door takes its bytes — and
 * its size in device px. */
export interface DeskPicture {
  readonly png: Blob;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/** The picture: the rect through the capture door at the view's device px, WITHOUT the selection's marks (ICE I40 — the
 * objects as they look unselected; the selection, the world and the presented frame untouched), as PNG bytes — null
 * where the desk has none to give (failed or degraded, before its first frame, its device lost). */
export async function pictureOf(
  handle: Pick<DeskLayerHandle, "capture">,
  rect: { x: number; y: number; width: number; height: number },
  encode: PngEncoder = encodePng,
): Promise<DeskPicture | null> {
  const bitmap = await handle.capture({ rect, marks: false });
  if (bitmap === undefined) return null;
  try {
    const bytes = await encode(bitmap);
    return {
      png: new Blob([bytes], { type: "image/png" }),
      bytes,
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

/** Two selections the same, in any order. */
const sameEntities = (a: readonly Entity[], b: readonly Entity[]): boolean =>
  a.length === b.length && a.every((e) => b.includes(e));

/** What the act needs of the world beyond the desk — a test's doubles stand in for them. */
export interface CopySeams {
  readonly encode?: PngEncoder;
  /** The object in hand and where the desk drew it (`heldNow` — the pose seam a desk's frame fills). */
  readonly held?: typeof heldNow;
  /** The hand the card is dealt into (left out: the window's own, `cardsStore`). */
  readonly store?: CardStore;
  /** The clipboard's doors the copy writes through (left out: the window's host; null: none — the page's own). */
  readonly host?: CopyHost | null;
  /** fieldd's name for an object (left out: `objects.ref`, through the window's door). */
  readonly refFor?: (ask: RefAsk) => Promise<ObjectRef | null>;
  /** The desk's hand, once its face has landed (left out: the page's own). */
  readonly hand?: typeof handMetrics;
}

/**
 * COPY from `from`: the selection — or, from the pill in hand or ⌘C while something is held, the object in hand — dealt
 * into the hand as ONE card once the system clipboard holds what it holds: a lone note's writing as a text card;
 * anything else as a picture card once its still is taken. Answers whether a copy began — false with nothing selected
 * or nowhere for the card to fly from.
 */
export function copySelection(desk: MountedDesk, from: CopyFrom, seams: CopySeams = {}): boolean {
  const { engine, handle } = desk;
  const held = from === "hand" || from === "key" ? (seams.held ?? heldNow)(engine) : null;
  /** The selection at the press — the act never writes it; the record observes that it stands the same after. */
  const before = selectedEntities(engine.world);
  const entities: readonly Entity[] = held !== null ? [held.entity as Entity] : before;
  if (entities.length === 0) return false;
  const objects = copiedObjects(
    desk,
    entities,
    held === null ? undefined : (held.entity as Entity),
  );
  if (objects.length === 0) return false;

  // where it flies from, and the still's rect: the held object as DRAWN, or the selection's own box (the brackets off)
  let box: ViewBox | null = null;
  if (held !== null) {
    const f = held.frame;
    box =
      f === null ? null : { x0: f.cx - f.hx, y0: f.cy - f.hy, x1: f.cx + f.hx, y1: f.cy + f.hy };
  } else {
    const anchor = handle.selection.anchor();
    box = anchor.box === null ? null : insetBox(anchor.box, entities.length);
  }
  if (box === null) return false;
  const rect = captureRect(box, handle.selection.anchor().view);
  const offset = viewOrigin(desk);
  const fromBox: DealFrom = {
    left: box.x0 + offset.left,
    top: box.y0 + offset.top,
    width: box.x1 - box.x0,
    height: box.y1 - box.y0,
  };
  // the words the objects keep go on the system clipboard — a lone note's as its own card, anything else's beside its
  // picture (HN-D2: what you copy here is on it too)
  const words = copiedWords(objects);
  const record = beginCopyRecord({
    from,
    objects: objects.map((o) => ({ type: o.type, name: o.words.title })),
    fromBox,
    rect:
      rect === null
        ? null
        : { x0: rect.x, y0: rect.y, x1: rect.x + rect.width, y1: rect.y + rect.height },
    words,
  });
  const store = seams.store ?? cardsStore;
  const deps: CopyDeps = { store, ...(seams.host === undefined ? {} : { host: seams.host }) };
  const cardOrigin: CardOrigin = { view: "canvas", how: "copy" };
  /** The copy door refused what the card holds: no card, and the line says why. */
  const refuse = (reason: string): void => {
    const refused = COPY_DOOR_WORDS.refused(reason);
    noteCopy(record.seq, { wrote: false, refused });
    sayOnLine(refused);
  };

  // THE OBJECTS' NAMES, asked at the press beside the picture: fieldd unreachable, the card deals with no Live, honestly
  const docId = desk.docId;
  const ask = seams.refFor ?? refFor;
  // where the card's objects lie, which it goes with (CF, 2026-12-17)
  const [key, ...keys] = objects.flatMap((o) => (o.key === undefined ? [] : [o.key]));
  const lies: Card["from"] =
    docId === undefined || key === undefined || keys.length + 1 < objects.length
      ? undefined
      : { docId, keys: [key, ...keys] };
  if (lies !== undefined) seenOnTheDesk(desk, lies.keys);
  const named = objects.flatMap((o) =>
    o.agent === undefined || o.key === undefined || docId === undefined
      ? []
      : [ask({ docId, key: o.key, kind: o.type })],
  );
  const refs: Promise<readonly ObjectRef[]> = Promise.all(named).then((names) =>
    names.filter((name): name is ObjectRef => name !== null),
  );
  /** An object's props as they are at the play; null once it has gone. */
  const readNow = (object: CopiedObject): Readonly<Record<string, unknown>> | null =>
    // a board with no keys has only what the press read
    object.key === undefined ? object.props : propsNow(engine, object);
  /** The card with every face its kind offers and what it is made of (CF, 2026-12-16). A still none of its faces shows (a
   * note's words alone, with no Live) is let go at once. */
  const madeOf = (
    card: Card,
    faces: readonly Face[],
    still: string | null,
    drawing: CardDrawing | null = null,
  ): Card => {
    const [first, ...rest] = faces;
    const object = cardObjectOf(objects, drawing);
    const made: Card = {
      ...card,
      object,
      ...(lies === undefined ? {} : { from: lies }),
      ...(first === undefined ? {} : { faces: [first, ...rest] }),
    };
    if (still !== null && !blobUrlsOf(made).includes(still)) URL.revokeObjectURL(still);
    return made;
  };
  /** What the record names of a card dealt: plain data, its faces by id. */
  const recorded = (card: Card, kind: "text" | "pict") => ({
    id: card.id,
    kind,
    title: card.title,
    stock: card.object?.stock ?? null,
    faces: card.faces.map((face) => face.id),
  });

  // THE PICTURE, TAKEN BEHIND THE PRESS (the object must be on view for it; DK-17b, never a blink): a note's Live's still,
  // and anything else's whole card. `kept` is what the record OBSERVES of the selection across the capture — the act
  // never writes it.
  let kept = sameEntities(selectedEntities(engine.world), before);
  let refused: string = COPY_WORDS.offScreen;
  const taken: Promise<DeskPicture | null> = (async () => {
    let picture: DeskPicture | null = null;
    try {
      if (rect !== null) {
        refused = COPY_WORDS.notDrawn;
        // the record keeps the marks as the capture door is HANDED them — never the option this
        // act means to pass — so a still asked with the brackets never reads as one without
        const door: Pick<DeskLayerHandle, "capture"> = {
          capture: (options) => {
            noteCopy(record.seq, { marks: options?.marks ?? true });
            return handle.capture(options);
          },
        };
        picture = await pictureOf(door, rect, seams.encode);
      }
    } catch {
      picture = null; // a capture that failed gives no picture, and the line says so below
    } finally {
      kept = kept && sameEntities(selectedEntities(engine.world), before);
      noteCopy(record.seq, { kept, at: { captured: performance.now() } });
    }
    if (picture !== null) {
      noteCopy(record.seq, {
        still: { width: picture.width, height: picture.height, bytes: picture.png.size },
      });
    }
    return picture;
  })();
  const pictureFields = (picture: DeskPicture): Omit<ImageFace, "id" | "type" | "label"> => ({
    width: picture.width,
    height: picture.height,
    src: URL.createObjectURL(picture.png),
    bytes: picture.png,
  });

  // a lone note: its writing is the card's first face and is what the clipboard holds (HN-5, OB-D13); its picture is its
  // Live's still when one could be taken, and a note off the view is still the note
  const writing = noteWords(objects);
  if (writing !== null) {
    const stub = { id: store.nextId("text"), origin: cardOrigin, at: store.now() };
    const card: Promise<Card> = Promise.all([taken, refs]).then(([picture, names]) => {
      const note = textCardOf(writing, stub);
      const shot = picture === null ? null : pictureFaceOf(pictureFields(picture));
      return madeOf(
        note,
        kindFacesOf({ objects, picture: shot, refs: names, title: note.title, readNow }),
        shot?.src ?? null,
      );
    });
    void copyToHand({ card, from: fromBox, text: writing }, deps).then(async (copied) => {
      const dealt = await card;
      if (!copied.ok) {
        for (const url of blobUrlsOf(dealt)) URL.revokeObjectURL(url);
        refuse(copied.reason);
        return;
      }
      noteCopy(record.seq, {
        wrote: true,
        card: recorded(dealt, "text"),
        at: { dealt: performance.now() },
      });
    });
    return true;
  }

  // anything else: its picture, taken behind the press, and what its kind draws of it, in the desk's hand
  const [one, ...others] = objects;
  const alone = others.length === 0 ? one : undefined;
  const written = alone?.card?.draw === undefined ? undefined : (seams.hand ?? handMetrics)();
  void (async () => {
    const [picture, names, hand] = await Promise.all([taken, refs, written]);
    if (picture === null) {
      noteCopy(record.seq, { refused });
      sayOnLine(refused);
      return;
    }
    const fields = pictureFields(picture);
    const title = copyName(objects);
    // no file on disk to paste yet: it becomes a file at the play (OB-D10 A)
    const card = madeOf(
      pictureCardOf(
        { title, ...fields },
        { id: store.nextId("image"), origin: cardOrigin, at: store.now() },
      ),
      kindFacesOf({ objects, picture: pictureFaceOf(fields), refs: names, title, readNow }),
      fields.src,
      alone === undefined ? null : drawingOf(alone, readNow(alone), hand),
    );
    // its PNG on the system clipboard first, the words the objects keep beside it in the one write, then the card
    const copied = await copyToHand(
      { card, from: fromBox, png: picture.bytes, ...(words === null ? {} : { text: words }) },
      deps,
    );
    if (!copied.ok) {
      for (const url of blobUrlsOf(card)) URL.revokeObjectURL(url); // never dealt: its faces are shown nowhere
      refuse(copied.reason);
      return;
    }
    noteCopy(record.seq, {
      wrote: true,
      card: recorded(card, "pict"),
      at: { dealt: performance.now() },
    });
  })();
  return true;
}
