// Run the exact desktop worker in separate processes with disposable roots.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const bundle = join(process.argv[2] ?? join(import.meta.dirname, "../dist"), "bin.cjs");
const home = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-维护-"));
const call = (token, fail, ...args) => {
  const env = { ...process.env };
  delete env.VF_VAULT_CONFIRMATION;
  env.VF_VAULT_ACTIVE_PROFILE = args[0] === "prepare" ? args[1] : join(home, "profile");
  if (token) env.VF_VAULT_CONFIRMATION = token;
  const result = spawnSync(process.execPath, [bundle, "--vault", ...args], {
    encoding: "utf8",
    timeout: 120000,
    env,
  });
  assert.ifError(result.error);
  assert.equal(result.status, fail ? 1 : 0, args[0] + " " + result.stderr);
  if (fail) {
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes("Vault operation failed"));
    assert.ok(!result.stderr.includes(home));
    return;
  }
  return JSON.parse(result.stdout);
};
function review(...args) {
  const plan = call(undefined, false, ...args);
  assert.equal(plan.enoughSpace, true);
  assert.match(plan.confirmation, /^[a-f0-9]{76}$/u);
  return plan.confirmation;
}
try {
  assert.deepEqual(call(undefined, false, "capabilities"), {
    version: 1,
    maintenance: true,
    prepare: true,
    format: "vf-vault-prepare/1",
  });
  // The portable smoke omits linked companions. The matched desktop runs
  // the automatic worker twice, using its real profile layout and roster.
  if (process.env.VF_MILLE_BINDING && process.env.FIELDD_ROSETTAD_BIN) {
    const profile = join(home, "users", "1");
    const dest = join(home, "vaults", "1");
    mkdirSync(profile, { recursive: true });
    const user = {
      fuid: 1,
      userId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      name: "Fixture",
      resident: true,
      onboarded: false,
      createdAt: new Date().toISOString(),
    };
    writeFileSync(
      join(home, "users.json"),
      JSON.stringify({ version: 1, nextFuid: 2, lastAttached: user.userId, users: [user] }),
    );
    for (const created of [true, false]) {
      assert.deepEqual(call(undefined, false, "prepare", profile, dest), {
        prepared: true,
        created,
        indexed: true,
        files: 0,
        bytes: 0,
        writer: "clear",
      });
    }
    assert.ok(existsSync(join(dest, "vault.json")));
  }
  const profile = join(home, "profile");
  const folder = join(home, "fresh");
  const root = join(folder, "vault");
  const moved = join(home, "moved");
  const exported = join(home, "export");
  const imported = join(home, "imported");
  mkdirSync(profile);
  mkdirSync(folder);
  call(undefined, true, "init", profile, root);
  call(undefined, true, "migrate", profile, root);
  const original = review("plan-migration", profile, root);
  renameSync(folder, folder + ".old");
  mkdirSync(folder);
  call(original, true, "migrate", profile, root);
  assert.ok(!existsSync(root));
  call(review("plan-migration", profile, root), false, "migrate", profile, root);
  const move = review("plan-move", profile, moved);
  call(move, true, "move", profile, moved + ".other");
  const { previousRetained, operation } = call(move, false, "move", profile, moved);
  assert.equal(previousRetained, root);
  // the old copy goes by the confirmation of its own preview, and by no other
  assert.equal(call(undefined, false, "old-copies", profile).copies[0].operation, operation);
  const retire = call(undefined, false, "plan-retire", profile, operation);
  assert.match(retire.confirmation, /^[a-f0-9]{76}$/u);
  call(undefined, true, "retire", profile, operation);
  call(move, true, "retire", profile, operation);
  assert.ok(existsSync(root));
  assert.equal(call(retire.confirmation, false, "retire", profile, operation).removed, true);
  assert.ok(!existsSync(root));
  // an export is one run and asks for no confirmation; a name that is taken is refused
  const made = call(undefined, false, "export", profile, exported);
  assert.equal(made.exported, true);
  assert.ok(existsSync(join(exported, "vibefield-export.json")));
  call(undefined, true, "export", profile, exported);
  // an import reads the folder first, then replaces only a vault that holds nothing, at a place that is free
  assert.equal(call(undefined, false, "import-check", profile, exported).bytes, made.bytes);
  call(undefined, true, "import-check", profile, join(home, "nothing here"));
  call(undefined, true, "import", profile, exported, moved);
  const result = call(undefined, false, "import", profile, exported, imported);
  assert.equal(result.imported, true);
  assert.equal(result.oldCopy, false);
  assert.ok(existsSync(join(imported, "vault.json")) && !existsSync(moved));
  assert.ok(existsSync(join(exported, "vibefield-export.json")));
  console.log(
    "Verified desktop migration, move, old-copy removal, export, import and stale preview refusal.",
  );
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
