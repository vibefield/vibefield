import type { Entity } from "@vibecook/ice";
import type { DriverFactory, KindHost, ObjectHost, TypingDocs } from "@vibecook/ice/desk";
import {
  BLOB_STORE,
  type BlobStore,
  LIVE,
  type LiveFace,
  type LiveSources,
  type Services,
} from "@vibecook/ice/desk/kit";
import { BROWSER_PANE_TYPE } from "@vibefield/contracts";
import {
  BROWSER_NAVIGATION,
  BROWSER_PROFILES,
  type BrowserNavigation,
  type BrowserProfiles,
  type BrowserProfileTaken,
  DESK_HOLD,
  DESK_HOMES,
  type DeskHold,
  type DeskHomes,
  liveBrowserFailureReason,
  PANE_BADGES,
  type PaneBadges,
  type ServiceKey,
  SIMULATOR_DEVICES,
  type SimulatorDevices,
  serviceKey,
} from "@vibefield/plugin-sdk/desk";
import { getRendererLogger } from "../logging";
import { kindDocsFor } from "./kind-docs";

// WO mend B (2026-11-28; B5) — WHERE OBJECTS LIVE, LENT TO ONE KIND AT A TIME. ICE lends a desk's services to
// every kind alike (`KindHost.use`), so the one `DESK_HOMES` the desk lent let any plugin's kind read another's staying
// props (a pane's address, its run) and rewrite them. The desk now hands no kind a `DESK_HOMES` that every kind shares.
// It lends, under a key of the host's own, a HANDLE that means nothing without this module, and each kind the host builds
// (build-widget.ts) is handed a host whose `use(DESK_HOMES)` answers that kind's own view (`HostHomes.forKind`,
// homes/home-service.ts): its own objects' staying props, the names it declares, never a run's custody.
//  - A desk that lends no handle (a still, the kind harness, a playground) lends what it lends under `DESK_HOMES` itself:
//    the kind asks that, as before.
// WO mend B2 (2026-11-28) — EVERY SERVICE THAT NAMES AN OBJECT, BY EITHER HALF OF A KIND. The scoping holds
// for each service VibeField lends that names an object, and for both halves a kind has: its world half (`local`) and
// its DOM half (`ObjectHost`'s `lend`, `text` and `mount`). So no kind reaches another kind's objects through a service:
//  - `LIVE`: `open` for a key whose object is not of the kind is a face the desk may not open, and nothing is asked of
//    the pages. The service is handed as the SDK says it, `open` alone, never the host's own verbs beside it (its hand
//    over, a run's pane's leaving, the park, the cap).
//  - `BROWSER_NAVIGATION`: `navigate`, `respec` and `evict` for such a key answer false, and nothing is sent.
//  - `DESK_HOLD`: `pickUp` and `putDown` of such an entity answer false.
//  - `SIMULATOR_DEVICES` names no object (this Mac's devices): handed as the SDK says it, nothing of the host's beside it.
//  - `BLOB_STORE`: `put` and `get` alone, by hash, as the board's own props name a picture: the desk's pictures, which
//    fieldd keeps (field/desk/desk-pictures.ts), and nothing else the host asks of them.
//  - `DESK_HOMES`: the kind's own view. A desk with the handle and no homes hands none, as before WO-4. The desk lends a
//    REFUSING `DESK_HOMES` under the name itself (`RESERVED_HOMES`), so a DOM half that lends one throws (ICE: a name lent
//    twice throws), and one that asks the desk's services by name is refused everything.
//  - ICE's own services (its text raster, its picture decoder, the hand's faces) carry no object's state: handed as lent.
// BP mend 4 (2026-11-29) — THE BROWSER'S TWO, to the Browser's own kind alone (`BROWSER_PANE_TYPE`). A service the
// scoping has no entry for is handed on as lent, to every kind: `PANE_BADGES` and `BROWSER_PROFILES` were, so any
// plugin's kind read every pane's profile and every profile's name, switched any pane and made profiles. Now:
//  - every other kind is handed neither (none, as on a desk that lends none);
//  - `PANE_BADGES`: a badge is answered for a pane of the kind's own alone;
//  - `BROWSER_PROFILES`: `own`, `openList` and `openSettings` for a pane of the kind's own alone, and `choose` and
//    `create` only while that pane holds the person's press on the bar (field/desk/desk-press.ts), one ask a press.
//    Refused, nothing reaches the host's door. The list (this Mac's profiles' names and lights) is the Browser's to show.
// A desk that lends no handle hands every service as it lends it.

/** What the desk lends under the host's own key: opaque, frozen, meaningful only to this module. */
export interface ScopeHandle {
  readonly __scope?: never;
}

/** What the host's scoping reads of the desk: each object's type, and each kind's own view of where objects live. */
export interface KindScope {
  /** The type of the object `key` names on the board open now; undefined: none. */
  typeOfKey(key: string): string | undefined;
  /** The type of `entity`; undefined: none. */
  typeOfEntity(entity: Entity): string | undefined;
  /** Each kind's own view of where objects live; absent: the desk runs no homes, and a kind is lent none. */
  readonly homes?: ((type: string) => DeskHomes) | undefined;
  /** BP mend 4: whether the object `key` names holds the person's press on the bar now, taken by the answer (one ask a
   * press); absent: none ever does. */
  readonly pressed?: ((key: string) => boolean) | undefined;
}

/** The host's own key for the handle: its namespace holds an underscore, which no plugin id may. */
export const HOST_SCOPE: ServiceKey<ScopeHandle> = serviceKey<ScopeHandle>("vibefield_host.scope");

const scopes = new WeakMap<ScopeHandle, KindScope>();

/** A handle through which each kind is handed its own scope of the desk's services. */
export function scopeHandle(scope: KindScope): ScopeHandle {
  const handle: ScopeHandle = Object.freeze({});
  scopes.set(handle, scope);
  return handle;
}

/** WO mend B2: why a kind is refused a service's verb on an object that is not its own. */
export const NOT_THIS_KINDS = "that object is not of this kind";

/** BP mend 4 (2026-11-29): why a kind's switch of a pane's browser profile is refused without the person's press. */
export const NOT_PRESSED = "a pane's browser profile is switched by the person's press alone";

/** WO mend B2: what the desk lends under `DESK_HOMES` by name. It refuses everything, so the name is the desk's. */
export const RESERVED_HOMES: DeskHomes = Object.freeze({
  livesHere: () => false,
  homeOf: () => null,
  homeProps: () => undefined,
  setHomeProps: () => Promise.reject(new Error("where objects live is lent to each kind alone")),
  waiting: () => ({ why: "unavailable", service: "objects.home", state: "not-lent" }) as const,
  subscribe: () => () => {},
});

/** The refusals already said, by kind, service and verb, so a kind that asks every frame is logged once. */
const told = new Set<string>();
function tellRefused(type: string, service: string, verb: string): void {
  const said = `${type}\u0000${service}\u0000${verb}`;
  if (told.has(said)) return;
  if (told.size > 256) told.clear();
  told.add(said);
  getRendererLogger()
    .child({ component: "desk.kinds" })
    .warn(
      "renderer.desk.kind_scope_refused",
      "A kind asked a service of an object of another kind",
      { type, service, verb },
    );
}

/** A face the desk may not open: what `LIVE.open` hands a kind for an object that is not its own. */
function refusedFace(key: string): LiveFace {
  let closed = false;
  return {
    key,
    texture: () => undefined,
    take: () => false,
    state: () =>
      closed
        ? { is: "closed" }
        : { is: "failed", reason: liveBrowserFailureReason("may-not", NOT_THIS_KINDS) },
    info: () => ({}),
    demand: () => {},
    close() {
      closed = true;
    },
  };
}

type Scoper = (lent: unknown, scope: KindScope, type: string) => unknown;

/** Each service VibeField lends that names an object (or carries the host's own verbs), as one kind is handed it. */
const SCOPERS: Readonly<Record<string, Scoper>> = {
  [LIVE.name]: (lent, scope, type) => {
    const live = lent as LiveSources;
    return Object.freeze({
      open: (key: string, spec: Readonly<Record<string, unknown>>, arrived: () => void) => {
        if (scope.typeOfKey(key) === type) return live.open(key, spec, arrived);
        tellRefused(type, LIVE.name, "open");
        return refusedFace(key);
      },
    } satisfies LiveSources);
  },
  [BROWSER_NAVIGATION.name]: (lent, scope, type) => {
    const nav = lent as BrowserNavigation;
    const own = (key: string, verb: string): boolean => {
      if (scope.typeOfKey(key) === type) return true;
      tellRefused(type, BROWSER_NAVIGATION.name, verb);
      return false;
    };
    const evict = nav.evict;
    return Object.freeze({
      navigate: (key, command) => own(key, "navigate") && nav.navigate(key, command),
      respec: (key, spec) => own(key, "respec") && nav.respec(key, spec),
      ...(evict === undefined
        ? {}
        : { evict: (key: string) => own(key, "evict") && evict.call(nav, key) }),
    } satisfies BrowserNavigation);
  },
  [DESK_HOLD.name]: (lent, scope, type) => {
    const hold = lent as DeskHold;
    const own = (entity: Entity, verb: string): boolean => {
      if (scope.typeOfEntity(entity) === type) return true;
      tellRefused(type, DESK_HOLD.name, verb);
      return false;
    };
    const putDown = hold.putDown;
    return Object.freeze({
      pickUp: (entity) => own(entity, "pickUp") && hold.pickUp(entity),
      ...(putDown === undefined
        ? {}
        : { putDown: (entity: Entity) => own(entity, "putDown") && putDown.call(hold, entity) }),
    } satisfies DeskHold);
  },
  [SIMULATOR_DEVICES.name]: (lent) => {
    const devices = lent as SimulatorDevices;
    const { setup, configurations } = devices;
    return Object.freeze({
      attachable: (prefer: string) => devices.attachable(prefer),
      ...(configurations === undefined
        ? {}
        : { configurations: () => configurations.call(devices) }),
      ...(setup === undefined
        ? {}
        : {
            setup: Object.freeze({
              check: () => setup.check(),
              open: (target: "app-store" | "xcode") => setup.open(target),
            }),
          }),
    } satisfies SimulatorDevices);
  },
  // BP mend 4 (2026-11-29): the Browser's own kind alone, each badge of its own panes alone
  [PANE_BADGES.name]: (lent, scope, type) => {
    if (type !== BROWSER_PANE_TYPE) {
      tellRefused(type, PANE_BADGES.name, "use");
      return undefined;
    }
    const badges = lent as PaneBadges;
    const changed = badges.changed;
    return Object.freeze({
      badge: (key: string) => {
        if (scope.typeOfKey(key) === type) return badges.badge(key);
        tellRefused(type, PANE_BADGES.name, "badge");
        return undefined;
      },
      ...(changed === undefined
        ? {}
        : { changed: (listener: () => void) => changed.call(badges, listener) }),
    } satisfies PaneBadges);
  },
  // BP mend 4 (2026-11-29): the Browser's own kind alone; its switch and its make with the person's press alone
  [BROWSER_PROFILES.name]: (lent, scope, type) => {
    if (type !== BROWSER_PANE_TYPE) {
      tellRefused(type, BROWSER_PROFILES.name, "use");
      return undefined;
    }
    const profiles = lent as BrowserProfiles;
    const own = (key: string, verb: string): boolean => {
      if (scope.typeOfKey(key) === type) return true;
      tellRefused(type, BROWSER_PROFILES.name, verb);
      return false;
    };
    const pressed = (key: string, verb: string): boolean => {
      if (scope.pressed?.(key) === true) return true;
      tellRefused(type, BROWSER_PROFILES.name, verb);
      return false;
    };
    const refused = (said: string): Promise<BrowserProfileTaken> =>
      Promise.resolve({ is: "refused", said });
    const { openList, openSettings, changed } = profiles;
    return Object.freeze({
      list: () => profiles.list(),
      own: (key: string) => (own(key, "own") ? profiles.own(key) : undefined),
      choose: (key: string, id: string) =>
        !own(key, "choose")
          ? refused(NOT_THIS_KINDS)
          : !pressed(key, "choose")
            ? refused(NOT_PRESSED)
            : profiles.choose(key, id),
      create: (key: string, name: string) =>
        !own(key, "create")
          ? refused(NOT_THIS_KINDS)
          : !pressed(key, "create")
            ? refused(NOT_PRESSED)
            : profiles.create(key, name),
      ...(openList === undefined
        ? {}
        : {
            openList: (key: string, at: Parameters<typeof openList>[1]) =>
              own(key, "openList") && openList.call(profiles, key, at),
          }),
      ...(openSettings === undefined
        ? {}
        : {
            openSettings: (key: string) =>
              own(key, "openSettings") && openSettings.call(profiles, key),
          }),
      ...(changed === undefined
        ? {}
        : { changed: (listener: () => void) => changed.call(profiles, listener) }),
    } satisfies BrowserProfiles);
  },
  [BLOB_STORE.name]: (lent) => {
    const blobs = lent as BlobStore;
    return Object.freeze({
      put: (bytes, type) => blobs.put(bytes, type),
      get: (hash) => blobs.get(hash),
    } satisfies BlobStore);
  },
};

/** `use` as the kind `type` is handed it: each service scoped to its own objects (above), the host's key answered none. */
function scopedUse(
  use: Services["use"] | undefined,
  type: string,
): <T>(key: ServiceKey<T>) => T | undefined {
  let read = false;
  let scope: KindScope | undefined;
  const scopeNow = (): KindScope | undefined => {
    if (!read) {
      read = true;
      const handle = use?.(HOST_SCOPE);
      scope = handle === undefined ? undefined : scopes.get(handle);
    }
    return scope;
  };
  /** each scoped service, made once, so a kind holds one object for each */
  const made = new Map<string, unknown>();
  // WO mend B3 (2026-11-28): the caller's key is read ONCE (its `name`, a string, or nothing), and the desk's registry
  // is asked with a key the host makes of that name: a key whose name says one thing to this scoping and another to
  // ICE's registry (a getter) is never handed on, so nothing raw reaches a kind by it. A scoper is found by the name's
  // own entry alone, never an object's inherited member.
  return <T>(key: ServiceKey<T>): T | undefined => {
    const name: unknown = (key as { readonly name?: unknown } | null | undefined)?.name;
    if (typeof name !== "string" || name === HOST_SCOPE.name) return undefined;
    const own = serviceKey<T>(name);
    const s = scopeNow();
    // a desk that lends no handle (a still, the kind harness): every service as it lends it
    if (s === undefined) return use?.(own);
    const had = made.get(name);
    if (had !== undefined) return had as T;
    let scoped: unknown;
    if (name === DESK_HOMES.name) scoped = s.homes?.(type);
    else {
      const scoper = Object.hasOwn(SCOPERS, name) ? SCOPERS[name] : undefined;
      if (scoper === undefined) return use?.(own);
      const lent = use?.(own);
      scoped = lent === undefined ? undefined : scoper(lent, s, type);
    }
    if (scoped !== undefined) made.set(name, scoped);
    return scoped as T | undefined;
  };
}

/** WO mend B3 (2026-11-28, U1 again): a host ICE hands a kind's half, as the kind `type` is handed it: a FRESH plain
 * object of the host's own members, its `use` scoped (above), FROZEN, with no prototype but the realm's. Never the host
 * behind a proxy: a proxy with a `get` trap alone answers the host's own descriptor (`getOwnPropertyDescriptor(host,
 * "use")`, `Reflect.ownKeys`, `Object.entries`, the prototype's members) with ICE's raw `use`. ICE builds each of its
 * hosts (`KindHost`, `LendHost`, `ObjectDomHost`) as an object literal of data members, so the copy reads as the host
 * does; the raw `use` lives in the scoping's closure alone. */
function scopedHost<H extends { readonly use?: Services["use"] | undefined }>(
  host: H,
  type: string,
): H {
  const use = scopedUse(host.use?.bind(host), type);
  // WO mend A5 (2026-11-28, X1): a host that carries the document (the DOM half's `ObjectDomHost`) carries it as a kind
  // is handed it, never the session (kind-docs.ts)
  const docs = (host as { readonly docs?: TypingDocs }).docs;
  return Object.freeze({
    ...host,
    use,
    ...(docs === undefined ? {} : { docs: kindDocsFor(docs) }),
  }) as H;
}

/** WO mend A5 (2026-11-28, X1): a kind's drivers as the host hands them to ICE. The host each is made from is a fresh
 * frozen copy of ICE's, its document as a kind is handed it (kind-docs.ts). */
export function kindDriversFor(make: DriverFactory): DriverFactory {
  return (host) => make(Object.freeze({ ...host, docs: kindDocsFor(host.docs) }));
}

/**
 * `host` as the kind `type` is handed it: every service as the desk lends it, but each one that names an object, scoped
 * to that kind's own (above), and the host's own key, which no kind is answered.
 */
export function kindHostFor(host: KindHost, type: string): KindHost {
  return scopedHost(host, type);
}

/** WO mend B2 (2026-11-28): a kind's DOM half as the host hands it to ICE. Each host ICE hands its `lend`, `text`
 * and `mount` is scoped to the kind's own objects, as its world half's is. Its prototype is kept. */
export function objectHostFor(objectHost: ObjectHost, type: string): ObjectHost {
  const { lend, text, mount } = objectHost;
  const own: PropertyDescriptorMap = {};
  if (lend !== undefined)
    own["lend"] = {
      value: (host: Parameters<typeof lend>[0]) => lend.call(objectHost, scopedHost(host, type)),
      enumerable: true,
    };
  if (text !== undefined)
    own["text"] = {
      value: (host: Parameters<typeof text>[0]) => text.call(objectHost, scopedHost(host, type)),
      enumerable: true,
    };
  if (mount !== undefined)
    own["mount"] = {
      value: (host: Parameters<typeof mount>[0]) => mount.call(objectHost, scopedHost(host, type)),
      enumerable: true,
    };
  return Object.create(objectHost, own) as ObjectHost;
}
