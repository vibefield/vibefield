# VibeField

A personal programmable field for agentic computing — a desk (ICE's GPU canvas) of object kinds and
live portals, a two-plane daemon pair per device (`fieldd` Node product plane · `field-native` Rust
native plane), a private mesh across machines, and an iPhone companion. *(Corrected 2026-10-28, the
housekeeping pass: this said "infinite canvases hosting live widgets"; the widgets left at the desk
landing, design-00's desk amendment of 2026-10-08.)*

> Build anything. See everything alive.

## Monorepo layout

| Path | What |
|---|---|
| `packages/contracts` | `@vibefield/contracts` — zod-first source of every VibeField-owned protocol; `gen/` JSON Schema → typify'd Rust |
| `packages/sound` | `@vibefield/sound` — the sound identity, DESIGN.md §14 in code (track SD): the field and its chord, the Starlight voice, the spaces, the masters, the family, the phone's touch, and the voice policy that decides when the field speaks. A second zero-dependency root beside contracts: Electron main, the window, the package-time tools and plain `node` all run it (`.ts` specifiers, erasable syntax); wall R31 keeps its source to its own files |
| `packages/field-native` | Rust native-plane daemon: mgmt server, D8 pairing, MeshGateway (truffle node), and the TerminalUnit that supervises the `field-terminal-host` cells — the native floor that outlives fieldd (NF-0…7). Ghosttea's `TerminalService` runs in each CELL binary (TC-S2), and a cell's door is reached remotely over the sidecar's route (T). *(Row corrected 2026-09-14 by the TM review: it named an embedded TerminalService and an NF-remote half, which retired at TM-1 `afc35b15`.)* |
| `packages/fieldd` | Node product-plane daemon: NativeLink, TokenService, ProductAPI (dual-WS), MeshClient, DocumentService, ArtifactService |
| `packages/users` | the multi-persona layer: the users.json lock, per-user roots, mint/migrate (UA track) |
| `packages/logging` · `packages/audit` | the structured logging/diagnostics pipeline and the append-only audit log (LOG track) |
| `packages/plugin-sdk` | the door plugins come through — walls rule R10 keeps `plugins/*` SDK-only |
| `packages/fieldd-client` | renderer/worker client — loopback WS + React hooks |
| `packages/fieldd-supervisor` | Node-only fieldd discovery/adopt/spawn/shutdown library — executes inside Electron main, never a process of its own |
| `packages/screenshot` | `@vibefield/screenshot` — Node-only host of the native screenshot helper (SNAP track): spawns one `--once` helper, reads its one-line protocol (`contracts/src/screenshot.ts`), owns the timers and the still ring; Electron main composes it, wall R19 keeps Electron out |
| `packages/trust` | `@vibefield/trust` — Node-only: the ONE Ed25519 check and trust-root verifier (TD-2/TD-3) that fieldd, the authoring kit (re-exported), the stager and Electron main's update provider all call; walls R27/R28 keep it out of browser code and keep its own imports to contracts + `node:` (WP12 D2) |
| `packages/electron-shell` | Electron main + preload + the tiny renderer host, and the renderer's vite build — a composition root with no product logic |
| `packages/field-app` | the browser-compatible renderer product: boot machine, DocManager, the FieldView units (session/canvas/persistence/chrome/previews), HUD |
| `packages/design-kit` | the design kit — tokens, primitives, glyphs, the face and the logo (DESIGN.md made code; its DOM and GL card dressing left with the desk, DK-17) |
| `packages/plugin-runtime` | plugin manifest / registry / renderer context (P0 core of the design-03 plugin system) |
| `packages/live-surfaces` | `@vibefield/live-surfaces` — the live-surfaces foundation (LSF): the surface lifecycle, demand and frame queue the desk's portals ride |
| `plugins/*` | built-in plugins at the repo root (product actors beside the platform — plugin spec §5.1), each a pack, what a person installs whole (MK-S1): `essential` (the Essential pack, always installed: the image, the note, the comment pad — VibeField's own object kind, DK-8 — the whiteboard and the mini mat, a folder for each), `browser-pane` (the browser pane — the first portal, PT-1), `simulator` (the iOS Simulator's phone, PT-S1), `mind-map` (the mind map — ideas in the desk's hand on one sheet, WW-1; loaded by a checkout's run, not in the packaged lineup) |
| `apps/desktop` | packaging-only: delegating scripts + the electron dep; no application source lives here — the native helpers' sources do (`native/macos/live-surface-capture` the SCK helper · `native/macos/screenshot-helper` the Swift screenshot helper · `native/windows/screenshot-helper` its Rust twin, an own-workspace crate) with their build/test/verify scripts under `packaging/` |
| `apps/ios` | the iPhone companion — thin xcodeproj over the `VibeFieldKit` SPM package (FieldHome · FieldAgents · FieldMesh · FieldTerminal · FieldDesign · SwarmPhysics). Deliberately outside `pnpm verify` (the gate must not require Xcode); its gate is the `xcodebuild` commands in `apps/ios/README.md` |
| `docs/` | the main-tracked corpus: `ROADMAP.md` (now/next) · `LANDED.md` (append-only history) · `DECISIONS.md` (decision index) · `UI_SYSTEM.md` (where `DESIGN.md` lives in code) · `AGENT_PLANE.md` + `agent-plane/` (the three-repo agent plane) · `desk-gates.md` (the landing gates) · [Windows setup and compatibility](docs/WINDOWS_PORT_STATUS.md) · `perf/` (measurement records) · `plugin-authoring/` (generated by `pnpm gen:docs`; never hand-edited) |
| `tooling/dev-runner` | repo-owned desktop development supervisor: Vite HMR, watched process builds, safe Electron/daemon restarts, native/codegen refresh, and Nx affected typechecks |
| `tooling/plugin-build` · `plugin-cli` · `create-plugin` | the plugin authoring kit: the build, the `vibefield-plugin` CLI and the scaffold |
| `tooling/*` (the rest) | `test-env` (the shared test-environment shims) · `terminal-perf` (terminal measurements) · `glyphs` (the glyph builder) · `dealt-icons` (vendors the dealt icons' engine and tables, each source pinned by its sha256; AP-2) |

*(Not in the tree: `services/push-relay`, the one cloud hop of design-00's EL3 — the APNs wake-hint relay — is planned and holds no code yet. Corrected 2026-10-28, the housekeeping pass: the table listed it as a path.)*

## Getting started

**Windows x64** · Clone into a short local NTFS path with room for the sibling checkout.
Follow the [PowerShell setup and current limitations](docs/WINDOWS_PORT_STATUS.md),
then run `pnpm.cmd verify:windows` for the desktop checks or `pnpm.cmd dev` for development.

Prereqs: node per `.nvmrc` (`corepack enable` for pnpm) · Rust per `rust-toolchain.toml` (rustup reads it; `rustup toolchain install`) · `cargo install cargo-typify` ·
one SIBLING CHECKOUT beside this one: `../rosetta-pin` (rosettad is built from it; dedicated to its pin
since 2026-10-03) — `node scripts/siblings.mjs fetch rosetta` creates it at its pin.
*(Corrected 2026-11-17, the EL8 to mille 0.3.6: this said TWO, with `../mille-pin` (FS-1b, the files
service window) second. mille's packages are exact registry pins since, so no build reads that checkout;
it stays in `siblings.lock.json` as the dev overlay's coordinate: `pnpm siblings use mille`.)*
*(Corrected 2026-10-26, puppeteer 0.2.3: this said THREE, with `../puppeteer` first (AR-0; its packages were
`link:` rows). Its packages are exact `@vibefield/puppeteer-*` registry pins since, so no build reads that
checkout; it stays in `siblings.lock.json` as the dev overlay's coordinate: `pnpm siblings use puppeteer`.)*
*(Corrected 2026-10-23, the EL8 to ghosttea 0.13.1: this said FOUR — `../puppeteer`, `../rosetta-pin`,
`../truffle-rfc025` and `../ghosttea-0.11.2` — and left out `../mille-pin`, required since 2026-10-05.
ghosttea 0.13.1 is released on every plane and declares truffle exact 0.7.19, so no build reads
`../ghosttea-0.11.2` or `../truffle-rfc025` any more. Preflight on a fresh tree with no checkout
beside it names exactly the three above (measured on James's Mac mini). Both stay in
`siblings.lock.json` as the dev overlay's coordinates: `pnpm siblings use ghosttea` / `use truffle`.)*
**Released siblings.** truffle and ghosttea are released on every plane, so no build reads their
checkouts. truffle's crate is an exact registry pin (`Cargo.toml`) and its mesh sidecars come from npm
at the same version (Go is no longer a prereq). The iOS kit's Swift plane takes truffle at the version
the pinned ghosttea declares, which can trail the crate until a ghosttea declares the newer one
(DECISIONS TB). `Cargo.toml`, `pnpm-workspace.yaml` and `apps/ios/VibeFieldKit/Package.resolved` hold
the numbers. *(Corrected 2026-10-28, the housekeeping pass: this paragraph told the RFC 025 petition
window's history, from 2026-09-16 through the truffle split of 2026-10-27, in eight dated
parentheticals with their version numbers; LANDED and git hold that history.)* The repo still
does not build standalone: rosetta (rosettad) is a checkout until its release is recorded (RD-5);
puppeteer's was recorded on 2026-10-26 and mille's on 2026-11-17 (0.3.6). Every revision is pinned in
`siblings.lock.json`:
`pnpm siblings` prints the state, `pnpm preflight` fails on drift, `pnpm siblings:pin` is the
deliberate upgrade — it records the new SHAs, builds rosettad at them, proves the agent catalog
(wall R23) and, since 2026-10-04, typechecks the consumers (`pnpm typecheck`), so a sibling type
change only this repo's compiler can see fails the pin, not a later gate; any red keeps the new
SHAs recorded and exits 1 (`--skip-typecheck` for the deliberate case, said when used).
`@vibecook/ice` stays an exact npm pin and needs no checkout. Every number
lives in the manifests (`Cargo.toml`, `pnpm-workspace.yaml`); cite them from there, not from prose
— this line said `=0.7.11`/`0.2.0` until 2026-08-07, and its ice pin still read `0.4.0` on
2026-09-16 when the manifest had been at `0.11.0` for weeks, which is why it now names none.

```sh
node scripts/siblings.mjs fetch rosetta  # clone at its pin; preserves existing checkouts
pnpm install
node scripts/electron-binary.mjs # Electron's binary: its package has no postinstall (fetched lazily otherwise)
pnpm siblings       # the sibling checkouts: path, pin, dirtiness, built binaries
pnpm siblings:build # rosettad from ../rosetta-pin (and any unreleased sibling's JavaScript)
pnpm preflight      # tool versions + sibling pins + import-boundary walls
pnpm hooks:install  # one-time: wires scripts/git-hooks (the dev-local push guard)
pnpm dev            # desktop app dev loop
pnpm dev:studio     # desktop app + development Studio
pnpm dev:design     # open/focus Studio on the active dev host
pnpm dev:design:web # optional browser-only catalog loop (no live app authority)
pnpm verify         # full gate: typecheck · biome · rustfmt/clippy · TS+Rust tests · gen freshness
```

CI runs the same lock-driven commands in the same order (`.github/workflows/verify.yml`). A released
sibling (truffle, ghosttea, puppeteer, mille) is linked back only through the dev overlay:
`pnpm siblings use NAME`; a linked mille exports generated `dist` files, so rebuild it after editing
its sources with `node scripts/siblings.mjs build-js mille`.
*(Corrected 2026-11-17, the EL8 to mille 0.3.6: the block fetched, installed and built mille, and CI's
`.github/actions/prepare-mille` did the same; mille comes from npm with the install since.)*
*(Corrected 2026-10-28, the housekeeping pass: the block fetched, installed and built ghosttea,
released on every plane since the EL8 to ghosttea 0.13.1, and left out rosetta and mille.)*

Env toggles are documented in `.env.example` (nothing auto-loads it — export in your shell).

## Development loop

`pnpm dev` starts one VibeField-owned lifecycle supervisor directly; that supervisor uses
Nx for workspace change detection and affected typechecks while it manages the
long-running stack:

- Vite hot-updates renderer code, including renderer-facing workspace packages and plugins.
- esbuild watches Electron main/preload and both fieldd runtime artifacts. A successful change
  publishes one immutable, content-addressed runtime snapshot and performs one debounced Electron
  restart; a failed or superseded build leaves the last valid snapshot running.
- Contract edits regenerate schema/Rust bindings before rebuilding `field-native`. Native edits
  rebuild the repo-owned sidecar. Plugin manifest edits regenerate installed metadata before
  restart, and a service's whole relative-import closure (resolved via esbuild metafile, bare
  imports external) is watched and hashed — not just its entry file. These critical watchers
  start before initial codegen/build, buffering startup edits until the serialized refresh queue
  is ready.
- Snapshots carry two identities: the combined runtime and the daemon plane
  (fieldd bundle/harness/wasm/native/plugin services). A shell-only edit restarts Electron alone
  and the new shell **adopts** the running fieldd/field-native pair through the buildId-gated
  probe (dev runs `leave-running`, the production shape); only a daemon-plane change reaps and
  respawns the pair. The runner owns final teardown at session end. Dev state, logs, snapshots,
  and Electron user data are isolated under `.vibefield/dev/`; an atomically published
  per-worktree lock refuses a second live stack. Studio commands from a second CLI invocation
  attach through a boot-scoped local command endpoint; they never start another daemon, Vite, or
  Electron stack.
- Nx watches the complete workspace graph and runs initial plus affected typechecks in the
  background. `pnpm build`, `pnpm test`, and `pnpm typecheck` use the same graph and local cache;
  `pnpm verify` remains the uncropped release-quality gate.

The development watcher is deliberately repository-bounded: it does not watch
sibling checkouts (`../rosetta-pin`, any overlay-linked sibling) or their manifests. After changing dependencies or package manifests, run
`pnpm install` and restart `pnpm dev`; installs are never performed implicitly by the watcher.
*(Corrected 2026-11-18, item 536: this named `../mille-pin` beside `../rosetta-pin`; since the EL8 to mille 0.3.6
(2026-11-17) mille comes from npm, and `../mille-pin` is a checkout only while the overlay links it.)*

`pnpm dev:studio` starts the real product and VibeField Studio under the same runner, Vite server,
and Electron host. `pnpm dev:design` is the compatibility entry focused on that same Studio; when
`pnpm dev` is already running it opens or focuses Studio through the local runner command endpoint.
Studio has its own sandboxed window, non-persistent session, and narrow appearance-preview preload;
it receives no product, daemon, plugin, user, tray, or diagnostic capabilities. The renderer
imports shipping tokens and production view compositions, and Live mode applies one complete,
ephemeral appearance snapshot without changing product settings. `pnpm dev:design:web` keeps the
faster catalog-only loop on port 5174 when native behavior and live app preview are unnecessary.
`pnpm smoke:studio` runs the physical Electron acceptance path: a real Studio UI edit reaches the
real product, survives a product reload, clears when Studio closes, and keeps fieldd operational.
Ownership and contribution rules live in
[`docs/UI_SYSTEM.md`](docs/UI_SYSTEM.md).

The agent plane — puppeteer (the agent runtime), rosetta (agent history) and this repository, as one
system — is indexed by [`docs/AGENT_PLANE.md`](docs/AGENT_PLANE.md), whose umbrella page
[`docs/agent-plane/architecture.html`](docs/agent-plane/architecture.html) carries the ownership law,
the seams and the walls.

Design docs live in `draft/` — local-only, tracked on the `dev-local` branch
(`pnpm commit-draft` snapshots them; the branch is never pushed).
