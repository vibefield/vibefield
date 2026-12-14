import { execFile } from "node:child_process";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { assertPrivateKey, makePrivateRoot, protectNewKey } from "../src/vault/privacy";

let root: string;
let key: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vf-private-")));
  key = join(root, "new [key] ' owner");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function writePrivate() {
  const file = await open(key, "wx", 0o600);
  try {
    await protectNewKey(key, file);
    await file.writeFile("test-only");
  } finally {
    await file.close();
  }
}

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

it("validates a private key before writing and rejects aliased parents or extra hard links", async () => {
  const containing = join(root, "real");
  await mkdir(containing);
  const alias = join(root, "alias");
  await symlink(containing, alias, "junction");
  await expect(makePrivateRoot(join(alias, "child"))).rejects.toThrow(/alias/);
  expect(await readdir(containing)).toEqual([]);
  key = join(containing, "key");
  await writePrivate();
  expect((await assertPrivateKey(key)).size).toBe(9n);
  await expect(assertPrivateKey(join(alias, "key"))).rejects.toThrow(/alias/);
  await link(key, join(root, "linked"));
  await expect(assertPrivateKey(key)).rejects.toThrow(/links/);
});

it("checks the open descriptor against the exact empty key before changing permissions", async () => {
  const otherPath = join(root, "unrelated");
  const actual = await open(key, "wx", 0o600);
  const other = await open(otherPath, "wx", 0o600);
  try {
    await expect(protectNewKey(key, other)).rejects.toThrow(/replaced/);
    await actual.writeFile("existing");
    await expect(protectNewKey(key, actual)).rejects.toThrow(/empty/);
    expect(await readFile(key, "utf8")).toBe("existing");
  } finally {
    await actual.close();
    await other.close();
  }
});

it("does not trust an existing key with shared permissions or silently change them", async () => {
  await writePrivate();
  if (process.platform === "win32") {
    const exe = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "icacls.exe");
    await promisify(execFile)(exe, [key, "/grant", "*S-1-1-0:(R)"], { windowsHide: true });
    await expect(assertPrivateKey(key)).rejects.toThrow(/single explicit owner grant/);
  } else {
    await chmod(key, 0o400);
    await assertPrivateKey(key);
    await chmod(key, 0o644);
    await expect(assertPrivateKey(key)).rejects.toThrow(/owner-only/);
    expect((await lstat(key)).mode & 0o777).toBe(0o644);
  }
});

it.skipIf(process.platform !== "darwin")(
  "refuses a macOS allow ACL despite a private mode",
  async () => {
    await writePrivate();
    await promisify(execFile)("/bin/chmod", ["+a", "everyone allow read", key]);
    expect((await lstat(key)).mode & 0o777).toBe(0o600);
    await expect(assertPrivateKey(key)).rejects.toThrow(/extended ACL/);
  },
);
