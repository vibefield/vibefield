# Local storage vaults

**Pre-release. Use disposable profiles.** Storage reporting and HTTP cache review are available in Settings. Placement, moves, backup and private recovery use an offline CLI. Recovery stops before activation. The default installation keeps its existing layout. **Do not point a released desktop or an older daemon at a bound profile.** Earlier builds have no downgrade guard. Keep the profile and vault together, even when their volumes differ.

Read the [implementation review and release criteria](storage-vaults-review.md) for the failure cases, test coverage and remaining work.

## What changes

The profile is the control plane. It retains identity, settings, consent, the publish registry, network grants, daemon discovery and a small local binding. The vault is a private directory on a chosen volume. It holds large datasets. The application never reserves a fixed portion of the drive. A missing bound volume stops attachment. An unbound profile continues to work as before.

| Component | Responsibility | Location |
| --- | --- | --- |
| Storage manager | One binding, exclusive writer, layout verification, reservations, inventory and offline relocation | [storage.ts](../packages/fieldd/src/vault/storage.ts), [move.ts](../packages/fieldd/src/vault/move.ts) |
| Maintenance | Check legacy owners, stage and verify copies, bind, retain, preview and retire | [migration.ts](../packages/fieldd/src/vault/migration.ts), [owners.ts](../packages/fieldd/src/vault/owners.ts), [retirement.ts](../packages/fieldd/src/vault/retirement.ts) |
| Recovery | Authenticate an encrypted snapshot and reconstruct a private copy | [backup.ts](../packages/fieldd/src/vault/backup.ts), [snapshot.ts](../packages/fieldd/src/vault/snapshot.ts), [seal.ts](../packages/fieldd/src/vault/seal.ts) |
| Storage settings | Local measurements and cleanup previews | [storage-usage.ts](../packages/fieldd/src/storage-usage.ts), [StorageSettings.tsx](../packages/field-app/src/panels/StorageSettings.tsx) |
| Owner adapters | Bind a (kind, subject) pair to an opaque dataset and validate its required directories | [adapters.ts](../packages/fieldd/src/vault/adapters.ts) |
| History | Rosetta database family, approved scratch, captures, store inventory and clear controls | [rosettad-supervisor.ts](../packages/fieldd/src/rosettad-supervisor.ts), [HistorySettings.tsx](../packages/field-app/src/panels/HistorySettings.tsx) |
| App records | Local per-account Loro snapshots, durable local writes, host registration | [app-data-store.ts](../packages/fieldd/src/app-data-store.ts) |
| Publication | Stable app and page versions, verified object ingestion and view lifetimes | [publish-service.ts](../packages/fieldd/src/publish-service.ts), [publication-objects.ts](../packages/fieldd/src/workspace/host/publication-objects.ts) |
| Serving | A trusted local index digest for private and public routes | [mesh.rs](../packages/field-native/src/mgmt/mesh.rs), Truffle `packages/sidecar-slim/STATIC_INDEX.md` |

### What a user can do today

Open **Settings → Workspace → Storage**. The local desktop can request `storage.usage` with `settings.manage`. A profile and vault on the same device share one capacity reading. A refresh compares with the oldest complete, comparable measurement in the last 30 days. The first complete sample per UTC day is kept locally in `fieldd/storage-samples.v1.json` when the profile is writable. It contains totals, category values, timestamps and one-way scope hashes. The daemon can still compare scans in memory if saving this optional history fails. Scans run on demand. A missing owner, observed reattachment on another instance, partial scan or change of accounting basis breaks the comparison. An unavailable measurement is never reported as zero.

- **Review History and Sparks** opens the owner controls. Review the individual enrolled profiles, generations and retired stores before clearing data. For a managed vault, the confirmation is valid only for the reviewed target, attachment and enrollment. If it expires, refresh and review the updated selection.
- **Review HTTP cache** measures the current user's known persistent browser profiles opened during this shell session. The focused window confirms a short-lived, single-use preview. Electron clears the selected sessions' HTTP cache and measures again. Dormant profiles, cookies, login state, site storage and service-worker CacheStorage stay outside this action. The broader browser-cache category can therefore exceed what the preview can clear. Keep persistent browser profiles under Electron's user-data directory. Chromium can fail to persist sessions or create a disk cache outside that tree. A vault move leaves those profiles in place.
- The visible main window checks `storage.capacity` at startup and about every five minutes. The check reads drive and attachment metadata only, without walking files or changing growth comparisons. At or below the smaller of 2 GiB and 5% free it offers **Review storage**. Dismissing the notice silences that episode until a healthy reading, within this session. It never clears files. A same-volume move does not free space on the device.

### Storage contract

`storage-vault.v1.json` lives in the profile. New bindings also install a required-vault marker so loss of the binding blocks startup. The manager rechecks the binding, required marker, lock and dataset directories during use. New bindings also record directory identities for the next attachment. It validates the root, catalog and the corresponding `vault.json`. It creates an exclusive `LOCK` with a random token. A dataset contains `descriptor.json` and three sibling directories under `datasets/<uuid>`. The owner puts durable content in `data`, regenerable content in `derived` and private scratch in `work`. The catalog stores a hash of the kind and subject. Never interpolate a login, app title or project path into a dataset path. The hash separates account names. It does not encrypt the contents.

A new owner requests `vault.dataset(kind, subject, true)` at explicit provisioning. Reads omit the last argument. The owner must call the handle's `check()` before work, stop background writers before detach, and release any `reserve(peakBytes)` grant in a `finally` block. Capacity is volume free space minus outstanding local grants and the smaller of 1 GiB and 2% of total capacity. The desktop warning comes earlier and does not change write limits. Settings also shows pressure when pending reservations have exhausted usable space. Another process can still fill a disk. Rosetta has its own capacity checks and the grants cover only participating writers in fieldd.

### Owner behavior

- **History.** One coordinated root holds the existing independent Rosetta stores. Rosetta still resolves profile stores and the shared Sparks store, including generations and retired stores. Keep individual measurements and clear operations behind the History service. Grouping by directory alone would lose this distinction. The supervisor validates the database, export and scratch parents before spawning, passes `--scratch-root`, and requires the managed child's acknowledgment. Supervision covers startup and rebuild as well as a ready child. On attachment failure it withdraws the credential and requests shutdown. An unconfirmed exit blocks a replacement writer. Reconnection requires an explicit verified restart. Unbound launches retain the old arguments. History settings show drive pressure alongside the existing per-bulk controls. Captured pages use the same managed export and serving roots in fieldd and the Files worker. For a local open, Electron verifies an opaque attachment and file fingerprint before handing the URL to the browser. A managed profile cannot fall back to a previously exported legacy page.
- **App records.** A managed account has its own dataset. Local edits and inbound peer records use the same write queue per document. Loro stages a fork and installs the exact change only after saving the snapshot. Forking adds memory overhead. A failed or incomplete peer record does not advance the advertised vector. If replacement is ambiguous, remount and verify before writing again. A missing current snapshot with an older recovery copy requires manual review. A listed app awaiting its first snapshot cannot serve or edit rows. Switching accounts withdraws grants and registered hosts before loading the replacement.
- **Publications.** A dry run checks the folder, captures manifest policy and bounds file count and bytes. The Files worker validates them again. A single HTML page becomes `index.html`. URL-only pages stay in the registry. The v1 logical version is still derived from original paths, lengths and BLAKE3 hashes. A repeated publish can reuse a release. The registry changes in memory after its atomic save. Selection restores the original version's policy. Retire old versions after replacement serving succeeds.

### Indexed publication and HTTP

Mille owns verified immutable stored bytes. The worker tries Brotli quality 5 on eligible text of at least 4 KiB. It keeps Brotli only if the payload shrinks by at least 10% and estimated allocated blocks still decrease after hint and index overhead. The placement hint keyed by original BLAKE3 is advisory. Reuse requires verifying the stored object and decoded bytes. A release links each distinct stored payload once under `.vf-objects/<stored SHA-256>`. A hard link preserves its lifetime without another payload copy. No link points into the mutable project.

`.vf-index.json` lists logical paths, lengths and both digests for original and stored representations. The private registry pins the SHA-256 of the exact index. Field-native rejects a Truffle build that drops this field. Truffle protocol 16 requires the digest, verifies the mapping and contents, and serves indexed routes without falling back to directory listing. It negotiates `br` over HTTPS and decodes to identity on demand. Strong ETags distinguish representations and serving policy. Responses vary on `Accept-Encoding`. The sidecar tests cover conditional requests, HEAD, ranges including unsatisfiable empty ranges, invalid paths and corruption.

An interrupted commit may leave a finished view without a registry entry. `plan-gc` reports these views. [The audit](../packages/fieldd/src/vault/publication-audit.ts) checks every registered index and verifies that its file links still match the checked Mille inodes. `gc` refuses ambiguous views and a missing registry. Only verified single-link objects in the managed repository qualify for collection. Do not manually unlink a view to force collection. There is no automatic disposal of orphan views or placement hints.

## Build the pre-release stack

Use an isolated local filesystem with reliable hard links, file identity and rename semantics. The integration runs cover Apple silicon macOS and x64 Windows. The portable suite also runs under Linux on WSL ext4. Keep all companion processes stopped for offline commands. Use absolute, canonical paths. A real backup of important data is still necessary.

### Compatible source revisions

| Repository | Branch | Tested revision |
| --- | --- | --- |
| Rosetta | `codex/vault-stores-windows` | `8748c3dc0d6293a0666ed6c7b8d4294256c3f8ba` |
| Mille | `codex/vault-objects-windows` | `37362bee4702377f89e34821279bb8e889610e9a` |
| Truffle | `codex/vault-encodings` | `b353d3238de9bb4a2698ef0abf9fe7a3e0d1794b` |

Use the repository's Node and pnpm versions and run `pnpm install --frozen-lockfile`. Build in separate development directories. Put `TMPDIR`, `CARGO_TARGET_DIR`, `GOCACHE` and the package caches on the work volume. Use a separate Cargo target for each repository. These revisions extend the released APIs, so matching version strings alone are insufficient.

1. Build `rosettad` with `cargo build --locked -p rosettad`. Build the Mille addon with `cargo build --locked -p mille-binding --features git,drive` and stage the dynamic library with the platform's Node addon filename.
2. In Truffle's `packages/sidecar-slim` build the sidecar with `go build -o "$OUT/truffle-sidecar" .` and its fixture runner with `go test -c -o "$OUT/truffle-sidecar.test" .`.
3. In a disposable copy of the VibeField Rust workspace add a Cargo `[patch.crates-io]` override for `truffle-core` pointing to the Truffle checkout's `crates/truffle-core`. Build and test `field-native` there. Leave the production lockfile and sibling pins intact. The released crate can compile legacy routes and will reject an indexed declaration.
4. In `packages/fieldd` run `pnpm build` to assemble the worker, daemon and runtime assets. The `pnpm vault` wrapper stages Loro WASM, builds the CLI and runs it. To package the CLI separately after the daemon build, run `pnpm exec esbuild src/vault/cli.ts --bundle --platform=node --format=cjs --outfile=dist/vault.cjs`. Copy the bundles and `loro_wasm_bg.wasm` to a private development directory named by `OUT` and place the rebuilt platform addon beside `files-host.cjs` **after** the build stages its normal dependency. Set `MILLE` to that absolute addon path.

### Windows placement and backup media

Use a local NTFS directory for the vault, private recovery destination and recovery key. Both fixed and removable drives are supported by the creation check. Use a private account directory for the small profile. A drive letter alone does not establish that the expected volume is mounted.

| Location | Supported use in this build |
| --- | --- |
| Local NTFS on Windows | New or moved vaults, including indexed publications, private restore and owner-only key creation |
| exFAT on Windows | Transport of an encrypted `.vfbackup` archive. Keep the key on separate private storage. Allow room for two copies of the archive during backup. |
| Network drives, junctions, other reparse points and alternate streams | Rejected for new private Windows storage |
| macOS and Linux | Private local directories with file identity, hard links, supported permissions and atomic renames. Check the actual filesystem before migration. |

The [Windows helper](../packages/record-acl-native/src/private.rs) compares the requested SID with the process token. It holds parent directories without delete sharing during creation, rejects reparse points and checks the volume through an open handle. It creates a new directory or empty file with an explicit owner and a protected DACL containing one full-control grant to that user. This avoids both an elevated token's default Administrators owner and the window in which someone could open a file before inherited permissions are removed. Directory grants propagate to children. The key must have one link. The [caller](../packages/fieldd/src/vault/privacy.ts) verifies the descriptor and the file identity before writing any secret. Attachment rechecks the vault root's grant before creating a writer lock. Existing shared paths are refused and left untouched.

A private directory cannot protect against every process running as the user or an administrator with privileges to take ownership. Copying a key to another account can change its owner or ACL. The destination must meet the same checks. A verified backup does not by itself prove that a replacement machine can use its key. Test recovery on that machine before retiring the original.

Windows exFAT may report `EISDIR` for a hard-link attempt against a regular file. The archive path then uses an exclusive copy, flushes a writable handle and verifies the final authenticated snapshot. This fallback only handles backup transport. Indexed releases require real links to retain garbage-collection protection.

On Windows, keep `vf_record_acl.node` beside the bundled CLI and daemon. Use `field-native.exe`, `truffle-sidecar.exe`, `rosettad.exe` and the matching Mille addon. After running the builds above, these PowerShell commands exercise a disposable profile from `packages/fieldd`. Set `$env:OUT` to the absolute directory containing the staged files.

```powershell
$bundle = (Resolve-Path -LiteralPath $env:OUT).Path
$mille = Join-Path $bundle 'mille.win32-x64-msvc.node'
$env:FIELDD_ROSETTAD_BIN = Join-Path $bundle 'rosettad.exe'
$env:FIELDD_MANAGED_ROSETTAD_BIN = $env:FIELDD_ROSETTAD_BIN
$env:VF_MILLE_BINDING = $mille
pnpm exec vitest run --config vitest.vault.config.ts
node scripts/vault-smoke.mjs $bundle $mille (Join-Path $bundle 'truffle-sidecar.test.exe')
pnpm run vault:smoke-daemon $bundle $mille
```

To exercise real exFAT, set `VF_VAULT_EXFAT_PARENT` to an existing writable test directory on that volume. The opt-in test uses a random subdirectory, verifies that private creation fails, tests encrypted transport and removes only its own fixtures. Keep the test profile and temp directory on NTFS.

## Offline operations

All examples assume the companion processes have stopped. A daemon and its native companion may outlive the shell. Use trusted binaries and absolute, canonical paths on a private local filesystem. Use the individual user's directory for the profile. The machine root and multi-user parent are separate directories. Do not point the installed app at these examples. The CLI writes a JSON report on success and exits nonzero on refusal.

```sh
cd "$OUT"
export FIELDD_ROSETTAD_BIN="$OUT/rosettad"
export VF_MILLE_BINDING="$MILLE"
node vault.cjs inventory "$PROFILE"
```

`inventory` scans an unbound profile without enrolling it. Read `partial` and `skipped` first. Logical bytes count paths, unique bytes count hard-linked files once and allocated bytes estimate occupied blocks. A null figure means unknown. External caches, shared filesystem extents and the rest of the machine are outside this report. Use `status PROFILE` for a bound, offline profile. It acquires the writer lock for inspection.

### Choose fresh initialization or migration

For a disposable new user, create an empty profile in a private working directory. Choose a separate destination that does not exist. The indexed variant needs the matching Mille binding. Plain `init PROFILE NEW_ROOT` keeps the existing folder publisher.

```sh
mkdir -m 700 "$WORK/profile"
node vault.cjs init-indexed "$WORK/profile" "$WORK/vault" "$MILLE"
node vault.cjs status "$WORK/profile"
node vault.cjs plan-gc "$WORK/profile" "$MILLE"
```

For an unbound, closed legacy test profile, use the migration tools instead. Review the free space on **both** drives, estimated peak bytes, account coverage, History stores and retained versions. If a prior account is missing, supply its exact account ID to both commands as an additional argument, for example `login:old@example.invalid`. The current link and local identities are checked automatically. Account IDs may appear in shell history.

```sh
node vault.cjs plan-migration "$PROFILE" "$NEW_ROOT"
node vault.cjs migrate "$PROFILE" "$NEW_ROOT"
node vault.cjs status "$PROFILE"
```

Initialization and migration exclude daemon startup with a profile marker. Migration checks discovery and engine state, rejects unknown or inconsistent records, and verifies the following before installing the binding.

- Rosetta verifies the closed family, including split profile stores, shared Sparks and retired stores. Active cursors require the matching generation seal and clean framed cursors also require their committed tail evidence. `verify-family` checks the source. `rebind-family` requires its digest and updates absolute receipts only in the staged copy. The normalized content digest must survive relocation.
- Loro snapshots and recovery siblings must have a known owner and a current snapshot. An older decodable copy alone could reverse a deletion. Each account has a separate dataset. Import, document membership, version vectors, rows and bytes are checked without registering with sync.
- Legacy releases must agree with the registry, original content digest, application manifest, policy and local intents. Migration retains the folder layout. Converting existing releases to indexed storage is a separate upgrade.

The old payloads stay in the profile. Legacy migration takes space on the destination and does **not** reclaim the originals. The old-copy retirement command below applies only to later moves between managed vaults. Never delete arbitrary directories under the legacy profile. For indexed storage, `gc PROFILE MILLE` explicitly deletes eligible unlinked objects after a fresh audit. Review `plan-gc` first.

### Move a managed vault

```sh
node vault.cjs plan-move "$PROFILE" "$NEW_ROOT"
node vault.cjs move "$PROFILE" "$NEW_ROOT"
node vault.cjs status "$PROFILE"
# Use the operation returned by move.
node vault.cjs plan-retire "$PROFILE" "$OPERATION"
```

Move records intent, recreates internal hard links, preserves read-only payloads, verifies SHA-256 and the link graph, and runs every owner check. It refuses unsupported entries, nested mounts and links outside the vault. The local binding is the commit point. The original vault remains available for inspection. A failure can leave a partial destination or a retained source. The binding determines which copy is current. Never guess from timestamps or break a lock based only on a PID.

To **permanently remove the previous copy**, review the source, active path, verified backup and byte count first. While both trees still match the receipt, `retire PROFILE OPERATION CONFIRMATION` accepts the confirmation from `plan-retire`. It takes the old writer lock, rechecks both trees, verifies the entries again as it removes them and reports the observed change in free space. Reopening the app can change the active copy and invalidate the proof. A changed tree or interrupted removal requires inspection. A confirmation is a digest of the local receipt. It grants no independent authority.

### Back up and verify

Choose a new archive path and a private recovery key file, both outside the profile and vault. Keep the key separate from the backup in a secure location and preserve it across a computer change. **Losing the key makes recovery impossible.** Reuse the key for future archives if desired. Never pass the actual key material on the command line.

```sh
node vault.cjs recovery-key "$KEYFILE"
node vault.cjs backup "$PROFILE" "$ARCHIVE" "$KEYFILE"
node vault.cjs verify "$ARCHIVE" "$KEYFILE"
```

The CLI verifies the closed owners, constructs a bounded manifest, streams the encrypted payload to a new temporary file, reads it back and rechecks the owners before publishing without overwriting another backup. A transport disk without hard links may need space for an additional verified copy. An interrupted operation can leave a partial file. Always verify the final archive on the destination medium.

The v1 envelope uses [age v1](https://age-encryption.org/v1) via [age-encryption](https://github.com/FiloSottile/typage) with an X25519 recipient. A separate random 256-bit key authenticates the format header and ciphertext with HMAC-SHA-256 before decryption. The recovery file holds both secrets. Verification checks the envelope, structure and every file digest without extraction. It cannot establish account ownership, identify a replayed older backup or predict whether a new machine's owner adapters will accept the data. The active vault and extracted files still require local disk protection.

The archive includes durable dataset `data`, internal links, enrollment, validated History marks and the private publication registry with share keys removed. Titles, links, source metadata and user content can themselves be sensitive. It excludes login credentials, daemon state, active sharing intents, the original History signing key, browser sessions, generated captures and scratch. Restored marks receive a new local signing key. The archive covers the vault only. The current format rejects unsupported owners, ambiguous names, unsafe paths, cross-dataset links and special files. Bounds are 4,096 datasets, 200,000 entries, a 32 MiB manifest and 8 TiB of unique payload bytes.

### Restore privately

```sh
node vault.cjs restore "$ARCHIVE" "$KEYFILE" "$FRESH_DEST"
node vault.cjs status "$FRESH_DEST/profile"
```

Use a new private destination on the same OS family. The original machine is unnecessary. The CLI reconstructs `profile` and `vault`, restores internal hard links and read-only flags, creates empty derived/work directories, rebinds Rosetta receipts and verifies the resulting owners. It never grants executable bits from the archive. The verified private copy has redundant recovery markers. The daemon refuses to start it, including after an interrupted restore. Do not remove markers to activate it. Account authorization, newer deletion reconciliation, source mapping, consent and explicit re-publication remain separate steps before activation can ship.

### Development launch

For an isolated, non-recovery profile, point `FIELDD_USER_ROOT` and `FIELDD_USER_ID` at the test user, `FIELDD_NATIVE_BIN` and `FIELDD_ROSETTAD_BIN` at the rebuilt companions, and `FIELD_NATIVE_SIDECAR_PATH` at the matching Truffle executable. Use an isolated home, `FIELDD_ROSETTAD_HOME` and log directory. Stop fieldd and its native companion before maintenance.

### Reproduce the integration checks

From `packages/fieldd`, with the built artifacts above, run the following on a disposable local volume.

```sh
export VF_MILLE_BINDING="$MILLE"
export FIELDD_ROSETTAD_BIN="$OUT/rosettad"
export FIELDD_MANAGED_ROSETTAD_BIN="$FIELDD_ROSETTAD_BIN"
pnpm exec vitest run --maxWorkers=2 --minWorkers=1 --testTimeout=120000 --hookTimeout=120000 \
  test/vault-*.test.ts test/app-data-*.test.ts test/publish*.test.ts \
  test/artifact-service.test.ts test/share.test.ts test/rosettad-*.test.ts test/history-bulks-list.test.ts
node scripts/vault-smoke.mjs "$OUT" "$MILLE" "$OUT/truffle-sidecar.test"
# With the full companion bundle
pnpm run vault:smoke-daemon "$OUT" "$MILLE"
```

The publication smoke test uses temporary data. It starts the actual bundled worker, publishes twice, moves the vault, checks collection before and after registering the release, creates and verifies an encrypted backup, restores into a fresh private directory and issues loopback HTTPS requests against that restored release through the Go fixture. Its final negative test replaces a hard link with an equal copy. A safe collector must refuse that layout. The test intentionally prints two collection refusals before the success report. This fixture does not exercise an authenticated live mesh or an installed Electron build.

The daemon smoke test bundles the shell client and boots isolated, mesh-disabled companions before and after moving. It uses the fixture’s authenticated shutdown RPC so the Windows daemon can finish stopping its History writer and release the vault lock. It checks the writer lock, waits for a new History child to become ready, simulates an absent vault at startup and runs backup, verification and private recovery. It leaves the selected development binaries unchanged.

From `packages/electron-shell`, run `node scripts/vault-cache-smoke.mjs` with the repository’s Electron installation. The hidden window uses a disposable home and two private sessions against a loopback server. It checks the selected HTTP cache shrinks, a second cache stays intact, both synthetic cookies survive and local storage survives a reload. The direct fixture exercises the cache owner. Window focus and sender authorization are covered separately in IPC tests.

The [portable workflow](../.github/workflows/vault-storage.yml) runs the bundled CLI through a move and private restore, then runs the fixture suite on macOS, Linux and Windows. Run `pnpm exec vitest run --config vitest.vault.config.ts` under `packages/fieldd` for the equivalent local suite. Native integration tests also require the opt-in binaries and, for the full History recovery test, `VF_MIGRATION_HISTORY_FIXTURE` pointing at an isolated closed index with enrollment and split stores.

## Remaining release gates

1. **Desktop and lifecycle.** Finish the placement, offline migration and recovery UI and owner-approved cleanup of retained legacy copies. Verify the complete installed shell and the end-to-end cleanup UI on isolated profiles.
2. **Device safety.** Qualify volume identity, native no-follow handles, reader and writer lifetimes, physical disconnect, crash recovery and resumable moves. Exercise real low-space, power-loss and drive-swap failures on APFS, ext4 and NTFS. Repeat on physically removable media. The Windows creation checks and simulated missing-volume startup do not cover unplugging an active writer or power loss.
3. **Compatibility.** Publish compatible siblings and update production pins through the normal release process. Ship downgrade protection first. Exercise signed package upgrades, rollback and the live authenticated mesh.
4. **Recovery activation.** Require owner approval, reconcile remote deletions and consent, and test on a replacement machine. Complete an independent review of the recovery format, key handling and destructive cleanup paths before inviting real data.

Plugin data is outside this scope.
