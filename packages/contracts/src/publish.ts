import { z } from "zod";
import { AgentProviderId } from "./agent-provider";
import { AppTarget } from "./app-target";
import {
  ARTIFACT_LIMITS,
  ArtifactId,
  ArtifactTitle,
  Blake3Hex,
  MadeAppHostedUrl,
  MadeAppId,
  PublishedIconWord,
  PublishedKind,
  PublishedSessionId,
} from "./artifacts";
import { DealtIcon } from "./dealt-icons";
import { VibefieldAppManifest } from "./made-app-network";
import { APP_PUBLISH, PUBLIC_SHARE } from "./registries";

// ── PB-1 Publish and PB-2 Share (track PB, `Publish and Share`; ruled by James 2026-11-26 and 2026-12-03: PB-D2 (a) a
// built folder kept as a version, PB-D3 (a) an agent publishes and never shares, PB-D5 (a) one public door per Mac with
// apps under paths, PB-D6 (a) a visitor gets just the app, PB-D7 (b) a link lives until you stop it, PB-D8 (a) you
// share from the Mac and the phone; The App Window's AW-D4 (a): the first Share asks nothing more) ──
//
// A PUBLISHED APP is an AH artifact (`ArtifactId`, its title, its port for life, its login gate, its row on
// `artifact.subscribe`) whose source is a VERSION VibeField keeps: the agent's built folder, copied once by the files
// worker into `LAYOUT.ARTIFACT_PUBLISHED_DIR/<artifactId>/<versionDigest>/` and never changed. So the app opens after
// its project folder is gone. The manifest's `id` is the artifact's id.
//
// A SHARE opens one app or one page to anyone holding its link, through the Mac's ONE public door (a Funnel serve),
// at a secret path of its own. It is a person's press, never an agent's: no tool shares, and no tool argument does.
//
// Everything here is TS-only: fieldd, the window and the phone read it, and the floor's half is mgmt.ts' MESH_PUBLIC.
// Every reader is tolerant: an answer this build cannot read loses that field, never the row.
//
// PB-8 (2026-12-04; the person's ruling 1b: "these two are two different things") — an APP and a PAGE are two kinds,
// DECLARED when published and written on the record and its row (`PublishedKind`). Both are published by this one
// machine: an app from a built folder (`app_publish`), a page from one HTML file, a built folder or a URL
// (`page_publish`). A page VibeField keeps is served as an app is; a URL page is kept as its URL alone and served by
// nothing. A page is never dealt an icon, never carries the data route and is never installed as an app.

/** The file fieldd keeps a desktop's published apps and shares in: its own, beside AH's intent file, never replicated
 * and never answered whole by a door. */
export const PUBLISHED_APP_REGISTRY_FILE = "field.published-apps.v1.json";

/** One published version's number: 1, 2, 3… in publishing order, never reused within an app. */
export const AppVersionNumber = z.number().int().positive().safe();
export type AppVersionNumber = z.infer<typeof AppVersionNumber>;

/** Who published a version. */
export const PUBLISHERS = ["agent", "person"] as const;
export const Publisher = z.enum(PUBLISHERS);
export type Publisher = z.infer<typeof Publisher>;

/** One kept version of a published app, as a door answers it.
 *  - digest: blake3 over the version's files (each file's path, size and blake3, in path order): what names its
 *    folder. Publishing the same bytes again finds the same digest and adds no version.
 *  - files, bytes: what it holds.
 *  - publishedAt: epoch ms, this desktop's clock. by: an agent or the person. */
export const AppVersion = z
  .object({
    version: AppVersionNumber,
    digest: Blake3Hex,
    staticIndexSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    files: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    publishedAt: z.number().int().nonnegative(),
    by: Publisher,
    /** PB-8b (2026-12-04) — the agent that published this version, as puppeteer names it (`AgentProviderId`): the
     * calling run's at the publish. Absent: a person published it, or it was kept before PB-8b. */
    provider: AgentProviderId.optional().catch(undefined),
    /** PB-3 — this version's vibefield.app.json declares the app's data (a room or a collection): while it is on show,
     * the app's private serve carries `/.vibefield/v1`. */
    data: z.literal(true).optional().catch(undefined),
  })
  .passthrough();
export type AppVersion = z.infer<typeof AppVersion>;

const DeviceParam = z.string().min(1).max(256);

/** `artifact.versions`: a published app's versions. `device` routes it to the app's desktop (`federate`). */
export const ArtifactVersionsParams = z
  .object({ artifactId: ArtifactId, device: DeviceParam.optional() })
  .passthrough();
export type ArtifactVersionsParams = z.infer<typeof ArtifactVersionsParams>;

/** What `artifact.versions` answers: the version on show, and every kept version, newest first, at most
 * APP_PUBLISH.VERSIONS_KEPT. A version this build cannot read is left out, never the list. An app that is not a
 * published one answers NOT_FOUND. */
export const ArtifactVersionsResult = z
  .object({
    artifactId: ArtifactId,
    current: AppVersionNumber,
    versions: z
      .array(z.unknown())
      .max(APP_PUBLISH.VERSIONS_KEPT)
      .transform((rows) =>
        rows.flatMap((row) => {
          const read = AppVersion.safeParse(row);
          return read.success ? [read.data] : [];
        }),
      ),
  })
  .passthrough();
export type ArtifactVersionsResult = z.infer<typeof ArtifactVersionsResult>;

/** `artifact.version.show`: make a kept version the one on show (the app answers its `ArtifactStatus`). Its address,
 * its data and its share stay; a share serves the new version at once. */
export const ArtifactVersionShowParams = z
  .object({ artifactId: ArtifactId, version: AppVersionNumber })
  .passthrough();
export type ArtifactVersionShowParams = z.infer<typeof ArtifactVersionShowParams>;

/** `artifact.version.drop`: remove a kept version and its folder. The version on show is refused
 * (PRECONDITION_FAILED, `details.problem: "current"`): show another first. */
export const ArtifactVersionDropParams = z
  .object({ artifactId: ArtifactId, version: AppVersionNumber })
  .passthrough();
export type ArtifactVersionDropParams = z.infer<typeof ArtifactVersionDropParams>;

export const ArtifactVersionDropResult = z.object({ dropped: z.boolean() }).passthrough();
export type ArtifactVersionDropResult = z.infer<typeof ArtifactVersionDropResult>;

/** `artifact.version.dropOlder` (2026-12-19): Settings → Storage's act on ONE app or page. Every kept version of it
 * published more than APP_PUBLISH.OLD_VERSION_DAYS days ago goes, with its folder, in one step. The version on show
 * and the newest version always stay, however old. A desktop caller's alone (`settings.manage`). An app this desktop
 * does not publish answers NOT_FOUND. */
export const ArtifactVersionDropOlderParams = z.object({ artifactId: ArtifactId }).passthrough();
export type ArtifactVersionDropOlderParams = z.infer<typeof ArtifactVersionDropOlderParams>;

/** How many versions went: 0 when none was old enough. Never a size: Storage measures again (`storage.detail`). */
export const ArtifactVersionDropOlderResult = z
  .object({ dropped: z.number().int().nonnegative().max(APP_PUBLISH.VERSIONS_KEPT) })
  .passthrough();
export type ArtifactVersionDropOlderResult = z.infer<typeof ArtifactVersionDropOlderResult>;

// ── the private registry (fieldd's alone: never replicated, never answered whole) ──

/** PB-1 (2026-12-04; AP-D5 (a), AP-D7 (a)) — the agent session that published an app, as History names it: its id and
 * its root when it was delegated (`ArtifactPublishedFacts.sessionId`, `rootSessionId`, which its row carries). */
export const PublishedAppSession = z
  .object({
    sessionId: PublishedSessionId,
    rootSessionId: PublishedSessionId.optional().catch(undefined),
  })
  .passthrough();
export type PublishedAppSession = z.infer<typeof PublishedAppSession>;

/** One published app as its desktop keeps it: who published it first (an agent under which Agent Profiles, or the
 * person), its versions, the one on show, the next number, and what its manifest said that its serve needs (the
 * fallback and the network hosts, read again by `madeAppPolicyFromManifest` at use). An agent may change it only when
 * `origin.by` is `agent` and its profiles meet the caller's (or both name none).
 *  - session: PB-1 — the agent session that last published it: set by an agent's publish whose session History has
 *    read, moved by a later one from another session, left as it was by a person's. A record written before it, or
 *    one whose session cannot be read, names none. */
export const PublishedAppRecord = z
  .object({
    artifactId: ArtifactId,
    title: ArtifactTitle,
    /** PB-8 — what it is, as its first publish declared it; never changed by a later one. Absent: an app (a record
     * written before Line 2). */
    kind: PublishedKind.optional().catch(undefined),
    /** PB-8 — an app's icon word, as its last publish that named one gave it. A page has none. */
    iconWord: PublishedIconWord.optional().catch(undefined),
    origin: z
      .object({
        by: Publisher,
        profiles: z.array(z.string().min(1).max(128)).max(ARTIFACT_LIMITS.ORIGIN_PROFILES),
      })
      .passthrough(),
    session: PublishedAppSession.optional().catch(undefined),
    current: AppVersionNumber,
    next: AppVersionNumber,
    versions: z.array(AppVersion).min(1).max(APP_PUBLISH.VERSIONS_KEPT),
    fallback: z.literal("/index.html").optional(),
    network: z.array(z.string().min(1).max(253)).max(ARTIFACT_LIMITS.PUBLISHED_NETWORK_HOSTS),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })
  .passthrough();
export type PublishedAppRecord = z.infer<typeof PublishedAppRecord>;

/** One open share as its desktop keeps it: what, under which key, since when. The key is the secret (PB-L6): it is
 * in this file and in the public door's route, and in no log, audit record or other file. */
export const ShareRecord = z
  .object({
    target: z.lazy(() => ShareTarget),
    key: z.string().regex(new RegExp(`^[a-z2-7]{${PUBLIC_SHARE.KEY_CHARS}}$`)),
    openedAt: z.number().int().nonnegative(),
  })
  .passthrough();
export type ShareRecord = z.infer<typeof ShareRecord>;

/** PB-8 (2026-12-04) — a URL PAGE as its desktop keeps it: the page's own https address and nothing kept of it. Its
 * artifact id is in the same space as the published apps' (one cap, ARTIFACT_LIMITS.LOCAL_OBJECTS, for both lists);
 * `version` counts its publishes (`page_update` replaces the URL and adds one). Who may change it is `origin`'s rule, as
 * for an app. */
export const PublishedLinkPage = z
  .object({
    artifactId: ArtifactId,
    title: ArtifactTitle,
    url: MadeAppHostedUrl,
    version: AppVersionNumber,
    /** who published the URL on show */
    by: Publisher,
    /** PB-8b — the agent that published the URL on show (`AppVersion.provider`'s rule) */
    provider: AgentProviderId.optional().catch(undefined),
    origin: z
      .object({
        by: Publisher,
        profiles: z.array(z.string().min(1).max(128)).max(ARTIFACT_LIMITS.ORIGIN_PROFILES),
      })
      .passthrough(),
    session: PublishedAppSession.optional().catch(undefined),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })
  .passthrough();
export type PublishedLinkPage = z.infer<typeof PublishedLinkPage>;

/** `PUBLISHED_APP_REGISTRY_FILE`: a reader drops a record it cannot read and keeps the rest. PB-8: `links` holds the
 * URL pages (`PublishedLinkPage`); a file without it holds none. */
export const PublishedAppsRegistry = z
  .object({
    v: z.literal(1),
    apps: z.array(z.unknown()).max(ARTIFACT_LIMITS.LOCAL_OBJECTS),
    shares: z.array(z.unknown()).max(PUBLIC_SHARE.SHARES).default([]),
    links: z.array(z.unknown()).max(ARTIFACT_LIMITS.LOCAL_OBJECTS).default([]),
  })
  .passthrough();
export type PublishedAppsRegistry = z.infer<typeof PublishedAppsRegistry>;

// ── the manifest, as publish reads it ──

/** `vibefield.app.json` as publish reads it, at the BUILT folder's root (DR-D3 (a)): today's tolerant reader
 * (`VibefieldAppManifest`, which reads `network`) and three more fields, each read tolerantly and stripped, never
 * refusing the manifest:
 *  - id: the app this folder is a version of, the `artifactId` an earlier publish answered (the agent writes it back;
 *    VibeField never writes into a project). One this desktop does not hold is ignored, and a new app is minted.
 *  - name: the app's name on the shelf, an `ArtifactTitle`.
 *  - fallback: `"/index.html"` serves the page for any path that is not a file (a client-side router). Absent: a
 *    missing file is a 404.
 * Every other field is the app's and passes through. */
export const PublishManifest = VibefieldAppManifest.extend({
  id: ArtifactId.optional().catch(undefined),
  name: ArtifactTitle.optional().catch(undefined),
  fallback: z.literal("/index.html").optional().catch(undefined),
});
export type PublishManifest = z.infer<typeof PublishManifest>;

/** Reads a manifest's raw JSON as publish does: anything that is not an object is an empty manifest. */
export function readPublishManifest(raw: unknown): PublishManifest {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const read = PublishManifest.safeParse(raw);
  return read.success ? read.data : {};
}

/** Why a folder cannot be published as it is (`APP_PUBLISH.PROBLEM_*`): each names what to change. */
export const PUBLISH_PROBLEMS = [
  APP_PUBLISH.PROBLEM_NO_FOLDER,
  APP_PUBLISH.PROBLEM_NO_INDEX,
  APP_PUBLISH.PROBLEM_LINK,
  APP_PUBLISH.PROBLEM_ABSOLUTE_URL,
  APP_PUBLISH.PROBLEM_TOO_MANY_FILES,
  APP_PUBLISH.PROBLEM_TOO_LARGE,
  APP_PUBLISH.PROBLEM_FILE_TOO_LARGE,
  APP_PUBLISH.PROBLEM_TOO_DEEP,
  APP_PUBLISH.PROBLEM_LONG_PATH,
  APP_PUBLISH.PROBLEM_NAME,
  APP_PUBLISH.PROBLEM_UNREADABLE,
  APP_PUBLISH.PROBLEM_NO_FILE,
] as const;
export type PublishProblemKind = (typeof PUBLISH_PROBLEMS)[number];

/** One problem with a folder: what, where (`file` relative to the folder, `line` 1-based), and for an absolute URL the
 * URL as written. A reader takes a problem it does not know by its words alone. */
export const PublishProblem = z
  .object({
    problem: z.string().min(1).max(64),
    file: z.string().max(APP_PUBLISH.PATH_BYTES).optional(),
    line: z.number().int().positive().optional(),
    url: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
  })
  .passthrough();
export type PublishProblem = z.infer<typeof PublishProblem>;

// ── the agents' five tools (MT-2's names; the artifacts room) ──

/** A built folder on this desktop: an absolute path. */
const BuiltFolder = z
  .string()
  .min(1)
  .max(ARTIFACT_LIMITS.PATH_CHARS)
  .refine((path) => path.startsWith("/"), "an absolute path");

export const ArtifactsListInput = z.object({}).passthrough();
export type ArtifactsListInput = z.infer<typeof ArtifactsListInput>;

/** One published app as an agent is listed it. `yours`: you may update or unpublish it (an agent changes only apps an
 * agent published under an Agent Profile it holds). `public`: the person shared it. */
export const ArtifactsListApp = z
  .object({
    id: ArtifactId,
    name: ArtifactTitle,
    version: AppVersionNumber,
    versions: z.number().int().positive(),
    state: z.string().min(1).max(32),
    url: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    yours: z.boolean(),
    public: z.literal(true).optional(),
    /** PB-8 — an app or a page; absent: an app */
    kind: PublishedKind.optional(),
    /** PB-8 — a URL page's own address (its `state` is `link`) */
    link: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
  })
  .passthrough();
export type ArtifactsListApp = z.infer<typeof ArtifactsListApp>;

export const ArtifactsListOutput = z
  .object({ apps: z.array(ArtifactsListApp).max(ARTIFACT_LIMITS.LOCAL_OBJECTS) })
  .passthrough();
export type ArtifactsListOutput = z.infer<typeof ArtifactsListOutput>;

/** PB-3 — what the publish tools tell an agent of the app's data, so it learns `vf.*` where it publishes:
 *  - declares: the folder's vibefield.app.json declares the app's data (a room in `uses`, or a collection in `rules`);
 *    a published version that does serves `/.vibefield/v1` at the app's own address.
 *  - collections: the collections it declares, as the data door will read them.
 *  - stripped: what the tolerant reader dropped from its declaration, and why.
 *  - guide: how to use it (the app API's briefing, as Markdown): on every preview, and on a publish whose folder
 *    declares nothing yet. */
export const PublishAppData = z
  .object({
    declares: z.boolean(),
    collections: z.array(z.string().max(64)).max(32),
    stripped: z.array(z.string().max(200)).max(APP_PUBLISH.PROBLEMS).optional(),
    guide: z.string().max(16_384).optional(),
  })
  .passthrough();
export type PublishAppData = z.infer<typeof PublishAppData>;

export const ArtifactPreviewInput = z.object({ folder: BuiltFolder }).passthrough();
export type ArtifactPreviewInput = z.infer<typeof ArtifactPreviewInput>;

/** What `artifact_preview` answers: the checks publish would make, and nothing kept or served. `ready` is true when
 * publish would take the folder as it is. `unscanned` names files too large to read for URLs. */
export const ArtifactPreviewOutput = z
  .object({
    ready: z.boolean(),
    name: ArtifactTitle,
    id: ArtifactId.optional(),
    files: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    problems: z.array(PublishProblem).max(APP_PUBLISH.PROBLEMS),
    unscanned: z.array(z.string().max(APP_PUBLISH.PATH_BYTES)).max(APP_PUBLISH.PROBLEMS).optional(),
    /** entries whose name begins with `.` (but `.well-known`): never read and never kept */
    skipped: z.number().int().nonnegative().optional(),
    /** PB-3 — the app's data, as the folder declares it, with the guide */
    appData: PublishAppData.optional(),
  })
  .passthrough();
export type ArtifactPreviewOutput = z.infer<typeof ArtifactPreviewOutput>;

/** PB-8 — an app's icon word as an agent gives it: any short text, read by the deal's rule (`appIconWord`, dealt-icons.ts): trimmed,
 * lower-cased, ASCII letters, digits, hyphens and inner spaces, at most 40. Anything else is no word, never a refusal. */
const IconWordInput = z.string().max(256);

export const ArtifactPublishInput = z
  .object({ folder: BuiltFolder, name: ArtifactTitle.optional(), icon: IconWordInput.optional() })
  .passthrough();
export type ArtifactPublishInput = z.infer<typeof ArtifactPublishInput>;

export const ArtifactUpdateInput = z
  .object({ id: ArtifactId, folder: BuiltFolder, icon: IconWordInput.optional() })
  .passthrough();
export type ArtifactUpdateInput = z.infer<typeof ArtifactUpdateInput>;

/** What `app_publish` and `app_update` answer.
 *  - id: the app's id, which the agent writes into the folder's `vibefield.app.json` as `id` so its next publish adds
 *    a version to the same app.
 *  - version: the version on show; `unchanged: true` when the folder held the same bytes as a kept version, which is
 *    shown again and no version is added.
 *  - left (2026-12-19): the kept version this publish removed, because the app keeps its newest
 *    APP_PUBLISH.VERSIONS_KEPT. Absent when none was removed. It names the version and nothing of its size.
 *  - state: the serve's, as `ArtifactStatus.status` says it (`starting` until its listener reports).
 *  - url: the app's own address on the person's devices, once its listener has reported it. */
export const ArtifactPublishOutput = z
  .object({
    id: ArtifactId,
    name: ArtifactTitle,
    version: AppVersionNumber,
    left: AppVersionNumber.optional(),
    state: z.string().min(1).max(32),
    url: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    unchanged: z.literal(true).optional(),
    /** entries whose name begins with `.` (but `.well-known`): never read and never kept */
    skipped: z.number().int().nonnegative().optional(),
    /** PB-3 — the app's data, as the published version declares it (the guide only while it declares nothing) */
    appData: PublishAppData.optional(),
    /** PB-8 — the app's icon, dealt at this publish (its pattern, palette and glyph): absent when the deal refused */
    icon: DealtIcon.optional(),
  })
  .passthrough();
export type ArtifactPublishOutput = z.infer<typeof ArtifactPublishOutput>;

// ── PB-8: the page's two tools (the artifacts room, beside the app's) ──

/** One HTML file on this desktop: an absolute path ending `.html` or `.htm`. */
const HtmlFile = z
  .string()
  .min(1)
  .max(ARTIFACT_LIMITS.PATH_CHARS)
  .refine(
    (path) => path.startsWith("/") && /\.html?$/i.test(path),
    "an absolute path to an .html file",
  );

/** What a page is published from: EXACTLY ONE of a built folder (index.html at its root), one HTML file, or a URL
 * (https). A file or a folder is kept and served by VibeField; a URL is kept as a URL page. */
const PageSourceFields = {
  folder: BuiltFolder.optional(),
  file: HtmlFile.optional(),
  url: MadeAppHostedUrl.optional(),
} as const;
const oneSource = (input: { folder?: unknown; file?: unknown; url?: unknown }): boolean =>
  [input.folder, input.file, input.url].filter((one) => one !== undefined).length === 1;
const ONE_SOURCE = "give exactly one of folder, file or url";

export const PagePublishInput = z
  .object({ ...PageSourceFields, name: ArtifactTitle.optional() })
  .passthrough()
  .refine(oneSource, ONE_SOURCE);
export type PagePublishInput = z.infer<typeof PagePublishInput>;

export const PageUpdateInput = z
  .object({ id: ArtifactId, ...PageSourceFields })
  .passthrough()
  .refine(oneSource, ONE_SOURCE);
export type PageUpdateInput = z.infer<typeof PageUpdateInput>;

/** Where a published page's content is: kept and served by VibeField (`file`, from a file or a folder), or a URL
 * page (`url`). */
export const PAGE_SOURCES = ["file", "url"] as const;
export const PageSource = z.enum(PAGE_SOURCES);
export type PageSource = z.infer<typeof PageSource>;

/** What `page_publish` and `page_update` answer.
 *  - id: the page's id, which `page_update` names (a page has no manifest to write it into).
 *  - pageId: its target id, what its star, Recent and Share name (`AppTarget` `{kind: "page", appId: pageId}`).
 *  - version: the version on show (each update one more); `unchanged: true` when the file, folder or URL was the same
 *    as the one on show, and nothing was added.
 *  - left (2026-12-19): the kept version this publish removed, as an app's answer says it; a URL page keeps none.
 *  - state: a served page's serve state (`starting` until its listener reports); `link` for a URL page.
 *  - url: a served page's own address, once reported. link: a URL page's address. */
export const PagePublishOutput = z
  .object({
    id: ArtifactId,
    pageId: MadeAppId,
    name: ArtifactTitle,
    kind: z.literal("page"),
    source: PageSource,
    version: AppVersionNumber,
    left: AppVersionNumber.optional(),
    state: z.string().min(1).max(32),
    url: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    link: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    unchanged: z.literal(true).optional(),
    skipped: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type PagePublishOutput = z.infer<typeof PagePublishOutput>;

export const ArtifactUnpublishInput = z.object({ id: ArtifactId }).passthrough();
export type ArtifactUnpublishInput = z.infer<typeof ArtifactUnpublishInput>;

export const ArtifactUnpublishOutput = z.object({ removed: z.boolean() }).passthrough();
export type ArtifactUnpublishOutput = z.infer<typeof ArtifactUnpublishOutput>;

// ── PB-2 Share ──

/** What a share opens: an `AppTarget`. A page shares only when VibeField holds its file; a page that lives only as a
 * link elsewhere has no door of ours. Kept as an alias, the name PB-2 first drew. */
export const ShareTarget = AppTarget;
export type ShareTarget = AppTarget;

/** `artifact.share.open`, `.close` and `.state`. `device` routes the call to the desktop that holds the app
 * (`federate`); absent, it is this desktop's. Open asks nothing more (AW-D4 (a)) and has no closing time (PB-D7 (b)). */
export const ShareParams = z
  .object({ target: ShareTarget, device: DeviceParam.optional() })
  .passthrough();
export type ShareParams = z.infer<typeof ShareParams>;

/** A share's honest states (DESIGN.md §9 "Share's words" says each):
 *  - off: not shared.
 *  - opening: the route is up and the public name may not answer yet: the first reach of a new name takes about
 *    40 s (PUBLIC_SHARE.OPENING_MS).
 *  - on: shared; `link` opens it.
 *  - stopped: the person stopped it (close's answer); the link opens nothing.
 *  - needs-https: HTTPS certificates are off for the tailnet.
 *  - needs-approval: the tailnet has not allowed this Mac to share; `enableUrl` is Tailscale's own page for it, when
 *    its control server gives one.
 *  - unavailable: it cannot open now; `reason` says why (PUBLIC_SHARE.REASON_*), and `text` carries control's words.
 *  - asleep: never said by the Mac itself. A reader (the phone, another desktop) composes it for a share whose Mac
 *    does not answer.
 * A reader takes a state it does not know as `unavailable`. */
export const SHARE_STATES = [
  "off",
  "opening",
  "on",
  "stopped",
  "needs-https",
  "needs-approval",
  "unavailable",
  "asleep",
] as const;
export type ShareState = (typeof SHARE_STATES)[number];

export const SHARE_UNAVAILABLE_REASONS = [
  PUBLIC_SHARE.REASON_NOT_LINKED,
  PUBLIC_SHARE.REASON_NO_MESH,
  PUBLIC_SHARE.REASON_NOT_SUPPORTED,
  PUBLIC_SHARE.REASON_CONTROL,
  PUBLIC_SHARE.REASON_NO_FILE,
  PUBLIC_SHARE.REASON_INACTIVE_LINK,
  PUBLIC_SHARE.REASON_STOP_PENDING,
  PUBLIC_SHARE.REASON_FAILED,
] as const;
export type ShareUnavailableReason = (typeof SHARE_UNAVAILABLE_REASONS)[number];

/** A shared link: `https://<the Mac's MagicDNS name>/s/<key>/`, printable ASCII, no credentials, query or fragment.
 * The text a card shows and copies, and what its code encodes. */
export const PublicShareLink = z
  .string()
  .max(ARTIFACT_LIMITS.URL_CHARS)
  .refine(isPublicShareLink, "a public share link");
export type PublicShareLink = z.infer<typeof PublicShareLink>;

const LINK_PATTERN = new RegExp(
  `^https:\\/\\/([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)\\/s\\/([a-z2-7]{${PUBLIC_SHARE.KEY_CHARS}})\\/$`,
);

function isPublicShareLink(raw: string): boolean {
  const match = LINK_PATTERN.exec(raw);
  return match !== null && (match[1]?.includes(".") ?? false);
}

/** Compose a share's link from the Mac's MagicDNS name and the share's key: the one spelling. */
export function publicShareLink(host: string, key: string): string | undefined {
  const link = `https://${host}${PUBLIC_SHARE.PATH_PREFIX}${key}/`;
  return isPublicShareLink(link) ? link : undefined;
}

/** One share as a door answers it. `link` and `code` come from the daemon (the window and the phone DRAW the code
 * from `code` and never compose either); today `code` is the link itself. */
export const ShareView = z
  .object({
    target: ShareTarget,
    state: z.enum(SHARE_STATES).catch("unavailable"),
    link: PublicShareLink.optional().catch(undefined),
    code: PublicShareLink.optional().catch(undefined),
    enableUrl: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional().catch(undefined),
    reason: z.string().max(64).optional().catch(undefined),
    text: z.string().max(ARTIFACT_LIMITS.ERROR_CHARS).optional().catch(undefined),
    since: z.number().int().nonnegative().optional().catch(undefined),
    device: z.string().min(1).max(256).optional().catch(undefined),
  })
  .passthrough();
export type ShareView = z.infer<typeof ShareView>;

/** The public door's own state: `closed` (no share open, and no door), `opening` (its first reach), `open`, or why it
 * cannot open (`needs-https`, `needs-approval` with `enableUrl`, `unavailable` with `reason`). */
export const PUBLIC_DOOR_STATES = [
  "closed",
  "opening",
  "open",
  "needs-https",
  "needs-approval",
  "unavailable",
] as const;
export type PublicDoorState = (typeof PUBLIC_DOOR_STATES)[number];

export const PublicDoorView = z
  .object({
    state: z.enum(PUBLIC_DOOR_STATES).catch("unavailable"),
    enableUrl: z.string().max(ARTIFACT_LIMITS.URL_CHARS).optional().catch(undefined),
    reason: z.string().max(64).optional().catch(undefined),
    text: z.string().max(ARTIFACT_LIMITS.ERROR_CHARS).optional().catch(undefined),
    shares: z.number().int().nonnegative(),
  })
  .passthrough();
export type PublicDoorView = z.infer<typeof PublicDoorView>;

/** `artifact.share.subscribe`'s value, whole each time: this desktop's door and its shares. */
export const ShareBoard = z
  .object({
    door: PublicDoorView,
    shares: z
      .array(z.unknown())
      .max(PUBLIC_SHARE.SHARES)
      .transform((rows) =>
        rows.flatMap((row) => {
          const read = ShareView.safeParse(row);
          return read.success ? [read.data] : [];
        }),
      ),
  })
  .passthrough();
export type ShareBoard = z.infer<typeof ShareBoard>;

// ── the one question PB-3's data calls ask: did this request come through the public door? ──

/** The header the serve engine sets (truffle 0.7.31) on every request that came through a public serve
 * (`Tailscale-Funnel-Request: ?1`), having stripped every `Tailscale-*` header a caller sent; and the login it stamps
 * on a request through a tailnet serve. Lowercase, as Node spells received headers. */
export const DOOR_HEADERS = {
  FUNNEL: "tailscale-funnel-request",
  FUNNEL_VALUE: "?1",
  LOGIN: "tailscale-user-login",
} as const;

/** A request as `cameThroughPublicDoor` reads it: the door its route names, when the reader has one (the data door's
 * route secret carries `p` or `g`), its headers (Node's `IncomingHttpHeaders` fits) and, when known, the path it was
 * served at before any prefix was stripped. */
export interface DoorRequest {
  readonly routeDoor?: "private" | "public";
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly path?: string;
}

/** THE one answer to "did this request come through the public door" (PB-L5, PB-D6 (a)), the data door's
 * (`app-data-door.ts`, its default `AppDataPublicDoor`) and any later reader's. True when the route says public, when
 * the engine's public mark is present (whatever its value), or when the path is under PUBLIC_SHARE.PATH_PREFIX. Each
 * of these only NARROWS a call to a guest; none widens one.
 *
 * It does NOT read the login. A call through the private door with no login, an empty one or two, is not a guest: it
 * is NOBODY, refused by the data service (`REFUSED no-login`), never the owner. *Corrected 2026-12-04 (PB-3's wiring,
 * the lead's ask 4): this function read a missing login as the public door, which would have made such a call a guest;
 * the data door had not wired it for that reason. The two now say the same.* The authority stays the route a request
 * arrived on, whose secret only the serve's config holds (PB-L18). */
export function cameThroughPublicDoor(request: DoorRequest): boolean {
  if (request.routeDoor === "public") return true;
  if (request.headers[DOOR_HEADERS.FUNNEL] !== undefined) return true;
  return request.path?.startsWith(PUBLIC_SHARE.PATH_PREFIX) === true;
}
