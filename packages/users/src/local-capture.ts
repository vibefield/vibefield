import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { MADE_APP_VIEW } from "@vibefield/contracts";

const hash = (input: string) => createHash("sha256").update(input).digest("hex");
const hex = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function missing(): never {
  throw new Error("Local capture unavailable");
}

async function metadata(path: string) {
  const entry = await lstat(path, { bigint: true });
  if (!entry.isFile() || entry.nlink !== 1n || entry.size > 4194304n) missing();
  const fd = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const held = await fd.stat({ bigint: true });
    if (
      held.dev !== entry.dev ||
      held.ino !== entry.ino ||
      held.size !== entry.size ||
      held.ctimeNs !== entry.ctimeNs
    )
      missing();
    const contents = await fd.readFile("utf8");
    const after = await lstat(path, { bigint: true });
    if (after.dev !== entry.dev || after.ino !== entry.ino || after.ctimeNs !== entry.ctimeNs)
      missing();
    return contents;
  } finally {
    await fd.close();
  }
}

/** Read-only cross-process check for shell.openMadeApp. The authorized
 * daemon checks its active handle and expected root on both sides. Main
 * independently derives the path and compares the fingerprint. Neither an
 * absolute path nor a lock token is carried over the shell protocol. */
export async function localCaptureReference(profile: string, appId: string, digest: string) {
  if (!hex.test(appId) || !hex.test(digest)) missing();
  const name = join(profile, "storage-vault.v1.json");
  const encoded = await metadata(name);
  const binding = JSON.parse(encoded);
  if (
    binding?.version !== 1 ||
    binding.recovery !== undefined ||
    typeof binding.root !== "string" ||
    !isAbsolute(binding.root) ||
    !Array.isArray(binding.datasets) ||
    !uuid.test(binding.id)
  )
    missing();
  const [dataset, ...duplicates] = binding.datasets.filter(
    (row: { kind?: unknown }) => row?.kind === "history",
  );
  if (
    duplicates.length ||
    !dataset ||
    !uuid.test(dataset.id) ||
    dataset.format !== 1 ||
    dataset.subject !== hash("history\0local")
  )
    missing();
  const root = join(binding.root, "datasets", dataset.id, "derived", "captured");
  const vault = await lstat(binding.root, { bigint: true });
  if (
    !vault.isDirectory() ||
    vault.ino.toString() !== binding.inode ||
    (await realpath(root)) !== root
  )
    missing();
  const lock = await metadata(join(binding.root, "LOCK"));
  const owner = JSON.parse(lock);
  if (!uuid.test(owner.token) || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) missing();
  const dir = await lstat(root, { bigint: true });
  const file = join(root, appId, digest, MADE_APP_VIEW.LOCAL_FILE);
  const leaf = await lstat(file, { bigint: true });
  if (
    !dir.isDirectory() ||
    dir.dev !== vault.dev ||
    !leaf.isFile() ||
    !leaf.ino ||
    leaf.nlink !== 1n ||
    leaf.dev !== dir.dev ||
    (await realpath(file)) !== file
  )
    missing();
  const proof = hash(
    JSON.stringify([
      encoded,
      lock,
      appId,
      digest,
      root,
      ...[dir.dev, dir.ino, leaf.ino, leaf.size, leaf.ctimeNs, leaf.mtimeNs].map(String),
    ]),
  );
  return { root, proof, pid: owner.pid as number };
}
