// Local integration fixture. Only launch the supplied development binaries.
// No installed profile, mesh enrollment, signing keys or inherited daemon env.
import { strict as assert } from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { FIELDD_VAULT_EXIT } from "@vibefield/contracts";
import { LAYOUT, LOG_STREAMS } from "@vibefield/contracts/registries";
import { FielddClient } from "@vibefield/fieldd-client";
import {
  aliasParentEnv,
  makeRunAliasParent,
  removeRunAliasParent,
} from "../../../scripts/run-alias-parent.mjs";
import { disposableAPFS } from "./vault-apfs-fixture.mjs";
import { personsHistory } from "./vault-history-fixture.mjs";
import { personsWork, stagePlugin } from "./vault-work-fixture.mjs";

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

const image = process.argv[4] === "--detach-test-image" ? disposableAPFS() : undefined;
const root = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-boot-"));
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
  FIELDD_PLUGIN_ROOTS: join(root, "plugins"),
};
/** Every dataset of a vault this smoke makes: each kind once, the person's own app data with them. */
const kinds = ["app-data", "boards", "flows", "history", "plugins", "publications", "sparks"];
/** The person the first half of this smoke follows: a bare user root, its vault made by the CLI. A root of that shape
 * logs at the log root itself. */
const first = { profile, env, logs: env.FIELD_LOG_DIR };
const shellToken = (who) => readFileSync(join(who.profile, ...LAYOUT.SHELL_TOKEN), "utf8").trim();
const work = personsWork();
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
/** The desktop's own worker, as main runs it for one person: the same bundle in its vault role. */
const desk = (who, ...args) =>
  JSON.parse(
    execFileSync(process.execPath, [join(bin, "bin.cjs"), "--vault", ...args], {
      cwd,
      env: { ...who.env, VF_MILLE_BINDING: addon, VF_VAULT_ACTIVE_PROFILE: who.profile },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 180000,
    }),
  );
/** A person on a computer of their own, as the desktop lays one out: `<computer>/users/1` under a roster that names
 * them, and a vault the desktop's worker prepares beside it at `<computer>/vaults/1`. A pair of that layout logs under
 * `users/1` of the computer's log root (logging's `pairLogRoot`). The computer has its own home folder, where its
 * agents keep their own and History looks for them. */
function desktopPerson(computer, userId) {
  const home = join(root, computer);
  const person = join(home, "users", "1");
  const logs = join(home, "logs");
  const agents = join(home, "home");
  mkdirSync(person, { recursive: true });
  mkdirSync(logs);
  mkdirSync(agents);
  const row = {
    fuid: 1,
    userId,
    name: computer,
    resident: true,
    onboarded: false,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(
    join(home, "users.json"),
    JSON.stringify({ version: 1, nextFuid: 2, lastAttached: userId, users: [row] }),
  );
  return {
    profile: person,
    vaults: join(home, "vaults"),
    logs: join(logs, "users", "1"),
    home: agents,
    env: {
      ...env,
      HOME: agents,
      ...(windows ? { USERPROFILE: agents } : {}),
      FIELDD_ROSETTAD_HOME: agents,
      FIELDD_AGENT_SEARCH_PATH: agents,
      FIELDD_USER_ROOT: person,
      FIELDD_USER_ID: userId,
      FIELD_LOG_DIR: logs,
    },
  };
}
/** What the bundled rosettad answers when asked itself. The desktop's worker keeps History's own words to itself, so
 * beside a refusal the smoke asks rosettad the same question of the same files. */
function rosettadSays(...args) {
  const ran = spawnSync(join(bin, executable("rosettad")), args, {
    encoding: "utf8",
    timeout: 120000,
  });
  const said = `${ran.stderr ?? ""}${ran.stdout ?? ""}`.trim().slice(0, 4000);
  return `rosettad ${args[0]} answered (exit ${ran.status ?? ran.signal}): ${said}`;
}
/** A step of the desktop's worker. When it refuses, the smoke fails with the worker's words and what `ask` learns. */
function orAsk(step, ask) {
  try {
    return step();
  } catch (error) {
    let asked;
    try {
      asked = ask();
    } catch (failed) {
      asked = `(rosettad could not be asked: ${failed instanceof Error ? failed.message : failed})`;
    }
    assert.fail(`${error.stderr?.toString().trim() || error.message}\n${asked}`);
  }
}
/** Every file under a folder, by its path there and its size: what a vault holds, said when an import refuses it. */
const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${relative(dir, path).split(sep).join("/")} ${statSync(path).size}`);
const live = (p) => p.exitCode === null && p.signalCode === null;
async function stop(p, ended, port, who = first) {
  // TerminateProcess cannot flush a writer. Ask this fixture's own daemon for
  // its normal shutdown over the same authenticated channel the shell uses.
  if (live(p) && port !== undefined) {
    const client = new FielddClient({
      clientKind: "shell-main",
      url: "ws://127.0.0.1:" + port,
      token: shellToken(who),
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
/** Every row fieldd logged of History's program changing state, oldest first. */
function historyStates(who = first) {
  const log = join(who.logs, `${LOG_STREAMS.SYSTEM_FIELDD}.ndjson`);
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line))
    .filter((row) => row.event === "fieldd.rosettad.state");
}
function historyBoots(who = first) {
  const starts = new Set();
  for (const row of historyStates(who)) if (row.attrs?.phase === "ready") starts.add(row.bootId);
  return starts.size;
}
/** What History's program last said, as fieldd logged it. */
function historySaid(who = first) {
  const last = historyStates(who).at(-1)?.attrs;
  return last ? `${last.phase}${last.detail ? `: ${last.detail}` : ""}` : "nothing";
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
        (!image || !line.includes(image.mount)) &&
        !line.includes("ENOENT") &&
        !error.stdout?.toString().includes('"ready":true')
      );
    },
  );
  assert.equal(historyBoots(), before);
  assert(!existsSync(join(env.HOME, "launched")));
}

function location(name) {
  return join(image && name === "moved" ? image.mount : root, name);
}
/** Run the real programs on a person's vault at `at`, act in them as a window, and stop them; `interrupt` takes the
 * vault away. */
async function boot(name, act, interrupt = false, who = first, at = location(name)) {
  const { profile, env } = who;
  const initial = historyBoots(who);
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
    const up = () => text.includes('"ready":true');
    const ready = () => up() && historyBoots(who) > initial;
    try {
      const deadline = Date.now() + 90000;
      while (live(daemon) && !ready() && Date.now() < deadline) await wait(200);
      assert(
        live(daemon) && live(native) && ready(),
        `Expected a new fieldd and History writer: fieldd ${live(daemon) ? "runs" : "ended"} and ${
          up() ? "said it is ready" : "never said it is ready"
        }, and its log ${historyBoots(who) > initial ? "has" : "has not"} History's ready row (History last said ${historySaid(who)})`,
      );
      assert(existsSync(join(at, "LOCK")));
      const said = text.split("\n").find((row) => row.startsWith('{"ready":true,'));
      await act(JSON.parse(said).port, shellToken(who));
      if (interrupt) {
        const header = join(at, "vault.json");
        const saved = join(root, "withheld-header");
        if (image) image.interrupt();
        else renameSync(header, saved);
        try {
          const limit = Date.now() + 60000;
          while (live(daemon) && Date.now() < limit) await wait(100);
          assert(!live(daemon), "live vault loss must drain fieldd");
          const [code] = await stopped;
          assert.equal(code, FIELDD_VAULT_EXIT["vault-offline"], "unexpected vault exit");
          assert(!existsSync(header), "a lost header must never be manufactured");
        } finally {
          if (!image) renameSync(saved, header);
        }
      }
      if (name === "vault") {
        expectPaused(profile, "vault-busy");
        assert(live(daemon) && live(native), "another start must not stop the active vault");
      }
    } finally {
      const line = text.split("\n").find((row) => row.startsWith('{"ready":true,'));
      if (!interrupt || live(daemon)) {
        const [code] = await stop(daemon, stopped, line ? JSON.parse(line).port : undefined, who);
        assert.equal(code, 0, "fieldd shutdown failed");
      }
    }
  } finally {
    await stop(native, ended);
  }
  if (image && interrupt) {
    // Wait for both writers to be gone. While the old volume is absent
    // a fresh launch must neither initialize a new vault nor drop the pin.
    const before = readFileSync(join(profile, "storage-vault.v1.json"));
    expectPaused(profile, "vault-offline");
    assert(!existsSync(location(name)));
    assert.deepEqual(readFileSync(join(profile, "storage-vault.v1.json")), before);
    image.withReplacement(() => {
      const moved = location(name);
      cpSync(join(root, "copy"), moved, { recursive: true, force: false, errorOnExist: true });
      const header = readFileSync(join(moved, "vault.json"));
      expectPaused(profile, "vault-offline");
      assert(!existsSync(join(moved, "LOCK")));
      assert.deepEqual(readFileSync(join(moved, "vault.json")), header);
      assert.deepEqual(readFileSync(join(profile, "storage-vault.v1.json")), before);
    });
    image.attach();
  }
  if (!interrupt) assert(!existsSync(join(at, "LOCK")));
  else cli("reconcile-capacity", profile);
  const status = cli("status", profile);
  assert.equal(status.root, at);
  assert.deepEqual(status.datasets.map((x) => x.kind).sort(), kinds);
}
try {
  for (const path of [profile, env.HOME, env.TMPDIR, cwd, env.FIELD_LOG_DIR]) mkdirSync(path);
  if (windows) for (const path of [env.APPDATA, env.LOCALAPPDATA]) mkdirSync(path);
  if (!windows) writeFileSync(sentinel, '#!/bin/sh\ntouch "$HOME/launched"\n', { mode: 0o700 });
  stagePlugin(env.FIELDD_PLUGIN_ROOTS);
  const vault = join(root, "vault"),
    moved = location("moved");
  image?.attach();
  cli("init-indexed", profile, vault, addon);
  await boot("vault", work.save);
  assert(cli("plan-move", profile, moved).enoughSpace);
  const { operation } = cli("move", profile, moved);
  assert.equal(cli("plan-retire", profile, operation).source, vault);
  await boot("moved", work.find);

  // Simulate a missing volume while stopped. This does not model a hot unplug.
  const offline = location("moved") + ".offline";
  renameSync(moved, offline);
  try {
    expectPaused(profile, "vault-offline");
    assert(!existsSync(moved), "a disconnected vault must never be recreated");
  } finally {
    renameSync(offline, moved);
  }
  if (image) cpSync(moved, join(root, "copy"), { recursive: true });
  // told it is kept, and then the vault is gone
  await boot("moved", work.save, true);
  await boot("moved", work.find);

  // What the real programs wrote leaves as a plain folder and comes back as another profile's vault. No program is
  // started on the imported one: its work is read here, by the files that hold it.
  const out = join(root, "export"),
    other = join(root, "other"),
    brought = join(root, "brought");
  assert.equal(cli("export", profile, out).exported, true);
  mkdirSync(other);
  cli("init", other, join(root, "empty"));
  assert.equal(cli("import", other, out, brought).imported, true);
  const imported = cli("status", other);
  assert.equal(imported.root, brought);
  assert.deepEqual(imported.datasets.map((x) => x.kind).sort(), kinds);
  assert.deepEqual(work.files(imported), work.files(cli("status", profile)));

  // The same between two computers laid out as the desktop lays them out, by the desktop's own worker. One person's
  // vault is prepared, the real programs save their work in it, and it is exported. Their computer's agent has real
  // transcripts in its own folder, and before the export History brings them in through the window's consent: the
  // store is read and every session listed and read whole.
  const made = personsWork();
  const one = desktopPerson("one", "01BX5ZZKBKACTAV9WEVGEMMVRZ");
  const history = personsHistory(one.home);
  const kept = join(one.vaults, "1");
  assert.equal(desk(one, "prepare", one.profile, kept).created, true);
  await boot(
    "one",
    async (port, token) => {
      await made.save(port, token);
      await history.bringIn(port, token);
    },
    false,
    one,
    kept,
  );
  const carried = join(root, "carried");
  // History's proof of a store that holds sessions, without this computer's answers (the worker's own question)
  const exported = orAsk(
    () => desk(one, "export", one.profile, carried),
    () => {
      const { id } = cli("status", one.profile).datasets.find((d) => d.kind === "history");
      return rosettadSays(
        "verify-family",
        "--db",
        join(kept, "datasets", id, "data", "rosetta.db"),
        "--json",
      );
    },
  );
  assert.equal(exported.exported, true);
  history.carried(carried);

  // Another person stands where setup's Storage step finds them: their vault prepared, the real programs started on
  // it once and stopped, nothing of theirs saved. What that start wrote by itself counts as nothing: the export
  // becomes their vault.
  const two = desktopPerson("two", "01BX5ZZKBKACTAV9WEVGEMMVS0");
  const bare = join(two.vaults, "1");
  assert.equal(desk(two, "prepare", two.profile, bare).created, true);
  await boot("two", async () => {}, false, two, bare);
  const held = [
    ...filesIn(bare),
    ...["index", "registries"].flatMap((name) =>
      existsSync(join(two.profile, name))
        ? filesIn(join(two.profile, name)).map((line) => `(profile) ${name}/${line}`)
        : [],
    ),
  ].join("\n");
  const arrived = join(two.vaults, "1-imported");
  const refused = (said) =>
    assert.fail(
      `An import after a bare first start was refused (${said}). The vault held:\n${held}`,
    );
  // what main asks first, and stops at
  if (desk(two, "import-check", two.profile, carried).holds)
    refused("it certainly holds something");
  let answer;
  try {
    answer = desk(two, "import", two.profile, carried, arrived);
  } catch (error) {
    // History's receipts are bound to their new place on a copy of the export's files. Asked of such a copy here.
    const said = error.stderr?.toString().trim() || error.message;
    const asked = join(root, "asked");
    let rosettad;
    try {
      const m = JSON.parse(readFileSync(join(carried, "vibefield-export.json"), "utf8"));
      const { id } = m.catalog.datasets.find((d) => d.kind === "history");
      cpSync(join(carried, "vault", "datasets", id, "data"), asked, { recursive: true });
      const db = join(asked, "rosetta.db");
      rosettad = [
        rosettadSays("verify-family", "--db", db, "--json"),
        rosettadSays(
          "rebind-family",
          "--db",
          db,
          "--expect-digest",
          m.owners.history?.digest,
          "--json",
        ),
      ].join("\n");
    } catch (failed) {
      rosettad = `(rosettad could not be asked: ${failed instanceof Error ? failed.message : failed})`;
    }
    refused(`${said}\n${rosettad}`);
  }
  assert.equal(answer.imported, true);
  // the vault that held nothing went with the import: it is no old copy
  assert.equal(answer.oldCopy, false);
  assert(!existsSync(bare));
  // History's own program counted the same sessions in the export and in the vault the import made
  assert(exported.counts.sessions > 0, "History's program counted the sessions it keeps");
  assert.equal(answer.counts.sessions, exported.counts.sessions);
  // The second person's agent kept the same files on their computer, which a bring-in there reads (its home, before
  // the start, so History's roll call finds the agent)
  history.copyTo(two.home);
  // The real programs start on the imported vault, and a window finds the first person's work through their doors,
  // and the sessions History kept, each read whole as it was before the export, and History's stores healthy. The
  // vault then has each kind once (boot's last check): the app records that came are this account's own, and its
  // start made no second set beside them.
  await boot(
    "two",
    async (port, token) => {
      await made.find(port, token);
      await history.find(port, token);
    },
    false,
    two,
    arrived,
  );
  console.log(
    JSON.stringify({
      boots: 7,
      liveHeaderLoss: !image,
      liveTestVolumeDetached: !!image,
      replacementVolumeRefused: !!image,
      concurrentWriterRefused: true,
      missingVolumeRefused: true,
      reconnected: true,
      exportedAndImported: true,
      datasets: kinds.length,
      workFoundAfterMoveLossAndImport: true,
      importedAfterBareFirstStart: true,
      workFoundByDaemonOnImportedVault: true,
      historySessionsBroughtIn: history.facts.broughtIn,
      historySessionsExported: exported.counts.sessions,
      historySessionsImported: answer.counts.sessions,
      historySessionsListedAfterImport: history.facts.listedAfterImport,
      historySessionsReadWhole: history.facts.readWhole,
      historyTurnsReadWhole: history.facts.turnsAfterImport,
      historyStoresHealthy: history.facts.storesHealthy === true,
      // the bundled fieldd takes no scripted agent: no Sparks conversation and no run of This Mac's is made here
      historySparksConversationMade: false,
      historyRanHereRunMade: false,
      historyStoresThatCame: history.facts.storesThatCame,
      historySparksAndRanHereNamedAfterImport: history.facts.sparksAndRanHereNamed,
      historyRetiredStoresAfterImport: history.facts.retiredStores,
      historyKeptBytesAfterImport: history.facts.keptBytes,
      historySparksBulkAfterImport: history.facts.sparksBulk,
      historyBringInSessions: history.facts.bringInSessions,
      historyBringInOneEntryPerConversation: history.facts.bringInOneEntryPerConversation,
      historyBringInReadWhole: history.facts.bringInReadWhole,
      historyBringInNoSecondStore: !history.facts.red.some(
        (each) => each.check === "bringInNoSecondStore",
      ),
      historyBringInRetiredStores: history.facts.bringInRetiredStores,
      historyKeptBytesAfterBringIn: history.facts.keptBytesAfterBringIn,
      historyRed: history.facts.red.map((each) => each.check),
    }),
  );
  // What the import owes History, said above, fails the smoke here: never softened into the summary alone
  if (history.facts.red.length > 0) {
    console.log(`HISTORY_RED ${JSON.stringify(history.facts.red)}`);
    assert.fail(
      `History after the import: ${history.facts.red.map((each) => each.check).join(", ")}`,
    );
  }
} finally {
  image?.close();
  const left = removeRunAliasParent(aliasParent);
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  assert.equal(left, null);
}
