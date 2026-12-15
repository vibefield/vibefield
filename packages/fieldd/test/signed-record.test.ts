import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalJson } from "@vibefield/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { RecordSigner } from "../src/signed-record";
import { aclExposed, ownedDacl } from "../src/windows-record-acl";
import {
  expectPrivatePath,
  exposeFile,
  grantSystemAccounts,
  linkDirectory,
  privateTempDir,
  restrictFileRead,
  shareRecordParent,
} from "./native-fs";

// The one record signer (CP-3's first commit; LEANS P3): what SparkStore signs with today, and the needs-you queue and
// the input queues next. What must hold: a record an agent edited does not verify; the key is made once, 0600, and a
// second signer on its file reads the first's; a key other users could read, or a file that holds no key, is set
// aside and replaced in the same call (SessionRecordStore's rule); and the bytes are SparkStore's own, so a key and
// the records it signed before this commit still verify.

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = privateTempDir(join(tmpdir(), "vf-signer-"));
  dirs.push(dir);
  return dir;
};
const keyIn = (root: string) => join(root, "fieldd", "store.key");
const aside = (root: string, why: string) =>
  readdirSync(join(root, "fieldd")).filter((name) => name.startsWith(`store.key.${why}-`));

const record = { id: "sp-0a1b2c3d4e5f6a7b", name: "Vela", profiles: ["work", "native"] };

describe("a fresh signing key", () => {
  it("is born in a private directory even below a shared parent", () => {
    const root = tmp();
    shareRecordParent(root);
    const keyPath = keyIn(root);
    const signature = new RecordSigner({ keyPath }).sign(record);
    expectPrivatePath(join(root, "fieldd"), 0o700);
    expectPrivatePath(keyPath, 0o600);
    expect(new RecordSigner({ keyPath }).verifies(record, signature)).toBe(true);
    expect(aside(root, "exposed")).toEqual([]);
  });

  it("accepts private profile grants on an existing store with a run directory", () => {
    const root = tmp();
    const dir = join(root, "fieldd");
    mkdirSync(join(dir, "run"), { recursive: true, mode: 0o700 });
    grantSystemAccounts(dir);
    const keyPath = keyIn(root);
    const signature = new RecordSigner({ keyPath }).sign(record);
    expect(new RecordSigner({ keyPath }).verifies(record, signature)).toBe(true);
  });

  it("never creates a key through a linked directory", () => {
    const root = tmp();
    const outside = tmp();
    linkDirectory(outside, join(root, "fieldd"));
    expect(() => new RecordSigner({ keyPath: keyIn(root) }).sign(record)).toThrow();
    expect(readdirSync(outside)).toEqual([]);
  });

  it("leaves an unreadable key in place without rotation", () => {
    const root = tmp();
    const keyPath = keyIn(root);
    const signature = new RecordSigner({ keyPath }).sign(record);
    const restore = restrictFileRead(keyPath);
    try {
      expect(() => new RecordSigner({ keyPath }).sign(record)).toThrow();
    } finally {
      restore();
    }
    expect(readdirSync(join(root, "fieldd"))).toEqual(["store.key"]);
    expect(new RecordSigner({ keyPath }).verifies(record, signature)).toBe(true);
  });
});

describe("Windows access to a signed record", () => {
  const user = "S-1-5-21-1-2-3-1001";
  const profileAccount = "S-1-5-21-1-2-3-1002";
  const entry = (sid: string, flags = "", type = "A") => ({ sid, type, flags, rights: "FR" });

  it("requires a trusted owner even when the file grants access to the user alone", () => {
    const acl = `D:AI(A;ID;FA;;;${user})`;
    expect(ownedDacl(`O:${user}${acl}`, user)).toBe(acl);
    expect(() => ownedDacl(`O:${profileAccount}${acl}`, user)).toThrow(/owner/);
    expect(() => ownedDacl(acl, user)).toThrow(/owner/);
  });

  it("trusts only this token, SYSTEM and administrators, even on inherited grants", () => {
    const inherited = [user, "SY", "BA"].map((sid) => entry(sid, "ID"));
    expect(aclExposed(inherited, user)).toBe(false);
    for (const flags of ["", "ID"])
      expect(() => aclExposed([...inherited, entry(profileAccount, flags)], user)).toThrow(
        /unknown/,
      );
    expect(() => aclExposed([entry("WD"), entry(profileAccount)], user)).toThrow(/unknown/);
  });

  it("recognizes shared grants by SID, whether inherited or direct, and excludes inherit-only entries", () => {
    for (const sid of ["WD", "BU", "AU", "S-1-1-0", "S-1-5-32-545", "S-1-5-11"]) {
      expect(aclExposed([entry(sid)], user)).toBe(true);
      expect(aclExposed([entry(sid, "ID")], user)).toBe(true);
      expect(aclExposed([entry(sid, "OIIO")], user)).toBe(false);
    }
  });

  it("refuses a data-read denial for this account even on an elevated process", () => {
    const deny = (rights: string, flags = "") => ({ ...entry(user, flags, "D"), rights });
    for (const rights of [
      "CC",
      "CCDC",
      "FR",
      "FA",
      "GR",
      "GA",
      "KR",
      "KA",
      "KX",
      "0x10000000",
      "0x1",
      "0x120089",
      "0x80000000",
    ]) {
      for (const flags of ["", "ID"])
        expect(() => aclExposed([deny(rights, flags), entry(user)], user)).toThrow(/denied/);
      expect(aclExposed([deny(rights, "OIIO"), entry(user)], user)).toBe(false);
    }
    for (const rights of ["DC", "FW", "0x2"])
      expect(aclExposed([deny(rights), entry(user)], user)).toBe(false);
    expect(aclExposed([entry(profileAccount, "", "D"), entry(user)], user)).toBe(false);
  });

  it("does not mistake a denial for a grant or quarantine a record with ambiguous access", () => {
    const deny = entry("WD", "", "D");
    expect(aclExposed([deny, entry(user)], user)).toBe(false);
    expect(() => aclExposed([deny, entry("AU")], user)).toThrow(/mixed/);
  });
});

/** A record file as a store writes it: the body, then its signature. */
const writeSigned = (path: string, body: object, signature: unknown, mode = 0o600) =>
  writeFileSync(path, `${JSON.stringify({ ...body, signature }, null, 2)}\n`, { mode });

describe("the one record signer: an edit does not verify (CP-3, LEANS P3; EL7)", () => {
  it("signs and verifies under a key made once, 0600 in a 0700 directory, and a second signer reads the first's", () => {
    const root = tmp();
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    const signature = signer.sign(record);
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(signer.verifies(record, signature)).toBe(true);
    expectPrivatePath(keyIn(root), 0o600);
    expectPrivatePath(join(root, "fieldd"), 0o700);
    const key = readFileSync(keyIn(root), "utf8");
    const second = new RecordSigner({ keyPath: keyIn(root) });
    expect(second.verifies(record, signature)).toBe(true);
    expect(readFileSync(keyIn(root), "utf8")).toBe(key);
    // the order of a record's keys is not its content (contracts' canonical form)
    expect(
      second.verifies({ profiles: record.profiles, name: "Vela", id: record.id }, signature),
    ).toBe(true);
  });

  it("refuses a record an agent widened, another key's signature, and a signature that is not one", () => {
    const root = tmp();
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    const signature = signer.sign(record);
    expect(signer.verifies({ ...record, profiles: ["work", "native", "home"] }, signature)).toBe(
      false,
    );
    const stranger = new RecordSigner({ keyPath: join(tmp(), "other.key") });
    expect(signer.verifies(record, stranger.sign(record))).toBe(false);
    for (const malformed of ["", "zz", signature.slice(2), `${signature}00`, `${signature}zz`]) {
      expect(signer.verifies(record, malformed)).toBe(false);
    }
    // the same bytes in either case
    expect(signer.verifies(record, signature.toUpperCase())).toBe(true);
  });

  it("signs the bytes SparkStore always signed, so a key and the records it signed before this commit still verify", () => {
    const root = tmp();
    mkdirSync(join(root, "fieldd"), { recursive: true, mode: 0o700 });
    const hex = randomBytes(32).toString("hex");
    // SparkStore's key file: 64 hex characters, no newline
    writeFileSync(keyIn(root), hex, { mode: 0o600 });
    const before = createHmac("sha256", Buffer.from(hex, "hex"))
      .update(canonicalJson(record))
      .digest("hex");
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    expect(signer.sign(record)).toBe(before);
    expect(signer.verifies(record, before)).toBe(true);
    expect(readFileSync(keyIn(root), "utf8")).toBe(hex);
  });
});

describe("the key's rule: SessionRecordStore's, in the one authority (critique 20c)", () => {
  it("sets aside a key other users could read and makes another in the same call; what it signed reads as forged", () => {
    const root = tmp();
    const signature = new RecordSigner({ keyPath: keyIn(root) }).sign(record);
    const exposedKey = readFileSync(keyIn(root), "utf8");
    exposeFile(keyIn(root));
    const after = new RecordSigner({ keyPath: keyIn(root) });
    expect(after.verifies(record, signature)).toBe(false);
    expect(readFileSync(keyIn(root), "utf8")).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(keyIn(root), "utf8")).not.toBe(exposedKey);
    expectPrivatePath(keyIn(root), 0o600);
    // kept beside the store for a human, never deleted
    const [kept, ...more] = aside(root, "exposed");
    expect(more).toEqual([]);
    expect(readFileSync(join(root, "fieldd", kept ?? ""), "utf8")).toBe(exposedKey);
    // and the new key is the one every signer on the file reads from then on
    expect(new RecordSigner({ keyPath: keyIn(root) }).verifies(record, after.sign(record))).toBe(
      true,
    );
  });

  it("sets aside a file that holds no key, and never signs with what it holds", () => {
    for (const held of ["", "not a key", "ab".repeat(31), `${"ab".repeat(32)}zz`]) {
      const root = tmp();
      mkdirSync(join(root, "fieldd"), { recursive: true, mode: 0o700 });
      writeFileSync(keyIn(root), held, { mode: 0o600 });
      const signature = new RecordSigner({ keyPath: keyIn(root) }).sign(record);
      expect(readFileSync(keyIn(root), "utf8")).toMatch(/^[0-9a-f]{64}$/);
      expect(aside(root, "unreadable")).toHaveLength(1);
      expect(new RecordSigner({ keyPath: keyIn(root) }).verifies(record, signature)).toBe(true);
    }
  });

  it("tolerates the newline a hand-written key ends with", () => {
    const root = tmp();
    mkdirSync(join(root, "fieldd"), { recursive: true, mode: 0o700 });
    const hex = randomBytes(32).toString("hex");
    writeFileSync(keyIn(root), `${hex}\n`, { mode: 0o600 });
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    expect(signer.verifies(record, signer.sign(record))).toBe(true);
    expect(readdirSync(join(root, "fieldd"))).toEqual(["store.key"]);
  });
});

describe("a signed file read back: why it is not served", () => {
  it("serves the body without its signature when it verifies", () => {
    const root = tmp();
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    const path = join(root, "fieldd", "record.json");
    writeSigned(path, record, signer.sign(record));
    expect(signer.read(path)).toEqual({ body: record });
  });

  it("refuses an exposed, an unsigned, a forged and an unparseable file, each by its name", () => {
    const root = tmp();
    const signer = new RecordSigner({ keyPath: keyIn(root) });
    const path = join(root, "fieldd", "record.json");
    writeSigned(path, record, signer.sign(record));
    const restore = exposeFile(path, 0o640);
    expect(signer.read(path)).toEqual({ why: "exposed" });
    writeFileSync(path, JSON.stringify(record), { mode: 0o600 });
    restore();
    expect(signer.read(path)).toEqual({ why: "unsigned" });
    writeSigned(path, record, 7);
    expect(signer.read(path)).toEqual({ why: "unsigned" });
    writeSigned(path, { ...record, profiles: ["work", "native", "home"] }, signer.sign(record));
    expect(signer.read(path)).toEqual({ why: "forged" });
    writeFileSync(path, "{ not json", { mode: 0o600 });
    expect(signer.read(path)).toEqual({ why: "unreadable" });
    writeFileSync(path, "null", { mode: 0o600 });
    expect(signer.read(path)).toEqual({ why: "unreadable" });
    // item 172: nothing there is absent, never a record to set aside (record-stores.test.ts R3)
    expect(signer.read(join(root, "fieldd", "absent.json"))).toEqual({ absent: true });
  });
});

// OB custody (C4): under the `sealed` level a store's key is HANDED by the spawner (`CustodyHandoff.records`), so that
// no key sits in a file the same user can read. The signer then uses the handed key instead of the file, and the file's
// path is never read and never made. With no key handed, every row above is today's, byte for byte.
// Given an injected `key`: each row hands the signer one, and shows the signer's rule given it. That a spawner hands
// one and the daemon passes it on is proved by the rows through the real daemon,
// `packages/fieldd/test/custody-boot.test.ts`.
describe("a handed key is used instead of the file (OB custody, C4)", () => {
  /** A key as a spawner hands it: 32 bytes, and plainly nobody's. */
  const handed = () => Buffer.alloc(32, 0x5a);
  const macOf = (key: Buffer) =>
    createHmac("sha256", key).update(canonicalJson(record)).digest("hex");

  it("signs and verifies with the key it was handed, and never makes the key's file or its folder", () => {
    const root = tmp();
    const signer = new RecordSigner({ keyPath: keyIn(root), key: handed() });
    const signature = signer.sign(record);
    expect(signature).toBe(macOf(handed()));
    expect(signer.verifies(record, signature)).toBe(true);
    expect(signer.secret().equals(handed())).toBe(true);
    expect(existsSync(join(root, "fieldd"))).toBe(false);
    // a second signer handed the same key reads what the first signed
    const path = join(root, "record.json");
    writeSigned(path, record, signature);
    expect(new RecordSigner({ keyPath: keyIn(root), key: handed() }).read(path)).toEqual({
      body: record,
    });
    expect(existsSync(join(root, "fieldd"))).toBe(false);
  });

  it("never reads the file at its path: a key file there, exposed or holding no key, is left as it is", () => {
    const files: [held: string, mode: number][] = [
      ["not a key", 0o600],
      [randomBytes(32).toString("hex"), 0o644],
    ];
    for (const [held, mode] of files) {
      const root = tmp();
      mkdirSync(join(root, "fieldd"), { recursive: true, mode: 0o700 });
      writeFileSync(keyIn(root), held, { mode: 0o600 });
      if (mode === 0o644) exposeFile(keyIn(root));
      const signer = new RecordSigner({ keyPath: keyIn(root), key: handed() });
      expect(signer.sign(record)).toBe(macOf(handed()));
      expect(readFileSync(keyIn(root), "utf8")).toBe(held);
      if (mode === 0o600) expectPrivatePath(keyIn(root), 0o600);
      else expect(signer.read(keyIn(root))).toEqual({ why: "exposed" });
      expect(readdirSync(join(root, "fieldd"))).toEqual(["store.key"]);
    }
  });

  it("is not the file's key: what the file's key signed reads as forged, and the other way about", () => {
    const root = tmp();
    const file = new RecordSigner({ keyPath: keyIn(root) });
    const sealed = new RecordSigner({ keyPath: keyIn(root), key: handed() });
    expect(sealed.verifies(record, file.sign(record))).toBe(false);
    expect(file.verifies(record, sealed.sign(record))).toBe(false);
    const path = join(root, "fieldd", "record.json");
    writeSigned(path, record, file.sign(record));
    expect(sealed.read(path)).toEqual({ why: "forged" });
    expect(file.read(path)).toEqual({ body: record });
  });

  it("keeps the bytes it was handed: a spawner's buffer wiped afterwards changes no signature", () => {
    const key = handed();
    const signer = new RecordSigner({ keyPath: keyIn(tmp()), key });
    const signature = signer.sign(record);
    key.fill(0);
    expect(signer.sign(record)).toBe(signature);
    expect(signature).toBe(macOf(handed()));
  });
});
