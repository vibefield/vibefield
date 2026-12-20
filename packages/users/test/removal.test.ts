import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assertPersonRoot,
  canonicalRoot,
  createUser,
  DELETION_MARKER,
  deletionMarkerPath,
  ensureUsersRoot,
  mintLockedUsersFile,
  pendingDeletions,
  readDeletionMarker,
  readUsersFile,
  releasePerson,
  removeEmptiedFolder,
  removeTreeContents,
  UsersError,
  userRootFor,
  usersFilePath,
  writeDeletionMarker,
} from "../src";
import { tempDir } from "./temp-dir";

// Delete all data (2026-12-19) — the user directory's half: the marker, the record's leaving, and the one remover.
// Every path here is under a temp folder this file made. Nothing here deletes by a path it did not build itself.

// These rows publish users.json and the marker with their fsyncs: on a loaded disk that is seconds, not a bound.
vi.setConfig({ testTimeout: 30_000 });

const root = () => canonicalRoot(tempDir("vf-removal-"));
const kindOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof UsersError ? error.kind : `raw: ${String(error)}`;
  }
  return "no refusal";
};
const kindOfAsync = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    return error instanceof UsersError ? error.kind : `raw: ${String(error)}`;
  }
  return "no refusal";
};

/** A folder with what a person's root really holds: nested folders, a folder nobody can write, a link to a folder
 * outside, a link to a file outside, a broken link, and a file that is also a file outside (a hard link). */
function populated(parent: string) {
  const tree = join(parent, "tree");
  const outside = join(parent, "outside");
  mkdirSync(join(tree, "agents", "one", "deep", "deeper"), { recursive: true });
  mkdirSync(join(tree, "sparks"), { recursive: true });
  mkdirSync(join(outside, "kept"), { recursive: true });
  writeFileSync(join(outside, "kept", "theirs.txt"), "theirs");
  writeFileSync(join(outside, "single.txt"), "single");
  writeFileSync(join(tree, "settings.json"), "{}");
  writeFileSync(join(tree, "agents", "one", "deep", "deeper", "leaf"), "leaf");
  symlinkSync(join(outside, "kept"), join(tree, "sparks", "to-a-folder"));
  symlinkSync(join(outside, "single.txt"), join(tree, "sparks", "to-a-file"));
  symlinkSync(join(outside, "nowhere"), join(tree, "sparks", "broken"));
  writeFileSync(join(outside, "shared.bin"), "shared");
  linkSync(join(outside, "shared.bin"), join(tree, "also-shared.bin"));
  const locked = join(tree, "agents", "one", "modcache");
  mkdirSync(locked);
  writeFileSync(join(locked, "pinned"), "pinned");
  chmodSync(join(locked, "pinned"), 0o444);
  chmodSync(locked, 0o555);
  return { tree, outside };
}

describe("the remover", () => {
  it("empties a folder and leaves the folder, what links point at, and the other name of a shared file", async () => {
    const { tree, outside } = populated(tempDir("vf-removal-tree-"));
    const report = await removeTreeContents(canonicalRoot(tree));
    expect(report.left).toBe(0);
    expect(readdirSync(tree)).toEqual([]);
    expect(lstatSync(tree).isDirectory()).toBe(true);
    expect(readFileSync(join(outside, "kept", "theirs.txt"), "utf8")).toBe("theirs");
    expect(readFileSync(join(outside, "single.txt"), "utf8")).toBe("single");
    expect(readFileSync(join(outside, "shared.bin"), "utf8")).toBe("shared");
    expect(report.removed).toBeGreaterThan(8);
  });

  it("keeps the names it is told to keep, with what is in them", async () => {
    const dir = canonicalRoot(tempDir("vf-removal-keep-"));
    mkdirSync(join(dir, "stay", "inner"), { recursive: true });
    writeFileSync(join(dir, "stay", "inner", "file"), "x");
    writeFileSync(join(dir, "stay.json"), "x");
    writeFileSync(join(dir, "go.json"), "x");
    mkdirSync(join(dir, "go"));
    await removeTreeContents(dir, { keep: ["stay", "stay.json"] });
    expect(readdirSync(dir).sort()).toEqual(["stay", "stay.json"]);
    expect(existsSync(join(dir, "stay", "inner", "file"))).toBe(true);
  });

  it("takes only the names it is told to take, and leaves every other with what is in it", async () => {
    // 2026-12-20: Delete all data's vault removal takes only what the vault itself made
    const dir = canonicalRoot(tempDir("vf-removal-only-"));
    mkdirSync(join(dir, "go", "inner"), { recursive: true });
    writeFileSync(join(dir, "go", "inner", "file"), "x");
    writeFileSync(join(dir, "go.json"), "x");
    mkdirSync(join(dir, "mine"));
    writeFileSync(join(dir, "mine", "notes.md"), "the person's own");
    writeFileSync(join(dir, "notes.md"), "the person's own");
    const report = await removeTreeContents(dir, { only: ["go", "go.json", "absent"] });
    expect(readdirSync(dir).sort()).toEqual(["mine", "notes.md"]);
    expect(existsSync(join(dir, "mine", "notes.md"))).toBe(true);
    expect(report).toEqual({ removed: 4, left: 0 });
  });

  it("refuses a folder reached through a link, and removes nothing through it", async () => {
    const parent = canonicalRoot(tempDir("vf-removal-link-"));
    const real = join(parent, "real");
    mkdirSync(real);
    writeFileSync(join(real, "file"), "x");
    symlinkSync(real, join(parent, "alias"));
    expect(await kindOfAsync(() => removeTreeContents(join(parent, "alias")))).toBe(
      "deletion-refused",
    );
    // a link further up the path is refused the same way
    mkdirSync(join(real, "inner"));
    writeFileSync(join(real, "inner", "file"), "x");
    expect(await kindOfAsync(() => removeTreeContents(join(parent, "alias", "inner")))).toBe(
      "deletion-refused",
    );
    expect(existsSync(join(real, "file"))).toBe(true);
    expect(existsSync(join(real, "inner", "file"))).toBe(true);
  });

  it("refuses what is not a folder, a relative path and a drive's root", async () => {
    const parent = canonicalRoot(tempDir("vf-removal-shape-"));
    writeFileSync(join(parent, "file"), "x");
    expect(await kindOfAsync(() => removeTreeContents(join(parent, "file")))).toBe(
      "deletion-refused",
    );
    expect(await kindOfAsync(() => removeTreeContents(join(parent, "absent")))).toBe(
      "deletion-refused",
    );
    expect(await kindOfAsync(() => removeTreeContents("relative/path"))).toBe("deletion-refused");
    expect(await kindOfAsync(() => removeTreeContents(`${parent}/../x`))).toBe("deletion-refused");
    expect(await kindOfAsync(() => removeTreeContents("/"))).toBe("deletion-refused");
    expect(existsSync(join(parent, "file"))).toBe(true);
  });

  it("stops where it stands when its check throws, and goes on from there the next time", async () => {
    const dir = canonicalRoot(tempDir("vf-removal-stop-"));
    for (const name of ["a", "b", "c", "d"]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "file"), name);
    }
    let asked = 0;
    await expect(
      removeTreeContents(dir, {
        check: () => {
          asked += 1;
          if (asked === 4) throw new Error("the power went");
        },
      }),
    ).rejects.toThrow("the power went");
    const after = readdirSync(dir).sort();
    expect(after.length).toBeGreaterThan(0);
    expect(after.length).toBeLessThan(4);
    const report = await removeTreeContents(dir);
    expect(report.left).toBe(0);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("stops when the folder it was given is replaced under it", async () => {
    const parent = canonicalRoot(tempDir("vf-removal-swap-"));
    const dir = join(parent, "mine");
    const other = join(parent, "theirs");
    mkdirSync(dir);
    mkdirSync(other);
    for (const name of ["a", "b", "c"]) writeFileSync(join(dir, name), name);
    for (const name of ["a", "b", "c"]) writeFileSync(join(other, name), `theirs-${name}`);
    let asked = 0;
    const stopped = await kindOfAsync(() =>
      removeTreeContents(dir, {
        check: () => {
          asked += 1;
          if (asked !== 2) return;
          renameSync(dir, join(parent, "moved"));
          renameSync(other, dir);
        },
      }),
    );
    expect(stopped).toBe("deletion-refused");
    expect(readdirSync(dir).sort()).toEqual(["a", "b", "c"]);
    expect(readFileSync(join(dir, "b"), "utf8")).toBe("theirs-b");
  });

  it("removes an emptied folder, and says no to one that still holds something", async () => {
    const parent = canonicalRoot(tempDir("vf-removal-rmdir-"));
    mkdirSync(join(parent, "empty"));
    mkdirSync(join(parent, "full"));
    writeFileSync(join(parent, "full", "file"), "x");
    writeFileSync(join(parent, "plain"), "x");
    expect(await removeEmptiedFolder(join(parent, "empty"))).toBe(true);
    expect(await removeEmptiedFolder(join(parent, "empty"))).toBe(true);
    expect(await removeEmptiedFolder(join(parent, "full"))).toBe(false);
    expect(await removeEmptiedFolder(join(parent, "plain"))).toBe(false);
    expect(existsSync(join(parent, "full", "file"))).toBe(true);
    expect(existsSync(join(parent, "plain"))).toBe(true);
  });
});

describe("a person's root, by its shape", () => {
  it("is exactly <root>/users/<fuid>, and answers the fuid", () => {
    const r = root();
    mkdirSync(join(r, "users", "7"), { recursive: true });
    expect(assertPersonRoot(r, join(r, "users", "7"))).toBe(7);
  });

  it("refuses a root outside where a person's data lies", () => {
    const r = root();
    const elsewhere = canonicalRoot(tempDir("vf-removal-elsewhere-"));
    mkdirSync(join(r, "users", "7"), { recursive: true });
    mkdirSync(join(r, "vaults", "7"), { recursive: true });
    mkdirSync(join(r, "users", "seven"), { recursive: true });
    mkdirSync(join(r, "users", "7", "users", "8"), { recursive: true });
    mkdirSync(join(elsewhere, "users", "7"), { recursive: true });
    for (const path of [
      r,
      join(r, "users"),
      join(r, "vaults", "7"),
      join(r, "users", "seven"),
      join(r, "users", "07"),
      join(r, "users", "7", "users", "8"),
      join(elsewhere, "users", "7"),
      `${join(r, "users", "7")}/`,
      `${join(r, "users")}/../users/7`,
      "users/7",
    ])
      expect(
        kindOf(() => assertPersonRoot(r, path)),
        path,
      ).toBe("deletion-refused");
  });

  it("refuses a root that is a link to another person's folder", () => {
    const r = root();
    mkdirSync(join(r, "users", "1"), { recursive: true });
    symlinkSync(join(r, "users", "1"), join(r, "users", "2"));
    expect(kindOf(() => assertPersonRoot(r, join(r, "users", "2")))).toBe("deletion-refused");
    expect(kindOf(() => assertPersonRoot(r, join(r, "users", "3")))).toBe("deletion-refused");
  });
});

describe("the marker", () => {
  const person = (r: string, fuid: number) => {
    const dir = join(r, "users", String(fuid));
    mkdirSync(dir, { recursive: true });
    return dir;
  };

  it("is read back as it was written, and absent reads as none", () => {
    const dir = person(root(), 1);
    expect(readDeletionMarker(dir)).toBeNull();
    writeDeletionMarker(dir, { version: 1, userId: "U1", vault: "bound" });
    expect(readDeletionMarker(dir)).toEqual({ version: 1, userId: "U1", vault: "bound" });
    writeDeletionMarker(dir, { version: 1, userId: "U1", vault: "removed" });
    expect(readDeletionMarker(dir)?.vault).toBe("removed");
    expect(readdirSync(dir)).toEqual([DELETION_MARKER]);
    // what a try left, and the starts that left as much, are counted on it; a count that is none is not read back
    writeDeletionMarker(dir, { version: 1, userId: "U1", vault: "removed", left: 3, stalled: 2 });
    expect(readDeletionMarker(dir)).toEqual({
      version: 1,
      userId: "U1",
      vault: "removed",
      left: 3,
      stalled: 2,
    });
    for (const count of [0, -1, 1.5, "2"]) {
      writeFileSync(
        deletionMarkerPath(dir),
        JSON.stringify({ version: 1, userId: "U1", vault: "bound", left: count, stalled: count }),
      );
      expect(readDeletionMarker(dir), String(count)).toEqual({
        version: 1,
        userId: "U1",
        vault: "bound",
      });
    }
  });

  it("authorizes nothing when it is a link, another shape, or not this version's", () => {
    const r = root();
    const linked = person(r, 1);
    const real = join(r, "real-marker.json");
    writeFileSync(real, JSON.stringify({ version: 1, userId: "U1", vault: "bound" }));
    symlinkSync(real, deletionMarkerPath(linked));
    expect(kindOf(() => readDeletionMarker(linked))).toBe("deletion-refused");

    const garbage = person(r, 2);
    writeFileSync(deletionMarkerPath(garbage), "not json");
    expect(kindOf(() => readDeletionMarker(garbage))).toBe("deletion-refused");

    const other = person(r, 3);
    writeFileSync(deletionMarkerPath(other), JSON.stringify({ version: 2, userId: "U3" }));
    expect(kindOf(() => readDeletionMarker(other))).toBe("deletion-refused");

    const folder = person(r, 4);
    mkdirSync(deletionMarkerPath(folder));
    expect(kindOf(() => readDeletionMarker(folder))).toBe("deletion-refused");
  });

  it("is found by the folders, in fuid order, and a root that is a link is not looked into", () => {
    const r = root();
    writeDeletionMarker(person(r, 12), { version: 1, userId: "U12", vault: "none" });
    writeDeletionMarker(person(r, 3), { version: 1, userId: "U3", vault: "bound" });
    person(r, 4);
    writeFileSync(deletionMarkerPath(person(r, 5)), "not json");
    symlinkSync(join(r, "users", "3"), join(r, "users", "6"));
    mkdirSync(join(r, "users", "not-a-person"));
    writeFileSync(join(r, "users", "not-a-person", DELETION_MARKER), "{}");
    expect(pendingDeletions(r)).toEqual([
      {
        fuid: 3,
        userRoot: join(r, "users", "3"),
        marker: { version: 1, userId: "U3", vault: "bound" },
      },
      { fuid: 5, userRoot: join(r, "users", "5"), marker: null },
      {
        fuid: 12,
        userRoot: join(r, "users", "12"),
        marker: { version: 1, userId: "U12", vault: "none" },
      },
    ]);
  });

  it("is nothing on a root that has no users folder yet", () => {
    expect(pendingDeletions(root())).toEqual([]);
  });

  it("makes a folder refuse to serve as the VibeField root", async () => {
    const r = root();
    writeFileSync(join(r, DELETION_MARKER), "{}");
    expect(await kindOfAsync(() => ensureUsersRoot(r))).toBe("users-mint-refused");
  });
});

describe("a person leaves users.json", () => {
  it("alone on this computer: a fresh first person takes their place in one publish", async () => {
    const r = root();
    const { file } = mintLockedUsersFile(r, { name: "Ada" });
    const ada = file.users[0];
    if (ada === undefined) throw new Error("mint made nobody");
    const { successor, released } = await releasePerson(r, {}, ada, { name: "new" });
    expect(released).toBe(true);
    const after = readUsersFile(r);
    expect(after?.users.map((u) => u.userId)).toEqual([successor.userId]);
    expect(after?.lastAttached).toBe(successor.userId);
    expect(successor.fuid).toBe(2);
    expect(after?.nextFuid).toBe(3);
    expect(successor.onboarded).toBe(false);
    expect(successor.face).toBeUndefined();
    expect(
      JSON.parse(readFileSync(usersFilePath(r), "utf8")).users[0].setupVariant,
    ).toBeUndefined();
    // the window that first opens for them reads this, and forgets what it kept of the person before
    expect(JSON.parse(readFileSync(usersFilePath(r), "utf8")).users[0].afterDeletion).toBe(true);
    expect(lstatSync(userRootFor(r, successor)).isDirectory()).toBe(true);
    // the person's own root is not this function's to remove
    expect(existsSync(userRootFor(r, ada))).toBe(true);
  });

  it("with other people here: they stay as they are, and the new person is minted as an added one", async () => {
    const r = root();
    mintLockedUsersFile(r, { name: "Ada" });
    const { user: grace } = await createUser(r, {}, { name: "Grace" });
    const before = readUsersFile(r);
    const ada = before?.users[0];
    if (ada === undefined) throw new Error("mint made nobody");
    const { successor } = await releasePerson(r, {}, grace);
    const after = readUsersFile(r);
    expect(after?.users.map((u) => u.fuid)).toEqual([1, 3]);
    expect(after?.users[0]).toEqual(ada);
    expect(after?.lastAttached).toBe(successor.userId);
    expect(JSON.parse(readFileSync(usersFilePath(r), "utf8")).users[1].setupVariant).toBe(
      "second-user",
    );
    const written = JSON.parse(readFileSync(usersFilePath(r), "utf8")).users;
    expect(written[1].afterDeletion).toBe(true);
    expect(written[0].afterDeletion).toBeUndefined();
  });

  it("twice is once: the second ask changes nothing and answers who is attached", async () => {
    const r = root();
    const { file } = mintLockedUsersFile(r, { name: "Ada" });
    const ada = file.users[0];
    if (ada === undefined) throw new Error("mint made nobody");
    const first = await releasePerson(r, {}, ada);
    const bytes = readFileSync(usersFilePath(r), "utf8");
    const second = await releasePerson(r, {}, ada);
    expect(second.released).toBe(false);
    expect(second.successor.userId).toBe(first.successor.userId);
    expect(readFileSync(usersFilePath(r), "utf8")).toBe(bytes);
  });

  it("refuses a root whose record names another person, with nothing written", async () => {
    const r = root();
    const { file } = mintLockedUsersFile(r, { name: "Ada" });
    const bytes = readFileSync(usersFilePath(r), "utf8");
    expect(
      await kindOfAsync(() => releasePerson(r, {}, { fuid: 1, userId: "somebody-else" })),
    ).toBe("deletion-refused");
    expect(readFileSync(usersFilePath(r), "utf8")).toBe(bytes);
    expect(file.users).toHaveLength(1);
  });
});
