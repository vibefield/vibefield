import { mkdir, statfs } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { LAYOUT, UsersFile } from "@vibefield/contracts";
import { rootAboveUserRoot } from "@vibefield/users";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { safetyFloor } from "./capacity";
import { closedSockets } from "./closed-sockets";
import { LOCAL_KINDS, makeOwnerFolders } from "./homes";
import { assertNoDaemons, provisioningMarker as lock, withProvisioningLock } from "./maintenance";
import { appDataGroups, verifyAppData } from "./migration-app-data";
import { type MigrationSource, scanMigration } from "./migration-copy";
import { closedHistory } from "./migration-history";
import { directory, entries, exists, optionalJson, readSafe, sha256 } from "./migration-io";
import { verifyLegacyIntents, verifyReleases } from "./migration-publish";
import { review } from "./review";
import { assertUnmanagedDestination, type DatasetPaths, inside, Vault } from "./storage";

export interface MigrationOptions {
  confirmation?: string;
  rosettadBin?: string;
  /** Only an unbound desktop profile may opt into indexing its first releases. */
  desktop?: {
    userId: string;
    createDrive: (path: string, device: string) => Promise<void>;
  };
  /** Old linked accounts cannot be inferred from hashed document IDs. */
  accounts?: readonly string[];
}

const busy = () =>
  new Error(
    "Stop fieldd, field-native and Rosetta before migration. Resolve outstanding recovery markers first.",
  );
function paths(profile: string, destination: string) {
  if (
    !isAbsolute(profile) ||
    !isAbsolute(destination) ||
    resolve(profile) !== profile ||
    resolve(destination) !== destination ||
    inside(profile, destination) ||
    inside(destination, profile)
  )
    throw new Error("Choose absolute, separate and canonical profile and destination paths");
}

async function offline(profile: string, token?: string) {
  await directory(profile);
  assertNoDaemons(profile);
  // Check parents separately. A disconnected directory symlink under the
  // legacy profile would otherwise make its nested dataset look absent.
  for (const parts of [
    LAYOUT.FIELDD_RUN_DIR,
    LAYOUT.NATIVE_RUN_DIR,
    LAYOUT.INDEX_DIR,
    LAYOUT.DOCS_DIR,
    LAYOUT.REGISTRIES_DIR,
    LAYOUT.DRIVE_DIR,
    LAYOUT.ARTIFACT_PUBLISHED_DIR,
  ]) {
    const path = join(profile, parts[0]);
    if (await exists(path)) await directory(path);
  }
  for (const name of [
    "storage-vault.v1.json",
    "storage-vault.required.json",
    "storage-vault.authority.json",
    "storage-recovery.v1.json",
  ])
    if (await exists(join(profile, name)))
      throw new Error("This profile is already managed or awaiting recovery");
  if (
    (await exists(join(profile, ...LAYOUT.PRODUCT_JSON))) ||
    (await entries(join(profile, ...LAYOUT.INDEX_DAEMONS_DIR))).length
  )
    throw busy();
  if (await nativeAlive(nativeMgmtEndpoint(profile))) throw busy();
  await closedSockets(profile);
  const marker = join(profile, lock);
  if (token === undefined) {
    if (await exists(marker)) throw busy();
  } else if ((await readSafe(marker, 256)).toString() !== token) throw busy();
}

/** Users directories are named by short numeric fuids. Local Loro IDs use
 * the durable account ID from the machine roster, even before linking. */
export async function desktopUser(profile: string) {
  const root = rootAboveUserRoot(profile);
  if (!root) throw new Error("Missing desktop profile");
  const file = UsersFile.parse(await optionalJson(root, LAYOUT.USERS_FILE));
  const rows = file.users.filter((row) => String(row.fuid) === basename(profile));
  const candidate = rows[0];
  if (
    rows.length !== 1 ||
    !candidate ||
    file.users.filter((row) => row.userId === candidate.userId).length !== 1
  )
    throw new Error("Unknown or ambiguous user profile");
  return candidate.userId;
}

async function owners(profile: string, options: MigrationOptions) {
  const link = (await optionalJson(profile, LAYOUT.LINK_FILE)) as { login?: unknown } | undefined;
  const accounts = ["local:default", `local:${basename(profile)}`, ...(options.accounts ?? [])];
  if (options.desktop) {
    const userId = await desktopUser(profile);
    if (options.desktop.userId !== userId) throw new Error("Storage profile changed");
    accounts.push("local:" + userId);
  }
  if (typeof link?.login === "string") accounts.push(`login:${link.login}`);
  const index = join(profile, ...LAYOUT.INDEX_DIR);
  for (const name of await entries(index)) {
    if (
      !/^(?:rosetta\.db.*|rosetta\.ledger.*|recovery|auth|daemons|enrollment\.json(?:\..*)?|marks\.jsonl|marks\.key)$/.test(
        name,
      )
    )
      throw new Error("Unrecognized History entry. Complete recovery before migration.");
  }
  const history = await closedHistory(profile, options.rosettadBin);
  const data = await appDataGroups(profile, accounts);
  const records = join(profile, ...LAYOUT.DOCS_DIR, ".app-data");
  const releases = join(profile, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
  const published = await verifyReleases(profile, releases);
  const intents = await verifyLegacyIntents(profile);
  const captures = join(profile, ...LAYOUT.ARTIFACT_MADE_DIR);
  const exports = join(profile, ...LAYOUT.DRIVE_IMPORT_DIR);
  const sources: MigrationSource[] = [
    { source: index, include: history?.entries ?? [], destination: "" },
    { source: captures, include: await entries(captures), destination: "" },
    { source: exports, include: await entries(exports), destination: "" },
    { source: releases, include: await entries(releases), destination: "" },
    ...data.map((group) => ({ source: records, include: group.files, destination: "" })),
  ];
  const state = sha256(JSON.stringify([link, history?.digest, data, published, intents, sources]));
  return {
    sources,
    state,
    history,
    data,
    published,
    async prepare(handles: readonly DatasetPaths[]) {
      const [h, p] = handles;
      const apps = handles.slice(LOCAL_KINDS.length);
      if (!h || !p || apps.length !== data.length) throw new Error("Incomplete dataset provision");
      for (const [i, kind] of LOCAL_KINDS.entries()) makeOwnerFolders(kind, handles[i]!);
      const destinations = [
        h.data,
        join(h.derived, "captured"),
        join(h.work, "export"),
        join(p.data, "releases"),
        ...apps.map((a) => a.data),
      ];
      for (const path of [...destinations.slice(1, 4), join(h.work, "history")])
        await mkdir(path, { mode: 0o700 });
      return sources.map((source, i) => ({ ...source, destination: destinations[i]! }));
    },
  };
}

// The binding can reach the manager's 4 MiB metadata limit. Leave room for
// the required marker, temporary renames and a second copy during recovery.
const controlHeadroom = 8n * 1024n * 1024n;
async function profileSpace(profile: string) {
  const info = await statfs(profile, { bigint: true });
  if (info.bsize <= 0n || info.blocks <= 0n) throw new Error("Unknown profile volume capacity");
  return info.bavail * info.bsize;
}

async function inspect(
  profile: string,
  destination: string,
  options: MigrationOptions,
  token?: string,
) {
  paths(profile, destination);
  const root = await directory(profile);
  const parent = await directory(dirname(destination));
  assertUnmanagedDestination(destination);
  if (await exists(destination)) throw new Error("The migration destination must not exist");
  await offline(profile, token);
  const input = await owners(profile, options);
  const volume = await statfs(dirname(destination), { bigint: true });
  if (volume.bsize <= 0n || volume.blocks <= 0n)
    throw new Error("Could not determine destination capacity");
  const scan = await scanMigration(input.sources, root.dev, volume.bsize);
  const required =
    scan.required + 16n * 1024n * 1024n + BigInt(input.data.length * 16) * volume.bsize;
  const free = volume.bavail * volume.bsize;
  const profileFree = await profileSpace(profile);
  const sameVolume = parent.dev === root.dev;
  const floor = safetyFloor(volume.blocks * volume.bsize);
  const headroom = floor + (sameVolume ? controlHeadroom : 0n);
  const enoughSpace = required + headroom <= free && profileFree >= controlHeadroom;
  if (
    [profileFree, free, required, scan.bytes].some(
      (n) => n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER),
    )
  )
    throw new Error("Unsupported migration size");
  const report = {
    confirmation: review(
      "migrate",
      [
        profile,
        String(root.dev),
        String(root.ino),
        input.state,
        scan.signature,
        destination,
        String(parent.dev),
        String(parent.ino),
        String(required),
        enoughSpace,
      ],
      options.confirmation,
    ),
    layout: "legacy" as const,
    indexed: options.desktop !== undefined && input.published.versions === 0,
    files: scan.files,
    bytes: Number(scan.bytes),
    requiredBytes: Number(required),
    destinationFreeBytes: Number(free),
    destinationHeadroomBytes: Number(headroom),
    profileFreeBytes: Number(profileFree),
    profileHeadroomBytes: Number(controlHeadroom),
    sameVolume,
    enoughSpace,
    historyStores: input.history?.stores ?? 0,
    releaseVersions: input.published.versions,
    appAccounts: input.data.length,
    appDocuments: input.data.reduce((n, item) => n + item.documents, 0),
    appRows: input.data.reduce((n, item) => n + item.rows, 0),
  };
  return { root, parent, volume, input, scan, report };
}

export async function planMigration(
  profile: string,
  destination: string,
  options: MigrationOptions = {},
) {
  return (await inspect(profile, destination, options)).report;
}

/** One-way activation for a closed profile, preserving the original owners.
 * No fallback to source payloads and no automatic conversion to indexed serving.
 * The only commit is the binding, after the final source and destination audit. */
export async function migrateProfile(
  profile: string,
  destination: string,
  options: MigrationOptions = {},
) {
  paths(profile, destination);
  return withProvisioningLock(profile, async (token) => {
    await offline(profile, token);
    const { root, parent, volume, input, scan, report } = await inspect(
      profile,
      destination,
      options,
      token,
    );
    if (report.profileFreeBytes < report.profileHeadroomBytes)
      throw new Error("Insufficient space for the profile binding");
    if (!report.enoughSpace) throw new Error("Insufficient destination space for migration");
    const datasets = [
      ...LOCAL_KINDS.map((kind) => ({ kind, subject: "local" })),
      ...input.data.map((group) => ({ kind: "app-data", subject: group.account })),
    ];
    await Vault.create(
      profile,
      destination,
      datasets,
      async (handles) => {
        const copies = await input.prepare(handles);
        const check = () => handles[0]!.check();
        const copied = await scanMigration(copies, root.dev, volume.bsize, {
          device: parent.dev,
          check,
        });
        if (copied.signature !== scan.signature)
          throw new Error("Migration source changed during copy");
        await input.history?.verifyCopy(handles[0]!.data);
        const releases = await verifyReleases(profile, copies[3]!.destination);
        if (releases.digest !== input.published.digest)
          throw new Error("Publication registry changed");
        for (const [i, group] of input.data.entries()) {
          const result = await verifyAppData(handles[LOCAL_KINDS.length + i]!.data, group.account);
          if (result.digest !== group.digest) throw new Error("App-data copy differs from source");
        }
        // The profile's original released folders and policy are immutable.
        // No prior versions means there is no legacy index to translate.
        if (report.indexed) {
          const publication = handles[1];
          if (!options.desktop || !publication) throw new Error("Missing publication owner");
          publication.check();
          await mkdir(join(publication.data, "placements"), { mode: 0o700 });
          await options.desktop.createDrive(
            join(publication.data, "mille"),
            "vf-publish-" + publication.id,
          );
          publication.check();
        }
        const final = await owners(profile, options);
        const scanned = await scanMigration(final.sources, root.dev, volume.bsize);
        const current = await directory(profile);
        if (
          current.ino !== root.ino ||
          current.dev !== root.dev ||
          final.state !== input.state ||
          scanned.signature !== scan.signature
        )
          throw new Error("Source changed after verification");
        if ((await profileSpace(profile)) < controlHeadroom)
          throw new Error("Insufficient space for the profile binding");
        for (const handle of handles) handle.check();
        await offline(profile, token);
      },
      report.indexed,
    );
    return { ...report, migrated: true, sourceRetained: true };
  });
}
