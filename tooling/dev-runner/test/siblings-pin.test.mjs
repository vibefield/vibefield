import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { readLock } from "../../../scripts/siblings.mjs";

function fixture(t, otherName = "rosetta", gateExit = 0, typecheckExit = 0, genExit = 0) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vf-sibling-pin-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "consumer");
  const scripts = join(root, "scripts");
  mkdirSync(scripts, { recursive: true });
  const cli = join(scripts, "siblings.mjs");
  copyFileSync(new URL("../../../scripts/siblings.mjs", import.meta.url), cli);
  // the CLI's two local imports: `use` gives Electron its binary through one; `build` and `build-js` take the release
  // switch's build-path remap from the other (LP-6b)
  for (const name of ["electron-binary.mjs", "build-paths.mjs"])
    copyFileSync(new URL(`../../../scripts/${name}`, import.meta.url), join(scripts, name));
  const gateMarker = join(root, "catalog-called.json");
  writeFileSync(
    join(scripts, "check-agent-catalog.mjs"),
    `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(gateMarker)}, JSON.stringify(process.argv.slice(2)));
process.exit(${gateExit});
`,
  );
  const checkout = (name) => {
    const cwd = join(dir, name);
    mkdirSync(cwd);
    const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    git("init", "--quiet");
    const commit = () => {
      git(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--allow-empty",
        "-qm",
        name,
      );
      return git("rev-parse", "HEAD");
    };
    return { path: `../${name}`, sha: commit(), commit, cwd };
  };
  const renderer = checkout("renderer");
  const other = checkout(otherName);
  const lock = {
    siblings: {
      renderer: { path: renderer.path, sha: renderer.sha },
      [otherName]: { path: other.path, sha: other.sha },
    },
  };
  writeFileSync(join(root, "siblings.lock.json"), JSON.stringify(lock));
  const rendererHead = renderer.commit();
  // The consumers' typecheck (2026-10-04) and the generated places (tooling (c),
  // 2026-10-26): `pin` runs `pnpm typecheck`, then `pnpm gen:check`, in the
  // consumer root. This root has no workspace, so `pnpm` is shadowed on the
  // CLI's PATH by a stand-in that records EACH call (where it ran, what it was
  // asked), then exits as the row says for that step — the manual proof's PATH
  // shadow, kept.
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const pnpmMarker = join(root, "pnpm-calls.txt");
  const pnpm = join(bin, process.platform === "win32" ? "pnpm.cmd" : "pnpm");
  writeFileSync(
    pnpm,
    process.platform === "win32"
      ? `@echo off\r\n>>"${pnpmMarker}" echo %CD%\t%*\r\nif "%1"=="typecheck" exit /b ${typecheckExit}\r\nif "%1"=="gen:check" exit /b ${genExit}\r\nexit /b 0\r\n`
      : `#!/bin/sh\nprintf '%s\\t%s\\n' "$(pwd -P)" "$*" >> ${JSON.stringify(pnpmMarker)}\n` +
          `case "$1" in typecheck) exit ${typecheckExit};; gen:check) exit ${genExit};; esac\nexit 0\n`,
  );
  chmodSync(pnpm, 0o755);
  const run = (...names) =>
    spawnSync(process.execPath, [cli, "pin", ...names], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` },
    });
  /** every `pnpm` call, in order: [cwd, ...args] */
  const pnpmCalls = () =>
    existsSync(pnpmMarker)
      ? readFileSync(pnpmMarker, "utf8")
          .trimEnd()
          .split(/\r?\n/)
          .map((line) => {
            const [cwd, args] = line.split("\t");
            return [cwd, ...(args ?? "").split(" ")];
          })
      : [];
  return { root, rendererHead, other, run, gateMarker, pnpmCalls };
}

for (const sibling of ["rosetta", "puppeteer"]) {
  test(`named pin stops before building or checking a mismatched ${sibling}`, (t) => {
    const { root, rendererHead, other, run, gateMarker, pnpmCalls } = fixture(t, sibling);
    other.commit();
    const result = run("renderer");
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`${sibling} HEAD .* differs from pin`));
    assert.doesNotMatch(result.stdout, /building rosettad/);
    assert.equal(existsSync(gateMarker), false);
    assert.deepEqual(pnpmCalls(), []);
    assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
    assert.equal(readLock(root).siblings[sibling].sha, other.sha);
  });
}

test("named pin refuses a missing unselected checkout without running the catalog gate", (t) => {
  const { root, other, run, gateMarker } = fixture(t);
  rmSync(other.cwd, { recursive: true });
  const result = run("renderer");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /rosetta is not a git checkout/);
  assert.doesNotMatch(result.stdout, /building rosettad/);
  assert.equal(existsSync(gateMarker), false);
  assert.equal(readLock(root).siblings.rosetta.sha, other.sha);
});

test("named pin passes over an unselected sibling whose every plane is released and that has no checkout here", (t) => {
  // 2026-10-22 (the ghosttea 0.13.0 EL8): truffle after G28 is released on its one plane, so a machine without
  // ../truffle-rfc025 still pins the others; a bare pin (the case above) still refuses
  const { root, rendererHead, other, run, gateMarker } = fixture(t);
  const lockFile = join(root, "siblings.lock.json");
  const lock = JSON.parse(readFileSync(lockFile, "utf8"));
  lock.siblings.rosetta = {
    ...lock.siblings.rosetta,
    swift: { manifest: "Package.swift", link: ".window/rosetta" },
    release: { swift: "1.0.0" },
  };
  writeFileSync(lockFile, JSON.stringify(lock));
  rmSync(other.cwd, { recursive: true });
  const result = run("renderer");
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /rosetta has no checkout here and needs none — every plane is released/,
  );
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(readLock(root).siblings.rosetta.sha, other.sha);
  assert.equal(existsSync(gateMarker), true);
});

test("named pin checks the catalog with enforcement once all checkouts match their pins", (t) => {
  const { root, rendererHead, other, run, gateMarker, pnpmCalls } = fixture(t);
  const result = run("renderer");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(gateMarker, "utf8")), [
    "--enforce",
    "--require-rosetta",
  ]);
  // …then typechecks the consumers and checks the generated places the pins
  // feed, the gate's own two steps, in that order, in the consumer root.
  assert.deepEqual(pnpmCalls(), [
    [root, "typecheck"],
    [root, "gen:check"],
  ]);
  assert.match(result.stdout, /typechecking the consumers at the new pins/);
  assert.match(result.stdout, /checking the generated places the new pins feed/);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(readLock(root).siblings.rosetta.sha, other.sha);
});

test("pinning all siblings updates their revisions before enforcing the catalog", (t) => {
  const { root, rendererHead, other, run, gateMarker } = fixture(t);
  const otherHead = other.commit();
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(readLock(root).siblings.rosetta.sha, otherHead);
  assert.equal(existsSync(gateMarker), true);
});

test("uncommitted sibling edits warn but do not change revision pinning policy", (t) => {
  const { other, run, gateMarker } = fixture(t);
  writeFileSync(join(other.cwd, "local-edit.txt"), "in progress");
  const result = run("renderer");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /rosetta working tree is dirty/);
  assert.equal(existsSync(gateMarker), true);
});

test("a catalog rejection remains fatal after recording the named pin", (t) => {
  const { root, rendererHead, run, gateMarker, pnpmCalls } = fixture(t, "rosetta", 42);
  const result = run("renderer");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /wall R23 is red/);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(existsSync(gateMarker), true);
  // R23 first: a red catalog is settled before the consumers are compiled.
  assert.deepEqual(pnpmCalls(), []);
});

test("a consumer that does not typecheck at the new pins keeps them recorded and fails loudly", (t) => {
  const { root, rendererHead, other, run, gateMarker, pnpmCalls } = fixture(t, "rosetta", 0, 2);
  const result = run("renderer");
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /the new pins ARE recorded in siblings\.lock\.json, but the consumers do not typecheck at them — pnpm typecheck is red above/,
  );
  assert.equal(existsSync(gateMarker), true);
  // a red typecheck is settled before the generated places are looked at
  assert.deepEqual(pnpmCalls(), [[root, "typecheck"]]);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(readLock(root).siblings.rosetta.sha, other.sha);
});

test("a stale generated place keeps the pins recorded and fails loudly", (t) => {
  // tooling (c) — the EL8 to ghosttea 0.13.1 (2026-10-23): the key catalog
  // generated from the pinned ghosttea-config went stale, seen only a gate later
  const { root, rendererHead, other, run, gateMarker, pnpmCalls } = fixture(t, "rosetta", 0, 0, 1);
  const result = run("renderer");
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /the new pins ARE recorded in siblings\.lock\.json, but a generated place they feed is stale — pnpm gen:check is red above; gen has rewritten it in the working tree: stage what it wrote and commit it WITH the pin/,
  );
  assert.equal(existsSync(gateMarker), true);
  assert.deepEqual(pnpmCalls(), [
    [root, "typecheck"],
    [root, "gen:check"],
  ]);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
  assert.equal(readLock(root).siblings.rosetta.sha, other.sha);
});

test("--skip-typecheck is the deliberate case: the pin stands, the catalog is proved, the skip is said, and the generated places are still checked", (t) => {
  const { root, rendererHead, run, gateMarker, pnpmCalls } = fixture(t, "rosetta", 0, 2);
  const result = run("--skip-typecheck", "renderer");
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stderr,
    /--skip-typecheck — the consumers were NOT typechecked at the new pins/,
  );
  assert.deepEqual(pnpmCalls(), [[root, "gen:check"]]);
  assert.equal(existsSync(gateMarker), true);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
});

test("--skip-typecheck does not skip the generated places: a stale one still fails the pin", (t) => {
  const { root, rendererHead, run, pnpmCalls } = fixture(t, "rosetta", 0, 2, 1);
  const result = run("--skip-typecheck", "renderer");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /a generated place they feed is stale — pnpm gen:check is red above/);
  assert.deepEqual(pnpmCalls(), [[root, "gen:check"]]);
  assert.equal(readLock(root).siblings.renderer.sha, rendererHead);
});

test("an unknown flag is refused before anything is pinned", (t) => {
  const { root, run, gateMarker, pnpmCalls } = fixture(t);
  const before = readFileSync(join(root, "siblings.lock.json"), "utf8");
  const result = run("--skip-typechek", "renderer");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown flag --skip-typechek — the one flag is --skip-typecheck/);
  assert.equal(readFileSync(join(root, "siblings.lock.json"), "utf8"), before);
  assert.equal(existsSync(gateMarker), false);
  assert.deepEqual(pnpmCalls(), []);
});
