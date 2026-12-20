import { lstat, readdir, readlink, realpath, statfs } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from "node:path";
import { Authority } from "./authority";
import { exists } from "./migration-io";
import { nativeFilesystem, nativeVolume } from "./native";

// THE DRIVES A VAULT OR AN EXPORT CAN GO ON, AS A PERSON KNOWS THEM (2026-12-19): by the name the system shows. A name is
// said, never used: every operation is given a path by the desktop and checks that place itself.

/** Where macOS shows every volume. The startup volume is there too, as a link to `/`. */
const VOLUMES = "/Volumes";
/** Where Linux desktops mount what is plugged in, each under a folder of the person's or of the drive's own name. */
const MOUNTED = ["/media", "/run/media", "/mnt"];

async function mountedAt(path: string) {
  try {
    const [here, above] = await Promise.all([
      lstat(path, { bigint: true }),
      lstat(dirname(path), { bigint: true }),
    ]);
    return here.isDirectory() && here.dev !== above.dev;
  } catch {
    return false;
  }
}

/** The volume of the nearest folder above a place that is there: what stands where a folder that is gone stood
 * (2026-12-19). A drive that is away takes its mount point with it, or leaves a bare folder on the computer's own
 * drive, so for a place that was on it the answer is another volume. Undefined where no volume can be read. */
export async function volumeAbove(path: string): Promise<string | undefined> {
  let at = dirname(path);
  while (!(await exists(at))) {
    const up = dirname(at);
    if (up === at) return undefined;
    at = up;
  }
  try {
    return nativeVolume(at);
  } catch {
    return undefined;
  }
}

/** The name of the volume a path is on, as the system shows it. Null where it shows none that can be told from here. */
export async function volumeName(path: string, volumes = VOLUMES): Promise<string | null> {
  if (process.platform === "win32") return parse(path).root.replace(/[\\/]+$/, "") || null;
  const under = (parent: string) =>
    path.startsWith(parent + sep) ? path.slice(parent.length + 1).split(sep) : undefined;
  if (process.platform === "darwin") {
    const [name] = under(volumes) ?? [];
    if (name && (await mountedAt(join(volumes, name)))) return name;
    try {
      for (const each of await readdir(volumes))
        if ((await readlink(join(volumes, each)).catch(() => undefined)) === "/") return each;
    } catch {
      // no listing: no name
    }
    return null;
  }
  for (const parent of MOUNTED) {
    const parts = under(parent) ?? [];
    for (let depth = 1; depth <= Math.min(2, parts.length); depth++)
      if (await mountedAt(join(parent, ...parts.slice(0, depth)))) return parts[depth - 1] ?? null;
  }
  return null;
}

/** Why a drive cannot hold a vault. An export goes on any drive that can be written. */
type Refused = "format" | "network" | "read-only";
export type Drive = {
  /** Where the desktop makes a vault's or an export's folder: the volume's own folder, or the folder a person chose.
   * The desktop keeps it. No window is told. */
  place: string;
  name: string | null;
  /** The drive the profile is on. */
  internal: boolean;
  free: number;
  total: number;
  /** This profile's vault is on it now. */
  vault: boolean;
  format?: string;
  refused?: Refused;
  /** The chosen folder's own name. */
  folder?: string;
  /** The volume by its identity, for what the desktop remembers of a drive between two listings. */
  volume?: string;
};

/** Formats that keep no owner for a file, or no second name for one: a vault needs both. */
const UNFIT = new Set(["exfat", "msdos", "vfat", "fat", "ntfs", "udf", "cd9660", "iso9660"]);
/** A format by the name a person knows it by. One that is not here goes by the system's own word. */
const FORMATS = new Map([
  ["apfs", "APFS"],
  ["hfs", "Mac OS Extended"],
  ["exfat", "exFAT"],
  ["msdos", "FAT"],
  ["vfat", "FAT"],
  ["ntfs", "NTFS"],
  ["smbfs", "SMB"],
  ["cifs", "SMB"],
  ["smb2", "SMB"],
  ["nfs", "NFS"],
  ["afpfs", "AFP"],
  ["webdav", "WebDAV"],
  ["btrfs", "Btrfs"],
  ["xfs", "XFS"],
  ["zfs", "ZFS"],
]);

/** How the drives of this computer are found and asked. A test stands its own folders in for them. */
export type Look = {
  /** Every place a volume is mounted. The profile's own drive need not be among them. */
  mounts(): Promise<string[]>;
  filesystem(path: string): ReturnType<typeof nativeFilesystem>;
  name(path: string): Promise<string | null>;
  volume(path: string): string | undefined;
  /** What tells two drives apart while both are mounted. */
  device(path: string): Promise<string>;
};

async function folders(parent: string) {
  try {
    return (await readdir(parent)).sort().map((name) => join(parent, name));
  } catch {
    return [];
  }
}
const system: Look = {
  async mounts() {
    if (process.platform === "win32") {
      const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `${letter}:\\`);
      const there = await Promise.all(letters.map((root) => exists(root).catch(() => false)));
      return letters.filter((_, at) => there[at]);
    }
    const found: string[] = [];
    const under = process.platform === "darwin" ? [VOLUMES] : MOUNTED;
    for (const parent of under)
      for (const path of await folders(parent)) {
        if (await mountedAt(path)) found.push(path);
        else if (process.platform !== "darwin")
          for (const inner of await folders(path)) if (await mountedAt(inner)) found.push(inner);
      }
    return found;
  },
  filesystem: nativeFilesystem,
  name: (path) => volumeName(path),
  device: async (path) => String((await lstat(path, { bigint: true })).dev),
  volume(path) {
    try {
      return nativeVolume(path);
    } catch {
      return undefined;
    }
  },
};

/** The drives a person can choose for a vault or an export, the profile's own first. With `folder`, the one row of the
 * drive that folder is on, for the folder itself. Nothing is written or made anywhere, and a drive that will not say
 * how much room it has is not listed: nothing can be promised of it. */
export async function drives(profile: string, folder?: string, look: Look = system) {
  const home = await look.device(profile);
  let held: string | undefined;
  try {
    held = await look.device(Authority.prepared(profile).root);
  } catch {
    // an unbound profile, or a vault whose drive is away: no drive here holds it
  }
  async function row(place: string, chosen?: string): Promise<Drive | undefined> {
    try {
      const info = await lstat(place, { bigint: true });
      if (!info.isDirectory()) return undefined;
      const { bsize, blocks, bavail } = await statfs(place, { bigint: true });
      const total = Number(blocks * bsize);
      const free = Number(bavail * bsize);
      if (!Number.isSafeInteger(total) || !Number.isSafeInteger(free) || total <= 0 || free < 0)
        return undefined;
      const on = look.filesystem(place);
      const refused: Refused | undefined = !on
        ? undefined
        : !on.writable
          ? "read-only"
          : !on.local
            ? "network"
            : UNFIT.has(on.type)
              ? "format"
              : undefined;
      const volume = look.volume(place);
      const device = await look.device(place);
      return {
        place,
        name: await look.name(place),
        internal: device === home,
        free,
        total,
        vault: device === held,
        ...(on ? { format: FORMATS.get(on.type) ?? on.type } : {}),
        ...(refused ? { refused } : {}),
        ...(chosen ? { folder: chosen } : {}),
        ...(volume ? { volume } : {}),
      };
    } catch {
      return undefined;
    }
  }
  if (folder !== undefined) {
    if (!isAbsolute(folder) || resolve(folder) !== folder || (await realpath(folder)) !== folder)
      throw new Error("Choose a folder by its own canonical path");
    const one = await row(folder, basename(folder));
    return { drives: one ? [one] : [] };
  }
  const own = await row(profile);
  const listed = own ? [own] : [];
  const seen = new Set<string>([home]);
  for (const mount of await look.mounts()) {
    const each = await row(mount);
    // What cannot be written holds neither a vault nor an export: not a choice, so not a row.
    if (!each || each.refused === "read-only") continue;
    const device = await look.device(mount);
    if (seen.has(device)) continue;
    seen.add(device);
    listed.push(each);
  }
  return { drives: listed };
}
