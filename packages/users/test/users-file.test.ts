import { chmodSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UsersFile } from "@vibefield/contracts";
import {
  currentWindowsAccount,
  MULTI_USER_PRINCIPALS,
  readWindowsAcl,
} from "@vibefield/logging/testing";
import { describe, expect, it } from "vitest";
import {
  canonicalRoot,
  ensureUsersRoot,
  mintLockedUsersFile,
  mutateUsersFile,
  readUsersFile,
  setLastAttached,
  ulid,
  usersFilePath,
} from "../src";
import { tempDir } from "./temp-dir";

const root = () => canonicalRoot(tempDir("vf-users-file-"));
const noSleep = { sleep: (_ms: number) => Promise.resolve() };

describe("ulid", () => {
  it("mints 26 Crockford chars with a time-ordered prefix", () => {
    const a = ulid(1_000_000);
    const b = ulid(2_000_000);
    expect(a).toMatch(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{26}$/);
    expect(a.slice(0, 10) < b.slice(0, 10)).toBe(true);
  });
});

describe("mint + mutate (§3.3 publish modes)", () => {
  it("mint creates exactly one user with fuid 1, and its user root", () => {
    const r = root();
    const { file, created } = mintLockedUsersFile(r, { name: "test" });
    expect(created).toBe(true);
    expect(file.users).toHaveLength(1);
    expect(file.users[0]?.fuid).toBe(1);
    expect(file.nextFuid).toBe(2);
    expect(file.lastAttached).toBe(file.users[0]?.userId);
  });

  it("the exclusive-create belt keeps mint exclusive even with a BROKEN lock", () => {
    const r = root();
    let lost = 0;
    // no lock at all — two direct minters; the second must adopt, never retry
    const first = mintLockedUsersFile(r, { onMintLost: () => lost++ });
    const second = mintLockedUsersFile(r, { onMintLost: () => lost++ });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.file.users[0]?.userId).toBe(first.file.users[0]?.userId);
    expect(readUsersFile(r)?.users).toHaveLength(1);
  });

  it("corrupt users.json is a typed state, never a silent re-mint", () => {
    const r = root();
    writeFileSync(usersFilePath(r), "{ not json");
    expect(() => mintLockedUsersFile(r)).toThrowError(
      expect.objectContaining({ kind: "users-corrupt" }),
    );
  });

  it("eight concurrent mutators lose no updates", async () => {
    const r = root();
    mintLockedUsersFile(r, { name: "base" });
    await Promise.all(
      Array.from({ length: 8 }, (_v, i) =>
        mutateUsersFile(r, {}, (file) => {
          (file as Record<string, unknown>)[`edit${i}`] = i;
        }),
      ),
    );
    const final = readUsersFile(r) as unknown as Record<string, unknown>;
    for (let i = 0; i < 8; i++) expect(final[`edit${i}`]).toBe(i);
  });

  // 500 × (fsync file + fsync dir) is real disk work — budget accordingly.
  it("a 500-mutation storm never exposes a torn read", { timeout: 30_000 }, async () => {
    const r = root();
    mintLockedUsersFile(r, { name: "base" });
    const snapshots = new Set<string>();
    let torn = 0;
    let reads = 0;
    let done = false;
    const reader = (async () => {
      while (!done) {
        try {
          const snapshot = UsersFile.parse(JSON.parse(readFileSync(usersFilePath(r), "utf8")));
          const current = snapshot.users[0];
          if (current) snapshots.add(current.name);
          reads++;
        } catch {
          torn++;
        }
        await new Promise((resolve) => setImmediate(resolve));
      }
    })();
    try {
      for (let i = 0; i < 500; i++) {
        await mutateUsersFile(r, noSleep, (file) => {
          const user = file.users[0];
          if (user !== undefined) user.name = `name-${i}`;
        });
      }
    } finally {
      done = true;
      await reader;
    }
    expect(torn).toBe(0);
    expect(reads).toBeGreaterThan(0);
    expect(snapshots.has("base")).toBe(true);
    expect([...snapshots].some((name) => name !== "base" && name !== "name-499")).toBe(true);
    expect(readUsersFile(r)?.users[0]?.name).toBe("name-499");
  });

  it("unknown keys survive the read-modify-write round trip (UA-D10)", async () => {
    const r = root();
    mintLockedUsersFile(r, { name: "base" });
    const seeded = JSON.parse(readFileSync(usersFilePath(r), "utf8"));
    seeded.futureTopLevel = { keep: true };
    seeded.users[0].futureUserField = "kept";
    writeFileSync(usersFilePath(r), JSON.stringify(seeded));
    await mutateUsersFile(r, {}, (file) => {
      const user = file.users[0];
      if (user !== undefined) user.name = "renamed";
    });
    const republished = JSON.parse(readFileSync(usersFilePath(r), "utf8"));
    expect(republished.futureTopLevel).toEqual({ keep: true });
    expect(republished.users[0].futureUserField).toBe("kept");
    expect(republished.users[0].name).toBe("renamed");
  });

  it("lastAttached is best-effort: a held lock skips, never throws", async () => {
    const r = root();
    mintLockedUsersFile(r, { name: "base" });
    writeFileSync(join(r, "users.json.lock"), JSON.stringify({ pid: process.pid, role: "mutate" }));
    let skipped = 0;
    await setLastAttached(r, "someone", { pidAlive: () => true, ...noSleep }, () => skipped++);
    expect(skipped).toBe(1);
  });
});

// EL7 — a same-uid agent is the adversary, and the VibeField root holds every
// user's identity, mesh keys and field. `ensureUsersRoot` is the one door, so it
// is the one place that can promise the tree is private before anything writes
// into it. Both platforms assert that promise below, each in the terms that are
// TRUE there: mode bits on unix, the DACL on win32. Neither row is the other's
// stand-in — a mode expectation on NTFS measures the CRT's fiction, and there
// are no ACLs to read on unix.
describe("private at rest (EL7 / WIN-D4)", () => {
  /** A root that starts PERMISSIVE. `mkdtempSync` hands back 0700 on unix, so a
   * bare temp dir would satisfy the assertion below without the product doing
   * anything — the loosening is what makes the row measure the tightening. */
  function permissiveRoot(): string {
    const path = tempDir("vf-users-private-");
    if (process.platform !== "win32") chmodSync(path, 0o755);
    return path;
  }

  it.skipIf(process.platform === "win32")(
    "the root, the user root and users.json are 0700 / 0600 after the one door",
    async () => {
      const ensured = await ensureUsersRoot(permissiveRoot(), { name: "james", ...noSleep });
      expect(statSync(ensured.rootReal).mode & 0o777).toBe(0o700);
      expect(statSync(ensured.userRoot).mode & 0o777).toBe(0o700);
      expect(statSync(usersFilePath(ensured.rootReal)).mode & 0o777).toBe(0o600);
    },
  );

  /** Exactly one account on the ACL, this one, and none of the multi-user
   * principals. `inherited` is which side of the boundary the path sits on: a
   * directory `createPrivateDir` touched must carry NO inherited entry — that
   * is what `/inheritance:r` buys — while a file inside one must carry ONLY an
   * inherited entry, which is the (OI)(CI) grant doing the work no per-file
   * ACL edit could afford. Compared case-insensitively because %USERNAME% and
   * the name icacls canonicalizes to need not agree on case. */
  async function expectOwnerOnly(path: string, inherited: boolean): Promise<void> {
    const aces = await readWindowsAcl(path);
    expect(aces, path).toHaveLength(1);
    expect(aces[0]?.account.toLowerCase(), path).toBe(
      (await currentWindowsAccount()).toLowerCase(),
    );
    expect(aces[0]?.inherited, path).toBe(inherited);
    const accounts = aces.map((ace) => ace.account.toLowerCase());
    for (const principal of MULTI_USER_PRINCIPALS) {
      expect(accounts, path).not.toContain(principal.toLowerCase());
    }
  }

  it.skipIf(process.platform !== "win32")(
    "the root and the user root carry an owner-only DACL, and users.json inherits it",
    async () => {
      const ensured = await ensureUsersRoot(permissiveRoot(), { name: "james", ...noSleep });
      // A temp directory inherits a long ACL from its parents (SYSTEM,
      // Administrators, and a row of container SIDs), so an unrestricted root
      // fails on the length alone — this is not a vacuous "no Everyone" check.
      await expectOwnerOnly(ensured.rootReal, false);
      await expectOwnerOnly(ensured.userRoot, false);
      // users.json is minted AFTER the root is restricted, which is the whole
      // ordering: it never exists for a moment with the inherited ACL.
      await expectOwnerOnly(usersFilePath(ensured.rootReal), true);
    },
  );

  // The hazard the private-dir call INTRODUCES if it runs unguarded: both its
  // arms follow a link, so a `users/1 -> somewhere else` planted by a same-uid
  // agent (EL7) would have that directory's mode rewritten on unix and its DACL
  // replaced with an owner-only one on win32 — a supervisor-authority write into
  // a stranger's tree, done in the name of privacy. The refusal must come first,
  // which is what the untouched target below measures. Runs on both platforms:
  // a win32 junction is a directory link an ordinary account can plant, and it
  // lstats as a symbolic link.
  it("refuses to write a user tree through a planted link, leaving the target alone", async () => {
    const root = permissiveRoot();
    const outside = tempDir("vf-users-outside-");
    if (process.platform !== "win32") chmodSync(outside, 0o755);
    const before = process.platform === "win32" ? await readWindowsAcl(outside) : [];
    mkdirSync(join(root, "users"), { recursive: true });
    symlinkSync(
      outside,
      join(root, "users", "1"),
      process.platform === "win32" ? "junction" : "dir",
    );

    await expect(ensureUsersRoot(root, { ...noSleep })).rejects.toMatchObject({
      kind: "users-unwritable",
    });

    if (process.platform === "win32") {
      // still the inherited ACL it was born with — icacls never ran on it
      expect(await readWindowsAcl(outside)).toEqual(before);
    } else {
      expect(statSync(outside).mode & 0o777).toBe(0o755);
    }
  });
});
