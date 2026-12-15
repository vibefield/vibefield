// Cross-repository smoke test for a built CLI, Files worker, verified Mille
// addon and Truffle's Go test binary. All payloads live under one temporary root.
import { strict as assert } from "node:assert";
import { execFileSync, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const [bundle, addon, sidecarTest] = process.argv.slice(2);
if (![bundle, addon, sidecarTest].every((path) => path && isAbsolute(path)))
  throw new Error(
    "Expected absolute paths to the bundle directory, Mille addon and Truffle test binary",
  );

const root = await mkdtemp(join(await realpath(tmpdir()), "vf-vault-smoke-"));
const profile = join(root, "profile");
const vault = join(root, "vault [备份]");
const source = join(root, "dist");
function cli(...args) {
  return JSON.parse(
    execFileSync(process.execPath, [join(bundle, "vault.cjs"), ...args], {
      encoding: "utf8",
      env: { ...process.env, VF_MILLE_BINDING: addon },
      timeout: 60000,
    }),
  );
}

function maintenance(plan, action, ...args) {
  function invoke(command, confirmation) {
    const env = { ...process.env, VF_VAULT_ACTIVE_PROFILE: profile, VF_MILLE_BINDING: addon };
    if (confirmation) env.VF_VAULT_CONFIRMATION = confirmation;
    return JSON.parse(
      execFileSync(process.execPath, [join(bundle, "bin.cjs"), "--vault", command, ...args], {
        env,
        timeout: 90000,
        encoding: "utf8",
      }),
    );
  }
  const reviewed = invoke(plan);
  assert.equal(reviewed.enoughSpace, true);
  assert.match(reviewed.confirmation, /^[a-f0-9]{76}$/u);
  return invoke(action, reviewed.confirmation);
}

async function publish(repository) {
  const worker = fork(join(bundle, "files-host.cjs"), [], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const stopped = once(worker, "exit");
  const timeout = setTimeout(() => worker.kill(), 60000);
  try {
    async function send(msg) {
      const pending = once(worker, "message");
      worker.send(msg);
      const [reply] = await Promise.race([
        pending,
        stopped.then(() => {
          throw Error("Files worker exited before replying");
        }),
      ]);
      if (reply.t === "fatal" || reply.ok === false) throw Error(JSON.stringify(reply));
      return reply;
    }
    const ready = await send({ t: "init", milleNative: addon });
    assert.equal(ready.t, "ready");
    const args = {
      root: join(repository.root, "releases"),
      source,
      vaultRoot: vault,
      artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      repository,
    };
    const { value } = await send({ t: "req", id: 1, op: "keepVersion", args });
    assert.equal(value.ok, true);
    assert.equal(value.existed, false);
    const again = await send({ t: "req", id: 2, op: "keepVersion", args });
    assert.equal(again.value.existed, true);
    assert.equal(again.value.digest, value.digest);
    return value;
  } finally {
    if (worker.connected) worker.send({ t: "shutdown" });
    try {
      await stopped;
    } finally {
      clearTimeout(timeout);
    }
  }
}

try {
  await mkdir(profile);
  await mkdir(source);
  const html =
    "<!doctype html><html><title>Compressed</title>" +
    "<p>compressed static content</p>".repeat(12000) +
    "</html>";
  await writeFile(join(source, "index.html"), html);
  await writeFile(join(source, "tiny.txt"), "tiny");
  assert.equal(cli("inventory", profile).totals.files, 0);
  cli("init-indexed", profile, vault, addon);
  assert.equal(cli("plan-gc", profile, addon).audit.registryPresent, false);
  assert.throws(() => cli("gc", profile, addon), /publication registry is required/);
  const id = cli("status", profile).datasets.find((x) => x.kind === "publications").id;
  const value = await publish({
    root: join(vault, "datasets", id, "data"),
    device: "vf-publish-" + id,
  });
  // Direct worker requests do not go through PublishService. A completed
  // view without a committed private record must be protected and reported.
  assert.equal(cli("plan-gc", profile, addon).audit.unregistered.length, 1);
  assert.throws(() => cli("gc", profile, addon), /Unregistered releases/);
  const registry = join(profile, "registries");
  await mkdir(registry);
  const app = {
    artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    title: "Smoke",
    origin: { by: "person", profiles: [] },
    current: 1,
    next: 2,
    network: [],
    createdAt: 1,
    updatedAt: 1,
    versions: [
      {
        version: 1,
        digest: value.digest,
        staticIndexSha256: value.staticIndexSha256,
        files: value.files,
        bytes: value.bytes,
        publishedAt: 1,
        by: "person",
      },
    ],
  };
  await writeFile(
    join(registry, "field.published-apps.v1.json"),
    JSON.stringify({ v: 1, apps: [app] }),
  );
  const moved = join(root, "moved");
  assert.equal(maintenance("plan-move", "move", profile, moved).previousRetained, vault);
  assert.equal(cli("status", profile).root, moved);
  const folder = join(moved, relative(vault, value.folder));
  const index = await readFile(join(folder, ".vf-index.json"));
  assert.equal(createHash("sha256").update(index).digest("hex"), value.staticIndexSha256);
  const entry = JSON.parse(index).files.find((x) => x.path === "index.html");
  assert.equal(entry.encoding, "br");
  assert.equal(
    brotliDecompressSync(
      await readFile(join(folder, ".vf-objects", entry.storedSha256)),
    ).toString(),
    html,
  );
  const key = join(root, "recovery [备份].key");
  const archive = join(root, "snapshot.vfbackup");
  const recovered = join(root, "recovered");
  const snapshot = maintenance("plan-backup", "backup", profile, archive, key);
  assert.equal(cli("verify", archive, key).snapshot, snapshot.snapshot);
  assert.equal(maintenance("verify", "restore", archive, key, recovered).private, true);
  assert.equal(
    cli("review-recovery", archive, key, recovered, profile).sourceState,
    "matches-local-content",
  );
  const recoveredFolder = join(recovered, "vault", relative(moved, folder));
  assert.deepEqual(await readFile(join(recoveredFolder, ".vf-index.json")), index);
  const plan = cli("plan-gc", profile, addon);
  assert.deepEqual(plan.audit, { registryPresent: true, registered: 1, unregistered: [] });
  assert.equal(plan.retained, 2);
  assert.deepEqual(cli("gc", profile, addon).removed, []);
  const result = execFileSync(
    sidecarTest,
    ["-test.run", "^TestStaticIndexPublisherFixture$", "-test.v"],
    {
      env: { ...process.env, VF_STATIC_FIXTURE: recoveredFolder },
      encoding: "utf8",
      timeout: 60000,
    },
  );
  assert.match(result, /--- PASS: TestStaticIndexPublisherFixture /);
  // A copied view can have the correct bytes even after its GC pin is lost.
  const object = join(folder, ".vf-objects", entry.storedSha256);
  await rm(object);
  await copyFile(join(value.folder, ".vf-objects", entry.storedSha256), object);
  assert.throws(() => cli("gc", profile, addon), /lost its object link/);
  process.stdout.write(
    JSON.stringify({
      raw: entry.rawSize,
      stored: entry.storedSize,
      index: value.staticIndexSha256,
      plan,
      https: "passed",
    }) + "\n",
  );
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
