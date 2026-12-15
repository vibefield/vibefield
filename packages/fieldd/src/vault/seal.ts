import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, lstat, open, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { Decrypter, Encrypter, generateX25519Identity, identityToRecipient } from "age-encryption";
import { directory, fingerprint, readSafe } from "./migration-io";
import { assertPrivateKey, createPrivateKey } from "./privacy";

const magic = Buffer.from("VFBACKUP1\n");
const tagSize = 32;
type RecoveryKey = { identity: string; auth: Buffer };
export async function syncDirectory(path: string) {
  if (process.platform === "win32") return;
  const dir = await open(path, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

export async function writeChunk(file: FileHandle, bytes: Uint8Array) {
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await file.write(bytes, offset, bytes.length - offset);
    if (!bytesWritten) throw new Error("Short write");
    offset += bytesWritten;
  }
}

export async function createRecoveryKey(path: string) {
  await directory(dirname(path));
  const record = {
    version: 1,
    identity: await generateX25519Identity(),
    auth: randomBytes(32).toString("hex"),
  };
  const file = await createPrivateKey(path);
  try {
    await writeChunk(file, Buffer.from(`${JSON.stringify(record)}\n`));
    await file.sync();
  } finally {
    await file.close();
  }
  await syncDirectory(dirname(path));
  await recoveryKey(path);
  return { created: true };
}

export async function recoveryKey(path: string): Promise<RecoveryKey> {
  const before = await assertPrivateKey(path);
  try {
    const { version, identity, auth } = JSON.parse((await readSafe(path, 4096)).toString("utf8"));
    if (
      version !== 1 ||
      typeof identity !== "string" ||
      !identity.startsWith("AGE-SECRET-KEY-1") ||
      typeof auth !== "string" ||
      !/^[0-9a-f]{64}$/.test(auth)
    )
      throw new Error();
    if (fingerprint(await lstat(path, { bigint: true })) !== fingerprint(before)) throw new Error();
    await identityToRecipient(identity);
    return { identity, auth: Buffer.from(auth, "hex") };
  } catch {
    throw new Error("Invalid recovery key");
  }
}

function source(chunks: AsyncGenerator<Uint8Array>) {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const result = await chunks.next();
        if (result.done) controller.close();
        else controller.enqueue(result.value);
      },
      async cancel() {
        await chunks.return(undefined);
      },
    },
    { highWaterMark: 0 },
  );
}

async function* consume(input: ReadableStream<Uint8Array>) {
  const reader = input.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield value;
    }
  } finally {
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}

/** age protects the streaming payload. The separate recovery-key MAC covers
 * the entire envelope before even the age header is parsed. Possession of the
 * recipient address alone grants no ability to forge a recovery file. */
export async function seal(path: string, key: RecoveryKey, chunks: AsyncGenerator<Uint8Array>) {
  const enc = new Encrypter();
  enc.addRecipient(await identityToRecipient(key.identity));
  const mac = createHmac("sha256", key.auth).update(magic);
  const file = await open(path, "wx", 0o600);
  let identity: { dev: bigint; ino: bigint } | undefined;
  try {
    try {
      identity = await file.stat({ bigint: true });
      await writeChunk(file, magic);
      for await (const bytes of consume(await enc.encrypt(source(chunks)))) {
        mac.update(bytes);
        await writeChunk(file, bytes);
      }
      await writeChunk(file, mac.digest());
      await file.sync();
      return await file.stat({ bigint: true });
    } finally {
      await file.close();
    }
  } catch (error) {
    if (identity) await unlinkOwned(path, identity).catch(() => {});
    throw error;
  } finally {
    await chunks.return(undefined);
  }
}

export async function unlinkOwned(path: string, owned: { dev: bigint; ino: bigint }) {
  await directory(dirname(path));
  const entry = await lstat(path, { bigint: true });
  if (!entry.isFile() || entry.dev !== owned.dev || entry.ino !== owned.ino)
    throw new Error("Temporary file changed");
  await unlink(path);
}

async function* range(file: FileHandle, start: number, end: number) {
  for (let offset = start; offset < end; ) {
    const bytes = Buffer.allocUnsafe(Math.min(256 * 1024, end - offset));
    const length = (await file.read(bytes, 0, bytes.length, offset)).bytesRead;
    if (!length) throw new Error("Truncated backup");
    yield bytes.subarray(0, length);
    offset += length;
  }
}

export async function* unseal(path: string, key: RecoveryKey) {
  await directory(dirname(path));
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.size <= BigInt(magic.length + tagSize) || info.size > 9n * 1024n ** 4n)
    throw new Error("Invalid backup size or type");
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  const end = Number(info.size) - tagSize;
  async function check() {
    if (
      fingerprint(await file.stat({ bigint: true })) !== fingerprint(info) ||
      fingerprint(await lstat(path, { bigint: true })) !== fingerprint(info)
    )
      throw new Error("Backup file changed");
  }
  try {
    await check();
    const header = Buffer.alloc(magic.length);
    const tag = Buffer.alloc(tagSize);
    if (
      (await file.read(header, 0, header.length, 0)).bytesRead !== header.length ||
      !header.equals(magic) ||
      (await file.read(tag, 0, tagSize, end)).bytesRead !== tagSize
    )
      throw new Error("Unrecognized backup");
    const mac = createHmac("sha256", key.auth);
    for await (const part of range(file, 0, end)) mac.update(part);
    if (!timingSafeEqual(mac.digest(), tag))
      throw new Error("Recovery key or backup authentication failed");
    await check();
    const dec = new Decrypter();
    dec.addIdentity(key.identity);
    yield* consume(await dec.decrypt(source(range(file, magic.length, end))));
    await check();
  } finally {
    await file.close();
  }
}
