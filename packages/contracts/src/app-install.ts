import { z } from "zod";
import { AppTarget, appTargetKey } from "./app-target";
import { ARTIFACT_LIMITS, ArtifactId } from "./artifacts";
import { DESKTOP_APP_ID } from "./registries";

// IN-3 and IN-4 (2026-12-03; IN-D1 (a), IN-D2 (c), IN-D3 (a), AT-D2 (a)) — Install as App on the Mac. An installed app
// is a small Mac app of its own in the person's `~/Applications/VibeField Apps`: Electron's own app-shim loader as its
// program, an Info.plist naming VibeField as its host, a host file saying which app it stands for, and the app's icon,
// signed ad hoc on the Mac. VibeField's one Electron makes the app's window and shows it inside that small app, under
// its own name, Dock tile and menu bar; no second Electron runs. Electron main writes, signs, renames and trashes them
// (`electron-shell/src/main/installed-apps/`), keeps a record of every one it wrote with the code hash it signed, and
// gives a window only to a connecting app that matches its record (EL7: any program running as the person can connect).
//
// TS-only: Electron main and the window's strip are the two sides (the strip asks main through its preload; main keeps
// the record in the user root). fieldd and field-native read none of it.
//
// AP-7b (2026-12-04; an app and a page are two kinds, declared at publish) — Install as App is for an APP alone.
// Every shape below that names what is installed takes `AppInstallTarget`, an app by its `artifactId`; a page is
// refused at each of them. A door asked about a page answers in its own types, never a parse error: the state
// `unavailable` with the reason `page` (⋯ shows no Install row) and the refusal `not-an-app`.

export const APP_INSTALL = {
  /** The folder under `~/Applications` a packaged VibeField writes its apps to (IN-D1 (a)). */
  FOLDER: "VibeField Apps",
  /** Main's record of the apps it wrote, in the user root's `apps/` folder. */
  RECORD_FILE: "installed-apps.v1.json",
  /** `app.startAppShimServer({ name })`, and every app's `ElectronAppShimServerName`. A development build has its own,
   * so a packaged VibeField and a development one never answer each other's apps. */
  SERVER_NAME: "vibefield-apps",
  DEV_SERVER_NAME: "vibefield-apps-dev",
  /** The argument an app passes when it has to start VibeField (`ElectronAppShimHostArguments`): VibeField starts
   * quietly, without its own window, and opens the app. */
  LAUNCH_ARG: "--vibefield-app-launch",
  /** The program's file name inside `Contents/MacOS` (a copy of Electron's `app_shim_loader`). */
  EXECUTABLE: "vibefield-app",
  /** The host file inside `Contents/Resources`: which VibeField runs this app and which app it is. */
  HOST_FILE: "vibefield-app.json",
  /** `CFBundleIconFile`: `Contents/Resources/app.icns`. */
  ICON_NAME: "app",
  /** An app's bundle id is this prefix and the first BUNDLE_ID_HEX hex of its key's sha256 (`appInstallKey`). */
  BUNDLE_ID_PREFIX: `${DESKTOP_APP_ID}.app.`,
  DEV_BUNDLE_ID_PREFIX: `${DESKTOP_APP_ID}.dev-app.`,
  BUNDLE_ID_HEX: 32,
  /** The longest name an app's bundle takes before `.app`; a longer title is cut at a word where it can be. */
  NAME_CHARS: 64,
  /** The apps one person installs on one Mac, at most. */
  APPS_MAX: 256,
  /** `LSMinimumSystemVersion`, as Claude's and Chrome's apps say it. */
  MIN_SYSTEM: "13.0",
  /** The settings document's installed keys, every desktop's together (SETTINGS_DOC_SECTIONS.APPS_INSTALLED). */
  INSTALLED_KEYS_MAX: 4096,
} as const;

/** A code hash as macOS names it (`CDHash=` in `codesign -dvvv`; `cdhash H"…"` in a code requirement): 20 bytes. */
export const CodeHashHex = z.string().regex(/^[0-9a-f]{40}$/);
export type CodeHashHex = z.infer<typeof CodeHashHex>;

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

/** What Install as App installs (AP-7b): an app, a row of the `artifact.*` doors, by its `artifactId`. `AppTarget`'s
 * app half: a page (`{kind: "page", appId}`) is not one. */
export const AppInstallTarget = z
  .object({ kind: z.literal("app"), artifactId: ArtifactId })
  .passthrough();
export type AppInstallTarget = z.infer<typeof AppInstallTarget>;

/** The app a window holds, as the strip and the shelf know it: what it is and its title. An app's row may pass its
 * own dealt `icon` along (passthrough). A page is not one (AP-7b). */
export const AppInstallRef = z
  .object({
    target: AppInstallTarget,
    title: z.string().trim().min(1).max(ARTIFACT_LIMITS.TITLE_CHARS),
  })
  .passthrough();
export type AppInstallRef = z.infer<typeof AppInstallRef>;

/** Whether a target (any `AppTarget`, or what a door was handed) names a page: what every door of the installer
 * answers in its own words instead of installing it (AP-7b). */
export function isPageTarget(target: unknown): boolean {
  const parsed = AppTarget.safeParse(target);
  return parsed.success && parsed.data.kind === "page";
}

/** An installed app's one key, the same on every start: `app:<artifactId>`. Its sha256 names the app's bundle id. It
 * IS `appTargetKey` (IN-2 wiring, 2026-12-04: one spelling for the window, the installer and the deal); the name stays
 * as an alias because the installer's record and writer call it by it. */
export const appInstallKey: (target: AppInstallTarget) => string = appTargetKey;

/** The longest key `appInstallKey` spells: `app:` and an artifact id (a ULID, 26 characters). */
export const APP_INSTALL_KEY_CHARS = "app:".length + 26;

/** Why Install as App is not offered: `platform`, not on this system (VibeField's Windows and Linux builds install
 * nothing yet); `build`, a build with no app writer (a test harness's run); `page`, the thing is a page, and a page is
 * never installed as an app (AP-7b); `person` (2026-12-20), the window is a person's other than the one VibeField
 * started as in this run, whose record the run's one installer holds: Delete all data moves every app of a record to
 * the Trash, so nobody else's install may go into it. */
export const APP_INSTALL_UNAVAILABLE_REASONS = ["platform", "build", "page", "person"] as const;

/** What the window's ⋯ shows for an app.
 *  - available: Install as App…
 *  - installing, removing: the row while it runs.
 *  - installed: Installed, and Remove. `name` is the Mac app's name (its bundle's, without `.app`).
 *  - unavailable: no install on this system or in this build. */
export const AppInstallState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("available") }).passthrough(),
  z.object({ state: z.literal("installing") }).passthrough(),
  z.object({ state: z.literal("removing") }).passthrough(),
  z
    .object({
      state: z.literal("installed"),
      name: z
        .string()
        .min(1)
        .max(APP_INSTALL.NAME_CHARS + 8),
    })
    .passthrough(),
  z
    .object({ state: z.literal("unavailable"), reason: z.enum(APP_INSTALL_UNAVAILABLE_REASONS) })
    .passthrough(),
]);
export type AppInstallState = z.infer<typeof AppInstallState>;

/** What every door of the installer answers for a page (AP-7b): not offered, because it is a page. */
export const APP_INSTALL_PAGE_STATE: AppInstallState = { state: "unavailable", reason: "page" };

/** Why an install or a removal did nothing. None carries a path.
 *  - folder-not-writable: the apps folder cannot be made or written.
 *  - name-taken: something VibeField did not write already has the app's name there.
 *  - signing-failed: `codesign` refused or could not be run; nothing was left in the folder.
 *  - loader-missing: this VibeField's Electron has no app-shim loader to copy.
 *  - not-installed: Remove, for an app with no installed copy.
 *  - unavailable: not on this system, or not in this build (`AppInstallState`'s reason says which).
 *  - full: APP_INSTALL.APPS_MAX apps are installed already.
 *  - not-an-app: the thing is a page, and a page is never installed as an app (AP-7b). ⋯ never offers it, so no
 *    person meets it; a door asked anyway answers it.
 *  - failed: anything else the disk said; logged by main. */
export const APP_INSTALL_REFUSALS = [
  "folder-not-writable",
  "name-taken",
  "signing-failed",
  "loader-missing",
  "not-installed",
  "unavailable",
  "full",
  "not-an-app",
  "failed",
] as const;
export const AppInstallRefusal = z.enum(APP_INSTALL_REFUSALS);
export type AppInstallRefusal = z.infer<typeof AppInstallRefusal>;

/** What `installApp` and `removeApp` answer: the app's state after the act, and why it did nothing when it did not. */
export const AppInstallResult = z.union([
  z.object({ ok: z.literal(true), state: AppInstallState }).passthrough(),
  z
    .object({ ok: z.literal(false), refusal: AppInstallRefusal, state: AppInstallState })
    .passthrough(),
]);
export type AppInstallResult = z.infer<typeof AppInstallResult>;

/** Install as App's words (DESIGN.md §9 "Install as App" is the source and governs: a word changes there first, then
 * here). Drafts until they are ruled. */
export const APP_INSTALL_WORDS = {
  installing: "Installing…",
  removing: "Removing…",
  /** the About panel's line under an installed app's name (its Info.plist's NSHumanReadableCopyright) */
  about: "Made in VibeField, which runs it on this Mac.",
  /** the installed app's menu bar, beside macOS's own roles */
  menuFile: "File",
  menuView: "View",
  menuReload: "Reload",
} as const;

/** Why a press did nothing, in a sentence: never a code and never a path (DESIGN.md §9 "Install as App"). `app` is the
 * app's title. `unavailable` and `not-an-app` have none: ⋯ shows no Install row then. */
export function appInstallRefusalWords(
  refusal: AppInstallRefusal,
  app: string,
  act: "install" | "remove",
): string | null {
  if (refusal === "not-an-app") return null;
  if (act === "remove") {
    return refusal === "not-installed" ? `${app} isn't installed.` : `Couldn't remove ${app}.`;
  }
  switch (refusal) {
    case "folder-not-writable":
      return `Couldn't install ${app}. VibeField can't write to the VibeField Apps folder in your Applications.`;
    case "name-taken":
      return `Couldn't install ${app}. Something in the VibeField Apps folder already has its name.`;
    case "signing-failed":
      return `Couldn't install ${app}. This Mac didn't accept it, and nothing was left behind.`;
    case "loader-missing":
      return "This VibeField can't install apps. Reinstalling VibeField fixes it.";
    case "full":
      return `You've installed as many apps as VibeField holds. Remove one to install ${app}.`;
    case "unavailable":
      return null;
    case "not-installed":
    case "failed":
      return `Couldn't install ${app}.`;
  }
}

/** `system.shell.appsInstalled` (AT-D2 (a), IN-3, 2026-12-04): the local shell tells its fieldd the WHOLE set of apps
 * installed as Mac apps on this desktop, after its record is read and after every install or removal. fieldd replaces
 * its own device's keys in the settings document with that set (SETTINGS_DOC_SECTIONS.APPS_INSTALLED), and follows
 * each installed app's title and removal (`shell.apps.retitled`, `shell.apps.gone`). Apps alone (AP-7b): a set that
 * names a page is refused whole. (Until AP-7b an installed page's serve stayed open by it; a page is never installed
 * now, and an app's serve has no idle close.) The shell's alone (`shell-main` on loopback); idempotent, so a lost call
 * heals at the next. */
export const SystemShellAppsInstalledParams = z
  .object({ targets: z.array(AppInstallTarget).max(APP_INSTALL.APPS_MAX) })
  .passthrough();
export type SystemShellAppsInstalledParams = z.infer<typeof SystemShellAppsInstalledParams>;

/** What it answers: this desktop's installed count once the write is made, and whether anything moved. */
export const SystemShellAppsInstalledResult = z
  .object({
    installed: z.number().int().nonnegative().max(APP_INSTALL.APPS_MAX),
    changed: z.boolean(),
  })
  .passthrough();
export type SystemShellAppsInstalledResult = z.infer<typeof SystemShellAppsInstalledResult>;

/** IN-3 (2026-12-04) — an installed copy follows the app it stands for (an app alone since AP-7b: a page is never
 * installed, and a fact about a page is refused). fieldd tells its LOCAL shell two facts about an app THIS desktop
 * has installed (`apps.installed` holds this desktop's key for it), over the shell provider's
 * internal channel (fieldd dispatches them; no client reaches them):
 *  - `shell.apps.retitled {target, title}`: the thing's title is now `title`. Main brings the installed copy up to date
 *    (`InstalledApps.appChanged`): a moved title renames it, and the same title moves nothing. fieldd tells each
 *    installed thing's title once after a shell registers and again whenever it moves; a thing it cannot match to any
 *    row is told nothing.
 *  - `shell.apps.gone {target}`: the thing was REMOVED, so its installed copy goes to the Trash
 *    (`InstalledApps.appRemoved`), never deleted. Strict: told only for this desktop's own removal of its own app (an
 *    unpublish, the person's or an agent's), never because a desktop is unreachable, asleep or unlinked, a list has not
 *    loaded, fieldd just started, or a row failed to parse. Another desktop's app is never told gone in this build: its
 *    replicated catalog entry carries no tombstone, and an origin that could not read its own record publishes a slice
 *    without the app, the same as one whose person removed it.
 * Both answer `{heard: true}` once main has acted; a shell with no installer (a harness, another system) hears and
 * does nothing. */
export const ShellAppsRetitledParams = z
  .object({
    target: AppInstallTarget,
    title: z.string().trim().min(1).max(ARTIFACT_LIMITS.TITLE_CHARS),
  })
  .passthrough();
export type ShellAppsRetitledParams = z.infer<typeof ShellAppsRetitledParams>;

export const ShellAppsGoneParams = z.object({ target: AppInstallTarget }).passthrough();
export type ShellAppsGoneParams = z.infer<typeof ShellAppsGoneParams>;

export const ShellAppsToldResult = z.object({ heard: z.literal(true) }).passthrough();
export type ShellAppsToldResult = z.infer<typeof ShellAppsToldResult>;

/** How long main may take to act on one (a removal checks the copy's code hash before it trashes it). */
export const SHELL_APPS_TOLD_DEADLINE_MS = 30_000;

/** The host file (APP_INSTALL.HOST_FILE) inside an installed app: the VibeField that runs it and the app it is. It is
 * sealed by the app's signature, and main compares it with its record before it gives the app a window. */
export const InstalledAppHostFile = z
  .object({
    v: z.literal(1),
    host: z.object({ bundleId: z.string().min(1), path: z.string().min(1) }).passthrough(),
    server: z.string().min(1),
    app: AppInstallTarget,
  })
  .passthrough();
export type InstalledAppHostFile = z.infer<typeof InstalledAppHostFile>;

/** One app main wrote, as its record keeps it. An entry that names a page is not one (AP-7b): it fails this shape, so
 * the reader drops it, logged, and its bundle is left on disk as it is. No shipped build ever wrote one (only a
 * development build from before AP-7b could have), so nothing migrates it.
 *  - key: `appInstallKey(target)`; target, title: the app (`AppInstallRef`), as it was last written.
 *  - name: the bundle's name without `.app`; path: the bundle's real path.
 *  - bundleId: the id main gave it (APP_INSTALL.BUNDLE_ID_PREFIX and the key's digest).
 *  - cdhash: the code hash `codesign` reported for what main signed. A connecting app must satisfy
 *    `identifier "<bundleId>" and cdhash H"<cdhash>"`.
 *  - hostFileDigest: the sha256 of the host file main wrote.
 *  - loaderDigest: the sha256 of the Electron loader it was copied from; hostPath: the VibeField it names. Either one
 *    moving (an update, a moved VibeField) means the app is written again.
 *  - server: the server name it was written for.
 *  - iconDigest: the sha256 of the icon file written, absent when none was (macOS draws its plain app icon). */
export const InstalledAppRecord = z
  .object({
    key: z.string().min(1).max(APP_INSTALL_KEY_CHARS),
    target: AppInstallTarget,
    title: z.string().min(1).max(ARTIFACT_LIMITS.TITLE_CHARS),
    name: z
      .string()
      .min(1)
      .max(APP_INSTALL.NAME_CHARS + 8),
    path: z.string().min(1),
    bundleId: z.string().min(1).max(256),
    cdhash: CodeHashHex,
    hostFileDigest: Sha256Hex,
    loaderDigest: Sha256Hex,
    hostPath: z.string().min(1),
    server: z.string().min(1),
    iconDigest: Sha256Hex.optional(),
    writtenAt: z.number().int().nonnegative(),
    /** IN-4 (ruling 2, 2026-12-04; EL7): at custody's `sealed` level, HMAC-SHA256 under the shell's installed-apps
     * secret (`CUSTODY.LABELS.installedApps`) over the entry's key, real path, bundle id, cdhash, host file and loader
     * digests and target. An entry without a seal that holds is not an entry there. Absent at `files`. */
    seal: Sha256Hex.optional(),
  })
  .passthrough();
export type InstalledAppRecord = z.infer<typeof InstalledAppRecord>;

/** Main's whole record (APP_INSTALL.RECORD_FILE). A reader keeps each entry it can read and drops the rest, logged:
 * an app whose entry is dropped is no longer VibeField's, and is left on disk as it is. */
export const InstalledAppsRecord = z
  .object({
    v: z.literal(1),
    apps: z.array(z.unknown()).max(APP_INSTALL.APPS_MAX),
  })
  .passthrough();
export type InstalledAppsRecord = z.infer<typeof InstalledAppsRecord>;
