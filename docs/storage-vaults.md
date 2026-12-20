# Local storage vaults

The [desktop](storage-vaults-desktop.md) prepares a vault automatically before starting each local account. Existing data is copied and verified before switching. The originals remain in place. Use Settings to inspect growth. The desktop moves the vault, exports what it holds as a plain folder, and imports such a folder as a person's vault. *Corrected 2026-12-19: this said Settings makes an encrypted backup, and that recovery produces a private copy and stops before activation. The sealed archive, its key and the private copy are deleted from this build. Nothing here writes one or reads one an earlier build made. See [Export as a folder](#export-as-a-folder) and [Import an export](#import-an-export).* **Keep older builds away from migrated profiles.** They may write to the previous location.

Read the [implementation review and release criteria](storage-vaults-review.md) for the failure cases, test coverage and remaining work.

## What changes

The vault holds what a person makes and VibeField alone writes: boards with their pictures, the sparks' records, crews and conversations, flow runs, what plugins save, History, app records and published content. The profile is the control plane. It retains identity, settings, consent, the publish registry, network grants, signing keys, daemon discovery, the agents' own folders, the sparks' working folders and a small local binding. The vault is a private directory on a chosen volume. The application never reserves a fixed portion of the drive. A missing bound volume stops attachment. The desktop [prepares an unbound profile](../packages/fieldd/src/vault/prepare.ts) under `vaults/<user-id>` or an existing external parent selected with `VF_VAULT_PARENT`. An offline volume never triggers automatic replacement.

| Component | Responsibility | Location |
| --- | --- | --- |
| Storage manager | One binding, exclusive writer, layout verification, reservations, inventory and offline relocation | [storage.ts](../packages/fieldd/src/vault/storage.ts), [move.ts](../packages/fieldd/src/vault/move.ts) |
| Maintenance | Check legacy owners, stage and verify copies, bind, retain, preview and retire | [migration.ts](../packages/fieldd/src/vault/migration.ts), [owners.ts](../packages/fieldd/src/vault/owners.ts), [retirement.ts](../packages/fieldd/src/vault/retirement.ts) |
| Export and import | Write what a vault holds, and what the person set up, as a plain folder with one manifest. Make a new vault from such a folder | [export.ts](../packages/fieldd/src/vault/export.ts), [import.ts](../packages/fieldd/src/vault/import.ts), [snapshot.ts](../packages/fieldd/src/vault/snapshot.ts) |
| Storage settings | Local measurements and cleanup previews | [storage-usage.ts](../packages/fieldd/src/storage-usage.ts), [StorageSettings.tsx](../packages/field-app/src/panels/StorageSettings.tsx) |
| Owner adapters | Bind a (kind, subject) pair to an opaque dataset and validate its required directories. `homes.ts` is the one list of a vault's local kinds | [adapters.ts](../packages/fieldd/src/vault/adapters.ts), [homes.ts](../packages/fieldd/src/vault/homes.ts) |
| Store homes | Where each of the person's own stores lives, and the four rules a store keeps because its drive can vanish | [store-homes.ts](../packages/fieldd/src/store-homes.ts) |
| Boards | Board revisions, their edits, the list of boards and the library | [doc-service.ts](../packages/fieldd/src/doc-service.ts), [library-doc.ts](../packages/fieldd/src/library-doc.ts) |
| Pictures on boards | Content-addressed files and the loopback door that hands them to a window | [board-pictures.ts](../packages/fieldd/src/board-pictures.ts), [board-pictures-door.ts](../packages/fieldd/src/board-pictures-door.ts) |
| Sparks | Signed records, crews and conversations | [sparks.ts](../packages/fieldd/src/tool-plane/sparks.ts), [spark-transcripts.ts](../packages/fieldd/src/spark-transcripts.ts) |
| Flow runs | One journal and one signed record per run. No part of the product starts a flow yet | [records.ts](../packages/fieldd/src/flows/records.ts) |
| Plugin data | What a plugin saves, one file per plugin | [plugin-storage.ts](../packages/fieldd/src/plugin-storage.ts) |
| Carried from the profile | What an export copies from outside the vault, and what it leaves out | [carried.ts](../packages/fieldd/src/vault/carried.ts) |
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

First placement preserves the legacy sources. A move retains the previous vault. An export writes a new folder and refuses a name that is taken. An import makes a new vault at a place that is free and replaces only a vault that holds nothing. *Corrected 2026-12-19: this said a backup creates a new key after review and that a private restore uses a new destination outside the active profile, also when the original drive is disconnected. Both operations are deleted. With the original drive away there is no import in this build: an import attaches the vault it replaces.*

The [review check](../packages/fieldd/src/vault/review.ts) binds the operation to source evidence, destination path and parent identity. A changed attachment, selected file or source state requires another preview. Usable space is checked again. The 15-minute window applies when submitting the decision. A long second verification pass may finish later. The token detects changes between processes. The native dialog and supervisor establish consent and the service stop. Previews do not confer general file access.

### Storage contract

The profile holds the binding in `storage-vault.v1.json`, an authenticated revision and digest in `storage-vault.required.json`, and an owner-only local key in `storage-vault.authority.json`. Preserve all three. The binding pins the expected volume, vault instance, directory identities and catalog. The corresponding `vault.json` identifies the physical copy. A move preserves the logical vault and dataset IDs and creates a new instance. An import keeps the profile's own authority and the vault's id, takes the dataset IDs of the export, and creates a new instance. An export holds no key and no binding. *Corrected 2026-12-19: this said a private restore creates its own local authority and that the archive omits the source key and binding. Both are deleted.*

A first attachment of an older v1 vault verifies its original marker, catalog and directories before adding these fields. The upgrade writes a private record that authorizes only the original and upgraded catalogs. A later catalog change pins both digests before renaming the binding. The rename selects the authorized state to keep after a crash. These checks detect an altered binding and a stale individual file. Restoring an entire old profile and vault can also restore their trust evidence. Keep a separate backup and avoid downgrading a bound profile.

Every attachment gets a fresh epoch. The [native helper](../packages/record-acl-native/src/vault.rs) holds the operating system lock on `.vault-writer` and validates the retained directory handle. The separate `LOCK` record identifies the current process and epoch for other trusted readers. A mismatched or legacy leftover record requires review. The daemon records possible child writers locally as it starts the first one, rosettad or the files worker, which happens at the end of its own start. Only confirmed shutdown or verified offline recovery may clear that evidence. A start that fails or is killed before then has started no such program, records nothing and leaves the vault free for the next start. *Corrected 2026-12-15: the record was made before the daemon's start, so a native companion slow to answer its first run failed the start and left the vault refused until the computer restarted.* A quit, an update and the idle stop end the native companion before the daemon stops. The daemon then takes the companion's exit, as the operating system reports it, in place of an answer that the managed routes are down. A companion that still runs and does not confirm the withdrawal keeps the evidence. *Corrected 2026-12-16: the daemon asked the companion it had just stopped, so an ordinary quit was never a confirmed shutdown and left the vault refused until the computer restarted.*

| Platform | Checks in the current helper | Limits |
| --- | --- | --- |
| macOS | Volume UUID and retained directory and writer handles | Validate physical removal and sleep on supported external media |
| Linux | Filesystem type and ID, device and inode, live mount ID and no-follow opens | Requires the supported kernel interfaces including `openat2` and `STATX_MNT_ID`. A filesystem ID can be cloned |
| Windows | Local volume identity, directory and file handles, reparse checks and private DACLs | Use NTFS for active data. Boot proof is unavailable on systems that cannot return the expected boot identifier |

These are cooperating-writer protections. A privileged process or another process able to read the secret and modify the profile can defeat them. A detected identity failure permanently fences that epoch. Reconnecting the same drive requires a fresh attachment. Device checks do not yet cover every native engine operation after its files are open.

### Delete all data

*Added 2026-12-19.* One person can remove everything VibeField keeps for them on this computer. The window asks
through one door ([DeleteAllRequest](../packages/contracts/src/shell.ts)), which names the act and nothing else: who
is deleted is the person Electron main has attached. The system's own owner check allows it
([owner-check.ts](../packages/electron-shell/src/main/owner-check.ts): macOS device owner authentication, Touch ID
or the Mac's password in one sheet). Where the system gives the app no such check the act is not offered.

| Removed | From | By |
| --- | --- | --- |
| What the vault made in its folder (below) | Wherever the profile's signed binding says it is | The offline worker, [deletion.ts](../packages/fieldd/src/vault/deletion.ts) |
| The profile: settings, sign-ins kept in it, the agents' own folders, spark folders, browser profiles, caches, registries, the account link | `<root>/users/<fuid>` | Electron main, [delete-all.ts](../packages/electron-shell/src/main/delete-all.ts) |
| The pair's logs, where they are this data root's own (below) | `<log root>/users/<fuid>` | Electron main |
| The person's record | `users.json`, with a new person in their place in the same write | [removal.ts](../packages/users/src/removal.ts) |
| The apps the person installed from VibeField, to the Trash | `~/Applications/VibeField Apps` | The installed-apps writer's own removal, in the run that began the deletion |
| What the product window kept of them | The window's local and session storage, and its private file system | The window that first opens for the person who stands in their place |

**Not removed:** other people's roots, vaults and logs. What all of them share: the machine folder with the agents'
installed programs, the keychain's one VibeField item and its wrapped key, Electron's own settings and logs, the
computer's own look in the product window's storage, and the storage each app's and page's window keeps, which is keyed
by the app and not by a person. What an agent's own program keeps outside VibeField: its folder in the home directory,
and a sign-in it saved in the keychain. An old copy a move or an import left behind, and a partial copy of a cancelled
move. An export the person made, wherever it was saved. This computer's entry in the person's Tailscale account, which
goes offline and stays listed there.

**The order.** The pair is stopped by its own consented stop, naming the live terminals as a person's quit does. The
worker's `plan-delete` looks and changes nothing; a vault that is not where its binding says (`away`) refuses the
deletion before anything is written. `delete` attaches the vault as a daemon would and, with it held, writes
`storage-deletion.v1.json` into the profile. That marker is the commit. Before it, every refusal restarts the pair and
the person is whole. After it there is no way back: fieldd refuses to start a marked profile (`vault-maintenance`), and
the worker refuses every operation on it but the deletion's own and two reads that change nothing, `status` and
`inventory`. Two steps then run, in the run that began it and again at every start until nothing is left. First the
record leaves `users.json`: this is all a start waits for before it resolves who is attached, so a marked person is
never attached again. Then `finish-delete` removes the vault, and the profile and the logs go, the marker and the
emptied folder last. At a start this second step goes on beside the start: a large vault, or a drive that hangs, never
keeps VibeField from opening, and a users folder that cannot be read is logged and never ends a start. Eject waits while
its worker removes a vault, as it waits for a deletion in the run, and says so in words of its own; never while a
profile's folder or the logs go (2026-12-20). The run that began the deletion leaves the marker in its emptied folder,
because it may still hold files of that profile open, and the next start sweeps the folder once more and removes it.

**The vault.** It is removed only while the folder at its place is that vault: a real folder reached through no link,
with the binding's inode on the binding's volume, holding the binding's own header, read at the look and once more
after the writer is taken. Only what the vault itself makes in its folder goes, by the same list an import uses for a
vault that holds nothing ([own-names.ts](../packages/fieldd/src/vault/own-names.ts)): each dataset's own areas, the
dataset folders and `datasets` while nothing else is in them, the writer's files and the header, and the temporaries a
stopped write of the vault's own left at its root (`vault.json.*`, `LOCK.*`, which the deletion alone takes; the import
still refuses a vault holding them). A dataset begun and never committed, which the binding does not name, stays. So
does anything else a person keeps in the folder, and the folder while it holds anything, and the sheet says so
(2026-12-20). A drive mounted at `datasets` or at a dataset's folder is never entered: the removal stops there. The
header is removed last of what the vault holds, so a removal stopped half way still proves whose folder it is. Anything else at that place, a link included, is left exactly as it is. No binding can name
the vaults folder itself, a folder that holds the VibeField root, the home folder or the users folder, anything in a
person's root, or a drive's own root. A vault whose drive is not connected after the commit waits: everything else is
removed, the three binding files and the marker stay as the only record of where the vault is, and the start that
finds the drive removes it.
The one remover never follows a link, never enters a folder on another drive and never removes the folder it was
given. It does not hold against a program that swaps a name for a link between its inspection and its removal: Node
has no call that removes relative to an open folder.

**The logs.** A person's number is theirs within one data root, and the platform's log folder is shared by every data
root this account runs VibeField on. So a pair's logs are left only when the data root was set by
the environment (`FIELDD_DATA_DIR`) and the log root is the platform's shared folder: a copy on a data root of its own,
and a packaged smoke (its platform folder under its own HOME). They are left on purpose, so they are never tried, never
counted among what a try left, and never part of a stall or the offer to stop trying (2026-12-20). Each of main's boxes
ends by naming their folder, and the start that ends the deletion says it in a box of its own when nothing else is
left. Everywhere else they are removed, only that person's own folder
under the log root and never the root itself: the installed app, a smoke (`<data root>/logs`), and `pnpm dev`, whose
`FIELD_LOG_DIR` (`<dev root>/logs`, beside its data root) was chosen for that run. The exposure runs in both
directions: any two data roots that log into one folder share each person number's logs there. The rule keeps a copy
on a data root of its own from removing the installed app's logs. It does not keep the installed app, whose logs are
its own, from removing that copy's same-numbered person's logs in the platform's folder, open log files of a running
pair among them; nor two `FIELD_LOG_DIR`s pointed by hand at one folder (honoured only in a development run). Telling
them apart would need a mark of which data root wrote a person's log folder, and nothing writes one (2026-12-20).

**The installed apps.** The installed-apps door holds the record of the person VibeField started as, and only that
person installs into it: a window of anybody else, after a switch, is offered no Install as App in that run
(2026-12-20), so the record never names another person's apps. When that is the person deleted, every app the record names is closed and goes to the Trash by the writer's own rules (a bundle that
changed since VibeField signed it is left where it is), beside the vault's removal and before the profile goes, since
the record lies in the profile; the door then writes nothing more in that run. The removal waits twenty seconds for
it at most. For anybody else, and for a deletion a later start finishes, no writer of theirs runs: what their record
names stays in Applications. The sheet says so beforehand where it is known, and main says it afterwards where it was
not.

**The window's own storage.** Every person on this computer uses the one product window, and most of what it keeps
in the browser's storage is the computer's own look. The names that hold something of a person (the last board,
Godview's deck and its filters, what they searched History for, and the rest of
[the list](../packages/field-app/src/window-leftovers.ts)) and every picture on the window's shelf (a cache: a lost
picture is taken again) are forgotten by the window that first opens for the person who stands in their place, at
the Setup Assistant's gate, before anything reads them. That person's record says so (`afterDeletion`), which holds
for a deletion a later start finished too. It is done once: the window remembers whom it did it for, so a later start
of that person never forgets what another person has kept there since. Other people's board and page pictures go
with the shelf and are taken again at their next still.

**What never goes.** A try that leaves something says where it is, in a box of main's own, and keeps on the marker
how much it left. A start that leaves as much as the try before it removed nothing; after a second such start in a
row the box stops promising, says the files must be removed by hand, and offers to stop trying. Stopping removes the
marker and the three binding files: what is left is a folder nothing lists, and a vault that stayed on its drive
stays there. A start that cannot take the person off `users.json` (the list cannot be written now, or the marker or the
root is not what a deletion writes) removes nothing and says so in a box of its own, by why. That person's data stays
closed meanwhile, since fieldd refuses a marked profile (2026-12-20).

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
- **App records.** A managed account has its own dataset. Local edits and inbound peer records use the same write queue per document. Loro stages a fork and installs the exact change only after saving the snapshot. Forking adds memory overhead. A failed or incomplete peer record does not advance the advertised vector. If replacement is ambiguous, remount and verify before writing again. A missing current snapshot with an older recovery copy requires manual review. A listed app awaiting its first snapshot cannot serve or edit rows. Switching accounts withdraws grants and registered hosts before loading the replacement. A link carries the records kept while unlinked into the login's when the login's own hold nothing on this computer (no file of its index, its recovery copy included), once, and never over a document the login has ([app-data-carry.ts](../packages/fieldd/src/app-data-carry.ts)). It runs only with a vault: without one both accounts' documents share one folder, and nothing is carried.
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

The confirmation covers the current link, registry, dataset identities and owner evidence. It cannot replace a previously pinned principal. The profile-local grant does not travel with an export. On an account transition, fieldd invalidates issued route leases, withdraws the data door and closes its streams before mounting the next account. Republishing, switching versions, changing the audience and removing a data-enabled publication retire its private credential. Selecting the old version does not bring its old credential back.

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

### Volume ownership and export media

On macOS, check **Get Info → Sharing & Permissions** on an external drive before storing private data. With [Ignore ownership on this volume](https://support.apple.com/en-bn/guide/mac-help/mchlp1204/mac) selected, another local account can be treated as the owner even when a directory shows mode `0700`. For isolation between local accounts, choose a volume that enforces ownership. The app does not change a disk’s ownership settings.

Use a local NTFS directory for the vault. Both fixed and removable drives are supported by the creation check. Use a private account directory for the small profile. A drive letter alone does not establish that the expected volume is mounted.

| Location | Supported use in this build |
| --- | --- |
| Local NTFS on Windows | New, moved and imported vaults, including indexed publications |
| exFAT on Windows | An export's folder. A vault's root is refused there. *Corrected 2026-12-19: this row said exFAT carries an encrypted `.vfbackup` archive with its key kept apart. The archive is deleted.* |
| Network drives, junctions, other reparse points and alternate streams | Rejected for new private Windows storage |
| macOS and Linux | Private local directories with file identity, hard links, supported permissions and atomic renames. Check the actual filesystem before migration. |

The [Windows helper](../packages/record-acl-native/src/private.rs) compares the requested SID with the process token. It reads numeric identities from the owner and access entries in the [security descriptor](../packages/record-acl-native/src/acl.rs) so that a [Windows account abbreviation](https://learn.microsoft.com/en-us/windows/win32/secauthz/sid-strings) cannot substitute for a different principal. It holds parent directories without delete sharing during creation, rejects reparse points and checks the volume through an open handle. It creates a new directory or empty file with an explicit owner and a protected DACL containing one full-control grant to that user. This avoids both an elevated token's default Administrators owner and the window in which someone could open a file before inherited permissions are removed. Directory grants propagate to children. The key must have one link. The [caller](../packages/fieldd/src/vault/privacy.ts) verifies the descriptor and the file identity before writing any secret. Attachment rechecks the vault root's grant before creating a writer lock. Existing shared paths are refused and left untouched.

A private directory cannot protect against every process running as the user or an administrator with privileges to take ownership. An export's top folder is made for its owner alone where the drive keeps permissions, so another account of the computer does not read it; on a drive that keeps none, or once the folder is copied elsewhere, whoever can read the folder reads everything in it. "Not locked" is about who holds the folder. An export that was written does not by itself prove that a replacement machine can import it. Import it on that machine before retiring the original.

An export's folder needs no hard link: a file that has two names in the vault is written once, its other names are kept in the manifest, and the import makes them again. Indexed releases require real links to retain garbage-collection protection, so a vault's root needs a filesystem that has them. *Corrected 2026-12-19: this described the archive's fallback from a hard link to an exclusive copy on exFAT. That path is deleted with the archive.*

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

To exercise real exFAT, set `VF_VAULT_EXFAT_PARENT` to an existing writable test directory on that volume. The opt-in test uses a random subdirectory, verifies that private creation fails, writes an export there, imports it and removes only its own fixtures. The row was rewritten on 2026-12-19 for an export and has not been run on a real exFAT volume since. Keep the test profile and temp directory on NTFS.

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

A refused attachment pauses the affected user at startup. The shell distinguishes an offline vault, a possible active writer, maintenance and a build that cannot open the vault. *Corrected 2026-12-19: this listed private recovery as a state of its own. That state (`vault-private`, exit 83) is deleted with the private copy.* *Corrected 2026-12-19: it now tells six causes apart. A vault that cannot be reached where the profile says it is (its drive away, or its folder gone) is `vault-offline`. Another drive standing where the vault's was is `vault-wrong-drive`, and nothing writes to it. A vault another running program holds is `vault-busy`. A vault that a sudden stop left with the record of an unconfirmed writer is `vault-unclean`. The drive is read before that record, so a vault whose drive is away reads as away whatever its last run left. The boot screen names the drive and, where Settings ever measured the vault, its last size, read from the newest complete reading of that vault that Settings keeps in the profile's samples file.* Reconnect through the boot screen or tray after the original drive and permissions are back. Other profiles have independent startup state. No substitute data directory is created. A window that stayed open offers the same in its status line: **Reconnect** there starts the service and reloads nothing, and once fieldd is back the window saves its open board before it is opened again, however long that takes. Full profile settings and route revocation while offline remain release work. *Corrected 2026-12-19: public links can be stopped while the drive is away. The boot screen's **Stop sharing links…** empties the signed list of approvals in the profile ([unshare.ts](../packages/fieldd/src/vault/unshare.ts), the desktop worker's `plan-unshare` and `unshare`), which needs no drive and no vault, only that no fieldd of the profile runs. The next start serves no public link, and each reads inactive until it is shared again. Private routes and full profile settings while offline remain release work. Nothing locates a vault at a new place: a drive that was renamed, or a vault folder that was moved, reads as away, and the boot screen says to give the drive its old name or put the folder back. History keeps its place by its full path, which a managed move has Rosetta rewrite in the copy from the source's checkpoint (`rebind-family --expect-digest`); a folder that moved by itself has no source left to give one. Binding a vault where it is now waits on a rebind in place in Rosetta (verify everything but that binding, then rewrite it).*

Stop VibeField and its companions before using offline tools. Never remove lock, key or required-marker files to try to start the app. Select only the command matching the recorded condition.

| Condition | Offline command | What it verifies |
| --- | --- | --- |
| First installation interrupted after its signed intent became durable | `node vault.cjs resume-install "$PROFILE"` | Exact approved binding, unchanged source fingerprints and staged payload, exclusive access and matching installer state. A verified stale provisioning marker can also be retired after commit. A missing binding after completed setup requires review |
| Prior child writer may have survived a crash | `node vault.cjs recover-writer "$PROFILE"` | After a full restart of the original machine, compare the signed boot evidence, writer record, catalog, OS guard and daemon state. Missing evidence, same boot or another host refuses recovery. *Added 2026-12-19: the desktop runs this same check by itself when it prepares a person's start after the computer restarted (`recoverAfterRestart` in [prepare.ts](../packages/fieldd/src/vault/prepare.ts)), and never before a restart. A check that refuses leaves everything as it was and the boot screen says why. The command remains for an operator. A daemon's marker in the profile (`storage-daemon-<pid>-…`) carries its boot, sealed as the writer's record is: a marker sealed in another boot of this computer counts as a daemon that is gone, so a process number given out again after the restart cannot refuse the recovery or any other offline command. A marker with no seal, or one that cannot be proven, is judged by its process number as before* |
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

A move that stops before it switches leaves nothing at its destination. A run that stops by itself (a person's Cancel from the desktop, a refusal, a check that failed, a drive that will not hold a vault) [takes back what it made](../packages/fieldd/src/vault/move.ts) and removes its receipt. What it made is exactly the folder the move created, while it is still that folder, and in it only names the move wrote. One name there that the move did not write, and nothing is removed: the receipt then says `cancelled` and the copy stays. A run that was killed could not clean up. [The desktop's next start](../packages/fieldd/src/vault/settle.ts) settles it before anything opens the vault. When the binding still names the old vault, the unswitched copy is removed by the same rule, with every name checked against the vault's own tree. When the binding names the copy, the move switched and only its last note was missing, and the note is written. When it names neither, another move came since and the folder at this move's destination may be that move's old copy: the receipt stays and is counted. A copy whose drive is away, a folder that is not the one the move made and a receipt nobody signed all stay and are counted in the desktop's log. A failure to write a receipt removes nothing: the profile's drive is the one in trouble. *Corrected 2026-12-19: this said "A failure can leave a partial destination or a retained source." A partial destination is now left only by a kill, until the next start, or when it holds something the move did not write.*

Use `node vault.cjs list-moves "$PROFILE"` to inspect signed move receipts. With both disks connected, `resume-move PROFILE OPERATION` verifies the two trees and owners again before completing a verified switch or recording an already committed switch. Set `VF_MILLE_BINDING` and `FIELDD_ROSETTAD_BIN` for the owners that need them. *Corrected 2026-12-19: this said "including retirement". The removal of an old copy checks no owner now.* When only a partial copy exists and the desktop has not removed it, use `cancel-move PROFILE OPERATION` while the source remains active and choose a fresh destination. This cancellation retains all bytes. Never resume by modifying a receipt.

`drives PROFILE` lists what a person could choose for a vault or an export: the profile's own drive first, then every mounted volume that can be written, each with its name, its room, its format and, where it cannot hold a vault, why (`format` for exFAT and FAT, which keep no owner for a file and no second name for one, `network`, `read-only`). `drives PROFILE FOLDER` answers the one row of the drive a folder is on. The answer comes from the [native helper's](../packages/record-acl-native/src/vault/unix.rs) reading of the mounted filesystem on macOS and Linux. On Windows the helper does not say, no drive is refused beforehand, and the creation check, which takes local NTFS alone, decides as before. A format the list does not know is not refused either. Nothing is written or probed, and the list decides nothing that the creation check does not decide again.

To **permanently remove the previous copy**, review the source, active path and byte count first. `retire PROFILE OPERATION CONFIRMATION` accepts the confirmation from `plan-retire`. [The removal](../packages/fieldd/src/vault/retirement.ts) goes by three things. The move switched, the profile's signed binding names another copy as the vault in use, and that vault is there now. The old root is still the one the move left, and nobody holds it. The old tree is, name for name and byte for byte, what the move proved it copied. It takes the old copy's writer lock, verifies each entry again as it removes it and reports the observed change in free space. The vault in use is neither opened nor paused, so `old-copies`, `plan-retire` and `retire` run while VibeField runs, and what the vault in use has gained since the move changes nothing. An interrupted removal needs a fresh preview. Only an exact recorded remainder is eligible. The confirmation binds both the receipt and that remainder. It grants no independent authority. A vault moved twice has two old copies, and each goes by its own receipt. `old-copies PROFILE` lists them and says whether each one's drive is connected. One whose drive is away is refused until the drive is back. One whose folder is gone while its drive is connected (the nearest folder above its place that is there is on the copy's own volume) was removed by the person, with the folder they chose for it or alone, or by a removal cut short after its last entry: it is not listed, its receipt goes, and a removal asked for it finds nothing left to remove. Only another volume at the nearest folder that is there is a drive that is away: a drive that is away takes its mount point with it, or leaves a bare folder on the computer's own drive. The start's settling forgets a move's unswitched copy and an import's unswitched root by the same rule.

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
  profile/…                           what the person set up (carried.ts)
```

The vault is held while it is copied, and the services of that person are stopped. The run checks every owner, hashes every file, writes each file and flushes it, reads every file back against its digest, checks the owners again, and only then writes the manifest by one rename. A folder without `vibefield-export.json` is no export. A stop, or any failure, removes what the run wrote: the folder it created, while it is still that folder, and in it only names it wrote, beside the system's own litter (`.DS_Store`, `._name`). A name it did not write, and the folder stays as it is.

**What an export does not hold.** Nothing that makes a vault one computer's: the vault's id and marker, the binding, the writer's files and the caches (`derived`, `work`). No key, sign-in or grant ([carried.ts](../packages/fieldd/src/vault/carried.ts) lists what is carried from the profile and what never is). And none of the computer's History answers: `index/enrollment.json` stays behind, History's proof is taken without it, and a manifest that lists it is refused. What the person cleared from History (`index/marks.jsonl`) travels.

**What it gives up, having no key.** Secrecy: whoever has the folder reads it, a key typed into a skill or a spark's folder included. And proof of who made it: a folder that somebody changed, with its manifest changed to match, is taken as the person's own. The manifest's digests find a file that was cut short or lost on the way. They do not find an edit.

**What still says where it came from.** No computer's name or id is written. A spark's record keeps the path its folder had on the computer that exported, History keeps the folders its sessions ran in, and the documents that are named from the account (the boards' library, the app records) carry names that are hashes of that account. The manifest's `accounts` says which files those are, by role, and which app records dataset is the account's own. It says the dataset also while it holds nothing: every start makes that dataset for its account before anything is saved in it.

**The drive it goes on** may keep no owner, no permissions, no second name for a file and no difference between capitals. An export asks the drive for no mode but the one its top folder is made with (its owner alone, which a drive that keeps no permissions ignores), changes and reads none, writes a file that has several names once and keeps its other names in the manifest alone, and says in the manifest of each file whether nobody may write it and whether it may run. Windows keeps no bit that says a file may run (a file there runs by its name), so an export made there says it of none; an export opens only on the kind of computer that made it. A name that not every computer can hold, or two names that are one where capitals do not count, in History, the app records or what is published, refuses the export with the word `name`. A file of the profile's that changes while it is copied is taken as it stands, and one that never holds still after four tries is left out and named. Nothing in the profile fails an export. On FAT32 a file of 4 GiB or more fails the write, and the run removes what it wrote.

Not run for this section: an export to a real exFAT or FAT32 drive, a drive pulled during one, History with real sessions, and published apps kept as hard links. The real `rosettad` has been asked for History's proof without the enrollment (the daemon smoke, macOS, 2026-12-19), but only of a History with no session and no database: a start that reads no session leaves `rosetta.db.lock` alone. A store with sessions is the row of `vault-recovery.test.ts` that needs `VF_MIGRATION_HISTORY_FIXTURE`.

### Import an export

```sh
node vault.cjs import-check "$PROFILE" "$FOLDER"
node vault.cjs import "$PROFILE" "$FOLDER" "$NEW_ROOT"
```

[An import](../packages/fieldd/src/vault/import.ts) makes a new vault at `NEW_ROOT` from an export's folder and makes it the profile's vault. It never binds the folder, and the folder stays as it is. `import-check` reads only: it checks the manifest whole, that every file it lists is there at its size, and answers the folder's name, drive, size, day and counts. It refuses with one word: `not-an-export`, `newer` (a manifest version above this build's), `other-system` (History and what is published open only on the kind of computer that wrote them), `unreadable` (a listed file is missing or is not what the manifest says, or this account may not read the folder: an export's top folder is its owner's alone, and on a drive that keeps owners another computer's account may have made it) or `history-set-up` (History's record in the profile names something, below: History on this computer is set up for this person, so the person hears it when they choose the folder, before anything is paused).

**Only over a vault that holds nothing.** The import attaches the profile's vault and refuses with `not-empty` unless every owner's check finds nothing of the person's: no board in the list, picture, spark, conversation, flow run, plugin or app data, History session, published app or page, no file of anybody's own among the vault's folders, nothing cleared from History and nothing on the publication registry. History's record in the profile (`index/enrollment.json`) must name nothing as well: no store, no agent brought in, no Agent Profile's root, no retired root, nothing deleted or cleared. That is the record a first start writes before anything is brought in. One that names anything, or that cannot be read as a record, is the person's: the import is refused with `history-set-up`, never `not-empty` (it is History on this computer that holds something, not the vault), `import-check` refuses with it too, and the record stays as it is ([history-record.ts](../packages/fieldd/src/vault/history-record.ts)). Setup's order brings no agent in before its Storage step, but a person can go back to it from History after bringing one in, and the rule does not depend on it. (*Changed 2026-12-19:* the refusal was `not-empty`, which setup said as "Your vault already holds something", and only the import asked it, after main had paused the services.) The boards' libraries are read whole (any entry in any of their maps, a project among them, is something), History's recovery archives count as sessions, and beside each owner's `data` only the names the vault itself makes may stand, with no file in a cache or a work folder: a first start leaves folders there and nothing in them. A file browser's litter (`.DS_Store`, `Thumbs.db`, `desktop.ini`) is nothing in each of these looks, and goes with the vault the import replaces. It never merges.

**The order.** A signed receipt (`vault-import-<operation>.json`) in the profile. A new private root, built from the folder: each listed file is opened without following a link, hashed against the manifest and written new, and nothing the manifest does not list is ever opened. The setup is staged in `vault-import-<operation>/` inside the profile. The three files that mix what describes with what allows are made again from the folder's bytes, so a folder somebody else made brings no grant. Signed records are signed again with the profile's keys (the ones it has, else new ones of its own; never what the manifest marks as damage, and never under a key the exporting profile lacked). History's receipts are rebound. Every owner's check of the new root must then give the manifest's digest. The documents named from the exporting account get the names the importing account's would have, the exporting account's app records dataset becomes the importing account's (also an empty one, or the importing account's first start would make a second beside it), the boards' library forgets which desktop each board was kept on, and every owner is checked again. Every folder of the new root is flushed to its drive, children first, as a move leaves its copy. The new root is attached once through a profile of its own, as a start would attach it, and the import holds the root's lock from then until the commit has returned: a start's settling that reads the receipt meanwhile finds the root at work and leaves it. Then the commit: the same two-phase write of the binding a move makes. Before it the vault is the old one, after it the imported one. In it the pins and grants of the datasets that went are dropped and the publisher of what came is left open to the first login linked on that profile, once. After it History's record in the profile, which names nothing, is removed: the record is lost, as the commit makes the vault the profile's. Then the publication registry, what was cleared from History and any key that was made take their places, the staged setup is moved in (a setup file that cannot be placed, in a folder the person made read-only, stays out and is named in the answer as `unplaced`; the folder imported from still holds it, and the answer counts the setup that came, not what the folder holds), the vault is attached and checked as it will be used, and the replaced, empty vault is removed entry by entry as a moved vault's old copy is. If that removal fails it stays an old copy and `old-copies` lists it.

**A setup file that is already there is never written over.** The answer's `kept` names them. A folder in the profile that is a link is not written through.

**Stopped, failed or killed.** A stop or a failure before the commit removes what the run made: the root it created, while it is still that root, and in it only the names the import can write (the list is kept beside the staging and its digest is in the signed receipt). A name there that is not on the list, and the root stays and so does the receipt. From the commit on nothing ends the import as failed: it answers that it is imported and names what it could not finish (`unfinished`: `setup` while the vault's records and the setup are still staged, `check` while the vault has not been checked as it will be used), the vault it replaced stays as an old copy until the imported one has been checked, and the next start finishes the rest. A kill, or a worker that ended part way for any other reason, is settled by the desktop before the next start, also the start that follows an operation in the same run of the app: an import that did not switch is taken back by the same rule (a root that is not at its place is forgotten only where that place is on the root's own drive: another drive standing there keeps the receipt), and one that switched is finished before anything starts on the vault: History's record that names nothing is removed and its records and keys are placed, and if that fails the start is refused; a setup file that cannot be placed stays out and the start goes on: the desktop's log counts it, and main adds its name to that import's result, which a window reads. The names stand beside the import's `imported`, never in it (`unplaced`), so an import that switched but gave no answer (main then knows only that it finished, by the binding the worker's `status` reads) names them too: that is the road where the settling does the placing (*changed 2026-12-19*: they were inside `imported`, which that road lacks, and were dropped there). fieldd's own start refuses as well (`vault-maintenance`) while an import that switched the profile to its vault is not finished: the profile's records and the setup are still staged, and a daemon on the vault would run with the profile's old ones. So do the worker's `move` and `export`: a move would take the binding off the import's root, and an export would carry the vault without its records.

**What no key can give.** A folder changed by anyone, with its manifest and the owners' digest in it changed to match, is imported as the person's own and its records are signed as genuine. This is what an unlocked export gives up, and nothing in the import can replace it.

**After an import.** Sign-ins, installed plugins and shared links did not travel: links are off until shared again. History's answers are asked again. History's record is lost, so the first start takes the road that already exists for a lost record ([index-record.ts](../packages/fieldd/src/index-record.ts)): fieldd starts History's program on a record that names no store, takes its list of the stores it finds, and names them from it. The Sparks' store and This Mac's stores that came are named at their generations, so History serves them as its own, in their bulks, never as retired. An outside agent's store that came is not named, by design (VS-D18): it stays listed and readable, served as retired and not measured, until the person brings that agent in on this computer. The bring-in names that same store, and no second one is made. A conversation whose folder or agent session is not on this computer is read only. A board that was kept on the old computer alone is on this one now, and the old computer's copy, if it is still used under the same login, is a second copy. An import made before any login is linked (setup's Storage step comes before Devices) names the app records for the unlinked account. When a login is linked later and its own records hold nothing on this computer, the link carries them into that login's, by the renaming an import makes, once. A login that already holds records here takes none, and the imported ones then stay under the unlinked account.

Run with the real programs (the daemon smoke, macOS, 2026-12-19): an import into a profile whose vault the desktop's worker prepared and on which fieldd, History's program and the files worker had started once and saved nothing, and then a start of the three on the imported vault, where a window found the board, its edits, its picture and a plugin's data. Such a first start leaves in the vault its datasets' descriptors, `rosetta.db.lock` and the indexed store's own three files, and the import takes that for a vault that holds nothing. A window was not part of that start, and the person had given History no consent: what setup's own window saves before its Storage step, and a History that has read sessions by then, are not covered.

Not run for this section: an import from a real exFAT drive, a drive pulled during one, a full drive. History with real sessions: the rebind without an enrollment was asked of the real `rosettad` only for a History with no session and no database. Published apps: their hard links are made again by the import's code, and no test holds a published app made by the indexed store. A spark's conversation and a published app on an imported vault: the smoke's fixture makes neither. History's record after an import: `vault-import.test.ts` makes the first start's record and the next start's with fieldd's own record code, and seeds it from the store folders the import brought, with a stand-in for History's program; the real `rosettad` serving that seeded record has not been run from this branch. The kill tests end the run at each receipt write inside one process, never by ending a process.

### The sealed archive and the private copy

*Corrected 2026-12-19: two sections stood here, "Back up and verify" and "Restore privately". They described the commands `recovery-key`, `backup`, `verify`, `restore`, `review-recovery` and `review-peer-recovery`, the age-encrypted `.vfbackup` archive with its separate key file, and the private copy whose profile carried `storage-recovery.v1.json` and on which fieldd refused to start (`vault-private`, exit 83). All of it is deleted from this build: the commands, the archive's format and its reader, the key file, the receipt and the paused state. An archive an earlier build made cannot be opened by this one, and no build converts one. A private copy an earlier build restored does not open in this build either: its vault's marker names the archive it came from, which this build reads as a vault that is not the one bound, and the start pauses.*

To carry what a person made to another computer, [export it as a folder](#export-as-a-folder) and [import that folder](#import-an-export) there. What the plain folder gives up against the sealed archive is said in those two sections: secrecy, and proof of who made it.

### Development launch

For an isolated profile, point `FIELDD_USER_ROOT` and `FIELDD_USER_ID` at the test user, `FIELDD_NATIVE_BIN` and `FIELDD_ROSETTAD_BIN` at the rebuilt companions, and `FIELD_NATIVE_SIDECAR_PATH` at the matching Truffle executable. Use an isolated home, `FIELDD_ROSETTAD_HOME` and log directory. Stop fieldd and its native companion before maintenance.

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

The publication smoke test uses temporary data. It starts the actual bundled worker, publishes twice, moves the vault, checks collection before and after registering the release, exports the vault as a folder, imports that folder into a second profile and issues loopback HTTPS requests against the imported release through the Go fixture. Its final negative test replaces a hard link with an equal copy. A safe collector must refuse that layout. The test intentionally prints collection refusals before the success report. This fixture does not exercise an authenticated live mesh or an installed Electron build.

The daemon smoke test bundles the shell client and boots isolated, mesh-disabled companions before and after moving. It uses the fixture’s authenticated shutdown RPC so the Windows daemon can finish stopping its History writer and release the vault lock. It refuses a competing writer, waits for a new History child, simulates a missing vault at startup, hides the test header while running, verifies automatic shutdown, reconciles abandoned capacity and reconnects the original volume. It saves a board with an edit, a picture and a plugin's data through the doors a window uses, and finds all of it after the move, after the lost vault, and by its files in the vault an import makes from an export. Then it does the same between two computers laid out as the desktop lays them out (`<computer>/users/1` under a roster, the vault prepared by the desktop's own worker): one person saves the work and exports it, another has the real programs started once on their prepared vault with nothing saved, imports the export over it, and the programs started on the imported vault give a window the first person's work. Before that export, the first person's computer has an agent home of the smoke's own, seeded with Claude Code's recorded transcripts from the pinned rosetta checkout's ground truth (three sessions), and a window brings that agent into History: the store is read, and every session is listed and read whole by its turns. The export takes History's proof of that store, the import rebinds and proves it, and on the imported vault a window finds the same sessions, each with the same turns, the store that came served, and no part of History that cannot be answered for ([History fixture](../packages/fieldd/scripts/vault-history-fixture.mjs)). It leaves the selected development binaries unchanged. *Corrected 2026-12-19: both smoke tests ended in an encrypted backup and a private restore. Their tails were rewritten for an export and its import. The daemon smoke has run with the real programs on macOS since (2026-12-19). The publication smoke has not: its import is still the first to meet a published app in a real indexed store.*

On macOS, `--detach-test-image` creates a 768 MiB sparse APFS image under the temporary directory. The fixture checks the exact image file identity, unique mount path and volume size before forcibly detaching that test image with the daemon running. It refuses a missing drive, checks a second volume containing copied data at the same path, then reattaches the original and checks recovery. It accepts no disk or image argument. Hardware removal and controller failure still need separate qualification.

From `packages/electron-shell`, run `node scripts/vault-cache-smoke.mjs` with the repository’s Electron installation. The hidden window uses a disposable home and two private sessions against a loopback server. It checks the selected HTTP cache shrinks, a second cache stays intact, both synthetic cookies survive and local storage survives a reload. The direct fixture exercises the cache owner. Window focus and sender authorization are covered separately in IPC tests.

The [portable workflow](../.github/workflows/vault-storage.yml) runs the bundled CLI through a move, an export and its import (rewritten 2026-12-19; run on macOS that day, not yet in the workflow itself), then runs the fixture suite on macOS, Linux and Windows. Run `pnpm exec vitest run --config vitest.vault.config.ts` under `packages/fieldd` for the equivalent local suite. Native integration tests also require the opt-in binaries and, for the full History recovery test, `VF_MIGRATION_HISTORY_FIXTURE` pointing at an isolated closed index with enrollment and split stores.

## Remaining release gates

1. **Desktop and lifecycle.** Qualify the installed dialogs, add resumable progress and implement owner-approved cleanup of retained legacy copies. Verify the complete installed shell and the end-to-end cleanup UI on isolated profiles.
2. **Device safety.** Qualify volume identity, native no-follow handles, reader and writer lifetimes, physical disconnect, crash recovery and resumable moves. Exercise real low-space, power-loss and drive-swap failures on APFS, ext4 and NTFS. Repeat on physically removable media. The Windows creation checks and simulated missing-volume startup do not cover unplugging an active writer or power loss.
3. **Compatibility.** Verify published dependency versions, artifact checksums and the signed release manifest. Test installation, compatible upgrades and downgrade refusal on each supported OS.
4. **Import on another computer.** Test an export and its import on a replacement machine with the real programs: History with real sessions, an indexed published app, a real removable drive. Complete an independent review of the destructive cleanup paths before inviting real data. *Corrected 2026-12-19: this gate was "Recovery activation" and asked for a review of the recovery format and its key handling. Both are deleted. A plain folder has no key to handle.*
5. **Owner contracts.** Qualify concurrent multi-peer retries, long-lived receipt growth, account transitions over a live mesh, native reader retirement and capacity across independent workers. Qualify public network withdrawal and offline controls when the drive is already missing at boot.

Not carried between a person's desktops: pictures on boards. Another desktop shows bare paper for a picture it does not hold.
