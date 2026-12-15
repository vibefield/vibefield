import { execFile } from "node:child_process";
import { createPublicKey, randomBytes, verify } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";
import { attachStorage, initializeStorage, watchAttachment } from "../src/vault/adapters";
import { routeAuthority } from "../src/vault/route-lease";
import { Vault } from "../src/vault/storage";

function challenge(lease: string, magic = "VFL1") {
  const [, port, key, id] = lease.split(".");
  const frame = Buffer.concat([Buffer.from(magic), Buffer.from(id!, "hex"), randomBytes(32)]);
  return new Promise<boolean>((resolve) => {
    const socket = connect(Number(port), "127.0.0.1");
    const chunks: Buffer[] = [];
    socket.once("connect", () => {
      socket.write(frame.subarray(0, 5));
      socket.write(frame.subarray(5));
    });
    socket.on("error", () => resolve(false));
    socket.on("data", (buffer) => chunks.push(buffer));
    socket.setTimeout(2000, () => socket.destroy());
    socket.on("close", () => {
      const response = Buffer.concat(chunks);
      if (response.length !== 64) return resolve(false);
      const pub = createPublicKey({
        key: Buffer.from("302a300506032b6570032100" + key, "hex"),
        format: "der",
        type: "spki",
      });
      resolve(verify(null, frame, pub, response));
    });
  });
}
it("requires a fresh proof from the currently authorized table and attachment", async () => {
  let active = "",
    healthy = true;
  const gate = await routeAuthority(
    () => {
      if (!healthy) throw new Error("detached");
    },
    (t) => t === active,
  );
  try {
    const issue = () => gate.issue({ name: "test", target: { kind: "public" } }).vaultLease!;
    const first = issue();
    expect(await challenge(first)).toBe(false);
    active = first;
    expect(await challenge(first)).toBe(true);
    expect(await challenge(first, "VFL2")).toBe(false);
    active = issue();
    expect(await challenge(first)).toBe(false);
    expect(await challenge(active)).toBe(true);
    healthy = false;
    expect(await challenge(active)).toBe(false);
    expect(issue).toThrow();
  } finally {
    gate.close();
  }
  expect(await challenge(active)).toBe(false);
});

it("drains a lost attachment once, leaves replacement media untouched and requires a new epoch", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "vf-loss-")));
  const profile = join(home, "profile"),
    root = join(home, "vault"),
    header = join(root, "vault.json");
  try {
    mkdirSync(profile);
    await initializeStorage(profile, root);
    const a = attachStorage(profile)!;
    a.vault.markExternalWriter();
    const old = a.vault.session("history", "local").acquire("data", "read");
    const lost = vi.fn();
    vi.useFakeTimers();
    const stop = watchAttachment(a, lost);
    try {
      vi.advanceTimersByTime(1000);
      expect(lost).not.toHaveBeenCalled();
      renameSync(header, header + ".old");
      writeFileSync(header, "{}");
      vi.advanceTimersByTime(3000);
      expect(lost).toHaveBeenCalledTimes(1);
      expect(() => a.vault.detachLost()).toThrow();
      expect(old.check).toThrow();
      a.vault.confirmWritersStopped();
      a.vault.detachLost();
      expect(readFileSync(header, "utf8")).toBe("{}");
      rmSync(header);
      renameSync(header + ".old", header);
      expect(old.check).toThrow();
      const next = Vault.attach(profile)!;
      expect(next.epoch).not.toBe(a.vault.epoch);
      next.close();
    } finally {
      stop();
      vi.useRealTimers();
      old.release();
      a.vault.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});

const sidecar = process.env["VF_LEASE_TEST_BIN"];
it.skipIf(!sidecar)(
  "the real Go listener accepts a live grant then rejects it after revocation",
  async () => {
    let current = "";
    const gate = await routeAuthority(
      () => {},
      (t) => t === current,
    );
    const lease = gate.issue({ name: "test", target: { kind: "public" } }).vaultLease!;
    const run = (allow: boolean) =>
      promisify(execFile)(sidecar!, ["-test.run=^TestFielddVaultChallenge$", "-test.v"], {
        timeout: 15000,
        env: { ...process.env, VF_TEST_LEASE: lease, VF_TEST_ALLOW: allow ? "yes" : "no" },
      }).then(({ stdout }) => expect(stdout).toContain("--- PASS: TestFielddVaultChallenge"));
    try {
      current = lease;
      await run(true);
      current = "";
      await run(false);
    } finally {
      gate.close();
    }
    await run(false);
  },
  60000,
);
