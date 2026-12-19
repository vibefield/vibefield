# Desktop vaults

## What happens on first launch

The packaged desktop prepares storage for each local account the first time it starts that account. It prepares again at the first start after a storage operation of that person's held their services (a move, an export, an import), so whatever the operation's worker left, a switched import's placing above all, is settled before anything opens the vault. No enable switch is required. For a new account the default is `vaults/<user-id>` beside the machine's `users` directory. For an existing account, quit older copies of VibeField and its background services before starting the upgrade. Leave space for a verified copy. The small profile and the original managed data stay in place. New writes go to the vault after the binding commits.

To start directly on a separate disk, set `VF_VAULT_PARENT` for the first launch to an existing, absolute, private directory outside the machine data root. Each user gets a separate numeric subdirectory. The desktop never creates a missing external parent. A previously bound account keeps its recorded location. Use **Move vault** to change it. Reconnect the original drive if the account is offline.

**Do not downgrade a migrated profile.** Its original files stop receiving updates. An older app can write a second, divergent history. *Corrected 2026-12-19: this said a private restore is available for inspection and recovery. It is deleted with the sealed archive. What carries a vault elsewhere is [an export's plain folder](#export-and-import-from-a-window).*

## Check the packaged build

The desktop checks the [required runtime files](../packages/electron-shell/src/main/vault-layout.mjs) in its own resources and probes the maintenance worker before starting the account. The worker reports the preparation format `vf-vault-prepare/1`. A packaged launch ignores a development pairing digest. Run the windowless integration test against an isolated, complete installation with the repository's Node runtime.

```sh
node packages/electron-shell/scripts/vault-desktop-smoke.mjs "/absolute/path/to/resources/bin" --packaged
```

## Test a custom development stage

The normal development runner stages its own components. The following instructions apply to a hand-selected external worker only. Use a disposable profile.

Build the matching companions described in [Local storage vaults](storage-vaults.md) on the target platform. Use one private, canonical stage directory per tested build. Keep the stage unchanged while a desktop or daemon can use it. Include these 14 regular files.

- `bin.cjs`, `vault.cjs`, `files-host.cjs`, `flows-host.cjs`, `transcript-host.cjs`, `service-harness.mjs`, `agent-shim.cjs` and `agent-forwarder.cjs`
- `loro_wasm_bg.wasm`, `vf_record_acl.node` and exactly one matching `mille.<triple>.node`
- `field-native`, `rosettad` and `truffle-sidecar` with the `.exe` suffix on Windows

After testing the set together, run the [pairing tool](../packages/electron-shell/scripts/vault-pairing.mjs) from the repository root with the repository's Node runtime. Replace the stage directory in these examples with its absolute path. Record the printed SHA-256 alongside the build's test results **outside** the stage. For subsequent verification, supply that previously recorded value.

```sh
node packages/electron-shell/scripts/vault-pairing.mjs seal "/absolute/path/to/stage"
node packages/electron-shell/scripts/vault-pairing.mjs verify "/absolute/path/to/stage" "recorded-64-character-sha256"
```

The tool checks for expected feature markers without running a worker. It creates `vault-pairing.v1.json` once, covering the target platform, architecture and SHA-256 of each file listed above. Profiles, logs, mutable state and documentation stay outside the digest. A stage sealed with different contents requires a new directory and fresh qualification. A local digest detects accidental mixing. It cannot establish provenance, prove feature support or protect against concurrent hostile changes. Keep write access restricted.

### Test the desktop adapter

Set the system's temporary directory for this command to a private local volume with room for the test. Run the [windowless smoke test](../packages/electron-shell/scripts/vault-desktop-smoke.mjs) with the independently recorded digest.

```sh
node packages/electron-shell/scripts/vault-desktop-smoke.mjs "/absolute/path/to/stage" "recorded-64-character-sha256"
```

The script bundles the desktop maintenance adapter and supervisor into a separate Electron main process with a disposable home. It drives placement, a move, an export and its import through the real workers, checks the update hold and rejects a mismatched launch. *Corrected 2026-12-19: it drove a backup and a private restore. The script was rewritten for an export and an import and has not been run since.* The run prints `VAULT_ELECTRON_OK` on success and removes its scratch home on exit. Pickers, confirmation and service pauses are simulated. Run live daemon, renderer and signed installation tests separately.

### Launch the custom stage

Launch the development shell with its own isolated Electron user-data directory. Keep the disposable profile under that directory so Chromium can persist test sessions. Set the following environment variables for this launch only.

| Variable | Value |
| --- | --- |
| `VF_VAULT_PAIRING_SHA256` | The value recorded for this tested stage |
| `FIELDD_DATA_DIR` | Absolute path to a fresh test data root |
| `FIELDD_BIN` | Absolute path to the staged `bin.cjs` |
| `FIELDD_NATIVE_BIN` | Absolute path to the staged `field-native` executable |
| `FIELDD_ROSETTAD_BIN` | Absolute path to the staged `rosettad` executable |
| `FIELD_NATIVE_SIDECAR_PATH` | Absolute path to the staged `truffle-sidecar` executable |

If set, `VF_MILLE_BINDING` must name that same staged binding. Before a daemon can be adopted or started, and before each maintenance command, the desktop checks all paths and verifies the seal against the externally supplied digest. It reuses a successful hash only while the files' identities, sizes, timestamps and modes remain unchanged. It probes worker capabilities before showing any picker. A `vault-tools.v1.json` marker alone no longer authorizes the worker.

## When a build cannot open a profile

If you see **Vault requires a compatible build**, quit VibeField. Finish closing the previous session using its own matching build. Keep the profile and vault in their original locations, including any migration files. Reopen the profile with the complete matching installation. For an external development stage, also verify its independently recorded digest. Do not delete control files, reseal a changed installation, start an older daemon or create a replacement vault to dismiss this message.

The [desktop compatibility check](../packages/electron-shell/src/main/vault-compatibility.ts) looks for local authority, binding, required and migration files before contacting a daemon. *Corrected 2026-12-19: it also looked for a private copy's `storage-recovery.v1.json` and paused on it as `vault-private`. No build writes that file any more, and the check and the state are deleted.* Even a damaged marker keeps a profile protected. Preparation checks the saved binding on subsequent launches. A stopped November build can leave Unix sockets. The worker accepts only known, user-owned, unchanged endpoints that refuse a connection. An active or ambiguous endpoint blocks migration.

On macOS the in-app updater checks the registered profiles, including inactive users. For managed storage, the downloaded version must match a verified release that declares compatible workers. Maintenance, an unreadable roster or an incompatible update can hold installation. Manual downgrades and a handoff already made to the OS are outside that guard.

### Qualify a packaged release

Keep the version, signature, target and test results with the release. Use disposable profiles for these checks.

1. Upgrade an unbound profile, verify automatic placement, restart, then upgrade with the vault attached. Check the binding, history stores, app records and published objects before and after each restart.
2. Repeat with another registered user attached to the same installation and an inactive vault on an unplugged disk. Verify that an incompatible update stays held after download and on quit.
3. Exercise a missing or substituted companion, an older resident daemon, a partial migration and an attempted downgrade. Check that each incompatible case pauses before a writer starts and leaves the original profile and vault intact.
4. Restore the matching installation, reconnect the disk and verify normal access. Test an export and its import on another machine independently of the update.


## Use Settings → Storage

**Choose location** appears for an unbound profile. *Corrected 2026-12-19: this said **Move vault** and **Back up** appear after a vault is attached and that **Restore privately** can run without an active vault. The backup and the private restore are deleted, with their two rows. The panel in this tree offers a first placement alone. A move, an export and an import are asked for through the door described under [Export and import from a window](#export-and-import-from-a-window), by a sheet that is built apart.* *Corrected again 2026-12-19, at the second land: Settings → Storage now offers **Move…**, **Export…** and, after a move, **Remove…** for the old copy, through those sheets and main's question; see below.*

*Corrected 2026-12-19:* the page was redrawn (DESIGN.md §8 "Settings → Storage"). Under Free up space: **Move…** (**Move your vault**), which opens the Move sheet, and after a move **Remove…** (**Remove your vault's old copy**), which asks main's native question; for an unbound profile **Choose location…** (**Choose a vault location**), main's placement wizard. Under All your data: **Export…** (**Export all your data**), which opens the Export sheet. The backup and private restore rows are gone with the sealed archive.

1. For placement or a move, choose the parent folder for a new `VibeField Vault` directory. Choose a local volume with room for the full copy and working space. A second directory on the original drive does not relieve disk pressure.
2. An export holds the vault and a copy of what you set up in the profile: settings, terminal settings, agent profiles, MCP servers, skills, spark folders and flow scripts. It names what it had to leave out, and what it carried as it is because VibeField couldn't check it. Sign-ins, saved keys, installed plugins and what you allowed them are never in it. Skills and spark folders go as they are, project settings such as `.claude/settings.json` included. It is a plain folder with no password and no key: whoever has the folder reads it. *Corrected 2026-12-19: this step described a backup as an encrypted `.vfbackup` archive with a separate `.vfkey` recovery key whose loss prevents recovery. Both are deleted.*
3. Close terminals and finish active agent runs. Confirm the pause for this user. Boards, sparks, History, app data and publishing are unavailable until it ends. The shell checks for activity again before stopping the pair. An unknown or changing session list blocks the operation.
4. Review the destination, estimated working space and available space. A fresh estimate is required if the selection or contents change, or the review expires. Cancelling here leaves the source untouched and restarts the services.
5. Confirm to begin copying and verifying. Keep both drives connected through the restart. Once a write starts there is no in-app cancel. *Corrected 2026-12-19: for a move this no longer holds. A window asks for a move by the ref of a drive, or of a folder chosen in main's own picker, and main runs it with no native question: the pause, the worker's review and the copy follow one another, with the step and its bytes in the status, and Cancel stops it until it switches. A drive that cannot hold a vault, a folder that already holds a `VibeField Vault`, and the drive the vault is on already with no folder of it chosen (a move there frees nothing) are refused before anything is paused. A move that is cancelled or fails before the switch leaves nothing on the drive it was going to. A quit stops a move as Cancel does until it switches, and waits for one that is switching. The Storage panel in this tree offers no Move button: the sheet that reviews a move before it is asked for is built apart. Corrected again at the second land: the panel's **Move…** opens that sheet.* Restart can reload the workspace, once the open board is saved. A verified move keeps the previous copy. Use the [retirement procedure](storage-vaults.md) only after checking the active vault.

## Export and import from a window

A window asks main for the drives (`drives`, or `choose-folder` for main's own folder picker), then for `export` by a drive's ref. Main resolves a folder picked in its own picker before it asks the worker of it, so one picked through a link (a synced folder's) is asked of by its own path, and one that is gone by then is refused with nothing asked. A list of the drives voids the refs of the list before it, and a folder chosen voids the folder chosen before it: each person holds one of each, and a sheet that keeps its list fresh holds no more. Main refuses a name that is taken before anything is paused, pauses this person's services, runs the worker's `export`, and keeps the result until the window dismisses it: the folder's name, its drive, its size, and what was left out. The folder is named `VibeField Vault, <day> <month>`. On this computer's own drive it goes to the home folder. `reveal` shows the last export in the file manager.

`choose-import` opens main's folder picker and runs the worker's `import-check`. It answers what the folder holds under a ref, or why it is refused. The size it answers is the room the copy takes on a drive by the worker's own figure, which is what `import` refuses a drive by: a window that compares it with a drive's free room says what main will say. Beside it, `folderBytes` is the folder's own size, the plain sum of its files that the worker already reported, which a window names the folder by (2026-12-19). `import` takes that ref and a drive's ref. Main refuses a drive that cannot hold a vault, a taken name and too little room before anything is asked. It then asks one native question, except of a person who has not finished setup by main's own roster, pauses, and runs the worker's `import`. The question says the folder becomes the vault only if the vault here holds nothing yet: the worker has not looked by then. The worker refuses with `not-empty` unless the vault holds nothing, whatever the window said. After setup a vault holds its first board, so an import from Settings is refused there in this build. Main keeps the import's result until the window dismisses it: the drive, the size, what its check counted in the new vault, the setup files that were already here and were kept, the setup files that could not be placed (`unplaced`, by name: each stays in the folder imported from; absent when every one was placed; the restart's prepare that finishes an unfinished placing adds what it could not place, each name once), what was left out and what went as it is unchecked. An import whose worker gave no answer (a commit that threw after the binding was renamed, a worker that died after it) is asked of again through the worker's `status`: where the binding names the vault the import was making, main ends it as imported, with no `imported` details, since it has none; otherwise the failure stands (2026-12-19). No path, confirmation or worker output crosses to the window.

Where the services an operation paused did not start again, what main keeps says so (a finished operation with `restarted` false; any other end as `failed` on `restart`, with what the operation itself had failed on beside it as `first`, its cause and file kept) until this person's fieldd starts: from a window's **Try again**, from the status line's, or from main's own recovery. From then on it says the operation's own end, so the window that main makes again for the new fieldd never says the services are down while they run (2026-12-19).

## Without the original drive

*Corrected 2026-12-19: this section was "Recover without the original drive". It said to choose **Restore privately** from Storage or on the offline startup screen, pick an archive and its key, and unpack a private copy that is never activated. The offline screen's button, the archive and the private copy are deleted.*

With the vault's drive away, this build offers one thing: reconnect the drive and **Reconnect**. *Corrected 2026-12-19, at the third land: the startup screen now says which drive is away and offers what fits the cause, **Reconnect** among them; none of its acts brings an export in.* It does not import an export while the drive is away. An import attaches the vault it replaces and proves that it holds nothing, and neither can be done to a vault that is not there. A person whose drive is gone for good has no way in this build to make an export their vault on the same profile.

If a check of a first placement fails, main's notice says which: an unfinished clear of spark history, a missing folder, a hard link, History, what your apps saved, or your published apps and pages. If a copy or restart fails, preserve both locations and any partial output. Check the active binding and the [offline instructions](storage-vaults.md) before retrying. A failed restart can follow a successful switch.

## Implementation boundaries

- The [bridge](../packages/contracts/src/shell.ts) carries an action name or status request and returns a fixed set of phases and outcomes. It accepts no path, key, account selector, confirmation token or arbitrary command. *Corrected 2026-12-19: a request can also name a drive, a folder or a moved vault's old copy by a ref that main minted, and an answer can hold the names of drives and folders, sizes, counts, and the names of the person's own files that were left out. No path crosses in either direction.* *Added 2026-12-19: the startup screen's own acts ride the same bridge under a list of their own (`VaultAwayAction`). They run while the vault cannot be opened, so [main](../packages/electron-shell/src/main/vault-away-acts.ts) pauses and restarts nothing: it keeps the person's services from starting while the worker reads and writes, and asks and answers in its own dialogs.*
- [Main](../packages/electron-shell/src/main/vault-maintenance.ts) owns the native pickers, user and window checks, review, and confirmation. Only the focused primary window can start an operation. An operation already in progress can be observed from a reopened panel.
- The [desktop adapter](../packages/electron-shell/src/main/vault-desktop.ts) uses the attached user’s coordinator. It holds service restarts separately from a quit or update, waits for the process exits and delegates the final lock and filesystem checks to [the worker](../packages/fieldd/src/vault/offline.ts).
- The estimate’s short-lived confirmation travels to the worker through the child environment. Raw child output and paths stay out of renderer responses.
