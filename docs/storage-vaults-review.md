# Storage vaults — implementation review

Reviewed 14 December 2026. This review covers VibeField with its Windows compatibility changes, Rosetta, Mille and Truffle. The baseline was VibeField `8b86606a0`, Rosetta `8645c2f3`, Mille `37362be` and Truffle `2514730`. VibeField `09e385205` includes the Windows changes from `d91aab9a1`. The [operator guide](storage-vaults.md) identifies the companion revisions to use together. The six design drafts are under `draft/storage-vaults` in the design workspace. Section and line references below identify the review criteria even in checkouts without the drafts.

**Rollout decision.** The packaged desktop now prepares each local account automatically. The tests below describe the earlier development builds. Remaining release risks include physical drive removal under load, rollback of the entire profile, full installed upgrade compatibility and incomplete knowledge of other devices’ deletions. No private restore was activated.

## How to read the evidence

The review followed writes from the UI or peer through permission checks, durable storage, exposure to readers and recovery on another mount. Reviewers independently traced attachment and recovery, History and Rosetta, publication and HTTP, and app data and sync. Tests below are regression cases on controlled fixtures. Passing those cases does not establish safety on a physical hot unplug, a power failure or a signed upgrade.

P0 marks a risk of exposing another user's data, conflicting writers, or silently losing committed data. P1 marks a material correctness or recoverability issue. P2 marks a narrower protocol or usability issue. “Fixed” applies to the named reproduction only.

## Release gates in priority order

| Severity | Required outcome | Evidence and next acceptance test |
| --- | --- | --- |
| P0 | A retired private or public route cannot serve or mutate data. | [Managed grants](../packages/fieldd/src/vault/serve-authorization.ts) cover the current verified table, policy and attachment. A three-node private network exercises delivery and cancellation. [Signed public approvals](../packages/fieldd/src/vault/public-grants.ts) cover failed saves and restarts. Exercise external delivery, a real account switch, rollback and native reader retirement under load. |
| P0 | Only the intended attachment can write, even through a crash or replacement. | [Vault attachment](../packages/fieldd/src/vault/storage.ts) now checks signed local pins, volume and instance identity, OS exclusion and the current epoch. Validate handle-relative operations inside every engine, hot removal and reinsertion, a stuck child, real reboot and full profile rollback. A timeout cannot authorize takeover. |
| P0 | Restore and old-copy removal cannot revive erased data or erase the last good copy. | [Signed moves](../packages/fieldd/src/vault/move-journal.ts) support verified cutover recovery and [retirement](../packages/fieldd/src/vault/retirement.ts) requires a fresh preview for an exact remaining tree. Test power loss and single-disk recovery. Destination writes still invalidate the removal proof. *Corrected 2026-12-19: they no longer do. The removal goes by the old copy alone and by the signed binding naming another copy as the one in use (the [operator guide](storage-vaults.md#move-a-managed-vault) says the rule), so it also runs beside a running daemon. That it does so beside the real daemon has not been run.* Require owner review and reconciliation of newer deletions before activating a restore. |
| P1 | A lost acknowledgement cannot apply an app write twice. | [Atomic Loro receipts](../packages/fieldd/src/app-data-store.ts) cover keyed retries after remount and replication. Test unsynchronized peers, receipt growth and old clients without a request key. |
| P1 | Writers, readers and recovery share one capacity and lifetime contract. | [The shared ledger](../packages/fieldd/src/vault/capacity.ts) now admits managed History, snapshot writes, publication jobs and moves in a machine root. The managed VFS covers WAL and index growth. Prove independent worker budgets, cleanup under range requests and concurrent growth on a full filesystem. |
| P1 | A missing drive leaves a useful local application. | [The desktop](../packages/field-app/src/vault-pause.ts) explains why startup is paused and supports a per-user retry. Full offline settings, revocation before daemon startup, a verified locate workflow and physical disconnect qualification remain open. |

## Architecture and scope

**Criteria** from `technical-design.md` §§ The user promise, Architecture and ownership, Integration guarantees and Delivery and compatibility (20–177).

The profile holds small control data. One active binding selects a vault per local user. The vault provides a catalog, opaque dataset IDs, three directories per dataset, attachment checks, capacity, inventory and offline operations. [Owner adapters](../packages/fieldd/src/vault/adapters.ts) map those primitives to their own layouts. A fourth owner can request the same dataset abstraction. *Since 2026-12-16 boards, sparks, flow runs and plugin data are owners too, each with its own verifier, and [homes.ts](../packages/fieldd/src/vault/homes.ts) is the one list of them. This review predates them.* The catalog does not know how to clear a conversation, merge a record or republish a page.

Coverage is incomplete at process boundaries. Migration and backup still contain explicit domain verification. Adding a new persistent owner requires a verifier and recovery policy before its files can be declared portable. A future contract should enumerate owner capabilities, required and rebuildable content, checkpoint identity, supported versions and cleanup authority. Reject an unknown required owner during recovery. Test a synthetic additional owner without special cases in the manager.

## Attachment, capacity and recovery

**Criteria** from `vault-storage.md` §§ Volume selection and on-disk format, Managed dataset interface, Attachment protocol, Migration, backup and loss, Cross-platform storage (52–327, 446–650).

- **P0 fixed for observed substitutions.** Replace the binding, required marker, a dataset directory or the selected destination while an old handle is held. [Storage](../packages/fieldd/src/vault/storage.ts) checks control metadata and directory identity, including identities recorded on new bindings, on use and reopening. Older v1 bindings can lack the optional directory evidence. Root privacy is checked again at attachment. See [storage fixtures](../packages/fieldd/test/vault-storage.test.ts).
- **P1 fixed for overlapping operations.** A new dataset or reservation could invalidate the set being copied. Move preparation now excludes competing changes and rechecks the destination. Managed ancestors and hard links crossing datasets are refused. [Recovery tests](../packages/fieldd/test/vault-recovery.test.ts) preserve the source on refusal. Publication hard links inside a single dataset remain valid.
- **Open.** The native root and lock remain held but most owner byte operations still use checked path names. A check and a subsequent open can race. A complete copy of local trust evidence can also roll back the trusted state. Recovery is private until the owner and remote deletion policies have been reconciled.

### Vault core follow-up

- [Profile authority](../packages/fieldd/src/vault/authority.ts) pins the binding and expected volume header. The local key stays outside the vault and archive. Initial setup, legacy upgrade and later catalog changes use separate recovery evidence. [Installation tests](../packages/fieldd/test/vault-install.test.ts) cover interruption before either control file, changed profile and payload, and refusal to recreate a lost binding. A disposable Mac installer was also terminated before the binding rename. The offline CLI completed installation exactly once.
- [Native writer tests](../packages/fieldd/test/vault-native.test.ts) exercise a competing child, abrupt death, hard links and replaced paths. If an engine could have outlived its parent, [writer recovery](../packages/fieldd/src/vault/orphan.ts) requires a verified new boot on the original machine plus exclusive access and stopped companions. The changed-boot cases use simulated evidence. Missing or unsupported evidence leaves the attachment blocked. [Start tests](../packages/fieldd/test/vault-boot-fence.test.ts) run the daemon's own entry on a vault: a start that fails or is killed before an engine runs leaves the vault free, and one killed while an engine runs leaves it blocked. [Quit tests](../packages/fieldd/test/vault-quit.test.ts) stop the same entry after its native companion has gone (a quit, an update, the idle stop, a crash) and start it again, and hold that a companion still running without confirming leaves it blocked. Their companion and engine are stand-in programs.
- [Lifecycle tests](../packages/fieldd/test/vault-lifecycle.test.ts) cover zero-byte leases, revocation, interrupted catalog changes, conservative accounting across profiles, low-drive relocation and post-commit journal contention. The pressure tests use synthetic budgets. No production disk was filled.
- [Move tests](../packages/fieldd/test/vault-move-recovery.test.ts) interrupt both sides of the binding switch and old-copy removal. Unsigned older move receipts, missing sources or changed owners require inspection. An interrupted unverified copy is cancellable and retained. These tests do not prove physical power-loss durability or automatic recovery from an arbitrary missing disk.

## History and Rosetta

**Criteria** from `history-rosetta.md` §§ Individually managed stores, Attachment and child supervision, Retention and clearing History, Move, backup and recovery, Verification and release (9–27, 47–63, 93–111, 120–end).

- **P0 fixed for shutdown timeout.** [The supervisor](../packages/fieldd/src/rosettad-supervisor.ts) used to treat an elapsed kill timeout as proof of exit. A stuck writer could outlive its lock. The watcher starts before readiness, and shutdown and rebuild require evidence of exit. A failed termination retains the fence. [Supervisor tests](../packages/fieldd/test/rosettad-storage.test.ts) simulate a child that ignores termination and a detach before readiness.
- **P1 fixed for stale consent.** With the confirmation dialog open, replace a profile generation, change enrollment, change a retired store or let a Spark wake change the target. [History](../packages/fieldd/src/history-bulks.ts) issues opaque, target-specific confirmation tokens for the attached account. The manager rechecks them under serialization before destructive work. [Sparks](../packages/fieldd/src/spark-history-clear.ts) also rechecks after waiting for wakes. Managed clear requests without current proof fail. The unbound path remains compatible. Check [History](../packages/fieldd/test/history-bulks-clear.test.ts) and [Spark](../packages/fieldd/test/spark-history-clear.test.ts) refusal tests.
- **P0 fixed for two incomplete ledgers.** In Rosetta, remove the complete-generation record while retaining valid frames, or replace an appended ledger with its earlier sealed version while leaving the newer database intact. Both passed the old family verifier. `crates/rosettad/src/family/projection.rs` now checks the active generation, session and stream seal and, for a clean framed cursor with a committed tail, evidence of its end. `crates/rosettad/tests/closed_family.rs` covers both reproductions. Preserve the distinction between end evidence and a proof of every interior frame.
- **P1 fixed for mismatched capture roots.** [MadeAppService](../packages/fieldd/src/made-app-service.ts) previously reconstructed legacy profile paths even when Rosetta and the worker used the vault. The owner now uses those same export and capture roots. The [local browser handoff](../packages/electron-shell/src/main/made-app-local.ts) checks an [opaque fingerprint](../packages/users/src/local-capture.ts) of the binding, attachment, app and file metadata. Electron derives the path itself and refuses a stale file, a changed lock or a fallback to legacy files for a managed profile. No path is accepted from the renderer. This is a local identity check. It cannot pin a file after the operating system has handed its URL to a browser.
- **Open.** [Cached captures and sharing](../packages/fieldd/src/made-app-service.ts) can still depend on a retained intent after an index row disappears. Trace each presentation to its source store. Clear the dependent views and revoke their routes on the same owner decision, while preserving independently published snapshots. Prove coordinated ingestion pause and resumption, WAL headroom, capture and dependent route retirement, and crash recovery across active, retired and retained stores. Keep named agent profiles, Sparks and retired generations individually identifiable inside the coordinated family.

## App data and Loro

**Criteria** from `app-data-loro.md` §§ Account dataset and identity, Two paths to a document, Persistence and ordering, Capacity, pressure and reconnection (9–85).

- **P0 fixed for peer edits.** An incoming change could be visible and advertised before storage succeeded. [The managed host](../packages/fieldd/src/app-data-store.ts) stages on a Loro fork in [one file queue](../packages/fieldd/src/system-doc-file.ts) shared by local edits and peer merges. The queue installs the exact delta after writing the candidate. Pending spans stay off the live document. [Document service](../packages/fieldd/src/doc-service.ts) withholds unavailable versions and [sync](../packages/fieldd/src/doc-sync.ts) can request the missing span again. Queued sync traffic is bound to the process-local host registration. [Sync lifecycle tests](../packages/fieldd/test/doc-sync-service.test.ts) cover withdrawal while messages wait. Bytes already accepted by the native transport cannot be recalled. Ordinary system documents retain their own persistence behavior.
- **P0 fixed for observed relinks.** Open a stream on account A, link B while an earlier mount or POST is pending, then edit the same app on B. Old grants are withdrawn synchronously. Remounts serialize. Readers check the linked and mounted account. Streams recheck the node, app version, origin and declaration before sending. The file queue rechecks application admission and limits against the preceding edit. See [account tests](../packages/fieldd/test/app-data-plane.test.ts) and [managed document tests](../packages/fieldd/test/app-data-vault.test.ts).
- **P0 fixed for silent recovery rollback.** Delete a row, remove the newest file and leave its older readable sibling. Managed loading and [migration](../packages/fieldd/src/vault/migration-app-data.ts) now refuse that evidence. An absent index with surviving app history cannot become an empty account. Aliased files are refused. A peer-listed document without its snapshot stays unavailable. Rejected storage, retry, concurrent local and remote changes, missing spans and incomplete registration all have regression tests.
- **Open.** The host cannot distinguish all stale but internally coherent snapshots without a trusted last-commit receipt. An empty remote app with no operations may lack a transferable update proving initial creation. Candidate forks and full snapshots still consume memory. Concurrent retries across disconnected peers, component budgets, replay of newer deletions and native authorization at cutover remain release gates.

## Publication, Mille and Truffle

**Criteria** from `publishing-mille.md` §§ Object storage and release identity, Compression for stored objects, Materialization on each platform, Publication transactions and rollback, Serving through field-native and Truffle (36–337).

- **P1 fixed for invalid release evidence.** [The publication format](../packages/fieldd/src/vault/publication-format.ts) checks portable names and conflicting version records. [The audit](../packages/fieldd/src/vault/publication-audit.ts) verifies the pinned index, linked object identity, original and stored content and manifest. Replacing a link with a byte-identical copy must fail reuse and rollback. A selected older version survives the next retention pass. [Publication tests](../packages/fieldd/test/publish.test.ts) and [object tests](../packages/fieldd/test/vault-objects.test.ts) exercise these cases.
- **P0 fixed for missing registry at collection.** Loss of the intent registry could be mistaken for an empty live set. The [CLI](../packages/fieldd/src/vault/cli.ts) refuses collection when the registry is missing or release evidence is ambiguous. Publication checks for changed intent before saving. [The packaged smoke](../packages/fieldd/scripts/vault-smoke.mjs) also exercises detached links, missing registry and unregistered views. A durable cross-process plan revision and reader retirement are still required.
- **P2 fixed for empty ranges.** The pinned Go server returned impossible successful ranges for a zero suffix or empty identity asset. Truffle `packages/sidecar-slim/static_encoding.go` corrects these single ranges to 416 after evaluating preconditions. The static index tests cover GET, HEAD, matching and stale validators, 304 and 412. The existing policy chooses Brotli only for eligible text with measurable savings. Identity remains available to clients. Representation-specific ETags and `Vary: Accept-Encoding` keep variants distinct.
- **P0 fixed for managed inventory and identity.** Mille now uses handle-backed Windows identity and deletion, verifies the Linux mount, and rejects incomplete collection evidence. A partially completed sweep needs a fresh plan. Only the managed object path is covered. Release construction, reference ownership and reader retirement remain VibeField responsibilities.
- **P0 fixed for managed listener adoption and renewal.** [Native route tests](../packages/fieldd/test/vault-native-routes.test.ts) cover stale listeners, replacement, a late acknowledgment, rejection by an older native companion and preservation of independent live servers. [Lease tests](../packages/fieldd/test/vault-route-lease.test.ts) include a cross-language challenge. [The share tests](../packages/fieldd/test/share.test.ts) cover retry after a full profile and a failed native removal. Truffle refuses protocol versions below 17 for leased routes and checks delayed writes. A timer flush or interim header cannot throw on a transport goroutine.
- **Verified on a private test network.** [The lease fixture](../packages/fieldd/test/vault-route-lease.test.ts) drives three independent tsnet nodes through an isolated controller with a real Go proxy and a fieldd signing authority. Alice fetched a Brotli representation and received a conditional 304. Bob supplied Alice's login header and was denied. An idle event stream closed on withdrawal. The retired lease stayed invalid on reauthorization. When the fixture withheld the header, the active grant failed and did not revive when the header returned. The fixture controls policy and identity lifecycle. Public ingress and a real account switch during a transfer remain separate tests.
- **Verified for managed profiles.** Only an exact approved target and key may return after clean shutdown. A managed session records its active state before issuing access. Failures during withdrawal cannot turn an old registry row into consent after a crash. A damaged registry with multiple keys for one target is refused. The desktop distinguishes retrying a pending Stop from explicitly creating a new link. An old profile and vault replayed together remain a risk.

## Storage experience

**Criteria** from `storage-experience.md` §§ What the Storage page should answer, When to interrupt, Free space without surprises and Three distinct operations (20–89), and `vault-storage.md` §§ Capacity accounting and backpressure, Storage settings and local access (328–445).

- **P2 fixed for growth across restarts.** [Storage history](../packages/fieldd/src/storage-history.ts) retains the first complete on-demand measurement per UTC day for up to 30 days, at most 31 observations per owner. [Usage](../packages/fieldd/src/storage-usage.ts) compares against the oldest comparable observation and includes categories that shrank to zero. Losing an attachment, changing the instance or accounting method, or receiving a partial scan invalidates the relevant comparison. Free-space polling does not crawl the tree or write samples. See [usage tests](../packages/fieldd/test/storage-usage.test.ts).
- **Desktop maintenance.** [Guided maintenance](storage-vaults-desktop.md) can stop and restart the selected services, review a placement, move or backup and verify a private restore. Test actual native dialogs and interrupted sessions in signed packages. Capacity warnings never authorize deletion. There is no hard allocation cap.

## Maintenance and owner verification

The [desktop worker smoke test](../packages/fieldd/scripts/vault-maintenance-smoke.mjs) uses separate processes for review and execution. It substitutes a destination directory and a byte-identical archive to check file identity, exercises mismatched and missing confirmations and verifies that rejection leaves no key or recovered tree. The [indexed smoke test](../packages/fieldd/scripts/vault-smoke.mjs) runs the same commands on a Brotli publication with the matched Mille binding. [Recovery review](../packages/fieldd/src/vault/recovery-review.ts) also compares the verified private copy to an optional offline original. Remote deletion checks remain outstanding.

[Publication tests](../packages/fieldd/test/publish.test.ts) found that an ID passed as a string went through legacy name lookup on removal. Explicit ID lookup now removes the intended record. Credential tests cover version changes, rollback, audience changes, account transitions and removal. A relink invalidates issued mesh leases synchronously. Account enrollment refuses reassignment even across a move. A failed Stop Sharing write still requires operator attention.

The managed Rosetta build uses SQLite 3.53.2, checked by version and source ID. Both serve and rebuild require the new admission prefix. The VFS tests cover a pinned reader, WAL, checkpoints, search, backup, temporary storage and denied requests. The older protocol cannot obtain an initial grant. Standard unbound operation stays independent.

### Low-space and disconnect drill

A disposable 176 MiB APFS disk image returned ENOSPC on a 4 KiB write with 4,444,160 bytes still advertised free. The former 2% reserve allowed a small move preview. After raising the minimum to 16 MiB, usable capacity was zero. Migration, move, backup and restore all refused without creating their targets. The binding, app index, Loro document and archive hashes stayed unchanged. Releasing the filler cleared the warning. Cleanly ejecting the image while stopped blocked access and preserved the binding. Remount, verification and private restore reproduced the two Loro files byte for byte. A mounted image does not exercise controller loss while writing.

### Additional release checks

**Drive identity and reconnect.** The macOS [APFS fixture](../packages/fieldd/scripts/vault-apfs-fixture.mjs) detached its own sparse image while the native companion, fieldd and a managed History writer were running. The daemon exited with the expected offline status. Startup refused both the missing drive and a second filesystem carrying the copied vault at the original path. The profile binding and replacement header remained unchanged. After the original volume returned, the fixture reconciled capacity, started the owners again and verified an encrypted backup and private restore. The standard daemon fixture also passed on Windows with the header withheld. A file-backed disk cannot reproduce a controller dropping writes or a power cut.

**Recovery review.** [Evidence](../packages/fieldd/src/vault/recovery-evidence.ts) compares a verified private restore against a stopped original or another independently verified private restore. History checks signed mark prefixes, store enrollment and closed reports. Publishing compares selections, releases and links without transferring public authority. [App comparison](../packages/fieldd/src/vault/recovery-apps.ts) computes both merge directions in memory, reports removals and reintroductions from each side and separates byte-identical snapshots from equal frontiers with different bytes. A peer account can only provide app evidence for a selected linked identity. A peer backup cannot prove current ownership, global freshness or absence of later clears. Activation remains disabled.

**Desktop compatibility.** [The shell](../packages/electron-shell/src/main/vault-compatibility.ts) checks its packaged workers automatically and requires an independent digest for a hand-selected development stage. It refuses adoption with an incompatible build and holds update installation when an affected profile cannot safely upgrade. The [Electron main-process fixture](../packages/electron-shell/scripts/vault-desktop-smoke.mjs) ran on macOS arm64 and Windows x64 with real workers, simulated pickers and pause callbacks. It exercised placement, move, backup, private restore, update hold and invalid-build refusal. Signing, installer rollback and visible native dialogs still require release qualification.

### Verification before automatic preparation

The following integration checks used VibeField `fba70a7a0`, Rosetta `126312bc`, Mille `0a4698dd` and Truffle `05e8b4fc`. See the [operator guide](storage-vaults.md#released-dependencies) for the release inputs. The test runs used disposable profiles. The macOS run loaded the staged native storage helper. Windows used NTFS work directories and an exFAT archive destination. Linux ran under WSL2 Alpine as an unprivileged user with the musl storage helper.

| Gate | macOS arm64 | Windows x64 | Linux x64 |
| --- | --- | --- | --- |
| Fieldd, owner, recovery and route suites, 23 files | 357 passed, 4 skipped | 357 passed, 4 skipped | 350 passed, 11 skipped |
| Authenticated three-node private mesh, included above | Passed | Passed | Passed |
| Targeted shell, contracts and field app tests | 674 passed | 674 passed | 674 passed |
| Sealed stage with Electron 45.6.0 main process | Passed | Passed | Not run |
| Native daemon, four boots and offline startup | Passed | Passed | Not run |
| Live test-volume removal and replacement | Passed on APFS image | Not run | Not run |
| Go sidecar package | Passed, including a separate lease race run | Passed | Mesh fixture only |

The skips include platform-specific filesystem checks and optional companion fixtures. The WSL run covered the bundled maintenance path. It did not run a native Linux desktop or the full Rosetta and Mille stack. The desktop count combines 495 shell, 121 contract and 58 field app cases. These are targeted checks. The earlier figures below describe other builds.

A macOS run started before the duplicate-target guard was added and then loaded its new test. The test failed against that process's earlier validator. A fresh run with the final sources passed the 26 sharing cases and the whole suite. The audit regressions include a delayed Share overtaken by Stop, rollback after an outcome failure, preservation of a later reapproval and shutdown while an audit is pending. No test bypasses private recovery to start a restored profile.

### Previous development builds

| Check | macOS arm64 | Windows x64 | Linux x64 |
| --- | --- | --- | --- |
| Vault and owner suites across 23 test files | 339 passed, 4 skipped | 339 passed, 4 skipped | 332 passed, 11 skipped |
| Desktop contracts, main process and field app | 265 passed plus one native shutdown regression | 265 passed | Outside this run |
| Bundled maintenance worker, stale preview and encrypted private restore | Node and Electron in Node mode | Node and Electron in Node mode | Node |
| Rosetta closed family, managed protocol and SQLite capacity | 12 passed plus two managed scratch tests | 12 passed | Outside this run |
| Rosetta SQLite capture with statement audit | 29 passed | 29 passed | Outside this run |
| Indexed desktop commands, Brotli, private recovery review and HTTPS | Passed | Passed | Outside this run |
| Matched native stack, four boots, concurrent writer, missing volume and reconnect | Passed on retry | Passed | Outside this run |

The Linux run used unprivileged Alpine under WSL. It included the native storage helper and Go challenge fixture. Windows used NTFS work directories and exFAT transfer media. The macOS suite used the staged native helper. A run during an edit loaded a previously cached capacity module. The full run above used a fresh worker and the final files. The first macOS daemon drill missed its native readiness deadline. A subsequent version check and unchanged four-boot drill succeeded. Treat cold launch latency as unresolved until measured on a signed installation. No test exercised native dialog clicks, a live user profile, physical removal under load or an authenticated public mesh.

## Previous live storage follow-up

- [Attachment monitoring](../packages/fieldd/src/vault/adapters.ts) probes once per second. A failed probe fences the epoch. [Shutdown](../packages/fieldd/src/daemon.ts) closes authorization before draining owners. The [daemon fixture](../packages/fieldd/scripts/vault-daemon-smoke.mjs) hides the header on a live vault and checks for an offline exit, followed by a fresh attachment. This is logical loss. Physical removal can leave system calls blocked.
- [History capacity tests](../packages/fieldd/test/rosettad-capacity.test.ts) check fragmented requests, sequence and byte bounds, denial, retirement and child exit. The managed Rust child requires a startup acknowledgment before opening stores. Known writes share windows through its private pipes. This is cooperative accounting. The 64 MiB standing grant cannot guarantee SQLite growth within a fixed bound.
The earlier checks below used Rosetta f6a7bbcf, the earlier capacity protocol, temporary profiles and local loopback servers. The packaging checks use a development bundle with mesh disabled. They do not exercise an installed upgrade or an authenticated public network.

| Scenario | macOS arm64 | Windows x64 | Linux x64 |
| --- | --- | --- | --- |
| Vault, History, app data, publishing and sharing, 21 suites | 296 passed, 4 skipped | 296 passed, 4 skipped | 289 passed, 11 skipped |
| Move, encrypted backup, private restore and HTTPS publication | Passed | Passed | Outside this run |
| Four daemon boots, competing writer, simulated loss while running and reconnect | Passed | Passed | Outside this run |
| Managed object store | 84 Rust and 16 Node tests passed | 79 Rust tests passed | Clippy cross-check only |
| Sidecar | Go package passed | Go package passed | 12 static index and route tests passed |

Windows used the native NTFS binaries and a separate exFAT archive fixture. The Linux suite ran as an unprivileged Alpine user under WSL with a cross-compiled musl storage helper and a Linux Go fixture. All three platforms ran the loopback fieldd-to-Go authorization test. The Linux run omitted the native Rosetta family, Mille integration and full daemon. Rust tests on Windows also verified the managed History startup grant, rejection of a stale response and shutdown on parent loss.

The native mesh test filter passed 39 cases on each of macOS and Windows. Both Rosetta protocol tests passed on both systems. The first Mac launch stalled in the dynamic loader. The receipt test exceeded the 120-second runner timeout on that run. It passed separately under the original timeout. The complete Mac rerun used the staged ACL binding and a six-minute test runner limit. The application deadlines and protocol deadlines were unchanged.

TypeScript checks passed for fieldd and the Electron renderer. The workspace boundary, single dependency and retired name checks passed. Preflight passed with the previous warnings about an obsolete Rosetta source path and an ACP capability.

## Previous vault core verification

| Earlier focused run | macOS arm64 | Windows x64 | Linux x64 |
| --- | --- | --- | --- |
| Managed storage, 14 suites, 146 cases | 142 passed, 4 skipped | 142 passed, 4 skipped | 137 passed, 9 skipped |
| Developer CLI, publication worker, loopback HTTPS, encrypted backup and private restore | Passed | Passed | Companion stack outside this run |
| Three isolated daemon boots, competing writer refusal, missing drive, reconnect and private refusal | Passed | Passed | Outside this run |

The Mac and Windows suites used the local Mille and Rosetta builds. The Windows run used local NTFS and the opt-in exFAT transport fixture. Linux ran without privileges under WSL on Alpine with a cross-compiled musl helper. Only the temporary Linux test setup changed to load that helper because the VM lacked Cargo. Desktop tests on the Mac passed 121 contract, 34 supervisor, 177 shell and 73 renderer cases. The repository checks passed after isolating the smoke harness socket parent. Preflight still warns about the historical Rosetta build source path and an ACP capability.

The developer bundles use the local sibling revisions and include the new platform helper. They remain unsigned. These checks did not reboot a computer, remove a physical drive under load, roll back an installed desktop, connect to a live mesh or activate a restored account.

## Earlier integration evidence

These are separate runs with overlapping suites. The counts should not be added across rows. The Windows tests ran via SSH in an isolated NTFS checkout based on `d91aab9a1`. SHA-256 comparisons matched all 69 changed code and test files across VibeField, Rosetta and Truffle between the Mac worktrees and Windows test copies. Transfer media and build targets were separate. Linux used an unprivileged x86-64 Alpine process under WSL, with ephemeral dependencies and ext4 test fixtures.

| Check | macOS arm64 | Windows x64 | Linux x64 |
| --- | --- | --- | --- |
| Portable vault suite, including real-bound capture identity | 98 passed, 2 platform skips | 97 passed, 3 platform skips | Included in the 23-file run below |
| Desktop Storage, History, Sparks, storage notices and cache controls | 59 passed | 59 passed | No desktop host qualification |
| Shell provider and local capture resolver | 44 passed | 44 passed | 44 passed |
| History and shell contracts, including the explicit HTTP cache IPC channel | 149 passed | 149 passed | 149 passed |
| History and publication integration | Focused History, capture, publication and worker suites passed | 295 passed in the broad run, 114 passed in the managed shutdown and clear run | Included below |
| Managed app records and sync | 103 passed on final focused run | 146 passed, 2 skipped | Included below |
| Rosetta verifier and store lifecycle | Seven closed-family tests, the cursor boundary matrix and the stop-during-reload case passed. | 87 passed across eight store and verifier targets, including both incomplete ledgers and shutdown during reload. | No native backend run |
| Truffle sidecar | 167 passed | 167 passed on repeat | Native sidecar outside this run |
| Portable CLI move, encrypted backup, verification, private restore | Passed | Passed | Passed |
| Rebuilt worker, Mille and HTTPS sidecar, two daemon boots, missing volume and private recovery | Passed | Passed | Native stack outside this run |
| Electron live cache fixture | Selected cache cleared, cookies, local storage and other cache preserved | Same checks passed | No live Electron fixture |

The Linux run passed 491 fieldd tests with eight skips across 23 files. The skips cover platform-specific checks and optional native fixtures. The shell and contract runs above brought the Linux total to 684 passes across 27 files. Linux remains unqualified for a native packaged rollout.

**P1 open for large reloads on the Mac.** In the all-features workspace run Rosetta passed 2,928 tests, failed one and ignored eight. The lone failure was `stores_reload_faults::a_reload_with_no_wait_answers_at_once_while_its_store_reads_what_it_names`. The request answered in 230 ms. All 800 sessions were listed and search was ready, but `canonical_ready` was still false at the 120-second deadline. An isolated run with the same deadline passed after the response returned in 228 ms. All seven tests in the affected target also passed serially on the final revision with the original deadlines. The serial suite took 145.53 seconds, with 278 ms for the initial reload response. Keep the original readiness assertion. Measure time spent waiting on inventory, writes and the final readiness transition under realistic concurrent disk load before release. The ignored filesystem notification case passed separately. Workspace Clippy and formatting passed.

### Reproduction and limits

Use the [operator guide's integration checks](storage-vaults.md#reproduce-the-integration-checks) with fresh profiles. From each package directory, run its test runner on the named regression files. For Rosetta, use `cargo test --locked -p rosettad --test closed_family --test managed_scratch --test stores_reload_faults`. For Truffle, run `go test -mod=readonly -count=1 .` in `packages/sidecar-slim` from the full repository so the shared test vectors are present.

- The Mac migration fixture and several canvas event assertions initially exceeded their deadlines under concurrent SSD builds. The affected suites passed on repeat using the original timeouts. An unrelated Truffle connection reuse assertion on Windows observed 21 connections against a ceiling of 20. Its full suite passed on repeat. No threshold was loosened.
- A Windows supervisor test could see an exited PID before Node delivered its exit notification. The test now awaits both facts within its original deadline. The Windows shutdown test used a Unix-only executable. It now calls the harness's platform-aware stop request, closing the supervisor pipe on Windows and sending SIGINT on POSIX. Both paths retain the original deadline. The Spark fixture injects the exact directory-creation error because changing permissions did not reliably reproduce that failure on Windows.
- VibeField preflight passed with two existing warnings. The historical Rosetta build references a missing temporary source checkout, and the ACP feature check suggests a possible spawn capability. The explicit integration builds used the verified companion binaries. The dependency, import boundary, test-root and shutdown checks passed. The Windows checks that require Git indexing used temporary Git metadata in the test checkout.
- The previews are unsigned development bundles. The checks used disposable fixtures and local transports. No real account was restored, no route was made public, and no production pins were advanced.
