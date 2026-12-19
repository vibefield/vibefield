import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
  rmSync,
  statfsSync,
} from "node:fs";
import { lstat, opendir, statfs } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Authority, authorityName, bindingName, requiredName } from "./authority";
import { type Allocation, CapacityPool, type Request } from "./capacity";
import { controlStamp, persist, read, syncParent } from "./metadata";
import { directory, isLitter } from "./migration-io";
import { journaledMove, type MoveRequest } from "./move";
import { acquireNativeLock, nativeVolume } from "./native";
import { assertRootPermissions, makePrivateRoot } from "./privacy";

export interface Dataset {
  id: string;
  kind: string;
  subject: string;
  format: number;
}
export interface DatasetPaths {
  id: string;
  data: string;
  derived: string;
  work: string;
  check: () => void;
}
export type Binding = {
  instanceId: string;
  profileId: string;
  volumeId: string;
  bindingRevision: number;
  version: 1;
  recovery?: string;
  root: string;
  id: string;
  inode: string;
  datasets: Dataset[];
  indexed: boolean;
  /** Local identities, regenerated at a move or recovery, never archived. */
  directories?: Record<string, string>;
};
type MoveProof = { digest: string; bytes: number; inode: string };
const marker = "vault.json";

function present(path: string) {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}
function requiresVault(profile: string) {
  return present(join(profile, requiredName)) || present(join(profile, authorityName));
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";
/** This process ran short of something, so it could not look: that says nothing about the vault. */
export const ranShort = (e: unknown) =>
  ["EMFILE", "ENFILE", "EAGAIN", "EINTR", "ENOMEM"].includes(
    (e as NodeJS.ErrnoException | undefined)?.code ?? "",
  );
/** A look by the native helper, which opens files of its own, two at most, and answers any failure with one word. When
 * this process can open no two either, the system's word for that is the answer (`ranShort`). */
function looked<T>(look: () => T): T {
  try {
    return look();
  } catch (error) {
    const files: number[] = [];
    try {
      while (process.platform !== "win32" && files.length < 2)
        files.push(openSync("/dev/null", "r"));
    } finally {
      for (const file of files) closeSync(file);
    }
    throw error;
  }
}

export function inside(parent: string, path: string) {
  const rest = relative(parent, path);
  return rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest);
}

/** A second vault or transfer inside another owner's scratch or durable tree
 * could be served, swept or migrated by that owner. Check canonical ancestors
 * for management markers without scanning their contents. */
export function assertUnmanagedDestination(path: string) {
  let parent = dirname(path);
  for (;;) {
    const present = (name: string) => lstatSync(join(parent, name), { throwIfNoEntry: false });
    if (
      present(bindingName) ||
      present(requiredName) ||
      present(authorityName) ||
      present("storage-recovery.v1.json") ||
      (present(marker) && present("datasets"))
    )
      throw new Error("Choose a destination outside existing vaults and managed profiles");
    const next = dirname(parent);
    if (next === parent) return;
    parent = next;
  }
}

function verifyDirectory(path: string) {
  const s = lstatSync(path, { bigint: true });
  if (!s.isDirectory() || realpathSync(path) !== path)
    throw new Error("Vault directory was replaced");
  return s;
}

function datasetKey(kind: string, subject: string) {
  return hash(kind + "\0" + subject);
}
function validate(b: Binding) {
  if (
    b?.version !== 1 ||
    typeof b.root !== "string" ||
    !isAbsolute(b.root) ||
    resolve(b.root) !== b.root ||
    !uuid.test(b.id) ||
    !Array.isArray(b.datasets) ||
    (b.directories !== undefined &&
      (!b.directories ||
        typeof b.directories !== "object" ||
        Array.isArray(b.directories) ||
        Object.keys(b.directories).length !== b.datasets.length)) ||
    typeof b.indexed !== "boolean"
  )
    throw new Error("Unknown vault binding");
  const ids = new Set<string>(),
    keys = new Set<string>();
  for (const d of b.datasets) {
    if (
      !uuid.test(d.id) ||
      !Number.isSafeInteger(d.format) ||
      d.format < 1 ||
      typeof d.kind !== "string" ||
      !/^[a-z][a-z0-9.-]{0,63}$/.test(d.kind) ||
      !/^[0-9a-f]{64}$/.test(d.subject) ||
      ids.has(d.id) ||
      keys.has(d.subject)
    )
      throw new Error("Invalid vault catalog");
    ids.add(d.id);
    keys.add(d.subject);
  }
}
function identity(root: string) {
  return {
    profileId: randomUUID(),
    instanceId: randomUUID(),
    bindingRevision: 1,
    volumeId: nativeVolume(root),
  };
}
function header(b: Binding) {
  return {
    version: 1,
    id: b.id,
    instanceId: b.instanceId,
    profileId: b.profileId,
    volumeId: b.volumeId,
    ...(b.recovery === undefined ? {} : { recovery: b.recovery }),
  };
}
function checkRoot(b: Binding) {
  const s = verifyDirectory(b.root);
  assertRootPermissions(b.root, s, false);
  if (
    s.ino.toString() !== b.inode ||
    looked(() => nativeVolume(b.root)) !== b.volumeId ||
    JSON.stringify(read(join(b.root, marker))) !== JSON.stringify(header(b))
  )
    throw new Error("Wrong vault attached");
  if (verifyDirectory(join(b.root, "datasets")).dev !== s.dev)
    throw new Error("Unexpected nested vault mount");
  return s;
}
export function checkCatalog(b: Binding) {
  validate(b);
  if (
    !uuid.test(b.instanceId) ||
    !uuid.test(b.profileId) ||
    !b.volumeId ||
    !Number.isSafeInteger(b.bindingRevision) ||
    b.bindingRevision < 1 ||
    !b.directories
  )
    throw new Error("Invalid vault identity");
  const root = checkRoot(b);
  assertRootPermissions(b.root, root, true);
  for (const d of b.datasets) pathsFor(b, d, () => {});
  return root;
}

/** Only an existing v1 binding with its original required marker qualifies.
 * A partially missing authenticated profile can never take this path. */
function upgradeLegacy(profile: string, b: Binding) {
  const old = read(join(profile, requiredName));
  const original = JSON.stringify(b);
  if (
    !old ||
    old.version !== 1 ||
    old.id !== b.id ||
    old.recovery !== b.recovery ||
    [b.instanceId, b.profileId, b.volumeId, b.bindingRevision].some((v) => v !== undefined)
  )
    throw new Error("Missing vault authority");
  const root = verifyDirectory(b.root);
  assertRootPermissions(b.root, root, true);
  const prior = read(join(b.root, marker));
  if (
    !prior ||
    prior.id !== b.id ||
    prior.version !== 1 ||
    prior.recovery !== b.recovery ||
    b.inode !== String(root.ino) ||
    verifyDirectory(join(b.root, "datasets")).dev !== root.dev
  )
    throw new Error("Wrong vault attached");
  const guard = lockInactive(b.root);
  try {
    for (const d of b.datasets) pathsFor(b, d, () => guard.check());
    const candidate = {
      ...b,
      ...identity(b.root),
      directories: captureDirectories(b.root, b.datasets),
    };
    const upgrade = Authority.upgrade(profile, b, candidate);
    const next = upgrade.b;
    const legacy = Object.keys(prior).every((k) => ["version", "id", "recovery"].includes(k));
    if (!legacy && (!upgrade.retry || JSON.stringify(prior) !== JSON.stringify(header(next))))
      throw new Error("Unexpected legacy header");
    if (
      JSON.stringify(read(join(profile, bindingName))) !== original ||
      JSON.stringify(read(join(profile, requiredName))) !== JSON.stringify(old)
    )
      throw new Error("Binding changed during upgrade");
    guard.check();
    upgrade.begin();
    if (legacy) persist(join(b.root, marker), header(next));
    checkCatalog(next);
    guard.check();
    upgrade.commit();
    return next;
  } finally {
    guard.close();
  }
}

/** An inactive copy has no profile-local proof that a prior child stopped.
 * Refuse every outstanding writer record, even if its pid no longer exists. */
export function lockInactive(root: string) {
  const guard = acquireNativeLock(root);
  const path = join(root, ".vault-writer");
  const check = () => {
    guard.check();
    if (present(join(root, "LOCK"))) throw new Error("Inactive vault has an unresolved writer");
  };
  try {
    check();
  } catch (e) {
    guard.close();
    throw e;
  }
  return {
    check,
    close(retire = false) {
      let stamp: string | undefined;
      try {
        if (retire) {
          check();
          stamp = controlStamp(path);
        }
      } finally {
        guard.close();
      }
      if (retire) {
        if (controlStamp(path) !== stamp) throw new Error("Vault writer changed during retirement");
        rmSync(path);
        syncParent(path);
      }
    },
  };
}
/** `key`: the subject as a catalog keeps it, hashed (`datasetKey`). */
function createDataset(b: Binding, kind: string, key: string, authority?: Authority): Dataset {
  const pending = authority?.creating;
  if (pending && (pending.kind !== kind || pending.subject !== key))
    throw new Error("A different dataset is awaiting provisioning");
  const d = pending ?? { kind, subject: key, format: 1, id: randomUUID() };
  const { directories: _directories, ...prior } = b;
  validate({ ...prior, datasets: [...b.datasets, d] });
  const root = join(b.root, "datasets", d.id);
  if (!pending) authority?.beginDataset(d);
  // Only an authenticated retry can complete its exact, still empty layout.
  // Never treat a pre-existing file as owner data or follow a partial link.
  const device = checkRoot(b).dev;
  function prepare(path: string) {
    if (!pending || !present(path)) mkdirSync(path, { mode: 0o700 });
    if (verifyDirectory(path).dev !== device) throw new Error("Provisioning volume changed");
  }
  prepare(root);
  const areas = ["data", "derived", "work"];
  const ours = (name: string) => areas.includes(name) || name === "descriptor.json";
  if (readdirSync(root).some((name) => !ours(name) && !isLitter(name)))
    throw new Error("Unexpected files during dataset provisioning");
  for (const name of areas) {
    const path = join(root, name);
    prepare(path);
    if (readdirSync(path).some((name) => !isLitter(name)))
      throw new Error("Unexpected data during dataset provisioning");
  }
  const file = join(root, "descriptor.json");
  let found: unknown;
  if (pending && present(file)) {
    try {
      found = read(file);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      rmSync(file); // the write of it was itself cut short
    }
  }
  if (found === undefined) persist(file, d, true);
  else if (JSON.stringify(found) !== JSON.stringify(d))
    throw new Error("Unexpected dataset descriptor");
  syncParent(file);
  syncParent(root);
  return d;
}

/** Cheap observation for a visible desktop. No dataset traversal. Inspect
 * the same directory before and after statfs, including on a removable drive. */
export async function sampleVolume(root: string) {
  const first = await directory(root);
  const { bsize, blocks, bavail } = await statfs(root, { bigint: true });
  const last = await directory(root);
  if (first.dev !== last.dev || first.ino !== last.ino || bsize <= 0n || blocks <= 0n)
    throw new Error("Drive identity or capacity unavailable");
  return {
    device: String(last.dev),
    inode: String(last.ino),
    total: Number(blocks * bsize),
    free: Number(bavail * bsize),
  };
}

export class Vault {
  readonly epoch = randomUUID();
  private readonly dev: bigint;
  private readonly lock: string;
  private readonly guard: ReturnType<typeof acquireNativeLock>;
  private readonly authority: Authority;
  private readonly pool: CapacityPool;
  private held = true;
  private moving = false;
  private fenced: Error | undefined;
  private external = false;
  private readonly handles = new Map<string, DatasetPaths>();
  private readonly leases = new Set<string>();
  private constructor(
    private readonly profile: string,
    private readonly binding: Binding,
  ) {
    this.authority = Authority.open(profile, binding);
    const root = checkCatalog(binding);
    this.dev = root.dev;
    this.lock = join(binding.root, "LOCK");
    this.guard = acquireNativeLock(binding.root);
    let installed = false;
    try {
      this.guard.check();
      this.authority.finish(binding);
      checkRoot(binding);
      // Only our own crash-only record paired with a clean, authenticated
      // profile can be superseded. The OS lock decides live contention.
      const leftover = present(this.lock);
      if (leftover) {
        const prior = read(this.lock);
        if (
          prior?.version !== 2 ||
          prior.instanceId !== binding.instanceId ||
          prior.profileId !== binding.profileId ||
          !uuid.test(prior.token) ||
          !Number.isSafeInteger(prior.pid) ||
          prior.pid < 1
        )
          throw new Error("Unrecognized vault writer record");
      }
      persist(
        this.lock,
        {
          version: 2,
          token: this.epoch,
          pid: process.pid,
          instanceId: binding.instanceId,
          profileId: binding.profileId,
        },
        !leftover,
      );
      installed = true;
      this.pool = new CapacityPool(profile, binding, this.epoch);
      for (const dataset of binding.datasets) this.paths(dataset);
      this.checkAttachment();
    } catch (error) {
      try {
        if (installed) {
          this.checkLock();
          rmSync(this.lock);
          syncParent(this.lock);
        }
      } finally {
        this.held = false;
        this.guard.close();
      }
      throw error;
    }
  }
  get recoverySnapshot() {
    return this.binding.recovery;
  }
  get instanceId() {
    return this.binding.instanceId;
  }
  get bindingRevision() {
    return this.binding.bindingRevision;
  }
  principal(dataset: string, subject: string, enroll = false) {
    this.check();
    if (!this.binding.datasets.some((d) => d.id === dataset)) return false;
    return this.authority.principal(dataset, subject, enroll);
  }
  /** Whether an import left this dataset's publisher open to the next login linked. */
  publisherOpen(dataset: string) {
    this.check();
    return (
      this.binding.datasets.some((d) => d.id === dataset) && this.authority.publisherOpen(dataset)
    );
  }
  /** The owner keeps only hashed authority on the control drive. Restrict
   * new grants to a healthy attachment. A withdrawal or shutdown can still
   * checkpoint while the data drive is missing, until we surrender ownership. */
  grantControl(dataset: string) {
    this.check();
    if (!this.binding.datasets.some((d) => d.id === dataset)) throw new Error("Unknown dataset");
    const local = () => {
      if (!this.held || this.moving) throw new Error("Vault ownership expired");
    };
    return {
      read: () => {
        local();
        return this.authority.grantsFor(dataset);
      },
      current: (expected: number) =>
        this.held && !this.moving && this.authority.grantRevision(dataset) === expected,
      write: (expected: number, armed: boolean, hashes: readonly string[]) => {
        local();
        const old = this.authority.grantsFor(dataset);
        const prior = new Set(old.hashes);
        if (hashes.some((hash) => !prior.has(hash))) this.check();
        return this.authority.checkpointGrants(dataset, expected, armed, hashes);
      },
    };
  }
  markExternalWriter() {
    this.check();
    this.authority.external(this.epoch, true);
    this.external = true;
  }
  /** Whether a program that can outlive this process may have been started on the vault. */
  get hasExternalWriter() {
    return this.external;
  }
  confirmWritersStopped() {
    if (!this.external) return;
    // Only the daemon's confirmed stop may clear the local orphan fence.
    // A disconnected drive must not prevent reporting that fact locally.
    this.authority.external(this.epoch, false);
    this.external = false;
  }
  /** Recovery is deliberately separate from activation. An authenticated
   * snapshot never acquires the source computer's network authority. */
  static installPrivate(
    profile: string,
    root: string,
    catalog: Pick<Binding, "version" | "id" | "datasets" | "indexed">,
  ) {
    const receipt = read(join(profile, "storage-recovery.v1.json"));
    if (receipt?.vault !== catalog.id || receipt?.phase !== "verified")
      throw new Error("Incomplete private recovery");
    const binding: Binding = {
      ...catalog,
      ...identity(root),
      recovery: receipt.snapshot,
      root,
      inode: verifyDirectory(root).ino.toString(),
      directories: captureDirectories(root, catalog.datasets),
    };
    const prior = read(join(root, marker));
    if (prior.version !== 1 || prior.id !== binding.id || prior.recovery !== binding.recovery)
      throw new Error("Wrong recovery header");
    persist(join(root, marker), header(binding));
    checkCatalog(binding);
    Authority.install(profile, binding);
  }
  static assertRunnable(profile: string) {
    for (const file of [requiredName, bindingName]) {
      let record: { recovery?: unknown } | null;
      try {
        record = read(join(profile, file));
      } catch (e) {
        if (absent(e)) continue;
        throw e;
      }
      if (record?.recovery !== undefined)
        throw Object.assign(new Error("Restored data is private and awaits owner review"), {
          code: "VAULT_PRIVATE",
        });
    }
    if (requiresVault(profile) && !existsSync(join(profile, bindingName)))
      throw new Error("Required vault binding is missing");
  }
  static attach(profile: string): Vault | undefined {
    let binding: Binding;
    try {
      binding = read(join(profile, bindingName));
    } catch (e) {
      if (absent(e)) {
        if (requiresVault(profile)) throw new Error("Required vault binding is missing");
        return undefined;
      }
      throw e;
    }
    validate(binding);
    if (!present(join(profile, requiredName))) throw new Error("Missing vault identity marker");
    if (binding.instanceId === undefined) binding = upgradeLegacy(profile, binding);
    return new Vault(profile, binding);
  }
  /** Explicit first use only. Initialization never adopts an existing directory. */
  static async create(
    profile: string,
    location: string,
    datasets: readonly { kind: string; subject: string }[],
    prepare: (paths: readonly DatasetPaths[]) => Promise<void>,
    indexed = false,
  ) {
    if (!isAbsolute(location) || !isAbsolute(profile)) throw new Error("Expected absolute paths");
    profile = realpathSync(profile);
    const root = resolve(location);
    verifyDirectory(dirname(root));
    if (
      inside(profile, root) ||
      inside(root, profile) ||
      requiresVault(profile) ||
      existsSync(join(profile, bindingName))
    )
      throw new Error("Vault already bound or overlaps profile");
    assertUnmanagedDestination(root);
    await makePrivateRoot(root);
    mkdirSync(join(root, "datasets"), { mode: 0o700 });
    const b: Binding = {
      ...identity(root),
      version: 1,
      root,
      id: randomUUID(),
      inode: verifyDirectory(root).ino.toString(),
      datasets: [],
      indexed,
    };
    persist(join(root, marker), header(b), true);
    const guard = lockInactive(root);
    try {
      for (const { kind, subject } of datasets)
        b.datasets.push(createDataset(b, kind, datasetKey(kind, subject)));
      b.directories = captureDirectories(root, b.datasets);
      const prepared = b.datasets.map((d) =>
        pathsFor(b, d, () => {
          guard.check();
          checkRoot(b);
        }),
      );
      await prepare(prepared);
      for (const handle of prepared) handle.check();
      checkRoot(b);
      syncParent(root);
      // Publish only after every owner has finished provisioning its paths.
      // A lost binding must never silently reopen stale retained payloads.
      guard.check();
      checkCatalog(b);
      await Authority.installFirst(profile, b, guard.check);
    } finally {
      guard.close();
    }
  }
  catalog() {
    this.check();
    return {
      version: 1 as const,
      id: this.binding.id,
      indexed: this.binding.indexed,
      datasets: this.binding.datasets.map((d) => ({ ...d })),
    };
  }
  get indexed() {
    return this.binding.indexed;
  }
  get root() {
    return this.binding.root;
  }
  private checkLock() {
    if (!this.held) throw new Error("Vault unavailable or attachment expired");
    looked(() => this.guard.check());
    if (checkRoot(this.binding).dev !== this.dev || read(this.lock).token !== this.epoch)
      throw new Error("Vault unavailable or attachment expired");
  }
  /** A failure ends the attachment for good. `looking`: the action only reads, so one this process ran too short to
   * finish refuses its caller alone (2026-12-16: every store asks before and after each write, and one moment with too
   * many files open ended them all). */
  private protect<T>(action: () => T, looking = false) {
    if (this.fenced) throw this.fenced;
    try {
      return action();
    } catch (error) {
      if (looking && ranShort(error)) throw error;
      this.fenced = error instanceof Error ? error : new Error("Vault attachment expired");
      throw this.fenced;
    }
  }
  private checkAttachment() {
    this.protect(() => {
      this.checkLock();
      this.authority.check();
    }, true);
  }
  check() {
    if (this.moving) throw new Error("Vault move in progress");
    this.checkAttachment();
  }
  /** A missing mount, replaced area or invalid control permanently ends
   * this attachment. Normal admissions also check synchronously. */
  probe(checkOwners: () => void) {
    this.check();
    this.protect(() => {
      for (const handle of this.handles.values()) handle.check();
      checkOwners();
    }, true);
  }
  private busy() {
    return (
      this.external || this.leases.size > 0 || !!this.authority.creating || this.pool.outstanding()
    );
  }
  private paths(d: Dataset) {
    const existing = this.handles.get(d.id);
    if (existing) {
      existing.check();
      return existing;
    }
    const raw = pathsFor(this.binding, d, () => {});
    const handle = Object.freeze({
      ...raw,
      check: () => {
        this.check();
        this.protect(raw.check, true);
      },
    });
    this.handles.set(d.id, handle);
    return handle;
  }
  dataset(kind: string, subject: string, create = false) {
    this.check();
    let d = this.find(kind, subject);
    if (!d && create) {
      if (this.pool.outstanding()) throw new Error("Vault capacity requires reconciliation");
      d = this.create(kind, datasetKey(kind, subject));
    }
    if (d?.format !== 1) throw new Error("Dataset missing or unsupported");
    return this.paths(d);
  }
  /** At each attachment, before any owner runs: every dataset this version keeps exists, so a vault bound before one of
   * them existed gains it empty. An empty dataset is no payload, so a grant an earlier run never settled does not refuse
   * it, as it refuses every reservation until it is reconciled (2026-12-16: it did, and such a vault never opened
   * again). One creation an earlier run was stopped in is finished first, whatever its kind: no other can begin before
   * it. */
  provision(kinds: readonly string[]) {
    this.check();
    const begun = this.authority.creating;
    if (begun) this.create(begun.kind, begun.subject);
    for (const kind of kinds)
      if (!this.find(kind, "local")) this.create(kind, datasetKey(kind, "local"));
  }
  private find(kind: string, subject: string) {
    const key = datasetKey(kind, subject);
    return this.binding.datasets.find((d) => d.kind === kind && d.subject === key);
  }
  private create(kind: string, key: string) {
    const d = createDataset(this.binding, kind, key, this.authority);
    const directories = {
      ...this.binding.directories,
      [d.id]: directoryIdentity(this.root, d.id, this.dev),
    };
    this.check();
    const binding = {
      ...this.binding,
      datasets: [...this.binding.datasets, d],
      directories,
      bindingRevision: this.bindingRevision + 1,
    };
    this.protect(() => this.authority.commit(binding));
    Object.assign(this.binding, binding);
    return d;
  }
  /** Used only for notices. Never turn this observation into a write grant. */
  async observeVolume() {
    this.check();
    const volume = await sampleVolume(this.root).catch((error) =>
      this.protect(() => {
        throw error;
      }, true),
    );
    this.check();
    return this.protect(() => {
      if (volume.device !== String(this.dev) || volume.inode !== this.binding.inode)
        throw new Error("Vault volume changed");
      return volume;
    });
  }
  space() {
    this.check();
    return this.pool.space();
  }
  /** A reader pins the current incarnation even when it reserves zero bytes. */
  pin() {
    this.check();
    const id = randomUUID();
    this.leases.add(id);
    return () => {
      this.leases.delete(id);
    };
  }
  session(kind: string, subject: string, create = false) {
    const paths = this.dataset(kind, subject, create);
    const descriptor = this.binding.datasets.find((d) => d.id === paths.id)!;
    const epoch = this.epoch;
    return Object.freeze({
      epoch,
      instanceId: this.instanceId,
      profileId: this.binding.profileId,
      descriptor: Object.freeze({ ...descriptor }),
      acquire: (area: "data" | "derived" | "work", access: "read" | "write") => {
        if (!["data", "derived", "work"].includes(area) || !["read", "write"].includes(access))
          throw new Error("Unsupported vault access");
        paths.check();
        const id = randomUUID();
        this.leases.add(id);
        const check = () => {
          if (!this.leases.has(id)) throw new Error("Vault lease expired");
          paths.check();
        };
        const grants = new Set<string>();
        return Object.freeze({
          id,
          epoch,
          instanceId: this.instanceId,
          bindingRevision: this.bindingRevision,
          datasetId: paths.id,
          area,
          access,
          check,
          get path() {
            check();
            return paths[area];
          },
          reserve: (request: Request): Allocation => {
            check();
            if (access !== "write") throw new Error("Read leases cannot reserve capacity");
            const grant = this.pool.reserve(paths.id, id, request);
            grants.add(grant.id);
            return Object.freeze({
              id: grant.id,
              extend: (additional: number) => {
                check();
                if (!grants.has(grant.id)) throw new Error("Vault grant expired");
                grant.extend(additional);
              },
              report: (total: number) => {
                check();
                if (!grants.has(grant.id)) throw new Error("Vault grant expired");
                grant.report(total);
              },
              settle: () => {
                if (!grants.has(grant.id)) return;
                check();
                grant.settle();
                grants.delete(grant.id);
              },
            });
          },
          release: () => {
            if (grants.size) throw new Error("Unsettled vault reservation");
            this.leases.delete(id);
          },
          // A failed disk or writer may leave an indeterminate write. Drop
          // the handle, fence this generation and retain its durable charge.
          abandon: () => {
            if (!this.leases.delete(id)) return;
            if (grants.size) this.fenced ??= new Error("Vault capacity requires reconciliation");
          },
        });
      },
    });
  }
  /** Compatibility for vault-wide operations. Owners use a scoped session. */
  reserve(peak: number) {
    const release = this.pin();
    let grant: Allocation;
    try {
      grant = this.pool.reserve(this.binding.id, randomUUID(), { peak });
    } catch (error) {
      release();
      throw error;
    }
    let live = true;
    return () => {
      if (!live) return;
      try {
        this.check();
        this.protect(() => grant.settle());
      } finally {
        live = false;
        release();
      }
    };
  }
  /** Each dataset's size, whole and by area. Every dataset's `data` is measured before any other area, so a file
   * that `data` holds and another area links to is charged to `data`, once. `derived` and `work` also say what each
   * entry directly inside them holds. */
  async inventory() {
    const release = this.pin();
    try {
      const seen = new Set<string>();
      const size = async (path: string): Promise<TreeSize> => {
        const { logical, unique, allocated } = await measureTree(path, seen);
        return { logical, unique, allocated };
      };
      const byEntry = async (path: string) => {
        const within = new Map<string, TreeSize>();
        const { logical, unique, allocated } = await measureTree(path, seen, within);
        return { logical, unique, allocated, within: Object.fromEntries(within) };
      };
      const held = [];
      for (const d of this.binding.datasets) {
        const paths = this.paths(d);
        held.push({ d, paths, data: await size(paths.data) });
        paths.check();
      }
      const rows = [];
      for (const { d, paths, data } of held) {
        const areas = {
          data,
          derived: await byEntry(paths.derived),
          work: await byEntry(paths.work),
        };
        // What is left is the dataset's own folder and its descriptor.
        const rest = await size(dirname(paths.data));
        paths.check();
        const parts = [areas.data, areas.derived, areas.work, rest];
        rows.push({
          kind: d.kind,
          id: d.id,
          logical: parts.reduce((sum, part) => sum + part.logical, 0),
          unique: parts.reduce((sum, part) => sum + part.unique, 0),
          allocated: parts.reduce<number | null>(
            (sum, part) => (sum === null || part.allocated === null ? null : sum + part.allocated),
            0,
          ),
          areas,
        });
      }
      return { space: this.space(), datasets: rows };
    } finally {
      release();
    }
  }
  async reconcileCapacity() {
    this.check();
    if (this.external || this.leases.size) throw new Error("Reconciliation requires an idle vault");
    this.moving = true;
    try {
      const scan = await measureTree(this.root);
      this.checkAttachment();
      checkCatalog(this.binding);
      return { reconciled: this.pool.reconcile(), observedBytes: scan.unique };
    } finally {
      this.moving = false;
    }
  }
  /** Estimate peak growth independently on each affected disk. Files with
   * multiple names are copied once. A same-volume move offers no disk relief. */
  async planMove(destination: string) {
    this.check();
    return this.estimateMove(destination);
  }
  private async estimateMove(destination: string) {
    if (
      !isAbsolute(destination) ||
      resolve(destination) !== destination ||
      this.busy() ||
      inside(this.root, destination) ||
      inside(destination, this.root) ||
      inside(this.profile, destination) ||
      inside(destination, this.profile)
    )
      throw new Error("Choose a separate, canonical destination for an idle vault");
    const parent = verifyDirectory(dirname(destination));
    assertUnmanagedDestination(destination);
    if (existsSync(destination)) throw new Error("A move requires a fresh destination");
    const drive = statfsSync(dirname(destination), { bigint: true });
    if (drive.bsize <= 0n || drive.blocks <= 0n) throw new Error("Unknown move capacity");
    const { unique, entries } = await measureTree(this.root);
    const requiredBytes = Number(BigInt(unique) + (BigInt(entries) + 8n) * drive.bsize);
    const { freeBytes, profileFreeBytes, enoughSpace } = this.pool.planTransfer(
      dirname(destination),
      requiredBytes,
    );
    this.checkAttachment();
    return {
      sameVolume: parent.dev === this.dev,
      uniqueBytes: unique,
      requiredBytes,
      freeBytes,
      profileFreeBytes,
      enoughSpace,
    };
  }
  /** Offline only. The local binding is the commit point. The old copy
   * remains untouched and a failed destination is never auto-adopted. */
  async moveOffline(
    destination: string,
    verify?: (
      staged: string,
    ) => Promise<{ original: MoveProof; replacement: MoveProof; ownerDigest?: string }>,
    request?: MoveRequest,
  ) {
    this.check();
    if (!isAbsolute(destination) || this.busy())
      throw new Error("A move requires an idle vault and an absolute path");
    for (const handle of this.handles.values()) handle.check();
    // Stop admissions before the first asynchronous walk, including lazy
    // provisioning, concurrent moves and reservations released before commit.
    this.moving = true;
    try {
      return await this.relocate(destination, verify, request);
    } finally {
      this.moving = false;
    }
  }
  private async relocate(
    destination: string,
    verify?: (
      staged: string,
    ) => Promise<{ original: MoveProof; replacement: MoveProof; ownerDigest?: string }>,
    request?: MoveRequest,
  ) {
    const plan = request ? undefined : await this.estimateMove(destination);
    if (plan && !plan.enoughSpace) throw new Error("Insufficient free space for a verified move");
    this.checkAttachment();
    const release = plan ? this.pool.transfer(dirname(destination), plan.requiredBytes) : undefined;
    try {
      return await journaledMove(
        {
          profile: this.profile,
          source: this.binding,
          destination,
          check: () => {
            this.checkAttachment();
            if (this.busy()) throw new Error("Vault changed during relocation");
          },
          prepare: (instance, existing) => this.prepareMove(destination, instance, existing),
          commit: (binding) => {
            release?.();
            this.commitMove(binding);
          },
        },
        verify,
        request,
      );
    } finally {
      release?.();
    }
  }
  private prepareMove(next: string, instance: string, existing = false): Binding {
    this.checkAttachment();
    if (!uuid.test(instance) || instance === this.instanceId)
      throw new Error("Invalid destination instance");
    const binding: Binding = {
      ...this.binding,
      root: next,
      instanceId: instance,
      volumeId: nativeVolume(next),
      bindingRevision: this.bindingRevision + 1,
      inode: verifyDirectory(next).ino.toString(),
      directories: captureDirectories(next, this.binding.datasets),
    };
    if (!existing) {
      if (JSON.stringify(read(join(next, marker))) !== JSON.stringify(header(this.binding)))
        throw new Error("Staged vault header changed");
      persist(join(next, marker), header(binding));
      syncParent(next);
    }
    checkCatalog(binding);
    return binding;
  }
  private commitMove(binding: Binding, replacing?: { open: string[] }) {
    this.checkAttachment();
    if (this.busy()) throw new Error("Vault changed during relocation");
    checkCatalog(binding);
    this.releaseLock(() => this.authority.commit(binding, replacing));
  }
  /** Offline only: this profile's vault becomes another root that holds other datasets (an import, 2026-12-19). The
   * vault keeps its id and the profile its authority; the root, its instance and its catalog are new. `work` builds
   * that root and commits it by the one two-phase commit a move uses. Nothing is admitted here while it runs, and after
   * its commit this attachment is over. */
  async replaceOffline<T>(
    work: (at: {
      check: () => void;
      /** The binding that makes `root` the vault. `existing`: its marker was written by an earlier call. */
      prepare: (
        root: string,
        instance: string,
        catalog: Pick<Binding, "datasets" | "indexed">,
        existing: boolean,
      ) => Binding;
      commit: (binding: Binding, open: string[]) => void;
    }) => Promise<T>,
  ): Promise<T> {
    this.check();
    if (this.busy()) throw new Error("A replacement requires an idle vault");
    for (const handle of this.handles.values()) handle.check();
    this.moving = true;
    try {
      return await work({
        check: () => {
          this.checkAttachment();
          if (this.busy()) throw new Error("Vault changed during replacement");
        },
        prepare: (root, instance, catalog, existing) => {
          this.checkAttachment();
          if (!uuid.test(instance) || instance === this.instanceId)
            throw new Error("Invalid destination instance");
          const datasets = catalog.datasets.map((d) => ({ ...d }));
          const binding: Binding = {
            instanceId: instance,
            profileId: this.binding.profileId,
            volumeId: nativeVolume(root),
            bindingRevision: this.bindingRevision + 1,
            version: 1,
            root,
            id: this.binding.id,
            inode: verifyDirectory(root).ino.toString(),
            datasets,
            indexed: catalog.indexed,
            directories: captureDirectories(root, datasets),
          };
          validate(binding);
          if (!existing) {
            persist(join(root, marker), header(binding), true);
            syncParent(root);
          }
          checkCatalog(binding);
          return binding;
        },
        commit: (binding, open) => this.commitMove(binding, { open }),
      });
    } finally {
      this.moving = false;
    }
  }
  close() {
    if (!this.held) return;
    if (this.moving) throw new Error("Vault move in progress");
    if (this.external || this.leases.size)
      throw new Error("Vault still has active writers, readers or reservations");
    this.releaseLock();
  }
  /** A detach must not try to clean up by a path that might now point to
   * another drive. A verified future mount can supersede the old LOCK. */
  detachLost() {
    if (!this.held) return;
    if (this.external || this.moving || !this.fenced) throw new Error("Unconfirmed vault detach");
    this.held = false;
    this.guard.close();
  }
  private releaseLock(commit?: () => void) {
    try {
      this.checkLock();
      this.pool.flush();
      rmSync(this.lock);
      syncParent(this.lock);
      this.guard.check();
      commit?.();
    } finally {
      this.held = false;
      this.guard.close();
    }
  }
}

function directoryIdentity(root: string, id: string, device: bigint) {
  const dir = join(root, "datasets", id);
  return [dir, join(dir, "data"), join(dir, "derived"), join(dir, "work")]
    .map((path) => {
      const s = verifyDirectory(path);
      if (s.dev !== device || !s.ino) throw new Error("Unexpected vault directory identity");
      return s.ino.toString();
    })
    .join(":");
}

function captureDirectories(root: string, datasets: Dataset[]) {
  const device = verifyDirectory(root).dev;
  return Object.fromEntries(datasets.map((d) => [d.id, directoryIdentity(root, d.id, device)]));
}

function pathsFor(b: Binding, d: Dataset, guard: () => void): DatasetPaths {
  const dir = join(b.root, "datasets", d.id);
  const data = join(dir, "data"),
    derived = join(dir, "derived"),
    work = join(dir, "work");
  const device = verifyDirectory(b.root).dev;
  // Older v1 catalogs lack stored identities. Still fence every live handle.
  const expected =
    b.directories === undefined ? directoryIdentity(b.root, d.id, device) : b.directories[d.id];
  function check() {
    guard();
    if (directoryIdentity(b.root, d.id, device) !== expected)
      throw new Error("Vault dataset directory was replaced");
    const descriptor = read(join(dir, "descriptor.json"));
    if (
      descriptor.id !== d.id ||
      descriptor.kind !== d.kind ||
      descriptor.subject !== d.subject ||
      descriptor.format !== d.format
    )
      throw new Error("Mismatched dataset");
  }
  check();
  return { id: d.id, data, derived, work, check };
}

/** A tree's size: the bytes its paths name, the bytes its files hold with a hard link counted once, and the space
 * its files take with a hard link counted once (null where the platform does not say it: Windows). */
export type TreeSize = { logical: number; unique: number; allocated: number | null };
const nothing = (): TreeSize => ({
  logical: 0,
  unique: 0,
  allocated: process.platform === "win32" ? null : 0,
});

/** Missing or unreadable inventory propagates as an error, never as zero bytes. `within`, when given, also receives
 * the size of each entry directly inside `root`, by its name. */
export async function measureTree(
  root: string,
  seen = new Set<string>(),
  within?: Map<string, TreeSize>,
) {
  let entries = 0;
  const whole = nothing();
  let part: TreeSize | undefined;
  const device = (await lstat(root, { bigint: true })).dev;
  async function visit(path: string, depth: number) {
    if (depth > 128) throw new Error("Vault path too deep");
    const file = await lstat(path, { bigint: true });
    if (file.dev !== device || (!file.isDirectory() && !file.isFile()))
      throw new Error("Unexpected vault entry");
    entries++;
    const sizes = part ? [whole, part] : [whole];
    if (file.isFile()) for (const size of sizes) size.logical += Number(file.size);
    const key = file.dev + ":" + file.ino;
    if (file.ino !== 0n && seen.has(key)) return;
    if (file.ino !== 0n) seen.add(key);
    for (const size of sizes) {
      if (file.isFile()) size.unique += Number(file.size);
      if (file.blocks < 0n) size.allocated = null;
      if (size.allocated !== null) size.allocated += Number(file.blocks) * 512;
    }
    if (file.isDirectory())
      for await (const item of await opendir(path)) {
        if (within && depth === 0) {
          part = nothing();
          within.set(item.name, part);
        }
        await visit(join(path, item.name), depth + 1);
        if (depth === 0) part = undefined;
      }
  }
  await visit(root, 0);
  return { logical: whole.logical, unique: whole.unique, allocated: whole.allocated, entries };
}
