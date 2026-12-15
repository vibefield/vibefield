# Desktop vault preview

Use this preview only with a disposable local profile. It changes the profile’s durable storage binding. Opening that profile in an older build can cause writes to the wrong location. The packaged desktop keeps these controls hidden.

## Enable the preview in a development build

Build and stage the matching companions described in [Local storage vaults](storage-vaults.md). Use one private stage directory. Include the complete daemon bundle, `files-host.cjs`, `loro_wasm_bg.wasm`, `vf_record_acl.node`, the platform’s `mille.<triple>.node`, `field-native`, `rosettad` and `truffle-sidecar`. Executables on Windows use the `.exe` suffix.

Use a stage with the tested `vault-tools.v1.json` marker containing `{"version":1}`. The marker signals that the bundled entry point recognizes `--vault`. Never add it to an old stage. An older entry point can interpret an unknown argument as a normal service launch. The marker is an opt-in for local development and conveys no signature or trust.

Launch the development shell with its own isolated Electron user-data directory. Keep the disposable profile under that directory so Chromium can persist test sessions. Set the following environment variables for this launch only.

| Variable | Value |
| --- | --- |
| `FIELDD_DATA_DIR` | Absolute path to a fresh test data root |
| `FIELDD_BIN` | Absolute path to the staged `bin.cjs` |
| `FIELDD_NATIVE_BIN` | Absolute path to the staged `field-native` executable |
| `FIELDD_ROSETTAD_BIN` | Absolute path to the staged `rosettad` executable |
| `FIELD_NATIVE_SIDECAR_PATH` | Absolute path to the staged `truffle-sidecar` executable |

The shell checks these paths together before enabling the preview. It rechecks on every invocation and probes the worker’s capabilities before showing any picker. If a tool is missing, keep the stage intact for diagnosis and rebuild it as a set.

## Use Settings → Storage

**Choose location** appears for an unbound profile. **Move vault** and **Back up** appear after a vault is attached. **Restore privately** can run without an active vault.

1. For placement or a move, choose the parent folder for a new `VibeField Vault` directory. Choose a local volume with room for the full copy and working space. A second directory on the original drive does not relieve disk pressure.
2. For a backup, choose the folder for the encrypted `.vfbackup` archive and a separate, private folder for a new `.vfkey` recovery key. Keep both outside the profile and vault. Store the key independently from the archive. Losing the key prevents recovery.
3. Close terminals and finish active agent runs. Confirm the pause for this user. History, app data and publishing can be temporarily unavailable. The shell checks for activity again before stopping the pair. An unknown or changing session list blocks the operation.
4. Review the destination, estimated working space and available space. A fresh estimate is required if the selection or contents change, or the review expires. Cancelling here leaves the source untouched and restarts the services.
5. Confirm to begin copying and verifying. Keep both drives connected through the restart. Once a write starts there is no in-app cancel. Restart can reload the workspace. A verified move keeps the previous copy. Use the [retirement procedure](storage-vaults.md) only after checking the active vault and backup.

## Recover without the original drive

Choose **Restore privately** from Storage or **Restore privately (preview)** on the offline startup screen. Select the archive, the matching key and a destination outside the active profile. The worker verifies the backup and estimates recovery space before asking for confirmation. It unpacks a new private copy in a timestamped folder. It does not activate the copy, sign in to accounts, publish content or replace the original binding. Reconnect the original drive to resume the existing workspace.

If a check fails, verify the selected files, key and available space. If a copy or restart fails, preserve both locations and any partial output. Check the active binding and [offline recovery instructions](storage-vaults.md) before retrying. A failed restart can follow a successful switch.

## Implementation boundaries

- The [bridge](../packages/contracts/src/shell.ts) carries an action name or status request and returns a fixed set of phases and outcomes. It accepts no path, key, account selector, confirmation token or arbitrary command.
- [Main](../packages/electron-shell/src/main/vault-maintenance.ts) owns the native pickers, user and window checks, review, and confirmation. Only the focused primary window can start an operation. An operation already in progress can be observed from a reopened panel.
- The [desktop adapter](../packages/electron-shell/src/main/vault-desktop.ts) uses the attached user’s coordinator. It holds service restarts separately from a quit or update, waits for the process exits and delegates the final lock and filesystem checks to [the worker](../packages/fieldd/src/vault/offline.ts).
- The estimate’s short-lived confirmation travels to the worker through the child environment. A private restore also passes the active profile for overlap checks. Raw child output, recovery paths and key material stay out of renderer responses.
