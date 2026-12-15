// Exercise packaged lookup (including the native storage addon) without mesh,
// enrolled History or a development Mille build. Never use a real profile.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(import.meta.dirname, "../dist/vault.cjs");
const run = (...args) =>
  JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 60000 }));
const home = mkdtempSync(join(realpathSync(tmpdir()), "vf-portable-"));
try {
  const profile = join(home, "profile");
  const location = join(home, "vault [备份]");
  const moved = join(home, "moved");
  const archive = join(home, "test.vfbackup");
  const key = join(home, "recovery [备份].key");
  const restored = join(home, "restored");
  mkdirSync(profile);
  assert.equal(run("inventory", profile).totals.files, 0);
  assert.equal(run("init", profile, location).created, true);
  assert.equal(run("move", profile, moved).previousRetained, location);
  assert.equal(run("status", profile).root, moved);
  run("recovery-key", key);
  const snapshot = run("backup", profile, archive, key).snapshot;
  assert.ok(snapshot);
  assert.equal(run("verify", archive, key).snapshot, snapshot);
  const recovered = run("restore", archive, key, restored);
  assert.equal(recovered.private, true);
  assert.equal(recovered.snapshot, snapshot);
  assert.equal(run("status", join(restored, "profile")).root, join(restored, "vault"));
  const reviewed = run("review-recovery", archive, key, restored, profile);
  assert.equal(reviewed.sourceState, "matches-local-content");
  assert.equal(reviewed.activationAllowed, false);
  mkdirSync(join(profile, "fieldd"), { recursive: true });
  const link = join(profile, "fieldd", "link.json");
  const login = (value) => writeFileSync(link, JSON.stringify({ login: value }));
  const refuses = (token) =>
    assert.throws(
      () =>
        execFileSync(process.execPath, [cli, "confirm-publisher", profile, token], {
          stdio: "pipe",
          timeout: 60000,
        }),
      { status: 1 },
    );
  login("first@example.com");
  const pending = run("plan-publisher", profile);
  assert.equal(pending.login, "first@example.com");
  login("second@example.com");
  refuses(pending.confirmation);
  assert.equal(
    run("confirm-publisher", profile, run("plan-publisher", profile).confirmation).confirmed,
    true,
  );
  login("first@example.com");
  refuses(run("plan-publisher", profile).confirmation);
  console.log("Vault CLI verified move, encrypted backup and private restore.");
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
