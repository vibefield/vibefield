import { defineConfig } from "vitest/config";
import fieldd from "./vitest.config";

// No field-native build or live History enrollment. The usage RPC test starts an
// in-process daemon with a mock native server. Keep the normal setup files,
// including the keychain and SSH guards, for every worker on every platform.
export default defineConfig({
  ...fieldd,
  test: {
    ...fieldd.test,
    fileParallelism: false,
    globalSetup: ["./test/vault-global-setup.ts"],
    include: [
      "test/vault-native.test.ts",
      "test/share.test.ts",
      "test/publish.test.ts",
      "test/made-app-service.test.ts",
      "test/vault-native-routes.test.ts",
      "test/vault-route-lease.test.ts",
      "test/rosettad-capacity.test.ts",
      "test/rosettad-storage.test.ts",
      "test/vault-storage.test.ts",
      "test/vault-homes.test.ts",
      "test/vault-boards.test.ts",
      "test/doc-storage.test.ts",
      "test/vault-sparks.test.ts",
      "test/vault-lifecycle.test.ts",
      "test/vault-orphan.test.ts",
      "test/vault-boot-fence.test.ts",
      "test/vault-quit.test.ts",
      "test/vault-install.test.ts",
      "test/vault-move-recovery.test.ts",
      "test/vault-privacy.test.ts",
      "test/vault-objects.test.ts",
      "test/vault-legacy-inventory.test.ts",
      "test/vault-migration.test.ts",
      "test/vault-publication-limits.test.ts",
      "test/vault-recovery.test.ts",
      "test/app-data-vault.test.ts",
      "test/app-data-store.test.ts",
      "test/app-data-door.test.ts",
      "test/app-data-library.test.ts",
      "test/storage-usage.test.ts",
    ],
  },
});
