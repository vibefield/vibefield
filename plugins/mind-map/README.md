# Mind map

`vibefield.mind-map` — a mind map as an OBJECT on the desk: ideas written in the desk's hand on one sheet of paper
that is as big as the map (track WW, "Pen & Sheet"). It is a plugin kind, built as a third party builds one:
everything it imports of the engine comes through `@vibefield/plugin-sdk` (`/desk`, and `/canvas` for the object's
place and size), and the host compiles it exactly as it compiles the desk's own kinds.

## What it does

- **A map on one sheet.** One idea at the centre, every other idea under another. The paper fits the map: it grows
  under the pen and is trimmed when the pen is put down, and the centre's word never moves on the desk when it does.
- **Two shapes, a map's own option** (Shape on the selection bar): a TREE of long curves — the centre's ideas round
  it, each idea's leaves in a list under it, sizes by depth — or a WEB of words round the centre joined by lines.
  Two more options: Colour (a colour a branch, or one ink) and Leaves (in a list, or a line each).
- **Written by the desk's pen.** Each idea is a glyph run read from the hand's face at any zoom: a letter typed is
  written at the hand's pace, words an agent or a paste lays arrive as words do, the curve to a new idea is drawn
  just before it and a keeper's ring just after. Words the face has no letters for (Chinese, an emoji) are drawn by
  the host's text raster.
- **Worked like a mind-map app.** Pick it up (↩ or a double-click) and its keys are the map's:

  | an idea selected | writing |
  | --- | --- |
  | ⇥ an idea under it · ↩ one after · ⇧↩ one before · ⌥⇥ one over | ↩ done · ⇥ done, and an idea under it |
  | typing writes over it · F2 or ⌘↩ writes in it | Esc puts back what it said (a new idea goes) |
  | ⌫ takes it away with what stands under it · ⌘⌫ only it | ↩ on an empty idea starts a new list |
  | the arrows walk · ⇧ and an arrow adds · ⌘A all · ⌥⌘A the ideas under it | ⌫ on an empty idea takes it away |
  | ⌘↑ ⌘↓ move it among the ideas beside it · ⇧⇥ out a level | the arrows are the caret's |
  | Space folds it · ⌘D copies it beside itself · Esc leaves the map | |

  Both: ⇧⌘E a ring · ⌘U a line under · ⇧⌘X a line through · ⇧⌘H the highlighter · ⌘Z ⇧⌘Z. With the pointer: a
  click selects, a click on the idea selected (or two clicks) writes there, ⌘-click takes an idea in or out, ⇧-click
  the ideas beside it, a drag on the bare paper draws a box. A drag carries the ideas selected with what stands under
  them: onto an idea they go under it, at its top or bottom edge before or after it, ⌥ lays a copy, on nothing they
  glide home. A tap on an idea of a map lying on the desk selects it there too, and the keys work without picking it up.
- **A copy is three things in one write:** the words as a Markdown list (two spaces a level, a keeper in bold), a
  rich list for a word processor, and the branch itself, which another map lays again with its marks, rings, lists
  and folds. A paste reads a map's own branch first, then a rich list's items, then the text's lines (a tab, an
  indent, a Markdown bullet, number or heading is a level).
- **An agent works it by id.** `read_map` gives the outline and each idea's id; `add_ideas` (from an outline of its
  own), `edit_idea`, `mark_ideas`, `move_ideas` and `remove_ideas` each write the map once, a change the person can
  undo.

## The loop

```sh
pnpm --filter @vibefield/plugin-mind-map gen:manifest   # src/manifest.ts → vibefield.plugin.json
pnpm --filter @vibefield/plugin-mind-map build          # dist/renderer.js, its .wgsl inlined
pnpm --filter @vibefield/plugin-mind-map test           # the units and the kind harness (no GPU, no DOM)
pnpm plugin check plugins/mind-map                      # the kit's whole suite, against the built module
pnpm playground plugins/mind-map --still                # each state drawn on Dawn, held to test/still.golden.json
pnpm still                                              # the same, with every plugin's, in the playground's suite
pnpm plugin try plugins/mind-map                        # a new (blank) one laid on a fresh board in the app
pnpm --filter @vibefield/field-app exec vitest run test/mind-map-plugin.test.ts   # the map in the host
```

## Where things are

| file | what it is |
| --- | --- |
| `src/manifest.ts` | the DURABLE half: the `map` cell, the three options, the pen, where the centre stands, the tray entry, the agent's tools |
| `src/model.ts` | the map: ideas, each its own ink; the cell's rows; the view a fold makes |
| `src/ops.ts` | what is done to a map: new ideas, taking away, moving, folding, dropping, laying pieces, marks |
| `src/layout-tree.ts` · `src/layout-web.ts` | the two shapes, pure functions of the ideas and the face |
| `src/outline.ts` | the map as words: what a copy carries, what a paste reads, the Outline an agent reads |
| `src/editor.ts` | the keys, the pointer, the clipboard and the session — no DOM, no GPU |
| `src/writing.ts` | the desk state: each map read, laid and drawn — runs, bitmaps, parts, glides |
| `src/hand.ts` | the document (a change and the sheet's size in one transaction), the desk's field, the hand that holds a map |
| `src/kind.ts` · `src/pass.ts` · `src/record.ts` · `src/*.wgsl` | the kind, its pass, its GPU records and its shader |
| `src/acts.ts` · `src/agent.ts` | the selection bar's options and the held bar's tools; what an agent can do |
| `src/cells.ts` | where each prop lives in the document: the cells the hand and the acts write |

## What is not built, and what is not checked

- **One cell a map.** The design (WW-D1) asks for every idea to be an entity of its own, so two desktops writing
  different ideas at once both keep their words. The plugin kit gives a kind its own props and no entities of its
  own, so a map is one cell written whole: each idea keeps its own row in it (its id, its hand, its words, its marks),
  and when two desktops change one map at the same time the later write is the map. A door in the SDK for a kind's
  own entities would lift that; the rows are shaped to move to it.
- **A map lays again at every change.** A map of a few hundred ideas is laid in milliseconds; one of two thousand
  (the most a map holds) is laid in a noticeable moment at each landing.
- **The raster's road is plain.** Words drawn by the host's text raster carry no marks (a highlighter, a line) and
  are not written letter by letter: those are the pen's.
- **While an idea is written the paper is ahead of its size.** The sheet is drawn growing under the pen, and its
  size lands with the words (↩, ⇥, a second without a key). For that moment the grown strip is past the object's
  rect: a press there is off the object, and the desk puts the map down with its words landed. The map does not widen
  its reach to cover it, because the widest kind's reach pads every pick on the desk.
- **By night the colours are the day's.** The night is the desk's light, as for every kind; the branches' hues are
  not lifted for it, and read close to one dark ink.
- **In a checkout, not in the packaged app.** A run from a checkout (`pnpm dev`, every smoke) loads each plugin under
  `plugins/`, so the map hangs on the pegboard there, clipped among the papers; the app's build builds it (it is a dev
  dependency of field-app, as the simulator is). The PACKAGED app carries only the named list
  (`apps/desktop/packaging/bundled-list.mjs`), and the map is not on it: that lineup is ruled, not assumed.
- **Checked.** With no desk (this package's suite): the model, both layouts (no word on a word, no stroke through a
  word or across another), the clipboard's forms, every act, the editor's keys and pointer against a document with a
  history, the desk state on both roads and in both orders a face can land, the agent's tools, the kind harness over
  every state. On Dawn (`pnpm still`): each state compiled and drawn by day and by night. In the host
  (`packages/field-app/test/mind-map-plugin.test.ts`): the row compiled as the app compiles it, on a real engine and
  document with ICE's real editor — the sheet's size written after a map with none (no undo step, the centre's word
  where it was), an option taken on the bar (one step), an idea made and written in a hand (one transaction with its
  size, one undo), Esc and undo from the field, a tap on a map lying on the desk. In the app (`pnpm plugin try`,
  2026-12-06): a new map laid, its kind made on the real device, at rest; and a worded map under a scratch id drawn by
  the pen, coloured by branch, its sheet resized, at rest.
- **Not checked:** the map under a person's hand in the running app — a real pointer in a hand (a drag, a box, ⌥ for
  a copy, the keys held with a press), an input method, the system clipboard, a sheet growing while it is held, and two
  desktops on one map.
