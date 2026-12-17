# Mind map

`vibefield.mind-map` — a mind map as an OBJECT on the desk: ideas written in the desk's hand on one sheet of paper
(track WW, "Pen & Sheet"). On the desk it is a still of the whole map. Opened, as the whiteboard is, the sheet keeps its
size and is a view onto a map with no edge. It is a plugin kind, built as a third party builds one: everything it
imports of the engine comes through `@vibefield/plugin-sdk` (`/desk`, and `/canvas` for the cell its words live in), and
the host compiles it exactly as it compiles the desk's own kinds.

## What it does

- **One sheet, one size.** 600 × 400, whatever the map. Lying on the desk it shows the whole map and takes no tap, key or
  wheel: a press is the desk's (select it, move it). One idea stands at the centre, every other idea under another.
- **Opened, a view with no edge.** ↩ or a double-click opens it, and only then is it worked. Two fingers or the wheel
  slide the map; a pinch, or ⌘ with the wheel, brings it closer about the pointer; a drag with Space held or with the
  middle button slides it. A key brings the idea it works onto the sheet, and what is carried to the sheet's edge slides
  the map. Put down, the sheet flies home showing the whole again.
- **What is selected is one shape.** One line runs round every idea selected and along the branches between them, in the
  branches' own colours, well clear of the words, and flows from what was selected to what is (`src/contour.ts` says what
  it goes round; the shader sums a soft field a piece and draws the line where the sum crosses a half). A click on the bare
  paper leaves nothing selected.
- **Two shapes, a map's own option** (Shape on the bar in hand): a TREE of long curves — the centre's ideas to its
  right first (three, then half of them), the rest to its left, sizes by depth — or a WEB of words round the centre joined by lines.
  Two more options: Colour (a colour a branch, or one ink) and Leaves (a line each, or in a list under their idea).
- **Written by the desk's pen.** Each idea is a glyph run read from the hand's face at any zoom: a letter typed is
  written at the hand's pace, words an agent or a paste lays arrive as words do, the curve to a new idea is drawn
  just before it and a keeper's ring just after. Words the face has no letters for (Chinese, an emoji) are drawn by
  the host's text raster.
- **Worked like a mind-map app.** Opened, its keys are the map's:

  | an idea selected | writing |
  | --- | --- |
  | ⇥ an idea under it · ↩ one after · ⇧↩ one before · ⌥⇥ one over | ↩ done · ⇥ done, and an idea under it |
  | typing writes over it · F2 or ⌘↩ writes in it | Esc puts back what it said (a new idea goes) |
  | ⌫ takes it away with what stands under it · ⌘⌫ only it | ↩ on an empty idea starts a new list |
  | the arrows walk · ⇧ and an arrow adds · ⌘A all · ⌥⌘A the ideas under it | ⌫ on an empty idea takes it away |
  | ⌘↑ ⌘↓ move it among the ideas beside it · ⇧⇥ out a level | the arrows are the caret's |
  | Space (let go with no drag) folds it · ⌘D copies it beside itself · Esc leaves the map | |

  Both: ⇧⌘E a ring · ⌘U a line under · ⇧⌘X a line through · ⇧⌘H the highlighter · ⌘Z ⇧⌘Z. With the pointer: a
  click selects, a click on the idea selected (or two clicks) writes there, ⌘-click takes an idea in or out, ⇧-click
  the ideas beside it, a drag on the bare paper draws a box, a click on it leaves nothing selected (then an arrow selects
  the idea last selected again, ⌘A all, and a paste goes under the centre). A drag carries the ideas selected with what stands under
  them: onto an idea they go under it, at its top or bottom edge before or after it, ⌥ lays a copy, on nothing they
  glide home.
- **A copy is three things in one write:** the words as a Markdown list (two spaces a level, a keeper in bold), a
  rich list for a word processor, and the branch itself, which another map lays again with its marks, rings, lists
  and folds. A paste reads a map's own branch first, then a rich list's items, then the text's lines (a tab, an
  indent, a Markdown bullet, number or heading is a level).
- **An agent works it by id.** `read_map` gives the outline and each idea's id; `add_ideas` (from an outline of its
  own), `edit_idea`, `mark_ideas`, `move_ideas` and `remove_ideas` each write the map once, a change the person can
  undo.

- **Its card in the hand is the map.** Made into a card it is written on its own paper as a small tree, its centre high
  where the fan shows it, each branch's colour blooming toward where it grows; picked up, the pen writes it again. A map too
  big to be read whole loses its deepest ideas first, then its last branches. A web's card is the same tree.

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
| `src/manifest.ts` | the DURABLE half: the `map` cell, the three options, the pen, the sheet's size, the tray entry, the agent's tools |
| `src/model.ts` | the map: ideas, each its own ink; the cell's rows; the view a fold makes |
| `src/ops.ts` | what is done to a map: new ideas, taking away, moving, folding, dropping, laying pieces, marks |
| `src/layout-tree.ts` · `src/layout-web.ts` | the two shapes, pure functions of the ideas and the face |
| `src/outline.ts` | the map as words: what a copy carries, what a paste reads, the Outline an agent reads |
| `src/editor.ts` | the keys, the pointer, the clipboard and the session — no DOM, no GPU |
| `src/view.ts` | how a map lies on its sheet: the whole of it, and the hand's view of it opened |
| `src/contour.ts` | what the contour goes round: the ideas selected, and what joins them |
| `src/writing.ts` | the desk state: each map read, laid and drawn — runs, bitmaps, parts, glides, the view, the contour's pieces |
| `src/hand.ts` | the document (a change, one transaction), the desk's field, the hand a map is opened in |
| `src/kind.ts` · `src/pass.ts` · `src/record.ts` · `src/*.wgsl` | the kind, its pass, its GPU records and its shader |
| `src/acts.ts` · `src/agent.ts` | the tools and the three options of the bar in hand; what an agent can do |
| `src/card.ts` | what its card in the hand shows: the map cut to what reads, laid narrow, in the card's units |
| `src/cells.ts` | where each prop lives in the document: the cell the hand writes |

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
- **The pinch is taken from the desk.** The kit gives a kind its plain wheel in the hand (`open.wheel: "kind"`) and keeps
  the pinch for bringing the OBJECT closer. A map's sheet stays as large as it is, so the hand hears a pinch (and ⌘ with
  the wheel) at the window and takes it before the desk does, only while a map is in the hand. A door in the kit for a
  kind that zooms inside itself would replace that listener.
- **The view is not kept.** A map opened again starts from the whole of it (or from its centre's word, when the whole is
  too small to read), not from where it was left.
- **By night the colours are the day's.** The night is the desk's light, as for every kind; the branches' hues are
  not lifted for it, and read close to one dark ink.
- **In a checkout, not in the packaged app.** A run from a checkout (`pnpm dev`, every smoke) loads each plugin under
  `plugins/`, so the map hangs on the pegboard there, clipped among the papers; the app's build builds it (it is a dev
  dependency of field-app, as the simulator is). The PACKAGED app carries only the named list
  (`apps/desktop/packaging/bundled-list.mjs`), and the map is not on it: that lineup is ruled, not assumed.
- **Checked.** With no desk (this package's suite): the model, both layouts (no word on a word, no stroke through a
  word, none across another but for a few in a web of hundreds), the clipboard's forms, every act, the editor's keys and pointer against a document with a
  history, the view (the whole, a slide, a pinch, an idea brought onto the sheet, the sheet's edge), what the contour
  goes round, the desk state on both roads and in both orders a face can land, the agent's tools, the kind harness over
  every state. On Dawn (`pnpm still`): each state compiled and drawn by day and by night, and a map opened with several
  ideas selected — by its pixels, the contour is one shape with no hole between its branches, stands clear of their words,
  holds each of them and no other's, and nothing is drawn past the sheet. In the host
  (`packages/field-app/test/mind-map-plugin.test.ts`): the row compiled as the app compiles it, on a real engine and
  document with ICE's real editor and its real pointer adapter — nothing on the desk takes a tap, a key or a wheel; a
  change writes neither place nor size; an idea made and written in the hand (one transaction, one undo), Esc and undo
  from the field, an act and an option of the bar (one step, on what was selected), a click on the bare paper (nothing selected, the bar's
  acts on an idea dim), a pinch that moves the map and never
  reaches the desk. In the app (2026-12-16, its window driven by the browser's own events): one click selects the sheet
  and gives the map nothing, two open it; a map written by keys; all of it, a box and one idea selected; an idea carried
  onto another and undone; the wheel, a pinch, the middle button and Space with a drag, the opened sheet's frame the same
  after each; Space alone; Chinese words committed; an idea brought back onto the sheet; Ring and Shape pressed on the
  bar; Esc, the whole map on the desk again, and not a frame drawn at rest.
- **Not checked:** the map under a person's hand — a trackpad's own scroll and pinch, a real input method choosing among
  candidates, ⌥ for a copy, the system clipboard — and two desktops on one map.
