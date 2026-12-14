// IN-3 (2026-12-04) — an installed copy follows the thing it stands for, main's half: fieldd tells a moved title
// (`shell.apps.retitled`) or this desktop's own removal (`shell.apps.gone`), the shell provider re-reads each through
// the contract, and `toldByFieldd` carries it to Install as App's door: a rename, or the Trash, never a delete, logged
// with the bundle id and never the title. Over the real app writer on the stand-ins of installed-apps-fakes.ts (a
// Trash that is a folder of the test's own; nothing runs codesign) and a host that only counts its quits.
import { readdirSync } from "node:fs";
import { type AppInstallRef, appInstallKey } from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it } from "vitest";
import type { AppShim, InstalledAppHost } from "../src/main/installed-apps/host";
import {
  composeInstalledApps,
  type InstalledApps,
  toldByFieldd,
  unavailableInstalledApps,
} from "../src/main/installed-apps/index";
import { AppWriter } from "../src/main/installed-apps/writer";
import { appRefOf, fakeSigner, type Rig, refOf, rig } from "./installed-apps-fakes";

let rigs: Rig[] = [];
let doors: InstalledApps[] = [];
afterEach(() => {
  for (const door of doors) door.dispose();
  for (const r of rigs) r.cleanup();
  rigs = [];
  doors = [];
});

interface Line {
  event: string;
  fields: Record<string, unknown> | undefined;
}

function recordingLogger(lines: Line[]): Logger {
  const log = (event: string, _message: string, fields?: unknown) =>
    void lines.push({ event, fields: fields as Record<string, unknown> | undefined });
  const logger = {
    trace: log,
    debug: log,
    info: log,
    warn: log,
    error: log,
    fatal: log,
    child: () => logger,
  };
  return logger as unknown as Logger;
}

async function setup() {
  const r = rig();
  rigs.push(r);
  const lines: Line[] = [];
  const writer = new AppWriter({
    folder: r.folder,
    recordFile: r.recordFile,
    host: r.host,
    signer: fakeSigner(),
    trash: (path) => r.trash(path),
    about: "a",
    logger: recordingLogger(lines),
  });
  await writer.load();
  const quits: string[] = [];
  const host = {
    start: () => undefined,
    stop: () => undefined,
    quit: (key: string) => void quits.push(key),
    open: async () => false,
    running: () => false,
  } as unknown as InstalledAppHost<AppShim>;
  const door = composeInstalledApps({
    writer,
    host,
    staysOpen: { installedAre: async () => undefined },
    setTimer: () => () => undefined,
  });
  doors.push(door);
  return { r, writer, door, quits, lines, told: toldByFieldd(() => door) };
}

describe("IN-3 — fieldd's two facts reach Install as App's door", () => {
  it("a removal puts the installed copy in the Trash, quits it first, and logs its bundle id, never its title", async () => {
    const s = await setup();
    const ref: AppInstallRef = appRefOf("Secret Ledger");
    expect((await s.door.installApp(ref)).ok).toBe(true);
    const record = s.writer.record(appInstallKey(ref.target));
    if (record === undefined) throw new Error("not installed");
    expect(await s.told.gone({ target: ref.target })).toEqual({ heard: true });
    expect(s.r.trashed).toEqual([record.path]);
    expect(readdirSync(s.r.trashDir)).toEqual(["1-Secret Ledger.app"]);
    expect(s.quits).toEqual([appInstallKey(ref.target)]);
    expect(s.writer.record(appInstallKey(ref.target))).toBeUndefined();
    const removed = s.lines.filter((line) => line.event === "desktop.apps.removed");
    expect(removed).toEqual([
      { event: "desktop.apps.removed", fields: { bundleId: record.bundleId, why: "app-gone" } },
    ]);
    expect(JSON.stringify(s.lines)).not.toContain("Secret Ledger");
  });

  it("a removal of a thing never installed here moves nothing", async () => {
    const s = await setup();
    await s.door.installApp(refOf("Trip Planner"));
    expect(await s.told.gone({ target: appRefOf("Other").target })).toEqual({ heard: true });
    expect(s.r.trashed).toEqual([]);
    expect(s.quits).toEqual([]);
  });

  it("a retitle renames the installed copy, and the same title moves nothing", async () => {
    const s = await setup();
    const ref = refOf("Trip Planner");
    await s.door.installApp(ref);
    expect(await s.told.retitled({ target: ref.target, title: "Trip Planner" })).toEqual({
      heard: true,
    });
    expect(s.lines.some((line) => line.event === "desktop.apps.rewritten")).toBe(false);
    expect(readdirSync(s.r.folder)).toEqual(["Trip Planner.app"]);
    expect(await s.told.retitled({ target: ref.target, title: "Road Trip" })).toEqual({
      heard: true,
    });
    expect(readdirSync(s.r.folder)).toEqual(["Road Trip.app"]);
    expect(s.writer.record(appInstallKey(ref.target))?.title).toBe("Road Trip");
    expect(s.r.trashed, "a rename trashes nothing of the person's").toEqual([]);
  });

  it("a door with no installer (a harness) hears both and does nothing", async () => {
    const told = toldByFieldd(() => unavailableInstalledApps("build"));
    expect(await told.retitled({ target: refOf("x").target, title: "y" })).toEqual({
      heard: true,
    });
    expect(await told.gone({ target: refOf("x").target })).toEqual({ heard: true });
  });
});
