import { EventEmitter } from "node:events";
import { PUBLIC_SHARE } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { MeshClient, type ServeSpec } from "../src/mesh-client";
import type { NativeLink } from "../src/native-link";

const app = "01HZAR5GXS76F6E34V42ANR0N8";
const published: ServeSpec = {
  serveId: "artifact-" + app + "-aaaaaaaaaaaaaaaa",
  name: "artifact:" + app,
  target: {
    kind: "dir",
    path: "/vault/path/" + app + "/" + "a".repeat(64),
    staticIndexSha256: "d".repeat(64),
  },
};
const live: ServeSpec = {
  serveId: "artifact-01HZAR5GXS76F6E34V42ANR0N9-bbbbbbbbbbbbbbbb",
  name: "artifact:live",
  target: { kind: "dir", path: "/projects/app" },
};
const made: ServeSpec = {
  serveId: "artifact-made-example",
  name: "made",
  target: { kind: "dir", path: "/vault/capture" },
};
const routes = (char: string) => [
  { prefix: PUBLIC_SHARE.PATH_PREFIX + char.repeat(26), dir: "/published/" + char },
];
const door: ServeSpec = {
  serveId: PUBLIC_SHARE.SERVE_ID,
  name: PUBLIC_SHARE.SERVE_NAME,
  target: { kind: "public" },
  publicRoutes: routes("a"),
};

class Floor extends EventEmitter {
  rows = new Map<string, ServeSpec>();
  failRemove = false;
  failUpdate = false;
  adding?: () => Promise<void>;
  updated: string | undefined;
  legacy = false;
  async request(method: string, wire: ServeSpec | { vaultV1: ServeSpec }) {
    if ("vaultV1" in wire) {
      expect(Object.keys(wire)).toEqual(["vaultV1"]);
      expect(wire.vaultV1.vaultLease).toBeTruthy();
      if (this.legacy) throw new Error("name or serveId required");
    }
    const spec = "vaultV1" in wire ? wire.vaultV1 : wire;
    const id = spec.serveId!;
    switch (method) {
      case "native.mesh.serve.list":
        return { serves: [...this.rows.values()] };
      case "native.mesh.serve.add":
        this.rows.set(id, spec);
        await this.adding?.();
        return { url: "https://mock.ts.net:1234" };
      case "native.mesh.serve.remove":
        if (this.failRemove) throw new Error("failed removal");
        return { removed: this.rows.delete(id) };
      case "native.mesh.serve.update":
        this.updated = spec.vaultLease;
        if (this.failUpdate) throw new Error("failed update");
        this.rows.set(id, { ...this.rows.get(id)!, ...spec });
        return {};
      default:
        throw new Error("unexpected request");
    }
  }
  async subscribe() {
    return { snapshot: { serves: [] } };
  }
}
function setup() {
  const floor = new Floor();
  const control = { attached: true, authorized: true };
  let sequence = 0;
  const mesh = new MeshClient(
    floor as unknown as NativeLink,
    () => {
      if (!control.attached) throw new Error("missing vault");
    },
    (spec) => ({
      ...spec,
      vaultLease: "v1.1234." + "a".repeat(64) + "." + (++sequence).toString().padStart(64, "0"),
    }),
  );
  mesh.setVaultPolicy(() => control.authorized);
  return { mesh, floor, control };
}

describe("Managed native routes", () => {
  it("cannot install or update a managed route on a pre-lease native companion", async () => {
    const { mesh, floor } = setup();
    floor.legacy = true;
    await mesh.setServes([published, live]);
    expect([...floor.rows.keys()]).toEqual([live.serveId]);
    floor.legacy = false;
    await mesh.setServes([door]);
    const token = floor.rows.get(PUBLIC_SHARE.SERVE_ID)!.vaultLease!;
    floor.legacy = true;
    await expect(mesh.updatePublicRoutes(PUBLIC_SHARE.SERVE_ID, routes("b"))).rejects.toThrow(
      "required",
    );
    expect(mesh.authorizesVaultLease(token)).toBe(false);
  });
  it("expires the predecessor before adoption without disturbing an independent live folder", async () => {
    const { mesh, floor } = setup();
    const legacy: ServeSpec = {
      serveId: "artifact-legacy",
      name: "legacy",
      target: {
        kind: "dir",
        path: "G:\\profile\\artifacts\\published\\" + app + "\\" + "b".repeat(64),
      },
    };
    for (const spec of [published, legacy, door, made, live]) floor.rows.set(spec.serveId!, spec);
    await mesh.prepareVaultRoutes();
    expect([...floor.rows.keys()]).toEqual([live.serveId]);
    await mesh.setServes([live, published]);
    const token = floor.rows.get(published.serveId!)!.vaultLease!;
    expect(mesh.authorizesVaultLease(token)).toBe(true);
    expect(floor.rows.get(live.serveId!)).not.toHaveProperty("vaultLease");
    expect(mesh.serves().every((s) => !s.vaultLease)).toBe(true);
    const removed = mesh.setServes([live]);
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    await removed;
    expect([...floor.rows.keys()]).toEqual([live.serveId]);
  });
  it("does not revive old tokens when the same login returns", async () => {
    const { mesh, floor } = setup();
    await mesh.setServes([published, door]);
    const id = published.serveId!;
    const token = floor.rows.get(id)!.vaultLease!;
    expect(mesh.authorizesVaultLease(token)).toBe(true);
    mesh.invalidateVaultLeases();
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    await mesh.setServes([published, door]);
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    expect(mesh.authorizesVaultLease(floor.rows.get(id)!.vaultLease!)).toBe(true);
  });
  it("invalidates the entire old table immediately and revokes an unacknowledged update", async () => {
    const { mesh, floor } = setup();
    await mesh.setServes([door]);
    const id = PUBLIC_SHARE.SERVE_ID;
    const first = floor.rows.get(id)!.vaultLease!;
    expect(mesh.authorizesVaultLease(first)).toBe(true);
    const next = mesh.updatePublicRoutes(id, routes("b"));
    expect(mesh.authorizesVaultLease(first)).toBe(false);
    await next;
    const second = floor.updated!;
    expect(mesh.authorizesVaultLease(second)).toBe(true);
    floor.failUpdate = true;
    await expect(mesh.updatePublicRoutes(id, routes("c"))).rejects.toThrow("failed update");
    expect(mesh.authorizesVaultLease(second)).toBe(false);
    expect(mesh.authorizesVaultLease(floor.updated!)).toBe(false);
  });
  it("revokes on a changed reference and latches attachment loss", async () => {
    const { mesh, floor, control } = setup();
    await mesh.setServes([published, made]);
    const token = floor.rows.get(published.serveId!)!.vaultLease!;
    const captured = floor.rows.get(made.serveId!)!.vaultLease!;
    expect(mesh.authorizesVaultLease(token)).toBe(true);
    control.authorized = false;
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    control.authorized = true;
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    control.attached = false;
    expect(mesh.authorizesVaultLease(captured)).toBe(false);
    control.attached = true;
    await mesh.setServes([published, made, live]);
    expect([...floor.rows.keys()]).toEqual([live.serveId]);
  });
  it("cannot resurrect a late acknowledgment after suspension", async () => {
    const { mesh, floor } = setup();
    let release!: () => void;
    let begun!: () => void;
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    floor.adding = () =>
      new Promise<void>((resolve) => {
        release = resolve;
        begun();
      });
    const adding = mesh.setServes([published]);
    await started;
    const token = floor.rows.get(published.serveId!)!.vaultLease!;
    const stopped = mesh.suspendVaultRoutes();
    expect(mesh.authorizesVaultLease(token)).toBe(false);
    release();
    await Promise.all([adding, stopped]);
    expect(floor.rows.size).toBe(0);
  });
  it("does not report a successful sweep on refusal and retries", async () => {
    const { mesh, floor } = setup();
    floor.rows.set(PUBLIC_SHARE.SERVE_ID, door);
    floor.failRemove = true;
    await expect(mesh.prepareVaultRoutes()).rejects.toThrow("Unconfirmed");
    floor.failRemove = false;
    await mesh.prepareVaultRoutes();
    expect(floor.rows.size).toBe(0);
  });
});
