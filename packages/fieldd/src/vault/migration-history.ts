import { execFile } from "node:child_process";
import { basename, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { LAYOUT } from "@vibefield/contracts";
import { directory, entries, exists, readSafe, sha256 } from "./migration-io";

const execFileAsync = promisify(execFile);
type Family = {
  version: 1;
  digest: string;
  contentDigest: string;
  entries: string[];
  files: number;
  bytes: number;
  stores: unknown[];
  /** History's own recovery archives, beside its stores. */
  archives?: unknown;
};
const failed = () =>
  new Error(
    "Rosetta could not verify the closed History family. Check the daemon version, enrollment and storage health.",
  );

export async function inspect(
  bin: string,
  root: string,
  enrollment: string | undefined,
  expectedDigest?: string,
) {
  await directory(root);
  if (!isAbsolute(bin)) throw new Error("Use an absolute path for FIELDD_ROSETTAD_BIN");
  const args = [
    expectedDigest ? "rebind-family" : "verify-family",
    "--db",
    join(root, "rosetta.db"),
    ...(enrollment ? ["--enroll", enrollment] : []),
    ...(expectedDigest ? ["--expect-digest", expectedDigest] : []),
    "--json",
  ];
  let result: Family;
  try {
    // Segregate engine diagnostics. The CLI never echoes an enrollment or a raw ledger.
    const { stdout } = await execFileAsync(bin, args, {
      maxBuffer: 8 * 1024 * 1024,
      encoding: "utf8",
      windowsHide: true,
    });
    result = JSON.parse(stdout);
  } catch {
    throw failed();
  }
  if (
    result?.version !== 1 ||
    typeof result.digest !== "string" ||
    !/^[0-9a-f]{64}$/.test(result.digest) ||
    typeof result.contentDigest !== "string" ||
    !/^[0-9a-f]{64}$/.test(result.contentDigest) ||
    !Array.isArray(result.entries) ||
    !Array.isArray(result.stores) ||
    !Number.isSafeInteger(result.files) ||
    result.files < 0 ||
    !Number.isSafeInteger(result.bytes) ||
    result.bytes < 0 ||
    new Set(result.entries).size !== result.entries.length ||
    result.entries.some(
      (name) =>
        typeof name !== "string" ||
        name !== basename(name) ||
        /[\\:\p{Cc}]/u.test(name) ||
        !isFamily(name),
    )
  )
    throw failed();
  return result;
}

const isFamily = (name: string) =>
  name.startsWith("rosetta.db") || name.startsWith("rosetta.ledger") || name === "recovery";

export async function closedHistory(profile: string, rosettadBin?: string) {
  const source = join(profile, ...LAYOUT.INDEX_DIR);
  const enrollmentPath = join(profile, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  const enrollment = (await exists(enrollmentPath)) ? enrollmentPath : undefined;
  const enrollmentDigest = enrollment
    ? sha256(await readSafe(enrollment, 16 * 1024 * 1024))
    : undefined;
  const names = (await entries(source)).filter(
    (name) => isFamily(name) && name !== "rosetta.db.lock",
  );
  if (!names.length && !enrollment) return undefined;
  const bin = rosettadBin ?? process.env["FIELDD_ROSETTAD_BIN"];
  if (!bin) throw new Error("History migration requires a compatible FIELDD_ROSETTAD_BIN");
  const original = await inspect(bin, source, enrollment);
  if (
    names.some((name) => !original.entries.includes(name)) ||
    names.length !== original.entries.length
  )
    throw failed();
  return {
    source,
    entries: original.entries,
    stores: original.stores.length,
    digest: original.digest,
    async verifyCopy(target: string) {
      // Receipts include absolute paths. Only Rosetta rewrites staged receipts,
      // and only after matching the original family digest.
      const rebound = await inspect(bin, target, enrollment, original.digest);
      const verified = await inspect(bin, target, enrollment);
      const current = await inspect(bin, source, enrollment);
      const now = (await exists(enrollmentPath))
        ? sha256(await readSafe(enrollmentPath, 16 * 1024 * 1024))
        : undefined;
      if (
        current.digest !== original.digest ||
        now !== enrollmentDigest ||
        verified.digest !== rebound.digest ||
        original.contentDigest !== current.contentDigest ||
        original.contentDigest !== rebound.contentDigest ||
        original.contentDigest !== verified.contentDigest ||
        verified.stores.length !== original.stores.length
      )
        throw failed();
    },
  };
}
