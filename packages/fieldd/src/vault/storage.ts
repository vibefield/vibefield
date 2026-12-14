import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { lstat, opendir, statfs } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { directory, fingerprint, readSafe } from "./migration-io";
import { copyClosedVault } from "./move";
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
type Binding = {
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
const bindingName = "storage-vault.v1.json";
const requiredName = "storage-vault.required.json";
function requiresVault(profile: string) {
  try {
    lstatSync(join(profile, requiredName));
    return true;
  } catch (e) {
    if (absent(e)) return false;
    throw e;
  }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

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

function controlStamp(path: string) {
  const s = lstatSync(path, { bigint: true });
  if (!s.isFile() || s.nlink !== 1n || !s.ino) throw new Error("Unexpected vault metadata link");
  return fingerprint(s) + ":" + s.mtimeNs;
}

function read(path: string) {
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) throw new Error("Unexpected vault metadata link");
  const file = openSync(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const s = fstatSync(file, { bigint: true });
    if (!s.isFile() || s.dev !== before.dev || s.ino !== before.ino || s.size > 4n * 1024n * 1024n)
      throw new Error("Invalid vault metadata");
    return JSON.parse(readFileSync(file, "utf8"));
  } finally {
    closeSync(file);
  }
}

function persist(path: string, data: unknown, create = false) {
  const tmp = create ? path : path + "." + randomUUID();
  const body = JSON.stringify(data) + "\n";
  if (Buffer.byteLength(body) > 4 * 1024 * 1024) throw new Error("Vault metadata too large");
  writeFileSync(tmp, body, { mode: 0o600, flag: "wx", flush: true });
  if (!create) renameSync(tmp, path);
  syncParent(path);
}

function syncParent(path: string) {
  if (process.platform !== "win32") {
    const d = openSync(dirname(path), "r");
    try {
      fsyncSync(d);
    } finally {
      closeSync(d);
    }
  }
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
function checkRoot(b: Binding) {
  const s = verifyDirectory(b.root);
  assertRootPermissions(b.root, s, false);
  const m = read(join(b.root, marker));
  if (s.ino.toString() !== b.inode || m.id !== b.id || m.version !== 1 || m.recovery !== b.recovery)
    throw new Error("Wrong vault attached");
  if (verifyDirectory(join(b.root, "datasets")).dev !== s.dev)
    throw new Error("Unexpected nested vault mount");
  return s;
}
function createDataset(b: Binding, kind: string, subject: string): Dataset {
  const d = { kind, subject: datasetKey(kind, subject), format: 1, id: randomUUID() };
  // The new directory identity is known only after all four directories exist.
  const { directories: _directories, ...prior } = b;
  validate({ ...prior, datasets: [...b.datasets, d] });
  const root = join(b.root, "datasets", d.id);
  mkdirSync(root, { mode: 0o700 });
  for (const name of ["data", "derived", "work"]) mkdirSync(join(root, name), { mode: 0o700 });
  persist(join(root, "descriptor.json"), d, true);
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
  private readonly token = randomUUID();
  private readonly dev: bigint;
  private readonly lock: string;
  private held = true;
  private moving = false;
  private bindingStamp: string;
  private readonly requiredStamp: string | undefined;
  private readonly handles = new Map<string, DatasetPaths>();
  private reserved = 0;
  private constructor(
    private readonly profile: string,
    private readonly binding: Binding,
  ) {
    validate(binding);
    const root = checkRoot(binding);
    this.dev = root.dev;
    assertRootPermissions(binding.root, root, true);
    this.bindingStamp = controlStamp(join(profile, bindingName));
    this.requiredStamp = requiresVault(profile)
      ? controlStamp(join(profile, requiredName))
      : undefined;
    this.lock = join(binding.root, "LOCK");
    // A stale file is a recovery case. A PID alone never authorizes lock theft.
    persist(this.lock, { token: this.token, pid: process.pid }, true);
    try {
      if (JSON.stringify(read(join(profile, bindingName))) !== JSON.stringify(binding))
        throw new Error("Binding changed during attachment");
      for (const dataset of binding.datasets) this.paths(dataset);
    } catch (error) {
      this.close();
      throw error;
    }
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
      recovery: receipt.snapshot,
      root,
      inode: verifyDirectory(root).ino.toString(),
      directories: captureDirectories(root, catalog.datasets),
    };
    validate(binding);
    checkRoot(binding);
    for (const d of binding.datasets)
      pathsFor(binding, d, () => {
        checkRoot(binding);
      });
    persist(
      join(profile, requiredName),
      { version: 1, id: binding.id, recovery: binding.recovery },
      true,
    );
    persist(join(profile, bindingName), binding, true);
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
        throw new Error("Restored data is private and awaits owner review");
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
    if (requiresVault(profile)) {
      const marker = read(join(profile, requiredName));
      if (
        marker?.version !== 1 ||
        marker?.id !== binding.id ||
        marker?.recovery !== binding.recovery
      )
        throw new Error("Vault identity differs from profile");
    }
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
      version: 1,
      root,
      id: randomUUID(),
      inode: verifyDirectory(root).ino.toString(),
      datasets: [],
      indexed,
    };
    persist(join(root, marker), { id: b.id, version: 1 }, true);
    for (const { kind, subject } of datasets) b.datasets.push(createDataset(b, kind, subject));
    b.directories = captureDirectories(root, b.datasets);
    const prepared = b.datasets.map((d) =>
      pathsFor(b, d, () => {
        checkRoot(b);
      }),
    );
    await prepare(prepared);
    for (const handle of prepared) handle.check();
    checkRoot(b);
    syncParent(root);
    // Publish only after every owner has finished provisioning its paths.
    // A lost binding must never silently reopen stale retained payloads.
    persist(join(profile, requiredName), { version: 1, id: b.id }, true);
    persist(join(profile, bindingName), b, true);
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
    if (
      !this.held ||
      checkRoot(this.binding).dev !== this.dev ||
      read(this.lock).token !== this.token
    )
      throw new Error("Vault unavailable or attachment expired");
  }
  private checkControl() {
    if (
      controlStamp(join(this.profile, bindingName)) !== this.bindingStamp ||
      (this.requiredStamp === undefined
        ? requiresVault(this.profile)
        : controlStamp(join(this.profile, requiredName)) !== this.requiredStamp)
    )
      throw new Error("Vault binding changed during attachment");
  }
  private checkAttachment() {
    this.checkLock();
    this.checkControl();
  }
  check() {
    if (this.moving) throw new Error("Vault move in progress");
    this.checkAttachment();
  }
  private paths(d: Dataset) {
    const existing = this.handles.get(d.id);
    if (existing) {
      existing.check();
      return existing;
    }
    const handle = pathsFor(this.binding, d, () => this.check());
    this.handles.set(d.id, handle);
    return handle;
  }
  dataset(kind: string, subject: string, create = false) {
    this.check();
    const key = datasetKey(kind, subject);
    let d = this.binding.datasets.find((v) => v.kind === kind && v.subject === key);
    if (!d && create) {
      const prior =
        this.binding.directories ?? captureDirectories(this.root, this.binding.datasets);
      if (!this.binding.directories) for (const handle of this.handles.values()) handle.check();
      d = createDataset(this.binding, kind, subject);
      const next = [...this.binding.datasets, d];
      const directories = { ...prior, [d.id]: directoryIdentity(this.root, d.id, this.dev) };
      this.check();
      const path = join(this.profile, bindingName);
      persist(path, { ...this.binding, datasets: next, directories });
      this.bindingStamp = controlStamp(path);
      this.binding.datasets = next;
      this.binding.directories = directories;
    }
    if (d?.format !== 1) throw new Error("Dataset missing or unsupported");
    return this.paths(d);
  }
  /** Used only for notices. Never turn this observation into a write grant. */
  async observeVolume() {
    const volume = await sampleVolume(this.root);
    if (!this.held || volume.device !== String(this.dev) || volume.inode !== this.binding.inode)
      throw new Error("Vault volume changed");
    const manifest = JSON.parse((await readSafe(join(this.root, marker), 4096)).toString("utf8"));
    const lock = JSON.parse((await readSafe(this.lock, 4096)).toString("utf8"));
    if (
      !this.held ||
      manifest.id !== this.binding.id ||
      manifest.version !== 1 ||
      manifest.recovery !== this.binding.recovery ||
      lock.token !== this.token
    )
      throw new Error("Vault attachment changed");
    this.checkControl();
    return volume;
  }
  space() {
    this.check();
    const { bsize, bavail, blocks } = statfsSync(this.root, { bigint: true });
    const free = Number(bsize * bavail);
    const total = Number(bsize * blocks);
    if (!Number.isSafeInteger(free) || !Number.isSafeInteger(total) || total <= 0)
      throw new Error("Unknown vault capacity");
    const reserve = Math.min(2 ** 30, Math.ceil(total * 0.02));
    return {
      free,
      total,
      reserved: this.reserved,
      available: Math.max(0, free - this.reserved - reserve),
      low: free <= reserve,
    };
  }
  reserve(peak: number) {
    if (!Number.isSafeInteger(peak) || peak < 0 || peak > this.space().available)
      throw new Error("Insufficient free space for this operation");
    this.reserved += peak;
    let live = true;
    return () => {
      if (live) {
        this.reserved -= peak;
        live = false;
      }
    };
  }
  async inventory() {
    const seen = new Set<string>();
    const rows = [];
    for (const d of this.binding.datasets) {
      const paths = this.paths(d);
      const { logical, allocated } = await measureTree(dirname(paths.data), seen);
      paths.check();
      rows.push({ kind: d.kind, id: d.id, logical, allocated });
    }
    return { space: this.space(), datasets: rows };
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
      this.reserved !== 0 ||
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
    const control = statfsSync(this.profile, { bigint: true });
    if (drive.bsize <= 0n || drive.blocks <= 0n || control.bsize <= 0n)
      throw new Error("Unknown move capacity");
    const { unique, entries } = await measureTree(this.root);
    const required = BigInt(unique) + (BigInt(entries) + 8n) * drive.bsize;
    const floor = (drive.bsize * drive.blocks) / 50n;
    const reserve = floor < 2n ** 30n ? floor : 2n ** 30n;
    const local = 16n * 1024n * 1024n;
    const free = drive.bsize * drive.bavail;
    const profileFree = control.bsize * control.bavail;
    const profileShares = parent.dev === verifyDirectory(this.profile).dev;
    this.checkAttachment();
    return {
      sameVolume: parent.dev === this.dev,
      uniqueBytes: unique,
      requiredBytes: Number(required),
      freeBytes: Number(free),
      profileFreeBytes: Number(profileFree),
      enoughSpace:
        profileFree >= local && free >= required + reserve + (profileShares ? local : 0n),
    };
  }
  /** Offline only. The local binding is the commit point. The old copy
   * remains untouched and a failed destination is never auto-adopted. */
  async moveOffline(
    destination: string,
    verify?: (staged: string) => Promise<{ original: MoveProof; replacement: MoveProof }>,
  ) {
    this.check();
    if (!isAbsolute(destination) || this.reserved !== 0)
      throw new Error("A move requires an idle vault and an absolute path");
    for (const handle of this.handles.values()) handle.check();
    // Stop admissions before the first asynchronous walk, including lazy
    // provisioning, concurrent moves and reservations released before commit.
    this.moving = true;
    try {
      return await this.relocate(destination, verify);
    } finally {
      this.moving = false;
    }
  }
  private async relocate(
    destination: string,
    verify?: (staged: string) => Promise<{ original: MoveProof; replacement: MoveProof }>,
  ) {
    const next = resolve(destination);
    if (!(await this.estimateMove(destination)).enoughSpace)
      throw new Error("Insufficient free space for a verified move");
    verifyDirectory(dirname(next));
    if (
      inside(this.root, next) ||
      inside(next, this.root) ||
      inside(this.profile, next) ||
      inside(next, this.profile)
    )
      throw new Error("Move destination overlaps the existing vault or profile");
    const operation = randomUUID();
    const intent = join(this.profile, "vault-move-" + operation + ".json");
    persist(
      intent,
      { operation, source: this.root, destination: next, id: this.binding.id, phase: "copying" },
      true,
    );
    assertUnmanagedDestination(next);
    await makePrivateRoot(next);
    const target = verifyDirectory(next);
    await copyClosedVault(this.root, next, () => this.checkAttachment());
    syncParent(next);
    const binding = {
      ...this.binding,
      root: next,
      inode: target.ino.toString(),
      directories: captureDirectories(next, this.binding.datasets),
    };
    const proof = await verify?.(next);
    const ready = checkRoot(binding);
    if (ready.dev !== target.dev) throw new Error("Destination mount changed");
    assertUnmanagedDestination(next);
    assertRootPermissions(next, ready, true);
    for (const d of binding.datasets)
      pathsFor(binding, d, () => {
        checkRoot(binding);
      });
    this.checkAttachment();
    if (
      this.reserved !== 0 ||
      JSON.stringify(read(join(this.profile, bindingName))) !== JSON.stringify(this.binding)
    )
      throw new Error("Vault changed during relocation");
    persist(intent, {
      operation,
      ...proof,
      source: this.root,
      destination: next,
      id: this.binding.id,
      phase: "verified",
    });
    this.checkAttachment();
    persist(join(this.profile, bindingName), binding);
    this.releaseLock();
    persist(intent, {
      operation,
      ...proof,
      source: this.root,
      destination: next,
      id: this.binding.id,
      phase: "retained",
    });
    return operation;
  }
  close() {
    if (!this.held) return;
    if (this.moving) throw new Error("Vault move in progress");
    this.releaseLock();
  }
  private releaseLock() {
    // A move intentionally replaces the binding before releasing the old
    // lock. Only verify that this exact lock and vault are still ours.
    this.checkLock();
    if (this.reserved !== 0) throw new Error("Vault still has outstanding reservations");
    rmSync(this.lock);
    this.held = false;
    syncParent(this.lock);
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

/** Missing or unreadable inventory propagates as an error, never as zero bytes. */
export async function measureTree(root: string, seen = new Set<string>()) {
  let unique = 0,
    entries = 0;
  let logical = 0,
    allocated: number | null = process.platform === "win32" ? null : 0;
  const device = (await lstat(root, { bigint: true })).dev;
  async function visit(path: string, depth: number) {
    if (depth > 128) throw new Error("Vault path too deep");
    const file = await lstat(path, { bigint: true });
    if (file.dev !== device || (!file.isDirectory() && !file.isFile()))
      throw new Error("Unexpected vault entry");
    entries++;
    if (file.isFile()) logical += Number(file.size);
    const key = file.dev + ":" + file.ino;
    if (file.ino !== 0n && seen.has(key)) return;
    if (file.ino !== 0n) seen.add(key);
    if (file.isFile()) unique += Number(file.size);
    if (file.blocks < 0n) allocated = null;
    if (allocated !== null) allocated += Number(file.blocks) * 512;
    if (file.isDirectory())
      for await (const item of await opendir(path)) await visit(join(path, item.name), depth + 1);
  }
  await visit(root, 0);
  return { logical, allocated, unique, entries };
}
