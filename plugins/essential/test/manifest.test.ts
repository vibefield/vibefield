// THE ESSENTIAL PACK'S CONTRACT (MK-S1, MK-S2, 2026-12-16): one plugin, always installed, whose manifest's five rows are
// the one declaration of its objects. Each row binds an export of the renderer module by name, as any plugin's does: the
// comment pad a desk kind whose registry name is its type, the engine's four an engine binding for that very type. The
// committed JSON is its validated canonical emission; every guide and sticker a row names is on disk and sound; every
// object says to a person what it is and what their agents can do with it, in DESIGN.md §9's words ("In packs").
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ENGINE_OBJECTS,
  isAlwaysInstalled,
  OBJECT_LIMITS,
  stickerArtProblems,
  validatePluginManifest,
} from "@vibefield/contracts";
import { canonicalJson } from "@vibefield/plugin-build";
import { isEngineBinding, isObjectKind } from "@vibefield/plugin-sdk/desk";
import { activateWithMockHost } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import {
  COMMENT_PAD_TYPE,
  ESSENTIAL_PACK,
  essentialManifest,
  essentialRenderer,
  IMAGE_TYPE,
  MINI_MAT_TYPE,
  NOTE_TYPE,
  WHITEBOARD_TYPE,
} from "../src";
import * as rendererModule from "../src/renderer";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const rows = essentialManifest.contributes?.objects ?? [];
/** The renderer module's namespace, as the host reads it: a row's binding by its name. */
const bindings = rendererModule as unknown as Record<string, unknown>;

/** The folder each object's code, files and tests live in. */
const FOLDER: Readonly<Record<string, string>> = {
  [IMAGE_TYPE]: "image",
  [NOTE_TYPE]: "note",
  [COMMENT_PAD_TYPE]: "comment-pad",
  [WHITEBOARD_TYPE]: "whiteboard",
  [MINI_MAT_TYPE]: "mini-mat",
};

describe("the Essential pack", () => {
  it("is the one pack always installed, and adds five objects in the order a person meets them", () => {
    expect(essentialManifest.id).toBe(ESSENTIAL_PACK);
    expect(essentialManifest.title).toBe("Essential pack");
    expect(isAlwaysInstalled(essentialManifest.id)).toBe(true);
    expect(essentialManifest.contributes?.widgets).toBeUndefined();
    expect(rows.map((row) => [row.type, row.title])).toEqual([
      [IMAGE_TYPE, "Image"],
      [NOTE_TYPE, "Note"],
      [COMMENT_PAD_TYPE, "Comment pad"],
      [WHITEBOARD_TYPE, "Whiteboard"],
      [MINI_MAT_TYPE, "Mini mat"],
    ]);
  });

  it("keeps every object's stored type: the engine's four by the engine's names, the pad by the plugin it once was", () => {
    expect([IMAGE_TYPE, NOTE_TYPE, WHITEBOARD_TYPE, MINI_MAT_TYPE]).toEqual([
      "desk.photo",
      "desk.note",
      "desk.board",
      "desk.minimat",
    ]);
    expect([IMAGE_TYPE, NOTE_TYPE, WHITEBOARD_TYPE, MINI_MAT_TYPE].sort()).toEqual(
      [...ENGINE_OBJECTS].sort(),
    );
    expect(COMMENT_PAD_TYPE).toBe("vibefield.comment-pad");
  });

  it("binds each row to an export of the renderer module: the pad a desk kind named by its type, the rest the engine's", () => {
    for (const row of rows) {
      const binding = bindings[row.binding.kind];
      if (row.type === COMMENT_PAD_TYPE) {
        const kind = (binding as { kind?: unknown } | undefined)?.kind;
        expect(isObjectKind(kind), row.type).toBe(true);
        expect(isObjectKind(kind) ? kind.name : undefined).toBe(row.type);
      } else {
        expect(isEngineBinding(binding), row.type).toBe(true);
        expect(isEngineBinding(binding) ? binding.engine : undefined).toBe(row.type);
      }
    }
  });

  it("exports no binding a row does not name", () => {
    const named = rows.map((row) => row.binding.kind).sort();
    expect(
      Object.keys(bindings)
        .filter((name) => name !== "default")
        .sort(),
    ).toEqual(named);
  });

  it("declares none of an engine object's durable half, which the engine keeps, and hangs none on a hook of its own", () => {
    for (const row of rows.filter((r) => r.type !== COMMENT_PAD_TYPE)) {
      expect(row.props, row.type).toEqual({});
      expect(row.groups, row.type).toEqual({});
      expect(row.tray, row.type).toBeUndefined();
    }
  });

  it("says to a person what each object is, how one comes when it hangs on no hook, and what their agents can do", () => {
    expect(
      rows.map((row) => ({
        title: row.title,
        description: row.description,
        arrives: row.arrives,
        says: row.agent?.says,
      })),
    ).toEqual([
      {
        title: "Image",
        description: "Any picture, laid down like a photo.",
        arrives: "Drop or paste a picture on the desk.",
        says: "Your agents can see the picture.",
      },
      {
        title: "Note",
        description: "A sticky note. Tap it and write.",
        arrives: undefined,
        says: "Your agents can read it, write on it, mark its words and lay new ones.",
      },
      {
        title: "Comment pad",
        description: "Your comments on something, one to a line.",
        arrives: "Select anything on the desk and press Comment.",
        says: "Your agents can read your comments and add their own.",
      },
      {
        title: "Whiteboard",
        description: "Draw on it in four colours, and wipe it clean.",
        arrives: undefined,
        says: "Your agents can see what you drew and lay an empty one. They can't draw on it yet.",
      },
      {
        title: "Mini mat",
        description: "A smaller desk with a name, to keep notes and pads together.",
        arrives: undefined,
        says: "Your agents can lay one and name it. What's inside stays yours.",
      },
    ]);
  });

  it("CF: prints each object's card on its own stock: photo paper, the note's, ivory, photo paper, the mat's", () => {
    expect(rows.map((row) => [row.type, row.card?.stock])).toEqual([
      [IMAGE_TYPE, "photo"],
      [NOTE_TYPE, "note"],
      [COMMENT_PAD_TYPE, "ivory"],
      [WHITEBOARD_TYPE, "photo"],
      [MINI_MAT_TYPE, "mat"],
    ]);
  });

  it("ships every guide and sticker its rows name, each in its object's folder, on disk and sound", () => {
    for (const row of rows) {
      const folder = FOLDER[row.type];
      expect(folder, row.type).toBeDefined();

      const guide = row.agent?.guide ?? "";
      expect(guide, row.type).toBe(`./assets/${folder}/guide.md`);
      const guidePath = join(PKG, guide);
      expect(existsSync(guidePath), guidePath).toBe(true);
      const bytes = statSync(guidePath).size;
      expect(bytes, guidePath).toBeGreaterThan(0);
      expect(bytes, guidePath).toBeLessThanOrEqual(OBJECT_LIMITS.GUIDE_BYTES);

      const art = row.sticker?.art ?? "";
      expect(art, row.type).toBe(`./assets/${folder}/sticker.svg`);
      const artPath = join(PKG, art);
      expect(existsSync(artPath), artPath).toBe(true);
      expect(stickerArtProblems(readFileSync(artPath, "utf8")), artPath).toEqual([]);
    }
  });

  it("activates as any plugin does, binding no command, surface or behavior — its objects are its exports", async () => {
    const session = await activateWithMockHost(essentialRenderer, {
      id: essentialManifest.id,
      version: essentialManifest.version,
    });
    expect([...session.commands.keys()]).toEqual([]);
    expect([...session.surfaces.keys()]).toEqual([]);
    await session.close();
  });

  it("keeps the committed manifest byte-identical to its validated canonical emission", () => {
    const result = validatePluginManifest(essentialManifest);
    if (!result.ok) throw new Error(result.issues.join(" · "));
    const artifact = readFileSync(join(PKG, "vibefield.plugin.json"), "utf8");
    expect(artifact).toBe(canonicalJson(result.manifest));
  });
});
