# Local storage vaults

This is a developer pilot on disposable profiles. The default installation keeps its existing layout. **Do not point a released desktop or an older daemon at a bound profile.** Earlier builds have no downgrade guard. Keep the profile and vault together, even when their volumes differ.

## What changes

The profile is the control plane. It retains identity, settings, consent, the publish registry, network grants, daemon discovery and a small local binding. The vault is a private directory on a chosen volume. It holds large datasets. The application never reserves a fixed portion of the drive. A missing bound volume stops attachment. An unbound profile continues to work as before.

| Component | Pilot responsibility | Location |
| --- | --- | --- |
| Storage manager | One binding, exclusive writer, layout verification, reservations, inventory and offline relocation | [storage.ts](../packages/fieldd/src/vault/storage.ts), [move.ts](../packages/fieldd/src/vault/move.ts) |
| Owner adapters | Bind a (kind, subject) pair to an opaque dataset and validate its required directories | [adapters.ts](../packages/fieldd/src/vault/adapters.ts) |
| History | Rosetta database family, approved scratch, captures, store inventory and clear controls | [rosettad-supervisor.ts](../packages/fieldd/src/rosettad-supervisor.ts), [HistorySettings.tsx](../packages/field-app/src/panels/HistorySettings.tsx) |
| App records | Local per-account Loro snapshots, durable local writes, host registration | [app-data-store.ts](../packages/fieldd/src/app-data-store.ts) |
| Publication | Stable app and page versions, verified object ingestion and view lifetimes | [publish-service.ts](../packages/fieldd/src/publish-service.ts), [publication-objects.ts](../packages/fieldd/src/workspace/host/publication-objects.ts) |
| Serving | A trusted local index digest for private and public routes | [mesh.rs](../packages/field-native/src/mgmt/mesh.rs), Truffle `packages/sidecar-slim/STATIC_INDEX.md` |

### Storage contract

`storage-vault.v1.json` lives in the profile. The manager validates its version, root identity, catalog and the corresponding `vault.json`. It creates an exclusive `LOCK` with a random token. A dataset contains `descriptor.json` and three sibling directories under `datasets/<uuid>`. The owner puts durable content in `data`, regenerable content in `derived` and private scratch in `work`. The catalog stores a hash of the kind and subject. Never interpolate a login, app title or project path into a dataset path. The hash separates account names. It does not encrypt the contents.

A new owner requests `vault.dataset(kind, subject, true)` at explicit provisioning. Reads omit the last argument. The owner must call the handle's `check()` before work, stop background writers before detach, and release any `reserve(peakBytes)` grant in a `finally` block. Capacity is volume free space minus outstanding local grants and the smaller of 1 GiB and 2% of total capacity. The low-space indicator uses this headroom. Another process can still fill a disk. Rosetta has its own capacity checks and the grants cover only participating writers in fieldd.

### Owner behavior

- **History.** One coordinated root holds the existing independent Rosetta stores. Rosetta still resolves profile stores and the shared Sparks store, including generations and retired stores. Keep individual measurements and clear operations behind the History service. Grouping by directory alone would lose this distinction. The supervisor validates the database, export and scratch parents before spawning, passes `--scratch-root`, and requires the managed child's acknowledgment. Unbound launches retain the old arguments. History settings show drive pressure alongside the existing per-bulk controls.
- **App records.** The account selects its own dataset. The app index and document files use the same attachment check. A managed local edit runs on a temporary Loro fork inside the file's write queue. Persist the resulting snapshot before importing the exact update into the live document and notifying local sync listeners. A failed write leaves the old state visible. A peer edit can merge during the write. Forking costs memory and incoming replication retains the existing persistence path.
- **Publications.** A dry run checks the folder, captures manifest policy and bounds file count and bytes. The Files worker validates them again. A single HTML page becomes `index.html`. URL-only pages stay in the registry. The v1 logical version is still derived from original paths, lengths and BLAKE3 hashes. A repeated publish can reuse a release. The registry changes in memory after its atomic save. Selection restores the original version's policy. Retire old versions after replacement serving succeeds.

### Indexed publication and HTTP

Mille owns verified immutable stored bytes. The worker tries Brotli quality 5 on eligible text of at least 4 KiB. It keeps Brotli only if the payload shrinks by at least 10% and estimated allocated blocks still decrease after hint and index overhead. The placement hint keyed by original BLAKE3 is advisory. Reuse requires verifying the stored object and decoded bytes. A release links each distinct stored payload once under `.vf-objects/<stored SHA-256>`. A hard link preserves its lifetime without another payload copy. No link points into the mutable project.

`.vf-index.json` lists logical paths, lengths and both digests for original and stored representations. The private registry pins the SHA-256 of the exact index. Field-native rejects a Truffle build that drops this field. Truffle protocol 16 requires the digest, verifies the mapping and contents, and serves indexed routes without falling back to directory listing. It negotiates `br` over HTTPS and decodes to identity on demand. Strong ETags distinguish representations and serving policy. Responses vary on `Accept-Encoding`. The sidecar tests cover conditional requests, HEAD, ranges, invalid paths and corruption.

An interrupted commit may leave a finished view without a registry entry. `plan-gc` reports these views. [The audit](../packages/fieldd/src/vault/publication-audit.ts) checks every registered index and verifies that its file links still match the checked Mille inodes. `gc` refuses ambiguous views. Only verified single-link objects in the managed repository qualify for collection. Do not manually unlink a view to force collection. There is no automatic disposal of orphan views or placement hints.

## Run the pilot

Use an isolated local filesystem with reliable hard links, file identity and rename semantics. The local test platform is macOS on Apple silicon. Keep all companion processes stopped for offline commands. Use absolute, canonical paths. A real backup of important data is still necessary.

### Compatible source revisions

| Repository | Branch | Tested revision |
| --- | --- | --- |
| Rosetta | `codex/vault-stores` | `3170c3b92b85580c833851d10a92a6fe9ca9c58e` |
| Mille | `codex/vault-objects` | `701ff6bd869b238a6adecbd301416324d367bb28` |
| Truffle | `codex/vault-encodings` | `251473086de5b0e579b89240a23f3893fb0627dd` |

Build in separate development directories. Put `TMPDIR`, `CARGO_TARGET_DIR`, `GOCACHE` and the package caches on the work volume. Use a separate Cargo target for each repository. These revisions extend the released APIs, so matching version strings alone are insufficient.

1. Build `rosettad` with `cargo build --locked -p rosettad`. Build the Mille addon with `cargo build --locked -p mille-binding --features git,drive` and stage the dynamic library with the platform's Node addon filename.
2. In Truffle's `packages/sidecar-slim` build the sidecar with `go build -o "$OUT/truffle-sidecar" .` and its fixture runner with `go test -c -o "$OUT/truffle-sidecar.test" .`.
3. In a disposable copy of the VibeField Rust workspace add a Cargo `[patch.crates-io]` override for `truffle-core` pointing to the Truffle checkout's `crates/truffle-core`. Build and test `field-native` there. Leave the production lockfile and sibling pins intact. The released crate can compile legacy routes and will reject an indexed declaration.
4. In `packages/fieldd` run `pnpm build` to assemble the worker, daemon and runtime assets. Build `vault.cjs` with `pnpm exec esbuild src/vault/cli.ts --bundle --platform=node --format=cjs --outfile=dist/vault.cjs`. Copy the bundle to a development output directory and place the rebuilt platform addon beside `files-host.cjs` **after** the build stages its normal dependency. Set `MILLE` to that absolute addon path.

### Offline commands

From a built output directory, point `PROFILE` at a single VibeField user directory. `inventory` accepts an unbound profile. It reads filesystem metadata only. The managed commands require a separate empty development profile.

```sh
node vault.cjs inventory "$PROFILE"
```

The legacy report covers regular files on the profile's volume. Read `partial` and `skipped` first. Logical bytes count paths, unique bytes count hard-linked files once and allocated bytes estimate occupied blocks. A null figure means unknown. Browser caches are separate from cookies and site state. External application caches, the rest of the machine and shared filesystem extents are outside this report. It never enrolls or cleans a profile.

```sh
# WORK is a newly created, empty test directory on the chosen disk.
mkdir "$WORK/profile"
node vault.cjs init-indexed "$WORK/profile" "$WORK/vault" "$MILLE"
node vault.cjs status "$WORK/profile"
node vault.cjs move "$WORK/profile" "$WORK/relocated"
node vault.cjs plan-gc "$WORK/profile" "$MILLE"
```

Use `init PROFILE NEW_ROOT` instead of `init-indexed` to exercise placement with the existing folder publisher. The vault destination must be absent. `gc PROFILE MILLE` is an explicit deletion operation. Review `plan-gc` first. The CLI never removes the previous vault.

For a development launch, point `FIELDD_USER_ROOT` and `FIELDD_USER_ID` at the isolated user, `FIELDD_NATIVE_BIN` and `FIELDD_ROSETTAD_BIN` at the rebuilt companions, and `FIELD_NATIVE_SIDECAR_PATH` at the matching Truffle executable. Use an isolated home, `FIELDD_ROSETTAD_HOME` and log directory for tests. Stop fieldd and its native companion before moving. The daemon can outlive the shell, and field-native can outlive fieldd.

### Relocation and recovery boundary

The offline move records intent in the local profile. It copies into a fresh root, rejects special entries and nested mounts, recreates internal hard links, verifies file contents with SHA-256, and checks the catalog before replacing the local binding. That binding determines which copy is current after interruption. The source remains on disk. A stale lock, failed verification, a partial destination or a problem after the binding switch requires inspection. Never guess the current root from directory timestamps or automatically break a lock by PID. This procedure moves the same profile's data. A detached copy lacks the private catalog, identity checks and export metadata needed on a replacement computer.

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
```

The smoke test uses temporary data. It starts the actual bundled worker, publishes twice, moves the vault, checks collection before and after registering the release, and issues loopback HTTPS requests through the Go fixture. Its final negative test replaces a hard link with an equal copy. A safe collector must refuse that layout. The test intentionally prints two collection refusals before the success report. This fixture does not exercise an authenticated live mesh or an installed Electron build.

## Remaining release gates

1. **Visibility.** Extend offline inventory to a complete local Settings view, including non-profile volumes, growth history, pre-import estimates and owner-approved cleanup previews. Protect browser sessions and show actual reclaimed bytes.
2. **Writer and device safety.** Qualify native volume identity, no-follow handles, coordinated writer and reader lifetimes, disconnect and reattach, pause and resume, and a restartable move journal. Cover all growth paths and test crash boundaries. Qualify APFS, ext4 and NTFS independently. Indexed initialization is disabled on Windows pending link qualification.
3. **Upgrade.** Release compatible sibling versions through the normal pin process. Ship a downgrade guard first. Verify existing Rosetta stores, account snapshots, retained releases and private records before allowing migration. Keep conversion to the object layout a separate operation.
4. **Portable recovery.** Ship encrypted creation, verification and private restore together after owner-specific checkpoints, restore onto a clean computer without the original, and tests for access revocation and newer synced deletions. Never treat an offline move as a portable backup.

Plugin data is outside this pilot.
