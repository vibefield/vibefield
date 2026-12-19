import { createHash } from "node:crypto";
import { join } from "node:path";
import { APP_DATA_LIMITS, LAYOUT } from "@vibefield/contracts";
import { LoroDoc, LoroMap } from "loro-crdt";
import { APP_RECEIPTS, appDataDocId, validateAppReceipts } from "../app-data-store";
import { directory, entries, readSafe, sha256 } from "./migration-io";

const suffix =
  /^([0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.loro(?:\.last-good)?(?:\.torn-\d+)?$/;
const unknown = () =>
  new Error(
    "An app-data document could not be attributed to a verified account. Supply all previous account IDs or recover the missing index.",
  );

type Snapshot = { kind: "app" | "index"; keys: string[]; rows: number; vector: string };
function inspect(bytes: Buffer): Snapshot {
  const doc = new LoroDoc();
  try {
    const imported = doc.import(bytes);
    if (imported.pending?.size || doc.isShallow()) throw new Error("Incomplete app-data history");
    const version = doc.version();
    let vector: string;
    try {
      vector = sha256(JSON.stringify([...version.toJSON()].sort()));
    } finally {
      version.free();
    }
    const roots = Object.entries(doc.getShallowValue());
    if (roots.some(([, id]) => !id.endsWith(":Map")))
      throw new Error("Unsupported app-data document");
    if (roots.length === 1 && roots[0]?.[0] === "apps") {
      const index = doc.getMap("apps");
      const keys = index.keys().sort();
      if (
        keys.length > APP_DATA_LIMITS.APPS ||
        keys.some((key) => !/^[a-f0-9]{64}$/.test(key) || !Number.isSafeInteger(index.get(key)))
      )
        throw new Error("Invalid app index");
      return { kind: "index", keys, rows: 0, vector };
    }
    validateAppReceipts(doc);
    let rows = 0;
    for (const [key] of roots) {
      if (key === APP_RECEIPTS) continue;
      if (!key.startsWith("c:")) throw new Error("Unexpected app collection");
      const map = doc.getMap(key);
      for (const id of map.keys()) {
        const row = map.get(id);
        if (
          !(row instanceof LoroMap) ||
          typeof row.get("by") !== "string" ||
          typeof row.get("at") !== "string"
        )
          throw new Error("Unreadable app row");
        rows++;
      }
    }
    return { kind: "app", keys: [], rows, vector };
  } catch {
    throw new Error(
      "App-data snapshot could not be verified. Recover the document before continuing.",
    );
  } finally {
    doc.free();
  }
}

type Family = { id: string; files: string[]; snapshot: Snapshot; digest: string };
/** Private import only, with no host registration, synchronization or repair. */
export type AppSnapshotObserver = (
  id: string,
  kind: "index" | "app",
  digest: string,
  rows: number,
) => void;
async function families(root: string, observe?: AppSnapshotObserver): Promise<Family[]> {
  const names = await entries(root);
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const id = suffix.exec(name)?.[1];
    if (!id)
      throw new Error("Unrecognized or pending app-data file. Finish recovery before migration.");
    const files = groups.get(id) ?? [];
    files.push(name);
    groups.set(id, files);
  }
  const result: Family[] = [];
  for (const [id, files] of groups) {
    if (!files.includes(id + ".loro"))
      throw new Error("Missing current app-data snapshot. Repair before migration.");
    const hash = createHash("sha256");
    let snapshot: Snapshot | undefined;
    for (const name of files) {
      const bytes = await readSafe(join(root, name), 256 * 1024 * 1024);
      const digest = sha256(bytes);
      hash.update(JSON.stringify([name, digest]));
      // Torn evidence is copied and hashed, never opened as the live document.
      if (name.includes(".torn-")) continue;
      const current = inspect(bytes);
      if (name === id + ".loro") observe?.(id, current.kind, digest, current.rows);
      if (snapshot && snapshot.kind !== current.kind)
        throw new Error("App-data recovery type mismatch");
      snapshot ??= current; // The current file sorts before its recovery siblings.
    }
    if (!snapshot) throw new Error("Only torn app-data evidence remains. Repair before migration.");
    hash.update(JSON.stringify(snapshot));
    result.push({ id, files, snapshot, digest: hash.digest("hex") });
  }
  return result;
}

/** The key hashes an account's index lists, read as its check reads it. */
export async function indexedApps(root: string, index: string): Promise<string[]> {
  const found = inspect(await readSafe(join(root, `${index}.loro`), 256 * 1024 * 1024));
  if (found.kind !== "index") throw unknown();
  return found.keys;
}

function report(group: Family[]) {
  const rows = group.reduce((total, row) => total + row.snapshot.rows, 0);
  const digest = sha256(JSON.stringify(group.map((item) => item.digest).sort()));
  return { documents: group.length, rows, digest };
}

function expectedDocs(index: Family, account: string) {
  if (index.id !== appDataDocId("index", account)) throw unknown();
  return new Set(index.snapshot.keys.map((hash) => appDataDocId("app", account, hash)));
}

export async function verifyAppData(root: string, account?: string, observe?: AppSnapshotObserver) {
  await directory(root);
  const group = await families(root, observe);
  if (group.length === 0) return report(group);
  const indexes = group.filter((row) => row.snapshot.kind === "index");
  const index = indexes[0];
  if (!index || indexes.length !== 1) throw unknown();
  if (index.snapshot.keys.length !== group.length - 1)
    throw new Error(
      "The app index and document count differ. Recover missing snapshots before continuing.",
    );
  if (account !== undefined) {
    const expected = expectedDocs(index, account);
    for (const item of group) if (item !== index && !expected.delete(item.id)) throw unknown();
    if (expected.size) throw unknown();
  }
  return report(group);
}

export async function appDataGroups(profile: string, candidates: readonly string[]) {
  const all = await families(join(profile, ...LAYOUT.DOCS_DIR, ".app-data"));
  const byId = new Map(all.map((row) => [row.id, row]));
  const result = [];
  for (const account of new Set(candidates)) {
    if (!/^(?:login|local):[^\p{Cc}]{1,512}$/u.test(account)) throw new Error("Invalid account ID");
    const index = byId.get(appDataDocId("index", account));
    if (!index) continue;
    if (index.snapshot.kind !== "index") throw unknown();
    byId.delete(index.id);
    const group = [index];
    for (const id of expectedDocs(index, account)) {
      const doc = byId.get(id);
      if (doc?.snapshot.kind !== "app")
        throw new Error(
          "The app index is missing a verified document. Repair the account before continuing.",
        );
      group.push(doc);
      byId.delete(id);
    }
    result.push({ account, files: group.flatMap((item) => item.files).sort(), ...report(group) });
  }
  if (byId.size) throw unknown();
  return result;
}
