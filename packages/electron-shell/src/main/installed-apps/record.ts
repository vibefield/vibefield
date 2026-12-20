import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { APP_INSTALL, InstalledAppRecord, InstalledAppsRecord } from "@vibefield/contracts";

// IN-3 (2026-12-03) — main's record of the apps it wrote (contracts `InstalledAppsRecord`), one file in the user root.
// It is the ONE answer to "is this app VibeField's": IN-4 gives a window only to a connecting app this record names, by
// the code hash it holds, and the writer touches nothing in the apps folder it does not name. A tolerant reader: an
// entry this build cannot read is dropped (the caller logs how many), and its bundle is left on disk as it is.
// AP-7b (2026-12-04): an entry that names a page is one of them. A page is never installed as an app; only a development
// build from before AP-7b could have written one, so it is not migrated: not installed, never repaired, never opened,
// and its bundle (whose host file names the page, so it is no leftover of any app) stays where it is.

/** Where a person's record lies: in their own root. */
export function recordFileOf(userRoot: string): string {
  return join(userRoot, "apps", APP_INSTALL.RECORD_FILE);
}

/** Delete all data (2026-12-19): how many apps this person's record names that stand OUTSIDE their root, where the
 * removal of the root does not reach them (a packaged VibeField's `Applications/VibeField Apps`; a development
 * build's lie inside the root and go with it). A count for what is said to the person, read as the record is always
 * read, untrusted: nothing is ever removed by it. */
export async function appsStandingOutside(userRoot: string): Promise<number> {
  const { apps } = await readInstalledRecord(recordFileOf(userRoot));
  // 2026-12-20: the writer records each app's real path, so the root is read as real too. A root reached through a
  // link (a folder under /var, which is /private/var) otherwise holds none of its own apps, and each counts as outside.
  const root = await realpath(userRoot).catch(() => resolve(userRoot));
  let standing = 0;
  for (const { path } of apps) {
    const within = relative(root, path);
    if (
      !isAbsolute(path) ||
      (within !== ".." && !within.startsWith(`..${sep}`) && !isAbsolute(within))
    )
      continue;
    if (
      await lstat(path).then(
        () => true,
        () => false,
      )
    )
      standing += 1;
  }
  return standing;
}

export interface RecordRead {
  apps: InstalledAppRecord[];
  /** entries that did not parse, or past APP_INSTALL.APPS_MAX */
  dropped: number;
  /** the file was there but was not a record this build reads */
  unreadable: boolean;
}

export async function readInstalledRecord(file: string): Promise<RecordRead> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { apps: [], dropped: 0, unreadable: false };
    }
    return { apps: [], dropped: 0, unreadable: true };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { apps: [], dropped: 0, unreadable: true };
  }
  // a record past the bound is still read, its first APPS_MAX entries kept
  const head =
    typeof raw === "object" && raw !== null && Array.isArray((raw as { apps?: unknown }).apps)
      ? {
          ...(raw as object),
          apps: (raw as { apps: unknown[] }).apps.slice(0, APP_INSTALL.APPS_MAX),
        }
      : raw;
  const whole = InstalledAppsRecord.safeParse(head);
  if (!whole.success) return { apps: [], dropped: 0, unreadable: true };
  const apps: InstalledAppRecord[] = [];
  const seen = new Set<string>();
  let dropped =
    Array.isArray((raw as { apps?: unknown }).apps) &&
    (raw as { apps: unknown[] }).apps.length > APP_INSTALL.APPS_MAX
      ? (raw as { apps: unknown[] }).apps.length - APP_INSTALL.APPS_MAX
      : 0;
  for (const entry of whole.data.apps) {
    const parsed = InstalledAppRecord.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.key) || seen.has(parsed.data.path)) {
      dropped += 1;
      continue;
    }
    seen.add(parsed.data.key);
    seen.add(parsed.data.path);
    apps.push(parsed.data);
  }
  return { apps, dropped, unreadable: false };
}

/** Write the whole record: a temporary file beside it, then a rename, so a reader never meets half a file. */
export async function writeInstalledRecord(
  file: string,
  apps: readonly InstalledAppRecord[],
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const next = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  const body: InstalledAppsRecord = { v: 1, apps: [...apps] };
  await writeFile(next, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });
  await rename(next, file);
}
