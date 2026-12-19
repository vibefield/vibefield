import { lstat, readdir, readlink } from "node:fs/promises";
import { dirname, join, parse, sep } from "node:path";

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
