// WHAT IS LEFT OF A HELD KEY (SA-2, SA-7, 2026-12-24; DESIGN.md §7). A key that moves the keyboard as it is pressed, such as
// the Return that opens a spark's chat or the Escape that folds it, may still be held: its repeats would go on to what has
// the keyboard by then. A Return would send the message kept there half written, or run what stands at a terminal's prompt.
//
// AND OF A SENTENCE (SA-7, 2026-12-26; §8 "A spark's chat, over any view") whose field goes from the page as you write it.
// Nothing has the keyboard then, and that is where the desk hears its keys: a B would open the object library, and a ⌫
// delete what is selected.

/** What is `left` goes to nobody, until a key says it is `over`, and that key goes on. Answers the way to end it before. */
function dropKeys(
  left: (event: KeyboardEvent) => boolean,
  over: (event: KeyboardEvent) => boolean,
): () => void {
  const hear = (event: KeyboardEvent): void => {
    if (over(event)) end();
    else if (left(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const end = (): void => window.removeEventListener("keydown", hear, true);
  window.addEventListener("keydown", hear, true);
  return end;
}

/** What is left of `key`, if it is held, goes to nobody. This ends as the key is pressed anew, not as it is let go: a Mac
 * says nothing of a key let go while ⌘ is down. */
export function dropRepeatsOf(key: string): void {
  dropKeys(
    (event) => event.key === key,
    (event) => event.key === key && !event.repeat,
  );
}

/** What is left of a sentence whose field has gone goes to nobody: every key while nothing has the keyboard, but for a
 * chord with ⌘ (Ctrl off the Mac), which is no part of one. This ends at a press of the pointer, at Tab or Escape, or once
 * something has the keyboard. */
export function dropRestOfSentence(): void {
  const end = dropKeys(
    (event) => !event.metaKey && !event.ctrlKey,
    (event) => event.target !== document.body || event.key === "Tab" || event.key === "Escape",
  );
  window.addEventListener("pointerdown", end, { capture: true, once: true });
}
