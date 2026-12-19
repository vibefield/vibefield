# Local storage vaults

The [desktop](storage-vaults-desktop.md) prepares a vault automatically before starting each local account. Existing data is copied and verified before switching. The originals remain in place. Use Settings to inspect growth, move the vault or make an encrypted backup. Recovery produces a private copy and stops before activation. **Keep older builds away from migrated profiles.** They may write to the previous location.

Read the [implementation review and release criteria](storage-vaults-review.md) for the failure cases, test coverage and remaining work.

## What changes

The vault holds what a person makes and VibeField alone writes: boards with their pictures, the sparks' records, crews and conversations, flow runs, what plugins save, History, app records and published content. The profile is the control plane. It retains identity, settings, consent, the publish registry, network grants, signing keys, daemon discovery, the agents' own folders, the sparks' working folders and a small local binding. The vault is a private directory on a chosen volume. The application never reserves a fixed portion of the drive. A missing bound volume stops attachment. The desktop [prepares an unbound profile](../packages/fieldd/src/vault/prepare.ts) under `vaults/<user-id>` or an existing external parent selected with `VF_VAULT_PARENT`. An offline volume never triggers automatic replacement.

| Component | Responsibility | Location |
| --- | --- | --- |
| Storage manager | One binding, exclusive writer, layout verification, reservations, inventory and offline relocation | [storage.ts](../packages/fieldd/src/vault/storage.ts), [move.ts](../packages/fieldd/src/vault/move.ts) |
| Maintenance | Check legacy owners, stage and verify copies, bind, retain, preview and retire | [migration.ts](../packages/fieldd/src/vault/migration.ts), [owners.ts](../packages/fieldd/src/vault/owners.ts), [retirement.ts](../packages/fieldd/src/vault/retirement.ts) |
| Recovery | Authenticate an encrypted snapshot and reconstruct a private copy | [backup.ts](../packages/fieldd/src/vault/backup.ts), [snapshot.ts](../packages/fieldd/src/vault/snapshot.ts), [seal.ts](../packages/fieldd/src/vault/seal.ts) |
| Storage settings | Local measurements and cleanup previews | [storage-usage.ts](../packages/fieldd/src/storage-usage.ts), [StorageSettings.tsx](../packages/field-app/src/panels/StorageSettings.tsx) |
| Owner adapters | Bind a (kind, subject) pair to an opaque dataset and validate its required directories. `homes.ts` is the one list of a vault's local kinds | [adapters.ts](../packages/fieldd/src/vault/adapters.ts), [homes.ts](../packages/fieldd/src/vault/homes.ts) |
| Store homes | Where each of the person's own stores lives, and the four rules a store keeps because its drive can vanish | [store-homes.ts](../packages/fieldd/src/store-homes.ts) |
| Boards | Board revisions, their edits, the list of boards and the library | [doc-service.ts](../packages/fieldd/src/doc-service.ts), [library-doc.ts](../packages/fieldd/src/library-doc.ts) |
| Pictures on boards | Content-addressed files and the loopback door that hands them to a window | [board-pictures.ts](../packages/fieldd/src/board-pictures.ts), [board-pictures-door.ts](../packages/fieldd/src/board-pictures-door.ts) |
| Sparks | Signed records, crews and conversations | [sparks.ts](../packages/fieldd/src/tool-plane/sparks.ts), [spark-transcripts.ts](../packages/fieldd/src/spark-transcripts.ts) |
| Flow runs | One journal and one signed record per run. No part of the product starts a flow yet | [records.ts](../packages/fieldd/src/flows/records.ts) |
| Plugin data | What a plugin saves, one file per plugin | [plugin-storage.ts](../packages/fieldd/src/plugin-storage.ts) |
| Carried from the profile | What a backup copies from outside the vault, and what it leaves out | [carried.ts](../packages/fieldd/src/vault/carried.ts) |
| History | Rosetta database family, approved scratch, captures, store inventory and clear controls | [rosettad-supervisor.ts](../packages/fieldd/src/rosettad-supervisor.ts), [HistorySettings.tsx](../packages/field-app/src/panels/HistorySettings.tsx) |
| App records | Local per-account Loro snapshots, durable local writes, host registration | [app-data-store.ts](../packages/fieldd/src/app-data-store.ts) |
| Publication | Stable app and page versions, verified object ingestion and view lifetimes | [publish-service.ts](../packages/fieldd/src/publish-service.ts), [publication-objects.ts](../packages/fieldd/src/workspace/host/publication-objects.ts) |
| Serving | A trusted local index digest for private and public routes | [mesh.rs](../packages/field-native/src/mgmt/mesh.rs), Truffle `packages/sidecar-slim/STATIC_INDEX.md` |

### What a user can do today

Open **Settings → Workspace → Storage**. The local desktop can request `storage.usage` with `settings.manage`. A profile and vault on the same device share one capacity reading. A refresh compares with the oldest complete, comparable measurement in the last 30 days. The first complete sample per UTC day is kept locally in `fieldd/storage-samples.v1.json` when the profile is writable. *Corrected 2026-12-19: the file is `fieldd/storage-samples.v2.json`. The report's kinds were regrouped that day (a person's setup is measured on its own, the agents' kind is the Agent Profiles' own folders alone, and the audit ledger counts with VibeField's own files, not with logs), so samples kept under the earlier grouping are not read and comparisons start anew. The file also keeps what was last known: the vault's newest complete reading, which the report answers while the vault's drive is away, and what the cache held.* It contains totals, category values, timestamps and one-way scope hashes. The daemon can still compare scans in memory if saving this optional history fails. Scans run on demand. A missing owner, observed reattachment on another instance, partial scan or change of accounting basis breaks the comparison. An unavailable measurement is never reported as zero.

- *Added 2026-12-19:* the report groups every row into three parts (App preferences, Vault, Cache) by one table in the contract. `storage.detail` lists what one part holds when its page opens: each agent's own folder by Agent Profile and the parts of a person's setup; in the vault, each spark, each plugin's saved data, each published app's saved data, each board by its own document, and the boards' pictures as one total (how many pictures a board shows is not known to the daemon, which does not read inside a board). Published apps and unshown pictures answer "not measured" there today. `storage.cache.clear` clears the kinds fieldd's own services keep, each by its owner and only what that owner can show is idle: pages made from History with their exports, for every app nothing serves or shares (the next open makes them again); logs and reports, but for an incident or a capture still being written; and what the sparks' own clear left behind. Of previews it removes the picture of every page made from History that nothing serves, but for the newest pages, whose pictures the daemon keeps drawn with no open and would only draw again; a cleared page's next open draws its picture again. It leaves a picture arriving on a board, History's working files while its daemon may run, the stills a conversation may still name, a published app's or a live page's picture (it is taken at publish and never again at an opening, so one that went would not come back), and what the shell wrote under `crash/`. A kind whose tile still holds something that stayed answers "partly", logs and reports included while the shell's `crash/` holds anything. The answer says per kind whether everything went, and counts what left the drive, so a file another name still holds counts as nothing. Its audit record is best effort: a drive too full to take a line never refuses a clear.
- **Review History and Sparks** opens the owner controls. Review the individual enrolled profiles, generations and retired stores before clearing data. For a managed vault, the confirmation is valid only for the reviewed target, attachment and enrollment. If it expires, refresh and review the updated selection.
- *Corrected 2026-12-19:* the page was redrawn (DESIGN.md §8 "Settings → Storage"), and the two rows below are gone from it: **Review History and Sparks** and **Review HTTP cache**. **Manage** on the Vault's row opens its own page, whose History and Sparks tiles hold those two pages whole, with their clears. **Clear cache** replaces the HTTP cache review: one press clears fieldd's previews, pages from History, temporary files and logs, and every browser profile's cache (an open session's HTTP and code caches; a profile with no session open in this run, its cache folders). Cookies, sign-ins and site data stay.
- **Review HTTP cache** measures the current user's known persistent browser profiles opened during this shell session. The focused window confirms a short-lived, single-use preview. Electron clears the selected sessions' HTTP cache and measures again. Dormant profiles, cookies, login state, site storage and service-worker CacheStorage stay outside this action. The broader browser-cache category can therefore exceed what the preview can clear. Keep persistent browser profiles under Electron's user-data directory. Chromium can fail to persist sessions or create a disk cache outside that tree. A vault move leaves those profiles in place.
- The visible main window checks `storage.capacity` at startup and about every five minutes. The check reads drive and attachment metadata only, without walking files or changing growth comparisons. *Corrected 2026-12-19: it also names each drive (on macOS, from where the folder is mounted) and answers what the cache held at the last complete reading, read from the samples file and never by a walk.* At or below the smaller of 2 GiB and 5% free it offers **Review storage**. Dismissing the notice silences that episode until a healthy reading, within this session. It never clears files. A same-volume move does not free space on the device. *Corrected 2026-12-19:* the notice is one per low drive, names the drive and its free space, and offers **Clear cache** (where that drive holds the cache; it clears as Settings → Storage's press does, then says the drive's room) and **Open Storage**, so it can clear files now: the cache's, never anything a person made.

### Desktop maintenance

The [desktop coordinator](../packages/electron-shell/src/main/vault-maintenance.ts) owns the file pickers and native consent. The [worker](../packages/fieldd/src/vault/offline.ts) runs in a separate process before daemon startup. A renderer chooses a supported operation by name. The worker accepts only the fixed commands and argument counts for that operation. It emits fixed error categories on failure.

First placement preserves the legacy sources. A move retains the previous vault. Backup creates a new key only after review and refuses both an existing key and an existing archive. Store that key separately. A private restore uses a new destination outside the active profile, including when the original drive is disconnected.

The [review check](../packages/fieldd/src/vault/review.ts) binds the operation to source evidence, destination path and parent identity. A changed attachment, selected file or source state requires another preview. Usable space is checked again. The 15-minute window applies when submitting the decision. A long second verification pass may finish later. The token detects changes between processes. The native dialog and supervisor establish consent and the service stop. Previews do not confer general file access.

### Storage contract

The profile holds the binding in `storage-vault.v1.json`, an authenticated revision and digest in `storage-vault.required.json`, and an owner-only local key in `storage-vault.authority.json`. Preserve all three. The binding pins the expected volume, vault instance, directory identities and catalog. The corresponding `vault.json` identifies the physical copy. A move preserves the logical vault and dataset IDs and creates a new instance. A private restore creates its own local authority. The archive omits the source key and device-specific binding.

A first attachment of an older v1 vault verifies its original marker, catalog and directories before adding these fields. The upgrade writes a private record that authorizes only the original and upgraded catalogs. A later catalog change pins both digests before renaming the binding. The rename selects the authorized state to keep after a crash. These checks detect an altered binding and a stale individual file. Restoring an entire old profile and vault can also restore their trust evidence. Keep a separate backup and avoid downgrading a bound profile.

Every attachment gets a fresh epoch. The [native helper](../packages/record-acl-native/src/vault.rs) holds the operating system lock on `.vault-writer` and validates the retained directory handle. The separate `LOCK` record identifies the current process and epoch for other trusted readers. A mismatched or legacy leftover record requires review. The daemon records possible child writers locally as it starts the first one, rosettad or the files worker, which happens at the end of its own start. Only confirmed shutdown or verified offline recovery may clear that evidence. A start that fails or is killed before then has started no such program, records nothing and leaves the vault free for the next start. *Corrected 2026-12-15: the record was made before the daemon's start, so a native companion slow to answer its first run failed the start and left the vault refused until the computer restarted.* A quit, an update and the idle stop end the native companion before the daemon stops. The daemon then takes the companion's exit, as the operating system reports it, in place of an answer that the managed routes are down. A companion that still runs and does not confirm the withdrawal keeps the evidence. *Corrected 2026-12-16: the daemon asked the companion it had just stopped, so an ordinary quit was never a confirmed shutdown and left the vault refused until the computer restarted.*

| Platform | Checks in the current helper | Limits |
| --- | --- | --- |
| macOS | Volume UUID and retained directory and writer handles | Validate physical removal and sleep on supported external media |
| Linux | Filesystem type and ID, device and inode, live mount ID and no-follow opens | Requires the supported kernel interfaces including `openat2` and `STATX_MNT_ID`. A filesystem ID can be cloned |
| Windows | Local volume identity, directory and file handles, reparse checks and private DACLs | Use NTFS for active data. Boot proof is unavailable on systems that cannot return the expected boot identifier |

These are cooperating-writer protections. A privileged process or another process able to read the secret and modify the profile can defeat them. A detected identity failure permanently fences that epoch. Reconnecting the same drive requires a fresh attachment. Device checks do not yet cover every native engine operation after its files are open.

### If a running vault disappears

[The daemon](../packages/fieldd/src/bin.ts) checks attachment, required datasets and owner directories once per second, even when idle. A failed probe permanently invalidates that attachment. It stops authorizing native routes, closes the app API and drains the writers. When writer shutdown is confirmed, fieldd releases the retained handle without removing a lock through an untrusted path. A clean disconnect reports `vault-offline`. A failed stop keeps the writer fence. A hung filesystem can delay detection and shutdown.

Reconnect the original drive and use the desktop retry for that user. A fresh attach rechecks volume, instance and directory identity. Never create another vault at the missing path. If recovery reports outstanding writes, stop all companions and use the offline checks below before reconciling capacity. Reconnection cannot renew a retired route or reuse a prior attachment.

### Dataset access and capacity

Provision explicitly with `vault.session(kind, subject, true)`. Omit the last argument to open an existing dataset. Only a retry for the recorded subject can finish an interrupted, still empty dataset. Each `datasets/<uuid>` contains a descriptor and three areas. Choose `data` for durable owner files, `derived` for rebuildable output and `work` for scratch. The catalog records a hash of kind and subject. Never interpolate account names or project paths into directory names.

Acquire an area with `session.acquire(area, access)`. Read and write leases pin the attachment, including zero-byte operations. Check before work, after asynchronous steps and before publication. A write lease can reserve an estimated peak, extend before exceeding that amount, report cumulative materialized bytes and settle once the operation is known to be finished. Release each lease. Abandon an unresolved write to fence the attachment and retain the recorded capacity for recovery. The engine remains responsible for the durable commit.

The [capacity journal](../packages/fieldd/src/vault/capacity.ts) coordinates participating profiles under one VibeField root. An injected standalone profile uses its own ledger. Each grant subtracts only unwritten growth from a fresh free-space measurement. The safety margin is 2% of the volume, rounded up to whole bytes, with a minimum of 16 MiB and a maximum of 1 GiB. Small APFS volumes can refuse even a 4 KiB write while still reporting several MiB free. Background work leaves another margin. A move reserves the target peak and 16 MiB for control updates. When the control drive is separate, those bounded updates can use its safety margin so a low system drive can still be evacuated. Concurrent ledger use can defer settlement while retaining the conservative charge.

App snapshot writes, publication admission, managed moves and managed History participate. The [History supervisor](../packages/fieldd/src/rosettad-capacity.ts) passes `--capacity-stdio-v1`. The child requires a 64 MiB grant before opening its stores. Known writes request windows of at least 8 MiB. Requests carry a per-spawn sequence, byte count and expired grants. The parent checks the attachment before confirming, and the child rechecks retained directory handles. A lost parent, expired heartbeat or rejected request shuts down the managed child. An ordinary unbound launch retains its existing protocol.

Managed serve and rebuild require the `@vf-capacity/2` request prefix. The supervisor refuses older writers before their first grant. Rosetta verifies its runtime SQLite version and source ID against the headers it built with. The supervisor also requires the tested 3.53.2 source ID at readiness. Updating this dependency requires a matching supervisor update and a fresh test run.

Rosetta wraps the bundled SQLite VFS only in managed mode. It requests capacity before database, WAL, checkpoint, backup, search and temporary file writes. The startup grant still covers incidental metadata. This controls participating writers and does not bound unrelated filesystem activity or actual device allocation. Separately configured roots cannot see each other's grants. These reservations coordinate work without preallocating space or setting a vault size cap. Treat operating system write failures as possible even during an admitted job.

### Owner behavior

- **History.** One coordinated root holds the existing independent Rosetta stores. Rosetta still resolves profile stores and the shared Sparks store, including generations and retired stores. Keep individual measurements and clear operations behind the History service. Grouping by directory alone would lose this distinction. The supervisor validates the database, export and scratch parents before spawning, passes `--scratch-root`, and requires the managed child's acknowledgment. Supervision covers startup and rebuild as well as a ready child. On attachment failure it withdraws the credential and requests shutdown. An unconfirmed exit blocks a replacement writer. Reconnection requires an explicit verified restart. Unbound launches retain the old arguments. History settings show drive pressure alongside the existing per-bulk controls. Captured pages use the same managed export and serving roots in fieldd and the Files worker. For a local open, Electron verifies an opaque attachment and file fingerprint before handing the URL to the browser. A managed profile cannot fall back to a previously exported legacy page.
- **Boards.** One dataset holds every board's folder (`docs/<id>/current.json` and its revisions), the list (`catalog.json`) and the libraries. `current.json` is the commit point of a save. A read that fails for any reason but a real absence is an error, so an unplugged drive is never an empty list and never a blank board. A damaged list is set aside and rebuilt from the boards' folders. A rebuilt row gets its name back from the library, and the board stays on this device until the library knows it. The window says when a board is not saved yet and tries again by itself.
- **Pictures on boards.** `pictures/<first two hex>/<SHA-256>` holds the plain bytes. fieldd checks length, hash and format before a picture takes its name, and a picture is on the disk before a board can name it. A window of this desktop reads and writes them over HTTP on 127.0.0.1 with a grant of its own. Nothing is collected: an undo, a deleted board still on disk or another desktop's offline edit can name a picture again. The explorer's board thumbnails and the last views of live pages stay in the browser storage, because VibeField can make them again.
- **Sparks.** Records, crews and conversations are signed with keys that stay in the profile. A vault that holds records while the profile has no key for them is refused, and nothing is renamed or signed anew. A clear moves conversations out of the durable area in one step before removing them. A clear that a missing drive interrupted is finished when the drive is back. Each spark's working folder stays in the profile at `sparks/<name>`, because its agent works there and the person opens it.
- **Flow runs.** A run's record is written before its journal and names the last line known to be on the disk. The signing key and the approved scripts stay in the profile.
- **Plugin data.** One `kv.json` per plugin. A plugin's settings, code and working folder stay in the profile. Removing a plugin with its data removes the file here first.
- **App records.** A managed account has its own dataset. Local edits and inbound peer records use the same write queue per document. Loro stages a fork and installs the exact change only after saving the snapshot. Forking adds memory overhead. A failed or incomplete peer record does not advance the advertised vector. If replacement is ambiguous, remount and verify before writing again. A missing current snapshot with an older recovery copy requires manual review. A listed app awaiting its first snapshot cannot serve or edit rows. Switching accounts withdraws grants and registered hosts before loading the replacement.
- **Publications.** A dry run checks the folder, captures manifest policy and bounds file count and bytes. The Files worker validates them again. A single HTML page becomes `index.html`. URL-only pages stay in the registry. The v1 logical version is still derived from original paths, lengths and BLAKE3 hashes. A repeated publish can reuse a release. The registry changes in memory after its atomic save. Selection restores the original version's policy. Retire old versions after replacement serving succeeds. Where the vault has the shared store, the step that removes a version, an app or a page then frees the stored files no version links any more.

### Retrying an app record change

The hosted library accepts a final `{ requestId }` on `add`, `update` and `remove`. A generated ID is available as `error.requestId` on a transport failure. Keep the ID and the original input together when retrying. A direct HTTP client should send the same `Idempotency-Key` header on every attempt.

The [store](../packages/fieldd/src/app-data-store.ts) commits a compact receipt in the same Loro edit as the row. The same caller and input can recover the committed result without a second edit or duplicate events. A changed input conflicts. If another edit superseded the result, read current state and reconcile. A legacy request without a key can repeat. Two disconnected peers cannot use receipts they have not received. Receipts stay with the document and contribute to its size.

### Indexed publication and HTTP

Mille owns verified immutable stored bytes. The worker tries Brotli quality 5 on eligible text of at least 4 KiB. It keeps Brotli only if the payload shrinks by at least 10% and estimated allocated blocks still decrease after hint and index overhead. The placement hint keyed by original BLAKE3 is advisory. Reuse requires verifying the stored object and decoded bytes. A release links each distinct stored payload once under `.vf-objects/<stored SHA-256>`. A hard link preserves its lifetime without another payload copy. No link points into the mutable project.

`.vf-index.json` lists logical paths, lengths and both digests for original and stored representations. The private registry pins the SHA-256 of the exact index. Field-native rejects a Truffle build that drops this field. The indexed format introduced in Truffle protocol 16 requires the digest, verifies the mapping and contents, and serves indexed routes without falling back to directory listing. It negotiates `br` over HTTPS and decodes to identity on demand. Strong ETags distinguish representations and serving policy. Responses vary on `Accept-Encoding`. The sidecar tests cover conditional requests, HEAD, ranges including unsatisfiable empty ranges, invalid paths and corruption.

Managed Mille objects require checked directory and file identities at lookup, reuse and collection. Linux also checks mount identity. Windows uses native handles for identity and deletion. Inventory errors stop collection. VibeField still owns release assembly, retained references and the decision to retire a reader. Keep publication and collection offline from one another.

> **Errata (2026-12-19):** this said "Keep publication and collection offline from one another." A collection now also runs while VibeField is open. After a version, an app or a page is removed, and once when the Files worker first answers after a start, fieldd asks the worker to free what the removal left ([publication-objects.ts](../packages/fieldd/src/workspace/host/publication-objects.ts), `collectReleases`). The worker takes one turn at the store at a time, so no publish stands between finding a stored file and linking it while a collection runs, and Mille's own lock keeps another process out. Before it removes anything the worker holds every recorded version to the store by file identity, and removes nothing when one check fails. It reads no payload. The offline `gc` below still needs VibeField stopped, and it alone reads every stored byte.

### Authorizing live routes

Managed publishing pins the linked principal to the publication dataset in the signed local authority. The pin survives relocation and excludes a different login. Automatic enrollment requires no saved publication registry or release tree. *Corrected 2026-12-19: an import is the one exception. Its commit leaves the publisher of the imported publications open, and the first login linked on that profile is enrolled over the imported registry, once. The pins and public grants of the vault the import replaced are dropped in the same signed write.* Existing content without a pin requires an operator to stop this profile, verify its linked login and review the app, link and public-share counts. Use the matching Mille and Rosetta companions.

```sh
node vault.cjs plan-publisher "$PROFILE"
# Proceed only if this login should serve the existing publications and shares.
node vault.cjs confirm-publisher "$PROFILE" "$CONFIRMATION"
```

The confirmation covers the current link, registry, dataset identities and owner evidence. It cannot replace a previously pinned principal. The profile-local grant does not travel with a backup. On an account transition, fieldd invalidates issued route leases, withdraws the data door and closes its streams before mounting the next account. Republishing, switching versions, changing the audience and removing a data-enabled publication retire its private credential. Selecting the old version does not bring its old credential back.

An index establishes which bytes to serve. A separate [route authority](../packages/fieldd/src/vault/route-lease.ts) decides whether a managed table can still serve them. On startup fieldd removes earlier managed listeners before declaring verified versions. Managed add and update requests use a `vaultV1` envelope that lacks the required top-level arguments of an older native companion. The floor checks that Truffle preserves the lease on every sibling route. Protocol 17 is required. Unbound legacy routes keep their existing request shape.

Each table pins an ephemeral Ed25519 public key and a random identifier. After checking the caller, the Go sidecar challenges fieldd on loopback for every request. Fieldd checks the active table, owner policy, linked state and attachment. The proof covers a fresh nonce, with no file paths on this channel. Lost authorization on a new request returns 503 with `no-store`. Managed private requests obtain the tunnel principal directly through the local Tailscale API. Renewal rechecks the node, user and login, even on a reused connection. The sidecar revalidates delayed headers, writes and flushes after one second. An idle backend response also has a renewal timer, so the upstream request can be cancelled without waiting for the next byte. Large writes check between 32 KiB chunks. Where the transport supports it, a five-second write deadline bounds waiting on a stalled client. Network and lookup timeouts can add delay to revocation. Already delivered or buffered bytes cannot be recalled. Managed routes do not support WebSocket upgrades.

### Stopping and restoring a public link

A registry row alone cannot grant access. [Public grants](../packages/fieldd/src/vault/public-grants.ts) bind a digest of each approved key, target and opening time to a dataset and revision in the signed local profile. A managed session must durably mark its grant set as active before serving approved links. Normal shutdown records the remaining approvals for reuse. This ordering makes a crash, a failed shutdown write or an interrupted Stop fail closed on restart. After an unclean exit, even unrelated public links on that dataset may need **Share again**. The action issues a fresh key. Old rows from before this feature need the same explicit approval.

**Stop Sharing** cancels pending Share requests for the target and withdraws permission before waiting for the audit or the registry write. A failed audit outcome for a new link withdraws only the key created by that request. An existing approval or a later deliberate Share is preserved. Keep the daemon running if possible and use **Retry stop sharing** after making room or reconnecting. Removal can still be pending even when a link no longer serves. Other links on the same listener may briefly be unavailable. If the profile cannot record the active session at startup, the service refuses to resume existing approvals. A disk absent before startup still prevents attachment. This design assumes the local signed profile has not itself been rolled back together with the vault.

An interrupted commit may leave a finished view without a registry entry. `plan-gc` reports these views. [The audit](../packages/fieldd/src/vault/publication-audit.ts) checks every registered index and verifies that its file links still match the checked Mille inodes. `gc` refuses ambiguous views and a missing registry. Only verified single-link objects in the managed repository qualify for collection. Do not manually unlink a view to force collection. There is no automatic disposal of orphan views or placement hints.

> **Errata (2026-12-19):** this said "There is no automatic disposal of orphan views or placement hints." A collection that removes a stored file now also removes the placement hints that named a removed file, and the folders an unfinished publish left. An orphan view is still not disposed of, with one exception: a finished view without a registry entry keeps its links, and so every stored file it needs. The exception is the view a keep finished after fieldd had stopped waiting for it and answered its publish as failed. fieldd removes that view again when the worker's late answer arrives, unless a record names it by then.

## Build and test the release stack

Use an isolated local filesystem with reliable hard links, file identity and rename semantics. The integration runs cover Apple silicon macOS and x64 Windows. The portable suite also runs under Linux on WSL ext4. Keep all companion processes stopped for offline commands. Use absolute, canonical paths. A real backup of important data is still necessary.

### Released dependencies

Use the repository's Node and pnpm versions. Put temporary files, Cargo targets and package caches on the work volume. The release build consumes these exact inputs.

| Component | Pin and verification |
| --- | --- |
| [Rosetta 0.1.14](https://github.com/vibefield/rosetta/releases/tag/v0.1.14) | [Sibling lock](../siblings.lock.json) for the release commit used to build `rosettad` with `cargo build --locked`, exact npm protocol and room packages, and the Swift release |
| [Mille 0.3.7](https://github.com/vibecook-dev/mille/releases/tag/v0.3.7) | [Workspace overrides](../pnpm-workspace.yaml) and [pnpm lock](../pnpm-lock.yaml) for the engine, UI and target-specific native packages |
| [Truffle 0.8.0](https://github.com/vibecook-dev/truffle/releases/tag/truffle-v0.8.0) | [Cargo manifest](../Cargo.toml) and [lock](../Cargo.lock) for the registry crate, plus the matching [desktop sidecars](../apps/desktop/package.json). Ghosttea 0.16.3 requires Truffle 0.7.29 in Swift. |

1. Run `pnpm install --frozen-lockfile`. Fetch the pinned Rosetta release with `node scripts/siblings.mjs fetch rosetta` and run `pnpm siblings:build`. Verify the release rows with `pnpm preflight`.
2. For integration fixtures only, use the matching Truffle tag. In `packages/sidecar-slim`, compile its fixture runner with `go test -c -o "$OUT/truffle-sidecar.test" .`. Stage the host sidecar from npm under the fixture name `truffle-sidecar`. The packaged filename is `sidecar-slim`. Append `.exe` on Windows.
3. Build `field-native` and `vf-record-acl` with `cargo build --locked -p field-native -p vf-record-acl`. Stage the platform addon as `vf_record_acl.node` and use the Mille native binding installed for that platform. Keep developer overlays out of the release build.
4. In `packages/fieldd` run `pnpm build` to assemble the worker, daemon and runtime assets. The `pnpm vault` wrapper stages Loro WASM, builds the CLI and runs it. To package the CLI separately after the daemon build, run `pnpm exec esbuild src/vault/cli.ts --bundle --platform=node --format=cjs --outfile=dist/vault.cjs`. On **every platform** copy the bundles, `vf_record_acl.node` and `loro_wasm_bg.wasm` to a private development directory named by `OUT` and place the rebuilt platform addon beside `files-host.cjs` **after** the build stages its normal dependency. Set `MILLE` to that absolute addon path.

### Volume ownership and backup media

On macOS, check **Get Info → Sharing & Permissions** on an external drive before storing private data. With [Ignore ownership on this volume](https://support.apple.com/en-bn/guide/mac-help/mchlp1204/mac) selected, another local account can be treated as the owner even when a directory shows mode `0700`. For isolation between local accounts, choose a volume that enforces ownership. The app does not change a disk’s ownership settings.

Use a local NTFS directory for the vault, private recovery destination and recovery key. Both fixed and removable drives are supported by the creation check. Use a private account directory for the small profile. A drive letter alone does not establish that the expected volume is mounted.

| Location | Supported use in this build |
| --- | --- |
| Local NTFS on Windows | New or moved vaults, including indexed publications, private restore and owner-only key creation |
| exFAT on Windows | Transport of an encrypted `.vfbackup` archive. Keep the key on separate private storage. Allow room for two copies of the archive during backup. |
| Network drives, junctions, other reparse points and alternate streams | Rejected for new private Windows storage |
| macOS and Linux | Private local directories with file identity, hard links, supported permissions and atomic renames. Check the actual filesystem before migration. |

The [Windows helper](../packages/record-acl-native/src/private.rs) compares the requested SID with the process token. It reads numeric identities from the owner and access entries in the [security descriptor](../packages/record-acl-native/src/acl.rs) so that a [Windows account abbreviation](https://learn.microsoft.com/en-us/windows/win32/secauthz/sid-strings) cannot substitute for a different principal. It holds parent directories without delete sharing during creation, rejects reparse points and checks the volume through an open handle. It creates a new directory or empty file with an explicit owner and a protected DACL containing one full-control grant to that user. This avoids both an elevated token's default Administrators owner and the window in which someone could open a file before inherited permissions are removed. Directory grants propagate to children. The key must have one link. The [caller](../packages/fieldd/src/vault/privacy.ts) verifies the descriptor and the file identity before writing any secret. Attachment rechecks the vault root's grant before creating a writer lock. Existing shared paths are refused and left untouched.

A private directory cannot protect against every process running as the user or an administrator with privileges to take ownership. Copying a key to another account can change its owner or ACL. The destination must meet the same checks. A verified backup does not by itself prove that a replacement machine can use its key. Test recovery on that machine before retiring the original.

Windows exFAT may report `EISDIR` for a hard-link attempt against a regular file. The archive path then uses an exclusive copy, flushes a writable handle and verifies the final authenticated snapshot. This fallback only handles backup transport. Indexed releases require real links to retain garbage-collection protection.

On Windows, keep `vf_record_acl.node` beside the bundled CLI and daemon. Use `field-native.exe`, `truffle-sidecar.exe`, `rosettad.exe` and the matching Mille addon. After running the builds above, these PowerShell commands exercise a disposable profile from `packages/fieldd`. Set `$env:OUT` to the absolute directory containing the staged files.

```powershell
$bundle = (Resolve-Path -LiteralPath $env:OUT).Path
$mille = Join-Path $bundle 'mille.win32-x64-msvc.node'
$env:FIELDD_ROSETTAD_BIN = Join-Path $bundle 'rosettad.exe'
$env:FIELDD_MANAGED_ROSETTAD_BIN = $env:FIELDD_ROSETTAD_BIN
$env:VF_MILLE_BINDING = $mille
$env:VF_LEASE_TEST_BIN = Join-Path $bundle 'truffle-sidecar.test.exe'
$env:VF_MESH_TEST_BIN = $env:VF_LEASE_TEST_BIN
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

### Reconnect or recover an interrupted operation

A refused attachment pauses the affected user at startup. The shell distinguishes an offline vault, possible active writer, maintenance and private recovery. Reconnect through the boot screen or tray after the original drive and permissions are back. Other profiles have independent startup state. No substitute data directory is created. A window that stayed open offers the same in its status line: **Reconnect** there starts the service and reloads nothing, and once fieldd is back the window saves its open board before it is opened again, however long that takes. Full profile settings and route revocation while offline remain release work.

Stop VibeField and its companions before using offline tools. Never remove lock, key or required-marker files to try to start the app. Select only the command matching the recorded condition.

| Condition | Offline command | What it verifies |
| --- | --- | --- |
| First installation interrupted after its signed intent became durable | `node vault.cjs resume-install "$PROFILE"` | Exact approved binding, unchanged source fingerprints and staged payload, exclusive access and matching installer state. A verified stale provisioning marker can also be retired after commit. A missing binding after completed setup requires review |
| Prior child writer may have survived a crash | `node vault.cjs recover-writer "$PROFILE"` | After a full restart of the original machine, compare the signed boot evidence, writer record, catalog, OS guard and daemon state. Missing evidence, same boot or another host refuses recovery |
| A prior grant remains after a crash | `node vault.cjs reconcile-capacity "$PROFILE"` | Scan the idle attachment without following links, recheck identities, then retire eligible stale charges for this profile. No payloads are removed. VibeField starts without it: boards, pictures, sparks and plugin data are saved as before, and History and app records take no new writes until it is run |

During enrollment the profile scan rejects unsupported links or special files. An interruption before the signed first-install intent exists, a damaged key or an unknown writer requires manual investigation. Keep both copies. No force-unlock or automatic activation is provided.

### Move a managed vault

```sh
node vault.cjs plan-move "$PROFILE" "$NEW_ROOT"
node vault.cjs move "$PROFILE" "$NEW_ROOT"
node vault.cjs status "$PROFILE"
# Use the operation returned by move.
node vault.cjs plan-retire "$PROFILE" "$OPERATION"
```

Move records intent, recreates internal hard links, preserves read-only payloads, verifies SHA-256 and the link graph, and runs every owner check. It refuses symbolic links, special files, nested mounts and hard links that lead out of the vault. Anything else a person left in the vault's folders is copied with the rest, and so is a damaged file, as it is. The local binding is the commit point. The original vault remains available for inspection. The binding determines which copy is current. Never guess from timestamps or break a lock based only on a PID.

A move that stops before it switches leaves nothing at its destination. A run that stops by itself (a person's Cancel from the desktop, a refusal, a check that failed, a drive that will not hold a vault) [takes back what it made](../packages/fieldd/src/vault/move.ts) and removes its receipt. What it made is exactly the folder the move created, while it is still that folder, and in it only names the move wrote. One name there that the move did not write, and nothing is removed: the receipt then says `cancelled` and the copy stays. A run that was killed could not clean up. [The desktop's next start](../packages/fieldd/src/vault/settle.ts) settles it before anything opens the vault. When the binding still names the old vault, the unswitched copy is removed by the same rule, with every name checked against the vault's own tree. When the binding names the copy, the move switched and only its last note was missing, and the note is written. A copy whose drive is away, a folder that is not the one the move made and a receipt nobody signed all stay and are counted in the desktop's log. A failure to write a receipt removes nothing: the profile's drive is the one in trouble. *Corrected 2026-12-19: this said "A failure can leave a partial destination or a retained source." A partial destination is now left only by a kill, until the next start, or when it holds something the move did not write.*

Use `node vault.cjs list-moves "$PROFILE"` to inspect signed move receipts. With both disks connected, `resume-move PROFILE OPERATION` verifies the two trees and owners again before completing a verified switch or recording an already committed switch. Set `VF_MILLE_BINDING` and `FIELDD_ROSETTAD_BIN` for the owners that need them. *Corrected 2026-12-19: this said "including retirement". The removal of an old copy checks no owner now.* When only a partial copy exists and the desktop has not removed it, use `cancel-move PROFILE OPERATION` while the source remains active and choose a fresh destination. This cancellation retains all bytes. Never resume by modifying a receipt.

`drives PROFILE` lists what a person could choose for a vault or an export: the profile's own drive first, then every mounted volume that can be written, each with its name, its room, its format and, where it cannot hold a vault, why (`format` for exFAT and FAT, which keep no owner for a file and no second name for one, `network`, `read-only`). `drives PROFILE FOLDER` answers the one row of the drive a folder is on. The answer comes from the [native helper's](../packages/record-acl-native/src/vault/unix.rs) reading of the mounted filesystem on macOS and Linux. On Windows the helper does not say, no drive is refused beforehand, and the creation check, which takes local NTFS alone, decides as before. A format the list does not know is not refused either. Nothing is written or probed, and the list decides nothing that the creation check does not decide again.

To **permanently remove the previous copy**, review the source, active path and byte count first. `retire PROFILE OPERATION CONFIRMATION` accepts the confirmation from `plan-retire`. [The removal](../packages/fieldd/src/vault/retirement.ts) goes by three things. The move switched, the profile's signed binding names another copy as the vault in use, and that vault is there now. The old root is still the one the move left, and nobody holds it. The old tree is, name for name and byte for byte, what the move proved it copied. It takes the old copy's writer lock, verifies each entry again as it removes it and reports the observed change in free space. The vault in use is neither opened nor paused, so `old-copies`, `plan-retire` and `retire` run while VibeField runs, and what the vault in use has gained since the move changes nothing. An interrupted removal needs a fresh preview. Only an exact recorded remainder is eligible. The confirmation binds both the receipt and that remainder. It grants no independent authority. A vault moved twice has two old copies, and each goes by its own receipt. `old-copies PROFILE` lists them and says whether each one's drive is connected. One whose drive is away is refused until the drive is back.

*Corrected 2026-12-19: this said the removal needs both trees to still match the receipt, rechecks both trees, and that reopening the app can invalidate the proof. One saved board therefore made an old copy unremovable. The removal no longer proves the vault in use a second time. It rests on the move's own check of the copy before it switched, and on the vault in use being there.*

### Export as a folder

```sh
node vault.cjs export "$PROFILE" "$NEW_FOLDER"
```

[An export](../packages/fieldd/src/vault/export.ts) is a plain folder: the vault's durable files at their own names, a copy of what the person set up in the profile, and one file that lists them. It has no format of its own beyond that list, no password and no key. The destination must not exist. A name that is taken is refused with the word `taken`.

```
<the folder>/
  vibefield-export.json               the manifest, written last
  vault/datasets/<dataset>/data/…     each dataset's durable files
  profile/…                           the setup, as a backup carries it
```

The vault is held while it is copied, and the services of that person are stopped. The run checks every owner, hashes every file, writes each file and flushes it, reads every file back against its digest, checks the owners again, and only then writes the manifest by one rename. A folder without `vibefield-export.json` is no export. A stop, or any failure, removes what the run wrote: the folder it created, while it is still that folder, and in it only names it wrote, beside the system's own litter (`.DS_Store`, `._name`). A name it did not write, and the folder stays as it is.

**What an export does not hold.** Nothing that makes a vault one computer's: the vault's id and marker, the binding, the writer's files and the caches (`derived`, `work`). No key, sign-in or grant, by the same rules as a backup. And none of the computer's History answers: `index/enrollment.json` stays behind, History's proof is taken without it, and a manifest that lists it is refused. What the person cleared from History (`index/marks.jsonl`) travels.

**What it gives up, having no key.** Secrecy: whoever has the folder reads it, a key typed into a skill or a spark's folder included. And proof of who made it: a folder that somebody changed, with its manifest changed to match, is taken as the person's own. The manifest's digests find a file that was cut short or lost on the way. They do not find an edit.

**What still says where it came from.** No computer's name or id is written. A spark's record keeps the path its folder had on the computer that exported, History keeps the folders its sessions ran in, and the documents that are named from the account (the boards' library, the app records) carry names that are hashes of that account. The manifest's `accounts` says which files those are, by role.

**The drive it goes on** may keep no owner, no permissions, no second name for a file and no difference between capitals. An export sets and reads no mode there, writes a file that has several names once and keeps its other names in the manifest alone, and says in the manifest of each file whether nobody may write it and whether it may run. A name that not every computer can hold, or two names that are one where capitals do not count, in History, the app records or what is published, refuses the export with the word `name`. A file of the profile's that changes while it is copied is taken as it stands, and one that never holds still after four tries is left out and named. Nothing in the profile fails an export. On FAT32 a file of 4 GiB or more fails the write, and the run removes what it wrote.

Not run for this section: an export to a real exFAT or FAT32 drive, a drive pulled during one, History with real sessions (its proof without the enrollment has not been asked of the real `rosettad`), and published apps kept as hard links.

### Import an export

```sh
node vault.cjs import-check "$PROFILE" "$FOLDER"
node vault.cjs import "$PROFILE" "$FOLDER" "$NEW_ROOT"
```

[An import](../packages/fieldd/src/vault/import.ts) makes a new vault at `NEW_ROOT` from an export's folder and makes it the profile's vault. It never binds the folder, and the folder stays as it is. `import-check` reads only: it checks the manifest whole, that every file it lists is there at its size, and answers the folder's name, drive, size, day and counts. It refuses with one word: `not-an-export`, `newer` (a manifest version above this build's), `other-system` (History and what is published open only on the kind of computer that wrote them) or `unreadable` (a listed file is missing or is not what the manifest says).

**Only over a vault that holds nothing.** The import attaches the profile's vault and refuses with `not-empty` unless every owner's check finds nothing of the person's: no board in the list, picture, spark, conversation, flow run, plugin or app data, History session, published app or page, no file of anybody's own among the vault's folders, nothing cleared from History and nothing on the publication registry. It never merges.

**The order.** A signed receipt (`vault-import-<operation>.json`) in the profile. A new private root, built from the folder: each listed file is opened without following a link, hashed against the manifest and written new, and nothing the manifest does not list is ever opened. The setup is staged in `vault-import-<operation>/` inside the profile. The three files that mix what describes with what allows are made again from the folder's bytes, so a folder somebody else made brings no grant. Signed records are signed again with the profile's keys (the ones it has, else new ones of its own; never what the manifest marks as damage, and never under a key the exporting profile lacked). History's receipts are rebound. Every owner's check of the new root must then give the manifest's digest. The documents named from the exporting account get the names the importing account's would have, the boards' library forgets which desktop each board was kept on, and every owner is checked again. The new root is attached once through a profile of its own, as a start would attach it. Then the commit: the same two-phase write of the binding a move makes. Before it the vault is the old one, after it the imported one. In it the pins and grants of the datasets that went are dropped and the publisher of what came is left open to the first login linked on that profile, once. After it the publication registry, what was cleared from History and any key that was made take their places, the staged setup is moved in, the vault is attached and checked as it will be used, and the replaced, empty vault is removed entry by entry as a moved vault's old copy is. If that removal fails it stays an old copy and `old-copies` lists it.

**A setup file that is already there is never written over.** The answer's `kept` names them. A folder in the profile that is a link is not written through.

**Stopped, failed or killed.** A stop or a failure before the commit removes what the run made: the root it created, while it is still that root, and in it only the names the import can write (the list is kept beside the staging and its digest is in the signed receipt). A name there that is not on the list, and the root stays and so does the receipt. A kill is settled by the desktop before the next start: an import that did not switch is taken back by the same rule, and one that switched is finished (its records and setup placed) before anything starts on the vault. If that finishing fails, the start is refused.

**What no key can give.** A folder changed by anyone, with its manifest and the owners' digest in it changed to match, is imported as the person's own and its records are signed as genuine. This is what an unlocked export gives up, and nothing in the import can replace it.

**After an import.** Sign-ins, installed plugins and shared links did not travel: links are off until shared again. History's answers are asked again. A conversation whose folder or agent session is not on this computer is read only. A board that was kept on the old computer alone is on this one now, and the old computer's copy, if it is still used under the same login, is a second copy. When the import is made before any login is linked and one is linked later, that login opens its own app records, and the imported ones stay under the unlinked account.

Not run for this section: an import from a real exFAT drive, a drive pulled during one, a full drive. History with real sessions: the rebind without an enrollment was never asked of the real `rosettad`. Published apps: their hard links are made again by the import's code, and no test holds a published app, because the indexed store needs the mille addon. A start of the real daemon, History's program and the files worker on an imported vault. The kill tests end the run at each receipt write inside one process, never by ending a process.

### Back up and verify

Choose a new archive path and a private recovery key file, both outside the profile and vault. Keep the key separate from the backup in a secure location and preserve it across a computer change. **Losing the key makes recovery impossible.** Reuse the key for future archives if desired. Never pass the actual key material on the command line.

```sh
node vault.cjs recovery-key "$KEYFILE"
node vault.cjs backup "$PROFILE" "$ARCHIVE" "$KEYFILE"
node vault.cjs verify "$ARCHIVE" "$KEYFILE"
```

The desktop budgets for a temporary file and a second encrypted copy on media without hard links. It makes this conservative estimate for all destinations. On a volume that supports hard links, only one archive payload is written. The final name and key are rechecked after publication. A backup that fails removes the new key it made, since no archive opens with it. A process killed after key creation can leave one. Preserve the files until you verify the outcome.

The CLI verifies the closed owners, constructs a bounded manifest, streams the encrypted payload to a new temporary file, reads it back and rechecks the owners before publishing without overwriting another backup. A transport disk without hard links may need space for an additional verified copy. When a file of the profile changes while the archive is being written, such as a log in a spark's folder, the archive is begun again without it and the report names it. After four tries with yet another changed file it stops and names that file. An interrupted operation can leave a partial file. Always verify the final archive on the destination medium.

An archive's manifest is version 2 since 2026-12-16 (M642). **A build with it refuses an archive an earlier build made**, at verify and at restore, so make a new backup after the update.

The v1 envelope uses [age v1](https://age-encryption.org/v1) via [age-encryption](https://github.com/FiloSottile/typage) with an X25519 recipient. A separate random 256-bit key authenticates the format header and ciphertext with HMAC-SHA-256 before decryption. The recovery file holds both secrets. Verification checks the envelope, structure and every file digest without extraction. It cannot establish account ownership, identify a replayed older backup or predict whether a new machine's owner adapters will accept the data. The active vault and extracted files still require local disk protection.

The archive includes durable dataset `data`, internal links, enrollment, validated History marks and the private publication registry with share keys removed. It also carries a copy of what the person set up in the profile: app and plugin settings, terminal settings, agent profiles, MCP servers, skills, spark folders and flow scripts. [The one authority on those](../packages/fieldd/src/vault/carried.ts) carries what describes or refuses and omits what allows, so no sign-in, saved value, signing key, plugin permission or known phone travels. Claude Code's answers of "always allow" in a folder (`.claude/settings.local.json`) stay behind; the project's own `.claude/settings.json` goes with its folder. A server whose command or address may hold a key is left out. A `.env` or another secret a person or an agent wrote into a skill or a spark folder does travel, inside the encrypted archive. Titles, links, source metadata and user content can themselves be sensitive. It excludes login credentials, daemon state, active sharing intents, the original History signing key, browser sessions, generated captures and scratch. Restored marks, spark records, crews, conversations and flow runs are signed again with new local keys. History, app records and publications refuse a backup when they hold an unsupported owner, an ambiguous name, an unsafe path, a cross-dataset link or a special file. The person's own work does not, because a failing drive is when a backup is needed most ([holdings.ts](../packages/fieldd/src/vault/holdings.ts)). In the boards, pictures, sparks, flow runs and plugin data, a name VibeField does not write is left out and named, and a file whose content does not check out is carried as it is, named, and never signed again by a restore. The manifest marks those files, or the lines of a conversation, and the signing keys the profile lacked. A file the drive will not give is left out and named too. What still stops a backup says so in [one fixed word](../packages/fieldd/src/vault/refusal.ts): an unfinished clear of spark history, a missing folder of the vault's own, a hard link that leads out of it. In the folders carried from the profile links, special files and names another system cannot hold are left out, counted and named in the report, with folders that can be rebuilt (`node_modules`, `.venv`, `__pycache__` and any folder tagged as a cache). Those folders together are bounded at 50,000 entries. The theme, the Godview look and window positions are outside the profile and are not in a backup. Bounds are 4,096 datasets, 200,000 entries, a 32 MiB manifest and 8 TiB of unique payload bytes.

### Restore privately

```sh
node vault.cjs restore "$ARCHIVE" "$KEYFILE" "$FRESH_DEST"
node vault.cjs status "$FRESH_DEST/profile"
node vault.cjs review-recovery "$ARCHIVE" "$KEYFILE" "$FRESH_DEST"
# Optional comparison when the original stopped profile is available
node vault.cjs review-recovery "$ARCHIVE" "$KEYFILE" "$FRESH_DEST" "$PROFILE"

# Alternatively, restore a second snapshot independently at another fresh path.
node vault.cjs restore "$REFERENCE_ARCHIVE" "$REFERENCE_KEY" "$REFERENCE_DEST"
node vault.cjs review-peer-recovery "$ARCHIVE" "$KEYFILE" "$FRESH_DEST" \
  "$REFERENCE_ARCHIVE" "$REFERENCE_KEY" "$REFERENCE_DEST"
```

Use a new private destination on the same OS family. The original machine is unnecessary. The CLI reconstructs `profile` and `vault`, restores internal hard links and read-only flags, creates empty derived/work directories, rebinds Rosetta receipts and verifies the resulting owners. Only a file in a skill, a spark folder or a flow script's folder that its owner could run stays a program, for its new owner alone. Nothing else in the archive can become one. The verified private copy has redundant recovery markers. The daemon refuses to start it, including after an interrupted restore. Do not remove markers to activate it. Account authorization, newer deletion reconciliation, source mapping, consent and explicit re-publication remain separate steps before activation can ship.

`review-recovery` authenticates the archive again and checks the private receipt, exact catalog, snapshot ID, private registry and owner digests after reopening. An unrelated profile is refused. `diverged` means the current local durable content or catalog differs. `matches-local-content` covers only local evidence. Neither result proves the absence of a later deletion on another computer. It also names what could not be checked, as its own check of the copy finds it. The command always reports `activationAllowed: false`.

For a second backup of the same vault, leave `VF_RECOVERY_ACCOUNT` unset. Both archives, keys and private copies must verify independently, with different snapshot IDs. The second snapshot is a reference. Its date cannot establish which device is current. For another vault, set `VF_RECOVERY_ACCOUNT` to `login:<exact linked identity>` for that single comparison and clear it afterwards. Only that account's app data is comparable. History and publications return `null` because another machine's consent and local selections have independent meaning.

Read `comparison.kind` for the reference type. `sourceState` only describes a stopped local source. The report contains counts and snapshot metadata. The CLI suppresses raw parser and filesystem errors for private operations because they can disclose file contents and key paths.

- **Apps.** Document totals include account indexes. A byte match and an equal Loro frontier with different bytes are distinct results. Full histories are imported in memory in both directions. The report counts visible rows that a merge would remove or reintroduce on either side, with separate totals for each direction. An absent row can also be a new write on the other machine.
- **History.** Compare enrolled and retired stores, Rosetta reports and verified mark chains. A tombstone count is incremental only if the reference extends a verified common prefix. A missing or divergent chain cannot establish newer clears.
- **Publications.** Review absent or conflicting versions, selected release changes and missing or changed links. A backup carries no public grant.

No comparison writes a merged document, enables ingestion, republishes content or establishes complete deletion history. Resolve differences with the owner and keep the recovery private.

### Development launch

For an isolated, non-recovery profile, point `FIELDD_USER_ROOT` and `FIELDD_USER_ID` at the test user, `FIELDD_NATIVE_BIN` and `FIELDD_ROSETTAD_BIN` at the rebuilt companions, and `FIELD_NATIVE_SIDECAR_PATH` at the matching Truffle executable. Use an isolated home, `FIELDD_ROSETTAD_HOME` and log directory. Stop fieldd and its native companion before maintenance.

### Reproduce the integration checks

From `packages/fieldd`, with the built artifacts above, run the following on a disposable local volume.

```sh
export VF_MILLE_BINDING="$MILLE"
export FIELDD_ROSETTAD_BIN="$OUT/rosettad"
export FIELDD_MANAGED_ROSETTAD_BIN="$FIELDD_ROSETTAD_BIN"
export VF_LEASE_TEST_BIN="$OUT/truffle-sidecar.test"
export VF_MESH_TEST_BIN="$VF_LEASE_TEST_BIN"
pnpm exec vitest run --config vitest.vault.config.ts
pnpm exec vitest run --maxWorkers=2 --minWorkers=1 --testTimeout=120000 --hookTimeout=120000 \
  test/vault-*.test.ts test/app-data-*.test.ts test/publish*.test.ts \
  test/artifact-service.test.ts test/share.test.ts test/rosettad-*.test.ts test/history-bulks-list.test.ts
node scripts/vault-maintenance-smoke.mjs "$OUT"
node scripts/vault-smoke.mjs "$OUT" "$MILLE" "$OUT/truffle-sidecar.test"
# With the full companion bundle
pnpm run vault:smoke-daemon "$OUT" "$MILLE"
# Optional on macOS with temporary files on the test disk
pnpm run vault:smoke-daemon "$OUT" "$MILLE" --detach-test-image
```

The [mesh test](../packages/fieldd/test/vault-route-lease.test.ts) drives a Go test binary over pipes. It uses three ephemeral WireGuard nodes and a private test controller. It checks an authorized compressed fetch and conditional GET, a second caller claiming the first caller's login, idle stream cancellation, stale lease refusal and reconnect fencing. Use the matching test binary with the platform's executable suffix. No personal tailnet or public endpoint is needed.

The publication smoke test uses temporary data. It starts the actual bundled worker, publishes twice, moves the vault, checks collection before and after registering the release, creates and verifies an encrypted backup, restores into a fresh private directory and issues loopback HTTPS requests against that restored release through the Go fixture. Its final negative test replaces a hard link with an equal copy. A safe collector must refuse that layout. The test intentionally prints collection refusals before the success report. This fixture does not exercise an authenticated live mesh or an installed Electron build.

The daemon smoke test bundles the shell client and boots isolated, mesh-disabled companions before and after moving. It uses the fixture’s authenticated shutdown RPC so the Windows daemon can finish stopping its History writer and release the vault lock. It refuses a competing writer, waits for a new History child, simulates a missing vault at startup, hides the test header while running, verifies automatic shutdown, reconciles abandoned capacity and reconnects the original volume. It saves a board with an edit, a picture and a plugin's data through the doors a window uses, and finds all of it after the move, after the lost vault and in the private restore. It also checks that private recovery remains offline. It leaves the selected development binaries unchanged.

On macOS, `--detach-test-image` creates a 768 MiB sparse APFS image under the temporary directory. The fixture checks the exact image file identity, unique mount path and volume size before forcibly detaching that test image with the daemon running. It refuses a missing drive, checks a second volume containing copied data at the same path, then reattaches the original and checks recovery. It accepts no disk or image argument. Hardware removal and controller failure still need separate qualification.

From `packages/electron-shell`, run `node scripts/vault-cache-smoke.mjs` with the repository’s Electron installation. The hidden window uses a disposable home and two private sessions against a loopback server. It checks the selected HTTP cache shrinks, a second cache stays intact, both synthetic cookies survive and local storage survives a reload. The direct fixture exercises the cache owner. Window focus and sender authorization are covered separately in IPC tests.

The [portable workflow](../.github/workflows/vault-storage.yml) runs the bundled CLI through a move and private restore, then runs the fixture suite on macOS, Linux and Windows. Run `pnpm exec vitest run --config vitest.vault.config.ts` under `packages/fieldd` for the equivalent local suite. Native integration tests also require the opt-in binaries and, for the full History recovery test, `VF_MIGRATION_HISTORY_FIXTURE` pointing at an isolated closed index with enrollment and split stores.

## Remaining release gates

1. **Desktop and lifecycle.** Qualify the installed dialogs, add resumable progress and implement owner-approved cleanup of retained legacy copies. Verify the complete installed shell and the end-to-end cleanup UI on isolated profiles.
2. **Device safety.** Qualify volume identity, native no-follow handles, reader and writer lifetimes, physical disconnect, crash recovery and resumable moves. Exercise real low-space, power-loss and drive-swap failures on APFS, ext4 and NTFS. Repeat on physically removable media. The Windows creation checks and simulated missing-volume startup do not cover unplugging an active writer or power loss.
3. **Compatibility.** Verify published dependency versions, artifact checksums and the signed release manifest. Test installation, compatible upgrades and downgrade refusal on each supported OS.
4. **Recovery activation.** Require owner approval, reconcile remote deletions and consent, and test on a replacement machine. Complete an independent review of the recovery format, key handling and destructive cleanup paths before inviting real data.
5. **Owner contracts.** Qualify concurrent multi-peer retries, long-lived receipt growth, account transitions over a live mesh, native reader retirement and capacity across independent workers. Qualify public network withdrawal and offline controls when the drive is already missing at boot.

Not carried between a person's desktops: pictures on boards. Another desktop shows bare paper for a picture it does not hold.
