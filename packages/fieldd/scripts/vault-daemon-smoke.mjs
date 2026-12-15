// Local integration fixture. Only launch the supplied development binaries.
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
import { FIELDD_VAULT_EXIT } from "@vibefield/contracts";
import { LAYOUT, LOG_STREAMS } from "@vibefield/contracts/registries";
import { FielddClient } from "@vibefield/fieldd-client";

import {
  aliasParentEnv,
  makeRunAliasParent,
  removeRunAliasParent,
} from "../../../scripts/run-alias-parent.mjs";

const [bin, addon] = process.argv.slice(2);
const windows = process.platform === "win32";
const executable = (name) => (windows ? name + ".exe" : name);
if (!bin || !addon || !isAbsolute(bin) || !isAbsolute(addon))
  throw new Error("Expected a bundle directory and its Mille addon as absolute paths");
for (const name of [
  "bin.cjs",
  "vault.cjs",
  ...["field-native", "truffle-sidecar", "rosettad"].map(executable),
  "vf_record_acl.node",
])
  assert(existsSync(join(bin, name)), "Missing local companion " + name);

const root = mkdtempSync(join(realpathSync(tmpdir()), "vf-boot-"));
const profile = join(root, "profile");
const cwd = join(root, "work");
const aliasParent = makeRunAliasParent();
const env = {
  ...aliasParentEnv(aliasParent),
  HOME: join(root, "home"),
  TMPDIR: join(root, "tmp"),
  PATH: "/usr/bin:/bin",
  FIELDD_USER_ROOT: profile,
  FIELDD_USER_ID: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  FIELDD_ROSETTAD_BIN: join(bin, executable("rosettad")),
  FIELDD_ROSETTAD_HOME: join(root, "home"),
  FIELDD_DATA_PORT: "0",
  FIELDD_CONTROL_PORT: "0",
  FIELDD_ALLOW_LOG_DIR_OVERRIDE: "1",
  FIELD_LOG_DIR: join(root, "logs"),
  FIELDD_AGENT_SEARCH_PATH: join(root, "home"),
  FIELDD_AGENT_BREW_PREFIXES: "",
};
if (windows) {
  const system = process.env.SystemRoot ?? "C:\\Windows";
  Object.assign(env, {
    USERPROFILE: env.HOME,
    LOCALAPPDATA: join(env.HOME, "Local"),
    APPDATA: join(env.HOME, "Roaming"),
    TEMP: env.TMPDIR,
    TMP: env.TMPDIR,
    SystemRoot: system,
    WINDIR: system,
    PATH: join(system, "System32"),
    ComSpec: join(system, "System32", "cmd.exe"),
  });
}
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
async function stop(p, ended, port) {
  // TerminateProcess cannot flush a writer. Ask this fixture's own daemon for
  // its normal shutdown over the same authenticated channel the shell uses.
  if (live(p) && port !== undefined) {
    const client = new FielddClient({
      clientKind: "shell-main",
      url: "ws://127.0.0.1:" + port,
      token: readFileSync(join(profile, ...LAYOUT.SHELL_TOKEN), "utf8").trim(),
    });
    try {
      const answer = await client.request("system.shutdown", {}, { timeoutMs: 15000 });
      assert.equal(answer.stopping, true);
    } catch (error) {
      if (live(p)) p.kill("SIGKILL");
      await ended;
      throw error;
    } finally {
      client.close();
    }
  } else if (live(p)) p.kill("SIGTERM");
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
const sentinel = join(cwd, executable("native-sentinel"));
// A missing sentinel also fails to spawn on Windows. Require the specific
// storage refusal and a redacted diagnostic before any native launch.
function expectPaused(userRoot, state) {
  const before = historyBoots();
  assert.throws(
    () =>
      execFileSync(process.execPath, [join(bin, "bin.cjs")], {
        cwd,
        env: { ...env, FIELDD_USER_ROOT: userRoot, FIELDD_NATIVE_BIN: sentinel },
        stdio: "pipe",
        timeout: 60000,
      }),
    (error) => {
      const line = error.stderr?.toString() ?? "";
      return (
        error.status === FIELDD_VAULT_EXIT[state] &&
        line.includes(`fieldd: startup paused (${state})`) &&
        !line.includes(root) &&
        !line.includes("ENOENT") &&
        !error.stdout?.toString().includes('"ready":true')
      );
    },
  );
  assert.equal(historyBoots(), before);
  assert(!existsSync(join(env.HOME, "launched")));
}

async function boot(name, interrupt = false) {
  const initial = historyBoots();
  const native = spawn(join(bin, executable("field-native")), [], {
    cwd,
    env: {
      ...env,
      FIELD_NATIVE_DATA_DIR: profile,
      FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
      FIELD_NATIVE_MESH: "0",
      FIELD_NATIVE_SIDECAR_PATH: join(bin, executable("truffle-sidecar")),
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
      if (interrupt) {
        const header = join(root, name, "vault.json");
        const saved = join(root, "withheld-header");
        renameSync(header, saved);
        try {
          const limit = Date.now() + 60000;
          while (live(daemon) && Date.now() < limit) await wait(100);
          assert(!live(daemon), "live vault loss must drain fieldd");
          const [code] = await stopped;
          assert.equal(code, FIELDD_VAULT_EXIT["vault-offline"], "unexpected vault exit");
          assert(!existsSync(header), "a lost header must never be manufactured");
        } finally {
          renameSync(saved, header);
        }
      }
      if (name === "vault") {
        expectPaused(profile, "vault-busy");
        assert(live(daemon) && live(native), "another start must not stop the active vault");
      }
    } finally {
      const line = text.split("\n").find((row) => row.startsWith('{"ready":true,'));
      if (!interrupt || live(daemon)) {
        const [code] = await stop(daemon, stopped, line ? JSON.parse(line).port : undefined);
        assert.equal(code, 0, "fieldd shutdown failed");
      }
    }
  } finally {
    await stop(native, ended);
  }
  if (!interrupt) assert(!existsSync(join(root, name, "LOCK")));
  else cli("reconcile-capacity", profile);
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
  if (windows) for (const path of [env.APPDATA, env.LOCALAPPDATA]) mkdirSync(path);
  if (!windows) writeFileSync(sentinel, '#!/bin/sh\ntouch "$HOME/launched"\n', { mode: 0o700 });
  const vault = join(root, "vault"),
    moved = join(root, "moved");
  cli("init-indexed", profile, vault, addon);
  await boot("vault");
  assert(cli("plan-move", profile, moved).enoughSpace);
  const { operation } = cli("move", profile, moved);
  assert.equal(cli("plan-retire", profile, operation).source, vault);
  await boot("moved");

  // Simulate a missing volume while stopped. This does not model a hot unplug.
  renameSync(moved, join(root, "offline"));
  try {
    expectPaused(profile, "vault-offline");
    assert(!existsSync(moved), "a disconnected vault must never be recreated");
  } finally {
    renameSync(join(root, "offline"), moved);
  }
  await boot("moved", true);
  await boot("moved");

  const key = join(root, "user.key"),
    out = join(root, "vault.vfbackup"),
    fresh = join(root, "replacement");
  cli("recovery-key", key);
  const snapshot = cli("backup", profile, out, key);
  assert.equal(cli("verify", out, key).snapshot, snapshot.snapshot);
  assert.equal(cli("restore", out, key, fresh).private, true);
  expectPaused(join(fresh, "profile"), "vault-private");
  assert.equal(cli("status", join(fresh, "profile")).datasets.length, 3);
  console.log(
    JSON.stringify({
      boots: 4,
      liveHeaderLoss: true,
      concurrentWriterRefused: true,
      missingVolumeRefused: true,
      reconnected: true,
      privateRecovery: true,
      datasets: 3,
    }),
  );
} finally {
  const left = removeRunAliasParent(aliasParent);
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  assert.equal(left, null);
}
