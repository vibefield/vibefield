import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { milleTriple } from "../../../apps/desktop/packaging/fieldd-sidecars.mjs";
import {
  stagedMilleNativeFile,
  stageMilleNative,
} from "../../../packages/fieldd/scripts/files-host-build.mjs";
import {
  buildVaultCompanions,
  vaultMilleNative,
  verifyCargoPin,
} from "../../../scripts/build-vault-companions.mjs";
import { goSidecar } from "../../../scripts/siblings.mjs";
import { desktopNotices, milleEngine } from "../../../scripts/third-party-notices.mjs";

const triple = milleTriple();
const crate = '[[package]]\nname = "truffle-core"\nversion = "0.7.31"\n';
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function setup(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vf-companions-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, data) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  };
  const truffle = join(root, "truffle");
  const fieldd = join(root, "packages", "fieldd");
  const mille = join(root, "mille");
  const pins = {
    mille: { path: "mille", sha: "a".repeat(40), vaultNative: true },
    truffle: {
      path: "truffle",
      sha: "b".repeat(40),
      patch: { "truffle-core": "crates/truffle-core" },
      go: { module: "packages/sidecar-slim", binary: "sidecar-slim" },
    },
  };
  const save = () => write(join(root, "siblings.lock.json"), JSON.stringify({ siblings: pins }));
  save();
  write(
    join(root, "Cargo.toml"),
    '[patch.crates-io]\ntruffle-core = { path = "truffle/crates/truffle-core" }\n',
  );
  write(join(root, "Cargo.lock"), crate);
  write(join(truffle, "crates/truffle-core/Cargo.toml"), "");
  write(join(mille, "Cargo.lock"), "");
  const name = "mille." + triple + ".node";
  const file = join(mille, "target/vibefield-vault", triple, name);
  const sidecar = goSidecar(root).path;
  const receipt = join(root, "target/vibefield-vault", triple + ".json");
  write(join(fieldd, "node_modules/@vibecook/mille", name), "registry");
  write(file, "binding");
  write(sidecar, "mesh");
  write(
    receipt,
    JSON.stringify({
      version: 1,
      triple,
      mille: pins.mille.sha,
      truffle: pins.truffle.sha,
      bindingSha256: hash("binding"),
      sidecarSha256: hash("mesh"),
    }),
  );
  return { root, fieldd, truffle, mille, file, sidecar, name, write, pins, save, receipt };
}

test("the locked proxy and native Drive replace the registry addon in both staging and notices", async (t) => {
  const { root, fieldd, mille, file } = setup(t);
  assert.equal(stagedMilleNativeFile(fieldd).file, file);
  const staged = stageMilleNative(join(fieldd, "dist"), fieldd);
  assert.equal(readFileSync(staged, "utf8"), "binding");
  assert.deepEqual(await milleEngine(root), { cargo: mille });
});

test("missing, stale and partial companion builds cannot fall back to the registry", (t) => {
  const { root, fieldd, file, sidecar, write, pins, save, receipt } = setup(t);
  const refused = () =>
    assert.throws(() => stagedMilleNativeFile(fieldd), /mismatched vault companions/);
  write(file, "tampered");
  refused();
  write(file, "binding");
  write(sidecar, "old mesh");
  refused();
  write(sidecar, "mesh");
  pins.mille.sha = "c".repeat(40);
  save();
  refused();
  pins.mille.sha = "a".repeat(40);
  save();
  rmSync(receipt);
  refused();
  assert.throws(() => vaultMilleNative(root, "../other"), /Unsupported vault platform/);
  pins.mille.vaultNative = false;
  save();
  assert.equal(readFileSync(stagedMilleNativeFile(fieldd).file, "utf8"), "registry");
});

test("an unverified sibling tree cannot supply a native build", (t) => {
  const { root } = setup(t);
  assert.throws(() => buildVaultCompanions(root, true), /clean mille checkout/);
});

test("only a single path-patched truffle-core in the pinned checkout is accepted", (t) => {
  const { root, truffle, write } = setup(t);
  verifyCargoPin(root, truffle);
  for (const lock of ["", crate + crate, crate + 'source = "registry+https://example.invalid"\n']) {
    write(join(root, "Cargo.lock"), lock);
    assert.throws(() => verifyCargoPin(root, truffle), /path-patched/);
  }
  write(join(root, "Cargo.lock"), crate);
  write(join(root, "Cargo.toml"), '[patch.crates-io]\ntruffle-core = { path = "mille" }\n');
  assert.throws(() => verifyCargoPin(root, truffle), /pinned sidecar/);
});

test("source-built sidecar and path-patched core retain their shared license", (t) => {
  const { root, truffle, sidecar, write, pins } = setup(t);
  write(join(truffle, "LICENSE"), "MIT License\nCopyright (c) Example");
  write(
    join(truffle, "Cargo.toml"),
    '[workspace]\nmembers = ["crates/truffle-core"]\n[workspace.package]\nlicense = "MIT"\n',
  );
  write(
    join(truffle, "crates/truffle-core/Cargo.toml"),
    '[package]\nname = "truffle-core"\nversion = "0.7.31"\n',
  );
  const inputs = {
    repoRoot: root,
    version: "test",
    bundles: [],
    closures: [],
    required: [],
    registryDirs: [],
    cargo: [
      {
        workspaceRoot: root,
        lockFile: join(root, "Cargo.lock"),
        roots: ["truffle-core"],
        role: "native",
        patches: { "truffle-core": truffle },
      },
    ],
    sidecar,
    sidecarSource: { dir: truffle, version: pins.truffle.sha },
  };
  const { ledger } = desktopNotices(inputs);
  const components = [...ledger.components.values()];
  const core = components.find((row) => row.name === "truffle-core");
  const mesh = components.find((row) => row.name === "Truffle sidecar");
  assert.equal(core?.texts.length, 1);
  assert.equal(mesh?.version, pins.truffle.sha);
  assert.deepEqual(core.texts, mesh.texts);
  // This synthetic binary deliberately contains no Go build information.
  assert.equal(ledger.gaps.length, 1);
  assert.match(ledger.gaps[0], /no Go build info/);
  rmSync(join(truffle, "LICENSE"));
  assert.equal(desktopNotices(inputs).ledger.gaps.filter((g) => g.includes("license")).length, 2);
});
