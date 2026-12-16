# Essential pack

`@vibefield/plugin-essential`, plugin id `vibefield.essential`: what every desk has.

**A pack is what a person installs and removes, whole.** It is one plugin: one folder, one manifest, one version, and
every object it adds. Plugins shows a pack as one mat with its objects lying on it. The Essential pack is the one pack
that is **always installed**: a first desk is made from it, so nothing turns it off or removes it (contracts'
`isAlwaysInstalled`).

## Its objects, a folder each

| Object | Type (stored in boards) | Code | Files | Tests |
|---|---|---|---|---|
| Image | `desk.photo` | `src/image/` | `assets/image/` | `test/image/` |
| Note | `desk.note` | `src/note/` | `assets/note/` | `test/note/` |
| Comment pad | `vibefield.comment-pad` | `src/comment-pad/` | `assets/comment-pad/` | `test/comment-pad/` |
| Whiteboard | `desk.board` | `src/whiteboard/` | `assets/whiteboard/` | `test/whiteboard/` |
| Mini mat | `desk.minimat` | `src/mini-mat/` | `assets/mini-mat/` | `test/mini-mat/` |

In each code folder: `row.ts` is the object's row in the manifest (its name, its line to a person, what an agent may do
with it, its sticker and guide); `object.ts` the binding the row names, exported by `src/renderer.ts`; `agent.ts` what an
agent's tools do. `assets/<object>/` holds its `sticker.svg` and the `guide.md` an agent reads. The pack's own files sit
at `src/`: `manifest.ts` (the five rows, in the order a person meets them), `ids.ts`, `picture.ts` (where each object
lies on the pack's mat), `renderer.ts`, `index.ts`.

## The engine's objects

The engine (ICE) draws the image, the note, the whiteboard and the mini mat (contracts' `ENGINE_OBJECTS`). Their kinds are
the engine's, registered with every desk before any plugin is read, so a board that holds one always draws it, even with
the pack not staged. What the pack holds for them is everything VibeField says and does about them: their names and
lines, their stickers and guides, and what an agent can do with each.

So an engine object's row declares **no** props, groups, tray entry or interaction: the engine keeps its durable half, and
a second copy would only drift. Its binding is `engineObject(type, agentHalf)`: no kind, no pass, no WGSL. Only this pack
may bind one. The comment pad is the pack's one kind of its own, written as a third party writes one, through
`@vibefield/plugin-sdk` alone (`test/imports.test.ts` holds the wall).

## Adding an object

1. A folder `src/<object>/` with its `row.ts`, its `object.ts` (a kind through `@vibefield/plugin-sdk/desk`) and, if
   agents may use it, its `agent.ts`; `assets/<object>/` with its sticker and guide; `test/<object>/` with its tests.
2. Its row in `manifest.ts`'s `objects`, in the order a person should meet it, and its binding exported from
   `renderer.ts` under the name the row's `binding.kind` gives. Its place on the mat in `picture.ts`.
3. Its type is new and owned: `vibefield.essential.<name>`. Only the five above keep older names.
4. `pnpm --filter @vibefield/plugin-essential gen:manifest`, then `test`, `build` and `pnpm plugin check plugins/essential`.

## What never changes

An object's **type** and its **props' names and meanings**: every board that holds one stores them. The image's type
still says "photo" and the pad's is the id of the plugin it once was; a prop is only ever added, with a default that
reads an older object as it was. Words, folders and file names may change; these never do.
