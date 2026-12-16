// P8b — the plugin module authority (ESP §8.4).
//
// §8.4 assigns the roles and this file is fieldd's half of them: fieldd
// validates the install record, manifest hash, install revision, enablement,
// engine gates and grants, then hands out an APPROVED URL. Electron main serves
// bytes only for a token this file authorized, and must not discover plugins or
// decide grants — which is why nothing here takes an id or a path from a caller.
// A token is minted, never derived: `resolve` is a MAP LOOKUP, so there is no
// input a caller can shape into a path.
//
// Invalidation is structural rather than remembered. Registry generation
// orders OBSERVATIONS of the whole set; URL lifetime belongs to each plugin's
// own serving identity (manifest/artifact/root/paths + explicit reload epoch).
// (Corrected 2026-08-25; the table was globally generation-bound until then.)
// A rebuild carries a plugin's tokens while that identity is unchanged and
// mints fresh otherwise. Every §8.4 death — disable, reload, quarantine, an
// install-revision change — still leaves that plugin's old tokens simply
// absent, while movement on an UNRELATED row no longer orphans a stylesheet
// the renderer has not fetched yet. Still no subscription, no cache, and no
// staleness window.

import { randomBytes } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  PACK_PICTURE_BYTES,
  PACK_PICTURE_DIR,
  PACK_PICTURE_FILES,
  type PackPictureUrls,
  PLUGIN_LIMITS,
  PLUGIN_MODULE_SCHEME,
  type PluginModuleResolution,
  type PluginModulesResult,
  type PluginModuleUrls,
  type PluginPicturesResult,
  type PluginRecord,
  type PluginUpdateArtifact,
} from "@vibefield/contracts";
import type { PluginRegistryCandidate, PluginRegistryService } from "./plugin-registry";

/** The two artifacts a staged renderer plugin can serve. A plugin cannot add a
 * third by declaring one — the manifest names its module; the stylesheet is
 * derived from it. MK-S2 (2026-12-16) adds a pack's PICTURE, whose files are
 * fixed by name (`assets/picture/{mat,page}-{day,night}.webp`): the content
 * types below are the only ones this authority will ever name, and a grant's is
 * fixed when it is minted — a URL is a token and nothing else, so no path, query
 * or suffix can ask a module's token for an image or a picture's for a module. */
const STYLE_SUFFIX = ".css";

interface Grant {
  readonly pluginId: string;
  readonly path: string;
  readonly contentType: "text/javascript" | "text/css" | "image/webp";
  /** The plugin root this grant is contained by, kept so containment can be
   * re-proven at AUTHORIZATION time rather than only at mint time. */
  readonly root: string;
  /** A picture's ceiling (`PACK_PICTURE_BYTES`), re-proven with containment at
   * authorization: a file swapped for a larger one after minting is refused. */
  readonly maxBytes?: number;
}

export interface PluginModuleAuthorityDeps {
  readonly plugins: Pick<PluginRegistryService, "get" | "snapshot" | "rootPath"> &
    Partial<Pick<PluginRegistryService, "rendererServingRevision">>;
}

export interface PreparedCandidateModules {
  readonly updateId: string;
  readonly pluginId: string;
  readonly module?: PluginModuleUrls;
  /** Called only after the candidate artifact is the live registry row. */
  promote(): void;
  dispose(): void;
}

export interface PreparedRecoveryModules {
  readonly updateId: string;
  readonly pluginId: string;
  readonly module: PluginModuleUrls;
  dispose(): void;
}

interface CandidateEpisode {
  readonly updateId: string;
  readonly pluginId: string;
  readonly baseInstallRevision: string | null;
  readonly baseObservationFingerprint: string;
  readonly candidateInstallRevision: string;
  readonly candidateManifestHash: string;
  readonly candidateGrantGeneration: number;
  readonly candidateGrantFingerprint: string;
  readonly tokens: Set<string>;
  state: "prepared" | "promoted" | "disposed";
}

interface CandidateGrant {
  readonly episode: CandidateEpisode;
  readonly grant: Grant;
}

interface RecoveryEpisode {
  readonly updateId: string;
  readonly pluginId: string;
  readonly artifact: PluginUpdateArtifact;
  readonly observationFingerprint: string;
  readonly tokens: Set<string>;
  state: "prepared" | "disposed";
}

interface RecoveryGrant {
  readonly episode: RecoveryEpisode;
  readonly grant: Grant;
}

export class PluginModuleAuthority {
  private readonly deps: PluginModuleAuthorityDeps;
  /** token → grant for the latest observed set. Unchanged plugin-local grants
   * may be carried across `mintedFor` movements. */
  private liveGrants = new Map<string, Grant>();
  private liveUrls: PluginModuleUrls[] = [];
  private liveServingRevisions = new Map<string, number>();
  /** MK-S2 — the packs' pictures, and what each row's tokens were minted for
   * (`pictureIdentity`): carried while that holds, minted fresh otherwise. */
  private livePictures: PackPictureUrls[] = [];
  private livePictureIdentities = new Map<string, string>();
  private readonly candidateGrants = new Map<string, CandidateGrant>();
  private readonly candidateEpisodes = new Map<string, CandidateEpisode>();
  private readonly candidatePluginOwners = new Map<string, string>();
  private readonly recoveryGrants = new Map<string, RecoveryGrant>();
  private readonly recoveryEpisodes = new Map<string, RecoveryEpisode>();
  /** The generation `grants`/`urls` were built from; `-1` means "never built". */
  private mintedFor = -1;
  /** A registry generation has exactly one live-token mint. Without this
   * single-flight, concurrent window boots each minted a different table and
   * the last assignment invalidated URLs already handed to the first. */
  private rebuildTask: Promise<void> | null = null;

  constructor(deps: PluginModuleAuthorityDeps) {
    this.deps = deps;
  }

  /** The renderer-safe projection (`plugins.modules`). Rebuilds when the
   * registry has moved; otherwise hands back the current set. */
  async modules(): Promise<PluginModulesResult> {
    const generation = await this.ensureLiveGrants();
    return { generation, modules: this.liveUrls };
  }

  /** MK-S2 (2026-12-16) — the packs' pictures (`plugins.pictures`): a URL on
   * the plugin scheme for each file a VALID pack carries, ON OR OFF. A module's
   * URL exists only while its plugin is enabled, because a module RUNS; a
   * picture runs nothing — it is an image the window shows, the scheme serves it
   * as `image/webp` alone and the page's policy admits the scheme as an image's
   * source alone — so an off pack, or one not installed yet, still shows itself
   * in Plugins. Rebuilt with the modules, from the same observation. */
  async pictures(): Promise<PluginPicturesResult> {
    const generation = await this.ensureLiveGrants();
    return { generation, pictures: this.livePictures };
  }

  /** The privileged resolution (`plugins.resolveModule`, shell-main only).
   * Unknown token → undefined. Tokens disappear when THEIR plugin's serving
   * identity dies; an unrelated observation never creates a false revocation.
   * The caller cannot tell "never existed" from "no longer authorized". */
  async resolve(token: string): Promise<PluginModuleResolution | undefined> {
    const generation = await this.ensureLiveGrants();
    const candidate = this.candidateGrants.get(token);
    const recovery = this.recoveryGrants.get(token);
    const grant = this.liveGrants.get(token) ?? candidate?.grant ?? recovery?.grant;
    if (
      grant === undefined ||
      (candidate !== undefined && !this.candidateIsAuthorized(candidate)) ||
      (recovery !== undefined && !this.recoveryIsAuthorized(recovery))
    )
      return undefined;
    // SYMLINK CONTAINMENT, RE-PROVEN HERE (EL7: a same-uid process can plant a
    // link). The mint-time check compares path STRINGS, which a symlink at
    // `dist/renderer.js` pointing anywhere would sail through — and main cannot
    // catch it, because catching it needs the plugin root and main knowing a
    // root would be main discovering plugins (§8.4). So it is checked on the
    // authorizing side, freshly, at the moment the answer is given: a link
    // planted after minting is refused on the very next request.
    if (!(await isContainedFile(grant.path, grant.root, grant.maxBytes))) return undefined;
    return {
      pluginId: grant.pluginId,
      path: grant.path,
      contentType: grant.contentType,
      generation,
    };
  }

  /** PRC-5c: mint an episode-bound, path-free renderer module row from one
   * explicit immutable candidate. Live modules/current discovery do not move. */
  async prepareCandidate(input: {
    updateId: string;
    baseInstallRevision: string | null;
    candidate: PluginRegistryCandidate;
  }): Promise<PreparedCandidateModules> {
    if (!/^pupd_[A-Za-z0-9_-]+$/.test(input.updateId) || input.updateId.length > 128)
      throw new Error("invalid plugin update id");
    if (this.candidateEpisodes.has(input.updateId))
      throw new Error(`${input.updateId}: candidate module authority already exists`);
    const { record, manifest, root, artifactSha256 } = input.candidate;
    const owner = this.candidatePluginOwners.get(record.id);
    if (owner !== undefined)
      throw new Error(`${record.id}: candidate module authority is already owned by ${owner}`);
    const current = this.deps.plugins.get(record.id);
    const actualBase = current?.installRevision ?? null;
    if (actualBase !== input.baseInstallRevision) {
      throw new Error(
        `${record.id}: candidate module base is stale; expected ${input.baseInstallRevision ?? "absent"}, found ${actualBase ?? "absent"}`,
      );
    }
    if (!/^sha256:[0-9a-f]{64}$/.test(artifactSha256))
      throw new Error(`${record.id}: candidate artifact sha256 is invalid`);
    const artifactSlot = artifactSha256.slice("sha256:".length);
    if (record.installRevision !== artifactSlot)
      throw new Error(`${record.id}: candidate runtime identity is not its complete artifact slot`);

    const episode: CandidateEpisode = {
      updateId: input.updateId,
      pluginId: record.id,
      baseInstallRevision: input.baseInstallRevision,
      baseObservationFingerprint: pluginObservationFingerprint(current),
      candidateInstallRevision: record.installRevision,
      candidateManifestHash: record.manifestHash,
      candidateGrantGeneration: record.grantGeneration,
      candidateGrantFingerprint: JSON.stringify(record.grantedCapabilities),
      tokens: new Set(),
      state: "prepared",
    };
    this.candidateEpisodes.set(input.updateId, episode);
    this.candidatePluginOwners.set(record.id, input.updateId);
    try {
      let module: PluginModuleUrls | undefined;
      if (record.state === "enabled" && record.renderer !== "none") {
        const entryRel = manifest.entries?.renderer;
        if (entryRel === undefined)
          throw new Error(`${record.id}: renderer row has no renderer manifest entry`);
        const grants = new Map<string, Grant>();
        module = await this.mintRendererUrls(record, root, entryRel, grants, true);
        for (const [token, grant] of grants) {
          episode.tokens.add(token);
          this.candidateGrants.set(token, { episode, grant });
        }
      }
      const handle: PreparedCandidateModules = {
        updateId: input.updateId,
        pluginId: record.id,
        ...(module === undefined ? {} : { module }),
        promote: () => {
          if (episode.state === "promoted") return;
          if (episode.state !== "prepared")
            throw new Error(`${input.updateId}: candidate module authority is disposed`);
          const live = this.deps.plugins.get(record.id);
          if (
            live?.state !== "enabled" ||
            live.installRevision !== episode.candidateInstallRevision ||
            live.manifestHash !== episode.candidateManifestHash ||
            live.grantGeneration !== episode.candidateGrantGeneration ||
            JSON.stringify(live.grantedCapabilities) !== episode.candidateGrantFingerprint
          ) {
            throw new Error(`${input.updateId}: candidate artifact is not current`);
          }
          episode.state = "promoted";
        },
        dispose: () => this.disposeCandidateEpisode(episode),
      };
      return Object.freeze(handle);
    } catch (error) {
      this.disposeCandidateEpisode(episode);
      throw error;
    }
  }

  /** A pre-commit renderer recovery must use a fresh browser module identity even though the live
   * registry generation still names retained old. This episode mints a second opaque URL against
   * that exact current artifact and disappears when the recovery barrier converges. */
  async prepareRecovery(input: {
    updateId: string;
    artifact: PluginUpdateArtifact;
  }): Promise<PreparedRecoveryModules> {
    if (!/^pupd_[A-Za-z0-9_-]+$/.test(input.updateId) || input.updateId.length > 128)
      throw new Error("invalid plugin update id");
    if (this.recoveryEpisodes.has(input.updateId))
      throw new Error(`${input.updateId}: retained-old module authority already exists`);
    const record = this.deps.plugins.get(input.artifact.pluginId);
    if (
      record === undefined ||
      record.state !== "enabled" ||
      record.installRevision !== input.artifact.installRevision ||
      record.manifestHash !== input.artifact.manifestHash
    ) {
      throw new Error(`${input.updateId}: retained-old artifact is not current`);
    }
    const root = this.deps.plugins.rootPath(record.id);
    if (root === undefined) throw new Error(`${record.id}: retained-old root is unavailable`);
    const entryRel = await readRendererEntry(root);
    if (entryRel === undefined)
      throw new Error(`${record.id}: retained-old renderer entry is unavailable`);
    const episode: RecoveryEpisode = {
      updateId: input.updateId,
      pluginId: record.id,
      artifact: Object.freeze({
        pluginId: input.artifact.pluginId,
        installRevision: input.artifact.installRevision,
        manifestHash: input.artifact.manifestHash,
      }),
      observationFingerprint: pluginObservationFingerprint(record),
      tokens: new Set(),
      state: "prepared",
    };
    this.recoveryEpisodes.set(input.updateId, episode);
    try {
      const grants = new Map<string, Grant>();
      const module = await this.mintRendererUrls(record, root, entryRel, grants, true);
      if (module === undefined)
        throw new Error(`${record.id}: retained-old renderer module is unavailable`);
      for (const [token, grant] of grants) {
        episode.tokens.add(token);
        this.recoveryGrants.set(token, { episode, grant });
      }
      return Object.freeze({
        updateId: input.updateId,
        pluginId: record.id,
        module,
        dispose: () => this.disposeRecoveryEpisode(episode),
      });
    } catch (error) {
      this.disposeRecoveryEpisode(episode);
      throw error;
    }
  }

  private async ensureLiveGrants(): Promise<number> {
    for (;;) {
      const generation = this.deps.plugins.snapshot().generation;
      if (this.mintedFor === generation) return generation;
      const active = this.rebuildTask;
      if (active !== null) {
        await active;
        continue;
      }
      const task = this.rebuildGeneration(generation);
      this.rebuildTask = task;
      try {
        await task;
      } finally {
        if (this.rebuildTask === task) this.rebuildTask = null;
      }
    }
  }

  private async rebuildGeneration(generation: number): Promise<void> {
    const snapshot = this.deps.plugins.snapshot();
    if (snapshot.generation !== generation) return;
    const previousUrls = new Map(this.liveUrls.map((row) => [row.pluginId, row]));
    const previousServingRevisions = this.liveServingRevisions;
    const grants = new Map<string, Grant>();
    const urls: PluginModuleUrls[] = [];
    const servingRevisions = new Map<string, number>();

    for (const record of snapshot.plugins) {
      // Enablement and compatibility are the registry's verdict, not ours: a
      // row that is not `enabled` has no loadable module, full stop.
      if (record.state !== "enabled") continue;
      const root = this.deps.plugins.rootPath(record.id);
      if (root === undefined) continue;
      const entryRel = await readRendererEntry(root);
      if (entryRel === undefined) continue;
      const servingRevision = this.deps.plugins.rendererServingRevision?.(record.id) ?? 0;
      const row =
        (await this.carryRendererUrls(
          record,
          root,
          entryRel,
          previousUrls.get(record.id),
          previousServingRevisions.get(record.id) === servingRevision,
          grants,
        )) ?? (await this.mintRendererUrls(record, root, entryRel, grants, false));
      if (row !== undefined) {
        urls.push(row);
        servingRevisions.set(record.id, servingRevision);
      }
    }

    // MK-S2 — every valid pack's picture, enabled or not (`pictures` says why).
    const previousPictures = new Map(this.livePictures.map((row) => [row.pluginId, row]));
    const pictures: PackPictureUrls[] = [];
    const pictureIdentities = new Map<string, string>();
    for (const record of snapshot.plugins) {
      if (record.state === "invalid") continue;
      const root = this.deps.plugins.rootPath(record.id);
      if (root === undefined) continue;
      const files = await pictureFilesOf(root);
      if (files === undefined) continue;
      const identity = pictureIdentity(
        record,
        root,
        this.deps.plugins.rendererServingRevision?.(record.id) ?? 0,
        files,
      );
      const previous = previousPictures.get(record.id);
      const row =
        (previous !== undefined && this.livePictureIdentities.get(record.id) === identity
          ? this.carryPictureUrls(previous, grants)
          : undefined) ?? this.mintPictureUrls(record.id, root, files, grants);
      pictures.push(row);
      pictureIdentities.set(record.id, identity);
    }

    // A refresh during filesystem inspection invalidates the whole private
    // build. Never publish tokens paired with a generation they did not scan.
    if (this.deps.plugins.snapshot().generation !== generation) return;
    this.liveGrants = grants;
    this.liveUrls = urls;
    this.liveServingRevisions = servingRevisions;
    this.livePictures = pictures;
    this.livePictureIdentities = pictureIdentities;
    this.mintedFor = generation;
  }

  /** MK-S2 — a pack's picture row carried into a rebuild: its tokens, each
   * still naming its grant, or undefined (minted fresh) if one does not. */
  private carryPictureUrls(
    previous: PackPictureUrls,
    grants: Map<string, Grant>,
  ): PackPictureUrls | undefined {
    const tokens = pictureUrlsOf(previous).map(urlToken);
    const carried = tokens.map((token) => this.liveGrants.get(token));
    if (carried.some((grant) => grant === undefined)) return undefined;
    for (const [i, token] of tokens.entries()) grants.set(token, carried[i] as Grant);
    return previous;
  }

  /** MK-S2 — a token per picture file, each served as `image/webp` and held to
   * the picture's ceiling at every authorization. */
  private mintPictureUrls(
    pluginId: string,
    root: string,
    files: PictureFiles,
    grants: Map<string, Grant>,
  ): PackPictureUrls {
    const mint = (path: string): string => {
      const token = this.uniqueToken(grants);
      grants.set(token, {
        pluginId,
        path,
        contentType: "image/webp",
        root,
        maxBytes: PACK_PICTURE_BYTES,
      });
      return moduleUrl(token);
    };
    return {
      pluginId,
      mat: { day: mint(files.mat.day), night: mint(files.mat.night) },
      ...(files.page === undefined
        ? {}
        : { page: { day: mint(files.page.day), night: mint(files.page.night) } }),
    };
  }

  /**
   * §8.4 names the deaths — disable, reload, quarantine, an install-revision
   * change. Registry generation also moves for reasons §8.4 does NOT name
   * (another plugin's grants, a service activation, discovery elsewhere), and
   * re-minting EVERY plugin's tokens on those moves was a live race: the
   * renderer imports its module the moment URLs arrive, but the stylesheet
   * `<link>` fetches only at candidate commit — hundreds of ms later — and the
   * staged loader never re-fetches URLs. A mid-boot move on an UNRELATED row
   * left every stylesheet pointing at a token that had ceased to exist while
   * the modules survived on fetch order alone (observed 2026-08-25: five
   * staged plugins styleless, all refusals `unauthorized`, 380ms after the kv
   * service activation moved the snapshot).
   *
   * So a rebuild CARRIES a plugin's tokens forward when its own serving
   * identity is unchanged — same explicit reload epoch, manifest hash, install
   * revision, root, and resolved artifact paths (style presence included) —
   * and mints fresh otherwise. Every §8.4 death still kills:
   * disable/quarantine drop the row, explicit reload advances the plugin-local
   * epoch, and an artifact move fails the identity comparison. Same-plugin
   * grant moves keep the tokens: module bytes do not depend on grants, and
   * §8.4's invalidation clause never names them.
   */
  private async carryRendererUrls(
    record: PluginModuleUrlsIdentity,
    root: string,
    entryRel: string,
    previous: PluginModuleUrls | undefined,
    sameServingRevision: boolean,
    grants: Map<string, Grant>,
  ): Promise<PluginModuleUrls | undefined> {
    if (previous === undefined) return undefined;
    if (!sameServingRevision) return undefined;
    if (previous.manifestHash !== record.manifestHash) return undefined;
    if (previous.installRevision !== record.installRevision) return undefined;
    const modulePath = resolve(join(root, entryRel));
    if (!isStrictlyWithin(modulePath, root)) return undefined;
    const moduleGrant = this.liveGrants.get(urlToken(previous.moduleUrl));
    if (moduleGrant === undefined || moduleGrant.path !== modulePath || moduleGrant.root !== root)
      return undefined;
    const stylePath = modulePath.replace(/\.js$/, STYLE_SUFFIX);
    const hasStyle = stylePath !== modulePath && (await isFile(stylePath));
    if (hasStyle !== (previous.styleUrl !== undefined)) return undefined;
    let styleGrant: Grant | undefined;
    if (previous.styleUrl !== undefined) {
      styleGrant = this.liveGrants.get(urlToken(previous.styleUrl));
      if (styleGrant === undefined || styleGrant.path !== stylePath || styleGrant.root !== root)
        return undefined;
    }
    grants.set(urlToken(previous.moduleUrl), moduleGrant);
    if (previous.styleUrl !== undefined && styleGrant !== undefined)
      grants.set(urlToken(previous.styleUrl), styleGrant);
    return previous;
  }

  private async mintRendererUrls(
    record: PluginModuleUrlsIdentity,
    root: string,
    entryRel: string,
    grants: Map<string, Grant>,
    requireModule: boolean,
  ): Promise<PluginModuleUrls | undefined> {
    // Containment, restated here rather than trusted from the manifest's own
    // syntactic check: this is the path main will open.
    const modulePath = resolve(join(root, entryRel));
    if (!isStrictlyWithin(modulePath, root)) {
      if (requireModule) throw new Error(`${record.id}: renderer entry escaped its artifact root`);
      return undefined;
    }
    if (requireModule && !(await isContainedFile(modulePath, root)))
      throw new Error(`${record.id}: candidate renderer entry is unavailable`);

    const moduleToken = this.uniqueToken(grants);
    grants.set(moduleToken, {
      pluginId: record.id,
      path: modulePath,
      contentType: "text/javascript",
      root,
    });

    // The stylesheet is the module's sibling, derived not declared — plugin
    // input never names a second file to authorize.
    const stylePath = modulePath.replace(/\.js$/, STYLE_SUFFIX);
    let styleToken: string | undefined;
    if (stylePath !== modulePath && (await isFile(stylePath))) {
      styleToken = this.uniqueToken(grants);
      grants.set(styleToken, {
        pluginId: record.id,
        path: stylePath,
        contentType: "text/css",
        root,
      });
    }

    return {
      pluginId: record.id,
      moduleUrl: moduleUrl(moduleToken),
      ...(styleToken === undefined ? {} : { styleUrl: moduleUrl(styleToken) }),
      manifestHash: record.manifestHash,
      installRevision: record.installRevision,
    };
  }

  private uniqueToken(local: Map<string, Grant>): string {
    let token = mintToken();
    while (
      local.has(token) ||
      this.liveGrants.has(token) ||
      this.candidateGrants.has(token) ||
      this.recoveryGrants.has(token)
    ) {
      token = mintToken();
    }
    return token;
  }

  private candidateIsAuthorized(candidate: CandidateGrant): boolean {
    const { episode } = candidate;
    if (episode.state === "disposed") return false;
    const live = this.deps.plugins.get(episode.pluginId);
    if (episode.state === "prepared") {
      return (
        (live?.installRevision ?? null) === episode.baseInstallRevision &&
        pluginObservationFingerprint(live) === episode.baseObservationFingerprint
      );
    }
    return (
      live?.state === "enabled" &&
      live.installRevision === episode.candidateInstallRevision &&
      live.manifestHash === episode.candidateManifestHash &&
      live.grantGeneration === episode.candidateGrantGeneration &&
      JSON.stringify(live.grantedCapabilities) === episode.candidateGrantFingerprint
    );
  }

  private disposeCandidateEpisode(episode: CandidateEpisode): void {
    if (episode.state === "disposed") return;
    episode.state = "disposed";
    for (const token of episode.tokens) this.candidateGrants.delete(token);
    this.candidateEpisodes.delete(episode.updateId);
    if (this.candidatePluginOwners.get(episode.pluginId) === episode.updateId)
      this.candidatePluginOwners.delete(episode.pluginId);
  }

  private recoveryIsAuthorized(recovery: RecoveryGrant): boolean {
    const { episode } = recovery;
    if (episode.state === "disposed") return false;
    const live = this.deps.plugins.get(episode.pluginId);
    return (
      live?.state === "enabled" &&
      live.installRevision === episode.artifact.installRevision &&
      live.manifestHash === episode.artifact.manifestHash &&
      pluginObservationFingerprint(live) === episode.observationFingerprint
    );
  }

  private disposeRecoveryEpisode(episode: RecoveryEpisode): void {
    if (episode.state === "disposed") return;
    episode.state = "disposed";
    for (const token of episode.tokens) this.recoveryGrants.delete(token);
    this.recoveryEpisodes.delete(episode.updateId);
  }
}

interface PluginModuleUrlsIdentity {
  readonly id: string;
  readonly manifestHash: string;
  readonly installRevision: string;
}

function pluginObservationFingerprint(record: PluginRecord | undefined): string {
  return JSON.stringify(
    record === undefined
      ? null
      : [
          record.id,
          record.state,
          record.enabled,
          record.installRevision,
          record.manifestHash,
          record.grantGeneration,
          record.grantedCapabilities,
        ],
  );
}

/** 128 bits from the CSPRNG. Unguessable and unrelated to the plugin's identity:
 * a token derived from an id or a hash would survive a revocation that changed
 * neither. */
function mintToken(): string {
  return randomBytes(16).toString("hex");
}

function moduleUrl(token: string): string {
  // Authority-only URL: the token IS the whole address, so there is no path
  // segment for anything to be joined onto (§8.4's warning about
  // `plugin://<id>/<path>` resolvers).
  return `${PLUGIN_MODULE_SCHEME}://${token}`;
}

/** The exact inverse of {@link moduleUrl}, used only on URLs this authority
 * minted itself (carry-forward reads its own previous rows, never input). */
function urlToken(url: string): string {
  return url.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
}

/** MK-S2 — a pack's picture files that are there, by the names a pack carries
 * them under. A picture is shown by theme, so a pair is carried whole or not at
 * all: no mat pair, no picture; a page with one theme's file, no page. */
interface PictureFiles {
  readonly mat: { readonly day: string; readonly night: string };
  readonly page?: { readonly day: string; readonly night: string };
}

async function pictureFilesOf(root: string): Promise<PictureFiles | undefined> {
  const pair = async (
    names: (typeof PACK_PICTURE_FILES)["mat" | "page"],
  ): Promise<{ readonly day: string; readonly night: string } | undefined> => {
    const day = resolve(join(root, PACK_PICTURE_DIR, names.day));
    const night = resolve(join(root, PACK_PICTURE_DIR, names.night));
    const ok = await Promise.all(
      [day, night].map(
        async (path) =>
          isStrictlyWithin(path, root) && (await isContainedFile(path, root, PACK_PICTURE_BYTES)),
      ),
    );
    return ok.every(Boolean) ? { day, night } : undefined;
  };
  const mat = await pair(PACK_PICTURE_FILES.mat);
  if (mat === undefined) return undefined;
  const page = await pair(PACK_PICTURE_FILES.page);
  return { mat, ...(page === undefined ? {} : { page }) };
}

/** What a pack's picture tokens are minted for: its artifact, its root, its
 * explicit reload epoch (a redrawn picture in a development run is a fresh URL,
 * never a cached image) and which files it carries. Enablement is not in it. */
function pictureIdentity(
  record: PluginModuleUrlsIdentity,
  root: string,
  servingRevision: number,
  files: PictureFiles,
): string {
  return JSON.stringify([
    record.manifestHash,
    record.installRevision,
    root,
    servingRevision,
    files,
  ]);
}

function pictureUrlsOf(row: PackPictureUrls): string[] {
  return [
    row.mat.day,
    row.mat.night,
    ...(row.page === undefined ? [] : [row.page.day, row.page.night]),
  ];
}

function isStrictlyWithin(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** A regular file whose REAL path is still strictly beneath the plugin root,
 * and, given a ceiling, no larger than it. `realpath` is what makes this a
 * symlink check rather than a string compare — the whole point is that
 * `dist/renderer.js` may be a link planted by a same-uid process (EL7) after the
 * token was minted. */
async function isContainedFile(path: string, root: string, maxBytes?: number): Promise<boolean> {
  try {
    const [realFile, realRoot] = await Promise.all([realpath(path), realpath(root)]);
    if (!realFile.startsWith(`${realRoot}${sep}`)) return false;
    const file = await stat(realFile);
    return file.isFile() && (maxBytes === undefined || file.size <= maxBytes);
  } catch {
    return false;
  }
}

/** The manifest's declared renderer entry, or undefined when it declares none
 * (a service-only or declaration-only plugin is a complete plugin — §4.3 A0). */
async function readRendererEntry(root: string): Promise<string | undefined> {
  try {
    const path = join(root, "vibefield.plugin.json");
    if ((await stat(path)).size > PLUGIN_LIMITS.MANIFEST_MAX_BYTES) return undefined;
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const entries = (parsed as { entries?: { renderer?: unknown } }).entries;
    const renderer = entries?.renderer;
    return typeof renderer === "string" ? renderer : undefined;
  } catch {
    return undefined;
  }
}
