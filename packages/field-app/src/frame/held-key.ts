// WHAT IS LEFT OF A HELD KEY (SA-2, SA-7, 2026-12-24; DESIGN.md §7). A key that moves the keyboard as it is pressed, such as
// the Return that opens a spark's chat or the Escape that folds it, may still be held: its repeats would go on to what has
// the keyboard by then. A Return would send the message kept there half written, or run what stands at a terminal's prompt.

/** What is left of `key`, if it is held, goes to nobody. This ends as the key is pressed anew, not as it is let go: a Mac
 * says nothing of a key let go while ⌘ is down. */
export function dropRepeatsOf(key: string): void {
  const hear = (event: KeyboardEvent): void => {
    if (event.key !== key) return;
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      window.removeEventListener("keydown", hear, true);
    }
  };
  window.addEventListener("keydown", hear, true);
}
