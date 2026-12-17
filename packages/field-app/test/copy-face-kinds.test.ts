/**
 * OB-D2 — the faces a card of a desk object carries, from the kind's agent half: its pack's declaration, in
 * the kind's order, and no others (CF, 2026-12-16). No agent half, Picture only and no Live; no name from fieldd, no Live,
 * and the card is still dealt: a note as its words, anything else with its Picture in its Live's place. `text` is read at
 * the press unless it is over budget; `file` always waits for the play; a face that cannot be produced then says `gone`
 * (null). And what the card is made of: its kind, its stock and its preview (`cardObjectOf`).
 */
import { OBJECT_LIMITS, type ObjectRef } from "@vibefield/contracts";
import { essentialManifest } from "@vibefield/plugin-essential";
import type { AgentHalf, CardDrawing, HandMetrics } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { agentHalfOf } from "../src/field/desk/agent/agent-half";
import {
  type CopiedObject,
  cardObjectOf,
  drawingOf,
  kindFacesOf,
} from "../src/field/desk/copy/copy-face";
import type { FileFace, ImageFace, RefFace, TextFace } from "../src/frame/cards/cards-model";
import { pictureFaceOf } from "../src/frame/cards/cards-model";
import { typeDefinition } from "../src/plugin-host/build-widget";
import { bothKinds } from "./desk-kinds-bundled";

const REF = "vf:obj/7hk2qx4m" as ObjectRef;
const PICTURE: ImageFace = pictureFaceOf({
  width: 40,
  height: 20,
  src: "blob:pic",
  bytes: new Blob([]),
});
const words = (title: string) => ({ type: "t", title, state: null, label: title });

const NOTE_ROW = essentialManifest.contributes?.objects?.find((row) => row.type === "desk.note");
const NOTE_HALF: AgentHalf = {
  summary: () => ({}),
  faces: { words: (api) => String(api.props()["text"] ?? "") },
};
const NOTE: CopiedObject = {
  type: "desk.note",
  words: words("Note"),
  props: { text: "Ship it by Friday. Then the covers." },
  key: "k1",
  agent: { faces: NOTE_ROW?.agent?.faces ?? [], half: NOTE_HALF },
  card: { stock: "note", tools: 5 },
  corner: 0.06,
};
/** A plugin's kind that declares Live and its words, as the comment pad does. */
const PAD: CopiedObject = {
  type: "x.pad",
  words: words("Comment pad"),
  props: { text: "a comment" },
  key: "k2",
  agent: { faces: NOTE.agent?.faces ?? [], half: NOTE_HALF },
  card: { stock: "ivory", tools: 5 },
  corner: 0.02,
};
/** A kind that declares its own Picture, as the print does. */
const PRINT: CopiedObject = {
  type: "x.print",
  words: words("Print"),
  props: {},
  key: "k3",
  agent: {
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "image", id: "picture", label: "Picture" },
    ],
    half: { summary: () => ({}) },
  },
};
/** A kind that declares Live alone, as the browser and the iOS Simulator do. */
const PAGE: CopiedObject = {
  type: "x.page",
  words: words("Browser"),
  props: {},
  key: "k4",
  agent: { faces: [{ type: "ref", label: "Live" }], half: { summary: () => ({}) } },
  card: { stock: "low-iron", tools: 29 },
  corner: 0.015,
};
const inputs = (over: Partial<Parameters<typeof kindFacesOf>[0]> = {}) => ({
  objects: [NOTE] as readonly CopiedObject[],
  picture: PICTURE as ImageFace | null,
  refs: [REF] as readonly ObjectRef[],
  title: "Ship it by Friday.",
  readNow: (object: CopiedObject) => object.props as Readonly<Record<string, unknown>> | null,
  ...over,
});

describe("kindFacesOf: a card's faces, from the kind's agent half", () => {
  it("offers a note Live and its words, in the kind's order, and no Picture: its Live's still is the capture", () => {
    const faces = kindFacesOf(inputs());
    expect(faces.map((face) => [face.id, face.type, face.label])).toEqual([
      ["live", "ref", "Live"],
      ["words", "text", "Its words"],
    ]);
    const live = faces[0] as RefFace;
    expect(live).toMatchObject({ ref: REF, kindName: "Note", title: "Ship it by Friday." });
    expect(live.still).toEqual({ src: "blob:pic", width: 40, height: 20 });
    expect((faces[1] as TextFace).text).toBe("Ship it by Friday. Then the covers.");
  });

  it("deals a note as its words when fieldd named no ref, honestly: no Live and no Picture", () => {
    expect(kindFacesOf(inputs({ refs: [] })).map((face) => face.type)).toEqual(["text"]);
  });

  it("has no Live without its picture: a ref's still is that same capture", () => {
    expect(kindFacesOf(inputs({ picture: null })).map((face) => face.type)).toEqual(["text"]);
    expect(kindFacesOf(inputs({ objects: [PAGE], picture: null }))).toEqual([]);
  });

  it("gives a kind with no agent half its Picture and nothing else", () => {
    const plain: CopiedObject = {
      type: "x.clock",
      words: words("Clock"),
      props: { text: "words" },
      key: "k",
    };
    const faces = kindFacesOf(inputs({ objects: [plain] }));
    expect(faces.map((face) => face.type)).toEqual(["image"]);
  });

  it("adds no Picture to a kind that declares its faces: it deals those and no others (CF)", () => {
    expect(kindFacesOf(inputs({ objects: [PAD] })).map((face) => face.type)).toEqual([
      "ref",
      "text",
    ]);
    expect(kindFacesOf(inputs({ objects: [PAGE] })).map((face) => face.type)).toEqual(["ref"]);
    expect(kindFacesOf(inputs({ objects: [PRINT] })).map((face) => face.id)).toEqual([
      "live",
      "picture",
    ]);
  });

  it("puts anything else's Picture in its Live's place when fieldd named no ref, and never a second Picture", () => {
    const unnamed = (object: CopiedObject) =>
      kindFacesOf(inputs({ objects: [object], refs: [] })).map((face) => face.type);
    expect(unnamed(PAD)).toEqual(["image", "text"]);
    expect(unnamed(PAGE)).toEqual(["image"]);
    expect(unnamed(PRINT)).toEqual(["image"]);
    // a note with nothing written is no note's words: its Picture stands in too
    expect(unnamed({ ...NOTE, props: { text: "" } })).toEqual(["image"]);
  });

  it("offers several selected as one Live naming every ref, and one Picture", () => {
    const more = "vf:obj/aaaaaaaa" as ObjectRef;
    const faces = kindFacesOf(
      inputs({ objects: [NOTE, NOTE], refs: [REF, more], title: "2 objects" }),
    );
    expect(faces.map((face) => face.type)).toEqual(["ref", "image"]);
    expect(faces[0]).toMatchObject({
      ref: REF,
      more: [more],
      kindName: "2 objects",
      title: "2 objects",
    });
  });

  it("offers no Live for a selection only partly named: a Live speaks for every object or none", () => {
    const faces = kindFacesOf(inputs({ objects: [NOTE, NOTE], refs: [REF], title: "2 objects" }));
    expect(faces.map((face) => face.type)).toEqual(["image"]);
  });

  it("reads a face from the object as its kind declares it, at the press too", () => {
    const faces = kindFacesOf(inputs({ readNow: () => ({ text: "as declared" }) }));
    expect((faces[1] as TextFace).text).toBe("as declared");
    const gone = kindFacesOf(inputs({ readNow: () => null }));
    expect(gone.map((face) => face.type)).toEqual(["ref"]);
  });

  it("leaves out an empty text face, and one whose handler throws", () => {
    const empty: CopiedObject = { ...NOTE, props: { text: "" } };
    expect(kindFacesOf(inputs({ objects: [empty] })).map((face) => face.type)).toEqual(["ref"]);
    const broken: CopiedObject = {
      ...NOTE,
      agent: {
        faces: NOTE.agent?.faces ?? [],
        half: {
          summary: () => ({}),
          faces: {
            words: () => {
              throw new Error("no");
            },
          },
        },
      },
    };
    expect(kindFacesOf(inputs({ objects: [broken] })).map((face) => face.type)).toEqual(["ref"]);
  });

  it("waits for the play with words over the budget, reading them fresh then, and null once it is gone", () => {
    const long = "x".repeat(OBJECT_LIMITS.TOOL_BYTES + 1);
    let now: Readonly<Record<string, unknown>> | null = { text: long };
    const faces = kindFacesOf(
      inputs({ objects: [{ ...NOTE, props: { text: long } }], readNow: () => now }),
    );
    const text = faces[1] as TextFace;
    expect(text.text).toBe("");
    now = { text: "fresh words" };
    expect(text.atPlay?.()).toBe("fresh words");
    now = null;
    expect(text.atPlay?.()).toBeNull();
  });

  it("always waits for the play with a file, named for the object; a link is read at the press", () => {
    const map: CopiedObject = {
      type: "x.map",
      words: words("Mind map"),
      props: { body: "<opml/>", url: "https://a.example/" },
      key: "k",
      agent: {
        faces: [
          { type: "ref", id: "live", label: "Live" },
          { type: "file", id: "opml", label: "OPML", mime: "text/x-opml" },
          { type: "link", id: "address", label: "Address" },
        ],
        half: {
          summary: () => ({}),
          faces: {
            opml: (api) => String(api.props()["body"]),
            address: (api) => String(api.props()["url"]),
          },
        },
      },
    };
    const faces = kindFacesOf(inputs({ objects: [map], title: "Q3 plan" }));
    const file = faces[1] as FileFace;
    expect(file).toMatchObject({ name: "Q3 plan.opml", mime: "text/x-opml", label: "OPML" });
    expect(file.path).toBeUndefined();
    expect(file.atPlay?.()).toBe("<opml/>");
    expect(faces[2]).toMatchObject({ type: "link", url: "https://a.example/", title: "Q3 plan" });
  });
});

describe("cardObjectOf: what a desk object's card is made of (CF, 2026-12-16)", () => {
  it("prints a lone note on its own stock, its words in its hand as the preview", () => {
    expect(cardObjectOf([NOTE])).toEqual({
      kind: "desk.note",
      title: "Note",
      stock: "note",
      preview: { as: "hand", words: "Ship it by Friday. Then the covers." },
      tools: 5,
    });
  });

  it("shows anything else as its still, cut to its own shape as the desk drew it, an empty note's too", () => {
    expect(cardObjectOf([PAGE])).toEqual({
      kind: "x.page",
      title: "Browser",
      stock: "low-iron",
      preview: { as: "still", corner: 0.015 },
      tools: 29,
    });
    expect(cardObjectOf([{ ...NOTE, props: { text: " " } }]).preview).toEqual({
      as: "still",
      corner: 0.06,
    });
  });

  it("prints a kind that names no stock on the house paper, an object with no corner square, with no tools", () => {
    expect(cardObjectOf([PRINT])).toEqual({
      kind: "x.print",
      title: "Print",
      stock: "house",
      preview: { as: "still", corner: 0 },
    });
  });

  const HAND: HandMetrics = { ascent: 0.96, descent: 0.3, advance: () => 0.4 };
  const DRAWING: CardDrawing = {
    marks: [{ as: "words", text: "plan", x: 60, y: 50, size: 9, ink: [[0, 0, 0]] }],
  };
  type Draw = NonNullable<NonNullable<CopiedObject["card"]>["draw"]>;
  const drawnBy = (draw: Draw): CopiedObject => ({ ...PAD, card: { stock: "ivory", draw } });

  it("shows what its kind draws of it, from its props and in the desk's hand, in place of its still", () => {
    const asked: unknown[] = [];
    const object = drawnBy((api, hand) => {
      asked.push(api.props(), hand);
      return DRAWING;
    });
    const drawing = drawingOf(object, { text: "as it is now" }, HAND);
    expect(asked).toEqual([{ text: "as it is now" }, HAND]);
    expect(cardObjectOf([object], drawing).preview).toEqual({ as: "drawn", drawing: DRAWING });
    // a note with words is its words, and several are no one's drawing
    expect(cardObjectOf([NOTE], DRAWING).preview).toMatchObject({ as: "hand" });
    expect(cardObjectOf([object, PAD], DRAWING).preview).toEqual({ as: "still", corner: 0 });
  });

  it("is its still where its kind throws, gives nothing the host can read, or cannot be asked", () => {
    const nothing: readonly Draw[] = [
      () => {
        throw new Error("no");
      },
      () => null,
      () => ({ marks: [] }),
      () => "<svg/>" as never,
      () =>
        ({
          get marks() {
            throw new Error("no");
          },
        }) as never,
    ];
    for (const draw of nothing) expect(drawingOf(drawnBy(draw), {}, HAND)).toBeNull();
    const draws = drawnBy(() => DRAWING);
    expect(drawingOf(draws, null, HAND)).toBeNull();
    expect(drawingOf(draws, {}, undefined)).toBeNull();
    expect(drawingOf(PAD, {}, HAND)).toBeNull();
    const off = { ...draws, words: { ...draws.words, state: "plugin off" as const } };
    expect(drawingOf(off, {}, HAND)).toBeNull();
    expect(cardObjectOf([draws], null).preview).toEqual({ as: "still", corner: 0.02 });
  });

  it("lays several on the mat's stock, their still whole, whatever they are", () => {
    expect(cardObjectOf([NOTE, PAGE])).toEqual({
      kind: "desk",
      title: "Objects",
      stock: "mat",
      preview: { as: "still", corner: 0 },
    });
  });
});

describe('the shipped browser pane\'s card (CF, 2026-12-16; DESIGN.md §8 "A card")', () => {
  it("declares Live alone and carries no agent half, so its Picture is dealt until a page can be handed to an agent", () => {
    bothKinds();
    const type = "vibefield.browser-pane";
    expect(typeDefinition(type)?.agent?.faces).toEqual([{ type: "ref", label: "Live" }]);
    expect(agentHalfOf(type)).toBeUndefined();
    // the simulator's binding carries one, so a phone is dealt Live
    expect(agentHalfOf("vibefield.simulator")).toBeDefined();
  });
});
