import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { moveVerified } from "../src/vault/owners";
import { lines, type Progress, Stopped, said, speaking } from "../src/vault/progress";
import { reasonOf } from "../src/vault/refusal";
import { Vault } from "../src/vault/storage";

// What the worker says while it works, and how it is told to stop (2026-12-19).

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

it("says a step once and each hundredth of it once, however many pieces it comes in", () => {
  const told: Progress[] = [];
  const to = lines((progress) => told.push(progress));
  to.add(7); // before any step: nothing to say it of
  expect(told).toEqual([]);
  to.step("copying", 1000);
  for (let i = 0; i < 1000; i++) to.add(1);
  to.add(50); // more than was counted beforehand is never said as more than the whole
  expect(told.length).toBe(101);
  expect(told[0]).toEqual({ step: "copying", done: 0, total: 1000 });
  expect(told.at(-1)).toEqual({ step: "copying", done: 1000, total: 1000 });
  expect(told.every((each, i) => i === 0 || each.done! > told[i - 1]!.done!)).toBe(true);
  to.step("checking");
  to.add(12);
  expect(told.at(-1)).toEqual({ step: "checking" });
  expect(told.length).toBe(102);
});

it("stops between two files once asked, and not once the copy is becoming the one in use", async () => {
  const to = lines(() => {});
  to.step("copying", 8);
  to.check();
  to.stop();
  expect(() => to.check()).toThrow(Stopped);
  expect(reasonOf(new Stopped(), "move")).toBe("stopped");
  to.step("switching");
  to.check();
  // Whatever runs outside an operation that is being told speaks to nobody, and is never stopped.
  said().step("copying", 1);
  said().check();
  await speaking(to, async () => expect(said()).toBe(to));
});

it("a move says what it reads, copies and checks, in bytes, and then that it switches", async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-said-")));
  homes.push(home);
  const profile = join(home, "profile");
  mkdirSync(profile);
  await initializeStorage(profile, join(home, "source"));
  const vault = Vault.attach(profile)!;
  const body = Buffer.alloc(300_000, 7);
  writeFileSync(join(vault.dataset("boards", "local").derived, "a"), body);
  writeFileSync(join(vault.dataset("sparks", "local").derived, "b"), body);
  const told: Progress[] = [];
  await speaking(
    lines((progress) => told.push(progress)),
    () => moveVerified(vault, profile, join(home, "destination"), {}),
  );
  const steps = told.map(({ step }) => step).filter((step, i, all) => step !== all[i - 1]);
  expect(steps).toEqual(["reading", "copying", "checking", "switching"]);
  const last = (step: string) => told.filter((each) => each.step === step).at(-1)!;
  const { total } = last("copying");
  expect(total).toBeGreaterThanOrEqual(2 * body.length);
  expect(last("copying").done).toBe(total);
  expect(last("reading")).toEqual({ step: "reading", done: total, total });
  // the copy, the vault in use again, and the copy once more: the new header of the copy is a few bytes of it
  expect(last("checking").total).toBe(total! * 3);
  expect(last("checking").done).toBeGreaterThan(total! * 3 - 4096);
  expect(last("switching")).toEqual({ step: "switching" });
}, 120000);
