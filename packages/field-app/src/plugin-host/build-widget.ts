import { type AnyBehaviorDef, defineWidget, p, type WidgetType } from "@vibecook/ice";
import { defineObject, isObjectKind, type KindHost } from "@vibecook/ice/desk";
import {
  isEngineObject,
  type ObjectAgentHalf,
  type ObjectCard,
  type ObjectContribution,
  type ObjectElsewhere,
  type PropSpec,
  whereMade,
} from "@vibefield/contracts";
import {
  type AnyObjectBinding,
  isEngineBinding,
  type ObjectBinding,
} from "@vibefield/plugin-sdk/desk";
import { FIELD_DESK_OBJECTS } from "../field/desk/desk-objects";
import { kindDriversFor, kindHostFor, objectHostFor } from "./kind-homes";

// §12.2 — the HOST builds every prefab from manifest data; plugins never call
// defineWidget or defineObject (thinking-p1-canonical-manifests.md; spec §12.8).
// Doc-compat invariant: for a group-less contribution this call must be
// indistinguishable from the retired hand call — same `${type}:props` durable
// component, same prop defaults/bounds, same interaction tags. The contract
// vocabulary is the engine's verbatim (PLUG-P1a), so mapping is 1:1; anything
// the engine can't express refuses loudly rather than approximating.
//
// DK-2 (desk/landing, ICE 0.14.0): a face is an OBJECT KIND. An `objects` row
// compiles through `defineObject` with the kind its renderer module exports; a type
// with no kind to bind — an object whose export is missing or refused, a ghost stub
// for a plugin this device does not have — compiles FACELESS from its durable half,
// its data preserved and its entity pickable by its box (ICE draws its missing face
// from 0.15.0, DK-D18 as amended). DK-8: the `widgets` rows this builder also
// compiled faceless RETIRED with `contributes.widgets` (`buildWidgetType` with them).

function buildProp(type: string, name: string, spec: PropSpec) {
  switch (spec.kind) {
    case "string":
      return p.string(spec.default !== undefined ? { default: spec.default } : {});
    case "number":
      return p.number({
        ...(spec.default !== undefined ? { default: spec.default } : {}),
        ...(spec.min !== undefined ? { min: spec.min } : {}),
        ...(spec.max !== undefined ? { max: spec.max } : {}),
      });
    case "boolean":
      return p.boolean(spec.default !== undefined ? { default: spec.default } : {});
    case "enum":
      return p.enum(spec.options, spec.default !== undefined ? { default: spec.default } : {});
    case "json":
      return p.json(spec.inner, spec.default !== undefined ? { default: spec.default } : {});
    default:
      // ref kinds (entity/session/terminal/artifact/file) have no engine
      // constructor yet — no shipped user either (A7): refuse, never guess.
      throw new Error(`widget ${type} prop ${name}: kind ${spec.kind} has no engine constructor`);
  }
}

// DK-8: the C2 rename history (`TYPE_RENAMES`, the `renamedFrom` projection) RETIRED with the
// `vibefield.*` types it renamed — note, field-tools and widgetlab. Every board that could carry a
// pre-C2 id is a board from before the desk, refused at open (field/desk/pre-desk.ts; DK-D13).

// defineWidget registers into ICE's process-global catalog and THROWS on a
// duplicate type. The retired hand calls ran once per process as import side
// effects; this cache preserves exactly that semantic for repeated
// buildRegistry() calls (tests, multiple windows in one renderer).
const built = new Map<string, WidgetType>();

/** How this REALM defined a type (DK-9 — the runtime with kinds): ICE's catalog cannot un-define or
 * re-define a type in a realm (`defineWidget` throws "already defined"; strata's components are global),
 * so a kind change the realm already defined differently — an update's new code or schema, a type a
 * board's ghost stub defined faceless — is a NEW realm's (a replaced renderer), never this one's. */
export interface TypeDefinition {
  /** `kind`: drawn by this binding's kind, or by the engine's own (MK-S1); `faceless`: no kind (a ghost stub, an unbound
   * row). */
  readonly face: "kind" | "faceless";
  readonly schemaVersion: number;
  /** The binding the kind came from (`kind` only) — an update's is another object. For an object the engine draws, its pack's
   * half: what an agent can do with it (MK-S1, 2026-12-16). */
  readonly binding?: AnyObjectBinding;
  /** What its manifest says it offers an agent (OB-2): the faces a card of it carries. */
  readonly agent?: ObjectAgentHalf;
  /** CF (2026-12-16): its card in the hand, as its manifest names it: the stock it is printed on (`kind` only; absent, the
   * house paper — a faceless row's card is printed there too, as a kind that names none). */
  readonly card?: ObjectCard;
  /** WO-1 (2026-11-27): where its objects live, as contracts' `whereMade` reads the row. A where-made kind carries all
   * three, a kind that lives everywhere none. The window's own reading of the kind, never handed to ICE's `defineObject`;
   * the desk acts on it from WO-4. *Corrected 2026-11-28 (WO mend B):* this said `kind` only. An `objects` row whose kind
   * could not be bound (faceless) carries them too, so its objects are still read as living where they were made; a
   * ghost stub carries none (its row's facts are not kept with it). */
  readonly lives?: "where-made";
  /** what a desktop the object does not live on draws in its place (WO-1) */
  readonly elsewhere?: ObjectElsewhere;
  /** the props that go with the board; its place and size always go (WO-1) */
  readonly travels?: readonly string[];
  /** WO mend B2 (2026-11-28): each string prop's `maxLength` as the manifest
   * declares it. ICE is handed no bound (`buildProp`: the doc-compat invariant), so what stays on a desktop, which no
   * spawn checks, is held to it by the host (homes/home-props.ts). */
  readonly maxLength?: Readonly<Record<string, number>>;
}

/** The manifest's `maxLength` of each string prop (WO mend B2), or nothing where none declares one. */
function maxLengthsOf(row: Pick<DurableRow, "props">): Pick<TypeDefinition, "maxLength"> {
  const out: Record<string, number> = {};
  for (const [name, spec] of Object.entries(row.props))
    if (spec.kind === "string" && spec.maxLength !== undefined) out[name] = spec.maxLength;
  return Object.keys(out).length === 0 ? {} : { maxLength: out };
}
const definitions = new Map<string, TypeDefinition>();

/** What this realm defined `type` as, or undefined when it never did (DK-9). */
export function typeDefinition(type: string): TypeDefinition | undefined {
  return definitions.get(type);
}

/** A row's DURABLE half — what a prefab is built from whether or not a kind draws it. */
export type DurableRow = Pick<
  ObjectContribution,
  | "type"
  | "schemaVersion"
  | "minSize"
  | "props"
  | "groups"
  | "interaction"
  | "container"
  | "provides"
  | "ports"
  | "behaviors"
>;

/** A faceless prefab's input: a durable half and the size a new one spawns at. */
export type FacelessRow = DurableRow & Pick<ObjectContribution, "size">;

/** The durable half every build shares: props, groups, interaction, container,
 * provides, ports and the behavior riders. */
function durableHalf(
  row: DurableRow,
  owner: { pluginId: string; pluginTitle: string } | undefined,
  behaviorBindings: ReadonlyMap<string, { readonly handle: AnyBehaviorDef }>,
) {
  const props = Object.fromEntries(
    Object.entries(row.props).map(([name, spec]) => [name, buildProp(row.type, name, spec)]),
  );
  const behaviors = (row.behaviors ?? []).map((attachment) => {
    if (owner !== undefined && !attachment.id.startsWith(`${owner.pluginId}:`)) {
      throw new Error(
        `widget ${row.type} behavior ${attachment.id} is outside plugin ${owner.pluginId}`,
      );
    }
    const bound = behaviorBindings.get(attachment.id);
    if (bound === undefined) {
      throw new Error(`widget ${row.type} behavior ${attachment.id} has no sealed code binding`);
    }
    if (bound.handle.name !== attachment.id) {
      throw new Error(
        `widget ${row.type} behavior binding ${bound.handle.name} does not match ${attachment.id}`,
      );
    }
    if (bound.handle.store === "ephemeral") {
      throw new Error(`widget ${row.type} cannot pre-attach ephemeral behavior ${attachment.id}`);
    }
    return attachment.data === undefined ? bound.handle : bound.handle.with(attachment.data);
  });
  return {
    type: row.type,
    version: row.schemaVersion,
    ...(row.minSize !== undefined ? { minSize: row.minSize } : {}),
    props,
    ...(Object.keys(row.groups).length > 0 ? { groups: row.groups } : {}),
    ...(row.interaction !== undefined ? { interaction: row.interaction } : {}),
    ...(row.container !== undefined ? { container: row.container } : {}),
    ...(row.provides !== undefined ? { provides: row.provides } : {}),
    ...(row.ports !== undefined ? { ports: row.ports } : {}),
    ...(behaviors.length > 0 ? { behaviors } : {}),
  };
}

/** An `objects` row + the kind its renderer module exports → an OBJECT type, through
 * ICE's `defineObject` (spec §12.8): the manifest's durable half, its `size`, its
 * tray entry, and the binding's `kind`, `migrate`, `drivers`, `host` and `menu`.
 * The host's rules (plan §5, DK-6 inputs): the kind must be a desk kind whose
 * registry `name` IS the type (one id, no second namespace); a tray entry must say
 * how it hangs (`tray.hang` — a derived default would be a guess the author never
 * saw; the contract requires it too since DK-3, ruling 9, and the host still refuses
 * a hangless entry that reached it some other way); `provides` is taken as declared,
 * never padded with a key the manifest did not name. Each refusal names the type. */
export function buildObjectType(
  o: ObjectContribution,
  binding: ObjectBinding,
  owner?: { pluginId: string; pluginTitle: string },
  behaviorBindings: ReadonlyMap<string, { readonly handle: AnyBehaviorDef }> = new Map(),
): WidgetType {
  const cached = built.get(o.type);
  if (cached !== undefined) return cached;
  const { kind } = binding;
  if (!isObjectKind(kind)) {
    throw new Error(
      `object ${o.type}: its export \`${o.binding.kind}\` holds no desk kind (ICE \`isObjectKind\`: a program with resolve · record · hit · reach)`,
    );
  }
  if (kind.name !== o.type) {
    throw new Error(
      `object ${o.type}: its kind is named "${kind.name}" — a kind's registry name IS its type`,
    );
  }
  if (o.tray !== undefined && o.tray.hang === undefined) {
    throw new Error(`object ${o.type}: tray.hang is required — say how the specimen hangs`);
  }
  // WO mend B (2026-11-28; B5): the kind's desk state is handed a host whose `DESK_HOMES` is its own view of
  // where objects live (kind-homes.ts), never every kind's. WO mend B2 (2026-11-28): and every service that
  // names an object is scoped so, for its DOM half too; the scoped kind keeps the kind's prototype (a kind written as a
  // class keeps its methods, as `defineObject` reads them). WO mend A5 (2026-11-28, X1): its drivers and its DOM half
  // are handed the document as a kind is (kind-docs.ts), never the session
  const local = kind.local;
  const scoped =
    local === undefined
      ? kind
      : (Object.create(kind, {
          local: {
            value: (host: KindHost) => local.call(kind, kindHostFor(host, o.type)),
            enumerable: true,
          },
        }) as typeof kind);
  const def = {
    ...durableHalf(o, owner, behaviorBindings),
    kind: scoped,
    size: o.size,
    ...(o.tray !== undefined ? { tray: o.tray } : {}),
    ...(binding.migrate !== undefined ? { migrate: binding.migrate } : {}),
    ...(binding.drivers !== undefined ? { drivers: kindDriversFor(binding.drivers) } : {}),
    ...(binding.host !== undefined ? { host: objectHostFor(binding.host, o.type) } : {}),
    ...(binding.menu !== undefined ? { menu: binding.menu } : {}),
  };
  // The same attested zod boundary as `buildFacelessType`'s. The binding's members are typed since the
  // SDK's `/desk` door (DK-6) — ICE's own `ObjectKind`, `DriverFactory`, `ObjectHost`,
  // `MenuActionDef` — yet they are a plugin's DATA at run time, so `isObjectKind` checked
  // the kind and `defineObject`/`defineWidget` validate the rest at definition.
  const object = defineObject(def as Parameters<typeof defineObject>[0]);
  built.set(o.type, object);
  definitions.set(o.type, {
    face: "kind",
    schemaVersion: o.schemaVersion,
    binding,
    ...(o.agent === undefined ? {} : { agent: o.agent }),
    ...(o.card === undefined ? {} : { card: o.card }),
    // WO-1: where it lives is the window's reading alone; `def` above, ICE's, never names it
    ...(whereMade(o) ?? {}),
    ...maxLengthsOf(o),
  });
  return object;
}

/** The object rows' code halves, read off a renderer module's NAMESPACE by each row's
 * `binding.kind` export name (spec §12.8: a static export, never a registration from
 * `activate`), keyed by type: a kind's, or since MK-S1 (2026-12-16) the half of an object
 * the engine draws (`isEngineBinding`). A name the module does not export is simply absent
 * here: field-engine then compiles that row faceless, its data preserved, and says why. */
export function objectBindingsFrom(
  namespace: unknown,
  objects: readonly ObjectContribution[],
): Map<string, AnyObjectBinding> {
  const out = new Map<string, AnyObjectBinding>();
  if (typeof namespace !== "object" || namespace === null) return out;
  for (const o of objects) {
    const value = (namespace as Record<string, unknown>)[o.binding.kind];
    if (isEngineBinding(value) || (typeof value === "object" && value !== null && "kind" in value))
      out.set(o.type, value as AnyObjectBinding);
  }
  return out;
}

/** The type ICE defined for an object the engine draws: one of the four every desk registers (`FIELD_DESK_OBJECTS`). */
export function engineObjectOf(type: string): WidgetType | undefined {
  return isEngineObject(type)
    ? FIELD_DESK_OBJECTS.find((object) => object.type === type)
    : undefined;
}

/**
 * An `objects` row the ENGINE draws (MK-S1, 2026-12-16; contracts' `ENGINE_OBJECTS`) and its binding → the ENGINE's own
 * type, untouched. The host makes no type for it: ICE defined it with every desk, before any pack was read, and its catalog
 * cannot define a type twice in a realm. What the host adds is the window's reading of it (`typeDefinition`), recorded as for
 * a kind it compiled: the row's agent half and the binding's handlers, so whatever asks about a plugin's object gets the same
 * answer about the engine's. Refused (it throws, naming the type) when the binding is not an engine's half or names another
 * type; the caller still registers the engine's type then, with nothing of the pack's beside it.
 */
export function engineObjectType(o: ObjectContribution, binding: AnyObjectBinding): WidgetType {
  const object = engineObjectOf(o.type);
  if (object === undefined)
    throw new Error(`object ${o.type}: the engine draws no object of that type`);
  if (!isEngineBinding(binding))
    throw new Error(
      `object ${o.type}: its export \`${o.binding.kind}\` is a kind, and the engine draws this object (bind it with \`engineObject\`)`,
    );
  if (binding.engine !== o.type)
    throw new Error(
      `object ${o.type}: its export \`${o.binding.kind}\` binds the engine's ${binding.engine}`,
    );
  definitions.set(o.type, {
    face: "kind",
    schemaVersion: object.version,
    binding,
    ...(o.agent === undefined ? {} : { agent: o.agent }),
    ...(o.card === undefined ? {} : { card: o.card }),
  });
  return object;
}

/** A type no kind draws, compiled FACELESS from its durable half and its size — no
 * tray (a specimen is a kind's own drawing), no face: ICE draws it with its missing
 * face from 0.15.0 (DK-D18 as amended). Two callers: an `objects` row whose kind
 * could not be bound (no such export, not a desk kind, a refused binding) keeps its
 * document's data; a ghost stub keeps an absent plugin's (ghost-stubs.ts). */
export function buildFacelessType(
  row: FacelessRow,
  owner?: { pluginId: string; pluginTitle: string },
  behaviorBindings: ReadonlyMap<string, { readonly handle: AnyBehaviorDef }> = new Map(),
  where?: Pick<TypeDefinition, "lives" | "elsewhere" | "travels">,
): WidgetType {
  const cached = built.get(row.type);
  if (cached !== undefined) return cached;
  const def = { ...durableHalf(row, owner, behaviorBindings), defaultSize: row.size };
  // Boundary cast, attested: zod `.optional()` infers `| undefined` on every
  // optional under exactOptionalPropertyTypes, which WidgetDef's optionals
  // reject. Runtime values are parse products — absent keys stay ABSENT (zod
  // never materializes `key: undefined`), and defineWidget's own
  // definition-time validation is the enforcement net behind this seam.
  const widget = defineWidget(def as Parameters<typeof defineWidget>[0]);
  built.set(row.type, widget);
  definitions.set(row.type, {
    face: "faceless",
    schemaVersion: row.schemaVersion,
    // WO mend B (2026-11-28): a faceless row keeps where its objects live, as its data, so the desk still lists them as
    // living on their desktop and never claims nor writes one that lives elsewhere (it draws ICE's missing face either way)
    ...(where ?? {}),
    ...maxLengthsOf(row),
  });
  return widget;
}

/** An `objects` row whose kind could not be bound still keeps its document's data:
 * its type compiles FACELESS (`buildFacelessType`). */
export function buildFacelessObjectType(
  o: ObjectContribution,
  owner?: { pluginId: string; pluginTitle: string },
  behaviorBindings: ReadonlyMap<string, { readonly handle: AnyBehaviorDef }> = new Map(),
): WidgetType {
  return buildFacelessType(o, owner, behaviorBindings, whereMade(o));
}
