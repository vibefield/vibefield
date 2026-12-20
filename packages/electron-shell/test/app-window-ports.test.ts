// IN-2 wiring (2026-12-04) — the app's window's ports on the doors the other slices made (main/app-window-ports.ts):
// each call is the door's own method and params on main's connection, each answer read with the door's own schema,
// the installer's door read at each use, and the share board read by each thing's key.
import type { AppInstallRef, AppInstallState } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { appWindowPortsOver, markTargetOf, shareBoardOf } from "../src/main/app-window-ports";
import type { InstalledApps } from "../src/main/installed-apps";

const APP = { kind: "app", artifactId: "01JF3Q8Z5X7Y9V2K4M6N8P0R2T" } as const;
const PAGE = {
  kind: "page",
  appId: "7d3f1a9c2b4e6d8f0a1c3e5b7d9f2a4c6e8b0d2f4a6c8e1b3d5f7a9c2e4b6d8f",
} as const;
const LINK = "https://mac-mini.tail-sample.ts.net/s/k7pq2xzabcdefghijklmnopqrs/";

function harness(answers: Record<string, unknown>) {
  const asked: { method: string; params: unknown }[] = [];
  const ask = async (method: string, params: unknown): Promise<unknown> => {
    asked.push({ method, params });
    if (!(method in answers)) throw { code: "METHOD_NOT_FOUND" };
    return answers[method];
  };
  return { asked, ask };
}

function installed(state: AppInstallState): InstalledApps & { calls: string[] } {
  const calls: string[] = [];
  const door: InstalledApps & { calls: string[] } = {
    calls,
    state: (ref: AppInstallRef) => {
      calls.push(`state ${ref.target.kind}`);
      return state;
    },
    installApp: async () => {
      calls.push("install");
      return { ok: true, state: { state: "installed", name: "Site" } };
    },
    removeApp: async () => {
      calls.push("remove");
      return { ok: false, refusal: "not-installed", state: { state: "available" } };
    },
    openInstalled: async () => {
      calls.push("openInstalled");
      return true;
    },
    appChanged: async () => {},
    appRemoved: async () => {},
    onChanged: () => () => {},
    holdsRecordOf: () => false,
    forWindowOf: () => door,
    uninstallAll: async () => null,
    dispose: () => {},
  };
  return door;
}

describe("IN-2 wiring — the window's ports", () => {
  it("asks Share's three doors with the target and its desktop, and keeps what the card draws", async () => {
    const { asked, ask } = harness({
      "artifact.share.state": { target: APP, state: "off", device: "studio" },
      "artifact.share.open": { target: APP, state: "on", link: LINK, code: LINK, since: 1 },
      "artifact.share.close": { target: APP, state: "stopped" },
    });
    const ports = appWindowPortsOver({ ask, installed: () => installed({ state: "available" }) });
    expect(await ports.shareState(APP, "studio")).toEqual({ state: "off" });
    expect(await ports.shareOpen(APP, "studio")).toEqual({ state: "on", link: LINK, code: LINK });
    expect(await ports.shareClose(APP, "studio")).toEqual({ state: "stopped" });
    expect(asked).toEqual([
      { method: "artifact.share.state", params: { target: APP, device: "studio" } },
      { method: "artifact.share.open", params: { target: APP, device: "studio" } },
      { method: "artifact.share.close", params: { target: APP, device: "studio" } },
    ]);
  });

  it("reads a published app's versions and shows or drops one by its number", async () => {
    const version = {
      version: 2,
      digest: "a".repeat(64),
      files: 3,
      bytes: 120,
      publishedAt: 5,
      by: "agent",
    };
    const { asked, ask } = harness({
      "artifact.versions": {
        artifactId: APP.artifactId,
        current: 2,
        versions: [version, { bad: 1 }],
      },
      "artifact.version.show": { artifactId: APP.artifactId, status: "serving" },
      "artifact.version.drop": { dropped: true },
    });
    const ports = appWindowPortsOver({ ask, installed: () => installed({ state: "available" }) });
    expect(await ports.versions(APP.artifactId, "studio")).toEqual({
      current: 2,
      versions: [version],
    });
    await ports.versionShow(APP.artifactId, 1);
    expect(await ports.versionDrop(APP.artifactId, 1)).toBe(true);
    expect(asked.map((each) => [each.method, each.params])).toEqual([
      ["artifact.versions", { artifactId: APP.artifactId, device: "studio" }],
      ["artifact.version.show", { artifactId: APP.artifactId, version: 1 }],
      ["artifact.version.drop", { artifactId: APP.artifactId, version: 1 }],
    ]);
  });

  it("stars and records an open by target, a page naming its desktop's copy", async () => {
    const { asked, ask } = harness({ "artifact.mark": { target: APP, kept: true } });
    const ports = appWindowPortsOver({ ask, installed: () => installed({ state: "available" }) });
    await ports.favorite(APP, "studio", true);
    await ports.favorite(PAGE, "mac-mini", false);
    await ports.opened(PAGE, "mac-mini");
    expect(asked).toEqual([
      { method: "artifact.mark", params: { target: APP, kept: true } },
      { method: "artifact.mark", params: { target: { ...PAGE, device: "mac-mini" }, kept: false } },
      {
        method: "artifact.mark",
        params: { target: { ...PAGE, device: "mac-mini" }, opened: true },
      },
    ]);
    expect(markTargetOf(APP, "studio")).toEqual(APP);
  });

  it("asks the installer's door of the moment, read at each use", async () => {
    let door = installed({ state: "unavailable", reason: "build" });
    const ports = appWindowPortsOver({ ask: async () => ({}), installed: () => door });
    const ref = { target: APP, title: "Site" };
    expect(ports.installState(ref)).toEqual({ state: "unavailable", reason: "build" });
    door = installed({ state: "available" });
    expect(ports.installState(ref)).toEqual({ state: "available" });
    expect(await ports.installApp(ref)).toEqual({
      ok: true,
      state: { state: "installed", name: "Site" },
    });
    expect(await ports.removeApp(ref)).toMatchObject({ ok: false, refusal: "not-installed" });
    expect(await ports.openInstalled(ref)).toBe(true);
    expect(door.calls).toEqual(["state app", "install", "remove", "openInstalled"]);
  });

  // AP-7b (2026-12-04): a page is never installed as an app, so the window never asks the installer about one
  it("answers a page itself, never asking the installer: not offered, refused, never opened in a tile", async () => {
    const door = installed({ state: "available" });
    const ports = appWindowPortsOver({ ask: async () => ({}), installed: () => door });
    const page = { target: PAGE, title: "Trip" };
    expect(ports.installState(page)).toEqual({ state: "unavailable", reason: "page" });
    expect(await ports.installApp(page)).toEqual({
      ok: false,
      refusal: "not-an-app",
      state: { state: "unavailable", reason: "page" },
    });
    expect(await ports.removeApp(page)).toMatchObject({ ok: false, refusal: "not-an-app" });
    expect(await ports.openInstalled(page)).toBe(false);
    expect(door.calls, "the installer is never asked about a page").toEqual([]);
  });

  it("refuses an answer the door's schema cannot read", async () => {
    const { ask } = harness({ "artifact.share.state": { state: 7 } });
    const ports = appWindowPortsOver({ ask, installed: () => installed({ state: "available" }) });
    await expect(ports.shareState(APP, "studio")).rejects.toBeDefined();
    await expect(ports.versions(APP.artifactId, "studio")).rejects.toBeDefined();
  });
});

describe("IN-2 wiring — the share board, by each thing's key", () => {
  it("keys each share as the window keys its thing, and reads no board it cannot read", () => {
    expect(
      shareBoardOf({
        door: { state: "open", shares: 2 },
        shares: [
          { target: APP, state: "on", link: LINK, code: LINK },
          { target: PAGE, state: "opening" },
          { target: { kind: "nothing" }, state: "on" },
        ],
      }),
    ).toEqual([
      { key: `app:${APP.artifactId}`, share: { state: "on", link: LINK, code: LINK } },
      { key: `page:${PAGE.appId}`, share: { state: "opening" } },
    ]);
    expect(shareBoardOf({ shares: [] })).toBeUndefined();
    expect(shareBoardOf(null)).toBeUndefined();
  });
});
