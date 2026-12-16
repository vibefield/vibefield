import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CONTRACTS_VERSION,
  isAlwaysInstalled,
  PLUGIN_LIMITS,
  type PluginsInstallParams,
  type PluginsUpdatesCheckResult,
  type PluginUpdateInfo,
  type RegistryIndex,
  RegistryIndex as RegistryIndexSchema,
  type RegistryListedAs,
  type RegistryRelease,
  registryListedAs,
  validatePluginManifest,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { readVfpluginEntry, unpackVfplugin, verifyRegistryIndex } from "@vibefield/plugin-build";
import { RpcCallError } from "./native-link";
import {
  type ImmutablePluginArtifact,
  PLUGIN_KEPT_ARTIFACT_FILE,
  PluginArtifactCommitIndeterminateError,
  PluginArtifactSlotMismatchError,
  PluginArtifactStore,
} from "./plugin-artifact-store";
import {
  contractsRangeSatisfied,
  manifestHashOf,
  type PluginRegistryCandidate,
  type PluginRegistryService,
} from "./plugin-registry";

// RegistryInstallService (P7, spec §5.3.1): fetch index → VERIFY signature →
// fetch artifact → sha256 MUST match the index → unpack (traversal-proof
// reader) → durable immutable candidate → atomic current-pointer CAS → §9
// re-scan. A mismatch is PLUGIN_ARTIFACT_MISMATCH and the artifact is
// DISCARDED — never partially installed. Fetches happen only on user action
// (no push feed, no phone-home, no identity — §5.3.1/EL3); file:// registries
// serve tests and the offline path.

export interface RegistryInstallConfig {
  dataDir: string;
  plugins: PluginRegistryService;
  /** Remove what a plugin saved (2026-12-16). Its store keeps that, and knows where; this service knows the plugin's
   * code and, under <dataDir>, its settings. */
  removeData: (pluginId: string) => Promise<void>;
  /** index.json location — file:// or http(s)://; unset = no registry
   * configured, install refuses honestly */
  registryUrl?: string;
  /** the shipped maintainer verify key (base64); unset = refuse (never
   * install unsigned) */
  registryPublicKey?: string;
  fetchImpl?: typeof fetch;
  /** MK-2b (2026-11-11, MK-D5): how long one registry fetch may take before it answers as unreachable;
   * tests shorten it. Item 329 (2026-11-14): also how long a plugin's download may go with no byte. */
  fetchTimeoutMs?: number;
  /** Item 329 (2026-11-14): the tests' seams alone (daemon.ts never passes them): the caps and the download's
   * deadline. */
  fetchBounds?: { artifactMaxBytes?: number; artifactDeadlineMs?: number; indexMaxBytes?: number };
  /** MK-2c (2026-11-11, G1): whether a community plugin may install now. Absent, none may. daemon.ts passes
   * `COMMUNITY_SWITCH_DRAWN && the person's switch`; a test passes its own to an installer it builds. */
  communityAllowed?: () => Promise<boolean>;
  /** MK-2c (the floor, VF-PM 10:08:59Z): the held plugin list's `generatedAt`, or null with none held. An index
   * older than it is refused, as the catalog's own read refuses one (`plugin-catalog.ts`). */
  indexFloor?: () => Promise<number | null>;
  /** MK-O3 (O3-B, 2026-11-12): the catalog's hand-over (`plugin-catalog.ts`, `holdVerified`). An install hands it the
   * index it read and verified, and the catalog holds it as the person's read would. Absent (an installer a test
   * builds alone), nothing is held. */
  holdVerifiedIndex?: (signed: { bytes: Buffer; signature: string }) => Promise<boolean>;
  logger?: Logger;
}

/** MK-2c (G1): the refusal's reason code, the community switch's own word (MK-2a's audit says it too). */
export const COMMUNITY_SWITCH_CLOSED = "COMMUNITY_SWITCH_CLOSED";

/** MK-2b (MK-D5): a registry host that does not answer is offline, never a hang. */
export const REGISTRY_FETCH_TIMEOUT_MS = 20_000;

/** Item 329 (2026-11-14): the most bytes one plugin's download may have. A body past it is refused while it is read,
 * before the hash, so it is never held whole. */
export const ARTIFACT_MAX_BYTES = 64 * 1024 * 1024;
/** Item 329: how long one plugin's download may take, start to end. One that gets no byte for the list's timeout
 * (`REGISTRY_FETCH_TIMEOUT_MS`) ends sooner. Either way it answers as unreachable. */
export const ARTIFACT_FETCH_DEADLINE_MS = 5 * 60_000;
/** Item 329: the most bytes the plugin list may have, sized as the catalog's 4,096 entries at 2 KiB each. The schema
 * does not hold an entry to 2 KiB: one with a long history runs larger, and a list past the cap is refused whole. */
export const REGISTRY_INDEX_MAX_BYTES = 8 * 1024 * 1024;
/** Item 329: the most bytes the list's signature may have (an Ed25519 signature is 88 characters in base64) */
export const REGISTRY_SIGNATURE_MAX_BYTES = 4 * 1024;

/** Item 329: one fetch's bounds. `maxBytes` holds on every road. On http(s), `stallMs` ends a read that gets no byte
 * for that long and `deadlineMs` one that has not ended by then; a file is read at most its cap, with no clock. */
interface FetchBounds {
  maxBytes: number;
  stallMs: number;
  deadlineMs: number;
}

/** Item 329: a bounded fetch stopped, by its cap or by its clock. Its caller says it and gives it its kind. */
class FetchStopped extends Error {
  readonly reason: "size" | "time";

  constructor(reason: "size" | "time", detail: string) {
    super(detail);
    this.name = "FetchStopped";
    this.reason = reason;
  }
}

/** MK-2b (MK-D5): the one unreachable answer. The catalog reads it as offline; it is worth trying again. */
const unreachable = (detail: string): RpcCallError =>
  new RpcCallError("UNAVAILABLE", `registry unreachable: ${detail}`, true, {
    pluginKind: "PLUGIN_SOURCE_UNAVAILABLE",
  });

/** MK-2e (2026-11-11; MK-E9, B1): one listing picture's read. Its bytes are not checked here: the catalog hashes them
 * against the pin (`plugin-catalog.ts`). */
export type ListingFileRead =
  | { ok: true; bytes: Buffer }
  | { ok: false; reason: "size" | "unreachable" };

/** MK-2b (L1): the carriers a parse may catch to undefined, by where they sit. */
const ENTRY_CARRIERS = ["rung", "listing"] as const;

/** A verified, durable candidate that is still invisible to discovery. PRC-5c
 * will carry this handle through the participant prepare barrier before the
 * pointer is committed. */
export interface PreparedRegistryInstall {
  readonly id: string;
  readonly version: string;
  readonly baseSlot: string | null;
  readonly baseCommitEpoch: number;
  readonly artifact: ImmutablePluginArtifact;
  readonly runtime: PluginRegistryCandidate;
  /** MK-2c (2026-11-11, G2): the signed entry's verdict, carried in memory from prepare to commit; never re-read
   * from a file under `<dataDir>` */
  readonly listedAs: RegistryListedAs;
  /** the `generatedAt` of the index the entry came from, for a refusal's data */
  readonly indexGeneratedAt: number;
  /** MK-O2 (2026-11-12): the canonical hash of the manifest inside the bytes the signed list pins, read in memory. The
   * candidate's row, which the install card is read from, is held to it at prepare and again at commit. */
  readonly pinnedManifestHash: string;
}

const MANIFEST_FILE = "vibefield.plugin.json";

/** MK-O2: a manifest's canonical hash (the row's own `manifestHash`), or null when it does not parse and validate */
function hashOfManifestBytes(bytes: Buffer): string | null {
  if (bytes.length > PLUGIN_LIMITS.MANIFEST_MAX_BYTES) return null;
  try {
    const validation = validatePluginManifest(JSON.parse(bytes.toString("utf8")));
    return validation.ok ? manifestHashOf(validation.manifest) : null;
  } catch {
    return null;
  }
}

/** MK-O2: the hash of the manifest a `.vfplugin` carries, read in memory and never written. Null when it carries
 * none that validates: the steps after refuse such an artifact as they always have. */
function pinnedManifestHashOf(artifactBytes: Buffer): string | null {
  try {
    const raw = readVfpluginEntry(artifactBytes, MANIFEST_FILE);
    return raw === null ? null : hashOfManifestBytes(raw);
  } catch {
    return null;
  }
}

/** MK-O2: the hash of the manifest in a revision slot on disk, read at most its cap, or null */
async function slotManifestHash(root: string): Promise<string | null> {
  const read = await readFileCapped(join(root, MANIFEST_FILE), PLUGIN_LIMITS.MANIFEST_MAX_BYTES);
  return read.ok ? hashOfManifestBytes(read.bytes) : null;
}

/** MK-O3 (O3-B): a failure as its reason code alone, its kind or its code and never its text (rule 22). O3-C's hold
 * says its failures the same way (`plugin-community-hold.ts`). */
export function failureCode(error: unknown): string {
  const code =
    error instanceof RpcCallError ? error.kind : (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code.slice(0, 64) : "UNKNOWN";
}

const sha256hex = (bytes: Buffer): string =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** MK-2e: an index-relative path as URL segments, each percent-encoded. */
const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** Item 330 (MK-E11, 2026-11-14): a plugin's namespace, its id's first segment. Index v2 holds an entry's `publisher`
 * to it (`RegistryPluginEntryV2`), and a bundled row's provenance names "vibefield" (`plugin-registry.ts`). */
const namespaceOf = (pluginId: string): string => pluginId.split(".")[0] ?? pluginId;

/** MK-2e: a regular file's bytes, at most `maxBytes`, opened without following a link at its last component. The
 * size is read from the open handle, and the read stops one byte past it: a file that grew while it was read is
 * refused (past the cap, `size`; under it, `unreachable`), never read on. Item 329 (2026-11-14): `followLink` opens
 * through one, for the plugin list's and the download's file roads, which followed one with `readFile` before. */
export async function readFileCapped(
  file: string,
  maxBytes: number,
  opts: { followLink?: boolean } = {},
): Promise<ListingFileRead> {
  const flags =
    opts.followLink === true ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NOFOLLOW;
  const handle = await open(file, flags);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return { ok: false, reason: "unreachable" };
    if (stat.size > maxBytes) return { ok: false, reason: "size" };
    const buffer = Buffer.alloc(stat.size + 1);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    if (total > stat.size) return { ok: false, reason: total > maxBytes ? "size" : "unreachable" };
    return { ok: true, bytes: buffer.subarray(0, total) };
  } finally {
    await handle.close();
  }
}

/** minimal semver compare for update checks (a.b.c only — prerelease tags
 * compare as strings, honestly crude until a real semver lands) */
export function semverNewer(candidate: string, installed: string): boolean {
  const parse = (v: string): number[] => v.split("-")[0]?.split(".").map(Number) ?? [];
  const a = parse(candidate);
  const b = parse(installed);
  for (let i = 0; i < 3; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** MK-UC (2026-11-14; DESIGN.md "The updates flow"): what a read of the plugin list says of a plugin you have that it
 * can't update goes to the log, one line each — a newer release that needs a newer VibeField, with the floors that
 * are VibeField's insides, and a plugin the list no longer names. Both reads say them: `updatesCheck`, and the
 * popup's (`PluginCatalogService.refresh`). Nothing here reaches a window.
 *
 * N24's second half (2026-11-17): a plugin's line is said once while it stands, not on every read. The popup reads
 * the list on each open, so a plugin that stays behind was said again at every open. A line that changes (another
 * release, other floors, the version you have) is said again; one that clears (listed again, an update this VibeField
 * takes, the plugin gone from this desktop) is forgotten, so its return is said. What was said is kept in memory
 * alone, as the catalog's held refusal is (`plugin-catalog.ts`), so a restart says each standing line once more. The
 * installer keeps one (`RegistryInstallService.updatesRead`), and the catalog given that installer reads with it, so
 * neither read says again what the other said. */
export class UpdatesReadLog {
  /** each plugin's line as last said, by id: only plugins whose line stands */
  private said = new Map<string, string>();

  /** One read's lines, each said only where it is new. */
  say(
    log: Logger,
    installed: ReadonlyArray<{
      readonly id: string;
      readonly version: string;
      readonly source: string;
    }>,
    index: RegistryIndex,
  ): void {
    const standing = new Map<string, string>();
    for (const record of installed) {
      if (record.source !== "registry") continue;
      const entry = index.plugins[record.id];
      if (entry === undefined) {
        const line = JSON.stringify(["unlisted", record.version]);
        standing.set(record.id, line);
        if (this.said.get(record.id) !== line)
          log.info("fieldd.plugin_updates.unlisted", "A plugin you have is no longer listed", {
            pluginId: record.id,
            installedVersion: record.version,
          });
        continue;
      }
      const { version, minApp, minContracts } = entry.latest;
      if (
        !semverNewer(version, record.version) ||
        contractsRangeSatisfied(CONTRACTS_VERSION, minContracts)
      )
        continue;
      const line = JSON.stringify(["incompatible", record.version, version, minApp, minContracts]);
      standing.set(record.id, line);
      if (this.said.get(record.id) !== line)
        log.info("fieldd.plugin_updates.incompatible", "An update needs a newer VibeField", {
          pluginId: record.id,
          installedVersion: record.version,
          version,
          minApp,
          minContracts,
        });
    }
    this.said = standing;
  }
}

export class RegistryInstallService {
  private readonly log: Logger;
  private readonly artifacts: PluginArtifactStore;
  readonly installedRoot: string;
  /** MK-2b (2026-11-11, L1): a list's dropped carriers are said once per its `generatedAt`, not on every
   * read of it */
  private readonly droppedLogged = new Set<number>();
  /** N24's second half (2026-11-17): a plugin's updates line is said once while it stands (`UpdatesReadLog`). The
   * catalog given this installer reads with this one too (`plugin-catalog.ts`), so the two reads share it. */
  readonly updatesRead = new UpdatesReadLog();

  constructor(private readonly cfg: RegistryInstallConfig) {
    this.log = (cfg.logger ?? createNoopLogger()).child({ component: "plugin.install" });
    this.installedRoot = join(cfg.dataDir, "plugins", "installed");
    this.artifacts = new PluginArtifactStore(this.installedRoot);
  }

  /** Boot cleanup is deliberately narrow: only unpublished staging/temp
   * state is removed; every immutable revision remains available for recovery. */
  async recover(): Promise<{ removed: number }> {
    const result = await this.artifacts.recover();
    if (result.removed > 0) {
      this.log.info(
        "fieldd.plugin_install.orphans_recovered",
        "Removed unpublished plugin installation state after restart",
        { removed: result.removed },
      );
    }
    return result;
  }

  /** fetch + signature-verify + parse the index (§5.3.1 — the byte is the
   * unit of trust: the signature covers the exact file, never a re-canon). */
  async fetchIndex(): Promise<{ index: RegistryIndex; indexRef: string }> {
    const { index, signed } = await this.verifiedIndex();
    return { index, indexRef: signed.indexRef };
  }

  /** `fetchIndex`'s read, with the signed bytes it verified kept for an install's hand-over (MK-O3, O3-B). */
  private async verifiedIndex(): Promise<{
    index: RegistryIndex;
    signed: { bytes: Buffer; signature: string; indexRef: string };
  }> {
    const signed = await this.fetchSignedIndex();
    const index = this.parseIndex(signed.bytes);
    // MK-2c (2026-11-11; the floor, VF-PM 10:08:59Z): where a list is held, an install's or an updates check's
    // index is held to it, as the catalog's read is; an equal one passes, and with none held nothing changes
    const floor = (await this.cfg.indexFloor?.()) ?? null;
    if (floor !== null && index.generatedAt < floor) {
      this.log.warn(
        "fieldd.plugin_install.index_refused",
        "A plugin list older than the one held was refused",
        { reason: "rollback", heldGeneratedAt: floor, generatedAt: index.generatedAt },
      );
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the plugin list is older than the one VibeField holds",
        false,
        { pluginKind: "PLUGIN_SOURCE_UNAVAILABLE" },
      );
    }
    return { index, signed };
  }

  /** MK-O3 (O3-B, 2026-11-12): the list this install read and verified, handed to the catalog to hold. A hand-over
   * that fails does not fail the install: it is said by its reason code, and the list held stays as it was. */
  private async holdList(signed: { bytes: Buffer; signature: string }): Promise<void> {
    const hold = this.cfg.holdVerifiedIndex;
    if (hold === undefined) return;
    try {
      await hold({ bytes: signed.bytes, signature: signed.signature });
    } catch (error) {
      this.log.warn(
        "fieldd.plugin_install.list_not_held",
        "The plugin list this install read could not be kept; the install goes on",
        { reason: failureCode(error) },
      );
    }
  }

  /** MK-2b (2026-11-11): a registry is configured only with both its location and its verify key. */
  registryConfigured(): boolean {
    return this.cfg.registryUrl !== undefined && this.cfg.registryPublicKey !== undefined;
  }

  /** MK-2b: fetch the index's exact bytes and its signature, and verify them; nothing is parsed
   * here, so the catalog can hold the exact bytes as fetched (base64, with the signature, in its one
   * held file, `plugin-catalog.ts`). */
  async fetchSignedIndex(): Promise<{ bytes: Buffer; signature: string; indexRef: string }> {
    const url = this.cfg.registryUrl;
    if (url === undefined)
      throw new RpcCallError("UNAVAILABLE", "no plugin registry is configured", false, {
        pluginKind: "PLUGIN_SOURCE_UNAVAILABLE",
      });
    if (this.cfg.registryPublicKey === undefined)
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "no registry verify key is configured — unsigned indexes never install",
        false,
      );
    // MK-2b's timeout bounds each of the two fetches start to end; item 329 (2026-11-14) gives each its cap
    const timeoutMs = this.cfg.fetchTimeoutMs ?? REGISTRY_FETCH_TIMEOUT_MS;
    const bounds = (maxBytes: number): FetchBounds => ({
      maxBytes,
      stallMs: timeoutMs,
      deadlineMs: timeoutMs,
    });
    const indexMaxBytes = this.cfg.fetchBounds?.indexMaxBytes ?? REGISTRY_INDEX_MAX_BYTES;
    let bytes: Buffer;
    let signature: string;
    try {
      bytes = await this.fetchBytes(url, bounds(indexMaxBytes));
      const sig = await this.fetchBytes(`${url}.sig`, bounds(REGISTRY_SIGNATURE_MAX_BYTES));
      signature = sig.toString("utf8").trim();
    } catch (error) {
      throw this.listStopped(error);
    }
    if (!this.verifyIndex(bytes, signature)) {
      this.refused("signature");
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "registry index signature verification FAILED — refusing the index",
        false,
        { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
      );
    }
    return { bytes, signature, indexRef: url };
  }

  /** MK-2b: the configured key's verdict over exact bytes (the catalog re-verifies its held list
   * with it on every read). No key, no verdict but false. */
  verifyIndex(bytes: Buffer, signature: string): boolean {
    const key = this.cfg.registryPublicKey;
    return key !== undefined && verifyRegistryIndex(bytes, signature, key);
  }

  /** MK-2b: verified bytes to the typed index. A carrier the schema caught is logged (L1); a
   * refusal is logged with its reason (L2). Neither line carries the bytes or a value. */
  parseIndex(bytes: Buffer): RegistryIndex {
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString("utf8"));
    } catch {
      this.refused("not-json");
      throw new RpcCallError("PRECONDITION_FAILED", "registry index is not JSON", false);
    }
    const index = RegistryIndexSchema.safeParse(parsed);
    if (!index.success) {
      this.refused("schema");
      throw new RpcCallError("PRECONDITION_FAILED", "registry index failed its schema", false);
    }
    this.logDropped(parsed, index.data);
    return index.data;
  }

  /** L2 (custody note §6): "Diagnostics has the details" is true only if the refusal is logged. */
  private refused(reason: "signature" | "not-json" | "schema" | "size"): void {
    this.log.warn(
      "fieldd.plugin_install.index_refused",
      "A plugin list arrived that VibeField could not use, and was refused",
      { reason },
    );
  }

  /** Item 329 (2026-11-14): a stop of the list's fetch, said as MK-2b and L2 say the list's other ends. Past its cap,
   * the list or its signature is refused, by its reason (the catalog reads that as refused), in words that name no
   * inside: Settings → Plugins' update row shows this text as it is. By the clock it is unreachable (offline),
   * MK-2b's answer and text as before. Anything else passes as it came. */
  private listStopped(error: unknown): unknown {
    if (!(error instanceof FetchStopped)) return error;
    if (error.reason === "time") return unreachable(error.message);
    this.refused("size");
    return new RpcCallError(
      "PRECONDITION_FAILED",
      "the plugin list is larger than VibeField reads — refused",
      false,
    );
  }

  /** L1 (custody note §6): a listing, rung or pick the schema caught goes unshown; say which, by
   * plugin id and field, once per list (`generatedAt`), never the value. */
  private logDropped(raw: unknown, index: RegistryIndex): void {
    if (this.droppedLogged.has(index.generatedAt)) return;
    this.droppedLogged.add(index.generatedAt);
    const rawIndex = raw as {
      plugins?: Record<string, Record<string, unknown> | undefined>;
      featured?: unknown;
    };
    for (const [id, entry] of Object.entries(index.plugins)) {
      const rawEntry = rawIndex.plugins?.[id];
      for (const field of ENTRY_CARRIERS) {
        if (rawEntry?.[field] !== undefined && entry[field] === undefined)
          this.log.warn(
            "fieldd.plugin_install.listing_dropped",
            "A listed plugin's field did not parse, so it goes unshown",
            { pluginId: id, field },
          );
      }
    }
    if (rawIndex.featured !== undefined && index.featured === undefined)
      this.log.warn(
        "fieldd.plugin_install.listing_dropped",
        "The maintainers' pick did not parse, so it goes unshown",
        { field: "featured" },
      );
  }

  /** Resolve, verify, unpack, and durably publish an immutable candidate slot.
   * Discovery remains on the old pointer until commit().
   *
   * Item 322: a folder already at the artifact's slot that does not hold the
   * artifact's files is refused as an artifact mismatch, the kind the window
   * already has a sentence for. The words name no path on this device, and
   * that folder is left as it was found. */
  async prepare(params: PluginsInstallParams): Promise<PreparedRegistryInstall> {
    try {
      return await this.prepareVerified(params);
    } catch (error) {
      if (!(error instanceof PluginArtifactSlotMismatchError)) throw error;
      this.log.warn(
        "fieldd.plugin_install.slot_mismatch",
        "A revision already at the artifact's slot does not hold the artifact's files; refused",
        { pluginId: error.pluginId, slot: error.slot, where: error.where },
      );
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the copy of this release already in place does not match the artifact — not installed",
        false,
        { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
      );
    }
  }

  private async prepareVerified(params: PluginsInstallParams): Promise<PreparedRegistryInstall> {
    if (params.artifactPath !== undefined)
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "sideload installs land after first-party publishing (§21.8) — not yet",
        false,
      );
    if (params.id === undefined)
      throw new RpcCallError("PRECONDITION_FAILED", "expected { id, version? }", false);
    // PK-6 (2026-12-16): the Essential pack comes with VibeField, never from a plugin list (the registry refuses one
    // there too); refused before anything is read
    if (isAlwaysInstalled(params.id))
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${params.id} comes with VibeField; it is never installed from a plugin list`,
        false,
      );
    const { index, signed } = await this.verifiedIndex();
    const indexRef = signed.indexRef;
    // MK-O3 (O3-B): the list passed the installer's verify, parse and floor; it is held before anything of the
    // plugin is fetched, so the install and the stop read the same list. Another desktop's install meets this too.
    await this.holdList(signed);
    const entry = index.plugins[params.id];
    if (entry === undefined)
      throw new RpcCallError("NOT_FOUND", `${params.id} is not in the registry index`, false, {
        pluginKind: "PLUGIN_SOURCE_UNAVAILABLE",
      });
    // MK-2c (2026-11-11, G1): the signed entry's verdict, read here and nowhere else. A community entry is refused
    // while community plugins are off, before any version, contract or artifact work (nothing past the index is
    // fetched). An update is an install, so it meets the same gate.
    const listedAs = registryListedAs(entry);
    await this.assertListedAllowed(params.id, listedAs, index.generatedAt);
    // G2: the signed entry's display copies, carried in memory to the candidate alone. Item 330 (2026-11-14): never
    // written beside the slot, as G4 had them: item 322 compares that file with a folder already at the slot, and the
    // list may change a copy without changing the release
    const publisherName = entry.listing?.publisherName;
    const signedCopies = {
      ...(entry.rung !== undefined ? { rung: entry.rung } : {}),
      ...(publisherName !== undefined ? { publisherName } : {}),
    };
    const release =
      params.version === undefined
        ? entry.latest
        : ([entry.latest, ...entry.history].find((r) => r.version === params.version) ??
          (() => {
            throw new RpcCallError(
              "NOT_FOUND",
              `${params.id}@${params.version} is not a published release`,
              false,
            );
          })());
    if (!contractsRangeSatisfied(CONTRACTS_VERSION, release.minContracts))
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${params.id}@${release.version} requires contracts ${release.minContracts}; this device has ${CONTRACTS_VERSION}`,
        false,
        { pluginKind: "PLUGIN_INCOMPATIBLE" },
      );

    const artifactBytes = await this.fetchArtifact(
      params.id,
      this.resolveArtifactUrl(indexRef, release),
    );
    const actual = sha256hex(artifactBytes);
    if (actual !== release.sha256) {
      this.log.warn(
        "fieldd.plugin_install.artifact_mismatch",
        "Fetched artifact hash does not match the signed index pin; discarded",
        { pluginId: params.id, expected: release.sha256, actual },
      );
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "artifact hash does not match the signed index — discarded",
        false,
        { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
      );
    }
    // MK-O2 (2026-11-12): the manifest inside the bytes the signed list pins, read in memory and never from a copy on
    // disk. The candidate's row, which the install card is read from, is held to it below and again at commit.
    const pinnedManifestHash = pinnedManifestHashOf(artifactBytes);

    const base = await this.artifacts.current(params.id);
    const baseSlot = base?.pointer.slot ?? null;
    const baseCommitEpoch = base?.pointer.commitEpoch ?? 0;
    // Item 330: the namespace is read here, where `params.id` is known to be set; the stage's callback below is a
    // closure, in which TypeScript no longer holds that narrowing.
    const publisher = namespaceOf(params.id);
    const artifact = await this.artifacts.stage({
      pluginId: params.id,
      artifactSha256: release.sha256,
      prepare: async (staging) => {
        await unpackVfplugin(artifactBytes, staging);
        const manifestRaw = await readFile(join(staging, "vibefield.plugin.json"), "utf8").catch(
          () => {
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              "artifact carries no vibefield.plugin.json",
              false,
              { pluginKind: "PLUGIN_INVALID" },
            );
          },
        );
        const manifest = JSON.parse(manifestRaw) as { id?: unknown; version?: unknown };
        if (manifest.id !== params.id) {
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            `artifact manifest id ${String(manifest.id)} does not match the index entry ${params.id}`,
            false,
            { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
          );
        }
        if (manifest.version !== release.version) {
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            `artifact manifest version ${String(manifest.version)} does not match release ${release.version}`,
            false,
            { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
          );
        }
        // §6.3 provenance sidecar — written by fieldd, never by the artifact.
        // Item 330 (2026-11-14): item 322 compares this file with a folder already at the slot, so it holds no word
        // the signed list may change while the release stays the same: no display copy (G4 taken back), and the
        // publisher is the plugin's namespace (MK-E11), in place of the repository's address.
        await rm(join(staging, ".vf-registry.json"), { force: true });
        await writeFile(
          join(staging, ".vf-registry.json"),
          `${JSON.stringify({ indexRef, artifactSha256: release.sha256, publisher }, null, 2)}\n`,
        );
        // Item 279's S3 (2026-11-19): the verified artifact itself, kept so a load can hold this folder to it. Its
        // bytes are fixed by the slot's hash, so item 322's compare of a folder already in place still holds.
        await rm(join(staging, PLUGIN_KEPT_ARTIFACT_FILE), { force: true });
        await writeFile(join(staging, PLUGIN_KEPT_ARTIFACT_FILE), artifactBytes, { mode: 0o600 });
      },
    });
    try {
      // Item 279's S3: the list this install verified, kept beside the revision for the load's own check
      await this.artifacts.keepList(artifact, { bytes: signed.bytes, signature: signed.signature });
      const runtime = await this.cfg.plugins.inspectRegistryCandidate({
        pluginId: params.id,
        root: artifact.root,
        artifactSha256: artifact.artifactSha256,
        signed: signedCopies,
      });
      if (pinnedManifestHash === null || runtime.record.manifestHash !== pinnedManifestHash)
        throw this.cardMismatch(params.id, "prepare");
      return {
        id: params.id,
        version: release.version,
        baseSlot,
        baseCommitEpoch,
        artifact,
        runtime,
        listedAs,
        indexGeneratedAt: index.generatedAt,
        pinnedManifestHash,
      };
    } catch (error) {
      await this.artifacts.discard(artifact).catch(() => false);
      throw error;
    }
  }

  /** The only discovery-visible mutation: compare-and-swap the small pointer,
   * then rebuild the registry snapshot from that exact immutable root. */
  async commit(
    candidate: PreparedRegistryInstall,
    commitEpoch = candidate.artifact.slot === candidate.baseSlot
      ? candidate.baseCommitEpoch
      : candidate.baseCommitEpoch + 1,
  ): Promise<{ id: string; version: string }> {
    // MK-O2 (2026-11-12): the slot's manifest is held to the pinned one again before the pointer moves. A person's
    // install card can stand between prepare and commit, and the slot is a folder a process running as the same user
    // can write. A refusal here is a plain error, as the gate's below is.
    if ((await slotManifestHash(candidate.artifact.root)) !== candidate.pinnedManifestHash)
      throw this.cardMismatch(candidate.id, "commit");
    // MK-2c (2026-11-11, G2): the gate is asked again with the verdict carried from prepare, before the pointer
    // moves, since the switch can close between the two (the PRC-5c barrier). A refusal here is a plain error, so a
    // coordinated update recovers its retained old and discards the candidate.
    await this.assertListedAllowed(candidate.id, candidate.listedAs, candidate.indexGeneratedAt);
    await this.artifacts.commit(candidate.artifact, candidate.baseSlot, commitEpoch);
    try {
      this.log.info("fieldd.plugin_install.installed", "Registry plugin installed", {
        pluginId: candidate.id,
        version: candidate.version,
        artifactSha256: candidate.artifact.artifactSha256,
        commitEpoch,
      });
      await this.cfg.plugins.refresh();
    } catch (error) {
      // The durable pointer already moved. Never let the coordinator interpret
      // a registry rebuild failure as permission to recover retained-old.
      throw new PluginArtifactCommitIndeterminateError(candidate.id, error);
    }
    return { id: candidate.id, version: candidate.version };
  }

  async discard(candidate: PreparedRegistryInstall): Promise<boolean> {
    return await this.artifacts.discard(candidate.artifact);
  }

  /** MK-O2 (2026-11-12): a candidate whose manifest on disk is not the one inside its verified artifact is refused,
   * in words that name no path. */
  private cardMismatch(pluginId: string, at: "prepare" | "commit"): RpcCallError {
    this.log.warn(
      "fieldd.plugin_install.card_mismatch",
      "The candidate's manifest on disk is not the one inside the verified artifact; refused",
      { pluginId, at },
    );
    return new RpcCallError(
      "PRECONDITION_FAILED",
      "Couldn't install this plugin. Nothing was changed.",
      false,
      { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
    );
  }

  /** MK-2c (2026-11-11, G1): a community plugin installs only while community plugins are allowed; VibeField's
   * own (`vibefield`, the signed rung R1) always may. */
  private async assertListedAllowed(
    pluginId: string,
    listedAs: RegistryListedAs,
    generatedAt: number,
  ): Promise<void> {
    if (listedAs !== "community") return;
    if ((await this.cfg.communityAllowed?.()) === true) return;
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      `${pluginId} is a community plugin, and community plugins are off on this desktop`,
      false,
      {
        pluginKind: "PLUGIN_CAPABILITY_DENIED",
        reasonCode: COMMUNITY_SWITCH_CLOSED,
        generatedAt,
      },
    );
  }

  /** Compatibility wrapper until PRC-5c moves prepare before participant
   * teardown and commit after its prepare barrier. */
  async install(params: PluginsInstallParams): Promise<{ id: string; version: string }> {
    const candidate = await this.prepare(params);
    try {
      return await this.commit(candidate);
    } catch (error) {
      await this.discard(candidate).catch(() => false);
      throw error;
    }
  }

  /** §16.5 — uninstall removes CODE; data survives unless removeData. */
  async uninstall(id: string, removeData: boolean): Promise<void> {
    const record = this.cfg.plugins.get(id);
    if (record === undefined) throw new RpcCallError("NOT_FOUND", `no such plugin: ${id}`, false);
    if (record.source !== "registry")
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${id} is ${record.source} — only registry installs uninstall here`,
        false,
      );
    // The data goes first (2026-12-16). A drive that refuses leaves the plugin as it was, to be asked again; with its
    // code already gone, what it saved would stay with nothing left to remove it by.
    if (removeData) await this.cfg.removeData(id);
    await this.artifacts.uninstall(id);
    if (removeData)
      await rm(join(this.cfg.dataDir, "plugins", id), { recursive: true, force: true });
    this.log.info("fieldd.plugin_install.uninstalled", "Registry plugin uninstalled", {
      pluginId: id,
      removeData,
    });
    await this.cfg.plugins.refresh();
  }

  /** §5.3.1 — user-initiated batch check; never a background feed. */
  async updatesCheck(): Promise<PluginsUpdatesCheckResult> {
    const { index } = await this.fetchIndex();
    // MK-UC: what it can't update goes to the log too, never only to its caller; N24's second half: once while
    // it stands, and not again for a line the popup's read said
    this.updatesRead.say(this.log, this.cfg.plugins.list(), index);
    const updates: PluginUpdateInfo[] = [];
    const missing: string[] = [];
    for (const record of this.cfg.plugins.list()) {
      if (record.source !== "registry") continue;
      const entry = index.plugins[record.id];
      if (entry === undefined) {
        missing.push(record.id);
        continue;
      }
      if (semverNewer(entry.latest.version, record.version))
        updates.push({
          id: record.id,
          installedVersion: record.version,
          latest: entry.latest,
          compatible: contractsRangeSatisfied(CONTRACTS_VERSION, entry.latest.minContracts),
        });
    }
    return { checkedAt: Date.now(), updates, missing };
  }

  /** MK-2e (2026-11-11; MK-E9, B1; VF-PM 11:00:56Z): one listing picture, read at most `maxBytes`.
   * - The path is index-relative (`ListingPath` refused a scheme, "..", and an absolute path) and resolves against
   *   the index's base, so the URL keeps the index's scheme: an http(s) index never reads a file. On a URL index each
   *   segment is percent-encoded, so an encoded dot never becomes a segment.
   * - The cap holds while reading on both arms: http(s) counts the stream; a file opens without following a link at
   *   its last component and reads at most the cap.
   * - Redirects are followed as an artifact's are. The index's timeout bounds it, and `signal` (the catalog's
   *   budget) ends it sooner; the timer is cleared however it ends. */
  async fetchListingFile(
    indexRef: string,
    path: string,
    opts: { maxBytes: number; signal?: AbortSignal },
  ): Promise<ListingFileRead> {
    const timeoutMs = this.cfg.fetchTimeoutMs ?? REGISTRY_FETCH_TIMEOUT_MS;
    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(new Error(`no answer in ${timeoutMs} ms`)),
      timeoutMs,
    );
    const signal =
      opts.signal !== undefined ? AbortSignal.any([timeout.signal, opts.signal]) : timeout.signal;
    const base = indexRef.slice(0, indexRef.lastIndexOf("/") + 1);
    try {
      if (/^https?:\/\//.test(indexRef))
        return await this.readListingHttp(`${base}${encodePath(path)}`, opts.maxBytes, signal);
      const file = /^file:\/\//.test(indexRef)
        ? fileURLToPath(`${base}${encodePath(path)}`)
        : fileURLToPath(pathToFileURL(`${base}${path}`).href);
      return await readFileCapped(file, opts.maxBytes);
    } catch {
      return { ok: false, reason: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  private async readListingHttp(
    url: string,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<ListingFileRead> {
    const fetcher = this.cfg.fetchImpl ?? fetch;
    const res = await fetcher(url, { redirect: "follow", signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, reason: "unreachable" };
    }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, reason: "size" };
    }
    if (res.body === null) return { ok: true, bytes: Buffer.alloc(0) };
    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "size" };
      }
      chunks.push(Buffer.from(value));
    }
    return { ok: true, bytes: Buffer.concat(chunks, total) };
  }

  private resolveArtifactUrl(indexRef: string, release: RegistryRelease): string {
    if (/^(https?|file):\/\//.test(release.artifactUrl)) return release.artifactUrl;
    // relative to the index location (fixture/file registries)
    const base = indexRef.slice(0, indexRef.lastIndexOf("/") + 1);
    return `${base}${release.artifactUrl}`;
  }

  /** Item 329 (2026-11-14): the plugin's download, bounded (`fetchBytes`). Past its cap it is refused while it is
   * read and before the hash, as a download that is not the one the list pins (PLUGIN_ARTIFACT_MISMATCH, as a hash
   * that differs). Stopped by the clock it is unreachable and retryable, as the list is. Either stop is said once in
   * the log by its reason, never with a byte of the body, and to its caller in words that name no inside: Settings →
   * Plugins' update row shows the text as it is. */
  private async fetchArtifact(pluginId: string, url: string): Promise<Buffer> {
    const bounds = this.cfg.fetchBounds;
    try {
      return await this.fetchBytes(url, {
        maxBytes: bounds?.artifactMaxBytes ?? ARTIFACT_MAX_BYTES,
        stallMs: this.cfg.fetchTimeoutMs ?? REGISTRY_FETCH_TIMEOUT_MS,
        deadlineMs: bounds?.artifactDeadlineMs ?? ARTIFACT_FETCH_DEADLINE_MS,
      });
    } catch (error) {
      if (!(error instanceof FetchStopped)) throw error;
      this.log.warn(
        "fieldd.plugin_install.download_stopped",
        "A plugin's download was stopped before it ended; nothing was installed",
        { pluginId, reason: error.reason },
      );
      if (error.reason === "time")
        throw new RpcCallError(
          "UNAVAILABLE",
          "the plugin's download took too long — stopped",
          true,
          { pluginKind: "PLUGIN_SOURCE_UNAVAILABLE" },
        );
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the plugin's download is larger than VibeField takes — discarded",
        false,
        { pluginKind: "PLUGIN_ARTIFACT_MISMATCH" },
      );
    }
  }

  /** Every fetch is bounded (item 329, 2026-11-14; `FetchBounds`): the list and its signature by MK-2b's timeout,
   * start to end (2026-11-11, MK-D5), and by their caps; the download by its own (`fetchArtifact`). A stop by size
   * or by the clock is thrown as `FetchStopped` for the caller to say; any other failure is unreachable, as before. */
  private async fetchBytes(url: string, bounds: FetchBounds): Promise<Buffer> {
    try {
      if (/^https?:\/\//.test(url)) return await this.fetchHttp(url, bounds);
      const file = url.startsWith("file://")
        ? fileURLToPath(url)
        : fileURLToPath(pathToFileURL(url).href);
      const read = await readFileCapped(file, bounds.maxBytes, { followLink: true });
      if (read.ok) return read.bytes;
      if (read.reason === "size") throw new FetchStopped("size", `over ${bounds.maxBytes} bytes`);
      throw new Error("not a regular file, or it changed while it was read");
    } catch (e) {
      if (e instanceof RpcCallError || e instanceof FetchStopped) throw e;
      throw unreachable(e instanceof Error ? e.message : String(e));
    }
  }

  /** Item 329: an http(s) fetch read as a stream and counted against its cap, under two clocks: the stall, set again
   * by each chunk that comes, and the deadline. The fetch and each read race the clocks, so a host, or a `fetchImpl`,
   * that ignores the abort still ends. The timers are cleared, and a body stopped part way is cancelled, however it
   * ends, so nothing is left running after it. A cancel is never waited on: a body whose cancel does not settle
   * cannot hold the fetch. */
  private async fetchHttp(url: string, bounds: FetchBounds): Promise<Buffer> {
    const abort = new AbortController();
    const stopAfter = (ms: number) =>
      setTimeout(() => abort.abort(new FetchStopped("time", `no answer in ${ms} ms`)), ms);
    const deadline = stopAfter(bounds.deadlineMs);
    let stall = stopAfter(bounds.stallMs);
    const stopped = new Promise<never>((_resolve, reject) => {
      abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true });
    });
    stopped.catch(() => undefined);
    try {
      const fetcher = this.cfg.fetchImpl ?? fetch;
      const res = await Promise.race([
        fetcher(url, { redirect: "follow", signal: abort.signal }),
        stopped,
      ]);
      if (!res.ok) {
        void res.body?.cancel().catch(() => undefined);
        throw new RpcCallError("UNAVAILABLE", `registry fetch failed: HTTP ${res.status}`, true, {
          pluginKind: "PLUGIN_SOURCE_UNAVAILABLE",
        });
      }
      if (Number(res.headers.get("content-length") ?? 0) > bounds.maxBytes) {
        void res.body?.cancel().catch(() => undefined);
        throw new FetchStopped("size", `declares over ${bounds.maxBytes} bytes`);
      }
      if (res.body === null) return Buffer.alloc(0);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await Promise.race([reader.read(), stopped]);
          if (done) return Buffer.concat(chunks, total);
          total += value.byteLength;
          if (total > bounds.maxBytes)
            throw new FetchStopped("size", `over ${bounds.maxBytes} bytes`);
          chunks.push(value);
          clearTimeout(stall);
          stall = stopAfter(bounds.stallMs);
        }
      } catch (error) {
        void reader.cancel().catch(() => undefined);
        throw error;
      }
    } catch (error) {
      if (error instanceof FetchStopped) throw error;
      // a fetch that rejects with an abort error of its own is said by the clock that stopped it
      const reason: unknown = abort.signal.reason;
      throw abort.signal.aborted && reason instanceof FetchStopped ? reason : error;
    } finally {
      clearTimeout(deadline);
      clearTimeout(stall);
    }
  }
}
