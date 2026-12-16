import { sayStatus, withdrawStatus } from "./status-line";

// THE FIELD THAT COULD NOT BE SAVED, IN THE WINDOW (DESIGN.md §8 "The status line", added 2026-12-16). The persistence
// controller tells it, at each refused save and at each one that lands; the line holds one notice from the first refusal
// to the save that ends it, through every retry between, and then says "Saved" once. A save that lands with nothing
// refused before it says nothing: a field saves all day. A save fieldd refused for good has words of its own: nothing is
// tried again, so nothing may promise it.

const UNSAVED = "board:unsaved";
const UNSAVABLE = "board:unsavable";
const SAVED = "board:saved";

let told = false;

export function sayBoardUnsaved(forGood = false): void {
  told = true;
  withdrawStatus(SAVED);
  withdrawStatus(forGood ? UNSAVED : UNSAVABLE);
  sayStatus({
    id: forGood ? UNSAVABLE : UNSAVED,
    text: forGood
      ? "This field can't be saved from this window any more. Copy what you need from it, then close the window and open it again."
      : "This field isn't saved yet. Keep this window open while VibeField tries again.",
    hold: true,
  });
}

export function sayBoardSaved(): void {
  if (!told) return;
  withdrawBoardUnsaved();
  sayStatus({ id: SAVED, text: "Saved" });
}

/** The field left this window, or its window is closing: what it owed is said by whoever took it. */
export function withdrawBoardUnsaved(): void {
  told = false;
  withdrawStatus(UNSAVED);
  withdrawStatus(UNSAVABLE);
}
