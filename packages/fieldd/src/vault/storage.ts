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
import { lstat, opendir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { copyClosedVault } from "./move";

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
  root: string;
  id: string;
  inode: string;
  datasets: Dataset[];
  indexed: boolean;
};
const marker = "vault.json";
const bindingName = "storage-vault.v1.json";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

export function inside(parent: string, path: string) {
  const rest = relative(parent, path);
  return rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest);
}

function verifyDirectory(path: string) {
  const s = lstatSync(path, { bigint: true });
  if (!s.isDirectory() || realpathSync(path) !== path)
    throw new Error("Vault directory was replaced");
  return s;
}

function read(path: string) {
  const file = openSync(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const s = fstatSync(file);
    if (!s.isFile() || s.size > 4 * 1024 * 1024) throw new Error("Invalid vault metadata");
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
  const m = read(join(b.root, marker));
  if (s.ino.toString() !== b.inode || m.id !== b.id || m.version !== 1)
    throw new Error("Wrong vault attached");
  verifyDirectory(join(b.root, "datasets"));
  return s;
}
function createDataset(b: Binding, kind: string, subject: string): Dataset {
  const d = { kind, subject: datasetKey(kind, subject), format: 1, id: randomUUID() };
  validate({ ...b, datasets: [...b.datasets, d] });
  const root = join(b.root, "datasets", d.id);
  mkdirSync(root, { mode: 0o700 });
  for (const name of ["data", "derived", "work"]) mkdirSync(join(root, name), { mode: 0o700 });
  persist(join(root, "descriptor.json"), d, true);
  syncParent(root);
  return d;
}

export class Vault {
  private readonly token = randomUUID();
  private readonly dev: bigint;
  private readonly lock: string;
  private held = true;
  private reserved = 0;
  private constructor(
    private readonly profile: string,
    private readonly binding: Binding,
  ) {
    validate(binding);
    this.dev = checkRoot(binding).dev;
    this.lock = join(binding.root, "LOCK");
    // A stale file is a recovery case. A PID alone never authorizes lock theft.
    persist(this.lock, { token: this.token, pid: process.pid }, true);
    try {
      if (JSON.stringify(read(join(profile, bindingName))) !== JSON.stringify(binding))
        throw new Error("Binding changed during attachment");
      for (const dataset of binding.datasets) this.paths(dataset).check();
    } catch (error) {
      this.close();
      throw error;
    }
  }
  static attach(profile: string): Vault | undefined {
    let binding: Binding;
    try {
      binding = read(join(profile, bindingName));
    } catch (e) {
      if (absent(e)) return undefined;
      throw e;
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
    if (inside(profile, root) || inside(root, profile) || existsSync(join(profile, bindingName)))
      throw new Error("Vault already bound or overlaps profile");
    mkdirSync(root, { mode: 0o700 });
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
    await prepare(
      b.datasets.map((d) =>
        pathsFor(b, d, () => {
          checkRoot(b);
        }),
      ),
    );
    checkRoot(b);
    syncParent(root);
    // Publish only after every owner has finished provisioning its paths.
    persist(join(profile, bindingName), b, true);
  }
  get indexed() {
    return this.binding.indexed;
  }
  get root() {
    return this.binding.root;
  }
  check() {
    if (
      !this.held ||
      checkRoot(this.binding).dev !== this.dev ||
      read(this.lock).token !== this.token
    )
      throw new Error("Vault unavailable or attachment expired");
  }
  private paths(d: Dataset) {
    return pathsFor(this.binding, d, () => this.check());
  }
  dataset(kind: string, subject: string, create = false) {
    this.check();
    const key = datasetKey(kind, subject);
    let d = this.binding.datasets.find((v) => v.kind === kind && v.subject === key);
    if (!d && create) {
      d = createDataset(this.binding, kind, subject);
      const next = [...this.binding.datasets, d];
      persist(join(this.profile, bindingName), { ...this.binding, datasets: next });
      this.binding.datasets = next;
    }
    if (d?.format !== 1) throw new Error("Dataset missing or unsupported");
    return this.paths(d);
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
      const bytes = await measureTree(dirname(paths.data), seen);
      paths.check();
      rows.push({ kind: d.kind, id: d.id, ...bytes });
    }
    return { space: this.space(), datasets: rows };
  }
  /** Offline only. The local binding is the commit point. The old copy
   * remains untouched and a failed destination is never auto-adopted. */
  async moveOffline(destination: string) {
    this.check();
    if (!isAbsolute(destination) || this.reserved !== 0)
      throw new Error("A move requires an idle vault and an absolute path");
    const next = resolve(destination);
    verifyDirectory(dirname(next));
    if (
      inside(this.root, next) ||
      inside(next, this.root) ||
      inside(this.profile, next) ||
      inside(next, this.profile)
    )
      throw new Error("Move destination overlaps the existing vault or profile");
    const intent = join(this.profile, "vault-move-" + randomUUID() + ".json");
    persist(
      intent,
      { source: this.root, destination: next, id: this.binding.id, phase: "copying" },
      true,
    );
    mkdirSync(next, { mode: 0o700 });
    await copyClosedVault(this.root, next, () => this.check());
    syncParent(next);
    const binding = { ...this.binding, root: next, inode: verifyDirectory(next).ino.toString() };
    checkRoot(binding);
    for (const d of binding.datasets)
      pathsFor(binding, d, () => {
        checkRoot(binding);
      });
    this.check();
    if (
      this.reserved !== 0 ||
      JSON.stringify(read(join(this.profile, bindingName))) !== JSON.stringify(this.binding)
    )
      throw new Error("Vault changed during relocation");
    persist(intent, {
      source: this.root,
      destination: next,
      id: this.binding.id,
      phase: "verified",
    });
    persist(join(this.profile, bindingName), binding);
    this.close();
    persist(intent, {
      source: this.root,
      destination: next,
      id: this.binding.id,
      phase: "retained",
    });
  }
  close() {
    if (!this.held) return;
    this.check();
    if (this.reserved !== 0) throw new Error("Vault still has outstanding reservations");
    rmSync(this.lock);
    this.held = false;
    syncParent(this.lock);
  }
}

function pathsFor(b: Binding, d: Dataset, guard: () => void): DatasetPaths {
  const dir = join(b.root, "datasets", d.id);
  const data = join(dir, "data"),
    derived = join(dir, "derived"),
    work = join(dir, "work");
  function check() {
    guard();
    for (const path of [dir, data, derived, work]) verifyDirectory(path);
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
  let logical = 0,
    allocated = 0;
  async function visit(path: string, depth: number) {
    if (depth > 128) throw new Error("Vault path too deep");
    const file = await lstat(path, { bigint: true });
    if (!file.isDirectory() && !file.isFile()) throw new Error("Unexpected vault entry");
    if (file.isFile()) logical += Number(file.size);
    const key = file.dev + ":" + file.ino;
    if (file.ino !== 0n && seen.has(key)) return;
    if (file.ino !== 0n) seen.add(key);
    allocated += Number(file.blocks) * 512;
    if (file.isDirectory())
      for await (const item of await opendir(path)) await visit(join(path, item.name), depth + 1);
  }
  await visit(root, 0);
  return { logical, allocated };
}
