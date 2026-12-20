import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LAYOUT, SETTINGS_DOC_SECTIONS } from "@vibefield/contracts";
import { LoroDoc } from "loro-crdt";
import { afterEach, expect, it, vi } from "vitest";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import { type Exported, exportFolder, MANIFEST, validateExport } from "../src/vault/export";
import { read } from "../src/vault/metadata";
import { runVault } from "../src/vault/offline";
import { verifyOwners } from "../src/vault/owners";
import { lines, type Progress, type Said, Stopped, speaking } from "../src/vault/progress";
import type { Vault } from "../src/vault/storage";

// An export is a folder (2026-12-19): the vault's files at their own names, the person's setup beside them, and one
// file that lists them, written last. Every path is under a folder this file made.

/** What an export does to the drive it goes on: counted, so a row can say it never asked that drive for a second
 * name, an owner or a mode. */
const asked = vi.hoisted(() => ({ link: 0, chmod: 0, chown: 0 }));
/** Runs as a file is opened to be written. */
const opening = vi.hoisted(() => ({ run: undefined as ((path: string) => void) | undefined }));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      if (args[1] === "wx") opening.run?.(String(args[0]));
      return actual.open(...args);
    },
    link: async (...args: Parameters<typeof actual.link>) => {
      asked.link++;
      return actual.link(...args);
    },
    chmod: async (...args: Parameters<typeof actual.chmod>) => {
      asked.chmod++;
      return actual.chmod(...args);
    },
    chown: async (...args: Parameters<typeof actual.chown>) => {
      asked.chown++;
      return actual.chown(...args);
    },
  };
});

const open: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  opening.run = undefined;
  for (const vault of open.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
function put(root: string, name: string, body: string | Uint8Array, mode = 0o600) {
  const path = join(root, ...name.split("/"));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, { mode });
  return path;
}
/** Every file under a folder by its name from it, with its bytes. */
function tree(root: string, under = ""): Record<string, string> {
  const found: Record<string, string> = {};
  for (const entry of readdirSync(join(root, under), { withFileTypes: true })) {
    const name = under ? `${under}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(found, tree(root, name));
    else found[name] = readFileSync(join(root, name), "latin1");
  }
  return found;
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 9),
]);

/** A profile with a vault that holds a picture and what a plugin saved, and a setup a person made. */
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-export-")));
  homes.push(home);
  const profile = join(home, "user");
  const drive = join(home, "Archive Disk");
  mkdirSync(profile);
  mkdirSync(drive);
  await initializeStorage(profile, join(home, "vault"));
  const { vault, storage } = attachStorage(profile)!;
  open.push(vault);
  const picture = sha256(png);
  put(storage.boards.pictures, `${picture.slice(0, 2)}/${picture}`, png);
  put(storage.plugins.of("dev.example.notes"), "kv.json", '{"version":1,"entries":{"a":1}}\n');
  // what a move copies and an export never does
  put(vault.dataset("boards", "local").derived, "preview", "made again anywhere");
  const settings = new LoroDoc();
  settings.getMap(SETTINGS_DOC_SECTIONS.APP).set("desktop.sounds", false);
  settings.commit();
  put(profile, LAYOUT.SETTINGS_DOC.join("/"), settings.export({ mode: "snapshot" }));
  put(
    profile,
    LAYOUT.AGENT_PROFILES_FILE.join("/"),
    JSON.stringify({ version: 2, sets: [], profiles: [] }),
  );
  put(profile, `${LAYOUT.AGENT_SKILLS_DIR.join("/")}/default/tidy/SKILL.md`, "# Tidy\n");
  put(profile, `${LAYOUT.AGENT_SKILLS_DIR.join("/")}/default/tidy/run.sh`, "#!/bin/sh\n", 0o700);
  const spark = `${LAYOUT.SPARK_HOMES_DIR.join("/")}/scraper`;
  put(profile, `${spark}/brief.md`, "Scrape it.\n");
  const log = put(profile, `${spark}/run.log`, "started\n");
  if (process.platform !== "win32") symlinkSync("/etc/hosts", join(profile, spark, "hosts"));
  // this computer's History answers, and its own control files: none of them travels
  put(profile, LAYOUT.INDEX_ENROLLMENT_FILE.join("/"), '{"stores":["claude"]}');
  const destination = join(drive, "VibeField Vault, 17 Dec");
  return { home, profile, drive, destination, vault, log, picture };
}
const manifestOf = (folder: string): Exported =>
  JSON.parse(readFileSync(join(folder, MANIFEST), "utf8"));

it("writes the vault's files at their own names, the setup beside them, and one manifest that lists them", async () => {
  const { profile, destination, vault, picture } = await fixture();
  const before = await verifyOwners(profile, vault.root, vault.catalog(), {}, null, false);
  const told: Progress[] = [];
  const answer = await speaking(
    lines((progress) => told.push(progress)),
    () => exportFolder(profile, vault, destination, {}),
  );
  const manifest = manifestOf(destination);
  validateExport(manifest);
  const { datasets } = vault.catalog();
  const of = (kind: string) => `vault/datasets/${datasets.find((d) => d.kind === kind)!.id}/data`;
  const files = tree(destination);
  expect(Object.keys(files).sort()).toEqual(
    [
      MANIFEST,
      `${of("boards")}/pictures/${picture.slice(0, 2)}/${picture}`,
      `${of("plugins")}/dev.example.notes/kv.json`,
      "profile/agents/profiles.json",
      "profile/agents/skills/default/tidy/SKILL.md",
      "profile/agents/skills/default/tidy/run.sh",
      "profile/fieldd/settings/doc.loro",
      "profile/sparks/scraper/brief.md",
      "profile/sparks/scraper/run.log",
    ].sort(),
  );
  // every file is what the manifest says it is, and the manifest lists no file that is not there
  const listed = manifest.entries.flatMap((entry) => (entry.kind === "file" ? [entry] : []));
  expect(listed.map((entry) => entry.name).sort()).toEqual(
    Object.keys(files)
      .filter((name) => name !== MANIFEST)
      .sort(),
  );
  for (const entry of listed) {
    expect(sha256(Buffer.from(files[entry.name]!, "latin1"))).toBe(entry.digest);
    expect(Buffer.from(files[entry.name]!, "latin1").length).toBe(entry.size);
  }
  expect(manifest.bytes).toBe(listed.reduce((sum, entry) => sum + entry.size, 0));
  // what a file may do travels in the manifest, since the drive may keep none of it. Windows keeps no bit that says a
  // file may run (a file there runs by its name), so an export made there says it of none: it opens only on the kind
  // of computer that made it
  const run = listed.find((entry) => entry.name.endsWith("run.sh"));
  if (process.platform === "win32") expect(run).not.toHaveProperty("executable");
  else expect(run).toMatchObject({ executable: true });
  expect(manifest).toMatchObject({
    format: "vibefield-export",
    version: 1,
    platform: process.platform,
    owners: { digest: before.digest, history: null },
    counts: {
      boards: 0,
      pictures: 1,
      plugins: 1,
      sessions: 0,
      settings: true,
      profiles: 0,
      skills: 1,
      sparkFolders: 1,
    },
    accounts: {},
  });
  if (process.platform !== "win32")
    expect(manifest.left).toEqual({
      total: 1,
      items: [{ path: "sparks/scraper/hosts", why: "link" }],
    });
  expect(answer).toMatchObject({
    exported: true,
    name: "VibeField Vault, 17 Dec",
    bytes: manifest.bytes,
    files: listed.length,
    left: manifest.left,
    counts: manifest.counts,
  });
  // it said what it did, in bytes, and the vault is as it was
  const steps = told.map(({ step }) => step).filter((step, i, all) => step !== all[i - 1]);
  expect(steps).toEqual(["reading", "copying", "checking"]);
  expect(told.filter(({ step }) => step === "copying").at(-1)).toEqual({
    step: "copying",
    done: manifest.bytes,
    total: manifest.bytes,
  });
  vault.check();
  const after = await verifyOwners(profile, vault.root, vault.catalog(), {}, null, false);
  expect(after.digest).toBe(before.digest);
}, 120000);

it("holds nothing that makes a vault this computer's, and none of its History answers", async () => {
  const { home, profile, destination, vault } = await fixture();
  await exportFolder(profile, vault, destination, {});
  const binding = read(join(profile, "storage-vault.v1.json"));
  const written = JSON.stringify(tree(destination));
  for (const own of [
    home,
    binding.id,
    binding.instanceId,
    binding.profileId,
    binding.volumeId,
    "claude", // the one word of the enrollment
  ])
    expect(written).not.toContain(own);
  const names = Object.keys(tree(destination));
  for (const never of [
    "vault.json",
    "LOCK",
    ".vault-writer",
    "descriptor.json",
    "/derived/",
    "/work/",
    "enrollment.json",
    "storage-vault",
    ".key",
  ])
    expect(names.filter((name) => name.includes(never))).toEqual([]);
  const manifest = manifestOf(destination) as unknown as Record<string, unknown>;
  expect(Object.keys(manifest).sort()).toEqual(
    [
      "accounts",
      "bytes",
      "catalog",
      "counts",
      "createdAt",
      "entries",
      "format",
      "left",
      "owners",
      "platform",
      "version",
    ].sort(),
  );
  expect(Object.keys(manifest["catalog"] as object).sort()).toEqual([
    "datasets",
    "indexed",
    "version",
  ]);
  // a folder that says it holds History answers was not made here
  const forged = manifestOf(destination);
  forged.entries.push({
    kind: "file",
    name: "profile/index/enrollment.json",
    size: 0,
    digest: sha256(""),
    readOnly: false,
  });
  expect(() => validateExport(forged)).toThrow();
}, 120000);

it("asks the drive for no second name, no owner and no mode, and refuses a name that is taken", async () => {
  const { profile, drive, destination, vault } = await fixture();
  Object.assign(asked, { link: 0, chmod: 0, chown: 0 });
  // a file's own handle can be asked for a mode too
  const probe = await fs.open(join(profile, "probe"), "w");
  const handle = vi.spyOn(Object.getPrototypeOf(probe) as { chmod: () => Promise<void> }, "chmod");
  await probe.close();
  await exportFolder(profile, vault, destination, {});
  expect(asked).toEqual({ link: 0, chmod: 0, chown: 0 });
  expect(handle).not.toHaveBeenCalled();
  // Its top folder is made for its owner alone, which a drive that keeps permissions keeps and one that keeps none
  // ignores: nobody else of this computer reads what is in it, and nothing further is asked of the drive.
  if (process.platform !== "win32") expect(lstatSync(destination).mode & 0o777).toBe(0o700);
  // the same day, the same drive: the folder that is there stays as it is, and nothing is written beside it
  const was = tree(drive);
  await expect(exportFolder(profile, vault, destination, {})).rejects.toMatchObject({
    reason: "taken",
  });
  await expect(exportFolder(profile, vault, join(vault.root, "inside"), {})).rejects.toThrow(
    "outside",
  );
  await expect(exportFolder(profile, vault, `${drive}/../x`, {})).rejects.toThrow();
  expect(tree(drive)).toEqual(was);
}, 120000);

it.each(["reading", "copying", "checking"] as const)(
  "stopped while %s, it leaves no folder behind",
  async (step) => {
    const { profile, drive, destination, vault } = await fixture();
    const to = lines((progress) => {
      if (progress.step === step) to.stop();
    });
    await expect(
      speaking(to, () => exportFolder(profile, vault, destination, {})),
    ).rejects.toBeInstanceOf(Stopped);
    expect(readdirSync(drive)).toEqual([]);
    vault.check();
  },
  120000,
);

it("removes what it wrote when the drive gives back something else, and nothing when the folder holds a name it did not write", async () => {
  const { profile, drive, destination, vault } = await fixture();
  // the drive loses a byte of the first file between the write and the reading back
  const cut: Said = {
    step(step) {
      if (step !== "checking") return;
      const [first] = Object.keys(tree(destination));
      writeFileSync(join(destination, first!), "");
    },
    add() {},
    check() {},
  };
  await expect(
    speaking(cut, () => exportFolder(profile, vault, destination, {})),
  ).rejects.toMatchObject({ reason: "unreadable" });
  expect(readdirSync(drive)).toEqual([]);
  // somebody puts a file of their own into the folder while it is written: it is theirs, and so stays
  const theirs = join(destination, "mine.txt");
  const dropped: Said = {
    step(step) {
      if (step === "checking") writeFileSync(theirs, "not the export's");
    },
    add() {},
    check() {
      if (existsSync(theirs)) throw new Stopped();
    },
  };
  await expect(
    speaking(dropped, () => exportFolder(profile, vault, destination, {})),
  ).rejects.toBeInstanceOf(Stopped);
  expect(readFileSync(theirs, "utf8")).toBe("not the export's");
  // and what is there is no export: it has no manifest
  expect(existsSync(join(destination, MANIFEST))).toBe(false);
}, 120000);

it("takes a file of the profile's as it stands when it was copied, and leaves out and names one that never holds still", async () => {
  const once = await fixture();
  // written once more just as the copy begins
  const late: Said = {
    step(step) {
      if (step === "copying") appendFileSync(once.log, "and more\n");
    },
    add() {},
    check() {},
  };
  const first = await speaking(late, () =>
    exportFolder(once.profile, once.vault, once.destination, {}),
  );
  expect(readFileSync(join(once.destination, "profile/sparks/scraper/run.log"), "utf8")).toBe(
    "started\nand more\n",
  );
  expect(first.left.items.map((item) => item.why)).not.toContain("changed");
  validateExport(manifestOf(once.destination));

  const never = await fixture();
  // written again each time the copy of it begins
  opening.run = (path) => {
    if (path === join(never.destination, "profile", "sparks", "scraper", "run.log"))
      appendFileSync(never.log, "x");
  };
  const second = await exportFolder(never.profile, never.vault, never.destination, {});
  expect(second.left.items).toContainEqual({ path: "sparks/scraper/run.log", why: "changed" });
  expect(existsSync(join(never.destination, "profile/sparks/scraper/run.log"))).toBe(false);
  expect(existsSync(join(never.destination, "profile/sparks/scraper/brief.md"))).toBe(true);
  const manifest = manifestOf(never.destination);
  validateExport(manifest);
  expect(manifest.entries.map((entry) => entry.name)).not.toContain(
    "profile/sparks/scraper/run.log",
  );
}, 120000);

it("the desktop's worker exports by one command, with the vault held, and no confirmation", async () => {
  const { profile, destination, vault } = await fixture();
  vault.close();
  const answer = (await runVault(["export", profile, destination], true)) as { name: string };
  expect(answer.name).toBe("VibeField Vault, 17 Dec");
  validateExport(manifestOf(destination));
  await expect(runVault(["export", profile, "relative"], true)).rejects.toThrow("Unsupported");
  await expect(runVault(["export", profile], true)).rejects.toThrow("Unsupported");
}, 120000);
