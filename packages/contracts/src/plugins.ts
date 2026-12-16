import { z } from "zod";
import { cardStockProblem, ObjectCard } from "./card-stocks";
import { SemverString } from "./envelope";
import { BROWSER_PANE_TYPE } from "./live-surfaces";
import { ChipType, OBJECT_LIMITS, ObjectConcurrency, ObjectReadInput } from "./objects";
import { PackPicture, packPictureProblems } from "./pack-picture";
import { isEngineObject, keepsOlderName } from "./packs";
import { SCOPES, type Scope } from "./registries";
import { ObjectSticker, stickerDeclarationProblems } from "./stickers";
import { TOOLS } from "./tools";

// Plugin manifest contracts (plugin-architecture spec §7/§8, slice P0 — PA-3:
// the canonical schema lives HERE; plugin-runtime must not own a hand-written
// duplicate). TS-only by design (never in the Rust gen bundle): field-native
// exposes no plugin loader (spec §4.2), so no Rust reader exists.
//
// PluginManifestV1 is the contract (tolerant reader, P3: passthrough everywhere;
// cross-field invariants in one superRefine). Its ID rule tolerates
// single-segment DEV ALIASES (note/field/widgetlab) until the §21.2 durable-ID
// ratification; `isDistributablePluginId` is the strict rule distribution will
// gate on. (P0 shipped a second shape, `LegacyPluginManifest` — the walking
// skeleton's, widgets and all — tombstoned at C1c; DK-8 deleted it with
// `contributes.widgets`.)
//
// DK-8 (desk/landing): `contributes.widgets` is REFUSED by name — the stable
// issue code `widgets-contribution-retired`, pointing at `contributes.objects`.
// A face on the desk is an OBJECT KIND: the manifest's durable half and ONE
// export of the renderer module (spec §12.8).

/** Item 432 — the crash ladder's count (§18.3): a plugin's service that crashes this many times
 * within the ladder's window (ten minutes) is stopped until the person turns it on again. fieldd's
 * service host takes its default from it (`service-host.ts`) and the window says it in its words
 * (`plugins-words.ts`, "Stopped after 3 crashes"), so the two never name two numbers. */
export const PLUGIN_SERVICE_QUARANTINE_AT = 3;

// --- limits (spec §7.1/§10.4/§16.3: every string and collection is bounded) ---

export const PLUGIN_LIMITS = {
  MANIFEST_MAX_BYTES: 256 * 1024,
  ID_MAX: 64,
  TITLE_MAX: 80,
  TEXT_MAX: 500, // descriptions, backgroundReason, capability explanations
  PATH_MAX: 256,
  OBJECTS_MAX: 64,
  PROPS_MAX: 64,
  PORTS_MAX: 16,
  COMMANDS_MAX: 64,
  SURFACES_MAX: 32,
  BEHAVIORS_MAX: 16,
  BEHAVIOR_SCHEMA_FIELDS_MAX: 64,
  BEHAVIOR_READS_MAX: 64,
  BEHAVIOR_WRITES_MAX: 64,
  BEHAVIOR_MIGRATIONS_MAX: 64,
  WIDGET_BEHAVIORS_MAX: 16,
  /** PRC4-E23: host charge per admitted ephemeral declaration. The exact ICE
   * 0.9 wire adds 139 bytes for a maximal 128-byte id; 256 leaves format drift
   * room and prevents many tiny facets from escaping a claims-only sum. */
  BEHAVIOR_EPHEMERAL_ENVELOPE_BYTES: 256,
  /** Plugin-owned portion of the 64 KiB lossy presence message. The remaining
   * 16 KiB belongs to core presence, encoding drift, and the final hard guard. */
  BEHAVIOR_EPHEMERAL_WINDOW_BYTES: 48 * 1024,
  /** One facet must fit after paying its declaration envelope charge. */
  BEHAVIOR_EPHEMERAL_FACET_BYTES_MAX: 48 * 1024 - 256,
  SERVICE_METHODS_MAX: 64,
  SETTINGS_MAX: 64,
  CAPABILITIES_MAX: 32,
  ACTIVATION_MAX: 64,
  BEHAVIOR_BUDGET_MS_MAX: 16,
  RENDERER_ACTIVATE_DEADLINE_MS: 5_000,
  SERVICE_ACTIVATE_DEADLINE_MS: 10_000,
  DEACTIVATE_DEADLINE_MS: 5_000,
  /** PRC-5f: the disruptive barrier budgets include old teardown plus the
   * independently bounded renderer/service candidate activations. A phase
   * expiry changes protocol state or requests a boundary; it is never itself
   * termination evidence. */
  UPDATE_PREPARE_DEADLINE_MS: 30_000,
  UPDATE_COMMIT_DEADLINE_MS: 10_000,
  UPDATE_RECOVERY_DEADLINE_MS: 30_000,
  UPDATE_BOUNDARY_DEATH_DEADLINE_MS: 5_000,
  /** Item 440 (James's pick, 2026-11-15 06:18:23Z: B): how long a person's plugin switch waits for its plugin while
   * an update of it is under way, before it is refused and said (`PLUGIN_UPDATING`), never applied late. 5 s is past
   * every other wait a switch can meet (a walk's grant section, another person's switch: its service's stop and its
   * children's kill), so only an update reaches it; an update itself holds up to its barrier's deadlines above. */
  SWITCH_WAIT_MS: 5_000,
  KV_VALUE_MAX_BYTES: 64 * 1024,
  KV_TOTAL_MAX_BYTES: 10 * 1024 * 1024,
  FILE_QUOTA_BYTES: 100 * 1024 * 1024,
} as const;

// --- identifiers (spec §6.1/§6.2 — resolution is exact-map, never split) ------

const ID_SEGMENT_RE = /^[a-z][a-z0-9-]*$/;

/** Every dot segment must be [a-z][a-z0-9-]*; segment count is checked by the
 * caller (dev aliases are single-segment until §21.2 ratifies durable IDs). */
export function isWellFormedPluginId(id: string): boolean {
  if (id.length === 0 || id.length > PLUGIN_LIMITS.ID_MAX) return false;
  return id.split(".").every((s) => ID_SEGMENT_RE.test(s));
}

/** The distributable rule (spec §6.1): two or more segments. Single-segment
 * dev-era aliases (note/field/widgetlab) fail this and may never enter the
 * registry channel or new user documents (§21.2). */
export function isDistributablePluginId(id: string): boolean {
  return isWellFormedPluginId(id) && id.split(".").length >= 2;
}

export const PluginId = z
  .string()
  .refine(isWellFormedPluginId, "plugin id segments must match [a-z][a-z0-9-]* (dot-separated)");
export type PluginId = z.infer<typeof PluginId>;

/** `x.<pluginId>.<name>` — a plugin-defined capability (spec §15.1). Owner
 * checks are exact against the declaring manifest's id (never split-derived). */
export function isCustomCapabilityId(s: string): boolean {
  if (!s.startsWith("x.")) return false;
  const segs = s.slice(2).split(".");
  return segs.length >= 2 && segs.every((seg) => ID_SEGMENT_RE.test(seg));
}

export const CapabilityId = z
  .string()
  .max(PLUGIN_LIMITS.ID_MAX + 8)
  .refine(
    (s) => (SCOPES as readonly string[]).includes(s) || isCustomCapabilityId(s),
    "capability must be a core scope or x.<pluginId>.<name>",
  );
export type CapabilityId = z.infer<typeof CapabilityId>;

// --- paths (spec §5.2 — syntactic confinement; realpath/symlink checks are the
// host's job at install resolution, never the schema's) -----------------------

export function isSafeRelativePath(p: string): boolean {
  if (p.length === 0 || p.length > PLUGIN_LIMITS.PATH_MAX) return false;
  if (!p.startsWith("./")) return false;
  if (p.includes("\0") || p.includes("\\") || p.includes(":")) return false;
  const segs = p.slice(2).split("/");
  return segs.every((s) => s.length > 0 && s !== "." && s !== "..");
}

export const RelativeAssetPath = z
  .string()
  .refine(isSafeRelativePath, "asset paths are ./-relative POSIX, no .., no schemes");
export type RelativeAssetPath = z.infer<typeof RelativeAssetPath>;

export const RelativeModulePath = z
  .string()
  .refine(
    (p) => isSafeRelativePath(p) && p.endsWith(".js"),
    "entry modules are ./-relative built .js artifacts",
  );
export type RelativeModulePath = z.infer<typeof RelativeModulePath>;

// --- shared vocabularies ------------------------------------------------------

/** A declared JSON Schema (spec §20.4 subset). Structural validation and the
 * ajv compile limits are host-side; the manifest carries a bounded object. */
export const JsonSchemaObject = z.object({}).passthrough();
export type JsonSchemaObject = z.infer<typeof JsonSchemaObject>;

/** DK-9 (the plan's addendum (15)): the plugin-facing vocabulary renamed clean — an object's
 * activation event is `onObject:<type>`; the retired `onWidget:<type>` is REFUSED BY NAME (no
 * alias), the stable issue code `onwidget-activation-retired` pointing at the new name. */
export const ONWIDGET_ACTIVATION_RETIRED = {
  code: "onwidget-activation-retired",
  message: (event: string): string =>
    `activation event ${event} is retired: an object's activation event is onObject:${event.slice("onWidget:".length)} — it fires when the type's first instance appears in the document`,
} as const;

/** DK-10 (the plan's addendum (15), its principle applied to the last plugin-facing word that said widget): a command
 * placed on an OBJECT's context menu is `object-context`; the retired `widget-context` is REFUSED BY NAME — no alias:
 * the parse fails with the one issue, and nothing is ever accepted under the old word. VibeField's own vocabulary
 * (ICE places no commands), read by nothing on the desk build, zero users. */
export const WIDGET_CONTEXT_RETIRED = {
  code: "widget-context-retired",
  message:
    "placement widget-context is retired: a command on an object's context menu is placed object-context",
} as const;

/** Where a command may be placed. */
export const COMMAND_PLACEMENTS = [
  "palette",
  "object-context",
  "canvas-context",
  "hud",
  "godview",
] as const;
export type CommandPlacement = (typeof COMMAND_PLACEMENTS)[number];

const CommandPlacementSpec = z.preprocess((value, ctx) => {
  if (value !== "widget-context") return value;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: WIDGET_CONTEXT_RETIRED.message,
    params: { pluginIssueCode: WIDGET_CONTEXT_RETIRED.code },
  });
  // the parse has FAILED on the issue above; the value handed on only keeps the enum from saying it a second time
  return "object-context";
}, z.enum(COMMAND_PLACEMENTS));

export const ActivationEvent = z
  .string()
  .max(PLUGIN_LIMITS.ID_MAX * 2)
  .superRefine((e, ctx) => {
    if (e.startsWith("onWidget:")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: ONWIDGET_ACTIVATION_RETIRED.message(e),
        params: { pluginIssueCode: ONWIDGET_ACTIVATION_RETIRED.code },
      });
      return;
    }
    const ok =
      e === "onStartup" ||
      ((e.startsWith("onObject:") ||
        e.startsWith("onCommand:") ||
        e.startsWith("onSurface:") ||
        e.startsWith("onService:")) &&
        e.split(":")[1] !== "");
    if (!ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "activation events: onStartup | on{Object,Command,Surface,Service}:<owned id>",
      });
    }
  });
export type ActivationEvent = z.infer<typeof ActivationEvent>;

// --- the durable vocabulary (spec §8.2, the v0.2 vocabulary — enumerated FROM the
// shipped built-ins: folder demanded container, nodes demanded ports/provides,
// every widgetlab card demanded interaction; an OBJECT's durable half since DK-0f,
// and the only rows that carry it since `contributes.widgets` retired at DK-8) -----

/** ICE p.json inner shapes (props.ts JsonShape, mirrored 1:1 — validation-only,
 * never their own strata components; the outer json prop is ONE string cell). */
export type JsonShape =
  | { kind: "string" }
  | { kind: "number" }
  | { kind: "boolean" }
  | { kind: "enum"; options: string[] }
  | { kind: "array"; item: JsonShape }
  | { kind: "object"; fields: Record<string, JsonShape> };
export const JsonShape: z.ZodType<JsonShape> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("string") }),
    z.object({ kind: z.literal("number") }),
    z.object({ kind: z.literal("boolean") }),
    z.object({ kind: z.literal("enum"), options: z.array(z.string()).min(1).max(64) }),
    z.object({ kind: z.literal("array"), item: JsonShape }),
    z.object({ kind: z.literal("object"), fields: z.record(JsonShape) }),
  ]),
);

const propBase = {
  optional: z.boolean().optional(),
  /** default true; immutable props belong to no conflict group */
  mutable: z.boolean().optional(),
};

export const PropSpec = z.discriminatedUnion("kind", [
  z
    .object({
      ...propBase,
      kind: z.literal("string"),
      default: z.string().optional(),
      maxLength: z.number().int().positive().optional(),
    })
    .passthrough(),
  z
    .object({
      ...propBase,
      kind: z.literal("number"),
      default: z.number().optional(),
      /** engine vocabulary (p.number): min/max, not JSON-Schema minimum/maximum */
      min: z.number().optional(),
      max: z.number().optional(),
    })
    .passthrough(),
  z
    .object({ ...propBase, kind: z.literal("boolean"), default: z.boolean().optional() })
    .passthrough(),
  z
    .object({
      ...propBase,
      kind: z.literal("enum"),
      /** engine vocabulary (p.enum): `options` — additive-only across versions */
      options: z.array(z.string()).min(1).max(64),
      default: z.string().optional(),
    })
    .passthrough(),
  z
    .object({
      ...propBase,
      kind: z.literal("json"),
      /** the ICE p.json inner shape — without it stocks/fitness/todo-class
       * props cannot be reconstructed from manifest data */
      inner: JsonShape,
      /** the PARSED default value (the builder serializes for the string cell) */
      default: z.unknown().optional(),
      maxBytes: z.number().int().positive().max(PLUGIN_LIMITS.KV_VALUE_MAX_BYTES).optional(),
    })
    .passthrough(),
  z.object({ ...propBase, kind: z.literal("entity-ref") }).passthrough(),
  z.object({ ...propBase, kind: z.literal("session-ref") }).passthrough(),
  z.object({ ...propBase, kind: z.literal("terminal-ref") }).passthrough(),
  z.object({ ...propBase, kind: z.literal("artifact-ref") }).passthrough(),
  z.object({ ...propBase, kind: z.literal("file-ref") }).passthrough(),
]);
export type PropSpec = z.infer<typeof PropSpec>;

// --- canvas behavior contribution (spec §8.8 / PRC-4d) ----------------------

/** The JSON-only value domain accepted by widget behavior attachment data.
 * Functions, symbols, class instances, and non-finite numbers cannot cross the
 * signed manifest boundary. */
export type BehaviorJsonValue =
  | null
  | boolean
  | number
  | string
  | BehaviorJsonValue[]
  | { [key: string]: BehaviorJsonValue };

const BehaviorJsonValue: z.ZodType<BehaviorJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number().finite(),
    z.string(),
    z.array(BehaviorJsonValue),
    z.record(BehaviorJsonValue),
  ]),
);

/** Strict JSON mirror of ICE's JsonShape. Unlike the outer tolerant manifest,
 * this is version-coupled semantic truth: accepting a field ICE cannot
 * describe would create an installable but permanently unbindable plugin. */
export type BehaviorJsonShape =
  | { kind: "string" }
  | { kind: "number" }
  | { kind: "boolean" }
  | { kind: "enum"; options: string[] }
  | { kind: "array"; item: BehaviorJsonShape }
  | { kind: "object"; fields: Record<string, BehaviorJsonShape> };

export const BehaviorJsonShape: z.ZodType<BehaviorJsonShape> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("string") }).strict(),
    z.object({ kind: z.literal("number") }).strict(),
    z.object({ kind: z.literal("boolean") }).strict(),
    z.object({ kind: z.literal("enum"), options: z.array(z.string()).min(1).max(64) }).strict(),
    z.object({ kind: z.literal("array"), item: BehaviorJsonShape }).strict(),
    z.object({ kind: z.literal("object"), fields: z.record(BehaviorJsonShape) }).strict(),
  ]),
);

export const BehaviorPropDescription = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("string"), default: z.string().optional() }).strict(),
  z
    .object({
      kind: z.literal("number"),
      default: z.number().finite().optional(),
      min: z.number().finite().optional(),
      max: z.number().finite().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("boolean"), default: z.boolean().optional() }).strict(),
  z
    .object({
      kind: z.literal("enum"),
      options: z.array(z.string()).min(1).max(64),
      default: z.string().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("json"),
      inner: BehaviorJsonShape,
      /** ICE describeBehavior emits JSON defaults in their serialized form. */
      default: z.string().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("entityKey"), default: z.string().optional() }).strict(),
]);
export type BehaviorPropDescription = z.infer<typeof BehaviorPropDescription>;

export const BehaviorReadDescription = z
  .object({
    kind: z.enum(["behavior", "component", "tag", "relation", "resource"]),
    name: z
      .string()
      .min(1)
      .max(PLUGIN_LIMITS.ID_MAX * 2),
  })
  .strict();
export type BehaviorReadDescription = z.infer<typeof BehaviorReadDescription>;

const BEHAVIOR_HOOKS = ["init", "update", "changed", "tick", "dispose"] as const;
const BEHAVIOR_HOOK_RANK = new Map<string, number>(
  BEHAVIOR_HOOKS.map((hook, index) => [hook, index]),
);
const BEHAVIOR_STORE_PHASES: Readonly<Record<string, readonly string[]>> = {
  durable: ["derive"],
  runtime: ["simulate", "derive", "present", "publish"],
  ephemeral: ["publish"],
};

function addBehaviorIssue(
  ctx: z.RefinementCtx,
  path: Array<string | number>,
  message: string,
): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

function behaviorJsonMatchesShape(shape: BehaviorJsonShape, value: BehaviorJsonValue): boolean {
  switch (shape.kind) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return typeof value === "string" && shape.options.includes(value);
    case "array":
      return (
        Array.isArray(value) && value.every((entry) => behaviorJsonMatchesShape(shape.item, entry))
      );
    case "object":
      return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.keys(value).length === Object.keys(shape.fields).length &&
        Object.entries(shape.fields).every(
          ([name, child]) =>
            Object.hasOwn(value, name) &&
            behaviorJsonMatchesShape(
              child,
              (value as Record<string, BehaviorJsonValue>)[name] as BehaviorJsonValue,
            ),
        )
      );
  }
}

function behaviorAttachmentValueMatches(
  spec: BehaviorPropDescription,
  value: BehaviorJsonValue,
): boolean {
  switch (spec.kind) {
    case "string":
    case "entityKey":
      return typeof value === "string";
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        (spec.min === undefined || value >= spec.min) &&
        (spec.max === undefined || value <= spec.max)
      );
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return typeof value === "string" && spec.options.includes(value);
    case "json":
      return behaviorJsonMatchesShape(spec.inner, value);
  }
}

export const BehaviorDefinition = z
  .object({
    store: z.enum(["durable", "runtime", "ephemeral"]),
    derived: z.boolean(),
    deriveDuringGesture: z.boolean(),
    version: z.number().int().positive(),
    phase: z.enum(["simulate", "derive", "present", "publish"]),
    budgetMs: z.number().finite().positive().max(PLUGIN_LIMITS.BEHAVIOR_BUDGET_MS_MAX).optional(),
    maxFacetBytes: z
      .number()
      .int()
      .positive()
      .max(PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_FACET_BYTES_MAX)
      .optional(),
    tickWhile: z.enum(["all", "visible"]),
    schema: z
      .array(
        z
          .object({
            name: z.string().min(1).max(PLUGIN_LIMITS.ID_MAX),
            spec: BehaviorPropDescription,
          })
          .strict(),
      )
      .max(PLUGIN_LIMITS.BEHAVIOR_SCHEMA_FIELDS_MAX),
    reads: z.array(BehaviorReadDescription).max(PLUGIN_LIMITS.BEHAVIOR_READS_MAX),
    writes: z
      .array(
        z
          .string()
          .min(1)
          .max(PLUGIN_LIMITS.ID_MAX * 2),
      )
      .max(PLUGIN_LIMITS.BEHAVIOR_WRITES_MAX),
    migrationFrom: z.array(z.number().int().positive()).max(PLUGIN_LIMITS.BEHAVIOR_MIGRATIONS_MAX),
    hooks: z.array(z.enum(BEHAVIOR_HOOKS)).max(BEHAVIOR_HOOKS.length),
  })
  .strict()
  .superRefine((definition, ctx) => {
    if (!BEHAVIOR_STORE_PHASES[definition.store]?.includes(definition.phase)) {
      addBehaviorIssue(
        ctx,
        ["phase"],
        `phase ${definition.phase} is illegal for ${definition.store}`,
      );
    }
    if (definition.store !== "durable") {
      if (definition.derived) {
        addBehaviorIssue(ctx, ["derived"], "derived=true is durable-only");
      }
      if (definition.deriveDuringGesture) {
        addBehaviorIssue(ctx, ["deriveDuringGesture"], "deriveDuringGesture=true is durable-only");
      }
      if (definition.version !== 1) {
        addBehaviorIssue(ctx, ["version"], "non-durable behaviors have canonical version 1");
      }
      if (definition.migrationFrom.length > 0) {
        addBehaviorIssue(ctx, ["migrationFrom"], "migrations are durable-only");
      }
    }
    if (definition.store === "ephemeral" && definition.writes.length > 0) {
      addBehaviorIssue(ctx, ["writes"], "ephemeral behaviors cannot declare component writes");
    }
    if (definition.store === "ephemeral" && definition.maxFacetBytes === undefined) {
      addBehaviorIssue(
        ctx,
        ["maxFacetBytes"],
        "ephemeral behaviors must attest a finite facet byte bound",
      );
    }
    if (definition.store !== "ephemeral" && definition.maxFacetBytes !== undefined) {
      addBehaviorIssue(ctx, ["maxFacetBytes"], "maxFacetBytes is ephemeral-only");
    }
    if (definition.deriveDuringGesture && !definition.derived) {
      addBehaviorIssue(ctx, ["deriveDuringGesture"], "deriveDuringGesture requires derived=true");
    }
    if (definition.tickWhile !== "all" && !definition.hooks.includes("tick")) {
      addBehaviorIssue(ctx, ["tickWhile"], "a scoped tick policy requires a tick hook");
    }

    const fields = new Set<string>();
    definition.schema.forEach((field, index) => {
      if (fields.has(field.name))
        addBehaviorIssue(ctx, ["schema", index, "name"], "duplicate field");
      fields.add(field.name);
      const spec = field.spec;
      if (spec.kind === "number") {
        if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
          addBehaviorIssue(ctx, ["schema", index, "spec"], "min must not exceed max");
        }
        if (spec.default !== undefined && spec.min !== undefined && spec.default < spec.min) {
          addBehaviorIssue(ctx, ["schema", index, "spec", "default"], "default is below min");
        }
        if (spec.default !== undefined && spec.max !== undefined && spec.default > spec.max) {
          addBehaviorIssue(ctx, ["schema", index, "spec", "default"], "default is above max");
        }
      }
      if (spec.kind === "enum") {
        if (new Set(spec.options).size !== spec.options.length) {
          addBehaviorIssue(
            ctx,
            ["schema", index, "spec", "options"],
            "enum options must be unique",
          );
        }
        if (spec.default !== undefined && !spec.options.includes(spec.default)) {
          addBehaviorIssue(
            ctx,
            ["schema", index, "spec", "default"],
            "default must be an enum option",
          );
        }
      }
      if (spec.kind === "json" && spec.default !== undefined) {
        try {
          const parsed = BehaviorJsonValue.parse(JSON.parse(spec.default));
          if (!behaviorJsonMatchesShape(spec.inner, parsed)) {
            addBehaviorIssue(
              ctx,
              ["schema", index, "spec", "default"],
              "serialized default does not match inner JSON shape",
            );
          }
        } catch {
          addBehaviorIssue(
            ctx,
            ["schema", index, "spec", "default"],
            "default must be serialized JSON matching inner",
          );
        }
      }
    });

    let priorMigration = 0;
    definition.migrationFrom.forEach((from, index) => {
      if (from >= definition.version) {
        addBehaviorIssue(ctx, ["migrationFrom", index], "migration source must precede version");
      }
      if (from <= priorMigration) {
        addBehaviorIssue(
          ctx,
          ["migrationFrom", index],
          "migration sources must be strictly increasing",
        );
      }
      priorMigration = from;
    });
    if (
      definition.migrationFrom.length > 0 &&
      definition.migrationFrom.some((from, index) => from !== index + 1)
    ) {
      addBehaviorIssue(
        ctx,
        ["migrationFrom"],
        `migration chain must cover every version from 1 through ${definition.version - 1}`,
      );
    }

    let priorHook = -1;
    definition.hooks.forEach((hook, index) => {
      const rank = BEHAVIOR_HOOK_RANK.get(hook) ?? -1;
      if (rank <= priorHook) {
        addBehaviorIssue(ctx, ["hooks", index], "hooks must be unique and in ICE delivery order");
      }
      priorHook = rank;
    });
  });
export type BehaviorDefinition = z.infer<typeof BehaviorDefinition>;

/** Deterministic host charge for one plugin presence producer. ICE owns the
 * complete-cell claim; VibeField adds a measured per-declaration wire envelope. */
export function ephemeralBehaviorPresenceCharge(
  definition: Pick<BehaviorDefinition, "store" | "maxFacetBytes">,
): number {
  if (definition.store !== "ephemeral") return 0;
  const claim = definition.maxFacetBytes;
  if (
    claim === undefined ||
    !Number.isSafeInteger(claim) ||
    claim <= 0 ||
    claim > PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_FACET_BYTES_MAX
  ) {
    throw new TypeError("ephemeral behavior lacks a valid maxFacetBytes claim");
  }
  return claim + PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_ENVELOPE_BYTES;
}

export const BehaviorContribution = z
  .object({
    id: z
      .string()
      .min(3)
      .max(PLUGIN_LIMITS.ID_MAX * 2),
    reason: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX).optional(),
    definition: BehaviorDefinition,
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.definition.hooks.includes("tick") && row.reason === undefined) {
      addBehaviorIssue(ctx, ["reason"], "a tick behavior requires a non-empty reason");
    }
  });
export type BehaviorContribution = z.infer<typeof BehaviorContribution>;

export const WidgetBehaviorAttachment = z
  .object({
    id: z
      .string()
      .min(3)
      .max(PLUGIN_LIMITS.ID_MAX * 2),
    data: z.record(BehaviorJsonValue).optional(),
  })
  .strict();
export type WidgetBehaviorAttachment = z.infer<typeof WidgetBehaviorAttachment>;

export type PluginManifestIssueCode =
  | "manifest-invalid"
  | "behavior-store-unsupported"
  | "behavior-presence-budget-exceeded"
  | "systems-contribution-superseded"
  /** DK-8: `contributes.widgets` is refused by name — a face is an object kind */
  | "widgets-contribution-retired"
  /** DK-9: the `onWidget:` activation event is refused by name — it is `onObject:` */
  | "onwidget-activation-retired"
  /** DK-10: the `widget-context` command placement is refused by name — it is `object-context` */
  | "widget-context-retired";

/** DK-8: the one refusal `contributes.widgets` meets at every door that validates a
 * manifest (fieldd's loader, `vibefield-plugin check`, the registry), said once. */
export const WIDGETS_CONTRIBUTION_RETIRED = {
  code: "widgets-contribution-retired",
  message:
    "contributes.widgets is retired: a face is an object kind the desk draws — declare it under contributes.objects (its durable half, and the renderer export that draws it)",
} as const;

export interface PluginManifestIssue {
  readonly code: PluginManifestIssueCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

const SizeSpec = z.object({ w: z.number().positive(), h: z.number().positive() }).passthrough();

// The DURABLE vocabulary an object declares (DK-0f lifted these out of the widget
// contribution unchanged; DK-8 retired that contribution, and they stay named so
// each is one definition and one generated table cell).

/** ICE interaction flags — durable contract, host-derived into the prefab.
 * Vocabulary is the engine's WidgetInteraction verbatim: snap
 * source/target/both/none (default target), dragOn press/longPress,
 * sweepContained = the comment-box drag. The keyboard claim
 * (keyboard/keyboardEscape, design-007 §3.1/§3.3, declared 2026-08-13 for the
 * mind map pack) is RETIRED with ICE 0.16 (M24 LT2: its tag was read by nothing
 * since the desk, and ICE refuses it at definition) — refused by name below,
 * `INTERACTION_RETIRED_FIELDS`, so no manifest declares what the engine throws on. */
const InteractionFlags = z
  .object({
    selectable: z.boolean().optional(),
    movable: z.boolean().optional(),
    resizable: z.boolean().optional(),
    snap: z.enum(["source", "target", "both", "none"]).optional(),
    dragOn: z.enum(["press", "longPress"]).optional(),
    solid: z.boolean().optional(),
    sweepContained: z.boolean().optional(),
  })
  .passthrough();

/** The interaction flags an object no longer declares, each with where it went (PT-2 — ICE 0.16.0-portals.2 removed the
 * keyboard claim and REFUSES it at definition: the tolerant reader would otherwise carry it to the engine's throw). */
export const INTERACTION_RETIRED_FIELDS: Readonly<Record<string, string>> = {
  keyboard:
    "interaction.keyboard is retired: a kind takes keys by leasing the desk's one editor (ICE's EditorLease — the lease is the claim)",
  keyboardEscape:
    'interaction.keyboardEscape is retired: an object in hand that owns Escape says open.escape: "kind"',
};

/** container semantics (folder-class): drop-to-consume + nested canvas. */
const ContainerSpec = z
  .object({
    accepts: z.array(z.string()).min(1).max(16),
    provides: z.array(z.string()).max(16).optional(),
    /** The FACE the container shows its inside through, as insets from its body
     * (widget-local px; ICE `resolvePortal`): the nav flight maps the arrival onto
     * it and the preview places the children in it. All four, non-negative;
     * absent = the whole body. Insets that leave no area are ignored by ICE.
     * (Another session's `c946d091`, carried here once for widgets and objects.) */
    portal: z
      .object({
        top: z.number().nonnegative(),
        right: z.number().nonnegative(),
        bottom: z.number().nonnegative(),
        left: z.number().nonnegative(),
      })
      .optional(),
  })
  .passthrough();

/** node ports (wire endpoints); the engine renders and routes the wires.
 * accepts optional = connects to anything; index = slot along the side. */
const PortSpecs = z
  .array(
    z
      .object({
        id: z.string().min(1).max(32),
        side: z.enum(["n", "e", "s", "w"]),
        index: z.number().int().nonnegative().optional(),
        accepts: z.array(z.string()).max(16).optional(),
      })
      .passthrough(),
  )
  .max(PLUGIN_LIMITS.PORTS_MAX);

// --- the object contribution (spec v0.4 §12.8 — DK-0f, 2026-10-02: the door's CONTRACT,
// ahead of the desk) -------------------------------------------------------------
//
// An OBJECT is a widget whose face is a GPU KIND the desk draws (ICE design-015
// §5.2, `defineObject` — sugar over the one `defineWidget`). The manifest owns
// its DURABLE half exactly as a widget's — type, schemaVersion, props, groups,
// interaction, container, provides, ports, behaviors — and names ONE export of
// the renderer module that holds the code half (`binding.kind`: the ObjectKind
// and what rides with it; the HOST calls `defineObject`, §12.2 unchanged). The
// view fields a widget declares are RETIRED on an object — the kind IS the face
// (no `surface`), an object is its `size` (no `sizeMode`), the pegboard draws
// the kind's own specimen (`tray` replaces `preview` and `category`) — and the
// invariants below refuse each by name, so a ported widget is told what moved.
// On the desk build (`desk/landing`, DK-2) every host door ACCEPTS it; the
// `OBJECTS_NEED_DESK` refusal it met on the 0.11 build stays enumerated below.

/** The pegboard tray's accessories (ICE kernel `TrayAccessory`): how a specimen hangs. */
export const TRAY_ACCESSORIES = ["hook", "shelf", "clip", "rail"] as const;
export type TrayAccessory = (typeof TRAY_ACCESSORIES)[number];

/** The most a line Plugins says to a person holds: one sentence, two lines of the band at most (MK-S2). */
export const PACK_LINE_MAX = 240;

/** A tray prop value — props are scalar cells (a `json` prop rides one string). */
const TrayPropValue = z.union([z.string(), z.number(), z.boolean()]);

/** An object's TRAY ENTRY (ICE design-017 §8, design-018 §6 — `defineObject({ tray })`):
 * the pegboard hangs what it says, drawn by the kind itself. `label` is the
 * specimen's name tag; `order` its place among its pack's objects;
 * `hang` how it hangs — REQUIRED since DK-3 (ICE's `TrayEntry` requires it, and a
 * default the host derived would be a guess the author never saw; the plan's
 * DK-6 input (c)): its size on the board in CSS px, the accessory, the pegs in
 * pitches from the hang point; `props` the specimen's face over the object's
 * defaults; `take` what
 * one lifted off the board is made with (absent: the object's defaults;
 * `"face"`: the specimen's props; a record: those); `local`: the specimen is
 * drawn with the kind's desk state. An object without an entry is placeable
 * but hangs nowhere. */
export const TrayEntryContribution = z
  .object({
    /** RETIRED (MK-S1, 2026-12-16) and read by nothing: the one group an object has on the pegboard is its pack, which the
     * host sets as it builds the type. A manifest that still names a category is taken as it was, its word unused. */
    category: z.string().min(1).max(PLUGIN_LIMITS.ID_MAX).optional(),
    label: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    order: z.number().finite().optional(),
    hang: z
      .object({
        w: z.number().positive(),
        h: z.number().positive(),
        accessory: z.enum(TRAY_ACCESSORIES),
        pegs: z
          .array(z.tuple([z.number(), z.number()]))
          .min(1)
          .max(8),
      })
      .passthrough(),
    props: z.record(TrayPropValue).optional(),
    take: z.union([z.literal("face"), z.record(TrayPropValue)]).optional(),
    local: z.boolean().optional(),
  })
  .passthrough();
export type TrayEntryContribution = z.infer<typeof TrayEntryContribution>;

/** The code half's door: the renderer module's NAMED EXPORT holding the object's
 * kind and what rides with it (spec §12.8 `ObjectBinding`). One name; the host
 * reads it at registration, and `check` holds it to the built module once the
 * desk is here. */
export const ObjectBindingRef = z
  .object({
    kind: z
      .string()
      .regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/, "an export name: an identifier")
      .max(PLUGIN_LIMITS.ID_MAX),
  })
  .passthrough();
export type ObjectBindingRef = z.infer<typeof ObjectBindingRef>;

/** The widget fields an object does NOT declare, each with where it went — the
 * invariants refuse them by name (a ported widget is told, never silently
 * stripped by the tolerant reader). */
export const OBJECT_RETIRED_FIELDS: Readonly<Record<string, string>> = {
  surface:
    "surface is retired on an object: its kind IS the face — the desk draws it, there is no dom or gl",
  sizeMode:
    "sizeMode is retired on an object: an object is its size (declare size; resizable is interaction.resizable)",
  preview: "preview is retired on an object: the tray draws the kind's own specimen (declare tray)",
  category: "category is retired on an object: its group on the pegboard is its pack",
  defaultSize: "defaultSize is called size on an object",
  maxSize: "maxSize never had engine support and is dropped on an object",
};

// --- a kind's agent half (OB-2; draft/thinking-objects-at-work.md §5.3, OB-L2) -------------------------------------

/** A tool's name, the one the desk's room checks a call against. */
const AgentToolName = ObjectReadInput.shape.tool;

/** How a text face is written (OB-D1). */
const AgentTextFormat = z.enum(["plain", "markdown", "code"]);

/** One face a kind offers, in the order it offers them (§4.2): what a card of the object carries. */
export const ObjectAgentFace = z
  .object({
    type: ChipType,
    /** the binding's handler for this face, and the card's name for it; `ref` and `image` need none */
    id: z.string().regex(ID_SEGMENT_RE).max(PLUGIN_LIMITS.ID_MAX).optional(),
    /** the word on its bud: "Live" · "Its words" · "Picture" */
    label: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX).optional(),
    format: AgentTextFormat.optional(),
    language: z.string().min(1).max(PLUGIN_LIMITS.ID_MAX).optional(),
    mime: z
      .string()
      .min(1)
      .max(PLUGIN_LIMITS.ID_MAX * 2)
      .optional(),
  })
  .passthrough();
export type ObjectAgentFace = z.infer<typeof ObjectAgentFace>;

/** One tool a kind gives an agent. `readOnly` decides which door it runs through: `object_read` or `object_act`. */
export const ObjectAgentTool = z
  .object({
    name: AgentToolName,
    readOnly: z.boolean(),
    destructive: z.boolean().optional(),
    description: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX),
    input: JsonSchemaObject,
    output: JsonSchemaObject.optional(),
  })
  .passthrough();
export type ObjectAgentTool = z.infer<typeof ObjectAgentTool>;

/** How an agent tool's JSON Schema is compiled: by the desk room, before a call reaches the window, and by `vibefield-plugin
 * check`, so a schema `check` passes is one the room can hold a call to. `strictSchema`: a keyword or a `format` Ajv has no
 * checker for is an error, never quietly unchecked. `addUsedSchema: false`: tools may share an `$id`. Options rather than a
 * compiler, because contracts depends on no Ajv. */
export const AGENT_TOOL_SCHEMA_AJV = {
  allErrors: false,
  strict: false,
  strictSchema: true,
  addUsedSchema: false,
} as const;

/** The most faces a kind offers (the mind map, the longest in §4.2, has four). */
const AGENT_FACES_MAX = 8;

/** A guide ships in the bundle only under `assets/` (`pack.ts`'s BUNDLE_DIRS: `dist` and `assets`). */
export const AGENT_GUIDE_DIR = "./assets/";

export const ObjectAgentHalf = z
  .object({
    /** what the kind is for, in the model's voice: `canvas_kinds` prints it */
    summary: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX),
    concurrency: ObjectConcurrency,
    faces: z.array(ObjectAgentFace).min(1).max(AGENT_FACES_MAX),
    /** a Markdown file under `assets/`, at most `OBJECT_LIMITS.GUIDE_BYTES`: the manual's prose */
    guide: RelativeAssetPath.optional(),
    tools: z.array(ObjectAgentTool).max(OBJECT_LIMITS.TOOLS_PER_KIND),
    /** The room supplies native tools. Only pages also takes over placement and the summary. */
    room: z.enum(["pages", "simulator"]).optional(),
    /** MK-S2, 2026-12-16 — one sentence to a PERSON of what their agents can do with it, as Plugins says it ("Your agents
     * can …"). `summary` above is the model's. */
    says: z.string().min(1).max(PACK_LINE_MAX).optional(),
    /** the manual's version, told to an agent beside the manual and bumped when a tool or the guide changes meaning; absent:
     * the object's `schemaVersion` */
    manual: z.number().int().positive().optional(),
    /** `false`: an agent cannot make one, only be handed it (an image is made from a person's picture). Absent: it can. */
    placeable: z.boolean().optional(),
    /** the string prop `canvas_place`'s `title` is kept in; absent: the object has nowhere to keep one, and a title is
     * refused */
    titleProp: z.string().min(1).max(PLUGIN_LIMITS.ID_MAX).optional(),
  })
  .passthrough();
export type ObjectAgentHalf = z.infer<typeof ObjectAgentHalf>;

/** The faces a binding must answer for itself: the capture door makes `image`, and `ref` is the object's own name. */
export const agentFaceHasHandler = (face: Pick<ObjectAgentFace, "type">): boolean =>
  face.type === "text" || face.type === "file" || face.type === "link";

/** Why one agent half's declaration cannot stand, each with where to look; none: it is coherent. The manifest's law reads
 * it of every object row. */
export function agentHalfProblems(half: {
  readonly faces: readonly ObjectAgentFace[];
  readonly tools: readonly ObjectAgentTool[];
  readonly room?: string | undefined;
}): readonly { readonly message: string; readonly path: readonly (string | number)[] }[] {
  const out: { message: string; path: (string | number)[] }[] = [];
  const faces = half.faces;
  const refs = faces.filter((face) => face.type === "ref").length;
  if (faces[0]?.type !== "ref" || refs !== 1)
    out.push({
      message: "a kind's agent half offers exactly one ref face, first: the object itself",
      path: ["faces"],
    });
  if (faces.filter((face) => face.type === "image").length > 1)
    out.push({ message: "a kind has one picture: at most one image face", path: ["faces"] });
  const seen = new Set<string>();
  for (const [index, face] of faces.entries()) {
    const path = ["faces", index];
    if (face.type === "session")
      out.push({ message: "a session is an agent's card, never a kind's face", path });
    if (agentFaceHasHandler(face) && (face.id === undefined || face.label === undefined))
      out.push({ message: `a ${face.type} face needs an id and a label`, path });
    if (face.id !== undefined) {
      if (seen.has(face.id)) out.push({ message: `duplicate face id ${face.id}`, path });
      seen.add(face.id);
    }
    if (face.format !== undefined && face.type !== "text")
      out.push({ message: "only a text face has a format", path });
    if (face.language !== undefined && face.format !== "code")
      out.push({ message: "only a code face has a language", path });
    if (face.mime !== undefined && face.type !== "file")
      out.push({ message: "only a file face has a mime type", path });
  }
  // R-2: a kind whose tools are a room's rows has none of its own to declare
  if (half.room !== undefined && half.tools.length > 0)
    out.push({
      message: `a kind whose tools are the ${half.room} room's rows declares none of its own`,
      path: ["tools"],
    });
  // R-2 (2026-11-19): nor a face a handler fills: its binding carries no agent to fill one (object-agent-room-bound)
  if (half.room !== undefined)
    for (const [index, face] of faces.entries())
      if (agentFaceHasHandler(face))
        out.push({
          message: `a kind whose tools are the ${half.room} room's rows offers no ${face.type} face: no handler fills it`,
          path: ["faces", index],
        });
  const names = new Set<string>();
  for (const [index, tool] of half.tools.entries()) {
    const path = ["tools", index];
    if (names.has(tool.name)) out.push({ message: `duplicate tool name ${tool.name}`, path });
    names.add(tool.name);
    if (tool.readOnly && tool.destructive === true)
      out.push({ message: `read-only tool ${tool.name} cannot be destructive`, path });
  }
  return out;
}

/** WO-1, 2026-11-27 — where an object of a kind runs: on every desktop that shows its board, or only on the one that
 * made it (`ObjectContribution.lives`). */
export const ObjectLives = z.enum(["everywhere", "where-made"]);
export type ObjectLives = z.infer<typeof ObjectLives>;

/** WO-1, 2026-11-27 — what a desktop draws for a where-made object that lives on another one: the kit's placeholder, or
 * the kind's own face for other desktops (`ObjectContribution.elsewhere`). */
export const ObjectElsewhere = z.enum(["placeholder", "own"]);
export type ObjectElsewhere = z.infer<typeof ObjectElsewhere>;

export const ObjectContribution = z
  .object({
    type: z.string().max(PLUGIN_LIMITS.ID_MAX * 2),
    title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),

    schemaVersion: z.number().int().positive(),
    /** the size a new one spawns at, world units (`defineObject({ size })`) */
    size: SizeSpec,
    minSize: SizeSpec.optional(),

    interaction: InteractionFlags.optional(),
    container: ContainerSpec.optional(),
    /** what the object PROVIDES — the desk places by these keys, never by type:
     * `desk.object` lies on the desk, `desk.containable` goes into a mini mat,
     * `desk.pinnable` pins to a calendar's day (ICE design-016 K8a). */
    provides: z.array(z.string()).max(16).optional(),
    /** recorded and carried; nothing draws a wire on the desk until STRING. */
    ports: PortSpecs.optional(),

    props: z.record(PropSpec).optional().default({}),
    groups: z.record(z.array(z.string()).min(1)).optional().default({}),
    behaviors: z.array(WidgetBehaviorAttachment).max(PLUGIN_LIMITS.WIDGET_BEHAVIORS_MAX).optional(),

    tray: TrayEntryContribution.optional(),
    /** MK-S2, 2026-12-16 — for an object that hangs on no hook (no `tray`): one sentence of how one comes to the desk
     * ("Drop or paste a picture on the desk."), which Plugins says in the place of its act */
    arrives: z.string().min(1).max(PACK_LINE_MAX).optional(),
    /** what an agent can do with it (§5.3); absent: agents can place and name it, nothing more */
    agent: ObjectAgentHalf.optional(),
    /** OB-D16 — its likeness, cut to its shape, worn by a Godview pane whose agent holds it (`stickers.ts`) */
    sticker: ObjectSticker.optional(),
    /** CF, 2026-12-16 — its card in the hand: the stock it is printed on, from the book; absent: the house paper */
    card: ObjectCard.optional(),
    /** WO-1, 2026-11-27 — where its objects run. `everywhere` (absent means it, as for every kind before it): each
     * desktop that shows the board mounts the kind's face from the board's document. `where-made`: the host runs an
     * object only on the desktop that made it, and every other desktop draws what `elsewhere` says in its place and
     * size. Read onto the window's type definition and fieldd's kind (`whereMade`); nothing draws or refuses by it
     * until WO-4. */
    lives: ObjectLives.optional(),
    /** WO-1, 2026-11-27 — a where-made kind's alone: what another desktop draws for one of its objects. `placeholder`
     * (absent means it): the kit's card naming the kind and the desktop it lives on. `own`: the kind's own face for
     * other desktops, handed only the props that travel. Read as `lives` is; nothing draws either yet. */
    elsewhere: ObjectElsewhere.optional(),
    /** WO-1, 2026-11-27 — a where-made kind's alone: the declared props that go with the board, each once. The
     * object's place and size always go; every other prop stays on the desktop it lives on. Absent, only the place
     * and size go. Read as `lives` is; until the host keeps them apart, every prop still goes with the board. */
    travels: z.array(z.string()).max(PLUGIN_LIMITS.PROPS_MAX).optional(),
    binding: ObjectBindingRef,
  })
  .passthrough();
export type ObjectContribution = z.infer<typeof ObjectContribution>;

/** WO-1, 2026-11-27 — a where-made kind's three facts as its readers carry them, the contract's defaults filled. */
export interface WhereMade {
  readonly lives: "where-made";
  readonly elsewhere: ObjectElsewhere;
  readonly travels: readonly string[];
}

/** WO-1, 2026-11-27 — the one reading of where a kind's objects live, which the window's type definition and fieldd's
 * kind both take: undefined for a kind that lives everywhere, said or not; for a where-made kind its `elsewhere` and
 * `travels`, absent meaning the kit's placeholder and the object's place and size alone. */
export function whereMade(
  row: Pick<ObjectContribution, "lives" | "elsewhere" | "travels">,
): WhereMade | undefined {
  if (row.lives !== "where-made") return undefined;
  return {
    lives: "where-made",
    elsewhere: row.elsewhere ?? "placeholder",
    travels: row.travels ?? [],
  };
}

/** DK-0f (2026-10-02): the ICE 0.11 build drew widgets, so every host door refused
 * to ACTIVATE a plugin that declared object kinds with this one stable code and
 * sentence — fieldd's loader (an `incompatible` row, `PLUGIN_INCOMPATIBLE`),
 * `vibefield-plugin check` (the activation row), the renderer's registry (a
 * thrown registration). DK-2 (desk/landing, ICE 0.14.0) FLIPPED all three OFF:
 * the desk draws objects, so no door reads this any more. The code stays
 * enumerated for the record (the refusal catalog keeps its row); nothing on
 * this build says it. */
export const OBJECTS_NEED_DESK = {
  code: "objects-need-desk",
  message: "object kinds need the desk; this build draws widgets",
} as const;

/** Does this manifest (or sanitized record) declare object kinds? The predicate
 * the three doors shared while they refused objects (DK-0f); kept for callers that
 * branch on the object door. */
export function declaresObjects(
  contributes:
    | { readonly objects?: readonly unknown[] | undefined; readonly [key: string]: unknown }
    | undefined,
): boolean {
  return (contributes?.objects?.length ?? 0) > 0;
}

// --- other contributions (spec §8.3–§8.8) -------------------------------------

export const CommandContribution = z
  .object({
    id: z.string().max(PLUGIN_LIMITS.ID_MAX * 2),
    title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
    icon: RelativeAssetPath.optional(),
    placements: z.array(CommandPlacementSpec).min(1),
    args: JsonSchemaObject.optional(),
  })
  .passthrough();
export type CommandContribution = z.infer<typeof CommandContribution>;

export const SurfaceContribution = z
  .object({
    id: z.string().max(PLUGIN_LIMITS.ID_MAX * 2),
    title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    // `hud.side-panel` retired with the one plugin that filled it (FL-2, 2026-11-09), and with it
    // the contribution's `icon`, which only that slot's toggle ever read.
    slot: z.enum(["hud.attention", "hud.panel", "godview.row", "godview.lens"]),
    order: z.number().optional(),
  })
  .passthrough();
export type SurfaceContribution = z.infer<typeof SurfaceContribution>;

// --- BP-S6 (2026-11-27): the settings rows that keep no value ----------------
//
// DESIGN.md §8 "Its settings", "Two more kinds of row" (BP-D21 A): until BP-S6 a row was a value the plugin stores.
// Two more kinds stand beside them, drawn by the app for every plugin: a LIST the plugin keeps, each item with its
// acts, and an ACT that asks first. Each declares what serves it, and the page reads only that, never which plugin it
// draws: a method of the plugin's own service, or the host, for a power the plugin asks for (the Browser's
// `surface.browser`: its profiles and their clearing are main's). Nothing here is stored, so fieldd's settings store
// never reads these rows (it reads `properties` alone).

/** A settings row's id, a list's item act's id: one segment, as a service method's name. */
const SettingsRowId = z.string().regex(ID_SEGMENT_RE).max(PLUGIN_LIMITS.ID_MAX);

/** What serves a row that keeps no value: `service`, a method the plugin's own `contributes.services` declare
 * (`x.<pluginId>.<name>`), sent `SettingsRowRequest`s; or the host, for `power`, a capability the manifest asks for,
 * by `source`, the host's name for what it serves under that power. One or the other, never both. */
export const SettingsRowServer = z.union([
  z
    .object({
      service: z
        .string()
        .regex(/^x\./)
        .max(PLUGIN_LIMITS.ID_MAX * 2),
    })
    .passthrough(),
  z.object({ power: CapabilityId, source: SettingsRowId }).passthrough(),
]);
export type SettingsRowServer = { service: string } | { power: string; source: string };

/** What an act that asks first says before it acts, in place (RemoveQuestion's pattern): its `line`, what it does, over
 * Cancel and `confirm`, the act's word without its ellipsis (§9). In an item's act, `{name}` stands for the item's name. */
export const SettingsAsk = z
  .object({
    line: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX),
    confirm: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
  })
  .passthrough();
export interface SettingsAsk {
  line: string;
  confirm: string;
}

/** One act each item of a list may take: its id (the server's name for it), its word, its ask, whether it destroys
 * (its confirm then trails in the danger ink), and whether it takes the item off the list (`removes`: it stands in the
 * danger ink on its item, as Delete… does). Which items take it is the server's to say. */
export const SettingsItemAct = z
  .object({
    id: SettingsRowId,
    act: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    ask: SettingsAsk,
    destroys: z.boolean(),
    removes: z.boolean().optional(),
  })
  .passthrough();
export interface SettingsItemAct {
  id: string;
  act: string;
  ask: SettingsAsk;
  destroys: boolean;
  removes?: boolean | undefined;
}

const settingsRowBase = {
  id: SettingsRowId,
  title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
  description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
  servedBy: SettingsRowServer,
};

/** A list the plugin keeps: its items are its server's, each with the `itemActs` it takes, and under the list its own
 * act, `add`, which asks for a new item's name (`confirm`, the word that makes it). */
export const SettingsListRow = z
  .object({
    ...settingsRowBase,
    kind: z.literal("list"),
    itemActs: z.array(SettingsItemAct).max(4).optional(),
    add: z
      .object({
        act: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
        confirm: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export interface SettingsListRow {
  kind: "list";
  id: string;
  title: string;
  description?: string | undefined;
  servedBy: SettingsRowServer;
  itemActs?: SettingsItemAct[] | undefined;
  add?: { act: string; confirm: string } | undefined;
}

/** One act that asks first: its word at the row's end, its ask, and whether it destroys. */
export const SettingsActRow = z
  .object({
    ...settingsRowBase,
    kind: z.literal("act"),
    act: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    ask: SettingsAsk,
    destroys: z.boolean(),
  })
  .passthrough();
export interface SettingsActRow {
  kind: "act";
  id: string;
  title: string;
  description?: string | undefined;
  servedBy: SettingsRowServer;
  act: string;
  ask: SettingsAsk;
  destroys: boolean;
}

/** A row that keeps no value: a list or an act. Annotated by its two kinds' interfaces (above, the shapes parsed, less
 * the fields a tolerant reader keeps unread): with the rows inside it, every record that carries a plugin's settings
 * (the registry's `PluginRecord`) crossed tsc's serialization cap (TS7056, the P0 lesson), and an interface is printed
 * by its name. */
export const SettingsRowContribution: z.ZodType<
  SettingsListRow | SettingsActRow,
  z.ZodTypeDef,
  unknown
> = z.discriminatedUnion("kind", [SettingsListRow, SettingsActRow]);
export type SettingsRowContribution = z.infer<typeof SettingsRowContribution>;

/**
 * BP mend 3 (2026-11-28; DESIGN.md §9 "The Browser's rows", their questions) — THE HOST PINS THE WORDS OF A ROW IT SERVES.
 * A row the host serves for a power acts on what the host keeps (the Browser's: main's browser profiles), so what it says
 * is the host's to say, never a manifest's: a plugin holding `surface.browser` could otherwise put main's Clear all and
 * Delete… under words of its own ("Refresh…", in no danger ink). For each power and source the host serves, its title,
 * its line, its act word, its ask's line and confirm, whether it destroys and (an item's act) whether it removes, and a
 * list's add, are these. A manifest may PLACE such a row (its id, its place among the rows, the power and source), never
 * WORD it: the law refuses a row whose words differ from these, or one for a source the host does not serve, and the page
 * draws these whatever a record carries.
 */
export const HOST_SERVED_ROWS: Readonly<
  Record<
    string,
    Readonly<
      Record<
        string,
        Omit<SettingsListRow, "id" | "servedBy"> | Omit<SettingsActRow, "id" | "servedBy">
      >
    >
  >
> = {
  "surface.browser": {
    profiles: {
      kind: "list",
      title: "Browser profiles",
      description: "Each keeps its own sign-ins and site data, on this Mac.",
      itemActs: [
        {
          id: "clear",
          act: "Clear data…",
          ask: {
            line: "This signs {name} out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
            confirm: "Clear data",
          },
          destroys: true,
        },
        {
          id: "delete",
          act: "Delete…",
          ask: {
            line: "This deletes {name} and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
            confirm: "Delete",
          },
          destroys: true,
          removes: true,
        },
      ],
      add: { act: "New browser profile…", confirm: "Create" },
    },
    "clear-all": {
      kind: "act",
      title: "Clear all browsing data",
      description: "Signs every profile out of every site, open or not.",
      act: "Clear all data…",
      ask: {
        line: "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
        confirm: "Clear all data",
      },
      destroys: true,
    },
  },
};

/** BP mend 3 — the host's words for the row it serves for `power` by `source`, or undefined: it serves none there. */
export function hostServedRow(
  power: string,
  source: string,
): (typeof HOST_SERVED_ROWS)[string][string] | undefined {
  const sources = Object.hasOwn(HOST_SERVED_ROWS, power) ? HOST_SERVED_ROWS[power] : undefined;
  return sources !== undefined && Object.hasOwn(sources, source) ? sources[source] : undefined;
}

/** BP mend 4 (2026-11-29) — the object type whose plugin's page the host places the rows it serves for `power` on: the
 * Browser's own kind for `surface.browser`. A plugin that asks the power and contributes no such kind places none (it
 * would draw main's Clear all and Delete… on its own page). Undefined: the host serves no row for it. */
export const HOST_SERVED_KINDS: Readonly<Record<string, string>> = {
  "surface.browser": BROWSER_PANE_TYPE,
};

/** BP mend 4 — the kind the rows served for `power` belong to, or undefined. */
export function hostServedKind(power: string): string | undefined {
  return Object.hasOwn(HOST_SERVED_KINDS, power) ? HOST_SERVED_KINDS[power] : undefined;
}

/** BP mend 3 — a declared row's words, as the host pins them: what a manifest may not change (its id and server aside). */
export function rowWords(row: Record<string, unknown>): string {
  const act = (a: Record<string, unknown>) => {
    const ask = (a["ask"] ?? {}) as Record<string, unknown>;
    return {
      id: a["id"],
      act: a["act"],
      ask: { line: ask["line"], confirm: ask["confirm"] },
      destroys: a["destroys"],
      removes: a["removes"] === true,
    };
  };
  const add = row["add"] as Record<string, unknown> | undefined;
  return JSON.stringify(
    row["kind"] === "act"
      ? {
          kind: "act",
          title: row["title"],
          description: row["description"] ?? null,
          ...act(row),
          id: undefined,
        }
      : {
          kind: row["kind"],
          title: row["title"],
          description: row["description"] ?? null,
          itemActs: ((row["itemActs"] ?? []) as Record<string, unknown>[]).map(act),
          add: add === undefined ? null : { act: add["act"], confirm: add["confirm"] },
        },
  );
}

/** What the page sends a row's service method (`servedBy.service`): `read` a list's items; `act` one of its acts, on
 * an item of a list or (with no `item`) the act row's own; `add` a list's new item by its name. `row` names the row, so
 * one method may serve several. */
export const SettingsRowRequest = z.discriminatedUnion("op", [
  z.object({ op: z.literal("read"), row: SettingsRowId }).strict(),
  z
    .object({
      op: z.literal("act"),
      row: SettingsRowId,
      act: SettingsRowId,
      item: z.string().min(1).max(128).optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal("add"),
      row: SettingsRowId,
      name: z.string().trim().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    })
    .strict(),
]);
export type SettingsRowRequest = z.infer<typeof SettingsRowRequest>;

/** One item of a list, as its service reads it: its id (sent back with an act), its name, the line under it, and the
 * ids of the declared item acts it takes. */
export const SettingsRowItem = z
  .object({
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    line: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
    acts: z.array(SettingsRowId).max(4).default([]),
  })
  .passthrough();
export type SettingsRowItem = z.infer<typeof SettingsRowItem>;

/** What a service answers a `read`: the list's items, in the order they stand. */
export const SettingsRowItems = z
  .object({ items: z.array(SettingsRowItem).max(256) })
  .passthrough();
export type SettingsRowItems = z.infer<typeof SettingsRowItems>;

/** What a service answers an `act` or an `add` it did: what to say under its row, in the plugin's own words, or none.
 * A refusal is the method's error, said in the page's own words (§9), never its text. */
export const SettingsRowDone = z
  .object({ said: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional() })
  .passthrough();
export type SettingsRowDone = z.infer<typeof SettingsRowDone>;

export const SettingsContribution = z
  .object({
    properties: z.record(
      z
        .object({
          title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
          description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
          scope: z.enum(["user", "device", "secret"]),
          schema: JsonSchemaObject,
        })
        .passthrough(),
    ),
    /** BP-S6: the rows that keep no value, drawn after the values in this order */
    rows: z.array(SettingsRowContribution).max(8).optional(),
  })
  .passthrough();
export type SettingsContribution = z.infer<typeof SettingsContribution>;

const serviceMethodBase = {
  /** suffix, not full method — the full method is `<namespace>.<name>` */
  name: z.string().regex(ID_SEGMENT_RE).max(PLUGIN_LIMITS.ID_MAX),
  requiredCapability: CapabilityId,
  idempotent: z.boolean(),
  /** v1: dynamic methods never federate (spec §14.6); expansion is a design decision */
  locality: z.literal("local"),
  input: JsonSchemaObject,
  description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
};

export const ServiceMethodContribution = z.discriminatedUnion("kind", [
  z
    .object({ ...serviceMethodBase, kind: z.literal("query"), output: JsonSchemaObject })
    .passthrough(),
  z
    .object({ ...serviceMethodBase, kind: z.literal("mutation"), output: JsonSchemaObject })
    .passthrough(),
  z
    .object({
      ...serviceMethodBase,
      kind: z.literal("subscription"),
      snapshot: JsonSchemaObject,
      delta: JsonSchemaObject,
    })
    .passthrough(),
]);
export type ServiceMethodContribution = z.infer<typeof ServiceMethodContribution>;

export const ServiceContribution = z
  .object({
    namespace: z.string().regex(/^x\./, "dynamic services live under x.<pluginId>"),
    methods: z.array(ServiceMethodContribution).min(1).max(PLUGIN_LIMITS.SERVICE_METHODS_MAX),
  })
  .passthrough();
export type ServiceContribution = z.infer<typeof ServiceContribution>;

export const McpContribution = z
  .object({
    tools: z
      .array(
        z
          .object({
            name: z.string().regex(ID_SEGMENT_RE),
            title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
            description: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX),
            method: z.string().regex(/^x\./),
          })
          .passthrough(),
      )
      .max(32)
      .optional(),
    servers: z
      .array(
        z
          .object({
            id: z.string().regex(ID_SEGMENT_RE),
            transport: z.discriminatedUnion("kind", [
              z
                .object({
                  kind: z.literal("stdio"),
                  executable: z.string().min(1).max(PLUGIN_LIMITS.PATH_MAX),
                  args: z.array(z.string().max(PLUGIN_LIMITS.PATH_MAX)).max(32).optional(),
                  cwdSetting: z.string().max(PLUGIN_LIMITS.ID_MAX).optional(),
                })
                .passthrough(),
              z
                .object({
                  kind: z.literal("http"),
                  urlSetting: z.string().max(PLUGIN_LIMITS.ID_MAX),
                  authSecretSetting: z.string().max(PLUGIN_LIMITS.ID_MAX).optional(),
                })
                .passthrough(),
            ]),
            autoStart: z.boolean().optional(),
          })
          .passthrough(),
      )
      .max(16)
      .optional(),
  })
  .passthrough();
export type McpContribution = z.infer<typeof McpContribution>;

export const PluginCapabilityContribution = z
  .object({
    id: z.string().refine(isCustomCapabilityId, "custom capabilities are x.<pluginId>.<name>"),
    title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
    description: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX),
    risk: z.enum(["read", "write", "execute", "sensitive"]),
  })
  .passthrough();
export type PluginCapabilityContribution = z.infer<typeof PluginCapabilityContribution>;

// --- the manifest (spec §7.1) -------------------------------------------------

/** The `contributes` block, named (DK-0f: with `objects` beside the then-live
 * `widgets` the INFERRED manifest type crossed tsc's serialization cap — TS7056,
 * the P0 lesson repeating — so the block and the manifest shape below carry
 * explicit annotations; a named reference stays compact). */
const PluginContributesFields = {
  capabilities: z
    .array(PluginCapabilityContribution)
    .max(PLUGIN_LIMITS.CAPABILITIES_MAX)
    .optional(),
  /** Explicit tombstone (DK-8): the widget contribution is RETIRED — refused with
   * `widgets-contribution-retired`, pointing at `objects`. A face on the desk is
   * an object kind; an old manifest that still says `widgets` is told where its
   * rows went rather than read as an unknown key. */
  widgets: z.never().optional(),
  /** DK-0f: object kinds on the desk — the canvas's one face since DK-8. */
  objects: z.array(ObjectContribution).max(PLUGIN_LIMITS.OBJECTS_MAX).optional(),
  /** Explicit tombstone: the former scheduler-shaped contribution was
   * never consumed and is superseded by the ICE behavior contract. */
  systems: z.never().optional(),
  behaviors: z.array(BehaviorContribution).max(PLUGIN_LIMITS.BEHAVIORS_MAX).optional(),
  commands: z.array(CommandContribution).max(PLUGIN_LIMITS.COMMANDS_MAX).optional(),
  surfaces: z.array(SurfaceContribution).max(PLUGIN_LIMITS.SURFACES_MAX).optional(),
  settings: SettingsContribution.optional(),
  services: z.array(ServiceContribution).max(8).optional(),
  mcp: McpContribution.optional(),
};
export const PluginContributes: z.ZodObject<typeof PluginContributesFields, "passthrough"> = z
  .object(PluginContributesFields)
  .passthrough();
export type PluginContributes = z.infer<typeof PluginContributes>;

const PluginManifestV1Fields = {
  manifestVersion: z.literal(1),

  id: PluginId,
  version: SemverString,
  title: z.string().min(1).max(PLUGIN_LIMITS.TITLE_MAX),
  description: z.string().max(PLUGIN_LIMITS.TEXT_MAX).optional(),
  icon: RelativeAssetPath.optional(),

  engines: z
    .object({
      app: z.string().min(1).max(64),
      contracts: z.string().min(1).max(64),
      platforms: z
        .array(z.enum(["darwin", "linux", "win32"]))
        .min(1)
        .optional(),
    })
    .passthrough(),

  entries: z
    .object({
      renderer: RelativeModulePath.optional(),
      service: RelativeModulePath.optional(),
    })
    .passthrough()
    .optional(),

  /** applies only to entries.service; default "worker" */
  host: z.enum(["worker", "process"]).optional(),

  activation: z.array(ActivationEvent).max(PLUGIN_LIMITS.ACTIVATION_MAX),
  backgroundReason: z.string().min(1).max(PLUGIN_LIMITS.TEXT_MAX).optional(),
  capabilities: z.array(CapabilityId).max(PLUGIN_LIMITS.CAPABILITIES_MAX),

  contributes: PluginContributes.optional(),

  /** MK-S2, 2026-12-16 — the pack's picture: its objects laid out on the desk's mat (`pack-picture.ts`). Absent: Plugins
   * shows its objects' names. */
  picture: PackPicture.optional(),
};

/** The structural shape (exported so declaration emit can reference it by name;
 * the validating export below layers the §7.1 cross-field invariants on top). */
export const PluginManifestV1Shape: z.ZodObject<typeof PluginManifestV1Fields, "passthrough"> = z
  .object(PluginManifestV1Fields)
  .passthrough();

function dupes(ids: string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const id of ids) (seen.has(id) ? out : seen).add(id);
  return [...out];
}

/** Owned-name rule: `<pluginId>` itself (an object type) or `<pluginId>.<one segment>`.
 *
 * Exported since TP-S2b-widget, when the host's BUILT-IN widget door held its own
 * rows to this same rule (that door retired with `contributes.widgets` at DK-8);
 * create-plugin's planner states it too. One namespace law, one implementation. */
export function isOwnedName(id: string, name: string, allowBare: boolean): boolean {
  if (allowBare && name === id) return true;
  if (!name.startsWith(`${id}.`)) return false;
  return ID_SEGMENT_RE.test(name.slice(id.length + 1));
}

export const PluginManifestV1: z.ZodEffects<typeof PluginManifestV1Shape> =
  PluginManifestV1Shape.superRefine((m, ctx) => {
    const issue = (
      message: string,
      path: (string | number)[] = [],
      pluginIssueCode?: PluginManifestIssueCode,
    ) =>
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message,
        path,
        ...(pluginIssueCode !== undefined ? { params: { pluginIssueCode } } : {}),
      });
    const c = m.contributes ?? {};
    const caps = new Set(m.capabilities);
    const hasRenderer = m.entries?.renderer !== undefined;
    const hasService = m.entries?.service !== undefined;

    // entry requirements (§7.1 invariants)
    const rendererNeeds = [
      c.objects?.length ? "objects" : null,
      c.commands?.length ? "commands" : null,
      c.surfaces?.length ? "surfaces" : null,
      c.behaviors?.length ? "behaviors" : null,
    ].filter((x) => x !== null);
    if (rendererNeeds.length > 0 && !hasRenderer)
      issue(`${rendererNeeds.join("/")} require entries.renderer`, ["entries"]);
    if ((c.services?.length || c.mcp?.tools?.length) && !hasService)
      issue("dynamic services and contributed MCP tools require entries.service", ["entries"]);
    if (m.host !== undefined && !hasService)
      issue("host is invalid without entries.service", ["host"]);

    // capability requirements
    if (c.services?.length && !caps.has("services.provide"))
      issue("declaring dynamic services requires the services.provide capability", [
        "capabilities",
      ]);
    // BP-S6: a value the plugin reads from code; the rows that keep no value (`settings.rows`) are read by no code
    const settingValues = Object.keys(c.settings?.properties ?? {}).length > 0;
    if (settingValues && (hasRenderer || hasService) && !caps.has("storage.self"))
      issue("settings access from code requires the storage.self capability", ["capabilities"]);
    if (c.behaviors?.length && !caps.has("canvas.write"))
      issue("canvas behaviors require the canvas.write capability", ["capabilities"]);
    if (c.mcp?.tools?.length && !caps.has("mcp.contribute"))
      issue("contributed MCP tools require the mcp.contribute capability", ["capabilities"]);
    if (c.mcp?.servers?.length && !caps.has("mcp.consume"))
      issue("declared MCP servers require the mcp.consume capability", ["capabilities"]);
    for (const s of c.mcp?.servers ?? []) {
      if (s.transport.kind === "stdio" && !caps.has("process.spawn"))
        issue("stdio MCP servers require the process.spawn capability", ["capabilities"]);
      if (s.autoStart === true && !caps.has("background"))
        issue("autoStart MCP servers require the background capability", ["capabilities"]);
    }

    // onStartup (§8.1)
    if (m.activation.includes("onStartup")) {
      if (!hasService) issue("onStartup requires entries.service", ["activation"]);
      if (!caps.has("background"))
        issue("onStartup requires the background capability", ["capabilities"]);
      if (m.backgroundReason === undefined)
        issue("onStartup requires a non-empty backgroundReason", ["backgroundReason"]);
    }

    // MK-S2: the picture places what the manifest declares, on a mat of its own size
    if (m.picture !== undefined)
      for (const problem of packPictureProblems(
        m.picture,
        (c.objects ?? []).map((o) => o.type),
      ))
        issue(problem.message, ["picture", ...problem.path]);

    // ownership + uniqueness per collection (§6.2 — exact names, never split)
    const objectTypes = (c.objects ?? []).map((o) => o.type);
    for (const o of c.objects ?? [])
      if (!isOwnedName(m.id, o.type, true) && !keepsOlderName(m.id, o.type))
        issue(`object type ${o.type} must be ${m.id} or ${m.id}.<name>`, [
          "contributes",
          "objects",
        ]);
    for (const [label, ids] of [
      ["object types", objectTypes],
      ["command ids", (c.commands ?? []).map((x) => x.id)],
      ["surface ids", (c.surfaces ?? []).map((x) => x.id)],
      ["capability ids", (c.capabilities ?? []).map((x) => x.id)],
    ] as const) {
      const d = dupes([...ids]);
      if (d.length > 0) issue(`duplicate ${label}: ${d.join(", ")}`, ["contributes"]);
    }
    for (const x of c.commands ?? [])
      if (!isOwnedName(m.id, x.id, false))
        issue(`command ${x.id} must be ${m.id}.<name>`, ["contributes", "commands"]);
    for (const x of c.surfaces ?? [])
      if (!isOwnedName(m.id, x.id, false))
        issue(`surface ${x.id} must be ${m.id}.<name>`, ["contributes", "surfaces"]);
    const behaviorLocalName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
    const behaviorIds = new Set<string>();
    let ephemeralPresenceBytes = 0;
    for (const [index, behavior] of (c.behaviors ?? []).entries()) {
      const prefix = `${m.id}:`;
      const local = behavior.id.startsWith(prefix) ? behavior.id.slice(prefix.length) : "";
      if (!behavior.id.startsWith(prefix) || !behaviorLocalName.test(local)) {
        issue(`behavior id must be ${m.id}:<localName>`, ["contributes", "behaviors", index, "id"]);
      }
      if (behaviorIds.has(behavior.id)) {
        issue(`duplicate behavior id ${behavior.id}`, ["contributes", "behaviors", index, "id"]);
      }
      behaviorIds.add(behavior.id);
      if (behavior.definition.store === "ephemeral") {
        const claim = behavior.definition.maxFacetBytes;
        if (claim !== undefined) {
          ephemeralPresenceBytes += claim + PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_ENVELOPE_BYTES;
        }
      }
    }
    if (ephemeralPresenceBytes > PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_WINDOW_BYTES) {
      issue(
        `plugin ephemeral behavior charge is ${ephemeralPresenceBytes} bytes, over the ${PLUGIN_LIMITS.BEHAVIOR_EPHEMERAL_WINDOW_BYTES}-byte window`,
        ["contributes", "behaviors"],
        "behavior-presence-budget-exceeded",
      );
    }
    for (const x of c.capabilities ?? [])
      if (!isOwnedName(`x.${m.id}`, x.id, false))
        issue(`custom capability ${x.id} must be x.${m.id}.<name>`, [
          "contributes",
          "capabilities",
        ]);

    // objects: props/groups/ports coherence (§8.2) — the DURABLE half's law
    // (DK-0f wrote it once for widgets and objects; the widgets retired at DK-8)
    const behaviorRows = new Map((c.behaviors ?? []).map((row) => [row.id, row] as const));
    const durableHalf = (w: ObjectContribution, path: (string | number)[]): void => {
      const propNames = Object.keys(w.props);
      if (propNames.length > PLUGIN_LIMITS.PROPS_MAX) issue("too many props", path);
      // Explicit groups: names are DURABLE component suffixes (`${type}:${name}`),
      // membership disjoint, members declared. Ungrouped props auto-join the
      // engine's "props" default group, so absence of groups is normal.
      const grouped = new Map<string, number>();
      for (const [gname, members] of Object.entries(w.groups)) {
        if (!ID_SEGMENT_RE.test(gname))
          issue(`group name ${gname} must match [a-z][a-z0-9-]*`, path);
        for (const name of members) {
          if (!propNames.includes(name)) issue(`group names undeclared prop ${name}`, path);
          const n = (grouped.get(name) ?? 0) + 1;
          grouped.set(name, n);
          if (n > 1) issue(`prop ${name} appears in more than one group`, path);
        }
      }
      // WO-1 (2026-11-27): where its objects live. What travels names declared props, each once; it and `elsewhere`
      // are a where-made kind's alone, and a where-made kind that names nothing sends only its place and size
      const travelling = new Set<string>();
      for (const [index, name] of (w.travels ?? []).entries()) {
        if (!propNames.includes(name))
          issue(`travels names undeclared prop ${name}`, [...path, "travels", index]);
        else if (travelling.has(name))
          issue(`travels names prop ${name} more than once`, [...path, "travels", index]);
        travelling.add(name);
      }
      if (w.lives !== "where-made") {
        if (w.elsewhere !== undefined)
          issue("only a kind that lives where-made has an elsewhere", [...path, "elsewhere"]);
        if (w.travels !== undefined)
          issue("only a kind that lives where-made names what travels", [...path, "travels"]);
      }
      for (const [name, spec] of Object.entries(w.props)) {
        if (spec.mutable === false && grouped.has(name))
          issue(`immutable prop ${name} must not belong to a conflict group`, path);
        if (
          spec.kind === "enum" &&
          spec.default !== undefined &&
          !spec.options.includes(spec.default)
        )
          issue(`enum default ${spec.default} not in options for prop ${name}`, path);
        if (spec.kind === "number" && spec.default !== undefined) {
          if (spec.min !== undefined && spec.default < spec.min)
            issue(`number default below min for prop ${name}`, path);
          if (spec.max !== undefined && spec.default > spec.max)
            issue(`number default above max for prop ${name}`, path);
        }
        if (
          spec.kind === "string" &&
          spec.default !== undefined &&
          spec.maxLength !== undefined &&
          spec.default.length > spec.maxLength
        )
          issue(`string default exceeds maxLength for prop ${name}`, path);
      }
      const portIds = (w.ports ?? []).map((p) => p.id);
      const pd = dupes(portIds);
      if (pd.length > 0) issue(`duplicate port ids: ${pd.join(", ")}`, path);

      const attached = new Set<string>();
      for (const [attachmentIndex, attachment] of (w.behaviors ?? []).entries()) {
        const attachmentPath = [...path, "behaviors", attachmentIndex];
        if (attached.has(attachment.id)) {
          issue(`duplicate attachment ${attachment.id}`, [...attachmentPath, "id"]);
        }
        attached.add(attachment.id);
        const declaration = behaviorRows.get(attachment.id);
        if (declaration === undefined) {
          issue("attachment names no same-plugin behavior", [...attachmentPath, "id"]);
          continue;
        }
        if (declaration.definition.store === "ephemeral") {
          issue("ephemeral behaviors cannot ride an object", [...attachmentPath, "id"]);
        }
        const fields = new Map(
          declaration.definition.schema.map((field) => [field.name, field.spec] as const),
        );
        for (const [name, value] of Object.entries(attachment.data ?? {})) {
          const spec = fields.get(name);
          if (spec === undefined) {
            issue("undeclared behavior data field", [...attachmentPath, "data", name]);
          } else if (!behaviorAttachmentValueMatches(spec, value)) {
            issue("value does not match behavior schema", [...attachmentPath, "data", name]);
          }
        }
      }
    };
    for (const [oi, o] of (c.objects ?? []).entries()) {
      const path = ["contributes", "objects", oi];
      durableHalf(o, path);
      // a widget's view fields are refused BY NAME on an object (the tolerant
      // reader would otherwise keep them silently, and a ported widget would
      // never learn what moved)
      for (const [field, why] of Object.entries(OBJECT_RETIRED_FIELDS))
        if (Object.hasOwn(o, field)) issue(why, [...path, field]);
      // the keyboard claim, refused by name where it was declared (PT-2: ICE 0.16 throws on it at definition)
      const flags = o.interaction;
      if (flags !== undefined)
        for (const [field, why] of Object.entries(INTERACTION_RETIRED_FIELDS))
          if (Object.hasOwn(flags, field)) issue(why, [...path, "interaction", field]);
      // OB-2 — the agent half's own law, and a guide that can ship: `pack.ts` bundles only `dist` and `assets`
      if (o.agent !== undefined) {
        for (const problem of agentHalfProblems(o.agent))
          issue(problem.message, [...path, "agent", ...problem.path]);
        // R-2 (2026-11-19): a room answers only for the kind its own rows name (the tool catalog's `object`)
        const room = o.agent.room;
        if (room !== undefined) {
          const owners = [
            ...new Set(TOOLS.flatMap((t) => (t.family === room && t.object ? [t.object] : []))),
          ];
          if (!owners.includes(o.type))
            issue(
              `the ${room} room's tools are ${owners.join(", ")}'s: only that kind names the room`,
              [...path, "agent", "room"],
            );
        }
        if (o.agent.guide !== undefined && !o.agent.guide.startsWith(AGENT_GUIDE_DIR))
          issue(`an agent guide must live under ${AGENT_GUIDE_DIR}: only that folder ships`, [
            ...path,
            "agent",
            "guide",
          ]);
        // a title is kept in a prop of the kind's own; the engine's objects keep theirs in the engine's, declared there
        const titled = o.agent.titleProp;
        if (titled !== undefined && !isEngineObject(o.type) && o.props[titled]?.kind !== "string")
          issue(`titleProp ${titled} is not a string prop this object declares`, [
            ...path,
            "agent",
            "titleProp",
          ]);
      }
      // MK-S1: an object the engine draws keeps its durable half there, so its row says none of it a second time
      if (isEngineObject(o.type))
        for (const [field, said] of [
          ["props", Object.keys(o.props).length > 0],
          ["groups", Object.keys(o.groups).length > 0],
          ["interaction", o.interaction !== undefined],
          ["container", o.container !== undefined],
          ["provides", o.provides !== undefined],
          ["ports", o.ports !== undefined],
          ["behaviors", o.behaviors !== undefined],
          ["minSize", o.minSize !== undefined],
          ["tray", o.tray !== undefined],
          ["lives", o.lives !== undefined],
        ] as const)
          if (said)
            issue(`${o.type} is drawn by the engine, which declares its ${field}`, [
              ...path,
              field,
            ]);
      // CF — a house stock is VibeField's own makers': of the kinds, only the engine's objects name one
      const stock = o.card === undefined ? undefined : cardStockProblem(o.type, o.card.stock);
      if (stock !== undefined) issue(stock, [...path, "card", "stock"]);
      // OB-D16 — a sticker paints from the kind's own props, each slot once (its art is `check`'s and fieldd's to read)
      if (o.sticker !== undefined)
        for (const problem of stickerDeclarationProblems(o.sticker, Object.keys(o.props)))
          issue(problem.message, [...path, "sticker", ...problem.path]);
      // the tray entry's face and take name declared props, each a value of
      // its prop's kind (ICE validates the same at defineObject; saying it here
      // keeps a bad specimen out of the manifest, not the mount)
      const tray = o.tray;
      if (tray === undefined) continue;
      for (const [what, record] of [
        ["props", tray.props],
        ["take", tray.take],
      ] as const) {
        if (record === undefined || record === "face") continue;
        for (const [name, value] of Object.entries(record)) {
          const spec = o.props[name];
          const trayPath = [...path, "tray", what, name];
          if (spec === undefined) {
            issue(`tray ${what} names undeclared prop ${name}`, trayPath);
            continue;
          }
          const wantNumber = spec.kind === "number";
          const wantBoolean = spec.kind === "boolean";
          const kindOk = wantNumber
            ? typeof value === "number"
            : wantBoolean
              ? typeof value === "boolean"
              : typeof value === "string";
          if (!kindOk) issue(`tray ${what} value for ${name} is not a ${spec.kind}`, trayPath);
          else if (spec.kind === "enum" && !spec.options.includes(value as string))
            issue(`tray ${what} value for ${name} is not one of its options`, trayPath);
        }
      }
    }

    // services: namespace ownership + method-name uniqueness (§8.6/§14.6)
    const declaredMethods = new Set<string>();
    for (const s of c.services ?? []) {
      if (s.namespace !== `x.${m.id}`)
        issue(`service namespace ${s.namespace} must be x.${m.id}`, ["contributes", "services"]);
      const names = s.methods.map((mm) => mm.name);
      const d = dupes(names);
      if (d.length > 0)
        issue(`duplicate service methods: ${d.join(", ")}`, ["contributes", "services"]);
      for (const name of names) declaredMethods.add(`${s.namespace}.${name}`);
    }

    // BP-S6 — the settings rows that keep no value: each is served by what the plugin declares, a method of its own
    // service or the host for a power it asks for, and an act that asks first says so with its ellipsis (§9)
    const settingRows = c.settings?.rows ?? [];
    const settingIds = dupes([
      ...Object.keys(c.settings?.properties ?? {}),
      ...settingRows.map((row) => row.id),
    ]);
    if (settingIds.length > 0)
      issue(`duplicate settings ids: ${settingIds.join(", ")}`, ["contributes", "settings"]);
    settingRows.forEach((row, index) => {
      const path = ["contributes", "settings", "rows", index];
      const server = row.servedBy as { service?: unknown; power?: unknown };
      if (server.service !== undefined && server.power !== undefined)
        issue(`settings row ${row.id} is served by a service or for a power, never both`, [
          ...path,
          "servedBy",
        ]);
      else if (typeof server.service === "string" && !declaredMethods.has(server.service))
        issue(
          `settings row ${row.id} is served by ${server.service}, a method the plugin's services do not declare`,
          [...path, "servedBy", "service"],
        );
      else if (typeof server.power === "string" && !caps.has(server.power))
        issue(
          `settings row ${row.id} is served for ${server.power}, a power the plugin does not ask for`,
          [...path, "servedBy", "power"],
        );
      else if (typeof server.power === "string") {
        // BP mend 3 (2026-11-28): the host's words, never the manifest's, for a row it serves
        const source = (row.servedBy as { source?: unknown }).source;
        const pinned = typeof source === "string" ? hostServedRow(server.power, source) : undefined;
        if (pinned === undefined)
          issue(
            `settings row ${row.id}: the host serves no ${String(source)} for ${server.power}`,
            [...path, "servedBy", "source"],
          );
        else if (
          rowWords(row as unknown as Record<string, unknown>) !==
          rowWords(pinned as unknown as Record<string, unknown>)
        )
          issue(
            `settings row ${row.id}: a row the host serves says the host's words (HOST_SERVED_ROWS), never its own`,
            path,
          );
      }
      const words =
        row.kind === "act"
          ? [row.act]
          : [...(row.itemActs ?? []).map((act) => act.act), ...(row.add ? [row.add.act] : [])];
      if (words.some((word) => !word.endsWith("…")))
        issue(`settings row ${row.id}: an act that asks first ends its word with …`, path);
      if (row.kind === "list") {
        const acts = dupes((row.itemActs ?? []).map((act) => act.id));
        if (acts.length > 0)
          issue(`settings row ${row.id}: duplicate item acts: ${acts.join(", ")}`, [
            ...path,
            "itemActs",
          ]);
      }
    });

    // mcp tools project declared methods; referenced settings must exist with the
    // right scopes (§8.7)
    const settingScopes = new Map(
      Object.entries(c.settings?.properties ?? {}).map(([k, v]) => [k, v.scope]),
    );
    for (const t of c.mcp?.tools ?? [])
      if (!declaredMethods.has(t.method))
        issue(`mcp tool ${t.name} projects undeclared method ${t.method}`, ["contributes", "mcp"]);
    for (const s of c.mcp?.servers ?? []) {
      const refs: Array<[string | undefined, "device" | "secret"]> =
        s.transport.kind === "stdio"
          ? [[s.transport.cwdSetting, "device"]]
          : [
              [s.transport.urlSetting, "device"],
              [s.transport.authSecretSetting, "secret"],
            ];
      for (const [key, want] of refs) {
        if (key === undefined) continue;
        const got = settingScopes.get(key);
        if (got === undefined)
          issue(`mcp server ${s.id} references undeclared setting ${key}`, ["contributes", "mcp"]);
        else if (got !== want)
          issue(`mcp server ${s.id} setting ${key} must be ${want}-scope`, ["contributes", "mcp"]);
      }
    }

    // activation events name owned declarations (§8.1)
    const commandIds = new Set((c.commands ?? []).map((x) => x.id));
    const surfaceIds = new Set((c.surfaces ?? []).map((x) => x.id));
    // `onObject:` names an object type (DK-9 renamed it from `onWidget:`, which the
    // event schema above refuses by name) — fired when the type's first instance
    // appears in the document, independent of the kind's pass, which the desk makes
    // for every registered kind at its mount
    const objectTypeSet = new Set(objectTypes);
    for (const e of m.activation) {
      if (e === "onStartup") continue;
      // refused BY NAME by the event schema — one verdict for it, not a second "names no owned"
      if (e.startsWith("onWidget:")) continue;
      const [kind, target] = [e.slice(0, e.indexOf(":")), e.slice(e.indexOf(":") + 1)];
      const ok =
        (kind === "onObject" && objectTypeSet.has(target)) ||
        (kind === "onCommand" && commandIds.has(target)) ||
        (kind === "onSurface" && surfaceIds.has(target)) ||
        (kind === "onService" && declaredMethods.has(target));
      if (!ok) issue(`activation event ${e} names no owned declaration`, ["activation"]);
    }
  });
export type PluginManifestV1 = z.infer<typeof PluginManifestV1Shape>;

// --- unknown-key visibility (§7.1: preserved AND logged; strict CI rejects) ---

const KNOWN_TOP_KEYS = new Set([
  "manifestVersion",
  "id",
  "version",
  "title",
  "description",
  "icon",
  "engines",
  "entries",
  "host",
  "activation",
  "backgroundReason",
  "capabilities",
  "contributes",
  "picture",
]);
const KNOWN_CONTRIBUTES_KEYS = new Set([
  "capabilities",
  // Retired but recognized (DK-8) so callers receive the stable retired
  // verdict, not a misleading unknown-key warning.
  "widgets",
  "objects",
  "behaviors",
  // Retired but recognized so callers receive the stable superseded verdict,
  // not a misleading unknown-key warning.
  "systems",
  "commands",
  "surfaces",
  "settings",
  "services",
  "mcp",
]);

/** Top and contributes levels only — deep unknown fields are ordinary tolerant-
 * reader traffic; these two levels are where a typo'd contribution silently
 * grants nothing (the failure worth surfacing). */
export function findUnknownManifestKeys(raw: unknown): string[] {
  if (raw === null || typeof raw !== "object") return [];
  const out: string[] = [];
  for (const k of Object.keys(raw)) if (!KNOWN_TOP_KEYS.has(k)) out.push(k);
  const contributes = (raw as Record<string, unknown>)["contributes"];
  if (contributes !== null && typeof contributes === "object")
    for (const k of Object.keys(contributes))
      if (!KNOWN_CONTRIBUTES_KEYS.has(k)) out.push(`contributes.${k}`);
  return out;
}

export type PluginManifestValidation =
  | { ok: true; manifest: PluginManifestV1; unknownKeys: string[] }
  | { ok: false; issues: string[]; issueDetails: PluginManifestIssue[] };

/** Does the raw manifest's `contributes` carry this (retired) key? */
function hasRetiredContribution(raw: unknown, key: "systems" | "widgets"): boolean {
  if (raw === null || typeof raw !== "object") return false;
  const contributes = (raw as Record<string, unknown>)["contributes"];
  return contributes !== null && typeof contributes === "object" && Object.hasOwn(contributes, key);
}

/** The host entry point: parse + invariants + unknown-key visibility. Strict
 * callers (bundled CI, the distribution gate) additionally reject non-empty
 * unknownKeys and non-distributable ids — policy, applied above this. */
export function validatePluginManifest(raw: unknown): PluginManifestValidation {
  const parsed = PluginManifestV1.safeParse(raw);
  if (!parsed.success) {
    const supersededSystems = hasRetiredContribution(raw, "systems");
    const retiredWidgets = hasRetiredContribution(raw, "widgets");
    const issueDetails: PluginManifestIssue[] = parsed.error.issues.map((entry) => {
      const at = (key: string) => entry.path[0] === "contributes" && entry.path[1] === key;
      const systemPath = supersededSystems && at("systems");
      const widgetPath = retiredWidgets && at("widgets");
      const customCode =
        entry.code === z.ZodIssueCode.custom
          ? (entry.params?.["pluginIssueCode"] as PluginManifestIssueCode | undefined)
          : undefined;
      if (widgetPath)
        return {
          code: WIDGETS_CONTRIBUTION_RETIRED.code,
          path: entry.path,
          message: WIDGETS_CONTRIBUTION_RETIRED.message,
        };
      return {
        code: systemPath ? "systems-contribution-superseded" : (customCode ?? "manifest-invalid"),
        path: entry.path,
        message: systemPath
          ? "contributes.systems is superseded by contributes.behaviors"
          : entry.message,
      };
    });
    return {
      ok: false,
      issues: issueDetails.map((entry) => `${entry.path.join(".") || "<root>"}: ${entry.message}`),
      issueDetails,
    };
  }
  return { ok: true, manifest: parsed.data, unknownKeys: findUnknownManifestKeys(raw) };
}

// --- grant calculation (spec §15.1/§15.2 — the ALGORITHM lives in contracts;
// fieldd feeds it persisted device-local state and applies the result) --------

/** Which entry kinds may hold each core scope (§15.2). ABSENT means never
 * plugin-eligible (native.admin, tokens.mint, plugins.*, diagnostics.*,
 * audit.append, agent.bless, push.manage — the safe default is silence).
 * Custom x.* capabilities are eligible for both kinds: they gate calls INTO
 * the owner's methods, and callers of either kind may hold them. */
export const PLUGIN_CAPABILITY_ELIGIBILITY: Readonly<
  Partial<Record<Scope, { renderer?: true; service?: true }>>
> = {
  "canvas.read": { renderer: true, service: true },
  "canvas.write": { renderer: true, service: true },
  "doc.read": { renderer: true, service: true },
  "doc.write": { renderer: true, service: true },
  "workspace.read": { renderer: true, service: true },
  "index.read": { renderer: true, service: true },
  "artifact.publish": { renderer: true, service: true },
  "agent.observe": { renderer: true, service: true },
  "approval.respond": { renderer: true, service: true },
  "storage.self": { renderer: true, service: true },
  "mcp.consume": { renderer: true, service: true },
  // service-eligible (§15.2 examples verbatim)
  "services.provide": { service: true },
  "process.spawn": { service: true },
  background: { service: true },
  "net.outbound": { service: true },
  "mcp.contribute": { service: true },
  // renderer-eligible (terminal via the pool; shell.* are window powers;
  // agent spawn/control start renderer-side — service expansion is a decision)
  "terminal.attach": { renderer: true },
  // DT-2b-2 finding closed (DT-D3): surfaces ride the pool exactly like
  // terminal.attach, and a surface is a view inside ONE window — the
  // SurfaceService's participant gate refuses window-less principals anyway,
  // so eligibility states the same truth. `surface.control` stays absent:
  // reserved for the DT-5 broker lane, minted by no v1 manifest.
  // *Dated 2026-11-17 (EY-0; EY-D8 A, draft/thinking-agents-eyes.md): the
  // reservation is retired, and that scope is never minted. An agent's call
  // on a page is the internal `shell.surfaces.control` (shell.ts), which only
  // fieldd's pages room dispatches.*
  "surface.attach": { renderer: true },
  "surface.browser": { renderer: true },
  "surface.capture": { renderer: true },
  // item 569 (2026-11-19): the device-bound Simulator's own door, a view inside ONE window as the others are
  "surface.simulator": { renderer: true },
  "agent.spawn": { renderer: true },
  "agent.control": { renderer: true },
  "shell.windows": { renderer: true },
  "shell.dialog": { renderer: true },
  "shell.clipboard": { renderer: true },
  "shell.open": { renderer: true },
  "shell.webcontents": { renderer: true },
} as const;

export interface EffectiveGrantsInput {
  requested: readonly string[];
  hasRenderer: boolean;
  hasService: boolean;
  /** v1 source policy grants every source its requests (bundled/registry are
   * reviewed presets §15.3; dev-linked/sideload are developer-mode explicit
   * visibility) — the ceiling hook lands as data with rung policy (§20.5). */
  source: "bundled" | "dev-linked" | "registry" | "sideload";
  /** device-local persisted decisions; `false` is an explicit revocation,
   * absent/true means granted (v1 default-grant with UX visibility — §15.3) */
  persisted?: Readonly<Record<string, boolean>>;
}

export interface EffectiveGrants {
  granted: string[];
  denied: Array<{
    capability: string;
    reason: "entry-kind" | "revoked" | "source-policy" | "host";
  }>;
}

/** §15.2: effective = requested ∩ source-policy ceiling ∩ persisted ∩
 * entry-kind eligibility ∩ host capabilities. The manifest request is a
 * ceiling, not a grant. v1 source policy grants both sources their requests
 * (bundled = reviewed preset per §15.3; dev-linked = developer-mode explicit
 * visibility) — the ceiling HOOK exists so distribution policy lands as data,
 * not a new mechanism. Host-capability pruning is the caller's platform
 * concern and enters as persisted=false today. */
export function computeEffectiveGrants(input: EffectiveGrantsInput): EffectiveGrants {
  const out: EffectiveGrants = { granted: [], denied: [] };
  for (const cap of input.requested) {
    const eligible = isCustomCapabilityId(cap)
      ? input.hasRenderer || input.hasService
      : (() => {
          const e = PLUGIN_CAPABILITY_ELIGIBILITY[cap as Scope];
          if (e === undefined) return false;
          return (
            (e.renderer === true && input.hasRenderer) || (e.service === true && input.hasService)
          );
        })();
    if (!eligible) {
      out.denied.push({ capability: cap, reason: "entry-kind" });
      continue;
    }
    if (input.persisted?.[cap] === false) {
      out.denied.push({ capability: cap, reason: "revoked" });
      continue;
    }
    out.granted.push(cap);
  }
  return out;
}
