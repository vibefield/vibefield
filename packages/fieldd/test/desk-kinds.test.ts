import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_PLACEABLE_LIVE,
  ESSENTIAL_PACK,
  INK_TOOLS,
  LIVE_PAGE_SCOPES,
  OBJECT_LIMITS,
  type ObjectAgentHalf,
  type PluginRecord,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { type DeskKind, deskKinds } from "../src/objects/kinds";
import { essentialPack } from "./essential-pack";

// OB-3b — the one seam a kind is read through (OB-L2): each enabled plugin's kinds, a guide read from the plugin's own
// folder. A kind with no agent half can be placed and named, and gives no tools. PK-6 (2026-12-16): the built-ins' table
// is gone, and the note, the image, the whiteboard and the mini mat are the Essential pack's, read as the pad is.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const agentHalf = {
  summary: "A mind map.",
  concurrency: "one",
  faces: [{ type: "ref" }],
  guide: "./assets/agent/guide.md",
  tools: [
    {
      name: "outline",
      readOnly: true,
      description: "Read it.",
      input: { type: "object", properties: {} },
    },
  ],
};

const object = (type: string, agent?: unknown) => ({
  type,
  title: type,
  schemaVersion: 3,
  ...(agent !== undefined ? { agent } : {}),
});

/** A plugin's record as fieldd holds it. Where a row says nothing of where the plugin came from, it was installed. */
const record = (
  id: string,
  enabled: boolean,
  objects: unknown[],
  requested: string[] = [],
  granted: string[] = requested,
  source: PluginRecord["source"] = "registry",
) =>
  ({
    id,
    enabled,
    source,
    requestedCapabilities: requested,
    grantedCapabilities: granted,
    contributions: { objects },
  }) as unknown as PluginRecord;

/** Every place a plugin can come from (contracts' PluginSource). */
const SOURCES = ["bundled", "dev-linked", "registry", "sideload"] as const;

/** A plugin of the product as its own manifest declares it, read from its folder and never copied. */
const official = (folder: string) =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../plugins", folder, "vibefield.plugin.json"),
      "utf8",
    ),
  ) as { id: string; capabilities: string[]; contributes: { objects: unknown[] } };

/** The one kind the door's list names under the Simulator's pair (contracts' AGENT_PLACEABLE_LIVE). */
const [PHONE = ""] = AGENT_PLACEABLE_LIVE["ios-simulator"];

// WHAT AN AGENT READ BEFORE PK-6, word for word: the built-ins' table (contracts' `desk-kinds.ts`) and the comment pad's
// own plugin, as each stood on 2026-12-15. The Essential pack's rows must say the same; the image is the print under its
// new name. A guide is the pack's file now, and a file ends its line: the one byte the built-ins' guides gain, as the
// pad's always had.
const LIVE = { type: "ref", id: "live", label: "Live" };
const PICTURE = { type: "image", id: "picture", label: "Picture" };
const WORDS = { type: "text", id: "words", label: "Its words", format: "plain" };
const NO_INPUT = { type: "object", properties: {}, additionalProperties: false };
const textOut = { type: "object", properties: { text: { type: "string" } }, required: ["text"] };

const BEFORE = {
  "desk.note": {
    title: "Note",
    version: 2,
    placeable: true,
    concurrency: "many",
    summary: "A paper note: a few lines written by hand.",
    guide:
      "A note holds a few lines written by hand, and its words can be marked: written in another pen, highlighted, struck through or underlined. `object_open` shows what it says now; `read_text` gives you all of it as plain text, and `read_writing` gives it with its marks. To change some words, `edit_text` them by quoting them exactly; to mark words, `mark_text` them the same way. `write_text` replaces the whole note and its marks, so read it first and write back everything you want to keep. Keep it short: a note is a small square of paper.\n",
    // CF (2026-12-16): a note deals Live and its words, and no Picture: a kind deals the faces it declares
    faces: [LIVE, WORDS],
    tools: [
      {
        name: "read_text",
        readOnly: true,
        description: "Read everything written on this note, as plain text.",
        input: NO_INPUT,
        output: textOut,
      },
      {
        name: "write_text",
        readOnly: false,
        destructive: true,
        description:
          "Replace everything written on this note with this text, unmarked. The user can undo it. Read it first if the words already on it matter; to change some words and keep the rest, use edit_text.",
        input: {
          type: "object",
          properties: { text: { type: "string", maxLength: 20_000 } },
          required: ["text"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { chars: { type: "integer", minimum: 0 } },
          required: ["chars"],
        },
      },
      ...INK_TOOLS,
    ],
  },
  "desk.board": {
    title: "Whiteboard",
    version: 1,
    placeable: true,
    concurrency: "many",
    summary: "A whiteboard the user draws on.",
    guide:
      "A whiteboard holds what the user drew. It has no tools yet: you can place an empty one, and the user can hand you its picture as a file.\n",
    faces: [LIVE, PICTURE],
    tools: [],
  },
  "desk.minimat": {
    title: "Mini mat",
    version: 1,
    placeable: true,
    concurrency: "many",
    summary: "A small mat with a desk of its own inside, for keeping objects together.",
    guide:
      "A mini mat holds other objects on its own small desk, under a name. You can rename it with `rename`. What lies inside stays the user's.\n",
    faces: [LIVE, PICTURE],
    tools: [
      {
        name: "rename",
        readOnly: false,
        description: "Give this mini mat a new name. The user can undo it.",
        input: {
          type: "object",
          properties: { name: { type: "string", maxLength: 200 } },
          required: ["name"],
          additionalProperties: false,
        },
        output: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
      },
    ],
  },
  "vibefield.comment-pad": {
    title: "Comment pad",
    version: 1,
    placeable: true,
    concurrency: "many",
    summary: "A pad of comments, one to a line.",
    guide:
      "A comment pad holds lines of plain text, one comment to a line, and its words can be marked: written in another pen, highlighted, struck through or underlined. `read_text` gives you every line, and `read_writing` gives them with their marks. `add_comment` adds a line at the foot of the pad; add one comment at a time, and keep each to a single line. To change words already there, `edit_text` them by quoting them exactly; to mark words, `mark_text` them the same way. The lines already on the pad are the user's: change or mark them only when the user asks you to.\n",
    faces: [LIVE, WORDS],
    tools: [
      {
        name: "read_text",
        readOnly: true,
        description: "Read every comment on this pad, one to a line.",
        input: NO_INPUT,
        output: textOut,
      },
      {
        name: "add_comment",
        readOnly: false,
        description:
          "Add one comment at the foot of this pad, on a line of its own. The user can undo it.",
        input: {
          type: "object",
          properties: { text: { type: "string", minLength: 1, maxLength: 2000 } },
          required: ["text"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { comments: { type: "integer", minimum: 1 } },
          required: ["comments"],
        },
      },
      ...INK_TOOLS,
    ],
  },
} as const;

/** The Essential pack's kinds as an agent reads them, and its rows as the window reads their faces. */
const essentialKinds = async (): Promise<{
  kinds: readonly DeskKind[];
  faces: (type: string) => ObjectAgentHalf["faces"] | undefined;
}> => {
  const pack = await essentialPack();
  return {
    kinds: deskKinds([pack.record], () => pack.root),
    faces: (type) => pack.record.contributions.objects.find((o) => o.type === type)?.agent?.faces,
  };
};

describe("the Essential pack's kinds, read from its own folder (PK-6)", () => {
  it("tells an agent exactly what it was told of the note, the whiteboard, the mini mat and the comment pad", async () => {
    const { kinds, faces } = await essentialKinds();
    for (const [type, before] of Object.entries(BEFORE)) {
      const kind = kinds.find((k) => k.kind === type);
      const { faces: facesBefore, ...said } = before;
      expect(kind, type).toEqual({ kind: type, ...said });
      expect(faces(type), type).toEqual(facesBefore);
    }
  });

  it("tells it of the print under its new name, Image: handed, never placed, with no tools and the same faces", async () => {
    const { kinds, faces } = await essentialKinds();
    const image = kinds.find((k) => k.kind === "desk.photo");
    expect(image).toMatchObject({
      title: "Image",
      placeable: false,
      concurrency: "many",
      tools: [],
      // the print's manual was 1; its guide now says an image, so the manual moved
      version: 2,
    });
    expect(image?.guide).toMatch(/^An image /);
    expect(`${image?.summary} ${image?.guide}`).not.toMatch(/print/i);
    expect(faces("desk.photo")).toEqual([LIVE, PICTURE]);
  });

  it("reads the pack first, in its manifest's order: the image, the note, the pad, the whiteboard, the mini mat", async () => {
    const pack = await essentialPack();
    const other = record("com.a", true, [object("a.map", agentHalf)]);
    // the registry's snapshot is in id order, where "com.a" stands before the pack; the pack still comes first
    const kinds = deskKinds([other, pack.record], () => undefined);
    expect(kinds.map((k) => k.kind)).toEqual([
      "desk.photo",
      "desk.note",
      "vibefield.comment-pad",
      "desk.board",
      "desk.minimat",
      "a.map",
    ]);
  });

  it("says of no guide of the pack that a plugin wrote it: they are VibeField's own, as the built-ins' were", async () => {
    const { kinds } = await essentialKinds();
    expect(kinds).toHaveLength(5);
    for (const kind of kinds) {
      expect(kind.guide, kind.kind).toBeDefined();
      expect(kind.guideFrom, kind.kind).toBeUndefined();
    }
    // the same row under any other plugin's id is that plugin's words
    const pack = await essentialPack();
    const [mine] = deskKinds(
      [{ ...pack.record, id: "com.copy", title: "A Copy" }],
      () => pack.root,
    );
    expect(mine?.guideFrom).toBe("A Copy");
    expect(pack.record.id).toBe(ESSENTIAL_PACK);
  });
});

describe("the kinds a desk knows (OB-L2)", () => {
  it("reads a kind whose tools are a room's rows as that room's, and never placeable by the desk (R-2)", () => {
    const kinds = deskKinds(
      [
        record("vibefield.browser-pane", true, [
          object("vibefield.browser-pane", {
            summary: "A web page.",
            concurrency: "one",
            faces: [{ type: "ref" }],
            tools: [],
            room: "pages",
          }),
        ]),
      ],
      () => undefined,
    );
    expect(kinds[0]).toMatchObject({ room: "pages", placeable: false, tools: [] });
  });

  it("keeps the bundled browser pane a room's kind and a live page's: an agent opens one with the room's row, never canvas_place (R-2; item 581 overturned 2026-11-24)", () => {
    // the pane as its manifest declares and asks: the door's list names no kind under the browser's pair, so the
    // overturn leaves it unplaceable for both reasons, and canvas_place would open it in the desk's signed-in profile
    const manifest = official("browser-pane");
    expect(AGENT_PLACEABLE_LIVE.browser).toEqual([]);
    for (const source of SOURCES) {
      const [kind] = deskKinds(
        [
          record(
            manifest.id,
            true,
            manifest.contributes.objects,
            manifest.capabilities,
            manifest.capabilities,
            source,
          ),
        ],
        () => undefined,
      );
      expect(kind, source).toMatchObject({
        kind: manifest.id,
        room: "pages",
        livePages: true,
        placeable: false,
      });
    }
  });

  it("reads a row's own no to placing, and its manual's version over its schema's", () => {
    const [handed, placed] = deskKinds(
      [
        record("com.a", true, [
          object("a.handed", { ...agentHalf, placeable: false }),
          object("a.placed", { ...agentHalf, placeable: true, manual: 7 }),
        ]),
      ],
      () => undefined,
    );
    expect(handed).toMatchObject({ placeable: false, version: 3 });
    expect(placed).toMatchObject({ placeable: true, version: 7 });
  });

  it("adds an enabled plugin's kinds, its guide read from the plugin's folder, its version the schema's", () => {
    const root = mkdtempSync(join(tmpdir(), "vf-kinds-"));
    roots.push(root);
    mkdirSync(join(root, "assets", "agent"), { recursive: true });
    writeFileSync(join(root, "assets", "agent", "guide.md"), "Read the outline first.");
    const [map] = deskKinds([record("com.a", true, [object("a.map", agentHalf)])], () => root);
    expect(map).toMatchObject({
      kind: "a.map",
      placeable: true,
      concurrency: "one",
      summary: "A mind map.",
      guide: "Read the outline first.",
      version: 3,
    });
    expect(map?.tools.map((t) => t.name)).toEqual(["outline"]);
  });

  it("gives a kind with no agent half no tools, and an agent no way to place it: no gesture opens a plugin's kind", () => {
    const [plain] = deskKinds([record("com.a", true, [object("a.plain")])], () => undefined);
    expect(plain).toMatchObject({ kind: "a.plain", placeable: false, concurrency: "many" });
    expect(plain?.tools).toEqual([]);
    expect(plain?.guide).toBeUndefined();
  });

  it("names the plugin a guide came from, and reads no more of it than the bound in bytes", () => {
    const root = mkdtempSync(join(tmpdir(), "vf-kinds-"));
    roots.push(root);
    mkdirSync(join(root, "assets", "agent"), { recursive: true });
    writeFileSync(join(root, "assets", "agent", "guide.md"), "é".repeat(OBJECT_LIMITS.GUIDE_BYTES));
    const [map] = deskKinds(
      [{ ...record("com.a", true, [object("a.map", agentHalf)]), title: "Mind Maps" }],
      () => root,
    );
    expect(map?.guideFrom).toBe("Mind Maps");
    expect(Buffer.byteLength(map?.guide ?? "")).toBeLessThanOrEqual(OBJECT_LIMITS.GUIDE_BYTES);
    expect(map?.guide?.endsWith("\uFFFD")).toBe(false);
  });

  it("keeps a kind whose plugin asks a live face's whole pair from an agent, whatever the person granted and wherever the plugin came from (item 581; still the rule for every kind the door's list does not name)", () => {
    for (const pair of Object.values(LIVE_PAGE_SCOPES))
      for (const source of SOURCES) {
        // asked, but revoked by the person's toggle: the request decides, so a re-grant never wakes an agent's object
        const [kind] = deskKinds(
          [record("com.live", true, [object("live.page", agentHalf)], [...pair], [], source)],
          () => undefined,
        );
        expect(kind, `${source}: ${pair.join("+")}`).toMatchObject({
          placeable: false,
          livePages: true,
        });
      }
  });

  it("lets an agent place the bundled iOS Simulator, by what its own manifest declares and asks, whatever the person granted (item 581 overturned, 2026-11-24)", () => {
    // read at the source, never copied from the list: a kind or a pair renamed in one place and not the other turns this red
    const manifest = official("simulator");
    expect(AGENT_PLACEABLE_LIVE["ios-simulator"]).toEqual([manifest.id]);
    for (const granted of [manifest.capabilities, []]) {
      const [phone] = deskKinds(
        [
          record(
            manifest.id,
            true,
            manifest.contributes.objects,
            manifest.capabilities,
            granted,
            "bundled",
          ),
        ],
        () => undefined,
      );
      expect(phone).toMatchObject({ kind: manifest.id, placeable: true, tools: [] });
      expect(phone?.livePages).toBeUndefined();
      expect(phone?.room).toBe("simulator");
      expect(phone?.simulatorControl).toBe(granted.length ? true : undefined);
    }
  });

  it("keeps an iOS Simulator that is not the bundled one the user's to add: a plugin from anywhere else can take the kind's name, never its place on the list", () => {
    const manifest = official("simulator");
    for (const source of SOURCES.filter((from) => from !== "bundled")) {
      const [phone] = deskKinds(
        [
          record(
            manifest.id,
            true,
            manifest.contributes.objects,
            manifest.capabilities,
            manifest.capabilities,
            source,
          ),
        ],
        () => undefined,
      );
      expect(phone, source).toMatchObject({ placeable: false, livePages: true });
    }
  });

  it("reads the door's list kind by kind: a bundled plugin's other kind under the same pair stays the user's to add", () => {
    const pair = [...LIVE_PAGE_SCOPES["ios-simulator"]];
    const [named, other] = deskKinds(
      [
        record(
          PHONE,
          true,
          [object(PHONE, agentHalf), object(`${PHONE}.other`, agentHalf)],
          pair,
          pair,
          "bundled",
        ),
      ],
      () => undefined,
    );
    expect(named).toMatchObject({ kind: PHONE, placeable: true });
    expect(named?.livePages).toBeUndefined();
    expect(other).toMatchObject({ kind: `${PHONE}.other`, placeable: false, livePages: true });
  });

  it("keeps a named kind the user's to add under any pair the list does not name it for", () => {
    const own = LIVE_PAGE_SCOPES["ios-simulator"];
    for (const [source, pair] of Object.entries(LIVE_PAGE_SCOPES)) {
      if (source === "ios-simulator") continue;
      // the other pair alone, and beside its own: a page in the desk's profile or another app's window is still live
      for (const requested of [[...pair], [...own, ...pair]]) {
        const [kind] = deskKinds(
          [record(PHONE, true, [object(PHONE, agentHalf)], requested, requested, "bundled")],
          () => undefined,
        );
        expect(kind, requested.join("+")).toMatchObject({ placeable: false, livePages: true });
      }
    }
  });

  it("lets an agent place a kind whose plugin asks only half a pair: nothing live opens on it (item 581)", () => {
    for (const scope of new Set(Object.values(LIVE_PAGE_SCOPES).flat())) {
      const [kind] = deskKinds(
        [record("com.half", true, [object("half.map", agentHalf)], [scope])],
        () => undefined,
      );
      expect(kind, scope).toMatchObject({ placeable: true });
      expect(kind?.livePages, scope).toBeUndefined();
    }
  });

  it("goes without a guide the plugin no longer ships, and skips a disabled plugin", () => {
    const root = mkdtempSync(join(tmpdir(), "vf-kinds-"));
    roots.push(root);
    const [map] = deskKinds([record("com.a", true, [object("a.map", agentHalf)])], () => root);
    expect(map?.guide).toBeUndefined();
    expect(deskKinds([record("com.b", false, [object("b.map", agentHalf)])], () => root)).toEqual(
      [],
    );
  });

  it("WO-1: reads where a plugin's kind lives — a where-made kind's three facts with the contract's defaults, and none for a kind that lives everywhere, each of the Essential pack's among them", async () => {
    const [pane, phone, plain, said] = deskKinds(
      [
        record("com.a", true, [
          {
            ...object("a.pane", agentHalf),
            lives: "where-made",
            elsewhere: "own",
            travels: ["finish"],
          },
          { ...object("a.phone", agentHalf), lives: "where-made" },
          object("a.map", agentHalf),
          { ...object("a.said", agentHalf), lives: "everywhere" },
        ]),
      ],
      () => undefined,
    );
    expect(pane).toMatchObject({
      kind: "a.pane",
      lives: "where-made",
      elsewhere: "own",
      travels: ["finish"],
    });
    // absent, another desktop draws the kit's placeholder, and only the object's place and size travel
    expect(phone).toMatchObject({
      kind: "a.phone",
      lives: "where-made",
      elsewhere: "placeholder",
      travels: [],
    });
    // where it lives changes nothing an agent is told it may do: it places one of its own, which lives on its desktop
    expect([pane?.placeable, phone?.placeable]).toEqual([true, true]);
    for (const kind of [plain, said, ...(await essentialKinds()).kinds])
      for (const fact of ["lives", "elsewhere", "travels"])
        expect(Object.hasOwn(kind ?? {}, fact), `${kind?.kind} ${fact}`).toBe(false);
  });
});
