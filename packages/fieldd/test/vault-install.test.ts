import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { Authority, authorityName, bindingName, requiredName } from "../src/vault/authority";
import { provisioningMarker } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import { acquireNativeLock } from "../src/vault/native";
import { Vault } from "../src/vault/storage";

const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});
function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-install-")));
  homes.push(home);
  const profile = join(home, "profile"),
    root = join(home, "root");
  mkdirSync(profile);
  return {
    home,
    root,
    profile,
    marker: join(profile, provisioningMarker),
    catalog: join(profile, bindingName),
    key: join(profile, authorityName),
  };
}
async function interrupt(name: string, stale = false) {
  const f = fixture();
  const save = metadata.persist;
  const probe = vi.spyOn(metadata, "persist").mockImplementation((file, data, create) => {
    if (file === join(f.profile, name)) throw new Error("injected installation interruption");
    save(file, data, create);
  });
  if (stale) writeFileSync(f.marker, randomUUID());
  const action = stale
    ? Vault.create(f.profile, f.root, [], async () => {})
    : initializeStorage(f.profile, f.root);
  await expect(action).rejects.toThrow(/injected/);
  probe.mockRestore();
  expect(() => Vault.attach(f.profile)).toThrow();
  return f;
}
it.each([requiredName, bindingName])(
  "recovers an authorized installation interrupted before %s and never reissues a lost binding",
  async (name) => {
    const { home, root, profile, catalog, key } = await interrupt(name);
    const guard = acquireNativeLock(root);
    try {
      await expect(Authority.resumeInstall(profile)).rejects.toThrow();
    } finally {
      guard.close();
    }
    expect(await Authority.resumeInstall(profile)).toEqual({ installed: true });
    expect(metadata.read(key).install).toBeUndefined();
    await expect(Authority.resumeInstall(profile)).rejects.toThrow();
    const vault = Vault.attach(profile)!;
    expect(vault.root).toBe(root);
    if (name === bindingName) await vault.moveOffline(join(home, "new"));
    vault.close();
    rmSync(catalog);
    await expect(Authority.resumeInstall(profile)).rejects.toThrow();
    expect(() => Vault.attach(profile)).toThrow(/missing/);
    expect(existsSync(catalog)).toBe(false);
  },
);
it.each(["source", "staged", "required", "intent"])(
  "rejects a changed %s during recovery",
  async (which) => {
    const { profile, key, catalog, root } = await interrupt(bindingName);
    if (which === "source") writeFileSync(join(profile, "changed"), "kept");
    if (which === "staged") writeFileSync(join(root, "datasets", "changed"), "kept");
    if (which === "required") writeFileSync(join(profile, requiredName), "{}");
    if (which === "intent") {
      const record = metadata.read(key);
      record.install.body.source = "changed";
      writeFileSync(key, JSON.stringify(record));
    }
    await expect(Authority.resumeInstall(profile)).rejects.toThrow();
    expect(existsSync(catalog)).toBe(false);
  },
);
it.each(["crash", "swapped", "committed"])(
  "removes only the exact stopped installer's guard (%s)",
  async (which) => {
    const f = which === "committed" ? fixture() : await interrupt(bindingName, true);
    const { marker, root, profile } = f;
    if (which === "committed") {
      writeFileSync(marker, randomUUID());
      await Vault.create(profile, root, [], async () => {});
    }
    await expect(Authority.resumeInstall(profile)).rejects.toThrow();
    expect(existsSync(marker)).toBe(true);
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("exited"), { code: "ESRCH" });
    });
    if (which === "swapped") {
      writeFileSync(marker, randomUUID());
      await expect(Authority.resumeInstall(profile)).rejects.toThrow();
      expect(existsSync(marker)).toBe(true);
    } else {
      await Authority.resumeInstall(profile);
      expect(existsSync(marker)).toBe(false);
      Vault.attach(profile)!.close();
    }
  },
);
