// PB-1 (track PB, Publish and Share; PB-D2 (a) a built folder kept as a version, PB-D3 (a) an agent publishes and never
// shares; ruled 2026-11-26) — the published apps of this desktop. An agent names a BUILT folder; the files worker checks
// it and keeps a snapshot in the Files worker. Managed releases can link verified Mille objects. This service keeps
// the app's record (its versions, the one on show, who published it) and asks the artifact service to serve the
// version on show as a folder artifact under the app's policy headers (`ArtifactService.publishKept`). So the app opens
// after its project folder is gone, keeps its address for life, and every earlier version can be shown again.
//
// The record is the private registry `registries/field.published-apps.v1.json` (`PublishedAppsRegistry`, atomic 0600;
// an unreadable file moved aside, an unreadable record dropped and logged). The kept folders live under
// `artifacts/published/<artifactId>/<digest>/`; this service removes a folder when its version is dropped or its app
// unpublished, and never reads a file in one (`usage` asks only what each takes on disk).
//
// What a removal frees (2026-12-19). Where each version is a folder of its own files (no vault, or a vault without
// the shared store) removing the folder frees it. In a vault with the shared store a version's folder holds links, and
// a stored file goes only when no version links it: so after every removal (a version removed, a publish past the
// newest APP_PUBLISH.VERSIONS_KEPT, a batch of old versions, an app or page removed) the same queued step asks the
// files worker to free what is left (`#collect`), naming every version the registry records. The worker checks each
// one's links first and removes nothing when a check fails. A refusal is logged and costs the space, never the
// removal; the next collection finds the same files. `collect()` asks for one alone: the daemon calls it when the
// files worker first answers, which frees what a crash between a removal and its collection left.
//
// The store's one turn, and this queue (2026-12-19). The worker gives the store to one request at a time, and a
// collection can hold it for minutes on a slow drive. A keep or a check sent meanwhile would wait behind it in the
// worker past its own budget: fieldd would answer the publish as failed, and the worker would then finish the keep,
// leaving a version's folder no record names. So nothing is sent to the worker while a collection may still hold the
// store. The step that asked for a collection waits for its answer, under a budget of its own sized for a slow drive
// (`FILES_HOST_SUPERVISION.COLLECT_TIMEOUT_MS`). If that runs out the step ends, the collection is logged as still
// running, never as refused, and the queue runs nothing more until the worker has answered it after all, or is gone
// (`#storeFree`); what it freed is logged then. The hold has a ceiling, the supervisor's: a worker that has not
// answered a collection by `COLLECT_STUCK_MS` is taken for stuck, ended and started again, and the queue goes on.
//
// A record that cannot be read (2026-12-19; DESIGN.md §9 "What VibeField keeps, when it cannot read it"). Beside a
// storage vault the record decides which stored files stay, so it is read whole before anything is served, and the
// constructor refuses one it cannot read, and a vault that holds releases with no record. fieldd builds the service
// through `PublishService.open`, which then builds it SHUT: no app, page or share is held, nothing is served or
// authorized, every door and tool of publishing refuses in fieldd's words until fieldd is started again, and nothing
// is removed, set aside or written. The rest of fieldd starts.
//
// A keep that outlasts its own budget (2026-12-19). The publish is answered as failed, which stays so, and the worker
// goes on. If it keeps the version after all, it has made a folder no record names: `#discardLateKeep` removes that
// folder again, as a step of this queue, unless a record names it by then.
//
// Who may change an app: the person, from a window (`artifact.version.*`, `artifact.unpublish`); an agent, only an app an
// agent published under an Agent Profile it holds (`mayChange`). Nothing here shares: the public door is
// share-service.ts's, and no agent reaches it (PB-L2).
//
// The order of a publish, so a crash leaves nothing a restart cannot finish: the check (a dry run, which also reads
// the manifest), the copy into a staging folder renamed to its digest, the record written, then the serve re-pointed.
// `start()` re-points every app whose serve is not on its version, and removes staging folders a crash left.
//
// A start in a vault with the shared store (2026-12-19). There a version is checked through the files worker before
// it is served, and the worker starts only once boot has committed, after `start()`. So `start()` cannot put such a
// serve up: it defers it, and `resume()`, which the daemon calls when the worker first answers, puts up every serve
// that was deferred.

import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  AgentProviderId,
  APP_PUBLISH,
  type AppVersion,
  ARTIFACT_LIMITS,
  ArtifactId,
  type ArtifactPreviewOutput,
  type ArtifactPublishedFacts,
  type ArtifactPublishOutput,
  type ArtifactStatus,
  type ArtifactsListApp,
  type ArtifactVersionsResult,
  appIconWord,
  type DealtIcon,
  LAYOUT,
  madeAppPolicyFromManifest,
  madeAppServeHeaders,
  type PagePublishOutput,
  PUBLIC_SHARE,
  PUBLISHED_APP_REGISTRY_FILE,
  PublishedAppRecord,
  type PublishedAppSession,
  PublishedAppsRegistry,
  type PublishedKind,
  PublishedLinkPage,
  type PublishProblem,
  readAppDataDeclaration,
  readPublishManifest,
  type ServeHeader,
  ShareRecord,
  VibefieldAppManifest,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import { ulid } from "@vibefield/users";
import { APP_DATA_BRIEFING } from "./app-data-briefing";
import type { ArtifactLinkPage, KeptArtifactParams } from "./artifact-service";
import type { AppProjectJoin } from "./index-apps-mesh";
import type { MadeAppService } from "./made-app-service";
import type { ServeSpec } from "./mesh-client";
import { RpcCallError } from "./native-link";
import { recordsUnreadable, UNREADABLE_WORDS } from "./signed-record";
import { verifyLegacyRelease } from "./vault/legacy-release";
import { controlStamp } from "./vault/metadata";
import { PublicGrants } from "./vault/public-grants";
import { managedPublicationRecords } from "./vault/publication-format";
import { parseVaultRegistry } from "./vault/publication-limits";
import type {
  CollectReleasesArgs,
  CollectReleasesValue,
  KeepVersionArgs,
  KeepVersionValue,
} from "./workspace/protocol";
import {
  type FilesHostLateAnswer,
  FilesHostUnanswered,
  FilesHostUnavailable,
} from "./workspace/supervisor";

/** Who asks: an agent run, under its Agent Profiles, or the person at a window.
 *  - session: PB-1 (2026-12-04) — the agent's session as History names it, when the tool door could read it; a
 *    publish that names one moves the app to that session (`PublishedAppRecord.session`). A person's names none. */
export interface PublishCaller {
  readonly by: "agent" | "person";
  readonly profiles: readonly string[];
  readonly session?: PublishedAppSession;
  /** PB-8b (2026-12-04; AP-D4 (a)) — the calling run's agent as puppeteer names it (`AgentProviderId`), read by the
   * tool door when an agent publishes; recorded on the version it publishes, never joined later. A person names
   * none. */
  readonly provider?: string;
}

/** PB-8b — the maker a publish records: the agent's own, read in its grammar; a person's publish names none. */
function makerOf(caller: PublishCaller): { provider?: string } {
  if (caller.by !== "agent" || caller.provider === undefined) return {};
  return AgentProviderId.safeParse(caller.provider).success ? { provider: caller.provider } : {};
}

/** The version on show of a record (its `current`); a record is never kept without it (`#load`). */
function shownOf(app: PublishedAppRecord): AppVersion {
  const shown = app.versions.find((v) => v.version === app.current) ?? app.versions[0];
  if (shown === undefined) throw new Error("a published record without a version");
  return shown;
}

/** The versions of an app or page that are old at `now` (2026-12-19): published more than
 * APP_PUBLISH.OLD_VERSION_DAYS days before it, and neither the version on show nor the newest, which always stay.
 * The one rule: `dropOlder` removes exactly these, and `usage` counts exactly these. */
export function oldVersionsOf(
  app: Pick<PublishedAppRecord, "current" | "versions">,
  now: number,
): AppVersion[] {
  const before = now - APP_PUBLISH.OLD_VERSION_DAYS * 24 * 60 * 60 * 1000;
  const newest = Math.max(...app.versions.map((v) => v.version));
  return app.versions.filter(
    (v) => v.version !== app.current && v.version !== newest && v.publishedAt < before,
  );
}

/** PB-8b — the maker a row says: the version on show's, only while an agent published it. */
function shownMaker(shown: { by: "agent" | "person"; provider?: string | undefined }): {
  provider?: string;
} {
  return shown.by === "agent" && shown.provider !== undefined ? { provider: shown.provider } : {};
}

/** The files worker's half (workspace supervisor `keepVersion`, `collectReleases`). */
export interface PublishFiles {
  keep(args: KeepVersionArgs): Promise<KeepVersionValue>;
  collect(args: CollectReleasesArgs): Promise<CollectReleasesValue>;
}

/** What one app or page VibeField keeps takes on disk, as Settings → Storage lists it (2026-12-19): the item of
 * `storage.detail`'s `apps`. Numbers and an id, never a path. */
export interface PublishedUsage {
  artifactId: string;
  /** how many versions it keeps */
  versions: number;
  /** what those versions' files take on disk, a file several of them link counted once */
  bytes: number;
  /** how many of them `dropOlder` would remove now (`oldVersionsOf`) */
  oldVersions: number;
}

/** What an app's kept versions take on disk: every regular file under each version's folder, counted once however
 * many of the versions link it (by device and inode). The vault's own basis (`measureTree`, vault/storage.ts): the
 * blocks a file holds where the platform says them, else its length. A folder or file that is gone takes nothing. */
async function keptBytes(appFolder: string, digests: readonly string[]): Promise<number> {
  const seen = new Set<string>();
  let bytes = 0;
  const gone = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === "ENOENT";
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (depth > APP_PUBLISH.DEPTH + 1) throw new Error("A kept version is nested too deep");
    const entries = await readdir(dir, { withFileTypes: true }).catch((error: unknown) => {
      if (gone(error)) return [];
      throw error;
    });
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(path, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const file = await lstat(path, { bigint: true }).catch((error: unknown) => {
        if (gone(error)) return undefined;
        throw error;
      });
      if (file === undefined) continue;
      if (file.ino !== 0n) {
        const key = `${file.dev}:${file.ino}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      bytes +=
        process.platform === "win32" || file.blocks < 0n
          ? Number(file.size)
          : Number(file.blocks) * 512;
    }
  };
  for (const digest of digests) await visit(join(appFolder, digest), 0);
  return bytes;
}

/** The artifact service's half: the serve, and the rows the shelves read. */
export interface PublishArtifacts {
  allowsPublication?(artifactId: string, spec: ServeSpec): boolean;
  publishKept(params: KeptArtifactParams): Promise<ArtifactStatus>;
  unpublish(params: { artifactId: string }): Promise<{ removed: boolean }>;
  statuses(): ArtifactStatus[];
  /** PB-8 — the URL pages this desktop keeps, whole: rows of kind `link` on its catalog slice */
  setLinks(links: readonly ArtifactLinkPage[]): void;
}

export interface PublishServiceOptions {
  /** the user root */
  dataDir: string;
  storage?: ReturnType<typeof import("./vault/adapters").storageFor>["publications"];
  files: PublishFiles;
  artifacts: PublishArtifacts;
  /** whether this desktop has a linked login: nothing serves a published app without one */
  linked: () => boolean;
  logger?: Logger;
  now?: () => number;
  /** test seam: a new app's id */
  mintId?: () => string;
  /** test seam: the registry's write */
  writeFile?: (path: string, body: string) => void;
  /** PB-8 (2026-12-04; AP-7a's port) — deal an APP's icon now and answer its face (the deal's
   * `DealtIconService.dealApp(artifactId)`). Called after the serve is declared, for
   * an app alone; a refusal costs the answer its face, never the publish. Absent: no face is answered. */
  dealApp?: (artifactId: string) => Promise<DealtIcon>;
}

/** PB-8 — a published page's target id (`AppTarget` `{kind: "page", appId}`, `ArtifactPublishedFacts.pageId`): sha256
 * over `vibefield.page\n<artifactId>`, 64 lowercase hex. Never a rosetta id (those are blake3 over rosetta's own
 * identity), so a published page's id and a History page's never meet. */
export function publishedPageId(artifactId: string): string {
  return createHash("sha256").update(`vibefield.page\n${artifactId}`, "utf8").digest("hex");
}

/** A version's folder and serve, as the public door needs it (PB-2). */
export interface PublishedServe {
  artifactId: string;
  folder: string;
  staticIndexSha256?: string;
  fallback?: "/index.html";
  headers: ServeHeader[];
}

const ATOMIC_SUFFIX = ".tmp";

/** Whether `caller` may change `app` (module header). */
export function mayChange(app: Pick<PublishedAppRecord, "origin">, caller: PublishCaller): boolean {
  if (caller.by === "person") return true;
  if (app.origin.by !== "agent") return false;
  if (app.origin.profiles.length === 0) return caller.profiles.length === 0;
  return app.origin.profiles.some((profile) => caller.profiles.includes(profile));
}

/** The words an agent reads for a problem: what is wrong, where, and what to do (the tool door's voice). */
export function problemWords(problem: PublishProblem): string {
  const at = problem.file !== undefined ? problem.file : "the folder";
  switch (problem.problem) {
    case APP_PUBLISH.PROBLEM_NO_FOLDER:
      return "that path is not a folder on this computer";
    case APP_PUBLISH.PROBLEM_NO_INDEX:
      return "there is no index.html at the folder's root";
    case APP_PUBLISH.PROBLEM_LINK:
      return `${at} is a link or a special file; publish copies only files and folders`;
    case APP_PUBLISH.PROBLEM_ABSOLUTE_URL:
      return (
        `${at}${problem.line !== undefined ? ` line ${problem.line}` : ""} loads ${problem.url ?? "a URL"}, ` +
        "which starts at the site's root; a shared app is served under a path, so build with a relative base " +
        "(Vite: base: './') and relative links"
      );
    case APP_PUBLISH.PROBLEM_TOO_MANY_FILES:
      return `the folder holds more than ${APP_PUBLISH.FILES} files`;
    case APP_PUBLISH.PROBLEM_TOO_LARGE:
      return `the folder holds more than ${APP_PUBLISH.BYTES / (1024 * 1024)} MiB`;
    case APP_PUBLISH.PROBLEM_FILE_TOO_LARGE:
      return `${at} is larger than ${APP_PUBLISH.FILE_BYTES / (1024 * 1024)} MiB`;
    case APP_PUBLISH.PROBLEM_TOO_DEEP:
      return `${at} is nested deeper than ${APP_PUBLISH.DEPTH} folders`;
    case APP_PUBLISH.PROBLEM_LONG_PATH:
      return `${at}: a path longer than ${APP_PUBLISH.PATH_BYTES} bytes`;
    case APP_PUBLISH.PROBLEM_NAME:
      return `${at} cannot be stored portably. Check for reserved characters, device names and overlapping path spellings`;
    case APP_PUBLISH.PROBLEM_UNREADABLE:
      return `${at} could not be read, or changed while it was copied`;
    case APP_PUBLISH.PROBLEM_NO_FILE:
      return "that path is not an .html file on this computer";
    default:
      return `${at}: ${problem.problem}`;
  }
}

const LIMIT_PROBLEMS = new Set<string>([
  APP_PUBLISH.PROBLEM_TOO_MANY_FILES,
  APP_PUBLISH.PROBLEM_TOO_LARGE,
  APP_PUBLISH.PROBLEM_FILE_TOO_LARGE,
  APP_PUBLISH.PROBLEM_TOO_DEEP,
  APP_PUBLISH.PROBLEM_LONG_PATH,
]);

/** A folder that cannot be published as it is: PRECONDITION_FAILED, its fact `limit` when a bound is met and
 * `bad-input` otherwise, the problems in its details and the first three in its words. */
function folderRefusal(
  problems: readonly PublishProblem[],
  what: "folder" | "file" = "folder",
): RpcCallError {
  const fact = problems.some((p) => LIMIT_PROBLEMS.has(p.problem)) ? "limit" : "bad-input";
  const words = problems.slice(0, 3).map(problemWords);
  const more = problems.length > 3 ? ` (and ${problems.length - 3} more)` : "";
  return new RpcCallError(
    "PRECONDITION_FAILED",
    `This ${what} can't be published as it is: ${words.join("; ")}${more}.`,
    false,
    { fact, problems: problems.slice(0, APP_PUBLISH.PROBLEMS) },
  );
}

function unavailable(state: string, message: string): RpcCallError {
  return new RpcCallError("UNAVAILABLE", message, true, { service: APP_PUBLISH.SERVICE, state });
}

function notFound(artifactId: string): RpcCallError {
  return new RpcCallError("NOT_FOUND", "no published app has that id on this computer", false, {
    artifactId,
  });
}

/** PB-8 — a thing is published as the kind its first publish declared, and only its own kind's tools change it. */
function wrongKind(kind: PublishedKind): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    kind === "page"
      ? "that id is a page: change it with page_update"
      : "that id is an app: change it with app_update",
    false,
    { fact: "bad-input", problem: "kind" },
  );
}

/** PB-8 — a URL page stays a link, and a page VibeField keeps stays a kept one (Line 2 keeps it small). */
function wrongSource(isLink: boolean): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    isLink
      ? "that page is a link to a site: give page_update a url, or publish the file as a new page"
      : "that page is a file VibeField keeps: give page_update a file or a folder, or publish the url as a new page",
    false,
    { fact: "bad-input", problem: "source" },
  );
}

function notYours(): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "that app was not published by an agent under your Agent Profile, so you can't change it; ask the user",
    false,
    { fact: "forbidden" },
  );
}

/** PB-3 — what a folder's vibefield.app.json declares of the app's data (contracts' `readAppDataDeclaration`, the data
 * door's own reader): it declares when `uses` names a room or `rules` a collection. */
export function appDataOf(manifest: unknown): {
  declares: boolean;
  collections: string[];
  stripped?: string[];
} {
  const declaration = readAppDataDeclaration(manifest ?? {});
  const collections = Object.keys(declaration.collections);
  const stripped =
    manifest === undefined ? [] : declaration.stripped.slice(0, APP_PUBLISH.PROBLEMS);
  return {
    declares: (declaration.uses?.length ?? 0) > 0 || collections.length > 0,
    collections,
    ...(stripped.length > 0 ? { stripped: stripped.map((line) => line.slice(0, 200)) } : {}),
  };
}

function withData(version: AppVersion, declares: boolean): AppVersion {
  const { data: _was, ...rest } = version;
  return declares ? { ...rest, data: true } : rest;
}

/** PB-1 — the session an app's row names (`ArtifactPublishedFacts.sessionId`, `rootSessionId`), from its record. */
function publishedSessionFacts(session: PublishedAppSession): {
  sessionId: string;
  rootSessionId?: string;
} {
  return {
    sessionId: session.sessionId,
    ...(session.rootSessionId !== undefined ? { rootSessionId: session.rootSessionId } : {}),
  };
}

/** PB-1 (2026-12-04; AP-D5 (a)) — a published app's row with its project joined at the answering door: from the root of
 * the session that last published it, on the app's own desktop, through the made fold's join (daemon.ts'
 * `appProjectOf`). A row's own project (a replicated claim) is never read. A row that names no session, or whose
 * session's project is unknown, joins none: the app stands on No project. */
export function publishedWithProject(
  published: ArtifactPublishedFacts,
  device: string,
  projectOf: (device: string, rootSessionId: string) => AppProjectJoin | undefined,
): ArtifactPublishedFacts {
  const { projectKey: _key, place: _place, ink: _ink, ...facts } = published;
  const root = facts.rootSessionId ?? facts.sessionId;
  const project = root === undefined ? undefined : projectOf(device, root);
  return project === undefined ? facts : { ...facts, ...project };
}

/** The app's serve headers from its manifest's hosts (DR-D3 (a)); a policy that cannot be composed is the closed one. */
export function publishedHeaders(network: readonly string[]): ServeHeader[] {
  const manifest = VibefieldAppManifest.safeParse({ network: [...network] });
  const policy = madeAppPolicyFromManifest(manifest.success ? manifest.data : {});
  const headers = madeAppServeHeaders(policy);
  if (headers.ok) return headers.headers;
  const closed = madeAppServeHeaders({ source: "manifest", hosts: {} });
  return closed.ok ? closed.headers : [];
}

export class PublishService {
  readonly #opts: PublishServiceOptions;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #root: string;
  readonly #registryPath: string;
  #registryDigest: string | undefined;
  #registryStamp: string | undefined;
  readonly #verified = new Map<
    string,
    { app: PublishedAppRecord; manifest: unknown; ready: boolean }
  >();
  #apps = new Map<string, PublishedAppRecord>();
  /** PB-8 — the URL pages, by artifact id */
  #links = new Map<string, PublishedLinkPage>();
  #shares: ShareRecord[] = [];
  readonly publicGrants: PublicGrants | undefined;
  /** the record could not be read when this service was built (module header): it holds nothing and refuses */
  readonly #shut: boolean;
  #chain: Promise<void> = Promise.resolve();
  /** resolved while no collection holds the store's turn past its budget (module header): the queue runs its next
   * step only once it is */
  #storeFree: Promise<void> = Promise.resolve();
  /** the apps whose serve `start()` could not put up: `resume()` tries each again */
  readonly #deferred = new Set<string>();
  readonly #listeners = new Set<(artifactId: string) => void>();

  constructor(opts: PublishServiceOptions, shut = false) {
    this.#opts = opts;
    this.#logger = (opts.logger ?? createNoopLogger()).child({ component: "publish" });
    this.#now = opts.now ?? Date.now;
    this.#root = opts.storage?.releases ?? join(opts.dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
    this.#registryPath = join(opts.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    this.#shut = shut;
    if (shut) return;
    this.#load();
    if (opts.storage) this.publicGrants = new PublicGrants(opts.storage.grantControl, this.#shares);
  }

  /** The service as fieldd builds it: the service, or, beside a storage vault whose record cannot be read, the
   * service shut (module header). The log says so, with the ids of the apps whose folders stand under the vault's
   * releases while it has no record; never a path. Without a vault nothing changes: an unreadable record is moved
   * aside there, as it was. */
  static open(opts: PublishServiceOptions): PublishService {
    try {
      return new PublishService(opts);
    } catch (error) {
      if (!opts.storage) throw error;
      const shut = new PublishService(opts, true);
      shut.#sayShut(error);
      return shut;
    }
  }

  #sayShut(error: unknown): void {
    let standing: string[] = [];
    try {
      if (lstatSync(this.#registryPath, { throwIfNoEntry: false }) === undefined)
        standing = readdirSync(this.#root);
    } catch {
      // the log goes without them
    }
    const apps = standing.filter((name) => ArtifactId.safeParse(name).success);
    this.#logger.error(
      "fieldd.publish.records_unreadable",
      "The published apps' record cannot be read: publishing is shut until VibeField starts again, and nothing was changed",
      error,
      standing.length > 0
        ? {
            apps: apps.slice(0, 16),
            folders: standing.length,
            unnamed: standing.length - apps.length,
          }
        : {},
    );
  }

  #unreadable(): RpcCallError {
    return recordsUnreadable(APP_PUBLISH.SERVICE, UNREADABLE_WORDS.published, false);
  }

  /** Refuses, in publishing's words, while the record cannot be read: for a door that answers from what the record
   * holds without asking this service (a share's doors: the shares are in the same record). */
  assertReadable(): void {
    if (this.#shut) throw this.#unreadable();
  }

  /** The published root, made 0700 when it is not there (the files worker makes nothing above an app's folder). */
  root(): string {
    if (this.#opts.storage) {
      this.#opts.storage.check();
      return this.#root;
    }
    mkdirSync(this.#root, { recursive: true, mode: 0o700 });
    return this.#root;
  }

  /** Re-point every app whose serve is not on its version, and remove the staging folders a crash left. */
  start(): Promise<void> {
    if (this.#shut) return Promise.resolve();
    return this.#enqueue(async () => {
      this.#assertRegistryCurrent();
      if (!this.#opts.storage) this.#sweepStaging();
      this.#opts.artifacts.setLinks(this.#linkRows());
      const statuses = new Map(this.#opts.artifacts.statuses().map((s) => [s.artifactId, s]));
      for (const app of this.#apps.values()) {
        const status = statuses.get(app.artifactId);
        if (
          !this.#opts.storage &&
          status?.published?.version === app.current &&
          status.title === app.title &&
          status.published.sessionId === app.session?.sessionId &&
          status.published.rootSessionId === app.session?.rootSessionId &&
          status.published.kind === (app.kind === "page" ? "page" : undefined) &&
          status.published.iconWord === app.iconWord &&
          status.published.provider === shownMaker(shownOf(app)).provider
        )
          continue;
        try {
          await this.#serve(app);
        } catch (error) {
          this.#defer(app.artifactId, error);
        }
      }
    });
  }

  /** Put up every serve `start()` deferred, in the queue (module header). Each is tried once here: one that comes up
   * is said in the log and told to the listeners; one that does not stays deferred, with its reason. */
  resume(): Promise<void> {
    if (this.#shut) return Promise.resolve();
    return this.#enqueue(async () => {
      for (const artifactId of [...this.#deferred]) {
        this.#deferred.delete(artifactId);
        const app = this.#apps.get(artifactId);
        if (app === undefined) continue;
        try {
          await this.#serve(app);
        } catch (error) {
          this.#defer(artifactId, error);
          continue;
        }
        this.#logger.info("fieldd.publish.serve_resumed", "A published app's serve came back", {
          artifactId,
        });
        this.#tell(artifactId);
      }
    });
  }

  #defer(artifactId: string, error: unknown): void {
    this.#deferred.add(artifactId);
    this.#logger.warn("fieldd.publish.serve_deferred", "A published app's serve is not up yet", {
      artifactId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  /** Something about an app's version on show changed (shown, published, unpublished): the share service re-routes. */
  onChanged(fn: (artifactId: string) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /** The check alone (`artifact_preview`): nothing kept and nothing served. */
  async preview(folder: string): Promise<ArtifactPreviewOutput> {
    if (this.#shut) throw this.#unreadable();
    const checked = await this.#keep({ source: folder, artifactId: ulid(), dryRun: true });
    const manifest = readPublishManifest(checked.manifest);
    const appData = appDataOf(checked.manifest);
    const known =
      manifest.id !== undefined && this.#apps.has(manifest.id) ? manifest.id : undefined;
    return {
      ready: checked.ok,
      name:
        manifest.name ??
        (known !== undefined ? this.#apps.get(known)?.title : undefined) ??
        folderName(folder),
      ...(known !== undefined ? { id: known } : {}),
      files: checked.files,
      bytes: checked.bytes,
      problems: checked.problems,
      ...(checked.unscanned.length > 0 ? { unscanned: checked.unscanned } : {}),
      ...(checked.skipped > 0 ? { skipped: checked.skipped } : {}),
      // PB-3 — every preview teaches the app API, so an agent learns `vf.*` before it publishes
      appData: { ...appData, guide: APP_DATA_BRIEFING },
    };
  }

  /** Publish a built folder: a new app, or (when `id` names one, or the folder's manifest does) its next version.
   * PB-8: `icon` is the app's icon word (rosetta's rule; a word it refuses is none, and none keeps the last one), and
   * the app is dealt its icon here, its face in the answer. */
  publish(params: {
    folder: string;
    name?: string;
    id?: string;
    icon?: string;
    caller: PublishCaller;
  }): Promise<ArtifactPublishOutput> {
    return this.#enqueue(async () => {
      const kept = await this.#keptPublish({ ...params, kind: "app", source: params.folder });
      // PB-8 — an app is dealt at its publish (AP-7a): a refusal costs the face, never the publish
      const icon =
        this.#opts.dealApp === undefined
          ? undefined
          : await this.#opts.dealApp(kept.app.artifactId).catch((error: unknown) => {
              this.#logger.info("fieldd.publish.deal_refused", "An app's icon was not dealt", {
                artifactId: kept.app.artifactId,
                error: error instanceof Error ? error.message : String(error),
              });
              return undefined;
            });
      return {
        id: kept.app.artifactId,
        name: kept.app.title,
        version: kept.version,
        ...(kept.left !== undefined ? { left: kept.left } : {}),
        state: kept.status.status,
        ...(kept.status.url !== undefined ? { url: kept.status.url } : {}),
        ...(kept.same ? { unchanged: true as const } : {}),
        ...(kept.skipped > 0 ? { skipped: kept.skipped } : {}),
        // PB-3 — what the version declares of its data; the guide while it declares nothing (one that does knows it)
        appData: kept.appData.declares
          ? kept.appData
          : { ...kept.appData, guide: APP_DATA_BRIEFING },
        ...(icon !== undefined ? { icon } : {}),
      };
    });
  }

  /** PB-8 — publish a PAGE: one HTML file or a built folder, kept and served by VibeField, or a URL, kept as a URL page.
   * With `id`, the page's next version (a URL page's next URL). A page is never dealt, never carries the data route,
   * and keeps its kind and its source's kind for life. */
  publishPage(params: {
    folder?: string;
    file?: string;
    url?: string;
    name?: string;
    id?: string;
    caller: PublishCaller;
  }): Promise<PagePublishOutput> {
    return this.#enqueue(async () => {
      if (params.url !== undefined) return this.#publishLink({ ...params, url: params.url });
      const source = params.file ?? params.folder;
      if (source === undefined)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "give exactly one of folder, file or url",
          false,
          {
            fact: "bad-input",
          },
        );
      if (params.id !== undefined && this.#links.has(params.id)) throw wrongSource(true);
      const kept = await this.#keptPublish({
        ...params,
        kind: "page",
        source,
        single: params.file !== undefined,
      });
      return {
        id: kept.app.artifactId,
        pageId: publishedPageId(kept.app.artifactId),
        name: kept.app.title,
        kind: "page",
        source: "file",
        version: kept.version,
        ...(kept.left !== undefined ? { left: kept.left } : {}),
        state: kept.status.status,
        ...(kept.status.url !== undefined ? { url: kept.status.url } : {}),
        ...(kept.same ? { unchanged: true as const } : {}),
        ...(kept.skipped > 0 ? { skipped: kept.skipped } : {}),
      };
    });
  }

  /** PB-8 — a URL page: kept as its URL, served by nothing. Its row is the artifact service's `link` row. */
  async #publishLink(params: {
    url: string;
    name?: string;
    id?: string;
    caller: PublishCaller;
  }): Promise<PagePublishOutput> {
    if (params.id !== undefined && this.#apps.has(params.id)) {
      const kept = this.#apps.get(params.id);
      throw kept?.kind === "page" ? wrongSource(false) : wrongKind("app");
    }
    const existing = params.id !== undefined ? this.#links.get(params.id) : undefined;
    if (params.id !== undefined && existing === undefined) throw notFound(params.id);
    if (existing !== undefined && !mayChange(existing, params.caller)) throw notYours();
    if (
      existing === undefined &&
      this.#opts.artifacts.statuses().length + this.#links.size >= ARTIFACT_LIMITS.LOCAL_OBJECTS
    )
      throw new RpcCallError(
        "RESOURCE_EXHAUSTED",
        `this computer keeps at most ${ARTIFACT_LIMITS.LOCAL_OBJECTS} apps and pages; unpublish one first`,
        false,
        { fact: "limit" },
      );
    const now = this.#now();
    const session = params.caller.session ?? existing?.session;
    const same = existing !== undefined && existing.url === params.url;
    const title = params.name ?? existing?.title ?? linkTitle(params.url);
    const page = PublishedLinkPage.parse({
      artifactId: existing?.artifactId ?? (this.#opts.mintId ?? ulid)(),
      title,
      url: params.url,
      version: existing === undefined ? 1 : same ? existing.version : existing.version + 1,
      by: same && existing !== undefined ? existing.by : params.caller.by,
      // PB-8b — the agent that published the URL on show
      ...(same && existing !== undefined
        ? existing.provider !== undefined
          ? { provider: existing.provider }
          : {}
        : makerOf(params.caller)),
      origin: existing?.origin ?? { by: params.caller.by, profiles: [...params.caller.profiles] },
      ...(session !== undefined ? { session } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    this.#commit({ links: new Map(this.#links).set(page.artifactId, page) });
    this.#opts.artifacts.setLinks(this.#linkRows());
    this.#tell(page.artifactId);
    return {
      id: page.artifactId,
      pageId: publishedPageId(page.artifactId),
      name: page.title,
      kind: "page",
      source: "url",
      version: page.version,
      state: "link",
      link: page.url,
      ...(same ? { unchanged: true as const } : {}),
    };
  }

  /** The URL pages as the artifact service's catalog rows. */
  #linkRows(): ArtifactLinkPage[] {
    return [...this.#links.values()].map((page) => ({
      artifactId: page.artifactId,
      title: page.title,
      link: page.url,
      publishedAt: page.createdAt,
      updatedAt: page.updatedAt,
      published: {
        version: page.version,
        versions: 1,
        by: page.by,
        ...shownMaker(page),
        kind: "page" as const,
        pageId: publishedPageId(page.artifactId),
        ...(page.session !== undefined ? publishedSessionFacts(page.session) : {}),
      },
    }));
  }

  /** The kept-and-served publish both kinds share (PB-1's, PB-8's `kind`): check, keep, record, serve. */
  async #keptPublish(params: {
    kind: PublishedKind;
    source: string;
    single?: boolean;
    name?: string;
    id?: string;
    icon?: string;
    caller: PublishCaller;
  }): Promise<{
    app: PublishedAppRecord;
    version: number;
    /** the kept version this publish removed (the newest APP_PUBLISH.VERSIONS_KEPT stay), when it removed one */
    left?: number;
    status: ArtifactStatus;
    same: boolean;
    skipped: number;
    appData: ReturnType<typeof appDataOf>;
  }> {
    if (!this.#opts.linked())
      throw unavailable(
        APP_PUBLISH.STATE_NOT_LINKED,
        "this computer is not connected to a Tailscale account, so nothing can serve an app it publishes",
      );
    this.#assertRegistryCurrent();
    const single = params.single === true;
    const first = await this.#keep({
      source: params.source,
      artifactId: ulid(),
      dryRun: true,
      ...(single ? { single: true } : {}),
    });
    if (!first.ok) throw folderRefusal(first.problems, single ? "file" : "folder");
    const manifest = readPublishManifest(first.manifest);
    // PB-8 — a page keeps no data (AP-D1 (a)), whatever its folder's manifest says
    const appData =
      params.kind === "app" ? appDataOf(first.manifest) : { declares: false, collections: [] };
    // a page has no manifest of its own to name it by: only `id` does
    const named = params.id ?? (params.kind === "app" ? manifest.id : undefined);
    if (params.id !== undefined && this.#links.has(params.id)) throw wrongKind("page");
    let app = named !== undefined ? this.#apps.get(named) : undefined;
    if (params.id !== undefined && app === undefined) throw notFound(params.id);
    if (app !== undefined && (app.kind ?? "app") !== params.kind) {
      if (params.id !== undefined) throw wrongKind(app.kind ?? "app");
      // a manifest's id that names a page is not this app's: a new app is minted
      app = undefined;
    }
    if (app !== undefined && !mayChange(app, params.caller)) throw notYours();
    if (app === undefined && named !== undefined)
      this.#logger.info(
        "fieldd.publish.manifest_id_unknown",
        "A manifest named an app this desktop does not hold",
        {
          artifactId: named,
        },
      );
    const artifactId = app?.artifactId ?? (this.#opts.mintId ?? ulid)();
    const grant = this.#opts.storage?.reserve(first.bytes * 3 + first.files * 16384 + 65536);
    const kept = await this.#keep({
      source: params.source,
      artifactId,
      ...(this.#opts.storage
        ? {
            maxBytes: first.bytes,
            maxFiles: first.files,
            previewManifest: JSON.stringify(first.manifest) ?? "",
          }
        : {}),
      ...(single ? { single: true } : {}),
    })
      .catch((error: unknown) => {
        this.#tidyAppFolder(artifactId);
        throw error;
      })
      .finally(() => grant?.());
    if (!kept.ok || kept.digest === undefined) {
      this.#tidyAppFolder(artifactId);
      throw folderRefusal(kept.problems, single ? "file" : "folder");
    }
    if (Boolean(this.#opts.storage?.repository) !== Boolean(kept.staticIndexSha256))
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "The worker returned an unexpected publication format",
        false,
      );
    if (kept.staticIndexSha256 && JSON.stringify(first.manifest) !== JSON.stringify(kept.manifest))
      throw new RpcCallError("PRECONDITION_FAILED", "The manifest changed during publish", false);
    const now = this.#now();
    const title =
      params.name ??
      manifest.name ??
      app?.title ??
      (single ? fileTitle(params.source) : folderName(params.source));
    // PB-1 — the session that publishes it now, else the one that last did (a person's publish names none)
    const session = params.caller.session ?? app?.session;
    // PB-8 — an app's icon word: the one this publish names, else the last one (a page has none)
    const iconWord =
      params.kind === "app" ? (appIconWord(params.icon) ?? app?.iconWord) : undefined;
    const same = app?.versions.find((v) => v.digest === kept.digest);
    if (same && same.staticIndexSha256 !== kept.staticIndexSha256)
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "Stored version has a different release index",
        false,
      );
    let version: number;
    let dropped: AppVersion[] = [];
    if (app !== undefined && same !== undefined) {
      version = same.version;
      // the same bytes carry the same file; a version kept before PB-3 learns whether it declares data here
      const versions = app.versions.map((v) =>
        v.version !== version ? v : withData(v, appData.declares),
      );
      app = {
        ...app,
        title,
        current: version,
        versions,
        ...(session !== undefined ? { session } : {}),
        ...(iconWord !== undefined ? { iconWord } : {}),
        updatedAt: now,
      };
    } else {
      version = app?.next ?? 1;
      const entry: AppVersion = {
        version,
        digest: kept.digest,
        ...(kept.staticIndexSha256
          ? { staticIndexSha256: kept.staticIndexSha256, indexedManifest: kept.manifest ?? null }
          : {}),
        files: kept.files,
        bytes: kept.bytes,
        publishedAt: now,
        by: params.caller.by,
        // PB-8b — the agent that published this version (its seal), recorded now
        ...makerOf(params.caller),
        ...(appData.declares ? { data: true as const } : {}),
      };
      const versions = [entry, ...(app?.versions ?? [])];
      // A rollback can put the oldest view back on show. Its routes can stay
      // live during a replacement, so retain the previous current version.
      if (
        this.#opts.storage?.repository &&
        versions.length > APP_PUBLISH.VERSIONS_KEPT &&
        versions.at(-1)?.version === app?.current
      )
        dropped = versions.splice(versions.length - 2, 1);
      else dropped = versions.splice(APP_PUBLISH.VERSIONS_KEPT);
      app = PublishedAppRecord.parse({
        artifactId,
        title,
        ...(params.kind === "page" ? { kind: "page" } : {}),
        ...(iconWord !== undefined ? { iconWord } : {}),
        origin: app?.origin ?? { by: params.caller.by, profiles: [...params.caller.profiles] },
        ...(session !== undefined ? { session } : {}),
        current: version,
        next: version + 1,
        versions,
        ...(manifest.fallback !== undefined ? { fallback: manifest.fallback } : {}),
        network: manifest.network ?? [],
        createdAt: app?.createdAt ?? now,
        updatedAt: now,
      });
    }
    // the serve follows the manifest of the bytes on show (the same bytes carry the same manifest)
    const { fallback: _was, ...rest } = app;
    app = PublishedAppRecord.parse({
      ...rest,
      network: manifest.network ?? [],
      ...(manifest.fallback !== undefined ? { fallback: manifest.fallback } : {}),
    });
    this.#opts.storage?.check();
    this.#put(app);
    const status = await this.#serve(app, { manifest: kept.manifest });
    this.#tell(artifactId);
    // After rollback the oldest release can still be serving. Retire it only once
    // both the registry and the replacement serve have accepted the new version.
    for (const gone of dropped) this.#removeFolder(artifactId, gone.digest);
    if (dropped.length > 0) await this.#collect();
    const left = dropped[0]?.version;
    return {
      app,
      version,
      ...(left !== undefined ? { left } : {}),
      status,
      same: same !== undefined,
      skipped: kept.skipped,
      appData,
    };
  }

  /** Remove an app, its record and every version it kept. False when this desktop holds no such app. */
  unpublish(artifactId: string, caller: PublishCaller): Promise<{ removed: boolean }> {
    return this.#enqueue(async () => {
      const link = this.#links.get(artifactId);
      if (link !== undefined) {
        // PB-8 — a URL page: its record and its row go; nothing was kept or served
        if (!mayChange(link, caller)) throw notYours();
        const links = new Map(this.#links);
        links.delete(artifactId);
        this.#commit({ links });
        this.#opts.artifacts.setLinks(this.#linkRows());
        this.#tell(artifactId);
        return { removed: true };
      }
      const app = this.#apps.get(artifactId);
      if (app === undefined) return { removed: false };
      if (!mayChange(app, caller)) throw notYours();
      this.#forgetApp(artifactId);
      await this.#opts.artifacts.unpublish({ artifactId });
      this.#assertRegistryCurrent();
      this.#opts.storage?.check();
      rmSync(join(this.#root, artifactId), { recursive: true, force: true });
      this.#tell(artifactId);
      await this.#collect();
      return { removed: true };
    });
  }

  /** The window's Live unpublish of a published app: the record and its folders go with it. */
  forget(artifactId: string): Promise<void> {
    return this.#enqueue(async () => {
      if (!this.#apps.has(artifactId)) return;
      this.#forgetApp(artifactId);
      this.#opts.storage?.check();
      rmSync(join(this.#root, artifactId), { recursive: true, force: true });
      this.#tell(artifactId);
      await this.#collect();
    });
  }

  /** Free what earlier removals left in the shared store, in the queue every removal goes through (module header). */
  collect(): Promise<void> {
    if (this.#shut) return Promise.resolve();
    return this.#enqueue(() => this.#collect());
  }

  /** This desktop's published apps, as an agent is listed them. */
  list(caller: PublishCaller): ArtifactsListApp[] {
    if (this.#shut) throw this.#unreadable();
    const statuses = new Map(this.#opts.artifacts.statuses().map((s) => [s.artifactId, s]));
    const kept = [...this.#apps.values()].map((app): ArtifactsListApp => {
      const status = statuses.get(app.artifactId);
      return {
        id: app.artifactId,
        name: app.title,
        version: app.current,
        versions: app.versions.length,
        state: status?.status ?? "starting",
        ...(status?.url !== undefined ? { url: status.url } : {}),
        yours: mayChange(app, caller),
        ...(status?.public === true ? { public: true as const } : {}),
        ...(app.kind === "page" ? { kind: "page" as const } : {}),
      };
    });
    // PB-8 — the URL pages
    const links = [...this.#links.values()].map(
      (page): ArtifactsListApp => ({
        id: page.artifactId,
        name: page.title,
        version: page.version,
        versions: 1,
        state: "link",
        yours: mayChange(page, caller),
        kind: "page",
        link: page.url,
      }),
    );
    return [...kept, ...links];
  }

  /** PB-8 — a published page of this desktop by its target id (`publishedPageId`): its artifact id and whether it is a
   * URL page; undefined for any other id. */
  pageOf(pageId: string): { artifactId: string; link: boolean } | undefined {
    for (const app of this.#apps.values())
      if (app.kind === "page" && publishedPageId(app.artifactId) === pageId)
        return { artifactId: app.artifactId, link: false };
    for (const page of this.#links.values())
      if (publishedPageId(page.artifactId) === pageId)
        return { artifactId: page.artifactId, link: true };
    return undefined;
  }

  /** PB-8 — an app's icon word, as its record keeps it (AP-7a's `iconWordOf`); undefined for a page or none. */
  iconWordOf(artifactId: string): string | undefined {
    const app = this.#apps.get(artifactId);
    return app?.kind === "page" ? undefined : app?.iconWord;
  }

  /** An app's versions, newest first. */
  versions(artifactId: string): ArtifactVersionsResult {
    if (this.#shut) throw this.#unreadable();
    const app = this.#apps.get(artifactId);
    if (app === undefined) throw notFound(artifactId);
    return {
      artifactId,
      current: app.current,
      versions: app.versions.map(({ indexedManifest: _private, ...v }) => v),
    };
  }

  /** For Settings → Storage (the one place that prints an app's or a page's space): what each app and page VibeField
   * keeps takes on disk, one row each, from its versions' files as they stand (`keptBytes`), and how many of its
   * versions are old now, by the rule `dropOlder` removes by (`oldVersionsOf`). A file that versions of two apps link
   * is counted in each, so the rows can add up to more than the vault's own total. A URL page keeps nothing and has
   * no row. Null when it cannot be measured now (the vault's drive is away, a folder cannot be read): never a zero
   * for a thing that was not measured. Read outside the publish queue: a version removed while it is measured counts
   * for what was still there. */
  async usage(): Promise<PublishedUsage[] | null> {
    if (this.#shut) return null;
    try {
      this.#opts.storage?.check();
      const rows: PublishedUsage[] = [];
      for (const app of [...this.#apps.values()])
        rows.push({
          artifactId: app.artifactId,
          versions: app.versions.length,
          bytes: await keptBytes(
            join(this.#root, app.artifactId),
            app.versions.map((version) => version.digest),
          ),
          oldVersions: oldVersionsOf(app, this.#now()).length,
        });
      // the drive stood for the whole of it: what was added up is what is there
      this.#opts.storage?.check();
      return rows;
    } catch {
      return null;
    }
  }

  /** Make a kept version the one on show. */
  show(artifactId: string, version: number): Promise<ArtifactStatus> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) throw notFound(artifactId);
      if (!app.versions.some((v) => v.version === version))
        throw new RpcCallError("NOT_FOUND", "that app keeps no such version", false, { version });
      this.#opts.storage?.check();
      const selected = app.versions.find((v) => v.version === version);
      let next = { ...app, current: version, updatedAt: this.#now() };
      let verified: { manifest: unknown } | undefined;
      if (selected && (selected.staticIndexSha256 || this.#opts.storage)) {
        verified = await this.#verify(app, selected);
        const manifest = readPublishManifest(verified.manifest);
        const { fallback: _previous, ...rest } = next;
        next = {
          ...rest,
          network: manifest.network ?? [],
          ...(manifest.fallback ? { fallback: manifest.fallback } : {}),
        };
      }
      this.#put(next);
      const status = await this.#serve(next, verified);
      this.#tell(artifactId);
      return status;
    });
  }

  /** Remove a kept version and its folder; the one on show is refused. */
  drop(artifactId: string, version: number): Promise<{ dropped: boolean }> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) throw notFound(artifactId);
      this.#opts.storage?.check();
      const gone = app.versions.find((v) => v.version === version);
      if (gone === undefined) return { dropped: false };
      if (version === app.current)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "that version is the one on show; show another version first",
          false,
          { problem: "current" },
        );
      const next = PublishedAppRecord.parse({
        ...app,
        versions: app.versions.filter((v) => v.version !== version),
        updatedAt: this.#now(),
      });
      const proof = this.#opts.storage ? await this.#verify(next, shownOf(next)) : undefined;
      this.#put(next);
      await this.#serve(next, proof);
      this.#removeFolder(artifactId, gone.digest);
      await this.#collect();
      return { dropped: true };
    });
  }

  /** Settings → Storage's act (2026-12-19): remove every old version of one app or page (`oldVersionsOf`: published
   * more than APP_PUBLISH.OLD_VERSION_DAYS days ago, never the one on show, never the newest), in one queued step.
   * The record loses them in one write, the version on show is checked once, their folders go, and one collection
   * at the end frees what they left. Answers how many went. */
  dropOlder(artifactId: string): Promise<{ dropped: number }> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) throw notFound(artifactId);
      this.#opts.storage?.check();
      const gone = oldVersionsOf(app, this.#now());
      if (gone.length === 0) return { dropped: 0 };
      const next = PublishedAppRecord.parse({
        ...app,
        versions: app.versions.filter((v) => !gone.includes(v)),
        updatedAt: this.#now(),
      });
      const proof = this.#opts.storage ? await this.#verify(next, shownOf(next)) : undefined;
      this.#put(next);
      await this.#serve(next, proof);
      for (const version of gone) this.#removeFolder(artifactId, version.digest);
      await this.#collect();
      return { dropped: gone.length };
    });
  }

  /** The version on show of an app, as the public door serves it (PB-2); undefined for an app this desktop does not
   * publish. */
  served(artifactId: string): PublishedServe | undefined {
    const app = this.#apps.get(artifactId);
    return app && this.#active(app) ? this.#release(app) : undefined;
  }

  #release(app: PublishedAppRecord): PublishedServe {
    const shown = shownOf(app);
    return {
      artifactId: app.artifactId,
      folder: join(this.#root, app.artifactId, shown.digest),
      ...(shown.staticIndexSha256 ? { staticIndexSha256: shown.staticIndexSha256 } : {}),
      ...(app.fallback !== undefined ? { fallback: app.fallback } : {}),
      headers: publishedHeaders(app.network),
    };
  }

  /** PB-3's port (builder data's `ServedApps.app`, app-data-plane.ts): a published app as its data door reads it, the
   * manifest's id as its key, its name, the version on show and that version's kept folder (whose `vibefield.app.json`
   * the data door reads). The daemon's adapter adds the listener's port (`ArtifactService.keptIntent`) and, while it is
   * shared, the public origin (`ShareService.publicOrigin`). Undefined for an app this desktop does not publish. */
  servedApp(artifactId: string):
    | {
        key: string;
        name: string;
        version: number;
        folder: string;
        indexedManifest?: { value: unknown };
      }
    | undefined {
    const app = this.#apps.get(artifactId);
    const shown = this.served(artifactId);
    // PB-8 — a page keeps no data: the data door never serves one
    if (app === undefined || shown === undefined || app.kind === "page") return undefined;
    const version = shownOf(app);
    return {
      key: artifactId,
      name: app.title,
      version: app.current,
      folder: shown.folder,
      ...(this.#opts.storage
        ? { indexedManifest: { value: this.#verified.get(artifactId)?.manifest } }
        : version.staticIndexSha256
          ? { indexedManifest: { value: version["indexedManifest"] ?? undefined } }
          : {}),
    };
  }

  /** Whether this desktop publishes the app. */
  has(artifactId: string): boolean {
    return this.#apps.has(artifactId) || this.#links.has(artifactId);
  }

  // ---- PB-2: the shares live in the same file, so one write keeps both ----

  shares(): readonly ShareRecord[] {
    return this.#shares;
  }

  /** Replace the share records, durably, before the door is told (share-service.ts). */
  setShares(shares: readonly ShareRecord[]): void {
    if (this.#shut) throw this.#unreadable();
    this.#commit({ shares: [...shares] });
  }

  // ---- internals ----

  async #keep(args: Omit<KeepVersionArgs, "root">): Promise<KeepVersionValue> {
    try {
      return await this.#opts.files.keep({
        ...args,
        root: this.root(),
        ...(this.#opts.storage ? { vaultRoot: this.#opts.storage.vaultRoot } : {}),
        ...(this.#opts.storage?.repository ? { repository: this.#opts.storage.repository } : {}),
      });
    } catch (error) {
      if (error instanceof RpcCallError) throw error;
      // the worker goes on with a keep fieldd stopped waiting for: what it makes after all is removed again
      if (error instanceof FilesHostUnanswered && args.dryRun !== true)
        this.#discardLateKeep(args.artifactId, error.late);
      // the files worker's refusal (`FilesHostRefusal.error.code`), or a test's error with its own code
      const shaped = error as { code?: unknown; error?: { code?: unknown } } | null;
      const code = shaped?.error?.code ?? shaped?.code;
      if (code === "invalid")
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          error instanceof Error ? error.message : "that folder can't be published",
          false,
          { fact: "bad-input" },
        );
      throw unavailable(
        APP_PUBLISH.STATE_FILES_DOWN,
        "VibeField's files service is not answering; ask again in a moment",
      );
    }
  }

  /** A keep the worker finished after its publish had been answered as failed (module header). The folder it made
   * is removed again in the queue, and a collection frees its stored files. It stays when a record names it by then:
   * the same bytes published again since found the folder and recorded it. A keep that found its folder already
   * there made nothing. Whatever the late answer, the app's own folder does not stay behind empty
   * (`#tidyAppFolder`). */
  #discardLateKeep(artifactId: string, late: Promise<FilesHostLateAnswer>): void {
    void late.then((answer) => {
      const kept = answer.ok ? (answer.value as Partial<KeepVersionValue> | null) : null;
      const digest = kept?.ok === true && kept.existed !== true ? kept.digest : undefined;
      void this.#enqueue(async () => {
        const removed =
          typeof digest === "string" &&
          /^[0-9a-f]{64}$/.test(digest) &&
          this.#removeUnnamed(artifactId, digest);
        this.#tidyAppFolder(artifactId);
        if (!removed) return;
        this.#logger.info(
          "fieldd.publish.late_keep_removed",
          "A version kept after its publish was answered as failed was removed again",
          { artifactId },
        );
        await this.#collect();
      });
    });
  }

  /** Remove a version's folder that no record names; false when a record names it, or when it is still there
   * (`#removeFolder` has then said why). */
  #removeUnnamed(artifactId: string, digest: string): boolean {
    if (this.#apps.get(artifactId)?.versions.some((v) => v.digest === digest)) return false;
    this.#removeFolder(artifactId, digest);
    try {
      return (
        lstatSync(join(this.#root, artifactId, digest), { throwIfNoEntry: false }) === undefined
      );
    } catch {
      return false;
    }
  }

  /** An app's own folder under the published root, removed when it is empty and no record names the app
   * (2026-12-19). The files worker makes it before it keeps a first version, and a keep that then fails leaves it.
   * It must not stay: a vault that holds anything under its releases and has no registry yet is refused when the
   * publish service next starts (`#load`), and so is a new owner's enrollment. */
  #tidyAppFolder(artifactId: string): void {
    if (this.#apps.has(artifactId)) return;
    try {
      rmdirSync(join(this.#root, artifactId));
    } catch {
      // it holds something, or was never made: left as it is
    }
  }

  async #verify(app: PublishedAppRecord, selected: AppVersion) {
    this.#opts.storage?.check();
    this.#assertRegistryCurrent();
    const source = join(this.#root, app.artifactId, selected.digest);
    if (realpathSync(source) !== source)
      throw new Error("The retained release failed verification");
    let manifest: unknown;
    if (selected.staticIndexSha256) {
      const verified = await this.#keep({
        artifactId: app.artifactId,
        source,
        dryRun: true,
        verifyRelease: selected,
      });
      if (
        !verified.ok ||
        verified.digest !== selected.digest ||
        verified.staticIndexSha256 !== selected.staticIndexSha256 ||
        !isDeepStrictEqual(verified.manifest ?? null, selected["indexedManifest"] ?? null)
      )
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "The retained release failed verification",
          false,
        );
      manifest = verified.manifest;
    } else {
      manifest = await verifyLegacyRelease(source, app, selected);
    }
    if ((app.kind !== "page" && appDataOf(manifest).declares) !== Boolean(selected.data))
      throw new Error("Invalid release data declaration");
    this.#opts.storage?.check();
    this.#assertRegistryCurrent();
    return { manifest };
  }

  #active(app: PublishedAppRecord) {
    if (!this.#opts.storage) return true;
    const current = this.#verified.get(app.artifactId);
    return current?.app === app && current.ready && this.#available();
  }

  #available() {
    try {
      this.#opts.storage?.check();
      return this.#registryStamp === controlStamp(this.#registryPath);
    } catch {
      return false;
    }
  }

  /** Verify desired references on native authorization too. Changing the
   * durable current version or deleting a share denies the previous token
   * immediately, even before the async mesh update has run. */
  allowsVaultRoute(
    spec: ServeSpec,
    made?: Pick<MadeAppService, "allowsVaultRoute" | "sharedView"> | null,
  ) {
    if (!this.#opts.storage || !this.#opts.linked()) return false;
    if (spec.serveId?.startsWith("artifact-made-")) return made?.allowsVaultRoute(spec) ?? false;
    if (this.#shut) return false;
    if (!this.#available()) return false;
    if (spec.serveId === PUBLIC_SHARE.SERVE_ID && spec.target.kind === "public") {
      if (spec.appApi || spec.routes || spec.previewDir || spec.pathSecret) return false;
      const shares = new Map(
        this.#shares
          .filter((record) => this.publicGrants?.allows(record))
          .map((record) => [PUBLIC_SHARE.PATH_PREFIX + record.key, record.target]),
      );
      // Check the registry and vault once for this synchronous renewal, not
      // once per route. One door can represent a thousand shares.
      const pages = new Map<string, string>();
      if (this.#shares.some(({ target }) => target.kind === "page")) {
        for (const app of this.#apps.values())
          if (app.kind === "page") pages.set(publishedPageId(app.artifactId), app.artifactId);
        for (const link of this.#links.values())
          pages.set(publishedPageId(link.artifactId), link.artifactId);
      }
      return (
        !!spec.publicRoutes?.length &&
        spec.publicRoutes.every((route) => {
          const target = shares.get(route.prefix);
          if (!target) return false;
          const id = target.kind === "app" ? target.artifactId : pages.get(target.appId);
          if (id === undefined && target.kind === "page") {
            const folder = made?.sharedView(target.appId);
            return (
              !!folder &&
              folder.folder === route.dir &&
              route.staticIndexSha256 === undefined &&
              folder.fallback === route.fallback &&
              isDeepStrictEqual(folder.headers, route.headers ?? [])
            );
          }
          if (id === undefined) return false;
          const app = this.#apps.get(id);
          const active = this.#verified.get(id);
          if (!app || active?.app !== app || !active.ready) return false;
          const folder = this.#release(app);
          return (
            folder.folder === route.dir &&
            folder.staticIndexSha256 === route.staticIndexSha256 &&
            folder.fallback === route.fallback &&
            isDeepStrictEqual(folder.headers, route.headers ?? [])
          );
        })
      );
    }
    if (spec.target.kind !== "dir") return false;
    const id = basename(dirname(spec.target.path));
    const app = this.#apps.get(id);
    if (
      !app ||
      this.#verified.get(id)?.app !== app ||
      !this.#opts.artifacts.allowsPublication?.(id, spec)
    )
      return false;
    const current = shownOf(app);
    return (
      spec.target.path === join(this.#root, id, current.digest) &&
      spec.target.staticIndexSha256 === current.staticIndexSha256 &&
      spec.target.fallback === app.fallback &&
      isDeepStrictEqual(spec.headers ?? [], publishedHeaders(app.network)) &&
      (!spec.appApi || Boolean(current.data))
    );
  }

  async #serve(app: PublishedAppRecord, verified?: { manifest: unknown }): Promise<ArtifactStatus> {
    this.#opts.storage?.check();
    const shown = app.versions.find((v) => v.version === app.current);
    if (shown === undefined) throw notFound(app.artifactId);
    if (this.#opts.storage) {
      const proof = verified ?? (await this.#verify(app, shown));
      this.#opts.storage.check();
      this.#assertRegistryCurrent();
      this.#verified.set(app.artifactId, { app, manifest: proof.manifest, ready: false });
    }
    try {
      const status = await this.#opts.artifacts.publishKept({
        artifactId: app.artifactId,
        title: app.title,
        folder: join(this.#root, app.artifactId, shown.digest),
        ...(shown.staticIndexSha256 ? { staticIndexSha256: shown.staticIndexSha256 } : {}),
        ...(app.fallback !== undefined ? { fallback: app.fallback } : {}),
        headers: publishedHeaders(app.network),
        published: {
          version: app.current,
          versions: app.versions.length,
          by: shown.by,
          // PB-8b — the agent that published the version on show (its seal): both kinds carry it; an app's is unread
          ...shownMaker(shown),
          // PB-8 — the declared kind: a page says so and names its target id; an app names its icon word
          ...(app.kind === "page"
            ? { kind: "page" as const, pageId: publishedPageId(app.artifactId) }
            : app.iconWord !== undefined
              ? { iconWord: app.iconWord }
              : {}),
          // PB-3 — the version on show declares data: its private serve carries the data route (artifact-service.ts)
          ...(shown.data === true && app.kind !== "page" ? { data: true as const } : {}),
          // PB-1 — the session that last published it: its row stands in that session's project and at its foot
          ...(app.session !== undefined ? publishedSessionFacts(app.session) : {}),
        },
      });
      if (this.#opts.storage) {
        this.#opts.storage.check();
        this.#assertRegistryCurrent();
        const active = this.#verified.get(app.artifactId);
        if (active?.app === app) active.ready = true;
      }
      return status;
    } catch (error) {
      this.#verified.delete(app.artifactId);
      throw error;
    }
  }

  /** PB-3 — whether the app's version on show declares its data, so its private serve carries `/.vibefield/v1`. */
  carriesData(artifactId: string): boolean {
    const app = this.#apps.get(artifactId);
    if (!app || app.kind === "page" || !this.#active(app)) return false;
    return app?.versions.find((v) => v.version === app.current)?.data === true;
  }

  #put(app: PublishedAppRecord): void {
    this.#commit({ apps: new Map(this.#apps).set(app.artifactId, app) });
  }

  #forgetApp(artifactId: string): void {
    const apps = new Map(this.#apps);
    apps.delete(artifactId);
    this.#commit({ apps, shares: this.#shares.filter((share) => !sharesThing(share, artifactId)) });
    this.#verified.delete(artifactId);
  }

  #tell(artifactId: string): void {
    for (const fn of this.#listeners) {
      try {
        fn(artifactId);
      } catch (error) {
        this.#logger.warn("fieldd.publish.listener_failed", "A published app's listener threw", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  #removeFolder(artifactId: string, digest: string): void {
    try {
      this.#opts.storage?.check();
      this.#assertRegistryCurrent();
      if (!lstatSync(join(this.#root, artifactId)).isDirectory()) return;
      rmSync(join(this.#root, artifactId, digest), { recursive: true, force: true });
    } catch (error) {
      this.#logger.warn(
        "fieldd.publish.folder_left",
        "A dropped version's folder could not be removed",
        {
          artifactId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** Ask the files worker to free what removed versions left (module header). Never throws: a refusal is logged, and
   * a collection the worker is still at when its budget ends holds the queue until it is done. A vault whose drive
   * is away collects nothing and says nothing. */
  async #collect(): Promise<void> {
    const storage = this.#opts.storage;
    if (!storage?.repository) return;
    try {
      storage.check();
    } catch {
      return;
    }
    try {
      this.#assertRegistryCurrent();
      const freed = await this.#opts.files.collect({
        repository: storage.repository,
        root: this.#root,
        recorded: [...this.#apps.values()].flatMap((app) =>
          app.versions.map((version) => ({
            artifactId: app.artifactId,
            digest: version.digest,
            staticIndexSha256: version.staticIndexSha256 ?? "",
          })),
        ),
      });
      this.#collected(freed);
    } catch (error) {
      if (!(error instanceof FilesHostUnanswered)) {
        this.#collectRefused(error);
        return;
      }
      this.#logger.warn(
        "fieldd.publish.collect_running",
        "What removed versions left is still being freed",
        { error: error.message },
      );
      this.#storeFree = error.late.then((answer) => {
        if (answer.ok) this.#collected(answer.value as CollectReleasesValue);
        else if (answer.error instanceof FilesHostUnavailable)
          // it exited, or was ended as stuck: what it had freed by then is not known
          this.#logger.warn(
            "fieldd.publish.collect_cut",
            "The files worker went before it answered a collection",
            { error: answer.error.message },
          );
        else this.#collectRefused(answer.error);
      });
    }
  }

  #collected(freed: CollectReleasesValue): void {
    const changed = freed.removed + freed.unfinished + freed.hints > 0;
    this.#logger[changed ? "info" : "debug"](
      "fieldd.publish.collected",
      "What removed versions left was freed",
      { ...freed },
    );
  }

  #collectRefused(error: unknown): void {
    this.#logger.warn(
      "fieldd.publish.collect_refused",
      "What removed versions left was not freed",
      {
        error: error instanceof Error ? error.message : String(error),
      },
    );
  }

  #sweepStaging(): void {
    this.#opts.storage?.check();
    let apps: string[];
    try {
      apps = readdirSync(this.#root);
    } catch {
      return;
    }
    for (const app of apps) {
      let names: string[];
      try {
        if (!lstatSync(join(this.#root, app)).isDirectory()) continue;
        names = readdirSync(join(this.#root, app));
      } catch {
        continue;
      }
      for (const name of names)
        if (name.startsWith(".staging-"))
          rmSync(join(this.#root, app, name), { recursive: true, force: true });
    }
  }

  #managedRegistry(): Buffer | undefined {
    try {
      const stat = lstatSync(this.#registryPath);
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        realpathSync(this.#registryPath) !== this.#registryPath ||
        stat.size > 128 * 1024 * 1024
      )
        throw new Error("Invalid managed publication registry");
      const stamp = controlStamp(this.#registryPath);
      const bytes = readFileSync(this.#registryPath);
      if (controlStamp(this.#registryPath) !== stamp)
        throw new Error("Publication registry changed during read");
      return bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  // The profile lease serializes writers. Detect a restore, deletion or an
  // external edit while this process was staging or awaiting route changes.
  #assertRegistryCurrent(): void {
    if (!this.#opts.storage) return;
    const saved = this.#managedRegistry();
    const observed = saved && createHash("sha256").update(saved).digest("hex");
    if (this.#registryDigest !== observed)
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "The publication registry changed. Reopen VibeField before making changes.",
        false,
      );
  }

  #load(): void {
    let raw: unknown;
    try {
      if (this.#opts.storage) {
        const saved = this.#managedRegistry();
        if (!saved) {
          if (readdirSync(this.#root).length)
            throw new Error("Missing managed publication registry");
          return;
        }
        this.#registryStamp = controlStamp(this.#registryPath);
        this.#registryDigest = createHash("sha256").update(saved).digest("hex");
        raw = JSON.parse(saved.toString("utf8"));
      } else raw = JSON.parse(readFileSync(this.#registryPath, "utf8"));
    } catch (error) {
      if (this.#opts.storage) throw new Error("Cannot read managed publication registry");
      if ((error as { code?: unknown } | null)?.code === "ENOENT") return;
      this.#quarantine();
      return;
    }
    if (this.#opts.storage) {
      const records = managedPublicationRecords(
        parseVaultRegistry(raw),
        Boolean(this.#opts.storage.repository),
      );
      for (const app of records.apps) this.#apps.set(app.artifactId, app);
      for (const link of records.links) this.#links.set(link.artifactId, link);
      this.#shares = records.shares;
      return;
    }
    const read = PublishedAppsRegistry.safeParse(raw);
    if (!read.success) {
      this.#quarantine();
      return;
    }
    let dropped = 0;
    for (const entry of read.data.apps) {
      const app = PublishedAppRecord.safeParse(entry);
      if (app.success && app.data.versions.some((v) => v.version === app.data.current))
        this.#apps.set(app.data.artifactId, app.data);
      else dropped += 1;
    }
    for (const entry of read.data.shares) {
      const share = ShareRecord.safeParse(entry);
      if (share.success) this.#shares.push(share.data);
      else dropped += 1;
    }
    for (const entry of read.data.links) {
      const page = PublishedLinkPage.safeParse(entry);
      if (page.success && !this.#apps.has(page.data.artifactId))
        this.#links.set(page.data.artifactId, page.data);
      else dropped += 1;
    }
    if (dropped > 0)
      this.#logger.warn(
        "fieldd.publish.records_dropped",
        "Records the published apps' file could not read",
        {
          dropped,
        },
      );
  }

  #quarantine(): void {
    const aside = `${this.#registryPath}.unreadable-${this.#now()}`;
    try {
      renameSync(this.#registryPath, aside);
    } catch {
      // nothing to move aside
    }
    this.#logger.warn(
      "fieldd.publish.registry_unreadable",
      "The published apps' file was unreadable and moved aside",
    );
  }

  /** Publish the new snapshot to readers only after its atomic write succeeds. */
  #commit({
    apps = this.#apps,
    links = this.#links,
    shares = this.#shares,
  }: {
    apps?: Map<string, PublishedAppRecord>;
    links?: Map<string, PublishedLinkPage>;
    shares?: ShareRecord[];
  }): void {
    const body = `${JSON.stringify({
      v: 1,
      apps: [...apps.values()],
      shares,
      links: [...links.values()],
    })}\n`;
    if (this.#opts.storage && Buffer.byteLength(body) > 128 * 1024 * 1024)
      throw new RpcCallError("PRECONDITION_FAILED", "The publication registry is full", false);
    const activate =
      shares !== this.#shares ? this.publicGrants?.stage(this.#shares, shares) : undefined;
    this.#assertRegistryCurrent();
    (this.#opts.writeFile ?? atomicWrite)(this.#registryPath, body);
    if (this.#opts.storage) {
      this.#registryDigest = createHash("sha256").update(body).digest("hex");
      this.#registryStamp = controlStamp(this.#registryPath);
    }
    this.#apps = apps;
    this.#links = links;
    this.#shares = shares;
    activate?.();
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#shut) return Promise.reject(this.#unreadable());
    const run = this.#chain.then(() => this.#storeFree).then(operation);
    this.#chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

/** PB-8 — whether a share names this published thing: an app by its artifact id, a page by its target id. */
function sharesThing(share: ShareRecord, artifactId: string): boolean {
  if (share.target.kind === "app") return share.target.artifactId === artifactId;
  return share.target.appId === publishedPageId(artifactId);
}

/** PB-8 — a single file's page name: its file name without `.html`. */
function fileTitle(file: string): string {
  const name = basename(file).replace(/\.html?$/i, "");
  return (name === "" ? "Page" : name).slice(0, 128);
}

/** PB-8 — a URL page's name when none is given: its host. */
function linkTitle(url: string): string {
  try {
    return new URL(url).hostname.slice(0, 128) || "Page";
  } catch {
    return "Page";
  }
}

function folderName(folder: string): string {
  const parts = folder.split("/").filter((part) => part.length > 0);
  const last = parts.at(-1) ?? "App";
  const generic = new Set(["dist", "build", "out", "public", "www", "site", "_site"]);
  const name = generic.has(last.toLowerCase()) && parts.length > 1 ? (parts.at(-2) ?? last) : last;
  return name.slice(0, 128);
}

/** Written whole beside the file, fsynced, then renamed over it: the file is whole or the old one stands. */
function atomicWrite(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}${ATOMIC_SUFFIX}`;
  writeFileSync(tmp, body, { mode: 0o600 });
  const handle = openSync(tmp, "r+");
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
  durableRenameSync(tmp, path);
}
