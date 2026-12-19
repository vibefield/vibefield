// Run only against the completed, independently tested developer stage.
// This offline command never loads a candidate addon or launches a worker.
import { createReadStream } from "node:fs";
import { lstat, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describeVaultPairing, pairingFile, pinnedStage } from "../src/main/vault-pairing.ts";

// Catch common packaging mistakes before sealing. These sentinels do not
// establish provenance or replace the cross-repository integration tests.
async function contains(path, words) {
  if (!(await lstat(path)).isFile()) throw new Error("Expected regular file " + path);
  let previous = Buffer.alloc(0);
  const pending = new Set(words);
  for await (const block of createReadStream(path, { highWaterMark: 512 * 1024 })) {
    const bytes = Buffer.concat([previous, block]);
    for (const word of pending) if (bytes.includes(word)) pending.delete(word);
    if (!pending.size) return;
    previous = bytes.subarray(-128);
  }
  throw new Error("Required managed storage features are missing from " + path);
}

async function run([action, path, pin, ...extra]) {
  if (!path || extra.length || !((action === "seal" && !pin) || (action === "verify" && pin)))
    throw new Error("Use seal DIRECTORY or verify DIRECTORY TRUSTED_SHA256");
  const dir = await realpath(path);
  if (action === "seal") {
    const exe = process.platform === "win32" ? ".exe" : "";
    await contains(join(dir, "bin.cjs"), [
      "--vault",
      "import-check",
      "@vf-capacity/2",
      "sqlite_source_id",
    ]);
    await contains(join(dir, "files-host.cjs"), ["staticIndexSha256"]);
    await contains(join(dir, "field-native" + exe), ["vaultV1", "vaultLease"]);
    await contains(join(dir, "rosettad" + exe), ["@vf-capacity/2", "sqlite_source_id"]);
    await contains(join(dir, "truffle-sidecar" + exe), ["vaultLease", "staticIndexSha256"]);
    const summary = await describeVaultPairing(dir);
    try {
      await writeFile(join(dir, pairingFile), summary.content, {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // Existing seals must match exactly. Never refresh an older stage in place.
    }
    pin = summary.pin;
  }
  await pinnedStage(dir, pin).verify();
  process.stdout.write(pin + "\n");
}
await run(process.argv.slice(2));
