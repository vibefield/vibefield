import type { CanvasEngine } from "@vibecook/ice";
import { isEditableTarget, keyboardClaimOf } from "@vibecook/ice/dom";
import { type KeymapEntry, unlessInert } from "@vibecook/ice/react";
import { getActiveView } from "../../frame/view-state";
import { duplicateKeeping } from "./homes/home-props";

// THE DESK'S OWN KEYS (WO mend B2, 2026-11-28), over ICE's keymap (`<Desk keymapOverrides>`: an entry replaces ICE's
// default by its key, ⌘ and ⇧, bound once at the mount). ⌘D is ICE's duplicate with the host's word on what each copy
// keeps: the bar's Duplicate (`duplicateKeeping`), so a copy made on the desktop its object lives on keeps what its
// object keeps there, never a run's custody (DESIGN.md §8 "A copy made here"). Quiet while the desk is inert (an object
// in hand, the pegboard open), as ICE's own ⌘D is. The ⌥-drag copy is ICE's alone still (petition BP-2).
// It takes the DESK'S SELECTION ALONE. ICE's keymap listens on the window, so it hears a ⌘D typed anywhere. It cedes to
// a text field and to a lease on the desk's editor (a pane's page, a note's words) itself, but it still runs while
// another view covers the desk (Godview's terminals, Chat), where it would copy a selection nobody sees. So ⌘D copies
// only while the frame shows the desk and the keyboard is the desk's: no field, no terminal's input, no kind's lease.

/** Whether a key the desk's keymap heard is the desk's now: the frame shows the desk, and what holds the keyboard is no
 * field and no lease of a kind's (ICE's own two gates, read again at the run). */
export function keysAreTheDesks(
  focus: Element | null = globalThis.document?.activeElement ?? null,
): boolean {
  if (getActiveView() !== "canvas") return false;
  // no document (a Node harness): nothing but the desk can hold the keyboard
  return focus === null || (!isEditableTarget(focus) && !keyboardClaimOf(focus).claimed);
}

/** ⌘D: the desk's selection copied as Duplicate copies it, when the key is the desk's. */
const duplicate = (engine: CanvasEngine): void => {
  if (keysAreTheDesks()) duplicateKeeping(engine);
};

/** What the field's `<Desk>` is handed as its keymap's overrides: read once, at the mount. */
export const DESK_KEYMAP: readonly KeymapEntry[] = Object.freeze([
  { key: "d", mod: true, run: unlessInert(duplicate) },
]);

/** What ⏎ presses when the keyboard stands on it. */
const PRESSED_BY_ENTER = ["button", "a[href]", "summary", '[role="button"]']
  .map((what) => `${what}:focus-visible`)
  .join(",");

/**
 * ⏎ ON A BUTTON IS THE BUTTON'S (PK-9, 2026-12-16). ICE's keymap holds ⏎ (it picks up the one object selected) and, before it
 * looks at the desk, prevents the key for whatever has the keyboard but a field; the desk is mounted behind every view, so a
 * button reached by Tab could not be pressed by ⏎, on the pegboard, in Plugins or anywhere else. (Nor can it by Space, which
 * the desk takes for its hand: only what answers Space itself hears it.) The key is stopped on the document: after every
 * handler of the frame's own, and before the window, where the keymap listens. Only for a button the KEYBOARD stands on
 * (`:focus-visible`): one a pointer pressed keeps the focus unseen, and ⏎ is then still the desk's. Answers the way back.
 */
export function cedeEnterToButtons(doc: Document = document): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof Element && event.target.matches(PRESSED_BY_ENTER))
      event.stopPropagation();
  };
  doc.addEventListener("keydown", onKey);
  return () => doc.removeEventListener("keydown", onKey);
}
