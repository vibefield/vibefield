import { chmod, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makePrivateRoot } from "../src/vault/privacy";
import { checkPrivateDescriptor } from "../src/windows-record-acl";

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vf-private-")));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("creates one private empty directory and never repairs or reuses an existing path", async () => {
  const path = join(root, "owner's [vault]");
  const attempts = await Promise.allSettled([makePrivateRoot(path), makePrivateRoot(path)]);
  expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await readdir(path)).toEqual([]);
  if (process.platform !== "win32") expect((await lstat(path)).mode & 0o777).toBe(0o700);
  const existing = join(root, "existing");
  await mkdir(existing);
  if (process.platform !== "win32") await chmod(existing, 0o755);
  const mode = (await lstat(existing)).mode;
  await expect(makePrivateRoot(existing)).rejects.toMatchObject({ code: "EEXIST" });
  expect((await lstat(existing)).mode).toBe(mode);
  await expect(makePrivateRoot(join(root, "missing", "new"))).rejects.toThrow();
});

it("rejects an aliased parent for a private directory", async () => {
  const containing = join(root, "real");
  await mkdir(containing);
  const alias = join(root, "alias");
  await symlink(containing, alias, "junction");
  await expect(makePrivateRoot(join(alias, "child"))).rejects.toThrow(/alias/);
  expect(await readdir(containing)).toEqual([]);
});

it("requires protected user ownership and exactly one explicit full-control grant", () => {
  const sid = "S-1-5-21-111-222-333-1001";
  const key = "O:" + sid + "D:P(A;;FA;;;" + sid + ")";
  const dir = key.replace("P(A;;", "PAI(A;OICI;");
  checkPrivateDescriptor(key, sid, false);
  checkPrivateDescriptor(dir, sid, true);
  for (const descriptor of [
    dir,
    key.replace(sid, "BA"),
    key.replace("D:P", "D:"),
    key.replace("FA", "FR"),
    key.replace("A;;", "A;ID;"),
    key.replace("A;;", "D;;"),
    key + "(A;;FA;;;SY)",
  ])
    expect(() => checkPrivateDescriptor(descriptor, sid, false)).toThrow(/single explicit owner/);
});
