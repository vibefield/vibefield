// macOS integration fixture. Only launch the supplied development binaries.
// No installed profile, mesh enrollment, signing keys or inherited daemon env.
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { LOG_STREAMS } from "@vibefield/contracts/registries";

const [bin, addon] = process.argv.slice(2);
if (process.platform !== "darwin" || !bin || !addon || !isAbsolute(bin) || !isAbsolute(addon))
  throw new Error("Expected a macOS bundle directory and its Mille addon as absolute paths");
for (const name of ["bin.cjs", "vault.cjs", "field-native", "truffle-sidecar", "rosettad"])
  assert(existsSync(join(bin, name)), "Missing local companion " + name);

const root = mkdtempSync(join(realpathSync(tmpdir()), "vf-boot-"));
const profile = join(root, "profile");
const cwd = join(root, "work");
const env = {
  HOME: join(root, "home"),
  TMPDIR: join(root, "tmp"),
  PATH: "/usr/bin:/bin",
  FIELDD_USER_ROOT: profile,
  FIELDD_USER_ID: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  FIELDD_ROSETTAD_BIN: join(bin, "rosettad"),
  FIELDD_ROSETTAD_HOME: join(root, "home"),
  FIELDD_DATA_PORT: "0",
  FIELDD_CONTROL_PORT: "0",
  FIELDD_ALLOW_LOG_DIR_OVERRIDE: "1",
  FIELD_LOG_DIR: join(root, "logs"),
  FIELDD_AGENT_SEARCH_PATH: join(root, "home"),
  FIELDD_AGENT_BREW_PREFIXES: "",
};
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [join(bin, "vault.cjs"), ...args], {
      cwd,
      env: { ...env, VF_MILLE_BINDING: addon },
      encoding: "utf8",
      timeout: 120000,
    }),
  );
const live = (p) => p.exitCode === null && p.signalCode === null;
async function stop(p, ended) {
  if (live(p)) p.kill("SIGTERM");
  const timer = setTimeout(() => {
    if (live(p)) p.kill("SIGKILL");
  }, 30000);
  try {
    return await ended;
  } finally {
    clearTimeout(timer);
  }
}
function historyBoots() {
  const log = join(env.FIELD_LOG_DIR, `${LOG_STREAMS.SYSTEM_FIELDD}.ndjson`);
  if (!existsSync(log)) return 0;
  const starts = new Set();
  for (const line of readFileSync(log, "utf8").split("\n").slice(0, -1)) {
    const row = JSON.parse(line);
    if (row.event === "fieldd.rosettad.state" && row.attrs?.phase === "ready")
      starts.add(row.bootId);
  }
  return starts.size;
}
async function boot(name) {
  const initial = historyBoots();
  const native = spawn(join(bin, "field-native"), [], {
    cwd,
    env: {
      ...env,
      FIELD_NATIVE_DATA_DIR: profile,
      FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
      FIELD_NATIVE_MESH: "0",
      FIELD_NATIVE_SIDECAR_PATH: join(bin, "truffle-sidecar"),
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const ended = once(native, "exit");
  try {
    await wait(600);
    assert(live(native), "native boot failed");
    const daemon = spawn(process.execPath, [join(bin, "bin.cjs")], {
      cwd,
      env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    const stopped = once(daemon, "exit");
    let text = "";
    daemon.stdout.on("data", (chunk) => {
      text = (text + chunk.toString()).slice(-65536);
    });
    const ready = () => text.includes('"ready":true') && historyBoots() > initial;
    try {
      const deadline = Date.now() + 90000;
      while (live(daemon) && !ready() && Date.now() < deadline) await wait(200);
      assert(live(daemon) && live(native) && ready(), "Expected a new fieldd and History writer");
      assert(existsSync(join(root, name, "LOCK")));
    } finally {
      const [code] = await stop(daemon, stopped);
      assert.equal(code, 0, "fieldd shutdown failed");
    }
  } finally {
    await stop(native, ended);
  }
  assert(!existsSync(join(root, name, "LOCK")));
  const status = cli("status", profile);
  assert.equal(status.root, join(root, name));
  assert.deepEqual(status.datasets.map((x) => x.kind).sort(), [
    "app-data",
    "history",
    "publications",
  ]);
}
try {
  for (const path of [profile, env.HOME, env.TMPDIR, cwd, env.FIELD_LOG_DIR]) mkdirSync(path);
  const vault = join(root, "vault"),
    moved = join(root, "moved");
  cli("init-indexed", profile, vault, addon);
  await boot("vault");
  assert(cli("plan-move", profile, moved).enoughSpace);
  const { operation } = cli("move", profile, moved);
  assert.equal(cli("plan-retire", profile, operation).source, vault);
  await boot("moved");

  // Simulate a missing volume while stopped. This does not model a hot unplug.
  const sentinel = join(cwd, "native-sentinel");
  writeFileSync(sentinel, '#!/bin/sh\ntouch "$HOME/launched"\n', { mode: 0o700 });
  renameSync(moved, join(root, "offline"));
  try {
    assert.throws(
      () =>
        execFileSync(process.execPath, [join(bin, "bin.cjs")], {
          cwd,
          env: { ...env, FIELDD_NATIVE_BIN: sentinel },
          stdio: "pipe",
          timeout: 60000,
        }),
      (error) => error.status === 1 && error.stderr?.toString().includes("ENOENT"),
    );
    assert(!existsSync(join(env.HOME, "launched")));
  } finally {
    renameSync(join(root, "offline"), moved);
  }

  const key = join(root, "user.key"),
    out = join(root, "vault.vfbackup"),
    fresh = join(root, "replacement");
  cli("recovery-key", key);
  const snapshot = cli("backup", profile, out, key);
  assert.equal(cli("verify", out, key).snapshot, snapshot.snapshot);
  assert.equal(cli("restore", out, key, fresh).private, true);
  assert.equal(cli("status", join(fresh, "profile")).datasets.length, 3);
  console.log(
    JSON.stringify({ boots: 2, missingVolumeRefused: true, privateRecovery: true, datasets: 3 }),
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
