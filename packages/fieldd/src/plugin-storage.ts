import { readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PLUGIN_LIMITS } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { RpcCallError } from "./native-link";
import { commitFile, type PluginDataHome, syncFolder } from "./store-homes";
import { exists } from "./vault/migration-io";

// Plugin KV storage (spec §16.3, P5): small JSON control data, self-scoped,
// quota-bounded, persisted as `kv.json` in the plugin's folder of its home
// (store-homes.ts: the storage vault, or <dataDir>/plugins/<id>/data in a
// fieldd with none). KEYS ARE OPAQUE — they index a JSON map and never touch
// the filesystem, so "../.." is data, not a path (the traversal tests pin it).
// File STREAMS (§16.3 files) are deliberately absent this slice: bodies ride
// a ticketed lane (EL2), and that lane is its own slice.
//
// Quota errors are typed with current/limit bytes and the §22.5 discriminator
// (pluginKind: PLUGIN_QUOTA_EXCEEDED).
//
// What a plugin saved is the person's, and its drive can go away at any moment
// (2026-12-16; store-homes.ts says the rules):
// - Only a file that is not there, in a home that stands, is a plugin that
//   saved nothing. One that can't be read, or that this version did not write,
//   is refused and never written over: until then any failed read was "first
//   use", and the next `set` replaced the person's data with one key.
// - A `set` that answers is on the disk: written beside, synced, renamed, the
//   folder synced. What is served is never ahead of it.
// - One act at a time per plugin, in the order they were asked: two writes that
//   overlapped each started from the same entries, and the first one's key was
//   lost. The saves that wait together, with nothing else asked between them,
//   are one write, so a plugin that saves at each step of a drag does not make
//   its next read wait for every step.

/** A plugin's file, and what a write a kill cut short left beside it: never read, removed at the plugin's next use. */
export const KV_FILE = "kv.json";
export const KV_TEMP = "kv.json.tmp";

export interface KvFile {
  version: 1;
  entries: Record<string, unknown>;
}

/** A `kv.json` as version 1 writes it, or nothing. Strict: a field this version does not know would be dropped by its
 * next write. The store and the vault's own check (vault/verify-plugins.ts) both read a file through this. */
export function kvFileOf(text: string): KvFile | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const { version, entries, ...unknown } = parsed as Record<string, unknown>;
  if (version !== 1 || Object.keys(unknown).length > 0) return undefined;
  if (typeof entries !== "object" || entries === null || Array.isArray(entries)) return undefined;
  return { version, entries: entries as Record<string, unknown> };
}

/** What the store answers when its disk does not: never a path or an error's own words. */
const REFUSED = {
  read: "VibeField can't read what this plugin saved; nothing was changed",
  save: "VibeField can't save this plugin's data",
  remove: "VibeField can't remove this plugin's data",
} as const;
/** A file that is there and is not one this version wrote: asking again finds the same. */
const DAMAGED = "damaged";

type Entries = KvFile["entries"];
/** What one save makes of a plugin's entries. It throws the save's own refusal, and then changes nothing. */
type Edit = (entries: Entries) => Entries;
/** Saves waiting for one turn, and what that turn answers each of them: nothing, or its refusal. */
interface Waiting {
  readonly edits: Edit[];
  readonly written: Promise<unknown[]>;
}

export class PluginKvStore {
  /** Each plugin's file as it was last read or written. */
  private readonly cache = new Map<string, KvFile>();
  /** Each plugin's last act, once it has ended either way. */
  private readonly turns = new Map<string, Promise<unknown>>();
  /** Each plugin's saves that wait for a turn another save may still join. */
  private readonly waiting = new Map<string, Waiting>();

  constructor(
    private readonly home: PluginDataHome,
    private readonly log: Logger = createNoopLogger(),
  ) {}

  /** Run `body` after the plugin's earlier acts. An error that is not already an answer is said in fieldd's log by its
   * code and answered in the store's words. */
  private inTurn<T>(
    pluginId: string,
    act: keyof typeof REFUSED,
    body: () => Promise<T>,
  ): Promise<T> {
    this.waiting.delete(pluginId); // a save asked after this act takes its turn after it
    const turn = (this.turns.get(pluginId) ?? Promise.resolve()).then(async () => {
      try {
        return await body();
      } catch (error) {
        if (error instanceof RpcCallError) throw error;
        const code = (error as NodeJS.ErrnoException).code ?? "unavailable";
        this.log.warn(
          "fieldd.plugin_storage.refused",
          "What a plugin saved could not be read, saved or removed; the plugin was told",
          { pluginId, act, code },
        );
        throw new RpcCallError("UNAVAILABLE", REFUSED[act], code !== DAMAGED, {
          service: "plugin-storage",
          state: "unavailable",
          code,
        });
      }
    });
    this.turns.set(
      pluginId,
      turn.catch(() => undefined),
    );
    return turn;
  }

  private async load(pluginId: string): Promise<KvFile> {
    this.home.check();
    const cached = this.cache.get(pluginId);
    if (cached !== undefined) return cached;
    const dir = this.home.of(pluginId);
    // a leftover that can't be removed now is replaced by the next write, or refuses it
    await rm(join(dir, KV_TEMP), { force: true }).catch(() => undefined);
    let text: string | undefined;
    try {
      text = await readFile(join(dir, KV_FILE), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    // asked again: a drive that went away reads as a plugin that saved nothing
    this.home.check();
    const file = text === undefined ? { version: 1 as const, entries: {} } : kvFileOf(text);
    if (file === undefined)
      throw Object.assign(new Error("a plugin's saved data can't be read"), { code: DAMAGED });
    this.cache.set(pluginId, file);
    return file;
  }

  /** One save, joined to those that wait already. */
  private async save(pluginId: string, edit: Edit): Promise<void> {
    let group = this.waiting.get(pluginId);
    if (group === undefined) {
      const edits: Edit[] = [];
      const written = this.inTurn(pluginId, "save", () => this.write(pluginId, edits));
      group = { edits, written };
      this.waiting.set(pluginId, group);
    }
    const place = group.edits.push(edit) - 1;
    const refused = (await group.written)[place];
    if (refused !== undefined) throw refused;
  }

  private async write(pluginId: string, edits: readonly Edit[]): Promise<unknown[]> {
    // its turn has come: a save asked from here on waits for the next
    if (this.waiting.get(pluginId)?.edits === edits) this.waiting.delete(pluginId);
    const { entries: before } = await this.load(pluginId);
    let entries = before;
    const refused = edits.map((edit) => {
      try {
        entries = edit(entries);
        return undefined;
      } catch (error) {
        return error;
      }
    });
    if (entries === before) return refused;
    const dir = this.home.of(pluginId);
    const temp = join(dir, KV_TEMP);
    this.home.mkdir(dir); // asks first whether the home still stands
    // a write that fails part way is read back from the disk, whichever side of the rename it stopped on
    this.cache.delete(pluginId);
    await rm(temp, { force: true });
    const file: KvFile = { version: 1, entries };
    await commitFile(this.home, join(dir, KV_FILE), `${JSON.stringify(file)}\n`, temp);
    this.cache.set(pluginId, file);
    return refused;
  }

  async get(pluginId: string, key: string): Promise<unknown> {
    return await this.inTurn(pluginId, "read", async () => {
      const { entries } = await this.load(pluginId);
      return Object.hasOwn(entries, key) ? entries[key] : null;
    });
  }

  async set(pluginId: string, key: string, value: unknown): Promise<void> {
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new RpcCallError("PRECONDITION_FAILED", "kv values must be JSON-serializable", false);
    }
    if (serialized === undefined)
      throw new RpcCallError("PRECONDITION_FAILED", "kv values must be JSON-serializable", false);
    const valueBytes = Buffer.byteLength(serialized, "utf8");
    if (valueBytes > PLUGIN_LIMITS.KV_VALUE_MAX_BYTES)
      throw new RpcCallError("PRECONDITION_FAILED", `kv value exceeds the per-value cap`, false, {
        pluginKind: "PLUGIN_QUOTA_EXCEEDED",
        currentBytes: valueBytes,
        limitBytes: PLUGIN_LIMITS.KV_VALUE_MAX_BYTES,
      });
    await this.save(pluginId, (entries) => {
      const next = { ...entries, [key]: JSON.parse(serialized) as unknown };
      const totalBytes = Buffer.byteLength(JSON.stringify({ version: 1, entries: next }), "utf8");
      if (totalBytes > PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES)
        throw new RpcCallError("PRECONDITION_FAILED", `kv store exceeds its total quota`, false, {
          pluginKind: "PLUGIN_QUOTA_EXCEEDED",
          currentBytes: totalBytes,
          limitBytes: PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES,
        });
      return next;
    });
  }

  async delete(pluginId: string, key: string): Promise<void> {
    await this.save(pluginId, (entries) => {
      if (!Object.hasOwn(entries, key)) return entries;
      const next = { ...entries };
      delete next[key];
      return next;
    });
  }

  async list(pluginId: string, prefix?: string): Promise<string[]> {
    return await this.inTurn(pluginId, "read", async () => {
      const keys = Object.keys((await this.load(pluginId)).entries).sort();
      return prefix === undefined ? keys : keys.filter((k) => k.startsWith(prefix));
    });
  }

  /** An uninstall that takes the data: all the plugin saved goes, a file that can't be read with it, and so does what
   * was held of it, so the same plugin installed again starts from nothing. */
  async remove(pluginId: string): Promise<void> {
    await this.inTurn(pluginId, "remove", async () => {
      const dir = this.home.of(pluginId);
      this.home.check();
      this.cache.delete(pluginId);
      if (await exists(dir)) {
        await rm(dir, { recursive: true });
        await syncFolder(dirname(dir));
      }
      this.home.check();
    });
  }

  /** fieldd's stop waits here for what is still being written. Each act answered its own caller, so this never throws. */
  async drain(): Promise<void> {
    await Promise.all(this.turns.values());
  }
}
