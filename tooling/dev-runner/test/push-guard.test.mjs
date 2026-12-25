// The dev-local push guard (scripts/git-hooks/pre-push): the draft design docs never reach a remote, whatever name the
// push gives them. It used to compare the ref's NAME alone, so `git push origin HEAD:x` or a SHA published them, and with
// dev-local checked out there was no hook to ask: core.hooksPath is relative, and that tree held draft/ alone. Real git
// throughout: a bare remote, this repo's own hook wired as `pnpm hooks:install` wires it, and its own commit-draft.sh.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { testBash } from "../../../scripts/test-bash.mjs";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Git's own variables (a hook that runs this suite exports them) and the machine's config are left behind. */
const ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "T",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "T",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
  SKIP_VERIFY: "1", // the gate behind the guard, and the commit hook: neither is this file's
  SKIP_SHAPE: "1",
};

/** A checkout with main pushed to a bare `origin`, one more commit on `topic`, and a dev-local of two snapshots. */
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "vf-push-guard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo");
  const env = { ...ENV, HOME: dir, GIT_CONFIG_GLOBAL: join(dir, "gitconfig") };
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
  const push = (...args) => {
    const ran = spawnSync("git", ["push", ...args], { cwd: root, env, encoding: "utf8" });
    return { ok: ran.status === 0, err: ran.stderr };
  };
  const snapshot = (text, message) => {
    mkdirSync(join(root, "draft"), { recursive: true });
    writeFileSync(join(root, "draft", "design.md"), text);
    execFileSync(testBash(), ["scripts/commit-draft.sh", message], {
      cwd: root,
      env,
      stdio: "pipe",
    });
  };
  mkdirSync(root);
  execFileSync("git", ["init", "--quiet", "--bare", join(dir, "origin.git")], { env });
  git("init", "--quiet", "--initial-branch=main");
  cpSync(join(REPO_ROOT, "scripts", "git-hooks"), join(root, "scripts", "git-hooks"), {
    recursive: true,
  });
  cpSync(join(REPO_ROOT, "scripts", "commit-draft.sh"), join(root, "scripts", "commit-draft.sh"));
  cpSync(join(REPO_ROOT, ".gitattributes"), join(root, ".gitattributes"));
  writeFileSync(join(root, ".gitignore"), "/draft/\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "main");
  git("remote", "add", "origin", join(dir, "origin.git"));
  git("push", "--quiet", "-u", "origin", "main");
  git("config", "core.hooksPath", "scripts/git-hooks");
  git("checkout", "--quiet", "-b", "topic");
  writeFileSync(join(root, "code.txt"), "work\n");
  git("add", "code.txt");
  git("commit", "--quiet", "-m", "topic");
  snapshot("one\n", "docs: first");
  snapshot("two\n", "docs: main plan");
  const remote = () =>
    git("ls-remote", "--refs", "origin")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t")[1]);
  return { root, git, push, remote };
}

function refused(f, ...args) {
  const ran = f.push("origin", ...args);
  assert.equal(ran.ok, false, `git push origin ${args.join(" ")} went through`);
  assert.match(ran.err, /refused: /);
  assert.match(ran.err, /never pushed/);
  assert.deepEqual(f.remote(), ["refs/heads/main"], "nothing reached the remote");
}

test("THIS tree: pnpm hooks:install wires the hooks the fixture wires", () => {
  const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(scripts["hooks:install"], "git config core.hooksPath scripts/git-hooks");
});

test("dev-local is refused under every name a push can give it", (t) => {
  const f = fixture(t);
  f.git("tag", "drafts", "dev-local");
  f.git("tag", "-a", "-m", "drafts", "drafts-annotated", "dev-local");
  f.git("branch", "innocent", "dev-local~1");
  // git tags a folder or a file as readily as a commit
  f.git("tag", "folder", "dev-local:draft");
  f.git("tag", "-a", "-m", "folder", "folder-annotated", "dev-local:draft");
  for (const spec of [
    "dev-local",
    "dev-local:notes",
    "dev-local~0:refs/heads/notes",
    "dev-local~1:refs/heads/notes",
    `${f.git("rev-parse", "dev-local")}:refs/heads/notes`,
    "drafts",
    "drafts-annotated",
    "innocent",
    "folder",
    "folder-annotated",
    "dev-local^{tree}:refs/tags/notes",
    "dev-local:draft/design.md:refs/tags/notes",
    // git hands the hook the source as typed, spaces and all: a second word that is a branch, or zeros
    "dev-local^{/docs: main plan}:refs/heads/notes",
    "dev-local@{today 0 0}:refs/heads/notes",
    "topic:dev-local",
  ])
    refused(f, spec);
  refused(f, "topic", "innocent"); // one bad ref refuses the whole push
  refused(f, "--all");
});

test("with dev-local checked out the hook is still there, and HEAD is refused", (t) => {
  const f = fixture(t);
  f.git("checkout", "--quiet", "dev-local");
  refused(f, "HEAD");
  refused(f, "HEAD:refs/heads/notes");
  refused(f, "@:refs/heads/notes");
  refused(f, "dev-local");
});

test("a branch that carries draft/ is refused, though its tip dropped it again", (t) => {
  const f = fixture(t);
  f.git(
    "merge",
    "--quiet",
    "--allow-unrelated-histories",
    "--no-ff",
    "-m",
    "drafts in",
    "dev-local",
  );
  refused(f, "topic");
  f.git("rm", "--quiet", "-r", "draft");
  f.git("commit", "--quiet", "--amend", "-m", "drafts out, inside the merge");
  assert.equal(f.git("ls-tree", "--name-only", "HEAD", "draft"), "");
  refused(f, "topic");
});

test("what this clone believes of the remote, and what it shows in place of a commit, is not what is judged", (t) => {
  const f = fixture(t);
  // leaked once and deleted on the server: the remote-tracking ref still says origin has these commits
  f.git("update-ref", "refs/remotes/origin/dev-local", "dev-local");
  refused(f, "dev-local~0:refs/heads/notes");
  // replaced locally by an innocent commit; git sends the real one
  const [tip, first] = [f.git("rev-parse", "dev-local"), f.git("rev-parse", "dev-local~1")];
  f.git("replace", tip, "main");
  f.git("replace", first, "main");
  refused(f, `${tip}:refs/heads/notes`);
});

test("ordinary work goes through: a branch, a tag, HEAD, a deletion, and a clone with no dev-local", (t) => {
  const f = fixture(t);
  const pushed = (...args) => {
    const ran = f.push("origin", ...args);
    assert.ok(ran.ok, ran.err);
  };
  pushed("topic");
  f.git("tag", "v1");
  pushed("v1");
  pushed("HEAD:refs/heads/also");
  pushed("topic@{0 minutes ago}:refs/heads/also");
  assert.deepEqual(f.remote(), [
    "refs/heads/also",
    "refs/heads/main",
    "refs/heads/topic",
    "refs/tags/v1",
  ]);
  pushed(":also");
  f.git("branch", "-D", "dev-local");
  f.git("commit", "--quiet", "--allow-empty", "-m", "more");
  pushed("topic");
});

test("a dev-local that leaked before can be deleted from the remote", (t) => {
  const f = fixture(t);
  f.git("push", "--quiet", "--no-verify", "origin", "dev-local");
  assert.ok(f.remote().includes("refs/heads/dev-local"));
  const ran = f.push("origin", ":dev-local");
  assert.ok(ran.ok, ran.err);
  assert.deepEqual(f.remote(), ["refs/heads/main"]);
});
