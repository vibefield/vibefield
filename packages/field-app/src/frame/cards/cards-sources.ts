import type { FrameView, ScreenshotCaptureOk } from "@vibefield/contracts";
import {
  type AgentSession,
  type Card,
  type CardOrigin,
  pictureCardOf,
  type SessionFace,
  type SparkSession,
  sameAs,
  sessionCardOf,
  sessionName,
  type TerminalSession,
} from "./cards-model";
import { type CardStore, cardsStore, type DealFrom } from "./cards-store";

/**
 * Who deals a card (HN-D2, DESIGN.md §8 "The hand", Where cards come from):
 * every source goes through here, so a card's origin, its words and the box it
 * leaves from are made one way. A snapshot — the line's own button, ⌃⌘A or the
 * View menu — is a picture card that leaves its region; the desk's Copy and the
 * other sources build their card and deal it with `dealCard`; Make a card on a
 * Godview pane and in Chat's head deals a live session with `dealSession`.
 */

interface ScreenBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface WindowPlace {
  readonly screenX: number;
  readonly screenY: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
}

/** A capture's region mapped into this window, when it lies inside it: the box
 * the card leaves from. Only the shell's normalized screen DIP bounds belong
 * here — never the helper's platform-native `bounds` (SNAP; the contract's own
 * rule). A region elsewhere, or none, deals the card from where it will stand.
 * PURE. */
export function captureFrom(
  screenBounds: ScreenBox | undefined,
  win: WindowPlace,
): DealFrom | null {
  if (screenBounds === undefined || screenBounds.width <= 0 || screenBounds.height <= 0) {
    return null;
  }
  const left = screenBounds.x - win.screenX;
  const top = screenBounds.y - win.screenY;
  const inside =
    left + screenBounds.width > 0 &&
    top + screenBounds.height > 0 &&
    left < win.innerWidth &&
    top < win.innerHeight;
  return inside ? { left, top, width: screenBounds.width, height: screenBounds.height } : null;
}

/** What dealing a capture needs from the host: the still's own scheme. */
export interface CaptureHost {
  readonly screenshotStillUrl?: (path: string) => string;
}

/** A snapshot (the line's snapshot, ⌃⌘A, the View menu's Take Screenshot) as a
 * picture card, dealt from its region. The still is main's (its ring keeps
 * twelve, as the hand holds twelve); a pane takes its file's path (HN-L5). */
export function dealCapture(
  ok: ScreenshotCaptureOk,
  host: CaptureHost,
  view: FrameView,
  options: { readonly store?: CardStore; readonly win?: WindowPlace } = {},
): Card {
  const store = options.store ?? cardsStore;
  const card = pictureCardOf(
    {
      title: "Snapshot",
      width: ok.width,
      height: ok.height,
      src: host.screenshotStillUrl?.(ok.path) ?? "",
      path: ok.path,
    },
    { id: store.nextId("image"), origin: { view, how: "snapshot" }, at: store.now() },
  );
  const win = options.win ?? (typeof window === "undefined" ? undefined : window);
  store.deal(card, win === undefined ? null : captureFrom(ok.screenBounds, win));
  return card;
}

/** Deal any card, from its source's box (window px) or from where it will stand. */
export function dealCard(card: Card, from: DealFrom | null, store: CardStore = cardsStore): void {
  store.deal(card, from);
}

/** What Make a card did with a live session: dealt its card, or lifted the one the hand already holds. */
export type SessionDeal = "dealt" | "held";

/**
 * Make a card on a Godview pane or in Chat's head (CF, 2026-12-16; DESIGN.md §8 "Make a card, in Godview and in Chat"):
 * the session's card, dealt from the thing's own box — the pane's, the head's star — or, when the hand already holds a
 * card of that session wherever it stands in the fan, that card lifted with "Already in your hand" and nothing dealt
 * (HN-D10's twin, asked of every card: a session's card is the same session's whatever it was called when it was made).
 * The card lifted learns what is known now first (`knownNow`): a spark's run once it has started, an agent's new
 * title. Nothing goes on the system clipboard: a session is not a copy. The hand is the frame's, so this deals under a
 * cover too.
 */
export function dealSession(
  session: AgentSession | TerminalSession | SparkSession,
  origin: CardOrigin,
  from: DealFrom | null,
  store: CardStore = cardsStore,
): SessionDeal {
  const card = sessionCardOf(session, { id: store.nextId("session"), origin, at: store.now() });
  const held = store.snapshot().cards.find((each) => sameAs(each, card));
  if (held !== undefined) {
    const known = knownNow(held, card.faces[0]);
    if (known !== held) store.replace(held.id, known);
    store.nudge(held.id);
    return "held";
  }
  store.deal(card, from);
  return "dealt";
}

/** A session's card held in the hand, brought up to a face made of it now: the held face with the new one's facts over
 * it, never losing a fact the new one lacks, and the card called by them. The same card — its id, when and where it was
 * made, its place in the fan; itself when nothing moved. PURE. */
export function knownNow(held: Card, now: Card["faces"][number]): Card {
  const at = held.faces.findIndex((face) => face.type === "session");
  const was = held.faces[at];
  if (was?.type !== "session" || now.type !== "session") return held;
  const face = { ...was, ...now } as SessionFace;
  if (sameFacts(face, was)) return held;
  const [first, ...rest] = held.faces;
  const faces: Card["faces"] = [
    at === 0 ? face : first,
    ...rest.map((each, index) => (index + 1 === at ? face : each)),
  ];
  return { ...held, title: sessionName(face), faces };
}

/** The same facts, field for field (a face's fields are words and numbers). PURE. */
function sameFacts(a: object, b: object): boolean {
  const facts = Object.entries(a);
  const other = b as Readonly<Record<string, unknown>>;
  return (
    facts.length === Object.keys(b).length && facts.every(([key, value]) => other[key] === value)
  );
}
