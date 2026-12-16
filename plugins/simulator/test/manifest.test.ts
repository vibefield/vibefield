import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LiveSurfaceIosSimulatorBindingV1, validatePluginManifest } from "@vibefield/contracts";
import { canonicalJson } from "@vibefield/plugin-build";
import { DESK_OBJECT, isObjectKind } from "@vibefield/plugin-sdk/desk";
import { activateWithMockHost } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL,
  DEFAULT_PHONE,
  MM,
  NEW_FINISH,
  PHONE_SIZE,
  PROP,
  SIMULATOR_BINDING_EXPORT,
  SIMULATOR_KIND,
  SIMULATOR_TYPE,
  simulatorManifest,
  simulatorRenderer,
  UNBOUND,
} from "../src";
import * as rendererModule from "../src/renderer";

// The phone's contract in miniature (PT-S1): its manifest V1-validates and is committed as its own canonical emission; its one
// OBJECT row names an export of the renderer module whose kind the host will take — a desk kind whose registry name IS the
// row's type; it lies on the desk by the SDK's key and goes into no mini mat yet; its size is the default model's body at the
// desk's one scale and it is never resized nor turned (no angle prop); its props are model, finish and binding — each named
// once (ids.ts), the binding's default UNBOUND; it hangs on a shelf, with its pack; it asks for surface.attach and
// surface.simulator (PT-S2; item 569 — a bound device's own display, the gate's pair, never another app's window); and its
// activation binds nothing (the kind is a static
// export).
describe("vibefield.simulator", () => {
  const row = simulatorManifest.contributes?.objects?.[0];

  it("declares one object and no widget, bound by name to the renderer module's export — a desk kind named by its type", () => {
    expect(simulatorManifest.contributes?.objects).toHaveLength(1);
    expect(simulatorManifest.id).toBe("vibefield.simulator");
    expect(row?.type).toBe(SIMULATOR_TYPE);
    expect(SIMULATOR_KIND).toBe(SIMULATOR_TYPE);
    expect(row?.binding.kind).toBe(SIMULATOR_BINDING_EXPORT);
    // the host reads a row's kind off the module's NAMESPACE by its binding name (spec §12.8)
    const exported = (rendererModule as unknown as Record<string, { kind?: unknown }>)[
      row?.binding.kind ?? ""
    ];
    const kind = exported?.kind;
    expect(isObjectKind(kind)).toBe(true);
    expect(isObjectKind(kind) ? kind.name : undefined).toBe(row?.type);
  });

  it("item 572: names its object iOS Simulator on its row and on the pegboard, and says the listing's words", () => {
    expect(simulatorManifest.title).toBe("iOS Simulator");
    expect(row?.title).toBe("iOS Simulator");
    expect(row?.tray?.label).toBe("iOS Simulator");
    expect(simulatorManifest.description).toBe(
      "Run iPhones from Xcode on your desk: choose a model and an iOS version, then tap and type into them. No account needed.",
    );
    expect(row?.description).toBe(
      "An iPhone from Xcode that you tap and type into. Pick the model and iOS version.",
    );
    expect(row?.agent?.says).toBe(
      "Your agents can open a phone of their own, tap, swipe, type and take screenshots.",
    );
  });

  it("is a pack of this one object, so its mat takes one column and places nothing (MK-S2)", () => {
    expect(simulatorManifest.picture).toEqual({ columns: 1 });
    expect(simulatorManifest.contributes?.objects).toHaveLength(1);
  });

  it("asks for no account, and says so last in its own description; the object's row does not (decided 2026-11-19)", () => {
    expect(simulatorManifest.description).toMatch(/ No account needed\.$/);
    expect(row?.description).not.toContain("account");
  });

  it("lies on the desk by the SDK's key — and goes into no mini mat yet (it has no chip)", () => {
    expect(row?.provides).toEqual([SIMULATOR_TYPE, DESK_OBJECT]);
  });

  it("keeps its model, its finish and its binding — named once, never an angle (a phone is never turned) nor a UDID", () => {
    expect(Object.keys(row?.props ?? {}).sort()).toEqual(
      [PROP.binding, PROP.finish, PROP.model].sort(),
    );
    expect(Object.keys(row?.props ?? {})).not.toContain("angle");
    const m = row?.props[PROP.model];
    expect(m?.kind === "string" ? m.default : undefined).toBe(DEFAULT_MODEL);
    // PK-4 (2026-12-16): a new phone is made silver — one of the default model's own finishes, though not its first (the
    // finish a phone of another model, or one whose finish is not its model's, is drawn in: law.ts `finishOf`)
    const f = row?.props[PROP.finish];
    expect(f?.kind === "string" ? f.default : undefined).toBe(NEW_FINISH);
    expect(NEW_FINISH).toBe("silver-17p");
    expect(DEFAULT_PHONE.finishes).toContain(NEW_FINISH);
    expect(DEFAULT_PHONE.finishes[0]).toBe("cosmic-orange");
    const b = row?.props[PROP.binding];
    expect(b?.kind).toBe("json");
    expect(b?.kind === "json" ? b.default : undefined).toEqual(UNBOUND);
    // the default is unbound: the contract refuses it as a device (a fresh phone opens no face)
    expect(LiveSurfaceIosSimulatorBindingV1.safeParse(UNBOUND).success).toBe(false);
    // its shape is the contract's two ids — and nothing names a UDID
    expect(b?.kind === "json" ? b.inner : undefined).toEqual({
      kind: "object",
      fields: { deviceType: { kind: "string" }, runtime: { kind: "string" } },
    });
    expect(JSON.stringify(row?.props)).not.toMatch(/udid/i);
  });

  it("is the default model's body in size at the desk's one scale — never resized: a phone is its model's size", () => {
    expect(row?.size).toEqual(PHONE_SIZE);
    expect(PHONE_SIZE.w).toBeCloseTo(DEFAULT_PHONE.body.mm[0] * MM, 2);
    expect(PHONE_SIZE.h).toBeCloseTo(DEFAULT_PHONE.body.mm[1] * MM, 2);
    expect(row?.minSize).toBeUndefined();
    expect(row?.interaction).toEqual({
      selectable: true,
      movable: true,
      resizable: false,
      snap: "both",
    });
  });

  it("hangs on the pegboard on a SHELF, at its own aspect, drawn with its desk state — and names no group: it hangs with its pack (MK-S1)", () => {
    const tray = row?.tray;
    expect(tray?.category).toBeUndefined();
    expect(tray?.label).toBe("iOS Simulator");
    expect(tray?.hang.accessory).toBe("shelf");
    expect((tray?.hang.w ?? 0) / PHONE_SIZE.w).toBeCloseTo((tray?.hang.h ?? 0) / PHONE_SIZE.h, 3);
    // its specimen is a new phone, bound to nothing, drawn by its own pass WITH its desk state (PK-4, 2026-12-16): the
    // words' raster its DOM half lends draws the logo on its screen, as on a phone on the desk (test/kind.test.ts)
    expect(tray?.props).toBeUndefined();
    expect(tray?.take).toBeUndefined();
    expect(tray?.local).toBe(true);
  });

  it("asks for surface.attach and surface.simulator (item 569 — its own power, never another app's window): a bound device's own display, and no page", () => {
    expect(simulatorManifest.capabilities).toEqual(["surface.attach", "surface.simulator"]);
    expect(simulatorManifest.capabilities).not.toContain("surface.browser");
    expect(simulatorManifest.capabilities).not.toContain("surface.capture");
  });

  it("activates as any plugin does, binding no command, surface or behavior — its kind is its export", async () => {
    const session = await activateWithMockHost(simulatorRenderer, {
      id: simulatorManifest.id,
      version: simulatorManifest.version,
    });
    expect([...session.commands.keys()]).toEqual([]);
    expect([...session.surfaces.keys()]).toEqual([]);
    await session.close();
  });

  it("runs only on a Mac: its engines name darwin alone, so fieldd refuses it on any other platform (item 565)", () => {
    expect(simulatorManifest.engines.platforms).toEqual(["darwin"]);
  });

  it("WO-5: lives where it is made, drawing its own covered body elsewhere; its model and finish travel, its binding stays — and the law holds it to declared props", () => {
    expect(row?.lives).toBe("where-made");
    expect(row?.elsewhere).toBe("own");
    expect(row?.travels).toEqual([PROP.model, PROP.finish]);
    // what stays on its Mac: its binding alone
    expect(
      Object.keys(row?.props ?? {}).filter((name) => !(row?.travels ?? []).includes(name)),
    ).toEqual([PROP.binding]);
    if (row === undefined) throw new Error("row");
    const good = validatePluginManifest(simulatorManifest);
    expect(good.ok, good.ok ? "" : good.issues.join(" · ")).toBe(true);
    // the manifests' law: `travels` names only declared props
    const bad = validatePluginManifest({
      ...simulatorManifest,
      contributes: { objects: [{ ...row, travels: [...(row.travels ?? []), "udid"] }] },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues.join(" · ")).toMatch(/travels/);
  });

  it("CF: its card is printed on cosmic, and it deals Live alone", () => {
    expect(row?.card).toEqual({ stock: "cosmic" });
    expect(row?.agent?.faces).toEqual([{ type: "ref", id: "live", label: "Live" }]);
  });

  it("keeps the committed manifest byte-identical to its validated canonical emission", () => {
    const result = validatePluginManifest(simulatorManifest);
    if (!result.ok) throw new Error(result.issues.join(" · "));
    const artifact = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "vibefield.plugin.json"),
      "utf8",
    );
    expect(artifact).toBe(canonicalJson(result.manifest));
  });
});
