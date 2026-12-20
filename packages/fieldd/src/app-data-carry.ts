import { link, lstat, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { appDataDocId } from "./app-data-store";
import { indexedApps } from "./vault/migration-app-data";
import { syncDirectory } from "./vault/migration-io";

// THE APP RECORDS A PERSON KEPT BEFORE THEY LINKED A LOGIN COME WITH THEM, ONCE (2026-12-19). An app's records are
// named from the account (app-data-store.ts `appDataDocId`): this desktop's own while it is unlinked, the login's after
// a link. The first time a login is linked here its records hold nothing on this desktop, and what the person kept
// before (an import at setup brings it all under the unlinked account) would stay out of reach. So at the link, as the
// library carries the project records (library-doc.ts `carryLocalProjects`), the unlinked account's index and every
// app document it lists take the names the login's would have: the renaming an import makes (vault/import.ts).
//
// Only into a login that holds no records of its own here: never over a document it has, and never twice, since the
// records leave the unlinked account as they go. A login holds an index here when any file of it is there, its recovery
// copy alone included (2026-12-19). A document the index does not list stays where it is. Every file of a document gets
// its new name before any loses the old one, and the index goes last, so a carry that was stopped goes on where it
// stopped at the next mount (a file still one under both names says where), and one that would write over anything
// stops before it moves a file.

const named =
  /^([0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(\.loro(?:\.last-good)?(?:\.torn-\d+)?)$/;

/** One account's records: the account, and the folder its documents are kept in. */
export type AppDataSide = { account: string; root: string };

/** The files of each document in a folder, by the document's id: the recovery copies beside it, then its `.loro`, in
 * the order a carry moves them, so a document whose `.loro` has its new name has all of them. */
async function documents(root: string) {
  const found = new Map<string, string[]>();
  for (const name of (await readdir(root).catch(() => [] as string[])).sort()) {
    const match = named.exec(name);
    if (!match) continue;
    const [, id, suffix] = match as unknown as [string, string, string];
    const files = found.get(id) ?? [];
    if (suffix === ".loro") files.push(suffix);
    else files.unshift(suffix);
    found.set(id, files);
  }
  return found;
}
const current = (files: readonly string[] | undefined) => files?.includes(".loro") === true;

/** Whether two names are the same file: a carry that stopped made the new name and had not removed the old one. */
async function same(a: string, b: string) {
  const [one, other] = await Promise.all([
    lstat(a, { bigint: true }),
    lstat(b, { bigint: true }).catch(() => undefined),
  ]);
  return other !== undefined && one.dev === other.dev && one.ino === other.ino;
}

/** Carries the records of `from` (the unlinked account) into `to` (the login just linked), and answers how many
 * documents went. Nothing when `to` holds an index of its own, when `from` holds none, or when `to` holds a document
 * this carry did not bring. */
export async function carryUnlinkedAppData(from: AppDataSide, to: AppDataSide): Promise<number> {
  if (from.account === to.account) return 0;
  const fromIndex = appDataDocId("index", from.account);
  const toIndex = appDataDocId("index", to.account);
  const theirs = await documents(to.root);
  const ours = await documents(from.root);
  const index = theirs.get(toIndex);
  if (index) {
    const left = ours.get(fromIndex) ?? [];
    const linked: string[] = [];
    for (const suffix of left)
      if (await same(join(from.root, fromIndex + suffix), join(to.root, toIndex + suffix)))
        linked.push(suffix);
    // The login's own, or carried whole: nothing is one under both names.
    if (!linked.length) return 0;
    // Carried, and stopped before the index's old names went: they go.
    if (current(index) && linked.length === left.length) {
      for (const suffix of linked) await unlink(join(from.root, fromIndex + suffix));
      return 0;
    }
    // Stopped while the index took its new names: the carry goes on.
  }
  if (!current(ours.get(fromIndex))) return 0;
  /** Each document's id and the id it takes, the index first. */
  const names = new Map<string, string>([[fromIndex, toIndex]]);
  for (const hash of await indexedApps(from.root, fromIndex))
    names.set(appDataDocId("app", from.account, hash), appDataDocId("app", to.account, hash));
  // Only what an earlier carry of these same records brought may be there, and never in the way of a file of them.
  const brought = new Set(names.values());
  for (const id of theirs.keys()) if (!brought.has(id)) return 0;
  for (const [id, next] of names)
    for (const suffix of ours.get(id) ?? []) {
      const there = join(to.root, next + suffix);
      if (theirs.get(next)?.includes(suffix) && !(await same(join(from.root, id + suffix), there)))
        return 0;
    }
  let carried = 0;
  for (const [id, next] of [...names].reverse()) {
    const suffixes = ours.get(id);
    if (!suffixes) continue;
    const pairs = suffixes.map((suffix): [string, string] => [
      join(from.root, id + suffix),
      join(to.root, next + suffix),
    ]);
    for (const [was, now] of pairs) if (!(await same(was, now))) await link(was, now);
    for (const [was] of pairs) await unlink(was);
    carried++;
  }
  await syncDirectory(to.root);
  if (from.root !== to.root) await syncDirectory(from.root);
  return carried;
}
