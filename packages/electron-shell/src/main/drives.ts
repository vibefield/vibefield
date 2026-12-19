import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";

// 2026-12-19 (DESIGN.md §9 "Ejecting the vault's drive") — every call VibeField makes to the system's volumes, behind
// ONE seam: the listing, the unmount hook (apps/desktop/native/macos/drives/adapter.mm) and the eject request. Main's
// Eject (vault-eject.ts) is written against `DriveSystem` alone, so its tests hand it a fake and no test touches a real
// volume. Built for macOS only: elsewhere there is no system here (null), so there is no hook, no Eject row and no
// Eject.

/** One mounted local volume, as the system lists it. */
export interface MountedVolume {
  /** The id a vault's binding records for its drive: "macos:" and the volume UUID's 32 hex digits. */
  readonly volume: string;
  /** The volume's name as Finder shows it; null where the system gives none. */
  readonly name: string | null;
  /** Where it is mounted. It is handed to the system's eject alone, never to a window. */
  readonly mount: string;
  /** The whole disk it is on: the volumes of one device leave together when it is ejected. */
  readonly device: string | null;
  /** The system offers it to be ejected (an external drive, a disk image), unlike the startup disk. */
  readonly ejectable: boolean;
}

export interface DriveSystem {
  volumes(): readonly MountedVolume[];
  /** From now on an unmount of a held volume is refused as busy, and `heard` is told which. False: this process can't
   * hear them (not Electron main's AppKit thread). */
  watch(heard: (volume: string) => void): boolean;
  /** The volumes refused from now on; it replaces the last set. The system asks VibeField about these volumes alone,
   * matched by their UUIDs, and about nothing at all while none is held. */
  hold(volumes: readonly string[]): void;
  /** Nothing is heard or refused from now on. */
  unwatch(): void;
  /** Ask the system to eject the drive the volume is on (the whole device, as Finder's eject does); true once it has. */
  eject(drive: MountedVolume): Promise<boolean>;
}

interface NativeDrives {
  volumes(): unknown;
  watch(heard: (volume: string) => void): boolean;
  hold(volumes: string[]): void;
  unwatch(): void;
}

const VOLUME_ID = /^macos:[0-9a-f]{32}$/;
/** Long enough for a slow external drive to flush and spin down; a request still out then is no eject. */
export const EJECT_BOUND_MS = 60_000;

/** The system's own eject, as Finder's: the whole device, every volume on it. A fixed program at a fixed path, its one
 * argument the mount point the listing just gave (never a person's word). */
export function systemEject(mount: string, boundMs = EJECT_BOUND_MS): Promise<boolean> {
  if (!isAbsolute(mount) || mount === "/") return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile("/usr/sbin/diskutil", ["eject", mount], { timeout: boundMs }, (error) =>
      resolve(error === null),
    );
  });
}

function listed(raw: unknown): MountedVolume[] {
  if (!Array.isArray(raw)) return [];
  const volumes: MountedVolume[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const { volume, name, mount, device, ejectable } = item as Record<string, unknown>;
    if (
      typeof volume !== "string" ||
      !VOLUME_ID.test(volume) ||
      typeof mount !== "string" ||
      !isAbsolute(mount) ||
      (name !== null && typeof name !== "string") ||
      (device !== null && typeof device !== "string") ||
      typeof ejectable !== "boolean"
    )
      continue;
    volumes.push({ volume, name, mount, device, ejectable });
  }
  return volumes;
}

/** The system's volumes on this Mac, or null where VibeField has none to call: off macOS, or a build without the
 * addon (said by `onError` only when it would not load). Loaded once, here, as the haptic adapter is. */
export function createDriveSystem(options: {
  platform: string;
  path: string | null;
  exists?: (path: string) => boolean;
  load?: (path: string) => unknown;
  eject?: (mount: string) => Promise<boolean>;
  onError?: (error: unknown) => void;
}): DriveSystem | null {
  if (options.platform !== "darwin" || options.path === null) return null;
  const path = options.path;
  let addon: NativeDrives;
  try {
    if (!isAbsolute(path)) throw new Error("drives addon path must be absolute");
    if (!(options.exists ?? existsSync)(path)) return null;
    const raw = (options.load ?? createRequire(__filename))(path) as Partial<NativeDrives> | null;
    if (
      typeof raw !== "object" ||
      raw === null ||
      typeof raw.volumes !== "function" ||
      typeof raw.watch !== "function" ||
      typeof raw.hold !== "function" ||
      typeof raw.unwatch !== "function"
    )
      throw new Error("drives addon has an invalid export surface");
    addon = raw as NativeDrives;
  } catch (error) {
    options.onError?.(error);
    return null;
  }
  const eject = options.eject ?? ((mount: string) => systemEject(mount));
  return {
    volumes: () => listed(addon.volumes()),
    watch: (heard) => addon.watch(heard) === true,
    hold: (volumes) => addon.hold(volumes.filter((volume) => VOLUME_ID.test(volume))),
    unwatch: () => addon.unwatch(),
    eject: (drive) => eject(drive.mount).catch(() => false),
  };
}
