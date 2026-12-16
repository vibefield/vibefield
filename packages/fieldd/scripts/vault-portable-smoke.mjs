// Exercise packaged lookup (including the native storage addon) without mesh,
// enrolled History or a development Mille build. Never use a real profile.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LoroDoc } from "loro-crdt";

const cli = join(import.meta.dirname, "../dist/vault.cjs");
const run = (...args) =>
  JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 60000 }));
// The native call expands Windows 8.3 names just like the asynchronous
// realpath used to reject links and aliases in the migration worker.
const home = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-portable-"));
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
  // What a backup carries from the profile, through the bundle: each copy needs a library the CLI brings along.
  const keep = (name, body) => {
    mkdirSync(dirname(join(profile, name)), { recursive: true });
    writeFileSync(join(profile, name), typeof body === "string" ? body : JSON.stringify(body));
  };
  const settings = new LoroDoc();
  settings.getMap("settings.app").set("desktop.sounds", false);
  settings.getMap("settings.app").set("plugins.community", true);
  settings.commit();
  keep("fieldd/settings/doc.loro", "");
  writeFileSync(join(profile, "fieldd/settings/doc.loro"), settings.export({ mode: "snapshot" }));
  const createdAt = "2026-12-16T00:00:00.000Z";
  keep("agents/profiles.json", {
    version: 2,
    sets: [{ id: "work", kind: "managed", label: "Work", directory: profile, createdAt }],
    profiles: [],
  });
  const definition = { transport: "stdio", command: "npx", args: ["notes-mcp"] };
  keep("agents/extensions/work.json", {
    version: 1,
    servers: { notes: { definition, keptAt: createdAt } },
    values: ["NOTES_KEY"],
    given: {},
  });
  keep("sparks/robin/CLAUDE.md", "# Robin\n");
  keep("sparks/robin/备忘.md", "notes");
  run("recovery-key", key);
  const snapshot = run("backup", profile, archive, key).snapshot;
  assert.ok(snapshot);
  assert.equal(run("verify", archive, key).snapshot, snapshot);
  const recovered = run("restore", archive, key, restored);
  assert.equal(recovered.private, true);
  assert.equal(recovered.snapshot, snapshot);
  assert.equal(run("status", join(restored, "profile")).root, join(restored, "vault"));
  const user = (name) => readFileSync(join(restored, "profile", name));
  const copy = new LoroDoc();
  copy.import(user("fieldd/settings/doc.loro"));
  assert.deepEqual(copy.toJSON(), { "settings.app": { "desktop.sounds": false } });
  assert.deepEqual(JSON.parse(user("agents/profiles.json")).sets, [
    { id: "work", kind: "managed", label: "Work", createdAt },
  ]);
  const servers = JSON.parse(user("agents/extensions/work.json"));
  assert.deepEqual(servers.servers.notes.definition, definition);
  assert.deepEqual(servers.values, []);
  assert.equal(user("sparks/robin/备忘.md").toString(), "notes");
  const reviewed = run("review-recovery", archive, key, restored, profile);
  assert.equal(reviewed.sourceState, "matches-local-content");
  assert.equal(reviewed.activationAllowed, false);
  const second = join(home, "reference.vfbackup");
  const reference = join(home, "reference");
  run("backup", profile, second, key);
  run("restore", second, key, reference);
  const peer = run("review-peer-recovery", archive, key, restored, second, key, reference);
  assert.equal(peer.comparison.kind, "same-vault-backup");
  assert.equal(peer.activationAllowed, false);
  const missing = join(home, "private-key-must-not-leak.key");
  for (const args of [
    ["review-recovery", archive, missing, restored],
    ["review-peer-recovery", archive, key, restored, second, missing, reference],
  ]) {
    assert.throws(
      () => execFileSync(process.execPath, [cli, ...args], { stdio: "pipe", timeout: 60000 }),
      (error) =>
        error.status === 1 &&
        !error.stdout.length &&
        error.stderr.toString().trim() ===
          "Private vault operation failed. Check the inputs and storage access.",
    );
  }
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
