import type {
  VaultDrive,
  VaultImportSummary,
  VaultRequest,
  VaultResult,
} from "@vibefield/contracts";

// The Storage step's fixture (VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"): the drives and the
// exported vault the step's design draws, as main's one vault door would answer them. The catalog feeds the shipping
// face from it, and the tests stand a fake door on it.

/** This Mac, 212 GB free, a little over half full. */
export const FIXTURE_THIS_MAC: VaultDrive = {
  ref: "dthismac",
  name: "Macintosh HD",
  internal: true,
  free: 212e9,
  total: 494e9,
  vault: true,
};

/** This Mac with little room: 6.2 GB free. */
export const FIXTURE_THIS_MAC_LOW: VaultDrive = { ...FIXTURE_THIS_MAC, free: 6.2e9 };

/** An outside drive with lots of room. */
export const FIXTURE_STUDIO_SSD: VaultDrive = {
  ref: "dstudiossd",
  name: "Studio SSD",
  internal: false,
  free: 412e9,
  total: 502e9,
  vault: false,
};

/** An outside drive formatted for moving files between computers: it can't hold a vault. */
export const FIXTURE_ARCHIVE_DISK: VaultDrive = {
  ref: "darchive",
  name: "Archive Disk",
  internal: false,
  free: 1.2e12,
  total: 2e12,
  vault: false,
  refused: "format",
};

export const FIXTURE_DRIVES: readonly VaultDrive[] = [
  FIXTURE_THIS_MAC,
  FIXTURE_STUDIO_SSD,
  FIXTURE_ARCHIVE_DISK,
];

/** The exported vault's folder, read: VibeField Vault, 17 Dec, on Archive Disk. */
export const FIXTURE_IMPORT: VaultImportSummary = {
  source: "s17dec",
  name: "VibeField Vault, 17 Dec",
  drive: "Archive Disk",
  bytes: 84e9,
  createdAt: Date.parse("2026-12-17T18:20:00Z"),
  counts: {
    boards: 23,
    pictures: 410,
    sparks: 6,
    sparkConversations: 41,
    sessions: 1388,
    apps: 37,
    versions: 52,
    appData: 12,
    plugins: 3,
    settings: true,
    profiles: 2,
    skills: 4,
    sparkFolders: 2,
  },
};

type Running = Extract<VaultResult, { state: "running" }>;

/** The import more than halfway through its copy. */
export const FIXTURE_IMPORTING: Running = {
  state: "running",
  action: "import",
  phase: "writing",
  step: "copying",
  done: 52.9e9,
  total: 84e9,
  cancellable: false,
};

/** The move to Studio SSD a third of the way through its copy. */
export const FIXTURE_MOVING: Running = {
  state: "running",
  action: "move",
  phase: "writing",
  step: "copying",
  done: 0.4e9,
  total: 1.2e9,
  cancellable: false,
};

/** How a move or an import ended, as main keeps it until `dismiss`. */
export const FIXTURE_MOVED: VaultResult = { state: "finished", action: "move", restarted: true };
export const FIXTURE_IMPORTED: VaultResult = {
  state: "finished",
  action: "import",
  restarted: true,
};

/** A door that answers as main would, and the requests it was asked recorded in order ("move dstudiossd"). */
export function fixtureVaultDoor(answers: {
  /** `drives`' list; null where main does not list them */
  readonly drives?: readonly VaultDrive[] | null;
  /** `choose-import`'s answer */
  readonly choice?: VaultResult;
  /** every `status`, `move` and `import` after the first answers the next of these, then the last again */
  readonly statuses?: readonly VaultResult[];
}): { readonly door: (request: VaultRequest) => Promise<VaultResult>; readonly asked: string[] } {
  const asked: string[] = [];
  const statuses = [...(answers.statuses ?? [{ state: "idle" } as const])];
  const next = (): VaultResult =>
    (statuses.length > 1 ? statuses.shift() : statuses[0]) ?? { state: "idle" };
  const door = async (request: VaultRequest): Promise<VaultResult> => {
    switch (request.action) {
      case "drives": {
        asked.push("drives");
        const drives = answers.drives === undefined ? FIXTURE_DRIVES : answers.drives;
        return drives === null
          ? { state: "unavailable" }
          : { state: "drives", drives: [...drives] };
      }
      case "choose-import":
        asked.push("choose-import");
        return answers.choice ?? { state: "chosen", summary: FIXTURE_IMPORT };
      case "move":
        asked.push(`move ${request.drive ?? ""}`.trim());
        return next();
      case "import":
        asked.push(`import ${request.source} ${request.drive}`);
        return next();
      case "status":
        asked.push("status");
        return next();
      default:
        asked.push(request.action);
        return request.action === "dismiss" ? { state: "idle" } : { state: "unavailable" };
    }
  };
  return { door, asked };
}
