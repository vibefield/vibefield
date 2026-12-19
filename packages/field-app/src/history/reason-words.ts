// A REASON, STANDING ALONE (DESIGN.md §8 "History", the session row and the conversation's foot). A row says why it
// has no act inline, in lower case ("folder missing", "not installed"). Where the same reason stands by itself (the
// conversation's foot, ③ in place of a folder's tree, a door's refusal) it is a sentence of its own.

/** `text` with its first letter a capital; the rest as it is ("ran on Studio" stays "Ran on Studio"). */
export function sentence(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}
