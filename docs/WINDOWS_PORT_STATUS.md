# Windows desktop setup and compatibility

## Status on 2026-12-14

The Windows x64 development build boots Electron, connects to the Node product daemon
(`fieldd`) and reaches the Rust native daemon (`field-native`). The native daemon owns
the named pipes, terminal processes and Freeway listener. Electron and the two daemons
can restart independently, so a successful window launch alone cannot establish that
socket handoff, process cleanup or identity checks work.

The audit started at `adeb63e5f` and used a local NTFS checkout, Node 26, pnpm 11 and the
pinned Rust MSVC toolchain. The signed Windows release remains open. The older notes
below describe past runs and decisions.

## Running without elevation

The Windows app targets a standard account with Developer Mode off. It uses named pipes
for local connections and directory junctions for local skill folders. The skill
importer keeps links as links. If Windows cannot preserve a file or relative link,
the import fails and removes its staging copy. It never copies the target's contents
in place of the link.

A Windows fieldd build includes `vf_record_acl.node` next to the executable. The
binding reads the owner and access rules of signed records through Windows handles.
Ship it with the matching fieldd build. The Windows user profile and the data
directory must support ACLs. New record directories get private inheritable
permissions before a key or a record is written. An existing store with untrusted
permissions and data in it needs review. Startup must preserve the files and
must not mint a replacement key over them.

## Set up a Windows development machine

Use Git for Windows, Visual Studio Build Tools with **Desktop development with C++**
and the Windows SDK, rustup with the x64 MSVC host, Node per `.nvmrc` and pnpm per
`package.json` (Corepack if installed). Use a short checkout path such as
`D:\src\vibefield`. Keep its parent writable for `..\rosetta-pin`. Keep the workspace,
temporary files and profile on NTFS. On exFAT, pnpm failed to link the workspace
packages with `EISDIR`, and Windows file permissions cannot protect a private key there.

Run these commands in PowerShell from the repository root. The first build needs
network access to the registries and the pinned public sibling repository.

The Rosetta revision in `siblings.lock.json` includes the
[Windows History changes](https://github.com/vibefield/rosetta/pull/75).
The fetch step below checks it out in `..\rosetta-pin`.

```powershell
rustup toolchain install --no-self-update
cargo install cargo-typify --version 0.7.0 --locked
node scripts/siblings.mjs fetch rosetta
pnpm.cmd install --frozen-lockfile
node scripts/electron-binary.mjs
pnpm.cmd siblings:build
pnpm.cmd preflight
pnpm.cmd verify:windows
```

For a shorter build and connection test, run `pnpm.cmd smoke`. It builds the native
binaries and the desktop shell and uses a disposable profile. Run `pnpm.cmd dev` for
the watched desktop. Its default profile is under `.vibefield\dev`. The runner
and smoke launcher resolve the Cargo target directory through `cargo metadata`.
When testing a different native build, check any inherited `FIELDD_NATIVE_BIN` override.

## What the Windows checks cover

The [Windows workflow](../.github/workflows/windows.yml) runs `pnpm.cmd verify:windows`
on pull requests and on demand. The command checks the workspace, builds the desktop
and runs the Rust workspace, screenshot helper, Windows dev-runner and selected Node
tests. It ends with a desktop smoke test. Studio and Godview are separate interactive
checks. Run `pnpm.cmd verify` as well for the full workspace. Its daemon tests
run one file at a time on Windows because they start real native processes.
The macOS release checks still need a Mac.

| Area | Failure found and adaptation | Evidence to check |
|---|---|---|
| Installation and builds | Drive letters broke dynamic worker imports. Several tools assumed POSIX separators, Unix executable names, or a fixed Cargo target. Use file URLs for Node imports and native paths for filesystem operations. | Preflight, fixture mirrors, typecheck, lint, dev-runner tests, build and smoke |
| Plugin tests | The SDK compiler host uses TypeScript's slash-separated probe paths. The runtime test yields on event-loop turns to exercise the same seeded changes independently of the Windows timer resolution. | Both plugin suites run in the Windows workflow and full workspace verification. |
| Account files | A reader could reopen `users.json` while every asynchronous replacement was in progress. After a sharing error, the writer retries the atomic rename between synchronous reads. | The 500-update test checks intermediate versions, complete JSON and the final value. |
| Agent sessions | The local bridge uses a current-user named pipe. The native daemon checks the client's token user, creation time and live process handle, then resolves its ancestry. | Native door tests and `packages/fieldd/test/agent-session.test.ts` |
| Skill installation | The local patch to Puppeteer runtime 0.4.17 discovers Windows executables and uses junctions for absolute local skill directories, including rollback. | Frozen pnpm install, agent runtime and extension tests |
| Freeway | The Windows host always refused its listener. The parent now uses [WSADuplicateSocketW](https://learn.microsoft.com/en-us/windows/win32/api/winsock2/nf-winsock2-wsaduplicatesocketw) for the spawned PID. Its private stdin carries a fixed-size record before the JSON bootstrap. The child validates a listening loopback TCP socket. | `cargo test --locked --test freeway_host` covers a real host, a truncated record, and a queued connection across replacement |
| Daemon startup | A child that never read its stdin could stall the supervisor. The write now observes cancellation and a deadline. A failed Windows startup under `stop-owned` also stops the newly spawned process tree so descendants release their executable files. | `@vibefield/fieldd-supervisor` tests and the fieldd native harness |
| Terminals | Saved local drive paths and file URLs now restore on Windows. The renderer rejects remote, UNC and device paths. Shell probes use Windows commands. | Godview reached a live `cmd.exe`, echoed a marker, split a pane and restored sessions. A shell without OSC 7 cannot report later directory changes. |
| Vitals | The Windows reader takes one process snapshot per tick and opens sampled processes with limited rights. It reads [CPU and start times](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes) and the [working set](https://learn.microsoft.com/en-us/windows/win32/api/psapi/nf-psapi-getprocessmemoryinfo). Disk-only I/O, footprint, wakeups and energy remain absent. | Native reader tests, fieldd pair tests and live CPU and memory rows in Godview |
| Hidden windows | A hidden renderer could wait indefinitely for its first animation frame before connecting. It can now start while hidden. | `pnpm.cmd smoke:studio` passed with separate sessions and preloads, publication while hidden, replay and restore |
| Test isolation | A temporary `HOME` on its own left the account profile available to Windows History discovery. The Godview and first-run fixtures now set `USERPROFILE`, `HOMEDRIVE`, `HOMEPATH` and `FIELDD_ROSETTAD_HOME` to the test user's paths and remove mixed-case overrides. | The `personEnvironment` tests in `verify:windows` check what a real child reports for its home and index. |
| Keys | Unix mode bits could not establish privacy. The key generator uses Windows PowerShell and the [.NET FileStream security overload](https://learn.microsoft.com/en-us/dotnet/api/system.io.filestream.-ctor?view=netframework-4.8.1) to create a new file and check the process user's protected ACL before writing. | Preflight and the trust key generator self-test |
| Native capture | The Windows screenshot helper has its own Rust workspace. | Clippy, protocol and geometry tests, and the release helper build |
| History and the agent index | Opening a directory or flushing a read-only file failed with Windows error 5. Rosetta now uses writable handles and a private stdin pipe for graceful shutdown. | `pnpm.cmd test:windows:history` exercises enrollment, startup, authenticated requests, transcript search, restart and announcement cleanup against the pinned daemon. It also runs in `verify:windows`. |
| Packaging | The single-executable builder and stager now agree on `fieldd.exe`. The package manifest accepts only the host's expected native Mille addon and still rejects foreign or extra binaries. | `pnpm.cmd census:assert` and `pnpm.cmd --filter @vibefield/desktop package:sea` check package contents and build the unsigned executable and sidecars |

## Remaining compatibility gaps

| Priority | Area | What still needs proof or implementation |
|---|---|---|
| Before release | Peer identity and custody | Exercise the current-user pipe across separate Windows accounts and sessions with the packaged app. Verify signed child identity, handoff refusal and private directory permissions after installation and upgrades. |
| Before release | Installation and updates | Exercise the complete Windows stage, NSIS install, upgrade, rollback and uninstall in a clean VM. Verify publisher identity, Azure signing, executable and helper signatures, pinned updates and the Windows update path. The release jobs and some SEA probes still use macOS signing tools, Unix signals and process lookup. |
| High | History durability | Exercise sudden power loss during publication on a disposable Windows VM. Rosetta flushes staged files and keeps the Unix directory sync on Unix. The Windows path has no equivalent directory barrier. |
| High | Typed agents | Godview reaches the typed-agent step after the History and terminal checks. The [agent gateway](../packages/fieldd/src/agent-gateway.ts) deliberately offers no launcher on Windows. A Windows launcher needs to preserve argument boundaries, process identity, cancellation and exit status. The Electron typed-agent tests use a native Windows stub. Godview still needs a verified interactive launcher. Never type an agent name before verifying that its launcher points to the stub. |
| High | Terminal links | Godview records a Ctrl-click on a web link and verifies that the desktop ignores the click on a short local file path. A longer drive path in a narrow split pane failed to highlight. Check wrapped paths and file URLs separately. |
| High | Processes and files | Test orphan cleanup after abrupt parent exit, process trees under Windows Job Objects, case-insensitive environment filtering, locked-file retries in snapshot pruning and filesystem watches. The smoke's post-exit process census reports `skipped: win32`. Check recovery from suspension on a real desktop. |
| High | Network and documents | Test sign-in and coexistence with installed Tailscale, reconnection, a second device, remote terminals and concurrent document edits with an authorized test tailnet. The offline run leaves credential-dependent probes ignored. |
| High | Renderer and input | Check titlebar and system menu behavior, focus, keyboard shortcuts, shell working directories, high contrast, scaling and multiple monitors on a physical console. Verify GPU rendering and recovery from a remote session. Exercise live Windows Graphics Capture, the GDI fallback and all overlay actions with a test display. |
| Feature parity | Pages and live surfaces | The current agent-browser record lacks a pinned Windows x64 engine. Preflight warns about this. Validate Pages, capture and screen sharing separately. ScreenCaptureKit and the Apple Simulator integration are platform-specific. |
| Feature parity | Support tools and tests | Platform-specific sound, haptics, app installation and release tooling need individual Windows decisions. The [Windows test runner](../scripts/test-windows-runner.mjs) includes the Mach-O, Xcode Simulator and TestFlight fixture tests. These exercise the scripts with fixtures and Git Bash. Live Apple tools require a Mac. |

## Check History in isolation

The Windows supervisor sets `ROSETTAD_STOP_ON_STDIN_EOF=1` for the daemon it starts.
Closing that pipe lets Rosetta drain its writers and remove its announcement.
The shutdown deadline still bounds a stuck child. Rosetta also tracks file IDs
across replacements and handles drive-qualified paths in enrollment and capture.

Run the integration and desktop checks in a fresh PowerShell session after setup.
Older Windows smoke builds can select the account's actual history. Leave
`FIELDD_DATA_DIR` unset so Godview stages its own test user.

```powershell
if (Test-Path Env:FIELDD_DATA_DIR) { throw "Use a fresh session without FIELDD_DATA_DIR" }
pnpm.cmd --filter @vibefield/electron-shell exec vitest run test/typed-agent.test.ts -t personEnvironment
if ($LASTEXITCODE -ne 0) { throw "The test profile check failed" }
pnpm.cmd test:windows:history
if ($LASTEXITCODE -ne 0) { throw "The History checks failed" }
$env:FIELDD_ROSETTAD_BIN = (node scripts/siblings.mjs bin)
pnpm.cmd smoke:godview
```

See the WIN row in [ROADMAP](ROADMAP.md) and the open WIN-D6 through WIN-D9 decisions
in [DECISIONS](DECISIONS.md). This pass did not require a live tailnet, a signing key
or access to anyone's screen contents.

---

## Historical notes from August through October 2026

Use the setup and verification steps above for the current checkout. These notes
preserve earlier results, restrictions and follow-up ideas as they were recorded.

> A working handoff for an agent continuing the Windows (WIN) track — especially one
> running **directly on Windows** without this repo's `dev-local` branch or the
> orchestrating agent's memories. The design law lives elsewhere; this is the
> "where we are, what's next, what will bite you" snapshot. Last updated 2026-08-11
> after WIN-0…7 + the first real-app launch on the box.
>
> **Authoritative docs:** history → `LANDED.md` · now/next → `ROADMAP.md` (the WIN
> row) · decisions → `DECISIONS.md` (WIN-D…). The FULL plan is
> `draft/thinking-windows-port.md` — **on the `dev-local` branch only** (draft/ is
> gitignored on main). To read it: `git show dev-local:draft/thinking-windows-port.md`
> (or `git checkout dev-local` — but **NEVER push dev-local**, a pre-push hook enforces it).

## Where the port stands

> **Errata 2026-08-11:** this section used to say the stack was "all landed, on `main`, UNPUSHED"
> and step 1 of the handoff below was "push `main`". Both are **stale** — the WIN commits are on
> `origin/main` and reached this box through the `e333d9c` merge. A debt row is a claim with a
> shelf life.

The Windows commit stack, oldest first:

- `5ffd30b` WIN-0/DEV — gate + dev-runner portable
- `85cce04` WIN-1/2 — the endpoint law in two languages (named pipes, WIN-D1); native plane on pipes
- `f982d27` WIN-3/3b/4 — the pair boots; `system.shutdown` verb (WIN-D5); harness port
- `5830b9b` WIN-0…4 bookkeeping
- `03cc648` WIN-6 — ConPTY terminal hosting; kill matrix on the box (WIN-D2 adopted)
- `4fe4d6e` WIN-6 bookkeeping
- `51aa3ab` WIN-5 — **the whole app BOOTS on Windows**; headless smoke gate
- `edd5882` WIN-7 opens — the truffle sidecar resolves on Windows (`.exe` + `%LOCALAPPDATA%`)
- `4ad859d` WIN-5/7 bookkeeping
- (+ a tray fix commit landed alongside this doc — see below)

**The milestone:** the entire app runs end-to-end on Windows. `pnpm smoke` →
`{ok:true, nativeConnected:true, units:[mgmt, mesh-gateway, terminal, mesh-bridge, process]}`;
`--smoke-godview` boots the deck (renderer canvas2d, swarm monitor, a live cmd.exe terminal
that echoes). The daemon/pipe/terminal layer is proven; what's left is polish + the
resource-gated rungs. *(2026-10-07, MV-8b: run that smoke as `pnpm smoke:godview` or
`node scripts/smoke-godview.mjs`. The bare `electron . --smoke-godview` refuses without the
`--user-data-dir` the runner creates and removes (M155's isolated profile), and the runner now
spawns the desktop's own Electron binary with no shell, which a Windows box needs.)*

## ACTIVE debugging (the eyeball session, first real launch)

The first non-smoke launch (`cd apps\desktop && pnpm exec electron .`) surfaced two things:

1. **Tray "Invalid GUID format - GUID must be a string" — FIXED** (this commit). `tray-native.ts`
   did `new Tray(image, guid ?? undefined)`; on Windows `guid` is intentionally `null` (EDP §5.6
   — don't claim the frozen tray GUID until the binary is signed), so it passed `undefined`, which
   Electron validates as a GUID. Fix: call the one-arg `new Tray(image)` when there is no GUID.
   **Runtime-confirm on the next launch** (the error should be gone; a tray icon should appear).
2. ~~**`doc.list timed out after 8000ms` → renderer docs session degraded — OPEN.**~~
   **ROOT-CAUSED AND FIXED 2026-08-11 — and it was never a Windows bug.** The production CSP
   (`security-policy.ts`) enumerated `PORTS.FIELDD_WS_CONTROL`/`_DATA` (9410/9411) while **UA-D12/UA-5
   made every pair bind an EPHEMERAL port** (`main/fieldd.ts` passes `controlPort: 0, dataPort: 0`;
   `registries.ts` calls 9410/9411 a legacy documentation default). Chromium refused the renderer's
   own WebSocket, `FielddClient` reconnect-looped without ever rejecting `ready()` — the client has
   no terminal state for a refused dial — and `doc.list`, the first renderer→fieldd request, timed
   out at 8 s. Dev returns a null CSP and every smoke mode already used the loopback WILDCARD, so
   only `electron .` took the pinned branch: **this reproduces on macOS production mode at the same
   commit.** The box was merely the first place production mode was eyeballed after UA-5c landed.
   Fixed by admitting the loopback host with the port left open, because the policy is installed
   before the first window exists (ESP §6.2) while the window deliberately does not wait for the
   daemon (design-03 §4.3) — at CSP-build time there is no port to name.
   **Two corrections to this entry's own reasoning, recorded because both misdirected the hunt:**
   the docs manager does NOT open its own channel — `doc.list` rides the shared control client, and
   the separate `DocLaneClient` is only dialled after a successful `doc.open`, which was never
   reached; and "the control WS rode in fine" was never established — only the URL *string* was
   IPv4. The connections that did work were main-process **Node** WebSockets (the supervisor probe
   and shell-main), which bypass both the CSP and the Origin gate. **A green supervisor probe proves
   nothing about renderer reachability** — that asymmetry is the reusable lesson here.

## What the deck proves on Windows, and the two things it cannot (2026-08-11, WIN-11)

`pnpm smoke:godview` now exits 0 on the box. It had never passed; WIN-5 recorded its one failing row
as a "test curiosity", and behind that were four more harness unix-isms (sh quoting in the shell
probe, the macOS split chord, `;` as a command separator, and a bare `cd` that cannot switch drives)
plus two REAL limitations worth knowing before the visual pass:

- **A Windows user cannot close a split pane by keyboard.** Upstream binds `super+w` →
  `close_surface` on macOS and **nothing** to `close_surface` off it (`ctrl+shift+w` is
  `close_tab:this`, which would take the whole tab). Needs a binding of ours or an upstream default.
- **Pane-cwd restore does not work.** A cwd is only what the shell announces over OSC 7, and
  **cmd.exe announces none**, so a restored pane returns HOME instead of to its folder. This is the
  `deck-restore.ts` risk the recon predicted, now measured end to end.

Everything else held: canvas2d renderer, swarm monitor + physics worker, a live cmd.exe pane that
echoes, ownerless-birth flips, claim-existing, silent restore, the kill chip, `config.ghostty` write
+ live reload, glass + CRT shader, **bridge-SIGKILL recovery**, and perf (cold 460.8 ms / warm
53.5 ms / echo 16 ms).

## Before the WIN-5 eyeball: do NOT judge the renderer over RDP (2026-08-11)

`smoke:godview` reports `rendererBackend: "canvas2d"`, and that is **not** a Windows finding — every
smoke-like mode calls `app.disableHardwareAcceleration()` on purpose (`index.ts`, so the boot gate
runs headless over ssh). It says nothing about the product.

The real question — would the deck get WebGPU here — was then measured with acceleration LEFT ON, and
the answer is environmental. In an RDP session (`qwinsta` → `rdp-tcp#0`), Chromium reports
`webgpu: disabled_off`, `webgl: disabled_off`, `gl=none,angle=none`, `dx12FeatureLevel: Not
supported`, and `navigator.gpu` does not exist at all. The box's **RTX 4090 is present and OK**, but
it is not driving that session: `Win32_VideoController` lists four virtual adapters beside it —
`Microsoft Remote Display Adapter`, `OrayIddDriver`, `Meta Virtual Monitor`, and a `Virtual Desktop
Monitor` in an **Error** state.

Two consequences worth carrying into the visual pass:

- **WebGPU on the physical console is UNVERIFIED.** It very likely works (the adapter is healthy and
  the fallback chain is doing exactly what it should over a remote display), but nobody has looked,
  and this session cannot answer it. Judge the renderer at the machine, not over RDP.
- **Over RDP the deck runs canvas2d, which makes an existing debt the DEFAULT experience here rather
  than an edge case**: "Shaders are WebGPU-only — on the Canvas2D fallback the chips select something
  that will not draw" (GT-3f). The smoke verdict shows exactly that, `shaderEffect: "ghosttea:crt"`
  beside `rendererBackend: "canvas2d"` — a shader selected that cannot draw. If James works this box
  remotely, that is what he will see, and it is the deck not knowing its own backend, not the port.

## The remaining ladder — and what each needs (NOT autonomous)

- **WIN-5 visual polish** — Windows titlebar/chrome (**WIN-D9 is James's decision**: keep the
  default frame or go custom/WCO), tray `.ico` (may be placeholder), forced-colors block, the
  "Shift" glyph label. Needs a **Studio eyeball**, not more porting. Run `pnpm dev:design`.
- **WIN-7 live mesh witness** — the tsnet-vs-host-Tailscale coexistence spike + the Mac↔Windows
  two-device proof (docs sync, remote attach). Needs a **tailnet auth key** (`TRUFFLE_TEST_AUTHKEY`
  for the `#[ignore]`d probes). The box runs host Tailscale, so coexistence is the exact
  predesign-03 risk to check — cheap once keyed. The sidecar now resolves (`edd5882`).
- **WIN-8 packaging** — NSIS + `.ico` family + Azure signing (EDP-39). Needs the **cert/ops**.
  Signing also unblocks the frozen tray GUID (WIN-5 note above).
- **G13** — LANDED upstream in ghosttea 0.10.1 (2026-08-18; Windows env keys strip
  ASCII-case-insensitively) and consumed the same day: `terminal-kill-matrix` row 6b dropped its
  `.fails` and passed live on the box (the petitions README's G13 row). *(Corrected 2026-10-28, the
  housekeeping pass: this bullet said the petition was drafted and still to be filed.)*

## WIN-10 — the two things POSIX gave for free and Windows does not (2026-08-11)

**1. Nobody was proving the SERVER.** D8's MAC proves the CLIENT to field-native. On unix nothing
had to prove the reverse: the socket sat inside a 0700 run directory, so only the owner could have
created the thing answering. WIN-D1's pipes have no such boundary — the namespace is flat and
machine-wide and the scope is a hash of a guessable data root, so another local account can publish
our name before field-native does. fieldd's connect-probe then reads the squatter as a live native
(so no real one is spawned) and believes its ack, **terminal control/frame endpoints and floor auth
token included**. The client now sends a per-connection `nonce`; the server answers
`serverMac = HMAC(secret, "fn-ack" 0x00 nonce 0x00 bootId)`. Both mgmt and the meshdata byte lane
carry it — the lane holds no token, but a squatter there feeds fieldd forged DOCUMENT bytes that
Loro merges as genuine. **Absence is refused, not tolerated**, because tolerating it is the downgrade
an attacker would simply request; the cost is that a field-native predating WIN-10 must be restarted
once, and the refusal says so. What this does NOT fix: a squatter holding the name makes
field-native's `first_pipe_instance` bind fail closed — honest refusal to boot, not compromise.
The pairing secret itself stays safe by the profile ACL (`%APPDATA%` is per-user by default), which
is what keeps the whole scheme coherent: the pipe namespace is shared, the profile is not.

**2. `mode` is a no-op, so "private at rest" had no Windows expression.** `mkdir(…, 0o700)` and
`chmod(0o600)` set the READ-ONLY attribute and nothing else — NTFS has no permission bits. Every log
segment, audit-chain file, crash dump, `users.json` and `shell.token` landed with whatever ACL it
inherited, and a prior pass had win32-skipped the mode assertions, leaving NOTHING asserting it.
`@vibefield/logging`'s `createPrivateDir` now applies an explicit owner-only DACL (`icacls
/inheritance:r /grant:r <account>:(OI)(CI)F` — **corrected 2026-08-24: the grant is now the token's
SID in `*S-1-…` form, never a name**; see the post-merge round below) to the private ROOTS and lets children inherit —
directory-level because a per-file ACL edit would spawn a process per rotated segment, and memoized
per path per process because callers re-run it on every re-open. It is applied on first touch rather
than only on creation, so an install predating this code is REPAIRED rather than left with its old
grants. Both platforms now assert privacy in their own true terms (POSIX mode bits; win32 ACL reads
that require exactly one account and no inherited entries).

> **R16 amended, deliberately** (`scripts/check-import-boundaries.mjs`): the wall said audit has
> "filesystem authority only, never network/process authority", and the second half went transitively
> false the moment audit's root needed a DACL — Node exposes no ACL API, so the helper spawns
> `icacls`. The mechanical rule is unchanged (audit still may not import `child_process` itself);
> what changed is the CLAIM, so the wall states the authority audit actually has. One helper, named;
> a second is a decision, not a precedent.

## Windows process-tree termination — what is closed and what is not (2026-08-11)

`process.kill(-pid, sig)` **throws ESRCH** on Windows (measured on the box, not inferred), so the
old ladder fell through to `child.kill()` — one process. That reached the `cmd.exe` shim
`spawn-shim` creates for every `.cmd`/`.bat` target and left the real MCP server running past its
plugin's kill, its disable, and fieldd's own shutdown. `killPlan` now issues `taskkill /PID <pid>
/T /F` there. Two measured facts worth keeping, because both can mislead the next person:

- **A Node intermediate hides the bug.** libuv assigns every process a Node parent spawns to a job
  object that dies with the parent, so a node-in-the-middle fixture tears its own grandchild down
  for free on Windows. The first version of the regression test did exactly that and **passed with
  the fix reverted**. The witness must put a non-libuv process (cmd.exe) in the middle, which is
  also the real MCP shape.
- **`taskkill /T` walks LIVING parents.** A grandchild already orphaned before the kill is out of
  its reach; a Job Object with `KILL_ON_JOB_CLOSE` would close that, and Node has no API for one
  without a native addon. The ROADMAP's "group-kill → Job Objects" booking therefore **stays open**
  — narrowed, not paid.

## How to build / run / test ON Windows

- **Boot gate (headless-safe):** `pnpm smoke` — exit 0 = the app boots (shell + pipe-joined daemon
  pair + renderer + units). Smoke-like modes disable the GPU (`isSmokeLike` → `disableHardwareAcceleration`),
  so it runs with no window station (CI/ssh). `pnpm smoke:godview` = build:all + the deck harness.
- **Real app (visible window, needs an interactive session with a GPU):**
  `cd apps\desktop && pnpm start` (= `build:all && electron .`), or `pnpm exec electron .` if already built.
- **THE gate before any commit:** `pnpm verify` (verbatim) — it does NOT run smoke; run smoke
  separately for boot proof.
  > **Errata 2026-08-11 — the ledger's "`pnpm verify` VERBATIM exit 0" needs a footnote.** Two
  > things were true of that claim and neither was written down. (a) `bundle:assert` asserted the
  > presence of `dist/main/index.cjs` + `dist/preload/index.cjs` but only built the RENDERER, and
  > nothing earlier in the chain builds the shell (`typecheck`/`test` carry no `dependsOn: build`),
  > so the gate passed only on trees with a warm `dist/` and was **red on every clean checkout,
  > including CI on `origin/main`** — pre-existing since `fc78b84` moved bundle:assert into verify,
  > platform-independent. `bundle:assert` now builds the shell bundles it grades. (b) On Windows
  > the TS phase then failed in **five packages whose suites were never ported** (mac-shaped path
  > literals, unix mode-bit assertions, sun_path rows run without an explicit platform, symlink
  > fixtures needing Developer Mode). Those are fixed; the gate is green on the box.
- **The kill matrix / native tests:** `cargo test -p field-native` (terminal_unit 14/14 windows,
  ~~terminal_mesh 7/7,~~ mesh unit 3/3). `cargo test --workspace` for the lot.
  *(Erratum 2026-09-14, the TM review's record lens: `packages/field-native/tests/terminal_mesh.rs` was DELETED at
  TM-1 `afc35b15`, with the in-process TSP1 serve it covered — so that 7/7 names a suite this box can no longer run,
  and it must not be carried forward as evidence. The box's next round re-establishes the native-test count without
  it; the cell-side suites standing in its place are `terminal_unit` and `cell_lifecycle`.)*

## Gotchas that WILL bite (carried from the orchestrator's memories)

- **Windows named-pipe rebind needs a PROCESS exit.** A `first_pipe_instance` name stays held until
  the holder's process exits; an in-process shutdown+rebind of the same pipe scope reads
  ACCESS_DENIED indefinitely. Don't write in-process rebind tests on win32 (see
  `terminal_unit.rs::stale_endpoints_are_rebound`, cfg(unix)-gated for this reason). WIN-7/8 restart
  paths rely on process exit closing handles.
- **A `#[cfg(unix)]` / `skipIf(win32)` test makes the OTHER platform's gate its sole witness.** A port
  change to SHARED prod code can silently regress the gated path — run BOTH the mac `pnpm verify`
  AND the box tests, verbatim. (This is how the mgmt full-close EPIPE was caught.)
- **Green mac `pnpm verify` ≠ win32-correct.** The box cargo/clippy/TS suites are the real Windows
  gate. Before a slice, grep `tests/` for `/tmp`, `/bin`, `UnixStream`, `is_absolute`,
  `.parent().unwrap()`, and shell `$0`/`env`/`HOME` unix-isms.
- **Electron over a non-interactive session (ssh) has no window station** — GPU init fails; pass
  `--disable-gpu` or rely on the smoke `isSmokeLike` disable. A real visible window needs the user's
  interactive session (physically at the box or RDP), not an ssh-launched process.
- **Watch `localhost` → `::1`.** Windows may resolve `localhost` to IPv6 first; if a server binds
  only IPv4, a `localhost` client can hang. Prefer explicit `127.0.0.1`. (A prime suspect for the
  open doc.list timeout above.)
- **The box's default ssh shell is cmd.exe; interactive logins may use Git Bash (MINGW64).** cmd
  needs `%VAR%` + backslashes; bash needs `$VAR`/`~` + forward slashes. Compound remote commands
  over cmd often need `powershell -EncodedCommand`.

## The post-merge box round (2026-08-24) — the WIN work meets the S3 ladder

The `3db420df` merge brought the two-week mac-side stack (TC, the complete TP-S3 ladder, PRC, PLUG)
onto the WIN tree, and this box ran it for the first time (tree shipped to `C:\Users\me\vf-merge`,
tarball protocol — the box clone is still not a git checkout). Results, in gate order:

- **cargo clippy `-D warnings` + `cargo test --workspace`: GREEN** (21 suites) — after one fix:
  `tp_activation.rs` spawns `/bin/sh` for every row and only five rows carried `#[cfg(unix)]`; the
  four added later failed at `CreateProcessW "/bin/sh"` and the clippy unused-item reds were the
  same gap's shadow. Now file-level `#![cfg(unix)]` (the `resource_governance` pattern). **The TP
  win32 slice owns porting that harness** — `cell_lifecycle.rs`'s `%COMSPEC%` tenant shows the shape.
- **The WIN-10 DACL grant failed in EVERY ACL suite over ssh — a real defect, now fixed.** The
  principal was `%USERDOMAIN%\%USERNAME%`, and USERDOMAIN is a SESSION fact: sshd service sessions
  on this workgroup box export `USERDOMAIN=WORKGROUP` while the token's authority is
  `workstation4090`, so icacls got a name with no LSA mapping (error 1332) and fieldd-client, audit,
  logging and users all cascaded red. The grant now uses the TOKEN's SID (`whoami /user`, memoized,
  `*S-1-…` ACE); the test helper reads the same identity. Correction recorded at the WIN-10 ledger
  entry.
- **`pnpm test`: four rows remain red, all pre-existing mac-side debt, none merge-caused** (each
  failed identically before and after the ACL fix):
  1. `plugin-runtime test/target-controller.test.ts` — "bounds history and converges under seeded
     churn" times out at 5 s under box load (16-seed loop; the box was also Defender-scanning a
     fresh tree). Likely a budget, not a logic hole — needs a measured rerun, not a blind bump.
  2. `tooling/plugin-build test/pack-and-dev-link.test.ts` — "resolves the dev root in the
     documented order" asserts POSIX literals (`/tmp/explicit`) against a resolver that answers
     host paths (`C:\tmp\explicit`). The `resources.test.ts` hostPath pattern is the fix shape.
  3. `tooling/plugin-build test/registry.test.ts` — "reads a file:// url and refuses a network one"
     builds its file:// fixture from a POSIX path; win32 answers `ok:false`. Same fixture class.
  4. `fieldd test/native-supervision-matrix.test.ts` — the TC-S1 "mgmt wedge (SIGSTOP)" row:
     SIGSTOP does not exist on win32, so the wedge mechanism itself needs a Windows design (or the
     row a platform gate + an honest-absence counterpart). The SIGKILL and intensity rows of the
     same matrix passed on the second run after failing the first — load-sensitive, worth watching.
- **Shipping gotcha for whoever runs the next round:** a patch tarball made with macOS bsdtar ships
  `._*` AppleDouble twins, and vitest COLLECTS them as test files (five suites red on parse). Use
  `git archive`, or `COPYFILE_DISABLE=1 tar …`, or delete `._*` after extraction. (vf-probe still
  carries such twins from earlier rounds; harmless there, but don't copy them into a live tree.)

## SNAP-4 — the Windows screenshot helper is owed a box round (added 2026-09-09)

SNAP-0 ported the `research/screenshot2` prototype's Rust helper to
`apps/desktop/native/windows/screenshot-helper/` — its OWN cargo workspace root (SNAP-D7; the
root `Cargo.toml` excludes it), so the mac `cargo test --workspace` never sees it. What the mac
CAN witness and did: `cargo fmt --check`, `cargo check --target x86_64-pc-windows-msvc`, and
`cargo clippy --target x86_64-pc-windows-msvc --all-targets -- -D warnings` (the build script skips
the winres manifest embedding when the HOST is not Windows, which is what makes the cross-check
possible). What only this box can witness, in gate order:

- `cargo test` inside the crate — the protocol/geometry/annotate unit tests, including
  `contract_fixtures_decode` over `packages/contracts/fixtures/screenshot-helper-event.*.json`
  (the same files zod and the Swift harness parse — EL9 in three languages);
- `cargo clippy --all-targets -- -D warnings` natively;
- `pnpm --filter @vibefield/desktop build:screenshot-helper` (copies the release exe to
  `apps/desktop/build/native/windows/`), then `verify:screenshot-helper` (a real
  `--capture-test`: a PNG per monitor, one `ok` line) — over RDP the capture chain lands on GDI,
  which is fine for the witness but says nothing about WGC on the console;
- `field-screenshot-helper.exe --overlay-smoke` / `--overlay-smoke cancel` / `--overlay-smoke snap`
  (the CI overlay: auto-confirm a 200×120 rect, cancel, snap to the frontmost window) — on the
  physical console, not RDP, and only with James's display handed over: it is a full-screen
  overlay.

The stager already carries the win32 entry (`bin/field-screenshot-helper.exe`, optional) and the
shell resolves `apps/desktop/build/native/windows/field-screenshot-helper.exe` in development.
Expect the usual 3–5 rounds; grep the crate for `/tmp`, `is_absolute` and unix-isms first — it
has none today because it never ran anywhere but Windows.

## Historical handoff from October 2026

The open asks, as of 2026-10-28:

1. **WIN-D6…D9** — James's rulings (DECISIONS' WIN row; WIN-D9 is the titlebar, WIN-5 above).
2. **WIN-7's tailnet key** — the live mesh witness needs one. Since TS-1 (`029af0e6f`, 2026-10-27) a
   machine with no browser can sign in with an untagged Tailscale auth key (`user.link.begin
   {authKey}`), beside `TRUFFLE_TEST_AUTHKEY` for the `#[ignore]`d probes.
3. **WIN-8's Azure signing** — the cert and the ops (EDP-39); the Windows leg of the release.
4. **SNAP-4's box round** — the section above.

An agent on Windows reads the full plan with `git show dev-local:draft/thinking-windows-port.md`, or
James copies that file into its working tree. Do NOT push `dev-local`.

*(Corrected 2026-10-28, the housekeeping pass: this list said to push `main` (done since 2026-08-11,
the errata under "Where the port stands") and named the doc.list timeout as the next task (fixed
2026-08-11, item 2 under "ACTIVE debugging").)*
