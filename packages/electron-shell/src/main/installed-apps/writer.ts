import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  APP_INSTALL,
  type AppInstallRef,
  type AppInstallRefusal,
  type AppInstallResult,
  type AppInstallState,
  appInstallKey,
  InstalledAppHostFile,
  type InstalledAppRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import {
  bundleIdOf,
  bundleNameOf,
  hostFileOf,
  infoPlistOf,
  numberedName,
  PKG_INFO,
  sha256Hex,
  targetOf,
} from "./bundle";
import { type AppIconPort, faceCarriedBy, NO_APP_ICONS } from "./ports";
import { readInstalledRecord, writeInstalledRecord } from "./record";
import { type InstalledAppSeal, sealHolds, sealOf, UNSEALED } from "./seal";
import type { CodeSigner } from "./signer";

// IN-3 (2026-12-03; IN-D1 (a), IN-D2 (c)) — the app writer: writes, signs, renames, re-icons, repairs and trashes the
// apps VibeField installs, in ONE folder it is handed (`~/Applications/VibeField Apps` in a packaged VibeField; every
// test hands a temp root of its own). The bundle's bytes are bundle.ts's; the signature is signer.ts's.
//  - Everything it does is one act at a time, in the order asked (a queue, never a refusal for being busy). While an
//    install or a removal waits or runs, the app's state says so.
//  - It touches nothing in the folder its record does not name, except the hidden folders it makes and ends itself
//    while writing (`.<name>.<random>.app`). A name held by something VibeField did not write is `name-taken`; a
//    bundle whose code hash on disk is no longer the one VibeField signed is left where it is and forgotten.
//  - A bundle is written whole in a hidden folder beside its place, signed there, and moved in by one rename, so the
//    folder never shows half an app. A rewrite (a new name, a new icon, a moved or updated VibeField) puts the new
//    bundle in place the same way and removes its own old copy; an uninstall goes to the system Trash, never a delete.
//  - The record is written after every change, so a crash loses at most the act it was in.
//  - IN-4 (ruling 2, 2026-12-04; EL7): the record is read as untrusted. An entry whose bundle is not directly in the
//    folder is not an entry, at every level (R3); at custody's `sealed` level neither is one whose seal does not hold
//    (R1, R2: seal.ts). Only the entries it admits are ever loaded, so nothing else is shown installed, opened, synced,
//    repaired or removed. Every entry it writes is sealed again.

export interface HostFacts {
  /** the running VibeField's bundle, its real path (`ElectronAppShimHostPath`) */
  bundlePath: string;
  /** its CFBundleIdentifier (`ElectronAppShimHostBundleIdentifier`) */
  bundleId: string;
  /** Electron's `app_shim_loader` in its framework's Helpers, and the loader's sha256 */
  loaderPath: string;
  loaderDigest: string;
  /** `ElectronAppShimServerName` (APP_INSTALL.SERVER_NAME, or DEV_SERVER_NAME in a development build) */
  server: string;
  /** `ElectronAppShimHostArguments` */
  hostArguments: readonly string[];
  /** a development build: its apps take APP_INSTALL.DEV_BUNDLE_ID_PREFIX */
  development: boolean;
}

export interface AppWriterOptions {
  /** the apps folder; made when the first app is written */
  folder: string;
  /** the record's file (contracts `InstalledAppsRecord`) */
  recordFile: string;
  host: HostFacts;
  signer: CodeSigner;
  /** Electron's `shell.trashItem` */
  trash(path: string): Promise<void>;
  icons?: AppIconPort;
  /** the About panel's line (DESIGN.md §9, "Install as App") */
  about: string;
  /** IN-4 (ruling 2): custody's level and, at `sealed`, the key every entry is sealed with (seal.ts). Absent: `files`. */
  seal?: InstalledAppSeal;
  now?: () => number;
  logger?: Logger;
}

type Busy = "installing" | "removing";
type Listener = (key: string, state: AppInstallState) => void;

class Refused extends Error {
  constructor(readonly refusal: AppInstallRefusal) {
    super(refusal);
  }
}

const NAME_NUMBERS_MAX = 99;
/** A host file is a few hundred bytes; a larger one is not read. */
const HOST_FILE_MAX_BYTES = 16 * 1024;

export class AppWriter {
  readonly #o: AppWriterOptions;
  readonly #log: Logger;
  readonly #now: () => number;
  readonly #icons: AppIconPort;
  readonly #records = new Map<string, InstalledAppRecord>();
  readonly #seal: InstalledAppSeal;
  /** the record's entries read while custody's root could not be had: admitted at the first act once it can */
  #held: InstalledAppRecord[] | null = null;
  readonly #busy = new Map<string, Busy>();
  readonly #listeners = new Set<Listener>();
  #chain: Promise<void> = Promise.resolve();
  #loaded: Promise<void> | null = null;

  constructor(options: AppWriterOptions) {
    this.#o = options;
    this.#log = options.logger ?? createNoopLogger();
    this.#now = options.now ?? Date.now;
    this.#icons = options.icons ?? NO_APP_ICONS;
    this.#seal = options.seal ?? UNSEALED;
  }

  /** The record's file: it lies in the root of the person whose apps these are. */
  get recordFile(): string {
    return this.#o.recordFile;
  }

  /** The record read (`load`) and admitted; a connection is judged against it, never before it. */
  async loaded(): Promise<void> {
    await (this.#loaded ?? this.load());
    if (this.#held !== null) await this.#queue(null, null, () => this.#admitHeld());
  }

  /** Read the record; an app the person moved or deleted is forgotten (it is not VibeField's to look for). */
  load(): Promise<void> {
    if (this.#loaded !== null) return this.#loaded;
    this.#loaded = this.#queue(null, null, async () => {
      const read = await readInstalledRecord(this.#o.recordFile);
      if (read.unreadable) {
        this.#log.warn(
          "desktop.apps.record_unreadable",
          "The installed apps' record is not one this build reads; its apps are not VibeField's until installed again",
        );
      }
      if (read.dropped > 0) {
        this.#log.warn(
          "desktop.apps.record_dropped",
          "Entries of the installed apps' record this build cannot read were dropped",
          { dropped: read.dropped },
        );
      }
      if (this.#seal.level === "files") {
        // R4: nothing to seal with at this level, and nothing a seal would protect (seal.ts)
        this.#log.info(
          "desktop.apps.unsealed",
          "Installed apps are not sealed at this custody level; a program of this user could add one to the record",
        );
      }
      await this.#admit(read.apps);
    });
    return this.#loaded;
  }

  /** Take the entries the record holds: those whose bundle is in the folder (R3), whose seal holds at `sealed` (R1,
   * R2), and whose bundle is still there. Nothing is decided while the seal's key cannot be had: the entries are held,
   * untouched on disk, until an act finds it. */
  async #admit(read: readonly InstalledAppRecord[]): Promise<void> {
    const secret = this.#seal.level === "sealed" ? this.#seal.secret() : null;
    if (this.#seal.level === "sealed" && secret === null) {
      if (this.#held === null) {
        this.#log.warn(
          "desktop.apps.seal_unavailable",
          "Installed apps cannot be read until custody's root is available",
        );
      }
      this.#held = [...read];
      return;
    }
    this.#held = null;
    const folder = await realpath(this.#o.folder).catch(() => resolve(this.#o.folder));
    let outside = 0;
    let unsealed = 0;
    let gone = 0;
    for (const record of read) {
      if (!(await this.#inFolder(record.path, folder))) outside += 1;
      else if (secret !== null && !sealHolds(secret, record)) unsealed += 1;
      else if (await this.#bundleAt(record.path)) this.#records.set(record.key, record);
      else gone += 1;
    }
    if (outside > 0) {
      this.#log.warn(
        "desktop.apps.record_outside",
        "Entries of the installed apps' record outside the apps folder are not VibeField's apps",
        { outside },
      );
    }
    if (unsealed > 0) {
      // R2, R5: never repaired into sealed ones; the next Install of the same thing writes it again
      this.#log.warn(
        "desktop.apps.record_unsealed",
        "Entries of the installed apps' record without a seal that holds are not VibeField's apps",
        { unsealed },
      );
    }
    if (gone > 0) {
      this.#log.info(
        "desktop.apps.installed_gone",
        "Installed apps no longer in their place were forgotten",
        { gone },
      );
      await this.#save();
    }
  }

  async #admitHeld(): Promise<void> {
    if (this.#held === null) return;
    await this.#admit(this.#held);
    for (const key of this.#records.keys()) this.#notify(key);
  }

  /** R3: an app VibeField wrote lies directly in its folder, by real path. One no longer there is judged by the place
   * its entry names (it is then forgotten as gone). */
  async #inFolder(path: string, folder: string): Promise<boolean> {
    const real = await realpath(path).catch(() => null);
    if (real === null) return dirname(path) === folder;
    return real === path && dirname(real) === folder;
  }

  /** Whether an entry may be trusted now: at `sealed`, its seal holds (constant time); at `files`, it is admitted.
   * The host asks it first of the entry an app connects as (R2). */
  trusted(record: InstalledAppRecord): boolean {
    if (this.#records.get(record.key) !== record) return false;
    if (this.#seal.level === "files") return true;
    const secret = this.#seal.secret();
    return secret !== null && sealHolds(secret, record);
  }

  /** What the window's ⋯ shows for an app (the door adds `unavailable`). */
  state(key: string): AppInstallState {
    const busy = this.#busy.get(key);
    if (busy !== undefined) return { state: busy };
    const record = this.#records.get(key);
    return record === undefined
      ? { state: "available" }
      : { state: "installed", name: record.name };
  }

  record(key: string): InstalledAppRecord | undefined {
    return this.#records.get(key);
  }

  records(): readonly InstalledAppRecord[] {
    return [...this.#records.values()];
  }

  /** The record of the app at `bundlePath`, compared by real path; none when VibeField did not write it. */
  async recordAt(bundlePath: string): Promise<InstalledAppRecord | undefined> {
    const real = await realpath(bundlePath).catch(() => bundlePath);
    for (const record of this.#records.values()) if (record.path === real) return record;
    return undefined;
  }

  onChanged(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Install as App: write the app, sign it, move it into the folder, record it. An app already installed answers its
   * state (and is brought up to date). */
  install(ref: AppInstallRef): Promise<AppInstallResult> {
    const key = keyOf(ref);
    return this.#queue(key, "installing", async () => {
      try {
        await this.#admitHeld();
        // at `sealed`, nothing is written that cannot be sealed
        if (this.#seal.level === "sealed" && this.#seal.secret() === null) {
          throw new Refused("unavailable");
        }
        const existing = this.#records.get(key);
        if (existing !== undefined) {
          if (await this.#bundleAt(existing.path)) {
            await this.#bringUpToDate(existing, ref);
            return this.#ok(key);
          }
          this.#records.delete(key);
        }
        if (this.#records.size >= APP_INSTALL.APPS_MAX) throw new Refused("full");
        await this.#folderReady();
        await access(this.#o.host.loaderPath, constants.R_OK).catch(() => {
          throw new Refused("loader-missing");
        });
        const name = await this.#pickName(bundleNameOf(ref.title), key);
        const bundleId = bundleIdOf(key, this.#o.host.development);
        const written = await this.#writeStaged(ref, name, bundleId);
        const place = join(this.#o.folder, `${name}.app`);
        try {
          await this.#clearPlace(place, key);
          await rename(written.staging, place);
        } catch (error) {
          await this.#discard(written.staging);
          throw error;
        }
        const record = await this.#recordOf(ref, name, bundleId, place, written);
        this.#records.set(key, record);
        await this.#save();
        this.#log.info("desktop.apps.installed", "An app was installed", {
          bundleId,
          icon: written.iconDigest !== undefined,
        });
        return this.#ok(key);
      } catch (error) {
        return this.#refused(key, error, "install");
      }
    });
  }

  /** Remove: the app goes to the system Trash and the record forgets it. A bundle that is no longer what VibeField
   * signed is not touched; it is forgotten all the same. */
  remove(key: string, why: "person" | "app-gone"): Promise<AppInstallResult> {
    return this.#queue(key, "removing", async () => {
      try {
        await this.#admitHeld();
        await this.#removeEntry(key, why);
        return this.#ok(key);
      } catch (error) {
        return this.#refused(key, error, "remove");
      }
    });
  }

  /** Delete all data (2026-12-19): the person whose record this is has deleted everything VibeField keeps for them.
   * Every app the record names goes as `remove` takes one, by the same rules and in one act: to the system Trash
   * while it is still what VibeField signed, left where it is when it is not. Answers how many went to the Trash and
   * how many still stand in the folder: a bundle that changed since it was signed (forgotten, as ever), and one the
   * Trash would not take (it stays in the record). Entries the record holds unread, for want of the seal's key, are
   * not this call's to judge: they stay as they are and are counted as standing. */
  removeAll(): Promise<{ trashed: number; left: number }> {
    return this.#queue(null, null, async () => {
      await this.#admitHeld();
      let trashed = 0;
      let left = this.#held?.length ?? 0;
      for (const key of [...this.#records.keys()]) {
        try {
          const how = await this.#removeEntry(key, "person-deleted");
          if (how === "trashed") trashed += 1;
          else if (how === "left") left += 1;
        } catch (error) {
          left += 1;
          this.#log.warn("desktop.apps.remove_failed", "An installed app could not be removed", {
            error: errorName(error),
          });
        }
        this.#notify(key);
      }
      return { trashed, left };
    });
  }

  /** One entry out: its bundle to the Trash when it is still the one VibeField signed, then forgotten and the record
   * saved. `gone`: no bundle was in its place. `left`: the bundle changed on disk, and stays where it is. */
  async #removeEntry(
    key: string,
    why: "person" | "app-gone" | "person-deleted",
  ): Promise<"trashed" | "gone" | "left"> {
    const record = this.#records.get(key);
    if (record === undefined) throw new Refused("not-installed");
    let how: "trashed" | "gone" | "left" = "gone";
    if (await this.#bundleAt(record.path)) {
      if ((await this.#o.signer.codeHash(record.path)) === record.cdhash) {
        await this.#o.trash(record.path);
        how = "trashed";
      } else {
        how = "left";
        this.#log.warn(
          "desktop.apps.altered_left",
          "An installed app changed on disk after VibeField wrote it; it was left where it is",
          { bundleId: record.bundleId },
        );
      }
    }
    this.#records.delete(key);
    await this.#save();
    this.#log.info("desktop.apps.removed", "An installed app was removed", {
      bundleId: record.bundleId,
      why,
    });
    return how;
  }

  /** The app as the person sees it now (its title, its icon, where it lives): an installed app whose name or icon
   * moved is written again under its new name. Nothing for an app that is not installed. */
  sync(ref: AppInstallRef): Promise<void> {
    const key = keyOf(ref);
    return this.#queue(key, null, async () => {
      await this.#admitHeld();
      const record = this.#records.get(key);
      if (record === undefined) return;
      if (!(await this.#bundleAt(record.path))) {
        this.#records.delete(key);
        await this.#save();
        this.#notify(key);
        return;
      }
      await this.#bringUpToDate(record, ref).catch((error: unknown) => {
        this.#log.warn(
          "desktop.apps.sync_failed",
          "An installed app could not be brought up to date",
          {
            bundleId: record.bundleId,
            error: error instanceof Refused ? error.refusal : errorName(error),
          },
        );
      });
    });
  }

  /** Write again every app written for another VibeField (moved, or updated: its loader changed), but those `skip`
   * names (an app running now is written again once it has quit). */
  repairAll(skip: (key: string) => boolean = () => false): Promise<void> {
    return this.#queue(null, null, async () => {
      await this.#admitHeld();
      for (const record of [...this.#records.values()]) {
        if (skip(record.key) || !this.needsRepair(record)) continue;
        await this.#bringUpToDate(record, refOf(record)).catch((error: unknown) => {
          this.#log.warn(
            "desktop.apps.repair_failed",
            "An installed app could not be written again",
            {
              bundleId: record.bundleId,
              error: error instanceof Refused ? error.refusal : errorName(error),
            },
          );
        });
      }
    });
  }

  /** Whether an app was written for another VibeField than this one: its host file, or its loader, differs. */
  needsRepair(record: InstalledAppRecord): boolean {
    return (
      record.loaderDigest !== this.#o.host.loaderDigest ||
      record.hostFileDigest !== sha256Hex(this.#hostFile(refOf(record)))
    );
  }

  /** Wait for every act asked so far (a test's and the shell's dispose). */
  settled(): Promise<void> {
    return this.#chain;
  }

  // ---- the acts' parts ---------------------------------------------------------------------------------------------

  async #bringUpToDate(record: InstalledAppRecord, ref: AppInstallRef): Promise<void> {
    const base = bundleNameOf(ref.title);
    const nameMoved = !isNameOf(record.name, base);
    const icon = await this.#iconOf(ref);
    const iconDigest = icon === null ? undefined : sha256Hex(icon);
    if (!nameMoved && iconDigest === record.iconDigest && !this.needsRepair(record)) {
      // the bundle holds the kind and the id alone: a new title, or a field the window passes along, is the record's
      if (
        record.title !== ref.title ||
        JSON.stringify(record.target) !== JSON.stringify(ref.target)
      ) {
        this.#records.set(
          record.key,
          this.#sealed({ ...record, title: ref.title, target: ref.target }),
        );
        await this.#save();
      }
      return;
    }
    // a rewrite only replaces what VibeField signed
    if ((await this.#o.signer.codeHash(record.path)) !== record.cdhash) {
      this.#records.delete(record.key);
      await this.#save();
      this.#notify(record.key);
      this.#log.warn(
        "desktop.apps.altered_left",
        "An installed app changed on disk after VibeField wrote it; it was left where it is",
        { bundleId: record.bundleId },
      );
      return;
    }
    await access(this.#o.host.loaderPath, constants.R_OK).catch(() => {
      throw new Refused("loader-missing");
    });
    const name = nameMoved ? await this.#pickName(base, record.key) : record.name;
    const written = await this.#writeStaged(ref, name, record.bundleId, icon);
    const place = join(this.#o.folder, `${name}.app`);
    const old = join(this.#o.folder, `.${record.name}.${randomBytes(4).toString("hex")}.old.app`);
    try {
      // a name in the folder is one place: a new name must be free, the app's own is its own
      if (name !== record.name) await this.#clearPlace(place, record.key);
      await rename(record.path, old);
    } catch (error) {
      await this.#discard(written.staging);
      throw error;
    }
    try {
      await rename(written.staging, place);
    } catch (error) {
      await rename(old, record.path).catch(() => undefined);
      await this.#discard(written.staging);
      throw error;
    }
    await this.#discard(old);
    const next = await this.#recordOf(ref, name, record.bundleId, place, written);
    this.#records.set(record.key, next);
    await this.#save();
    this.#notify(record.key);
    this.#log.info("desktop.apps.rewritten", "An installed app was written again", {
      bundleId: record.bundleId,
      renamed: nameMoved,
      icon: iconDigest !== record.iconDigest,
    });
  }

  async #writeStaged(
    ref: AppInstallRef,
    name: string,
    bundleId: string,
    knownIcon?: Uint8Array | null,
  ): Promise<{ staging: string; cdhash: string; hostFileDigest: string; iconDigest?: string }> {
    const staging = join(this.#o.folder, `.${name}.${randomBytes(4).toString("hex")}.app`);
    // access(W_OK) cannot check Windows ACLs. The actual creation is
    // authoritative, and cleanup must never remove somebody else's folder.
    try {
      await mkdir(staging);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM" || code === "EROFS")
        throw new Refused("folder-not-writable");
      throw error;
    }
    try {
      const contents = join(staging, "Contents");
      await mkdir(join(contents, "MacOS"), { recursive: true });
      await mkdir(join(contents, "Resources"), { recursive: true });
      const program = join(contents, "MacOS", APP_INSTALL.EXECUTABLE);
      await copyFile(this.#o.host.loaderPath, program);
      await chmod(program, 0o755);
      const icon = knownIcon === undefined ? await this.#iconOf(ref) : knownIcon;
      await writeFile(
        join(contents, "Info.plist"),
        infoPlistOf({
          name,
          bundleId,
          hostPath: this.#o.host.bundlePath,
          hostBundleId: this.#o.host.bundleId,
          server: this.#o.host.server,
          hostArguments: this.#o.host.hostArguments,
          icon: icon !== null,
          about: this.#o.about,
        }),
      );
      await writeFile(join(contents, "PkgInfo"), PKG_INFO);
      const hostFile = this.#hostFile(ref);
      await writeFile(join(contents, "Resources", APP_INSTALL.HOST_FILE), hostFile);
      if (icon !== null) {
        await writeFile(join(contents, "Resources", `${APP_INSTALL.ICON_NAME}.icns`), icon);
      }
      const signed = await this.#o.signer.sign(staging);
      if (!signed.ok) {
        this.#log.warn("desktop.apps.sign_failed", "An app could not be signed", {
          bundleId,
          why: signed.why,
        });
        throw new Refused("signing-failed");
      }
      return {
        staging,
        cdhash: signed.cdhash,
        hostFileDigest: sha256Hex(hostFile),
        ...(icon === null ? {} : { iconDigest: sha256Hex(icon) }),
      };
    } catch (error) {
      await this.#discard(staging);
      throw error;
    }
  }

  async #recordOf(
    ref: AppInstallRef,
    name: string,
    bundleId: string,
    place: string,
    written: { cdhash: string; hostFileDigest: string; iconDigest?: string },
  ): Promise<InstalledAppRecord> {
    return this.#sealed({
      key: keyOf(ref),
      target: ref.target,
      title: ref.title,
      name,
      path: await realpath(place),
      bundleId,
      cdhash: written.cdhash,
      hostFileDigest: written.hostFileDigest,
      loaderDigest: this.#o.host.loaderDigest,
      hostPath: this.#o.host.bundlePath,
      server: this.#o.host.server,
      ...(written.iconDigest === undefined ? {} : { iconDigest: written.iconDigest }),
      writtenAt: this.#now(),
    });
  }

  /** R1: the entry as it is written, its seal made again over what it says now (none at `files`). */
  #sealed(record: InstalledAppRecord): InstalledAppRecord {
    const { seal: _old, ...entry } = record;
    if (this.#seal.level === "files") return entry;
    const secret = this.#seal.secret();
    // custody's root never goes back once it was had (custody/root.ts), and every act asks for it first
    if (secret === null) throw new Refused("unavailable");
    return { ...entry, seal: sealOf(secret, entry) };
  }

  #hostFile(ref: Pick<AppInstallRef, "target">): string {
    return hostFileOf({
      hostBundleId: this.#o.host.bundleId,
      hostPath: this.#o.host.bundlePath,
      server: this.#o.host.server,
      target: ref.target,
    });
  }

  /** The app's Mac icon: the face its row carries, else the face the deal answers for the app now (an app alone: a page
   * is never installed, and never dealt, AP-7b), drawn as a Mac icon file. */
  async #iconOf(ref: AppInstallRef): Promise<Uint8Array | null> {
    try {
      const face = faceCarriedBy(ref) ?? (await this.#icons.dealNow(targetOf(ref.target)));
      return face === null ? null : await this.#icons.macIcon(face);
    } catch (error) {
      this.#log.warn(
        "desktop.apps.icon_failed",
        "An app's Mac icon could not be had; it is written without one",
        {
          error: errorName(error),
        },
      );
      return null;
    }
  }

  /** The app's name in the folder: its own, or a number after it when another app of VibeField's holds it. Its own
   * name held by something VibeField did not write is `name-taken`. */
  async #pickName(base: string, key: string): Promise<string> {
    for (let n = 1; n <= NAME_NUMBERS_MAX; n += 1) {
      const name = numberedName(base, n);
      const place = join(this.#o.folder, `${name}.app`);
      const owner = await this.recordAt(place);
      if (owner?.key === key) return name;
      if (owner !== undefined) continue;
      if (!(await this.#exists(place))) return name;
      if (await this.#leftoverOf(place, key)) return name;
      if (n === 1) throw new Refused("name-taken");
    }
    throw new Refused("name-taken");
  }

  /** Make a free place of `place` for the app `key`: nothing there, or a leftover of the same thing, which goes to the
   * Trash (R5: an app of a record before the seals, or one whose entry was lost). Anything else is `name-taken`. */
  async #clearPlace(place: string, key: string): Promise<void> {
    if (!(await this.#exists(place))) return;
    if (!(await this.#leftoverOf(place, key))) throw new Refused("name-taken");
    await this.#o.trash(place);
    this.#log.info(
      "desktop.apps.leftover_trashed",
      "An earlier copy of the app, not in the record, went to the Trash before it was written again",
    );
  }

  /** Whether the folder at `place` is an app written for the same thing, not in the record: a bundle (never a link)
   * whose host file names this target. Who wrote it is not known, so it is only ever replaced by an Install of that
   * same thing, to the Trash. */
  async #leftoverOf(place: string, key: string): Promise<boolean> {
    if ((await this.recordAt(place)) !== undefined) return false;
    try {
      const entry = await lstat(place);
      if (entry.isSymbolicLink() || !entry.isDirectory()) return false;
      const file = join(place, "Contents", "Resources", APP_INSTALL.HOST_FILE);
      if ((await lstat(file)).size > HOST_FILE_MAX_BYTES) return false;
      const parsed = InstalledAppHostFile.safeParse(JSON.parse(await readFile(file, "utf8")));
      return parsed.success && appInstallKey(parsed.data.app) === key;
    } catch {
      return false;
    }
  }

  async #folderReady(): Promise<void> {
    try {
      await mkdir(this.#o.folder, { recursive: true });
      const entry = await lstat(this.#o.folder);
      if (!entry.isDirectory()) throw new Refused("folder-not-writable");
      await access(this.#o.folder, constants.W_OK);
    } catch (error) {
      if (error instanceof Refused) throw error;
      throw new Refused("folder-not-writable");
    }
  }

  async #bundleAt(path: string): Promise<boolean> {
    try {
      const entry = await lstat(path);
      if (entry.isSymbolicLink() || !entry.isDirectory()) return false;
      // a bundle of VibeField's carries its host file; a folder without one is not the app it wrote
      await readFile(join(path, "Contents", "Resources", APP_INSTALL.HOST_FILE));
      return true;
    } catch {
      return false;
    }
  }

  async #exists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch {
      return false;
    }
  }

  async #discard(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true }).catch((error: unknown) => {
      this.#log.warn(
        "desktop.apps.discard_failed",
        "A folder the writer made could not be removed",
        {
          error: errorName(error),
        },
      );
    });
  }

  async #save(): Promise<void> {
    await writeInstalledRecord(this.#o.recordFile, [...this.#records.values()]);
  }

  #ok(key: string): AppInstallResult {
    // the act is still running: the state it ends in is the record's
    const record = this.#records.get(key);
    return {
      ok: true,
      state:
        record === undefined ? { state: "available" } : { state: "installed", name: record.name },
    };
  }

  #refused(key: string, error: unknown, act: "install" | "remove"): AppInstallResult {
    const refusal: AppInstallRefusal = error instanceof Refused ? error.refusal : "failed";
    if (error instanceof Refused) {
      this.#log.info("desktop.apps.act_refused", "An install or a removal was refused", {
        act,
        refusal,
      });
    } else {
      this.#log.error("desktop.apps.act_failed", "An install or a removal failed", error, { act });
    }
    const record = this.#records.get(key);
    return {
      ok: false,
      refusal,
      state:
        record === undefined ? { state: "available" } : { state: "installed", name: record.name },
    };
  }

  #notify(key: string): void {
    const state = this.state(key);
    for (const listener of [...this.#listeners]) {
      try {
        listener(key, state);
      } catch (error) {
        this.#log.warn("desktop.apps.listener_failed", "An installed-apps listener threw", {
          error: errorName(error),
        });
      }
    }
  }

  /** One act at a time, in the order asked. `busy` is shown from the moment the act is asked until it ends. */
  #queue<T>(key: string | null, busy: Busy | null, act: () => Promise<T>): Promise<T> {
    if (key !== null && busy !== null) {
      this.#busy.set(key, busy);
      this.#notify(key);
    }
    const run = async (): Promise<T> => {
      try {
        return await act();
      } finally {
        if (key !== null && busy !== null) {
          this.#busy.delete(key);
          this.#notify(key);
        }
      }
    };
    const next = this.#chain.then(run, run);
    this.#chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

/** The record's key for an app (`appInstallKey`). */
function keyOf(ref: Pick<AppInstallRef, "target">): string {
  return appInstallKey(ref.target);
}

/** The app a record stands for, as the writer was last told it. */
export function refOf(record: InstalledAppRecord): AppInstallRef {
  return {
    target: record.target,
    title: record.title,
  };
}

/** Whether `name` is the folder name of `base`: itself, or a numbered one of it. */
function isNameOf(name: string, base: string): boolean {
  if (name === base) return true;
  const numbered = / (\d+)$/.exec(name);
  if (numbered === null) return false;
  const n = Number(numbered[1]);
  return n >= 2 && n <= NAME_NUMBERS_MAX && numberedName(base, n) === name;
}

function errorName(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === undefined ? error.name : `${error.name}:${code}`;
  }
  return typeof error;
}
