import { z } from "zod";
import { SemverString } from "./envelope";
import { PackPicture } from "./pack-picture";
import { PluginsInstallCandidate, RegistryProvenance } from "./plugin-distribution";
import { DeniedCapability } from "./plugin-runtime";
import {
  BehaviorContribution,
  CommandContribution,
  ObjectContribution,
  PLUGIN_LIMITS,
  PluginCapabilityContribution,
  PluginId,
  SettingsContribution,
  SurfaceContribution,
} from "./plugins";

// Plugin registry wire surface (plugin spec §9.4/§22.1, slice P2): what
// `plugins.list/get/subscribe/enable/disable/reload` carry between fieldd and
// its clients. TS-only like the manifest schemas — field-native exposes no
// plugin loader (spec §4.2), so nothing here enters the Rust gen bundle.
//
// SANITIZED-SNAPSHOT LAW (§9.4): paths, tokens, secrets, stack traces, and
// storage roots never appear in these shapes. The service composes records
// from validated manifests, copying only the public sections; problems name
// roots by BASENAME only.

/** §9.1 sources. P7 adds registry installs and sideloads to P2's pair. */
export const PluginSource = z.enum(["bundled", "dev-linked", "registry", "sideload"]);
export type PluginSource = z.infer<typeof PluginSource>;

/** §9.3 entry states, declared in full for forward compatibility. P2 never
 * activates an entry, so fieldd emits only "none" (undeclared) and "inactive"
 * (declared, awaiting P3's harness); readers must tolerate the rest today. */
export const PublicEntryState = z.enum([
  "none",
  "inactive",
  "activating",
  "active",
  "degraded",
  "restarting",
  "quarantined",
]);
export type PublicEntryState = z.infer<typeof PublicEntryState>;

/** §22.5 — the stable discriminator (`pluginKind` in RPC error details, `kind`
 * in registry summaries). Declared in full; P2 emits the first three. */
export const PluginErrorKind = z.enum([
  "PLUGIN_INVALID",
  "PLUGIN_INCOMPATIBLE",
  "PLUGIN_DISABLED",
  "PLUGIN_QUARANTINED",
  "PLUGIN_ACTIVATION_FAILED",
  "PLUGIN_CAPABILITY_DENIED",
  "PLUGIN_SCHEMA_VIOLATION",
  "PLUGIN_QUOTA_EXCEEDED",
  "PLUGIN_PROVIDER_GONE",
  "PLUGIN_ARTIFACT_MISMATCH",
  "PLUGIN_SOURCE_UNAVAILABLE",
  /** Item 440: a person's plugin switch refused while that plugin is updating (`PLUGIN_LIMITS.SWITCH_WAIT_MS`) */
  "PLUGIN_UPDATING",
]);
export type PluginErrorKind = z.infer<typeof PluginErrorKind>;

/** Doctor-grade honesty in one public sentence: no paths, no stacks. */
export const PluginErrorSummary = z
  .object({
    kind: PluginErrorKind,
    message: z.string().max(500),
  })
  .passthrough();
export type PluginErrorSummary = z.infer<typeof PluginErrorSummary>;

/** P6 — sanitized MCP section: tool projections verbatim (public data) plus
 * server ROWS stripped to id/kind/autoStart. Executables, urls, and setting
 * keys never leave fieldd through the snapshot. */
export const SanitizedMcp = z
  .object({
    tools: z
      .array(
        z
          .object({
            name: z.string(),
            title: z.string(),
            description: z.string(),
            method: z.string(),
          })
          .passthrough(),
      )
      .default([]),
    servers: z
      .array(
        z
          .object({
            id: z.string(),
            transportKind: z.enum(["stdio", "http"]),
            autoStart: z.boolean(),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();
export type SanitizedMcp = z.infer<typeof SanitizedMcp>;

/** The public, path-free contribution sections. Full MCP server transports
 * stay out (they name executables); SanitizedMcp is the visible slice. */
export const SanitizedContributions = z
  .object({
    /** DK-0f — object kinds, carried so the roster, the renderer's registry and
     * `inspect` list them (the desk build activates them since DK-2). DK-8: the
     * `widgets` section beside it RETIRED with `contributes.widgets` — a record
     * from an older daemon that still carries one keeps it as an unknown field
     * (passthrough), read by no one. */
    objects: z.array(ObjectContribution).default([]),
    /** Full data-only behavior descriptors are public renderer authority. */
    behaviors: z.array(BehaviorContribution).default([]),
    commands: z.array(CommandContribution).default([]),
    surfaces: z.array(SurfaceContribution).default([]),
    /** P5 — the §8.5 declaration (scalar form-subset schemas; PUBLIC data —
     * the generated pane renders from it; values live behind storage.settings) */
    settings: SettingsContribution.optional(),
    /** P6 — custom capability declarations (§15.1: title/description/risk are
     * exactly what the grants UX renders) */
    capabilities: z.array(PluginCapabilityContribution).default([]),
    /** P6 — §8.7 sanitized */
    mcp: SanitizedMcp.optional(),
  })
  .passthrough();
export type SanitizedContributions = z.infer<typeof SanitizedContributions>;

/** Plugin-level state (§9.3): the discriminant the UI switches on. `compatible`
 * and `enabled` remain as spec §9.4's booleans; `state` folds them honestly. */
export const PluginRecordState = z.enum(["invalid", "incompatible", "disabled", "enabled"]);
export type PluginRecordState = z.infer<typeof PluginRecordState>;

/** MK-O3 (O3-C, 2026-11-12; James's pick "Stop"): why a registered row is off although the person wants it on. One
 * reason so far: community plugins are off on this desktop, so a community plugin is held as if turned off. It is for
 * the window alone and decides nothing: every reader decides by `enabled` and `state`. Tolerant: a reason this build
 * does not know reads as absent. */
export const PluginHeldReason = z.enum(["community-off"]);
export type PluginHeldReason = z.infer<typeof PluginHeldReason>;

export const PluginRecord = z
  .object({
    id: PluginId,
    version: SemverString,
    title: z.string().min(1),
    /** BD-7 (2026-12-05): the manifest's own description, as `title` is the manifest's: public words the window
     * reads (the pegboard's search finds a plugin's objects by them). A valid manifest's alone: an invalid one's row
     * carries none. Tolerant: a value this build cannot read is absent, never a refused row. */
    description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional().catch(undefined),
    source: PluginSource,
    /** sha256 of the canonical manifest JSON — the §9.2 identity. */
    manifestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    /** P2: derived from the manifest hash (installs proper arrive at P7). */
    installRevision: z.string().min(1).max(64),
    /** P7 §6.3 — registry-source rows carry verified provenance (no paths). */
    registry: RegistryProvenance.optional(),
    state: PluginRecordState,
    compatible: z.boolean(),
    enabled: z.boolean(),
    requestedCapabilities: z.array(z.string()),
    /** P6 — computeEffectiveGrants output (§15.2): requested ∩ eligibility ∩
     * persisted device-local decisions. Ineligible/revoked requests surface in
     * deniedCapabilities instead of silently thinning this list. */
    grantedCapabilities: z.array(z.string()),
    deniedCapabilities: z.array(DeniedCapability).default([]),
    /** §15.4 — bumps on every grant change; leases minted under an older
     * generation are dead at the mint table. */
    grantGeneration: z.number().int().nonnegative().default(0),
    contributions: SanitizedContributions,
    renderer: PublicEntryState,
    service: PublicEntryState,
    lastError: PluginErrorSummary.optional(),
    /** MK-O3 (O3-C): set only on a row held off, with `enabled: false` and state `disabled` */
    held: PluginHeldReason.optional().catch(undefined),
    /** MK-S2, 2026-12-16 — the manifest's picture: how wide its mat is and where its objects lie on it. The files' URLs are
     * `plugins.pictures`' own. Tolerant: one this build cannot read is absent. */
    picture: PackPicture.optional().catch(undefined),
  })
  .passthrough();
export type PluginRecord = z.infer<typeof PluginRecord>;

/** A discovered root that could not produce a plugin row (unparseable or
 * oversize manifest — there is no trustworthy id to key a record by). */
export const PluginRegistryProblem = z
  .object({
    /** plugin directory BASENAME — never a filesystem path */
    root: z.string().min(1).max(256),
    error: PluginErrorSummary,
  })
  .passthrough();
export type PluginRegistryProblem = z.infer<typeof PluginRegistryProblem>;

/** Named shape + explicit annotation: with §8.5 settings nested inside every
 * record the INFERRED type exceeds tsc's serialization cap (TS7056 — the P0
 * lesson repeating); a named reference stays compact. */
const PluginRegistrySnapshotShape = {
  generation: z.number().int().nonnegative(),
  plugins: z.array(PluginRecord),
  problems: z.array(PluginRegistryProblem),
  /** MK-D9, built 2026-12-16 — the object types a person took OFF THE PEGBOARD, on every desktop of theirs (the shared set
   * carries them). The ones on their desks are untouched. Absent from an older fieldd: none. */
  offPegboard: z
    .array(z.string().max(PLUGIN_LIMITS.ID_MAX * 2))
    .max(1024)
    .optional(),
};
export const PluginRegistrySnapshot: z.ZodObject<
  typeof PluginRegistrySnapshotShape,
  "passthrough"
> = z.object(PluginRegistrySnapshotShape).passthrough();
export type PluginRegistrySnapshot = z.infer<typeof PluginRegistrySnapshot>;

// --- method params/results (§22.1, the P2 six) --------------------------------

export const PluginsGetParams = z.object({ id: PluginId }).passthrough();
export type PluginsGetParams = z.infer<typeof PluginsGetParams>;

export const PluginsEnableParams = z.object({ id: PluginId }).passthrough();
export type PluginsEnableParams = z.infer<typeof PluginsEnableParams>;

export const PluginsDisableParams = z.object({ id: PluginId }).passthrough();
export type PluginsDisableParams = z.infer<typeof PluginsDisableParams>;

/** MK-D9, built 2026-12-16 — `plugins.pegboard.set`: an object of a discovered pack taken off the pegboard, or hung again,
 * on every desktop of this account. Answers the snapshot that says so. */
export const PluginsPegboardSetParams = z
  .object({
    object: z
      .string()
      .min(1)
      .max(PLUGIN_LIMITS.ID_MAX * 2),
    on: z.boolean(),
  })
  .passthrough();
export type PluginsPegboardSetParams = z.infer<typeof PluginsPegboardSetParams>;

/** P6 — §18.5: with an id, the full dev-reload sequence for that plugin;
 * without one, the P2-era whole-registry rescan (dev convenience — the empty
 * shape this declaration superseded). */
export const PluginsReloadParams = z.object({ id: PluginId.optional() }).passthrough();
export type PluginsReloadParams = z.infer<typeof PluginsReloadParams>;

/** plugins.list and plugins.reload return the snapshot; plugins.subscribe's
 * subscription snapshot/delta payloads are PluginRegistrySnapshot verbatim
 * (deltas are coalesced full snapshots — spec §9.4 allows server re-snapshot).
 * plugins.get/enable/disable return the single PluginRecord. */
export const PluginsListResult: typeof PluginRegistrySnapshot = PluginRegistrySnapshot;
export type PluginsListResult = z.infer<typeof PluginsListResult>;

/** MK-1: what plugins.install answers today, as fieldd returns it (`daemon.ts`, the plugins.install handler): the
 * installed plugin's record, flat, or `{ id }` alone when the record is not in the registry's snapshot yet. A wrapped
 * shape would break the readers that take the record's fields at the top level. */
export const PluginsInstallResult = z.union([
  PluginRecord,
  z.object({ id: PluginId }).passthrough(),
]);
export type PluginsInstallResult = z.infer<typeof PluginsInstallResult>;

/** MK-UC (2026-11-14; James's pick, 2026-11-12 06:08:01Z: "Yes: show the card when an update asks for more"): what an
 * update's prepare adds. `from` is the version this desktop has. `asksFor` is each power the update could use that the
 * version you have could not, by id, in the update's own order: what it asks for less what it is denied here, for
 * either row, so a power turned off on this desktop stays off and is not listed. Empty, the update asks for nothing
 * new, and the window commits it with no card. */
export const PluginsInstallUpdateAsks = z
  .object({
    from: SemverString,
    asksFor: z.array(z.string().min(1)),
  })
  .passthrough();
export type PluginsInstallUpdateAsks = z.infer<typeof PluginsInstallUpdateAsks>;

/** MK-O2 (2026-11-12): what plugins.install.prepare answers: the candidate's handle and its row, the row the registry
 * would load, built from the downloaded files once fieldd held them to the manifest inside the bytes the signed list
 * pins. The install card is read from it. Nothing is installed until plugins.install.commit, which answers as
 * plugins.install does. Named shape + explicit annotation, as PluginRegistrySnapshot's: the inferred type of an
 * object holding a PluginRecord passes tsc's serialization cap (TS7056). */
const PluginsInstallPrepareResultShape = {
  candidate: PluginsInstallCandidate,
  record: PluginRecord,
  /** MK-UC: set only on an update's prepare (`update: true`) */
  update: PluginsInstallUpdateAsks.optional(),
};
export const PluginsInstallPrepareResult: z.ZodObject<
  typeof PluginsInstallPrepareResultShape,
  "passthrough"
> = z.object(PluginsInstallPrepareResultShape).passthrough();
export type PluginsInstallPrepareResult = z.infer<typeof PluginsInstallPrepareResult>;

// --- P8b: approved plugin module URLs (ESP §8.4) ------------------------------
//
// §8.4 splits this surface in two, and the split is the security property:
// the renderer receives an approved host-generated URL and NEVER a filesystem
// path, while Electron main may serve bytes only from a pre-authorized mapping
// and must not discover plugins or decide grants. URL lifetime is plugin-local:
// unrelated registry observation movement cannot revoke another plugin. So
// there are two shapes here, not one with an optional field — a projection
// cannot leak a path it has no room for.

/** An opaque module token: 128 bits of unguessable hex, minted per (plugin,
 * file, serving identity). Not derived from the plugin id or its hash — a token
 * a caller can PREDICT is a token that outlives its authorization. */
export const PluginModuleToken = z.string().regex(/^[0-9a-f]{32}$/);
export type PluginModuleToken = z.infer<typeof PluginModuleToken>;

/** THE RENDERER-SAFE PROJECTION. Every field here is safe to hold in a window;
 * there is deliberately nowhere to put a path. */
export const PluginModuleUrls = z
  .object({
    pluginId: PluginId,
    /** The ES module the renderer imports (`vibefield-plugin://…`). */
    moduleUrl: z.string().min(1).max(512),
    /** The plugin's compiled stylesheet, when it ships one. */
    styleUrl: z.string().min(1).max(512).optional(),
    /** §11.4 — what `ctx.plugin` finally carries at the staged loader. */
    manifestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    installRevision: z.string().min(1).max(64),
  })
  .passthrough();
export type PluginModuleUrls = z.infer<typeof PluginModuleUrls>;

/** The generation stamps the registry OBSERVATION used to project the set. It
 * is not a URL lease: unchanged plugin-local URLs may span unrelated movements. */
export const PluginModulesResult = z
  .object({
    generation: z.number().int().nonnegative(),
    modules: z.array(PluginModuleUrls),
  })
  .passthrough();
export type PluginModulesResult = z.infer<typeof PluginModulesResult>;

/** THE PRIVILEGED RESOLUTION — `plugins.serve`, shell-main only. Main asks per
 * token rather than holding a pushed map, so a disabled/reloaded/quarantined or
 * replaced plugin's URL dies at its own serving-identity edge without a window
 * in which main still believes a stale mapping (§8.4). */
export const PluginsResolveModuleParams = z.object({ token: PluginModuleToken }).passthrough();
export type PluginsResolveModuleParams = z.infer<typeof PluginsResolveModuleParams>;

export const PluginModuleResolution = z
  .object({
    pluginId: PluginId,
    /** Absolute path to the authorized file. The ONE place a path crosses this
     * wire, to the ONE principal allowed to hold it. */
    path: z.string().min(1),
    /** A module, its stylesheet, or (MK-S2, 2026-12-16) a pack's picture file:
     * fixed when the token is minted, never asked for by the URL. */
    contentType: z.enum(["text/javascript", "text/css", "image/webp"]),
    /** Registry observation current when fieldd answered; diagnostic only, not
     * the token's lifetime or a cache key in Electron main. */
    generation: z.number().int().nonnegative(),
  })
  .passthrough();
export type PluginModuleResolution = z.infer<typeof PluginModuleResolution>;

// --- the renderer principal lease (§11.2, P3b) --------------------------------

/** The trusted renderer spine asks for a plugin-bound session. Optional artifact and grant
 * observations are compare-and-mint fences: when supplied, both must still match the registered
 * record. Older clients may omit them; lifecycle-controlled hosts always send both. */
export const PluginsOpenRendererSessionParams = z
  .object({
    pluginId: PluginId,
    manifestHash: z
      .string()
      .regex(/^sha256:[0-9a-f]{64}$/)
      .optional(),
    grantGeneration: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type PluginsOpenRendererSessionParams = z.infer<typeof PluginsOpenRendererSessionParams>;

/** A short-lived, plugin-bound bearer lease. The credential lives only in the
 * client closure that redeems it (§11.2) — never persisted, dead on restart. */
export const PluginsOpenRendererSessionResult = z
  .object({
    token: z.string().min(1),
    scopes: z.array(z.string()),
    pluginId: PluginId,
    /** The exact registry observation from which this credential was minted. Current servers
     * always return it; optional parsing keeps older peers readable, while lifecycle-controlled
     * clients explicitly refuse its absence when they supplied an expectation. */
    grantGeneration: z.number().int().nonnegative().optional(),
    /** epoch ms; the client re-leases before this passes */
    expiresAt: z.number().int().positive(),
  })
  .passthrough();
export type PluginsOpenRendererSessionResult = z.infer<typeof PluginsOpenRendererSessionResult>;

// --- dynamic services (§14, P4) -----------------------------------------------

/** Sanitized provider row (§9.4 spirit): method names/kinds/caps, never the
 * JSON Schemas (those are registration-side data) and never paths. */
export const ServiceProviderRecord = z
  .object({
    pluginId: PluginId,
    namespace: z.string().regex(/^x\./),
    methods: z.array(
      z
        .object({
          name: z.string().min(1),
          kind: z.enum(["query", "mutation", "subscription"]),
          idempotent: z.boolean(),
          requiredCapability: z.string().min(1),
        })
        .passthrough(),
    ),
    state: z.enum(["active"]),
  })
  .passthrough();
export type ServiceProviderRecord = z.infer<typeof ServiceProviderRecord>;

export const ServicesSnapshot = z
  .object({
    generation: z.number().int().nonnegative(),
    providers: z.array(ServiceProviderRecord),
  })
  .passthrough();
export type ServicesSnapshot = z.infer<typeof ServicesSnapshot>;

/** §14.5 — the delta envelope for DYNAMIC subscriptions: snapshot-then-delta,
 * provider loss ends the stream with one honest `unavailable` event. */
export const DynamicSubEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("snapshot"), value: z.unknown() }).passthrough(),
  z.object({ kind: z.literal("delta"), value: z.unknown() }).passthrough(),
  z
    .object({
      kind: z.literal("unavailable"),
      error: z.object({ kind: z.string(), message: z.string() }).passthrough(),
    })
    .passthrough(),
]);
export type DynamicSubEvent = z.infer<typeof DynamicSubEvent>;

// --- settings + KV storage (§16.2/§16.3, P5) ----------------------------------

/** storage.settings.* params. Plugin principals are always SELF-scoped —
 * pluginId is for the trusted pane path (plugins.manage) and must match the
 * caller's own id when a plugin supplies it. */
export const SettingsGetParams = z
  .object({ pluginId: PluginId.optional(), key: z.string().min(1).max(128) })
  .passthrough();
export type SettingsGetParams = z.infer<typeof SettingsGetParams>;

/** Unset key with a schema default → { value: default, isSet: false }.
 * SECRET keys to any caller but the owning plugin: value OMITTED, secret true
 * — the value never enters snapshots, logs, or the pane (§16.2). */
export const SettingsGetResult = z
  .object({
    value: z.unknown().optional(),
    isSet: z.boolean(),
    secret: z.boolean().optional(),
  })
  .passthrough();
export type SettingsGetResult = z.infer<typeof SettingsGetResult>;

export const SettingsSetParams = z
  .object({
    pluginId: PluginId.optional(),
    key: z.string().min(1).max(128),
    value: z.unknown(),
  })
  .passthrough();
export type SettingsSetParams = z.infer<typeof SettingsSetParams>;

export const SettingsResetParams = SettingsGetParams;
export type SettingsResetParams = z.infer<typeof SettingsResetParams>;

export const SettingsSubscribeParams = z.object({ pluginId: PluginId.optional() }).passthrough();
export type SettingsSubscribeParams = z.infer<typeof SettingsSubscribeParams>;

/** The per-plugin settings snapshot: PERSISTED non-secret values only
 * (defaults are never persisted); secrets appear as NAMES, never values. */
export const SettingsSnapshot = z
  .object({
    pluginId: PluginId,
    values: z.record(z.unknown()),
    secretsSet: z.array(z.string()),
  })
  .passthrough();
export type SettingsSnapshot = z.infer<typeof SettingsSnapshot>;

/** storage.kv.* — plugin-principal-only, self-scoped, quota-bounded (§16.3). */
export const KvGetParams = z.object({ key: z.string().min(1).max(512) }).passthrough();
export type KvGetParams = z.infer<typeof KvGetParams>;

export const KvGetResult = z.object({ value: z.unknown() }).passthrough();
export type KvGetResult = z.infer<typeof KvGetResult>;

export const KvSetParams = z
  .object({ key: z.string().min(1).max(512), value: z.unknown() })
  .passthrough();
export type KvSetParams = z.infer<typeof KvSetParams>;

export const KvDeleteParams = KvGetParams;
export type KvDeleteParams = z.infer<typeof KvDeleteParams>;

export const KvListParams = z.object({ prefix: z.string().max(512).optional() }).passthrough();
export type KvListParams = z.infer<typeof KvListParams>;

export const KvListResult = z.object({ keys: z.array(z.string()) }).passthrough();
export type KvListResult = z.infer<typeof KvListResult>;
