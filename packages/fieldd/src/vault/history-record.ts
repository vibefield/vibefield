import { lstat, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { IndexEnrollmentRecordV2, LAYOUT } from "@vibefield/contracts";
import { readSafe, syncDirectory } from "./migration-io";
import { Refusal } from "./refusal";

// THE IMPORTING PROFILE'S HISTORY RECORD (2026-12-19). History's record in the profile (`index/enrollment.json`, kept
// by fieldd's index-record.ts) names the stores of the vault's History that are read, the agents brought in, the Agent
// Profiles' roots and what was cleared. An export never carries one (export.ts), and the one the importing profile's
// first start wrote names none of the stores that came: kept, it would have History serve every one of them retired,
// unmeasured and in no bulk.
//
// So an import makes it LOST, as its commit makes the vault the profile's: it goes in the first step after the commit,
// and nothing starts on the vault before that step is done (the receipt stands until it is, and a start's settling
// finishes it). The next start then takes the road that already exists for a lost record (index-record.ts): it is
// seeded from History's own list of the stores it finds, so the Sparks' and This Mac's stores that came are named again
// at their generations, and the agents read as not brought in. An outside agent's store that came stays unnamed until
// the person brings that agent in here: which agents History reads is a computer's answer, and it does not travel.
//
// Only a record that names nothing goes: what a first start writes before anything is brought in. One that names
// anything (a store, an agent brought in, a profile's root, a retired root, a deletion, a clear), or that cannot be
// read as a record, is the person's: the import is refused rather than drop it. The setup's order brings no agent in
// before its Storage step, but a person can go back to it from History once they have brought one in, so nothing here
// depends on it.
//
// The refusal has a cause of its own, `history-set-up`, never the vault's `not-empty`: it is History on this computer,
// not the vault, that holds something (2026-12-19). The look at a chosen folder (`import-check`) asks it too, so the
// person is told when they choose, before anything is paused; the import asks it again, as the first of its checks.

const recordOf = (profile: string) => join(profile, ...LAYOUT.INDEX_ENROLLMENT_FILE);

/** The keys a record that names nothing holds, each list in it empty. */
const NAMING_NOTHING = new Set([
  "format",
  "stores",
  "delete",
  "brought_in",
  "retired",
  "generations",
  "updated_at",
  "seed_owed",
]);

/** What the profile holds of History's record: none, one that names nothing, or the person's. */
async function standing(profile: string): Promise<"none" | "nothing" | "named"> {
  const path = recordOf(profile);
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "none";
    return "named";
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse((await readSafe(path, 1024 * 1024)).toString("utf8"));
  } catch {
    // a folder or a link at its place, a file too big or no JSON: nothing says it names nothing
    return "named";
  }
  const read = IndexEnrollmentRecordV2.safeParse(parsed);
  if (!read.success) return "named";
  const record = read.data;
  const nothing =
    Object.keys(record).every((key) => NAMING_NOTHING.has(key)) &&
    record.stores.length === 0 &&
    (record.delete ?? []).length === 0 &&
    (record.brought_in ?? []).length === 0 &&
    (record.retired ?? []).length === 0 &&
    Object.keys(record.generations ?? {}).length === 0;
  return nothing ? "nothing" : "named";
}

/** Refuses an import while History's record in the profile names anything: it is never dropped. */
export async function assertHistoryRecordNamesNothing(profile: string) {
  if ((await standing(profile)) === "named")
    throw new Refusal("history-set-up", "History's record here names something of the person's");
}

/** History's record goes when it names nothing, so the next start takes the road of a lost record. One that names
 * something stays: the import refused it before anything was made, and nothing writes the profile while its vault is
 * held or before a start's settling, so none reaches here. */
export async function loseHistoryRecord(profile: string) {
  if ((await standing(profile)) !== "nothing") return;
  await unlink(recordOf(profile));
  await syncDirectory(dirname(recordOf(profile)));
}
