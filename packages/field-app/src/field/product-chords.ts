import { HAND_WORDS } from "../frame/cards/cards-words";
import { PIN_DIGITS, pinForKey } from "../frame/sparks/row-model";
import { FRAME_VIEWS, type ViewKeys, viewForKey, viewKeysOf } from "../frame/views";
import { getHost } from "../host";
import { isSettingsChord } from "./me-menu-wiring";

// The chords VibeField keeps for itself (GT-D21) — one table, read by the
// handlers that act on them and by Settings → Terminal → Keyboard, which has to
// say which of Ghostty's defaults never reach a pane.
//
// WHY THE CAPTURE PHASE. A focused Godview pane is ghosttea's: its workspace
// listens on the window in the capture phase for workspace, platform and
// unhandled binds, and its terminal surface consumes terminal binds at the
// target (0.11.1 `Workspace.js` / `TerminalSurface.js`, both stopping the
// event). A listener on the window's BUBBLE phase therefore never hears a chord
// a pane has claimed: ⌘K cleared the screen instead of opening the palette, ⌘,
// was swallowed as Ghostty's `open_config`, and ⌘⇧V pinned the tray AND pasted
// the selection. Caught on the window in the capture phase and stopped there,
// each chord does VibeField's thing and nothing else, wherever focus is.
//
// ⌘1–⌘4 (One Frame FR-1, FC-D4) are the frame's four views. Ghostty binds
// ⌘1–⌘8 to goto_tab, and a pane in the deck has no tabs; the frame takes them
// first, so ⌘1 leaves Godview from inside a focused pane and ⌘2 comes back.
//
// ⌘5–⌘9 (SA-6, 2026-12-24) open the chats of the pinned sparks, the first to the
// fifth, over goto_tab again and Ghostty's last_tab. The sparks' row claims each
// only while a spark is pinned there (`SparksAnywhere.tsx`): with none the key is
// the pane's, so the rows say WHEN.
//
// ⌘T (One Frame FR-2, §11) is the line's create in Godview — New terminal —
// and in History since HN-7 (there, in the folder of the project the room
// shows), over ghostty's new_tab, which the deck has no tabs for either. The
// line claims it only while the window is in one of the two, so the row says
// WHEN; the table names it so Settings can say which Ghostty default it keeps
// from a pane.
//
// ⌘F (the Peek, GV-D8/D10, 2026-10-08) is search's, printed under the frame's
// button: the Peek claims it while Godview or History is the view (Godview's
// own Find left with P2, 2026-10-09). So Ghostty's start_search reaches a pane
// in neither — the row says WHEN, so Settings says it honestly rather than as
// an always.
//
// ⌘C (HN-D3, 2026-10-29) is Make a card's: the selection bar claims it only on
// Canvas, over a selection or an object in hand, and never from a field or a
// kind that holds the keyboard (`SelectionBar.tsx`). A pane is never on the desk,
// so Ghostty's copy_to_clipboard keeps ⌘C in Godview: the row is scoped to the
// desk, and Settings → Terminal → Keyboard, which says what a PANE never hears,
// leaves it out (`reservedChord`).
//
// ⌘Q and ⌃⌘F (AL-9, AL-D14/D15, 2026-10-27) are the SHELL's: main takes them
// in `before-input-event`, above every page (`window-chords.ts`), because the
// capture phase is not enough for them. ghosttea's workspace listens on the
// same window in the same phase, and stopping the key never stops a sibling
// listener, so a pane ran Ghostty's `quit` and `toggle_fullscreen` anyway, and
// the menu never heard a key the page had claimed. A page never hears these
// two, so their rows carry no matcher; they are here so Settings can say which
// Ghostty defaults they keep from a pane.

type ChordKey = Pick<
  KeyboardEvent,
  "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat"
> &
  Partial<Pick<KeyboardEvent, "code">>;

/** ⌘K or Ctrl+K (Shift allowed, as it always was): the command palette. */
export function isCommandPaletteChord(event: ChordKey): boolean {
  return (
    (event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey) && !event.altKey
  );
}

/** ⌘⇧V or Ctrl+Shift+V: the hand raised (track HN; DESIGN.md §8 "The hand") — the clipboard
 * tray's chord, kept for the clipboard you can see. */
export function isCardsChord(event: ChordKey): boolean {
  return (
    (event.key === "v" || event.key === "V") &&
    (event.metaKey || event.ctrlKey) &&
    event.shiftKey &&
    !event.altKey
  );
}

/** ⌘T (Ctrl+T off the Mac): New terminal, Godview's create and History's
 * (HN-7). Never with ⇧ or ⌥, and never the other platform's modifier. */
export function isNewTerminalChord(event: ChordKey, keys: ViewKeys): boolean {
  const command =
    keys === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return false;
  return event.key === "t" || event.key === "T";
}

/** ⌘N (Ctrl+N off the Mac): New spark, Chat's create (SP-1c). Never with ⇧ or
 * ⌥, and never the other platform's modifier. */
export function isNewSparkChord(event: ChordKey, keys: ViewKeys): boolean {
  const command =
    keys === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return false;
  return event.key === "n" || event.key === "N";
}

/** ⌘F (Ctrl+F off the Mac): search — the Peek. Never with ⇧ or ⌥, and never
 * the other platform's modifier. */
export function isSearchChord(event: ChordKey, keys: ViewKeys): boolean {
  const command =
    keys === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return false;
  return event.key === "f" || event.key === "F";
}

/** ⌘C (Ctrl+C off the Mac): the desk's Make a card. Never with ⇧ or ⌥, and never the
 * other platform's modifier — Ctrl+C on the Mac is a shell's interrupt. */
export function isCopyChord(event: ChordKey, keys: ViewKeys): boolean {
  const command =
    keys === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return false;
  return event.key === "c" || event.key === "C";
}

interface ProductChordRow {
  readonly id:
    | "palette"
    | "settings"
    | "cards"
    | "new-terminal"
    | "new-spark"
    | "search"
    | "desk-copy"
    | "view-canvas"
    | "view-godview"
    | "view-history"
    | "view-assistant"
    | `spark-${number}`
    | "quit"
    | "full-screen";
  /** The chord in Ghostty's own spelling (macOS), so a Ghostty binding on the
   * same keys can be recognized as the one it overrides. */
  readonly trigger: string;
  readonly label: string;
  /** When VibeField keeps the chord, if not always — said beside the label. */
  readonly when?: string;
  /** Where VibeField keeps it, when that is never a pane: `desk` — only over the
   * desk, which no pane is ever on, so a focused pane always keeps the chord for
   * Ghostty and the deck's keyboard page never names it VibeField's. */
  readonly scope?: "desk";
}

/** A chord the page catches on the window's capture phase (the head of this
 * file): `matches` is how it knows the key. */
interface PageChord extends ProductChordRow {
  readonly matches: (event: ChordKey) => boolean;
  readonly takenBy?: never;
}

/** A chord main takes in `before-input-event`, above every page (AL-9). No page
 * listener ever hears it, so it has no matcher. */
interface ShellChord extends ProductChordRow {
  readonly takenBy: "shell";
  readonly matches?: never;
}

export type ProductChord = PageChord | ShellChord;

export const PRODUCT_CHORDS: readonly ProductChord[] = [
  { id: "palette", trigger: "super+k", label: "Command palette", matches: isCommandPaletteChord },
  { id: "settings", trigger: "super+,", label: "Settings", matches: isSettingsChord },
  { id: "cards", trigger: "super+shift+v", label: HAND_WORDS.chord, matches: isCardsChord },
  {
    id: "new-terminal",
    trigger: "super+t",
    label: "New terminal",
    when: "while Godview or History is the view",
    matches: (event) => isNewTerminalChord(event, viewKeysOf(getHost().platform)),
  },
  {
    id: "new-spark",
    trigger: "super+n",
    label: "New spark",
    when: "while Chat is the view",
    matches: (event) => isNewSparkChord(event, viewKeysOf(getHost().platform)),
  },
  {
    id: "search",
    trigger: "super+f",
    label: "Search",
    when: "while Godview or History is the view",
    matches: (event) => isSearchChord(event, viewKeysOf(getHost().platform)),
  },
  {
    id: "desk-copy",
    trigger: "super+c",
    label: "Make a card",
    when: "on the desk, with something selected",
    scope: "desk",
    matches: (event) => isCopyChord(event, viewKeysOf(getHost().platform)),
  },
  // The four views, in the track's order. Off the Mac they are Ctrl+1–4; the
  // trigger keeps ghostty's macOS spelling, which is what names the default
  // (goto_tab) each one overrides.
  ...FRAME_VIEWS.map(
    (cell): ProductChord => ({
      id: `view-${cell.view}`,
      trigger: `super+${cell.digit}`,
      label: cell.name,
      matches: (event) => viewForKey(event, viewKeysOf(getHost().platform)) === cell.view,
    }),
  ),
  // The pinned sparks, in the row's order (SA-6).
  ...PIN_DIGITS.map(
    (digit, pin): ProductChord => ({
      id: `spark-${pin + 1}`,
      trigger: `super+${digit}`,
      label: "Open a pinned spark's chat",
      when: "while a spark is pinned there",
      matches: (event) => pinForKey(event, viewKeysOf(getHost().platform)) === pin,
    }),
  ),
  // The shell's two (AL-9), over Ghostty's quit and toggle_fullscreen.
  { id: "quit", trigger: "super+q", label: "Quit VibeField", takenBy: "shell" },
  { id: "full-screen", trigger: "super+ctrl+f", label: "Full screen", takenBy: "shell" },
];

/** Listen for one product chord on the window's CAPTURE phase and stop it
 * there (see the head of this file). Returns the unsubscribe. */
export function listenForProductChord(
  matches: (event: KeyboardEvent) => boolean,
  onChord: (event: KeyboardEvent) => void,
): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (!matches(event)) return;
    event.preventDefault();
    event.stopPropagation();
    onChord(event);
  };
  window.addEventListener("keydown", onKey, true);
  return () => window.removeEventListener("keydown", onKey, true);
}
