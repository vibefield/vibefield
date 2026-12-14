import { createHmac, randomBytes } from "node:crypto";
import {
  AGENT_CATALOG_READERS,
  type AgentCatalogReaders,
  type BulkId,
  bulkIdOf,
  bulkIdParts,
  type ComposeSparkHistoryCount,
  type ComposeSparkHistoryRow,
  type ComposeSparksHistoryResult,
  HISTORY_CLEAR_REFUSALS,
  type IndexBulk,
  type IndexBulkState,
  IndexBulksResult,
  type IndexClearedFigures,
  type IndexDiscovery,
  NATIVE_PROFILE_SET_ID,
  ROSETTA_STORE_NAMES,
  type SparkRecord,
  type StoreRow,
  type StoreSessionRow,
  type StoresResponse,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type {
  BulkDef,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "./history-ports";
import { generationOfName, placeOf } from "./index-sets";
import { RpcCallError } from "./native-link";

// HR-V4 (2026-11-26; S16 items 1 and 7, S15.7): HISTORY'S BULKS, READ. A bulk is one unit of History the person keeps
// or clears on its own (S15.1): for each agent on This Mac what ran in VibeField (`ran:<kind>`) and, once brought in,
// what was done outside it (`out:<kind>`); one per Agent Profile (`profile:<set>`); and the sparks' own (`sparks`).
// Each is one store of rosetta's. This file answers the two reads a desktop window asks (`index.bulks`,
// `compose.sparks.history`) from the record's model, rosetta's list of stores and the roll call, through the ports of
// `history-ports.ts` alone, so it is built and tested over fakes before the record's model and the doors exist.
//
// What a read never does: it changes nothing, it reads no agent's file, and it never says "nothing" where it cannot
// say: a bulk whose store rosetta does not answer for reads `unavailable`, one still being read `reading` with its
// figures `null`, and the figure of everything kept (`keptBytes`) is `null` while any part of it is unmeasured. "Nothing
// to clear" is read from the bulks, never from a kept figure of 0.

/** One spark as the reads need it: its id, its home folder (its agent's cwd), when its history was last cleared. */
export type SparkFacts = Pick<SparkRecord, "id" | "folder" | "historyClearedAt">;

type VaultSpace = NonNullable<IndexBulksResult["vaultSpace"]>;

/** The vault can also return reservations and other local details. Select
 * only the three display fields. An unavailable volume never means zero. */
function readVaultSpace(read: () => VaultSpace): VaultSpace | null {
  try {
    const { free, total, low } = read();
    return IndexBulksResult.shape.vaultSpace.parse({ free, total, low }) ?? null;
  } catch {
    return null;
  }
}

export interface HistoryBulksOptions {
  /** Only supplied for a vault. The two callbacks belong to the same user and attachment as the record. */
  readonly managed?: { checkStorage(): void; enrollment(): string | null };
  /** the record's model: the bulks, their stores, the unfinished clears */
  readonly record: BulkRecordPort;
  /** rosetta's store routes (S2 to S4), on the index service */
  readonly client: StoreClientPort;
  /** the roll call (`IndexService.discoveries`): each agent's own folder counted without opening a file */
  census(): Promise<readonly IndexDiscovery[]>;
  /** the sparks that exist (`SparkStore.list`); throws when the store cannot be read */
  sparks(): readonly SparkFacts[];
  /** the sparks' homes folder (LAYOUT.SPARK_HOMES_DIR under the user root), as spelled and as realpath'd */
  readonly homes: readonly string[];
  /** bytes a store being read has streamed so far, from the status's runtimes of that store; `null` when the status
   * does not say (a daemon whose runtimes name no store) */
  readingOf?(store: string): number | null;
  /** the catalog (default: THE table's readers): a row's kind mapped to its agent, the agent's own root */
  readonly catalog?: AgentCatalogReaders;
  readonly logger?: Logger;

  // ── the clears ──

  /** the marks record (S14): a clear's tombs, written durably before the record changes */
  readonly marks: MarksPort;
  /** the runs live now, by the bulk their current session belongs to (the daemon wires it over the runtime) */
  readonly runs: LiveRunsPort;
  now(): Date;
}

/** One tomb a clear is about to write, with the bulk and the store it names (S14.1, S15.3 I8). */
export interface ClearTomb {
  readonly agent: string;
  readonly session: string;
  readonly set?: string;
  readonly bulk: BulkId;
  readonly store: string;
}

/** What became of a profile's history when the profile was deleted (S16 item 5). */
export interface ProfileHistoryEnd {
  readonly state: "cleared" | "kept" | "none";
  readonly sessions?: number;
  readonly bytes?: number | null;
}

/** The Sparks bulk's clear, as `spark-history-clear.ts` runs it (S16 item 8): it refuses as step 2 does, stops the
 * sparks' runs itself, then commits steps 3 to 7. Handed to its work under the clears' one lock. */
export interface SparksBulkSteps {
  /** step 2 without its running rule: `splitting`, then `reading` (the runs not settled, the store not live and
   * ready; or no sparks store in the record while a spark's session is marked, or while rosetta serves a retired
   * store of the sparks' name); then the record tried with no rows, with no condition (S15.7 as amended
   * 2026-11-28), whose refusal answers as every clear's try does (`not-read`, `unseeded`, `bulk-unknown`:
   * `reading`; a rule of the render's: `clear-failed`). With no sparks store in the record the clear is always
   * refused here (`bulk-unknown`, or `reading` should the try stand): there is no store to read. Changes nothing,
   * and is asked before any run is stopped. */
  refuseUnready(): Promise<void>;
  /** A wake can change enrollment after the initial checks. Verify again before stopping any run. */
  confirmBeforeStop(): void;
  /** steps 3 to 7 for the Sparks bulk, at `at`. Asked only after `refuseUnready` stood, so the record names the
   * sparks' store. `beforeTombs` runs once step 3 has read the store, before the try and the tombs, and from it
   * nothing awaits until the tombs are durable: the Sparks clear looks at the sparks' runs once more there and throws
   * its refusal, which changes nothing (HR-V4, 2026-11-28). `afterTombs` runs once the tombs are durable and before
   * the record changes: the clear is committed from there, and the sparks' own half must not wait for the publish,
   * since a spark woken on the session the tombs name would revive it (S14.1) and the next render would read it back
   * (HR-V4, 2026-11-27). It is handed the time the marks record gave the tombs (the latest), which the sparks' records
   * take as the clear's date, so I8's finish can tell a spark this clear recorded from one it did not
   * (`SparksOwnHalf.committed`), and `tombed` true. When it throws then, a spark may still hold a session the tombs
   * name: the record is not changed, the clear answers `clearing` and stays committed, and I8 finishes it (HR-V4,
   * 2026-11-27, 2026-11-28).
   *
   * A plan that tombs nothing (the store lists nothing and no live mark is the sparks': after any Sparks clear,
   * until a spark talks again) writes no tomb, so nothing commits the clear and I8 has nothing to finish (HR-V4,
   * 2026-11-28). `afterTombs` is then handed the clear's own time and `tombed` false, at the same point; it throws
   * only before it changed anything, and that answers `clear-failed`. What it could not do past that point holds no
   * publish: no tomb names a session a spark could revive. */
  commit(
    at: string,
    afterTombs: (tombedAt: string, tombed: boolean) => void,
    beforeTombs?: () => void,
  ): Promise<IndexClearedFigures>;
}

/** The Sparks bulk's own half (S16 item 8), which `spark-history-clear.ts` registers so that I8's finish of a Sparks
 * clear a fieldd left unfinished does it too (HR-V4, 2026-11-27). Neither throws: each logs what it could not do,
 * and the next Sparks clear, or the next I8, does it again. */
export interface SparksOwnHalf {
  /** the commit point of the Sparks clear whose tombs were written at `at`: every spark born by then whose record
   * does not yet say that clear, and whose session is not live now, gets its run files moved aside and its session
   * dropped; a deleted spark's run files older than `at` are moved aside. A spark whose record already says it, one
   * hatched after it, and one talking now are never touched, nor a live run's file (HR-V4, 2026-11-27: I8 stops no
   * run). False when a spark taken may still hold its session (a record not written, the sparks unread): I8 then
   * leaves that clear unfinished, unpublished, for the next ready. */
  committed(at: string): boolean;
  /** once the cleared record is published: every aside folder of the sparks' run files removed */
  published(): void;
}

/** The bulk a clear works on right now, said `clearing` by the reads. */
type Clearing = ReadonlySet<BulkId>;

/** The try's own rules (S15.7 as amended, 2026-11-28): every other rule `wouldPublish` answers is
 * the render's, and is a fault. The record's model says them; these are the words a clear answers by. */
const TRY_RULES = {
  UNSEEDED: "unseeded",
  BULK_UNKNOWN: "bulk-unknown",
  NOT_READ: "not-read",
} as const;

/** The door a clear came by, which decides what `bulk-unknown` answers. */
type TryDoor = "bulk" | "all" | "sparks";

/** What the reads take from one answer of `GET /api/stores`; `undefined` when rosetta did not answer. */
interface StoresView {
  readonly byName: ReadonlyMap<string, StoreRow>;
  readonly splitting: boolean;
  readonly legacy: StoresResponse["legacy"];
}

/** One bulk's clear, as step 3 found it: what its store holds, its folder's size, and the tombs step 4 writes. */
interface ClearPlan {
  readonly def: BulkDef;
  readonly rows: readonly StoreSessionRow[];
  readonly storeBytes: number | null;
  readonly tombs: readonly ClearTomb[];
}

/** A bulk's state and figures, from its store's row (S16 item 1). */
export interface Standing {
  readonly state: IndexBulkState;
  readonly sessions: number | null;
  readonly bytes: number | null;
  readonly readBytes?: number | null;
}

export class HistoryBulks {
  readonly #record: BulkRecordPort;
  readonly #client: StoreClientPort;
  readonly #catalog: AgentCatalogReaders;
  readonly #logger: Logger;
  readonly #opts: HistoryBulksOptions;
  /** the bulks a clear is asked of or at work on, each counted by how many hold it (HR-V4, 2026-11-28: from the ask,
   * so a clear queued behind another reads `clearing` too) */
  readonly #clearing = new Map<BulkId, number>();
  /** one bulk's clear under way, which a second ask for that bulk joins */
  readonly #joins = new Map<
    BulkId,
    { token: string | undefined; work: Promise<IndexClearedFigures> }
  >();
  // One service per attached user. Do not persist these keys across a restart, restore or user change.
  readonly #reviewKey = randomBytes(32);
  #reviewEpoch = 0;
  /** the clears' one lock: the last one asked */
  #queue: Promise<unknown> = Promise.resolve();
  /** each Sparks clear asked and not yet answered, from the moment it is asked (a spark's wake waits for them) */
  readonly #sparksAsked = new Set<Promise<unknown>>();
  /** the Sparks bulk's own half, for I8's finish of a Sparks clear */
  #sparksHalf: SparksOwnHalf | undefined;

  constructor(opts: HistoryBulksOptions) {
    this.#opts = opts;
    this.#record = opts.record;
    this.#client = opts.client;
    this.#catalog = opts.catalog ?? AGENT_CATALOG_READERS;
    this.#logger = opts.logger ?? createNoopLogger();
  }

  // Snapshot before the first await. Bind the exact enrollment and physical generations without
  // disclosing local paths, store names or enrollment details in the window's confirmation.
  #review(defs: readonly BulkDef[]): string | undefined {
    const managed = this.#opts.managed;
    if (!managed) return undefined;
    return createHmac("sha256", this.#reviewKey)
      .update(JSON.stringify([this.#reviewEpoch, defs.map(({ id, store }) => [id, store])]))
      .update(managed.enrollment() ?? "")
      .digest("hex");
  }

  #token(
    review: string,
    target: string,
    retired: readonly StoreRow[] = [],
    legacy?: string,
  ): string {
    return createHmac("sha256", this.#reviewKey)
      .update(JSON.stringify([review, target, retired.map((row) => row.name).sort(), legacy]))
      .digest("hex");
  }

  // Under the clear lock, after planning and immediately before any durable change. Re-check
  // the attachment and enrollment even if they changed while waiting for the store's sessions.
  #confirm(
    token: string | undefined,
    review: string | undefined,
    target: string,
    retired: readonly StoreRow[] = [],
    legacy?: string,
  ): void {
    if (!this.#opts.managed && token === undefined) return;
    if (
      review === undefined ||
      !token ||
      token !== this.#token(review, target, retired, legacy) ||
      review !== this.#review(this.#record.bulks())
    )
      throw staleConfirmation();
    try {
      this.#opts.managed?.checkStorage();
    } catch {
      throw staleConfirmation();
    }
  }

  /** `index.bulks` (S16 item 1): every bulk History keeps on this Mac, the outside history it could bring in, and the
   * figure of everything kept. */
  async list(space?: () => VaultSpace): Promise<IndexBulksResult> {
    const defs = this.#record.bulks();
    const review = this.#review(defs);
    const busy = this.#busy();
    const stores = await this.#stores();
    const census = await this.#census();
    const rows: { readonly order: readonly (number | string)[]; readonly bulk: IndexBulk }[] = [];

    const broughtIn = new Set<string>();
    for (const def of defs) {
      const parts = bulkIdParts(def.id);
      if (parts === undefined) {
        this.#logger.warn(
          "fieldd.history.bulk_unknown",
          "A bulk of the record is not one this build reads",
          {
            store: def.store,
          },
        );
        continue;
      }
      const standing = this.#standing(def, stores, busy);
      const confirmation = review && stores ? { clearToken: this.#token(review, def.id) } : {};
      if (parts.of === "sparks") {
        rows.push({ order: [2], bulk: this.#sparksRow(standing) });
      } else if (parts.of === "profile") {
        rows.push({
          order: [1, rows.length],
          bulk: {
            id: def.id,
            ...confirmation,
            kind: "profile",
            profileSet: parts.set,
            ...(def.label !== undefined ? { label: def.label } : {}),
            deleted: def.retired === true,
            ...this.#agentsOf(stores?.byName.get(def.store)),
            ...figures(standing),
          },
        });
      } else {
        if (parts.of === "outside") broughtIn.add(parts.kind);
        rows.push({
          order: [0, ...this.#agentOrder(parts.kind), parts.of === "ran-here" ? 0 : 1],
          bulk: {
            id: def.id,
            ...confirmation,
            kind: parts.of,
            ...this.#agentFacts(parts.kind, census),
            ...(parts.of === "outside" && def.broughtInAt !== undefined
              ? { broughtInAt: def.broughtInAt }
              : {}),
            ...figures(standing),
          },
        });
      }
    }

    // an agent's outside history not brought in: what the roll call counted, before anything is read
    for (const row of census) {
      if (!row.installed || broughtIn.has(row.kind) || !this.#offersHistory(row.kind)) continue;
      broughtIn.add(row.kind);
      rows.push({
        order: [0, ...this.#agentOrder(row.kind), 1],
        bulk: {
          id: bulkIdOf({ of: "outside", kind: row.kind }),
          kind: "outside",
          ...this.#agentFacts(row.kind, census),
          state: "waiting",
          sessions: null,
          bytes: null,
          census: { bytes: row.bytes, files: row.files, newestModifiedMs: row.newestModifiedMs },
        },
      });
    }

    // The sparks' bulk is one per user: with no store yet it keeps nothing. While rosetta serves a retired store of
    // the sparks' name that no bulk names (a lost record not yet written again), History cannot say what the bulk
    // keeps, and never says "nothing" (HR-V4, 2026-11-28).
    if (!defs.some((def) => def.id === "sparks"))
      rows.push({
        order: [2],
        bulk: this.#sparksRow(
          stores === undefined || sparksStoreServed([...stores.byName.values()])
            ? { state: "unavailable", sessions: null, bytes: null }
            : { state: busy.has("sparks") ? "clearing" : "kept", sessions: 0, bytes: 0 },
        ),
      });

    rows.sort((a, b) => compareOrder(a.order, b.order));
    const bulks = rows.map((row) => row.bulk);
    const legacy = stores?.legacy
      ? { state: stores.legacy.state, bytes: stores.legacy.bytes ?? null }
      : null;
    // the stores rosetta lists as retired that no bulk names: still served, so still History's (2026-11-27)
    const lost = stores === undefined ? [] : retiredOf([...stores.byName.values()], defs);
    const retired =
      lost.length === 0
        ? null
        : { stores: lost.length, bytes: sumOf(lost.map((row) => row.bytes)) };
    return {
      bulks,
      ...(review && stores && { clearAllToken: this.#token(review, "all", lost, legacy?.state) }),
      ...(space === undefined ? {} : { vaultSpace: readVaultSpace(space) }),
      keptBytes: keptBytesOf(bulks, stores === undefined ? undefined : legacy, retired),
      legacy,
      retired,
    };
  }

  /** `compose.sparks.history` (S16 item 7): what the Sparks bulk keeps, spark by spark. A spark's conversations are
   * the sparks store's sessions whose working folder is under that spark's folder; the rest are deleted sparks'.
   * Throws UNAVAILABLE when History or the sparks cannot be read: Settings → Sparks then says it could not read spark
   * history, never an empty page. */
  async sparks(): Promise<ComposeSparksHistoryResult> {
    const existing = this.#opts.sparks();
    const defs = this.#record.bulks();
    const review = this.#review(defs);
    const def = defs.find((bulk) => bulk.id === "sparks");
    const stores = await this.#stores();
    if (stores === undefined) throw unreadable();
    // No Sparks bulk in the record while rosetta serves a retired store of the sparks' name (a lost record not yet
    // written again): the conversations are there and History cannot say them yet (HR-V4, 2026-11-28).
    if (def === undefined && sparksStoreServed([...stores.byName.values()])) {
      this.#logger.warn(
        "fieldd.history.sparks_store_unnamed",
        "rosetta serves a store of the sparks' name that the record does not name yet",
      );
      throw unreadable();
    }
    const standing: Standing =
      def === undefined
        ? { state: this.#busy().has("sparks") ? "clearing" : "kept", sessions: 0, bytes: 0 }
        : this.#standing(def, stores, this.#busy());
    let rows: readonly StoreSessionRow[] = [];
    if (def !== undefined && stores.byName.has(def.store)) {
      try {
        rows = await this.#client.storeSessions(def.store);
      } catch (error) {
        this.#logger.warn(
          "fieldd.history.sparks_unread",
          "The sparks' store's sessions could not be read",
          {
            reason: reasonOf(error),
          },
        );
        throw unreadable();
      }
    }
    const history = sparkHistoryOf(existing, rows, standing, this.#opts.homes);
    if (!review || !def) return history;
    return {
      ...history,
      clearToken: this.#token(
        review,
        "sparks",
        olderSparksStores([...stores.byName.values()], def.store),
      ),
    };
  }

  // ── the clears (S15.7's order, exactly) ──
  //
  // One clear at a time: every clear, "clear all", a profile's end, the finish of an unfinished clear and the Sparks
  // bulk's clear run on one lock, so no two of them interleave their tombs, record changes and reloads. An ask for a
  // bulk whose clear is under way joins that clear.

  /** `index.bulks.clear {bulk}` (S16 item 2): clear one bulk. The Sparks bulk is refused here: it has its own door. */
  clear(bulk: BulkId, token?: string): Promise<IndexClearedFigures> {
    if (bulkIdParts(bulk)?.of === "sparks")
      return Promise.reject(
        new RpcCallError(
          "PRECONDITION_FAILED",
          "the sparks' conversations are cleared in Settings → Sparks",
          false,
          { reason: HISTORY_CLEAR_REFUSALS.REASON_SPARKS_BULK },
        ),
      );
    const under = this.#joins.get(bulk);
    if (under !== undefined)
      return under.token === token ? under.work : Promise.reject(staleConfirmation());
    this.#hold([bulk]);
    const work = this.#serial(() => this.#clearOne(bulk, token)).finally(() => {
      this.#joins.delete(bulk);
      this.#release([bulk]);
    });
    this.#joins.set(bulk, { token, work });
    return work;
  }

  /** `index.clear {}` (S16 item 3): every bulk but the sparks', the split's remnant, every store rosetta lists as
   * retired that no bulk names (as amended 2026-11-27), and every bring-in ends. The same refusals as one bulk's
   * clear, for the whole. */
  clearAll(token?: string): Promise<IndexClearedFigures> {
    // the bulks it will clear, said `clearing` from the ask; the clear reads them again at its turn
    let asked: BulkId[] = [];
    try {
      asked = this.#record
        .bulks()
        .map((def) => def.id)
        .filter((id) => id !== "sparks" && bulkIdParts(id) !== undefined);
    } catch {
      // the clear itself says what the record could not
    }
    this.#hold(asked);
    return this.#serial(() => this.#clearEvery(token)).finally(() => this.#release(asked));
  }

  /** A profile's delete with its history (S16 item 5 as amended; S15.7's try in its `ending` mode): the refusals it
   * meets BEFORE anything of the profile changes, so no account is retired and no session stopped for a delete that
   * would be refused. In order: `splitting` while today's index is split into stores; `reading` while the record is
   * not written again since it was lost (`written()`); then the record `endProfile(set, "clear")` would publish,
   * tried (`wouldPublish(bulk, [], at, {ending: true})`), its refusal answered as every clear's try is. A profile that
   * keeps no bulk meets none of them: it has no history to clear (HR-V4, vh-6, 2026-11-28). */
  async refuseProfileEnd(set: string): Promise<void> {
    let stores: StoresResponse;
    try {
      stores = await this.#client.stores();
    } catch (error) {
      throw this.#failed("rosetta's list of stores could not be read", error);
    }
    if (stores.split?.state === "running") throw refusal(HISTORY_CLEAR_REFUSALS.STATE_SPLITTING);
    const id = bulkIdOf({ of: "profile", set });
    let def: BulkDef | undefined;
    try {
      def = this.#record.bulks().find((bulk) => bulk.id === id);
    } catch (error) {
      throw this.#failed("the record's bulks could not be read", error);
    }
    if (!this.#record.written()) throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    if (def === undefined) return;
    let refused: { readonly rule: string; readonly message: string } | undefined;
    try {
      refused = this.#record.wouldPublish(id, [], this.#opts.now().toISOString(), {
        ending: true,
      });
    } catch (error) {
      throw this.#failed("the record the profile's end would publish could not be tried", error);
    }
    if (refused !== undefined) throw this.#tryRefused(id, refused, "all");
  }

  /** A profile's delete asks what becomes of its history (S16 item 5): `keep` keeps its store and its sessions;
   * `clear` deletes its store (no tomb: its root is gone with the profile), refused `splitting` while today's index
   * is being split. `none` when the profile kept no bulk. */
  endProfile(set: string, mode: "clear" | "keep"): Promise<ProfileHistoryEnd> {
    return this.#serial(() => this.#endProfile(set, mode));
  }

  /** I8 (S15.3): a clear that began is finished. Every clear whose tombs name a store the record still lists gets
   * steps 5 to 7 now, once. The daemon calls it before a boot's first publish and at every ready. Answers what it
   * finished (each bulk with the store it deleted). */
  finishInterrupted(): Promise<readonly { bulk: BulkId; store: string }[]> {
    return this.#serial(() => this.#finish());
  }

  /** The Sparks bulk's own clear (`spark-history-clear.ts`, S16 item 8): `work` runs under the clears' one lock with
   * the Sparks bulk said `clearing`, and is handed its two steps. Nothing else calls this. */
  sparksClear<T>(work: (steps: SparksBulkSteps) => Promise<T>, token?: string): Promise<T> {
    const asked = this.#serial(async () => {
      try {
        let ready: { stores: StoresResponse; def: BulkDef; confirm: () => void } | undefined;
        return await work({
          refuseUnready: async () => {
            const defs = this.#record.bulks();
            const review = this.#review(defs);
            const def = defs.find((bulk) => bulk.id === "sparks");
            const stores = await this.#refuseUnready(def ? [def] : [], false);
            // No sparks store in the record yet (a record not yet first published, a publish refused or rolled back,
            // the coalesce after a spark's first session) while sparks' sessions are marked: a clear now would
            // tombstone nothing, and the next render would make the store with those sessions in it. Refused
            // `reading`, before the stop, changing nothing (HR-V4, 2026-11-27).
            if (def === undefined) {
              let marked: number;
              try {
                marked = this.#record.members("sparks").length;
              } catch (error) {
                throw this.#failed("the sparks' marked sessions could not be read", error);
              }
              if (marked > 0) throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
              // No sparks store in the record while rosetta serves a retired store of the sparks' name: a lost record
              // not yet written again. History's half is not "nothing": a clear now would drop every spark's session
              // and remove its lines, tombstone nothing, and the record's first publish would name that store again
              // with every conversation in it. Refused `reading`, before the stop (HR-V4, 2026-11-28).
              if (sparksStoreServed(stores.stores)) {
                this.#logger.warn(
                  "fieldd.history.sparks_store_unnamed",
                  "rosetta serves a store of the sparks' name that the record does not name yet",
                );
                throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
              }
            }
            // The record tried before anything is stopped, with no condition (S15.7 as amended, 2026-11-28): a
            // refusal that needs no rows (a source the sparks' store takes in by folder not read now, a lost record
            // not seeded, a record that holds no store of the Sparks bulk) is met here, and no spark's run is
            // stopped for a clear that would be refused. The try with the rows stays before the tombs.
            this.#tryOne("sparks", [], this.#opts.now().toISOString(), "sparks");
            // No sparks store in the record and a try that stood: there is no store to read. Refused as the try's
            // `bulk-unknown` is at this door (HR-V4, 2026-11-28).
            if (def === undefined) {
              this.#logger.warn(
                "fieldd.history.clear_try_unknown",
                "A clear was refused: the record holds no store of the bulk",
                { bulk: "sparks", door: "sparks" },
              );
              throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
            }
            const confirm = () =>
              this.#confirm(token, review, "sparks", olderSparksStores(stores.stores, def.store));
            confirm(); // before stopping any spark
            ready = { stores, def, confirm };
          },
          confirmBeforeStop: () => {
            if (!ready) throw staleConfirmation();
            ready.confirm();
          },
          commit: async (at, afterTombs, beforeTombs) => {
            if (ready === undefined)
              throw new Error("the Sparks bulk's clear committed before its refusals");
            const { stores, def } = ready;
            const plan = await this.#plan(def, stores);
            // the sparks' runs looked at once more, after the last await before the tombs
            beforeTombs?.();
            this.#tryRecord([plan], at, "sparks");
            ready.confirm();
            this.#reviewEpoch++;
            this.#tombstone([plan]);
            // A plan that tombs nothing wrote no tomb: nothing commits this clear, its date is its own, and no older
            // clear's tomb of the store is read for it (HR-V4, 2026-11-28)
            const tombed = plan.tombs.length > 0;
            // committed: the sparks' own half before the record changes (a spark's old session is dropped now)
            let tombedAt = at;
            if (tombed)
              try {
                tombedAt = this.#tombedAt(def.store) ?? at;
              } catch (error) {
                this.#logger.warn(
                  "fieldd.history.sparks_tombs_unread",
                  "The Sparks clear's tombs could not be read back; its date is the clear's own",
                  { reason: reasonOf(error) },
                );
              }
            try {
              afterTombs(tombedAt, tombed);
            } catch (error) {
              // a spark may still hold a session the tombs name: the record does not change, and I8 finishes it.
              // With no tomb the half throws only before it changed anything.
              throw tombed
                ? this.#committed("the sparks' own half did not finish", error)
                : this.#failed("the sparks' own half could not begin", error);
            }
            const [own] = await this.#commit([plan], at);
            // S16 item 8 step 10 (2026-11-28): every older generation of the sparks' store that
            // rosetta lists retired, through the delete door and with no tomb; a lost record leaves one served while
            // the record names a later one, and "clear all" never deletes a store by the sparks' name (I7)
            const parts: IndexClearedFigures[] = [own ?? { sessions: 0, bytes: 0 }];
            for (const row of olderSparksStores(stores.stores, def.store)) {
              const gone = await this.#deleteRetired(row);
              if (gone !== undefined) parts.push(gone);
            }
            return sumFigures(parts);
          },
        });
      } finally {
        this.#release(["sparks"]);
      }
    });
    this.#hold(["sparks"]);
    this.#sparksAsked.add(asked);
    void asked.then(
      () => this.#sparksAsked.delete(asked),
      () => this.#sparksAsked.delete(asked),
    );
    return asked;
  }

  /** Whether a bulk is being cleared now: a clear in flight here, or one a fieldd that died left to finish (I8). The
   * reads say such a bulk `clearing`. */
  clearing(bulk: BulkId): boolean {
    return this.#busy().has(bulk);
  }

  /** The Sparks clears asked and not yet answered, settled together; undefined when none is (HR-V4,
   * 2026-11-27). A spark's wake (`SparkService`) waits for it, so no wake resumes a session such a clear drops: the
   * answer is true from the moment the clear is asked, before it holds the lock. */
  sparksClearUnderWay(): Promise<void> | undefined {
    if (this.#sparksAsked.size === 0) return undefined;
    return Promise.allSettled([...this.#sparksAsked]).then(() => undefined);
  }

  /** The time the marks record gave the tombs of a Sparks clear that is committed and not finished; undefined when
   * none stands (HR-V4, 2026-11-28). Such a clear answered (a spark's record it could not write, the sparks unread),
   * or was left by a fieldd that died after its tombs, or waits for an I8 that can run: its tombs name sessions a
   * spark's record may still hold, and nothing asked holds a wake any more. A spark's wake (`SparkService`) reads
   * this before it resumes: a spark born by then whose record does not say that clear has its record written first
   * and starts a new conversation, never the one the tombs name, whose later mark would revive it (S14.1). A clear
   * in flight is answered too, from the moment its tombs are durable: the record still lists the store they name.
   * Throws when the tombs cannot be read: the wake is then refused, since it cannot tell. */
  sparksUnfinishedAt(): string | undefined {
    let left: readonly { bulk: BulkId; store: string }[];
    try {
      left = this.#record.unfinished();
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.unfinished_unread",
        "The record could not say which clears are unfinished",
        { reason: reasonOf(error) },
      );
      // the record reads the tombs itself: "nothing unfinished" here would let the wake resume what a clear tombed
      // (HR-V4, 2026-11-28)
      throw error;
    }
    for (const { bulk, store } of left) {
      if (bulk !== "sparks") continue;
      const at = this.#tombedAt(store);
      if (at !== undefined) return at;
    }
    return undefined;
  }

  /** `spark-history-clear.ts` registers the Sparks bulk's own half, which I8's finish of a Sparks clear runs. */
  setSparksOwnHalf(half: SparksOwnHalf): void {
    this.#sparksHalf = half;
  }

  async #clearOne(bulk: BulkId, token?: string): Promise<IndexClearedFigures> {
    const defs = this.#record.bulks();
    const review = this.#review(defs);
    this.#confirm(token, review, bulk);
    const def = defs.find((each) => each.id === bulk);
    if (def === undefined || bulkIdParts(bulk) === undefined)
      throw new RpcCallError("NOT_FOUND", "History keeps no such bulk", false, { bulk });
    this.#hold([bulk]);
    try {
      const at = this.#opts.now().toISOString();
      // step 2: refuse, changing nothing
      const stores = await this.#refuseUnready([def], true);
      // step 3, then the running rule read again (below), then the record tried with the tombs step 4 would write
      const plan = await this.#plan(def, stores);
      this.#refuseRunning([def]);
      this.#tryRecord([plan], at, "bulk");
      // step 4: the tombs, durable before the record changes
      this.#confirm(token, review, bulk);
      this.#reviewEpoch++;
      this.#tombstone([plan]);
      // steps 5 to 7
      const [figures] = await this.#commit([plan], at);
      return figures ?? { sessions: 0, bytes: null };
    } finally {
      this.#release([bulk]);
    }
  }

  async #clearEvery(token?: string): Promise<IndexClearedFigures> {
    const before = this.#record.bulks();
    const review = this.#review(before);
    const defs = before.filter((def) => def.id !== "sparks" && bulkIdParts(def.id) !== undefined);
    this.#hold(defs.map((def) => def.id));
    try {
      const at = this.#opts.now().toISOString();
      const stores = await this.#refuseUnready(defs, true);
      // The stores rosetta lists as retired that no bulk of the record names, the sparks' bulk included (S16 item 3
      // as amended 2026-11-27): a lost record leaves them, served and in no bulk, and only this clear removes them.
      // They are never handed to the refusals above: a retired store never reads live, so every "clear all" with
      // one would be refused `reading`.
      const named = this.#record.bulks();
      // While a lost record is not yet written again, the record names NO bulk and rosetta, running on a record that
      // names no store, lists every store folder as retired: This Mac's, each profile's, the sparks'. None of them
      // is a store "no bulk names": deleted now, with no tomb, each would be named again by the record's first
      // publish with every live mark in it, and what this clear answered as cleared would be read back. Refused
      // `reading`, changing nothing, until the record is written again (HR-V4, vh-6, 2026-11-28; S16 item 3 as
      // amended, `BulkRecordPort.written()`). A WRITTEN record that names no bulk beside a retired store is no such
      // window: "clear all" deletes that store.
      if (!this.#record.written()) {
        this.#logger.warn(
          "fieldd.history.clear_all_unwritten",
          "Clear all was refused: the record is not written again since it was lost",
        );
        throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
      }
      const retired = retiredOf(stores.stores, named);
      const confirm = () => this.#confirm(token, review, "all", retired, stores.legacy?.state);
      confirm();
      const plans: ClearPlan[] = [];
      for (const def of defs) plans.push(await this.#plan(def, stores));
      this.#refuseRunning(defs);
      this.#tryRecord(plans, at, "all");
      confirm();
      this.#reviewEpoch++;
      this.#tombstone(plans);
      const figures = plans.length > 0 ? await this.#commit(plans, at) : [];
      // the split's remnant goes only with "clear all" (S15.6), once the record no longer serves anything from it
      const legacy = stores.legacy ? await this.#deleteLegacy() : undefined;
      if (legacy !== undefined) figures.push(legacy);
      // then each retired store, through the same door, with no tomb: an outside store's sessions were never
      // marked, and a deleted profile's root is gone. With no bulk to clear they still go.
      for (const row of retired) {
        const gone = await this.#deleteRetired(row);
        if (gone !== undefined) figures.push(gone);
      }
      return sumFigures(figures);
    } finally {
      this.#release(defs.map((def) => def.id));
    }
  }

  async #endProfile(set: string, mode: "clear" | "keep"): Promise<ProfileHistoryEnd> {
    const id = bulkIdOf({ of: "profile", set });
    const def = this.#record.bulks().find((bulk) => bulk.id === id);
    if (def === undefined) return { state: "none" };
    const at = this.#opts.now().toISOString();
    if (mode === "keep") {
      try {
        this.#record.endProfile(set, "keep", at);
      } catch (error) {
        throw this.#failed("the record would not keep the profile's history", error);
      }
      let outcome: ReloadOutcome;
      try {
        outcome = await this.#apply("a profile's end, kept");
      } catch (error) {
        throw this.#unpublished("a profile's end, kept, could not be published", error);
      }
      if (outcome.state === "rolled-back")
        this.#logger.warn(
          "fieldd.history.profile_keep_refused",
          "rosetta refused the record a kept profile's end wrote; the last accepted record stands",
          { reason: outcome.reason },
        );
      const row = (await this.#stores())?.byName.get(def.store);
      return {
        state: "kept",
        ...(row !== undefined ? { sessions: row.sessions, bytes: row.bytes } : {}),
      };
    }
    // clear: no tomb, its root is gone with the profile (S15.7 step 4); refused while a split runs (S16 item 5), and
    // while the record is not written again since it was lost (vh-6, 2026-11-28; §Q5.2 item 7)
    let stores: StoresResponse;
    try {
      stores = await this.#client.stores();
    } catch (error) {
      throw this.#failed("rosetta's list of stores could not be read", error);
    }
    if (stores.split?.state === "running") throw refusal(HISTORY_CLEAR_REFUSALS.STATE_SPLITTING);
    if (!this.#record.written()) throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    const row = stores.stores.find((each) => each.name === def.store);
    this.#hold([id]);
    try {
      let deleting: string | null;
      try {
        deleting = this.#record.endProfile(set, "clear", at).deleting;
      } catch (error) {
        throw this.#failed("the record would not end the profile", error);
      }
      // From here the record's model has ended the profile: a publish that fails is said as one, never as a clear
      // that changed nothing (HR-V4, 2026-11-27); the next publish carries it, and the set's delete goes on.
      let outcome: ReloadOutcome;
      try {
        outcome = await this.#apply("a profile's end, cleared");
      } catch (error) {
        throw this.#unpublished("a profile's end, cleared, could not be published", error);
      }
      if (outcome.state === "rolled-back")
        throw this.#unpublished("rosetta refused the record", new Error(outcome.reason));
      const figures = figuresOf(outcome, deleting ?? def.store, {
        sessions: row?.sessions ?? 0,
        bytes: row?.bytes ?? null,
      });
      return { state: "cleared", sessions: figures.sessions, bytes: figures.bytes };
    } finally {
      this.#release([id]);
    }
  }

  async #finish(): Promise<readonly { bulk: BulkId; store: string }[]> {
    let left: readonly { bulk: BulkId; store: string }[];
    try {
      left = this.#record.unfinished();
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.unfinished_unread",
        "The record could not say which clears are unfinished",
        {
          reason: reasonOf(error),
        },
      );
      return [];
    }
    // No Sparks clear unfinished: the lines a committed one moved aside are let go, also when another publish carried
    // that clear to rosetta and no finish of it will run (HR-V4, 2026-11-28). Under the lock, so no clear is in
    // flight; nothing restores an aside folder.
    if (!left.some((each) => each.bulk === "sparks")) this.#sparksPublished();
    if (left.length === 0) return [];
    const at = this.#opts.now().toISOString();
    const finished: { bulk: BulkId; store: string }[] = [];
    for (const { bulk, store } of left) {
      const def = this.#record.bulks().find((each) => each.id === bulk);
      if (def === undefined) {
        this.#logger.warn(
          "fieldd.history.unfinished_skipped",
          "An unfinished clear names a bulk the record's model does not hold",
          { store },
        );
        continue;
      }
      // a Sparks clear: its own half, as at its commit point, before the record changes. When it cannot run, or a
      // spark may still hold a session the tombs name, the clear is left unfinished for the next ready (HR-V4,
      // 2026-11-27): published, the tombs would name a store no longer listed, and no later I8 would see it.
      if (bulk === "sparks" && !this.#sparksCommitted(store)) continue;
      // the model already moved this bulk past that store (its clear reached the model and not rosetta: a record
      // rosetta refused, or one that could not be written): only the publish is left to do. A model that reads its
      // bulks from the record it last wrote, and rolls back with it, never comes here: it still names the old store,
      // and the second `clear` below adds nothing to the first (S15.4: one name in `delete`, one generation on).
      if (def.store !== store) {
        finished.push({ bulk, store });
        continue;
      }
      this.#hold([bulk]);
      try {
        const { deleting } = this.#record.clear(bulk, at);
        finished.push({ bulk, store: deleting });
      } catch (error) {
        this.#logger.warn(
          "fieldd.history.unfinished_unmoved",
          "An unfinished clear could not be finished now",
          {
            store,
            reason: reasonOf(error),
          },
        );
      } finally {
        this.#release([bulk]);
      }
    }
    if (finished.length === 0) return [];
    const outcome = await this.#apply("the unfinished clears finished").catch((error: unknown) => {
      this.#logger.warn(
        "fieldd.history.unfinished_unapplied",
        "The finished clears' record was not applied yet",
        {
          reason: reasonOf(error),
        },
      );
      return undefined;
    });
    // nothing reached rosetta: a publish rosetta refused, or one that could not be written (HR-V4, 2026-11-28: the
    // second was answered finished); the next ready tries again
    if (outcome === undefined || outcome.state === "rolled-back") return [];
    if (finished.some((each) => each.bulk === "sparks")) this.#sparksPublished();
    this.#logger.info(
      "fieldd.history.unfinished_finished",
      "Clears a fieldd left unfinished were finished",
      {
        stores: finished.map((each) => each.store),
      },
    );
    return finished;
  }

  /** I8's finish of a Sparks clear, before its record changes: the sparks' own half at the time its tombs were
   * written (the latest tomb of that clear's store), so a spark whose record already says a later clear, or a
   * conversation begun since, is left as it is. False when the clear must wait: no half registered yet, the runs
   * not settled, its tombs unread, or a spark that may still hold its session. */
  #sparksCommitted(store: string): boolean {
    const half = this.#sparksHalf;
    if (half === undefined) {
      this.#logger.warn(
        "fieldd.history.sparks_half_missing",
        "A Sparks clear waits: no one is here yet to finish the sparks' own half",
        { store },
      );
      return false;
    }
    // The half leaves a spark talking now and never moves a live run's file, and it knows both from `liveIn`. In the
    // first moments of a boot the runs field-native kept are not attached again and `liveIn` cannot see them (every
    // clear is refused `reading` then): the half waits for a ready after they settle (HR-V4, 2026-11-28).
    let settled = false;
    try {
      settled = this.#opts.runs.settled();
    } catch (error) {
      this.#logger.warn("fieldd.history.runs_unread", "The runs could not say they are settled", {
        reason: reasonOf(error),
      });
    }
    if (!settled) {
      this.#logger.info(
        "fieldd.history.sparks_half_unsettled",
        "A Sparks clear waits: the runs this boot held are not settled yet",
        { store },
      );
      return false;
    }
    let at: string | undefined;
    try {
      at = this.#tombedAt(store);
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.sparks_half_unread",
        "The Sparks clear's tombs could not be read; the sparks' own half waits",
        { store, reason: reasonOf(error) },
      );
      return false;
    }
    if (at === undefined) return true;
    let done = false;
    try {
      done = half.committed(at);
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.sparks_half_unfinished",
        "The sparks' own half of a committed clear did not finish",
        { reason: reasonOf(error) },
      );
    }
    if (!done)
      this.#logger.warn(
        "fieldd.history.sparks_half_waits",
        "A Sparks clear waits for the next ready: a spark may still hold a session its tombs name",
        { store },
      );
    return done;
  }

  /** The time the marks record gave the Sparks clear's tombs of `store`: the latest; undefined when none stands. */
  #tombedAt(store: string): string | undefined {
    let at: string | undefined;
    for (const tomb of this.#opts.marks.tombs())
      if (
        tomb.bulk === "sparks" &&
        tomb.store === store &&
        (at === undefined || Date.parse(tomb.at) > Date.parse(at))
      )
        at = tomb.at;
    return at;
  }

  #sparksPublished(): void {
    try {
      this.#sparksHalf?.published();
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.sparks_half_unfinished",
        "The sparks' own half of a committed clear did not finish",
        { reason: reasonOf(error) },
      );
    }
  }

  /** Step 2 (S15.7): refuse, changing nothing. Answers rosetta's list of stores it decided on. `running` holds the
   * running rule: for a `ran` bulk and a profile's, never an outside bulk's, never the sparks'. */
  async #refuseUnready(defs: readonly BulkDef[], running: boolean): Promise<StoresResponse> {
    let stores: StoresResponse;
    try {
      stores = await this.#client.stores();
    } catch (error) {
      throw this.#failed("rosetta's list of stores could not be read", error);
    }
    if (stores.split?.state === "running") throw refusal(HISTORY_CLEAR_REFUSALS.STATE_SPLITTING);
    // in the first moments of a boot a run fieldd still holds is not live yet: a clear then could tombstone it
    if (!this.#opts.runs.settled()) throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    for (const def of defs) {
      const row = stores.stores.find((each) => each.name === def.store);
      if (row === undefined || row.state !== "live" || !row.canonical_ready)
        throw refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    }
    if (running) this.#refuseRunning(defs);
    return stores;
  }

  /** Step 2's running rule (S15.7; Q31), by itself: `sessions-running` with `remaining` while a run of a `ran` bulk
   * or a kept profile's is live. Read in step 2, and read AGAIN after step 3's last await, right before the try
   * (HR-V4, 2026-11-28): step 3 awaits every page of the store, and a session of the bulk that starts and is marked
   * meanwhile would be tombstoned under its run, with none of that run's later marks reviving the tomb. From the
   * second read to the tombs nothing awaits. Synchronous, and changes nothing. */
  #refuseRunning(defs: readonly BulkDef[]): void {
    let remaining = 0;
    for (const def of defs) {
      const of = bulkIdParts(def.id)?.of;
      if (of === "ran-here" || of === "profile") remaining += this.#opts.runs.liveIn(def.id).length;
    }
    if (remaining > 0) throw refusal(HISTORY_CLEAR_REFUSALS.STATE_SESSIONS_RUNNING, { remaining });
  }

  /** Step 3 (S15.7): what the store holds, every page; and the tombs step 4 will write. */
  async #plan(def: BulkDef, stores: StoresResponse): Promise<ClearPlan> {
    let rows: readonly StoreSessionRow[];
    try {
      rows = await this.#client.storeSessions(def.store);
    } catch (error) {
      throw this.#failed("the store's sessions could not be read", error);
    }
    const row = stores.stores.find((each) => each.name === def.store);
    return { def, rows, storeBytes: row?.bytes ?? null, tombs: this.#tombsOf(def, rows) };
  }

  /** Step 4's rows (S15.7): for a `ran` bulk, a kept profile and the sparks', what rosetta listed together with every
   * live mark the renderer places in the bulk, less every row the live marks place in ANOTHER bulk. None for an
   * outside bulk: the decision ends, and its sessions were never marked. */
  #tombsOf(def: BulkDef, rows: readonly StoreSessionRow[]): ClearTomb[] {
    const parts = bulkIdParts(def.id);
    if (parts === undefined || parts.of === "outside") return [];
    const shown =
      parts.of === "profile"
        ? parts.set
        : parts.of === "ran-here"
          ? NATIVE_PROFILE_SET_ID
          : undefined;
    const kindOf = (agent: string) => this.#catalog.kindFor(agent);
    const live = new Map(
      this.#opts.marks.live().map((mark) => [keyOf(mark.agent, mark.session), mark]),
    );
    const tombs = new Map<string, ClearTomb>();
    const add = (agent: string, session: string, set: string | undefined) => {
      const key = keyOf(agent, session);
      if (tombs.has(key)) return;
      const mark = live.get(key);
      if (mark !== undefined) {
        const place = placeOf(mark, this.#opts.homes, kindOf);
        // a session on its way to another bulk's store (the sparks', above all: I7) stays that bulk's
        if (place !== undefined && place !== def.id) return;
      }
      const its = mark?.set ?? set;
      tombs.set(key, {
        agent,
        session,
        ...(its !== undefined ? { set: its } : {}),
        bulk: def.id,
        store: def.store,
      });
    };
    let unmapped = 0;
    for (const row of rows) {
      // the row's kind mapped to its catalog agent, never compared to a literal
      const agent = this.#catalog.idForKind(row.kind);
      if (agent === undefined) {
        unmapped += 1;
        continue;
      }
      add(agent, row.native_session_id, shown);
    }
    for (const member of this.#record.members(def.id))
      add(member.agent, member.session, member.set ?? shown);
    if (unmapped > 0)
      // the renderer writes no source of a kind the catalog does not map, so the next generation reads none of these
      this.#logger.warn(
        "fieldd.history.clear_unmapped",
        "Sessions of a kind no catalog row maps are cleared untombed",
        {
          store: def.store,
          count: unmapped,
        },
      );
    return [...tombs.values()];
  }

  /** Between steps 3 and 4 (S15.7 as amended 2026-11-27): each bulk's record tried with the rows step 4 is about to
   * tombstone (`record.wouldPublish`), changing nothing; a refusal answers before any tomb, as `#tryRefused` says.
   *
   * "Clear all" tries each of its bulks so, one by one (the member takes one bulk), and each with the rows of EVERY
   * bulk it clears, one row per (agent, session) (HR-V4, 2026-11-27). A tomb of a kind lands in that
   * kind's `T(kind)` on every source of the kind whichever bulk names it, and S1's bound and I5 read a tomb's agent and
   * session, never its store: two bulks' tombs that pass alone can pass the bound together, and a clear tried bulk
   * by bulk with its own rows would write tombs for a record that is refused at its publish, and at every one after.
   * The Sparks bulk is never in "clear all", so no bulk-scoped exclude is tried here. */
  #tryRecord(plans: readonly ClearPlan[], at: string, door: TryDoor): void {
    const every = new Map<string, { agent: string; session: string; set?: string }>();
    for (const plan of plans)
      for (const { agent, session, set } of plan.tombs) {
        const key = keyOf(agent, session);
        if (!every.has(key))
          every.set(key, { agent, session, ...(set !== undefined ? { set } : {}) });
      }
    const rows = [...every.values()];
    // "clear all" is refused whole by the first bulk refused, with that bulk's answer
    for (const plan of plans) this.#tryOne(plan.def.id, rows, at, door);
  }

  /** One bulk's record tried (`record.wouldPublish`), changing nothing; a refusal thrown as `#tryRefused` answers it. */
  #tryOne(
    bulk: BulkId,
    rows: readonly { agent: string; session: string; set?: string }[],
    at: string,
    door: TryDoor,
  ): void {
    let refused: { readonly rule: string; readonly message: string } | undefined;
    try {
      refused = this.#record.wouldPublish(bulk, rows, at);
    } catch (error) {
      throw this.#failed("the record the clear would publish could not be tried", error);
    }
    if (refused !== undefined) throw this.#tryRefused(bulk, refused, door);
  }

  /** What a clear answers for its try's refusal, having changed nothing (S15.7 as amended, 2026-11-28). The try's
   * own rules are states a person waits out: `not-read` (the bulk's store holds a source it takes in by folder that
   * is not read now, so rosetta cannot list what the clear would remove) and `unseeded` (a lost record not seeded
   * yet) answer UNAVAILABLE `reading`, retryable; `bulk-unknown` (the record holds no store of the bulk) answers
   * NOT_FOUND at the bulk's own door, as an unknown bulk does there, and `reading` at the Sparks clear
   * and in "clear all". Every other rule is the render's, a fault: `clear-failed`, its rule in the log. */
  #tryRefused(
    bulk: BulkId,
    refused: { readonly rule: string; readonly message: string },
    door: TryDoor,
  ): RpcCallError {
    if (refused.rule === TRY_RULES.NOT_READ || refused.rule === TRY_RULES.UNSEEDED) {
      this.#logger.warn(
        "fieldd.history.clear_try_reading",
        "A clear was refused: History cannot yet list what it would remove",
        { bulk, rule: refused.rule, reason: refused.message },
      );
      return refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    }
    if (refused.rule === TRY_RULES.BULK_UNKNOWN) {
      this.#logger.warn(
        "fieldd.history.clear_try_unknown",
        "A clear was refused: the record holds no store of the bulk",
        { bulk, rule: refused.rule, door },
      );
      return door === "bulk"
        ? new RpcCallError("NOT_FOUND", "History keeps no such bulk", false, { bulk })
        : refusal(HISTORY_CLEAR_REFUSALS.STATE_READING);
    }
    return this.#failed(
      "the record the clear would publish was refused",
      new Error(`${refused.rule}: ${refused.message}`),
      refused.rule,
    );
  }

  /** Step 4: every plan's tombs, durably, each against its own bulk and store. A failure here changed no record. */
  #tombstone(plans: readonly ClearPlan[]): void {
    let wrote = false;
    for (const plan of plans) {
      if (plan.tombs.length === 0) continue;
      try {
        this.#opts.marks.tombstone(
          plan.tombs.map(({ agent, session, set }) => ({
            agent,
            session,
            ...(set !== undefined ? { set } : {}),
          })),
          { bulk: plan.def.id, store: plan.def.store },
        );
      } catch (error) {
        // an earlier plan's tombs are durable: the clear is committed, and I8 finishes that bulk (HR-V4, 2026-11-27)
        throw wrote
          ? this.#committed("a later bulk's tombs could not be written", error)
          : this.#failed("the clear's tombs could not be written", error);
      }
      wrote = true;
    }
  }

  /** Steps 5 to 7: the record cleared, applied, and each bulk's figures. From step 4 the clear is committed: a failure
   * here leaves tombs that name a store the record still lists, and I8 finishes it at the next ready or boot. A clear
   * that wrote no tomb (an outside bulk; a Sparks clear whose store listed nothing) gives I8 nothing to see: what
   * the record's model holds of it reaches rosetta with the next publish, whoever makes it (HR-V4, 2026-11-28). */
  async #commit(plans: readonly ClearPlan[], at: string): Promise<IndexClearedFigures[]> {
    const tombed = plans.some((plan) => plan.tombs.length > 0);
    const deleting: string[] = [];
    try {
      for (const plan of plans) {
        const moved = this.#record.clear(plan.def.id, at);
        if (moved.deleting !== plan.def.store)
          this.#logger.warn(
            "fieldd.history.clear_store_moved",
            "The record deleted another store than the clear read",
            {
              read: plan.def.store,
              deleting: moved.deleting,
            },
          );
        deleting.push(moved.deleting);
      }
    } catch (error) {
      throw this.#committed("the record could not be cleared", error, tombed);
    }
    let outcome: ReloadOutcome;
    try {
      outcome = await this.#apply("a clear");
    } catch (error) {
      throw this.#committed("the cleared record could not be published", error, tombed);
    }
    if (outcome.state === "rolled-back")
      throw this.#committed(
        "rosetta refused the cleared record",
        new Error(outcome.reason),
        tombed,
      );
    return plans.map((plan, at) =>
      figuresOf(outcome, deleting[at] ?? plan.def.store, {
        sessions: plan.rows.length,
        bytes: plan.storeBytes,
      }),
    );
  }

  async #apply(what: string): Promise<ReloadOutcome> {
    const outcome = await this.#record.apply();
    if (outcome.state !== "applied")
      this.#logger.info(
        "fieldd.history.reload_not_applied",
        "The record was published; rosetta has not applied it yet",
        {
          what,
          state: outcome.state,
        },
      );
    return outcome;
  }

  /** The split's remnant, deleted with "clear all" (S15.6); a failure leaves it, counted, for the next one. */
  async #deleteLegacy(): Promise<IndexClearedFigures | undefined> {
    try {
      const gone = await this.#client.deleteStore(ROSETTA_STORE_NAMES.LEGACY);
      return { sessions: gone.sessions, bytes: gone.bytes };
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.legacy_kept",
        "The split's remnant could not be deleted; it stays, counted",
        {
          reason: reasonOf(error),
        },
      );
      return undefined;
    }
  }

  /** A retired store no bulk names, deleted with "clear all" through the delete door (S16 item 3 as amended
   * 2026-11-27; S4.1). The door refuses a name it no longer knows, so after a refusal the list is read again: a store
   * already gone, or already being deleted, left History with this clear and is counted as rosetta last listed it.
   * Any other failure leaves it, counted in `retired`, for the next "clear all". */
  async #deleteRetired(row: StoreRow): Promise<IndexClearedFigures | undefined> {
    try {
      const gone = await this.#client.deleteStore(row.name);
      return { sessions: gone.sessions, bytes: gone.bytes };
    } catch (error) {
      const now = (await this.#stores())?.byName;
      const state = now?.get(row.name)?.state;
      if (now !== undefined && (state === undefined || state === "deleting"))
        return { sessions: row.sessions, bytes: row.bytes };
      this.#logger.warn(
        "fieldd.history.retired_kept",
        "A retired store could not be deleted; it stays, counted",
        { store: row.name, reason: reasonOf(error) },
      );
      return undefined;
    }
  }

  /** A clear that changed nothing: UNAVAILABLE `clear-failed` (S16 item 2), and why in the log (with the render's
   * rule, when the try refused). */
  #failed(why: string, error: unknown, rule?: string): RpcCallError {
    this.#logger.warn(
      "fieldd.history.clear_failed",
      "A clear failed before the record changed; nothing was removed",
      {
        why,
        reason: reasonOf(error),
        ...(rule !== undefined ? { rule } : {}),
      },
    );
    return refusal(HISTORY_CLEAR_REFUSALS.STATE_CLEAR_FAILED);
  }

  /** A clear whose tombs are durable and whose record did not reach rosetta: it is committed, and I8 finishes it at
   * the next ready or boot. Said `clearing`, not retryable (S16 items 2, 3 and 8 as amended,
   * 2026-11-28): the bulk's row reads `clearing` until I8 has finished it. It said `clear-failed`, and the window then
   * said nothing was removed while the sessions were already out of reach. A clear that wrote no tomb (`tombed`
   * false: an outside bulk, a Sparks clear whose store listed nothing) is said `clearing` too, from step 4 on, and
   * logged as what it is: no tomb stands for I8, and the next publish carries what the record's model holds of it
   * (HR-V4, 2026-11-28). */
  #committed(why: string, error: unknown, tombed = true): RpcCallError {
    if (tombed)
      this.#logger.warn(
        "fieldd.history.clear_unfinished",
        "A clear's tombs are written and its record is not applied; it is finished at the next ready",
        { why, reason: reasonOf(error) },
      );
    else
      this.#logger.warn(
        "fieldd.history.clear_unpublished",
        "A clear that wrote no tomb did not reach rosetta; no tomb stands for the next ready, and the next publish carries what the record's model holds of it",
        { why, reason: reasonOf(error) },
      );
    return clearingRefusal();
  }

  /** A profile's end the record's model holds and rosetta did not take: no tomb tracks it, and the next publish of the
   * record carries it. Said `clear-failed` (S16 item 2), with the honest line in the log (HR-V4, 2026-11-27). */
  #unpublished(why: string, error: unknown): RpcCallError {
    this.#logger.warn(
      "fieldd.history.profile_end_unpublished",
      "A profile's end is in the record and did not reach rosetta; the next publish carries it",
      {
        why,
        reason: reasonOf(error),
      },
    );
    return refusal(HISTORY_CLEAR_REFUSALS.STATE_CLEAR_FAILED);
  }

  /** `ids` said `clearing` (counted: a bulk an earlier ask holds stays so until every ask has let go). */
  #hold(ids: readonly BulkId[]): void {
    for (const id of ids) this.#clearing.set(id, (this.#clearing.get(id) ?? 0) + 1);
  }

  #release(ids: readonly BulkId[]): void {
    for (const id of ids) {
      const held = (this.#clearing.get(id) ?? 0) - 1;
      if (held > 0) this.#clearing.set(id, held);
      else this.#clearing.delete(id);
    }
  }

  /** Every clear on one lock, in the order asked. */
  #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work, work);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  // ── what the reads share ──

  /** The bulks being cleared now: a clear in flight here, or one a fieldd that died left to finish (I8). */
  #busy(): Clearing {
    const busy = new Set<BulkId>(this.#clearing.keys());
    try {
      for (const left of this.#record.unfinished()) busy.add(left.bulk);
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.unfinished_unread",
        "The record could not say which clears are unfinished",
        {
          reason: reasonOf(error),
        },
      );
    }
    return busy;
  }

  async #stores(): Promise<StoresView | undefined> {
    try {
      const answer = await this.#client.stores();
      return {
        byName: new Map(answer.stores.map((row) => [row.name, row])),
        splitting: answer.split?.state === "running",
        legacy: answer.legacy ?? null,
      };
    } catch (error) {
      this.#logger.warn(
        "fieldd.history.stores_unread",
        "rosetta's list of stores could not be read",
        {
          reason: reasonOf(error),
        },
      );
      return undefined;
    }
  }

  async #census(): Promise<readonly IndexDiscovery[]> {
    try {
      return await this.#opts.census();
    } catch (error) {
      this.#logger.warn("fieldd.history.census_unread", "The roll call could not be read", {
        reason: reasonOf(error),
      });
      return [];
    }
  }

  /** Where a bulk stands, from its store's row. */
  #standing(def: BulkDef, stores: StoresView | undefined, busy: Clearing): Standing {
    const row = stores?.byName.get(def.store);
    if (busy.has(def.id))
      return { state: "clearing", sessions: row?.sessions ?? null, bytes: row?.bytes ?? null };
    if (stores === undefined) return { state: "unavailable", sessions: null, bytes: null };
    const reading = (): Standing => ({
      state: "reading",
      sessions: null,
      bytes: null,
      readBytes: this.#opts.readingOf?.(def.store) ?? null,
    });
    // today's index is still being split into stores: no store can say yet what it holds
    if (stores.splitting) return reading();
    // a store the record names that rosetta has not listed yet is one it has not begun to read
    if (row === undefined) return reading();
    switch (row.state) {
      case "live":
        return row.canonical_ready
          ? { state: "kept", sessions: row.sessions, bytes: row.bytes }
          : reading();
      case "starting":
      case "building":
      case "splitting":
      case "rebuilding":
        return reading();
      case "deleting":
        return { state: "clearing", sessions: row.sessions, bytes: row.bytes };
      default:
        // failed, retired, or a word this build does not know: History cannot say what it holds just now
        return { state: "unavailable", sessions: null, bytes: null };
    }
  }

  #sparksRow(standing: Standing): IndexBulk {
    let sparks: number | undefined;
    try {
      sparks = this.#opts.sparks().length;
    } catch (error) {
      this.#logger.warn("fieldd.history.sparks_uncounted", "The sparks could not be counted", {
        reason: reasonOf(error),
      });
    }
    return {
      id: "sparks",
      kind: "sparks",
      ...figures(standing),
      ...(sparks !== undefined ? { sparks } : {}),
    };
  }

  /** This Mac's row facts for one agent kind: its catalog agent, the kind, the root's `~` form. */
  #agentFacts(
    kind: string,
    census: readonly IndexDiscovery[],
  ): { agent?: string; agentKind: string; root?: string } {
    const agent = this.#catalog.idForKind(kind);
    const root =
      (agent === undefined ? undefined : this.#catalog.entry(agent)?.layoutRoot) ??
      census.find((row) => row.kind === kind)?.dataRoot;
    return {
      ...(agent !== undefined ? { agent } : {}),
      agentKind: kind,
      ...(root !== undefined && root.length > 0 ? { root } : {}),
    };
  }

  /** A profile's agents, from the sources rosetta lists for its store, in the catalog's order. */
  #agentsOf(row: StoreRow | undefined): { agents?: string[] } {
    if (row === undefined) return {};
    const ids = new Set<string>();
    for (const source of row.sources) {
      const id = this.#catalog.idForKind(source.kind);
      if (id !== undefined) ids.add(id);
    }
    const order = this.#catalog.table.map((entry) => entry.id);
    return { agents: [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)) };
  }

  /** Where an agent kind's rows stand among This Mac's: the catalog's order, then kinds it does not map by name. */
  #agentOrder(kind: string): readonly (number | string)[] {
    const agent = this.#catalog.idForKind(kind);
    const at = agent === undefined ? -1 : this.#catalog.table.findIndex((row) => row.id === agent);
    return at < 0 ? [this.#catalog.table.length, kind] : [at, kind];
  }

  /** Whether the catalog offers this kind's history to bring in (the same rule `index.enroll` holds). */
  #offersHistory(kind: string): boolean {
    const agent = this.#catalog.idForKind(kind);
    const row = agent === undefined ? undefined : this.#catalog.entry(agent);
    return (
      agent !== undefined &&
      row !== undefined &&
      this.#catalog.isVisible(agent) &&
      row.offers.history
    );
  }
}

// ── pure helpers ──

function figures(
  standing: Standing,
): Pick<IndexBulk, "state" | "sessions" | "bytes" | "readBytes"> {
  return {
    state: standing.state,
    sessions: standing.sessions,
    bytes: standing.bytes,
    ...(standing.readBytes !== undefined ? { readBytes: standing.readBytes } : {}),
  };
}

/** Everything History keeps on this Mac (S16 item 1, amended): the sum of every bulk's bytes, the sparks' included,
 * the remnant's, and the retired stores' no bulk names (`retired`, 2026-11-27). A bulk waiting to be brought in keeps
 * nothing. `null` while any part is unmeasured, and when rosetta's list of stores could not be read at all (`legacy`
 * undefined): never a 0 that stands for "unknown". */
export function keptBytesOf(
  bulks: readonly Pick<IndexBulk, "state" | "bytes">[],
  legacy: { readonly bytes: number | null } | null | undefined,
  retired: { readonly bytes: number | null } | null = null,
): number | null {
  if (legacy === undefined) return null;
  let sum = 0;
  for (const bulk of bulks) {
    if (bulk.state === "waiting") continue;
    if (bulk.bytes === null || bulk.bytes === undefined) return null;
    sum += bulk.bytes;
  }
  for (const part of [legacy, retired]) {
    if (part === null) continue;
    if (part.bytes === null) return null;
    sum += part.bytes;
  }
  return sum;
}

/** The stores rosetta's list reads `retired` that no bulk of the record names (S16 items 1 and 3 as amended
 * 2026-11-27). A lost record leaves them: an outside store whose bring-in was not restored, and the store of a
 * profile deleted with its history kept. rosetta's own names are never among them: the remnant is `legacy`'s. Nor
 * is a store by the sparks' name, at any generation, WHATEVER the record names (HR-V4, 2026-11-28; I7): the sparks'
 * store can hold the only copy of a conversation, "clear all" never deletes it, and a record that does not name the
 * Sparks bulk (a lost record not yet written again names none) must not make it a store no bulk names. */
export function retiredOf(rows: readonly StoreRow[], defs: readonly BulkDef[]): StoreRow[] {
  const named = new Set<string>(defs.map((def) => def.store));
  return rows.filter(
    (row) => servedUnnamed(row) && !named.has(row.name) && !isSparksStore(row.name),
  );
}

const ROSETTAS_OWN = new Set<string>(Object.values(ROSETTA_STORE_NAMES));

/** A store rosetta serves and the record it runs on does not name (`retired`, S2.1), rosetta's own names apart. */
const servedUnnamed = (row: StoreRow): boolean =>
  row.state === "retired" && !ROSETTAS_OWN.has(row.name);

/** Whether `name` is the sparks' store's at some generation: `storeName("sparks", null, n)`. It is read as the
 * record's own seed reads a name (`generationOfName`, S15.5): the generation off the name's tail, then the name
 * composed and compared, so nothing is believed that `storeName` does not give back: `sparks-old` and `sparks-g02`
 * are other stores. */
function isSparksStore(name: string): boolean {
  return generationOfName(name, "sparks", null) > 0;
}

/** The stores rosetta lists retired by the sparks' name at a generation below `current`'s (S16 item 8 step 10). */
function olderSparksStores(rows: readonly StoreRow[], current: string): StoreRow[] {
  const below = generationOfName(current, "sparks", null);
  return rows.filter((row) => {
    if (row.state !== "retired") return false;
    const generation = generationOfName(row.name, "sparks", null);
    return generation > 0 && generation < below;
  });
}

/** Whether rosetta serves, as retired, a store of the sparks' name: with no Sparks bulk in the record, that is the
 * sparks' History the record does not name yet (a lost record not yet written again). */
const sparksStoreServed = (rows: readonly StoreRow[]): boolean =>
  rows.some((row) => row.state === "retired" && isSparksStore(row.name));

function compareOrder(a: readonly (number | string)[], b: readonly (number | string)[]): number {
  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const x = a[at];
    const y = b[at];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

/** A path with `.` and `..` resolved and separators made one, compared as spelled (the sets' own rule). */
function lexical(path: string): string {
  const portable = path.replaceAll("\\", "/");
  const absolute = portable.startsWith("/");
  const parts: string[] = [];
  for (const part of portable.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else if (!absolute) parts.push(part);
  }
  return absolute ? `/${parts.join("/")}` : parts.join("/");
}

/** `path` relative to `folder` when it is the folder or lies inside it on component boundaries, else undefined. */
export function within(path: string, folder: string): string | undefined {
  const inner = lexical(path);
  const outer = lexical(folder);
  if (inner === outer) return "";
  const head = outer.endsWith("/") ? outer : `${outer}/`;
  return inner.startsWith(head) ? inner.slice(head.length) : undefined;
}

/** A spark's folder as spelled, and as each other spelling of the homes would spell it (the homes as spelled and as
 * realpath'd: an agent may record either). */
function spellingsOf(folder: string, homes: readonly string[]): string[] {
  const spellings = new Set([lexical(folder)]);
  for (const home of homes) {
    const rest = within(folder, home);
    if (rest === undefined) continue;
    for (const other of homes) spellings.add(lexical(rest === "" ? other : `${other}/${rest}`));
  }
  return [...spellings];
}

/** A sum of figures that are each a number or unsaid: `null` when any is unsaid. */
function sumOf(values: readonly (number | null | undefined)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (typeof value !== "number") return null;
    sum += value;
  }
  return sum;
}

/** The Sparks bulk, spark by spark (S16 item 7). Pure. */
export function sparkHistoryOf(
  existing: readonly SparkFacts[],
  rows: readonly StoreSessionRow[],
  standing: Standing,
  homes: readonly string[],
): ComposeSparksHistoryResult {
  const spellings = existing.map((spark) => ({
    id: spark.id,
    folders: spellingsOf(spark.folder, homes),
  }));
  const mine = new Map<string, StoreSessionRow[]>(existing.map((spark) => [spark.id, []]));
  const rest: StoreSessionRow[] = [];
  for (const row of rows) {
    const cwd = row.cwd;
    const owner =
      typeof cwd === "string"
        ? spellings.find((spark) =>
            spark.folders.some((folder) => within(cwd, folder) !== undefined),
          )
        : undefined;
    if (owner === undefined) rest.push(row);
    else mine.get(owner.id)?.push(row);
  }

  const sparks: ComposeSparkHistoryRow[] = existing.map((spark) => {
    const its = mine.get(spark.id) ?? [];
    const last = its.reduce<number | null>(
      (latest, row) =>
        typeof row.last_at === "number" && (latest === null || row.last_at > latest)
          ? row.last_at
          : latest,
      null,
    );
    return {
      id: spark.id,
      conversations: its.length,
      lastActiveAt: last,
      bytes: sumOf(its.map((row) => row.bytes)),
    };
  });
  sparks.sort(
    (a, b) =>
      (b.lastActiveAt ?? Number.NEGATIVE_INFINITY) - (a.lastActiveAt ?? Number.NEGATIVE_INFINITY) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  // a deleted spark is the folder under the homes its conversations name; a conversation that names no folder there
  // is counted, never given a spark
  const gone = new Set<string>();
  for (const row of rest) {
    const cwd = row.cwd;
    if (typeof cwd !== "string") continue;
    for (const home of homes) {
      const inside = within(cwd, home);
      const name = inside?.split("/")[0];
      if (name !== undefined && name.length > 0) {
        gone.add(name);
        break;
      }
    }
  }
  const deleted: ComposeSparkHistoryCount = {
    sparks: gone.size,
    conversations: rest.length,
    bytes: sumOf(rest.map((row) => row.bytes)),
  };
  const total: ComposeSparkHistoryCount = {
    sparks: existing.length,
    conversations: rows.length,
    bytes: standing.bytes,
  };
  // The last clear, as the sparks that exist say it (each record's `historyClearedAt`): the ports give no time per
  // bulk. So it is `null` after a clear that found no spark, or once every spark it found was deleted.
  const cleared = existing.reduce<number | null>((latest, spark) => {
    const at =
      typeof spark.historyClearedAt === "string" ? Date.parse(spark.historyClearedAt) : Number.NaN;
    return Number.isFinite(at) && (latest === null || at > latest) ? at : latest;
  }, null);
  return { state: standing.state, sparks, deleted, total, clearedAt: cleared };
}

const keyOf = (agent: string, session: string): string => JSON.stringify([agent, session]);

/** A clear committed (from step 4 on) that did not finish: UNAVAILABLE `{service: "index", state: "clearing"}`, NOT
 * retryable (S16 items 2, 3 and 8 as amended, 2026-11-28). I8 finishes one whose tombs name a store the record still
 * lists, and the bulk's row reads `clearing` until then; the next publish carries one that wrote no tomb (an outside
 * bulk, a Sparks clear whose store listed nothing). The window keeps its "Clearing…" and reads again until the
 * bulk's row no longer reads `clearing`. Before step 4 a clear answers its refusals or `clear-failed`, having changed
 * nothing. */
export function clearingRefusal(
  words = "History is still clearing: the clear began and is finished at the next ready",
): RpcCallError {
  return new RpcCallError("UNAVAILABLE", words, false, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_INDEX,
    state: HISTORY_CLEAR_REFUSALS.STATE_CLEARING,
  });
}

/** A clear refused, changing nothing: UNAVAILABLE `{service: "index", state}`, retryable (S16 item 2, S15.7 step 2). */
function staleConfirmation(): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "History changed. Review it again before clearing.",
    false,
    { reason: HISTORY_CLEAR_REFUSALS.REASON_STALE_CONFIRMATION },
  );
}

function refusal(state: string, more: { readonly remaining?: number } = {}): RpcCallError {
  return new RpcCallError("UNAVAILABLE", `History was not cleared: ${state}`, true, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_INDEX,
    state,
    ...more,
  });
}

/** Step 7: a bulk's figures from the reload's `deleted` row for its store, else from what step 3 read. */
function figuresOf(
  outcome: ReloadOutcome,
  store: string,
  read: IndexClearedFigures,
): IndexClearedFigures {
  const row =
    outcome.state === "applied"
      ? outcome.response.stores.find((each) => each.name === store && each.change === "deleted")
      : undefined;
  if (row === undefined) return read;
  return { sessions: row.sessions ?? read.sessions, bytes: row.bytes ?? read.bytes ?? null };
}

/** Several clears' figures as one: bytes `null` when any part is unsaid. */
function sumFigures(parts: readonly IndexClearedFigures[]): IndexClearedFigures {
  return {
    sessions: parts.reduce((sum, part) => sum + part.sessions, 0),
    bytes: sumOf(parts.map((part) => part.bytes)),
  };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** History, or the sparks, cannot be read just now (Settings → Sparks says so, never an empty page). */
function unreadable(): RpcCallError {
  return new RpcCallError("UNAVAILABLE", "History cannot be read just now", true, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_INDEX,
    state: "unavailable",
  });
}
