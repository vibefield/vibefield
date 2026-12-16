import {
  type ClipboardCopyTooLarge,
  type FrameView,
  type ScreenshotCaptureError,
  utf8ByteLength,
} from "@vibefield/contracts";
import { sizeWords } from "../../format/bytes";
import { relativeTime } from "../../format/relative-time";
import type { ViewKeys } from "../views";
import type { Card, CardOrigin, FileFace, ImageFace } from "./cards-model";

/**
 * Every word the hand says (DESIGN.md §8 "The hand", §9's voice): the line of
 * provenance over a reached card, what a place answers under a carried card,
 * the outcome of a play, and the faces' stand-ins while a card from another
 * app is still on its way. PURE — the views and the suite read the same words.
 */

const VIEW_NAMES: Readonly<Record<FrameView | "outside", string>> = {
  canvas: "Canvas",
  godview: "Godview",
  history: "History",
  assistant: "Chat",
  outside: "Another app",
};

/** How a card came in, after its view — a copy says nothing more, its view and place say where.
 * A paste says its key, spelled as the frame spells its keys for the platform (`views.ts`, the
 * line's ⌘T): "⌘V" on the Mac, "Ctrl+V" elsewhere. PURE. */
function howWords(how: CardOrigin["how"], keys: ViewKeys): string | null {
  switch (how) {
    case "copy":
      return null;
    case "snapshot":
      return "snapshot";
    case "paste":
      return keys === "mac" ? "⌘V" : "Ctrl+V";
    case "drag":
      return "dragged in";
  }
}

export function viewName(view: FrameView | "outside"): string {
  return VIEW_NAMES[view];
}

/** Where a card came from, as the line over it says: "Godview · claude·2 ·
 * 2m ago", "Canvas · snapshot · just now", "Another app · dragged in · just
 * now" — and a paste with no caret by its act alone, "⌘V · just now": where
 * its words were copied is not known, since a pane's and a field's own copies
 * and a program's OSC 52 reach the clipboard with no card (LC-21). The key is
 * the platform's (`keys`): "Ctrl+V · just now" off the Mac. */
export function provenance(card: Card, now: number, keys: ViewKeys): string {
  const { origin } = card;
  const view = origin.how === "paste" ? null : viewName(origin.view);
  return [view, origin.place ?? howWords(origin.how, keys), relativeTime(card.at, now)]
    .filter((part): part is string => part !== null && part !== undefined && part !== "")
    .join(" · ");
}

/** How long a card's name runs before it is cut, counted by code point. */
const NAME_POINTS = 60;

/** A card's name, as an outcome or an accessible name says it: one line (its runs of white space
 * one space), cut at 60 code points with "…" so a character is never split — "Remove Vela: codex·2
 * wants to push…", never a whole message. */
export function cardName(card: Card): string {
  const flat = card.title.replace(/\s+/gu, " ").trim();
  const points = Array.from(flat);
  if (points.length <= NAME_POINTS) return flat;
  return `${points.slice(0, NAME_POINTS).join("").trimEnd()}…`;
}

/** How long a card's name runs above the card reached for, where it came from standing beside it. */
const REACH_POINTS = 28;

/** A card's name as the label over it says it (CF, 2026-12-16: the card prints none): `cardName`, cut at 28 code points.
 * PURE. */
export function reachName(card: Card): string {
  const points = Array.from(cardName(card));
  if (points.length <= REACH_POINTS) return points.join("");
  return `${points.slice(0, REACH_POINTS).join("").trimEnd()}…`;
}

/** Lines and size of some words, as a card's held bar counts them. */
function lineFacts(text: string): readonly string[] {
  const lines = text.trimEnd() === "" ? 0 : text.trimEnd().split(/\r?\n/u).length;
  if (lines === 0) return [];
  return [`${lines} ${lines === 1 ? "line" : "lines"}`, sizeWords(utf8ByteLength(text))];
}

/** A kind as a path's or file's name says it ("PDF"); null with none. PURE. */
function extension(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : null;
}

/** The held bar's bold half (OB-1a): what a card is, from what its first face holds. */
export const ABOUT_WORDS = {
  text: (text: string) => ["Text", ...lineFacts(text)].join(" · "),
  terminal: (text: string) => ["Terminal", ...lineFacts(text)].join(" · "),
  message: "Message",
  picture: (face: Pick<ImageFace, "width" | "height" | "bytes" | "path">) => {
    const kind = face.bytes?.type.replace("image/", "").toUpperCase() || extension(face.path ?? "");
    const size = face.width > 0 && face.height > 0 ? `${face.width} × ${face.height}` : null;
    const weight = face.bytes === undefined ? null : sizeWords(face.bytes.size);
    return [kind || "Picture", size, weight].filter((part) => part !== null).join(" · ");
  },
  file: (face: Pick<FileFace, "name" | "facts">) => face.facts ?? extension(face.name) ?? "File",
  session: { agent: "Agent session", terminal: "Terminal", spark: "Spark" },
} as const;

/** A place's own sentence in its halves, verb and noun (§8 sets them apart on a bud): the carried card's label joins them. */
export const PLACE_WORDS = {
  pane: "Paste into",
  prompt: "Add to your message to",
  desk: "Place as",
  note: "a note",
  print: "a print",
} as const;

/** What a carried card's target says under the pointer, before it is let go. */
export const TARGET_WORDS = {
  pane: (name: string) => `${PLACE_WORDS.pane} ${name}`,
  prompt: (name: string) => `${PLACE_WORDS.prompt} ${name}`,
  deskNote: `${PLACE_WORDS.desk} ${PLACE_WORDS.note}`,
  deskPrint: `${PLACE_WORDS.desk} ${PLACE_WORDS.print}`,
  hand: "Into your hand",
  opening: (view: FrameView) => `Opening ${viewName(view)}`,
  /** HN-L5: a picture plays into a pane as its file's path, as a Finder drop
   * does; a picture with no file has none to give. */
  pictureNoFile: "A picture with no file can't be pasted yet",
  /** The desk cannot take anything now: an object in hand (R14, the create's
   * own words), the pegboard out, a board this window may not write. */
  deskHeld: "Put it down first",
  deskBoardOut: "Close the objects first",
  deskReadOnly: "This board is read-only",
  /** a picture whose pixels this window cannot reach (no bytes, no still door) */
  deskNoPicture: "This picture can't be placed yet",
} as const;

/** What a play says once it is done (the status line's note). */
export const OUTCOME_WORDS = {
  pasted: (name: string) => `Pasted into ${name}`,
  added: (name: string) => `Added to your message to ${name}`,
  placedNote: "Placed as a note",
  placedPrint: "Placed as a print",
  placedPage: "Opened it in a browser",
  already: "Already in your hand",
  /** the pane's input did not open in time (a spring-loaded drop), or closed */
  notTaking: (name: string) => `Not pasted — ${name}'s pane is not taking input`,
  /** the pane let go on is gone by the time the card plays */
  paneGone: "Not pasted — that pane has closed",
  /** main no longer keeps the still a snapshot's card shows (its ring moved on) */
  printGone: "Not placed — that snapshot is no longer kept",
  /** …and so a pane is not handed its path, which names nothing now */
  pasteGone: "Not pasted — that snapshot is no longer kept",
  /** the desk refused the object (the reason is in the log) */
  notPlaced: "Not placed — the desk could not take it",
  /** the pane let go on shows another run by the time it can take the words: nothing is granted to the wrong one (OB-L1) */
  paneMoved: "Not handed over — that pane now shows another session",
  /** a face made at the play whose object has gone since the card was made */
  faceGone: "Not pasted — that object is no longer on the desk",
  /** main could not write a file face to the hand's folder */
  fileNotWritten: "Not pasted — the file could not be written",
  /** a ref played on the desk whose object has gone, or cannot be found */
  objectGone: "That object is no longer on the desk",
  /** a ref played on the desk whose object lies on another board */
  onAnotherBoard: "That object is on another board",
  /** main could not write a desk picture to the hand's folder (OB-D10 A) */
  pictureNotWritten: "Not pasted — the picture could not be written to a file",
  /** a ref played on the desk: where it already is (§4.4) */
  onTheDesk: "It's on the desk",
  /** item 526: after a Live play's own note, a take-back VibeField could not make while the agent still holds it */
  stillHas: (name: string, title: string) => `${name} still has “${title}”.`,
  /** …and when VibeField cannot tell whether it does */
  notTakenBack: (name: string, title: string) => `Couldn't take “${title}” back from ${name}.`,
} as const;

/** A drag from another app is a card before the system says what it holds
 * (HN-D2): its face says only its kind until it is let go. */
export const WAITING_WORDS = {
  text: "Text from another app",
  image: "An image",
  files: (n: number) => `${n} files`,
  letGo: "Let go to see it",
} as const;

/** What another app hands over, once it is brought in (HN-6; DESIGN.md §8 "The hand", brought
 * in): a file's facts when its first lines are not words, the kind's own name for a thing that
 * came with none, what a pane says to a file with no path, and the line's notes for a drop that
 * held nothing a card can be, for words or pixels past what a card holds, and for more than the
 * hand holds. Sizes as §9 counts them (`sizeWords`). */
export const OUTSIDE_WORDS = {
  /** "PDF · 2.4 MB": the kind its name says, then its size as Finder counts it — a size alone,
   * so to the nearest: "BIN · 1 byte", and never "1000 KB" */
  facts: (kind: string | null, bytes: number) => {
    const size = sizeWords(bytes);
    return kind === null ? size : `${kind} · ${size}`;
  },
  picture: "Picture",
  file: "File",
  /** HN-L5 — a file plays into a pane as its path; one with none (a file a page made) has
   * nothing to give */
  fileNoPath: "A file with no path can't be pasted yet",
  nothing: "Not brought in — it held no words, picture or file",
  /** LC-24 — words past what one paste reads, or pixels past the still's cap with no path to
   * come in as (one with a path comes in as its file): its size rounded up and the bound down,
   * so the two never read as equal (§9) */
  tooLarge: (what: "words" | "picture", bytes: number, bound: number) => {
    const holds = what === "words" ? "the words hold" : "the picture holds";
    const size = sizeWords(bytes, Math.ceil);
    const most = sizeWords(bound, Math.floor);
    return `Not brought in — ${holds} ${size}; a card holds at most ${most}`;
  },
  /** LC-23 — more at once than the hand holds: the first twelve came in (HN-D8) */
  capped: (kept: number, of: number) => `${kept} of ${of} brought in — the hand holds twelve`,
} as const;

/** The raised hand and a card picked up (HN-D5). */
export const HAND_WORDS = {
  raise: "Your hand  ⇧⌘V",
  remove: "Remove",
  done: "Done",
  empty: "Nothing in your hand yet",
  removeKey: "Remove  ⌫",
  /** Done's key, said and never printed (FR-5) */
  doneKey: "Done  Esc",
  /** the ×'s name, for a reader that hears it */
  removeCard: (name: string) => `Remove ${name}`,
  /** the hand's own name, for a reader: the fan, and the raised hand's list */
  name: "Your hand",
  /** a card of the raised hand, for a reader: its name, then where it came from */
  option: (name: string, from: string) => `${name} — ${from}`,
  /** the product chord's row (Settings → Terminal → Keyboard says it) */
  chord: "Your hand",
} as const;

/** A snapshot that did not come back, said on the line's note: the line's own words for it. */
export const CAPTURE_WORDS = {
  failed: (message: string) => `Not captured — ${message}`,
} as const;

/** A capture the tool refused, in the honest words the clipboard tray's Snap tile said (SNAP-3;
 * they moved to the line's snapshot with the door, HN-2): what a person can act on first, the
 * tool's own reason otherwise. */
export function captureRefusal(error: ScreenshotCaptureError): string {
  switch (error.code) {
    case "permission-denied":
      return "Screen Recording is off — System Settings › Privacy & Security";
    case "helper-missing":
    case "unsupported-platform":
      return "Not captured — snapshots aren't available on this computer";
    case "busy":
      return "Not captured — one capture at a time";
    default:
      return CAPTURE_WORDS.failed(error.message);
  }
}

/** The desk's Make a card when it deals no card (HN-D3; DESIGN.md §8 "Make a card", item 400), said on the line in
 * the button's own words: a picture needs the desk to draw what is copied. */
export const COPY_WORDS = {
  offScreen: "No card made — it is off the screen",
  notDrawn: "No card made — the desk could not draw it",
} as const;

/** HN-5 — a copy the system clipboard did not take deals no card (copy-door.ts), and says why
 * after "Not copied —", on the desk as in History (DESIGN.md §8 "Make a card"). A refusal a door
 * typed, and the copy door's own check of both bounds, say their terms: a size against its bound
 * as §9 counts them, the size rounded up and the bound down, so the two never read as equal.
 * Anything else is said in the door's one sentence, and the error a bridge threw is only logged:
 * a refusal never repeats it. */
export const COPY_DOOR_WORDS = {
  /** the words' door, or the page's own clipboard, did not take them, and typed no terms */
  words: "the clipboard did not take the words",
  /** the picture's door, or the page's own clipboard (the browser catalog's), did not take it,
   * and typed no terms */
  picture: "the clipboard did not take the picture",
  /** main found no picture in the PNG it was given */
  unread: "the picture could not be read",
  /** past its bound — "the words hold 80 KB; the clipboard takes at most 65 KB", the picture's
   * alike — or words within the clipboard's bound whose request the words' door cannot carry,
   * both figures as sent: "the words hold 66 KB as sent; a copy sends at most 65 KB" */
  tooLarge: (what: ClipboardCopyTooLarge["what"], bytes: number, max: number): string => {
    const size = sizeWords(bytes, Math.ceil);
    const bound = sizeWords(max, Math.floor);
    switch (what) {
      case "words":
        return `the words hold ${size}; the clipboard takes at most ${bound}`;
      case "picture":
        return `the picture holds ${size}; the clipboard takes at most ${bound}`;
      case "words-as-sent":
        return `the words hold ${size} as sent; a copy sends at most ${bound}`;
    }
  },
  /** a refusal as the line says it */
  refused: (reason: string) => `Not copied — ${reason}`,
} as const;

/** HN-5 — a copy made in Settings or the Setup Assistant keeps its button's own words, said on
 * the button for two seconds (DESIGN.md §8 "Make a card"): under the sheet, "Copied" is the copy's
 * sign while the sheet stands. */
export const COPY_BUTTON_WORDS = {
  copied: "Copied",
  refused: "Couldn't copy",
} as const;

/** HN-5 — the place a copy was made when it is a sheet over the view, not the view's own
 * surface: its card's provenance names it after the view under it ("Canvas · Settings · just
 * now"). History's own copies name History alone. */
export const COPY_PLACES = {
  settings: "Settings",
  setup: "Setup Assistant",
} as const;

/** Make a card (CS-D11 A; CF, 2026-12-16; DESIGN.md §8 "Make a card", "Make a card, in Godview and in Chat"): the act's one
 * word, on the selection bar, a Godview pane's band and Chat's head. */
export const MAKE_WORDS = {
  make: "Make a card",
} as const;
