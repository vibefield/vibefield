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
  const folder = join(home, "export [备份]");
  // the person who imports it: a profile of their own, whose vault holds nothing
  const other = join(home, "other");
  const imported = join(home, "imported");
  mkdirSync(profile);
  assert.equal(run("inventory", profile).totals.files, 0);
  assert.equal(run("init", profile, location).created, true);
  assert.equal(run("move", profile, moved).previousRetained, location);
  assert.equal(run("status", profile).root, moved);
  // What an export carries from the profile, through the bundle: each copy needs a library the CLI brings along.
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
  const made = run("export", profile, folder);
  assert.equal(made.exported, true);
  assert.equal(made.counts.sparkFolders, 1);
  const manifest = JSON.parse(readFileSync(join(folder, "vibefield-export.json"), "utf8"));
  assert.equal(manifest.format, "vibefield-export");
  assert.equal(readFileSync(join(folder, "profile/sparks/robin/备忘.md"), "utf8"), "notes");
  mkdirSync(other);
  assert.equal(run("init", other, join(home, "empty")).created, true);
  assert.equal(run("import-check", other, folder).bytes, made.bytes);
  const brought = run("import", other, folder, imported);
  assert.equal(brought.imported, true);
  assert.equal(brought.oldCopy, false);
  assert.equal(run("status", other).root, imported);
  const user = (name) => readFileSync(join(other, name));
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
  // A command that reads a person's own files fails in one fixed sentence, with at most one fixed word after it, and
  // says nothing of what it read or where.
  for (const [args, reason] of [
    [["import-check", other, join(home, "no-export-here")], "\nReason: not-an-export"],
    [["import", other, folder, imported], ""],
  ]) {
    assert.throws(
      () => execFileSync(process.execPath, [cli, ...args], { stdio: "pipe", timeout: 60000 }),
      (error) =>
        error.status === 1 &&
        !error.stdout.length &&
        error.stderr.toString().trim() ===
          "Private vault operation failed. Check the inputs and storage access." + reason,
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
  console.log("Vault CLI verified move, export and import.");
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
