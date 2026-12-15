import { join } from "node:path";
import { canonicalJson } from "@vibefield/contracts";
import { LoroDoc, LoroMap } from "loro-crdt";
import { appDataDocId, validateAppReceipts } from "../app-data-store";
import type { AppSnapshotObserver } from "./migration-app-data";
import { readSafe, sha256 } from "./migration-io";

type Document = { file: string; kind: "app" | "index"; digest: string };
type Account = Map<string, Document>;

async function payload(doc: Document) {
  const body = await readSafe(doc.file, 256 * 1024 * 1024, true);
  if (sha256(body) !== doc.digest) throw new Error("App evidence changed during recovery review");
  return body;
}

function visible(doc: LoroDoc) {
  const rows = new Map<string, string>();
  for (const name of Object.keys(doc.getShallowValue())) {
    if (!name.startsWith("c:")) continue;
    const collection = doc.getMap(name);
    for (const id of collection.keys()) {
      const row = collection.get(id);
      if (!(row instanceof LoroMap)) throw new Error("Unreadable app row");
      rows.set(JSON.stringify([name, id]), sha256(canonicalJson(row.toJSON())));
    }
  }
  return rows;
}

function order(recovered: LoroDoc, reference: LoroDoc) {
  const a = recovered.oplogVersion(),
    b = reference.oplogVersion();
  try {
    return a.compare(b);
  } finally {
    a.free();
    b.free();
  }
}

function load(doc: LoroDoc, bytes: Uint8Array) {
  if (doc.import(bytes).pending?.size || doc.isShallow())
    throw new Error("Incomplete Loro history");
}

function counts() {
  return {
    matchingAccounts: 0,
    accountsOnlyInBackup: 0,
    accountsOnlyInReference: 0,
    documentsOnlyInBackup: 0,
    documentsOnlyInReference: 0,
    // Only authenticated, byte-identical snapshots count as equal.
    equal: 0,
    matchingFrontierDifferentSnapshot: 0,
    referenceAhead: 0,
    backupAhead: 0,
    concurrent: 0,
    rowsAbsentFromReference: 0,
    rowsMissingFromBackup: 0,
    rowsChangedInReference: 0,
    rowsRemovedByMerge: 0,
    rowsReintroducedByMerge: 0,
    rowsRemovedFromBackupByMerge: 0,
    rowsRemovedFromReferenceByMerge: 0,
    rowsReintroducedIntoBackupByMerge: 0,
    rowsReintroducedIntoReferenceByMerge: 0,
  };
}

// Compare full histories in both directions without registering a document,
// writing a snapshot, or contacting peers. A missing row alone is ambiguous.
// Report what a merge would remove or expose, independently of wall clocks.
async function compareDocument(a: Document, b: Document, change: ReturnType<typeof counts>) {
  if (a.kind !== b.kind) throw new Error("App document identity mismatch");
  if (a.digest === b.digest) {
    change.equal++;
    return;
  }
  const saved = await payload(a),
    current = await payload(b);
  const left = new LoroDoc(),
    right = new LoroDoc();
  try {
    load(left, saved);
    load(right, current);
    switch (order(left, right)) {
      case 0:
        // Re-encoding or divergent operations under a reused peer ID may
        // share a frontier and even converge to the same visible records.
        change.matchingFrontierDifferentSnapshot++;
        break;
      case -1:
        change.referenceAhead++;
        break;
      case 1:
        change.backupAhead++;
        break;
      default:
        change.concurrent++;
    }
    const before = visible(left),
      other = visible(right);
    load(left, current);
    // Never allow a later edit to silently replace a receipt already in
    // the other copy. Verify against both original states.
    if (a.kind === "app") validateAppReceipts(left, right);
    load(right, saved);
    if (order(left, right) !== 0 || canonicalJson(left.toJSON()) !== canonicalJson(right.toJSON()))
      throw new Error("App history did not converge");
    if (a.kind === "app") {
      const original = new LoroDoc();
      try {
        load(original, saved);
        validateAppReceipts(left, original);
      } finally {
        original.free();
      }
    }
    const merged = visible(left);
    // Totals count each affected row once, independent of which backup
    // the operator selected first. Side counts show who would lose or
    // regain it. A row present on just one side can also be a new write.
    for (const [id, value] of before) {
      if (!other.has(id)) change.rowsAbsentFromReference++;
      else if (other.get(id) !== value) change.rowsChangedInReference++;
      if (!merged.has(id)) {
        change.rowsRemovedFromBackupByMerge++;
        change.rowsRemovedByMerge++;
      }
    }
    for (const id of other.keys()) {
      if (!before.has(id)) change.rowsMissingFromBackup++;
      if (!merged.has(id)) {
        change.rowsRemovedFromReferenceByMerge++;
        if (!before.has(id)) change.rowsRemovedByMerge++;
      }
    }
    for (const id of merged.keys()) {
      if (!before.has(id)) change.rowsReintroducedIntoBackupByMerge++;
      if (!other.has(id)) change.rowsReintroducedIntoReferenceByMerge++;
      if (!before.has(id) || !other.has(id)) change.rowsReintroducedByMerge++;
    }
  } catch {
    throw new Error("App histories or write receipts could not be reconciled");
  } finally {
    left.free();
    right.free();
  }
}

async function checkAccount(account: string, docs: Account) {
  const index = docs.get(appDataDocId("index", account));
  if (index?.kind !== "index") throw new Error("No verified account index in this backup");
  const doc = new LoroDoc();
  try {
    load(doc, await payload(index));
    const names = doc.getMap("apps").keys();
    if (
      !names.length ||
      names.length !== docs.size - 1 ||
      names.some((name) => docs.get(appDataDocId("app", account, name))?.kind !== "app")
    )
      throw new Error("Unverified account documents");
  } finally {
    doc.free();
  }
}

export class RecoveryApps {
  private readonly accounts = new Map<string, Account>();
  private rows = 0;
  private documents = 0;
  collect(subject: string, root: string): AppSnapshotObserver {
    if (this.accounts.has(subject)) throw new Error("Duplicate app account");
    const docs: Account = new Map();
    this.accounts.set(subject, docs);
    return (id, kind, digest, rows) => {
      docs.set(id, { file: join(root, id + ".loro"), digest, kind });
      if (kind === "app") this.documents++;
      this.rows += rows;
    };
  }

  inventory() {
    return {
      accounts: this.accounts.size,
      indexes: [...this.accounts.values()].filter((docs) => docs.size).length,
      documents: this.documents,
      rows: this.rows,
    };
  }

  async compare(other: RecoveryApps, peerAccount?: string) {
    const change = counts();
    if (peerAccount !== undefined) {
      if (!/^login:[^\p{Cc}]{1,512}$/u.test(peerAccount))
        throw new Error("A linked peer account is required");
      const subject = sha256("app-data\0" + peerAccount);
      const first = this.accounts.get(subject),
        second = other.accounts.get(subject);
      if (!first || !second) throw new Error("The selected account is not present in both backups");
      await checkAccount(peerAccount, first);
      await checkAccount(peerAccount, second);
      await compareAccount(first, second);
      return change;
    }
    for (const [subject, first] of this.accounts) {
      const second = other.accounts.get(subject);
      if (!second) {
        change.accountsOnlyInBackup++;
        change.documentsOnlyInBackup += first.size;
        continue;
      }
      await compareAccount(first, second);
    }
    for (const [subject, second] of other.accounts)
      if (!this.accounts.has(subject)) {
        change.accountsOnlyInReference++;
        change.documentsOnlyInReference += second.size;
      }
    return change;

    async function compareAccount(first: Account, second: Account) {
      change.matchingAccounts++;
      for (const [id, doc] of first) {
        const reference = second.get(id);
        if (reference) await compareDocument(doc, reference, change);
        else change.documentsOnlyInBackup++;
      }
      for (const id of second.keys()) if (!first.has(id)) change.documentsOnlyInReference++;
    }
  }
}
