// @vitest-environment happy-dom
/**
 * Item 578 — DOWNLOAD… (DESIGN.md §8 "The bar grown"): the desk's half. The row is offered for exactly one selected
 * image whose picture this window has met, and only where a save door exists; taking it hands the door the picture's
 * bytes, and says on the line "Saved to ‹folder›" or the one sentence for a picture that could not be saved. A cancelled
 * panel says nothing.
 */
import { type Entity, PrefabId } from "@vibecook/ice";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import { NOTE_TYPE, PHOTO_TYPE } from "@vibecook/ice/desk/objects";
import { IPC_CHANNELS, type PictureSaveResult } from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DOWNLOAD_WORDS,
  downloadable,
  downloadablePicture,
  downloadImage,
} from "../src/field/desk/bar/image-download";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PROPS = Symbol("photo props");

interface Laid {
  readonly type: string;
  readonly blob?: string;
}

/** A desk of doubles: each entity's type and, for an image, the cell its `blob` is kept in. */
function deskOf(laid: readonly Laid[]) {
  const entities = laid.map((_, index) => (index + 1) as Entity);
  const engine = {
    world: {
      get: (entity: Entity, component: unknown) => {
        const one = laid[(entity as number) - 1];
        if (one === undefined) return undefined;
        if (component === PrefabId) return { id: one.type };
        if (component === PROPS && one.type === PHOTO_TYPE)
          return { blob: one.blob ?? "", width: 4, height: 3, angle: 0 };
        return undefined;
      },
    },
    catalog: {
      widget: (type: string) =>
        type === PHOTO_TYPE ? { groups: [{ component: PROPS }] } : { groups: [] },
    },
  };
  return { desk: { engine } as never, entities };
}

/** The desk's pictures as the row reads them: what the window has met, and a read of it. */
function picturesOf() {
  const kept = createMemoryBlobStore();
  const known = new Set<string>();
  return {
    met: (hash: string) => known.has(hash),
    get: kept.get,
    async lay(bytes: Uint8Array<ArrayBuffer>) {
      const hash = await kept.put(bytes, "image/png");
      known.add(hash);
      return hash;
    },
  };
}
afterEach(() => {
  vi.useRealTimers();
});

/** A save door that answers `result` and keeps what it was handed. */
function doorOf(result: PictureSaveResult | Error) {
  const asked: Uint8Array[] = [];
  const host = {
    pictures: {
      save: async (bytes: Uint8Array<ArrayBuffer>): Promise<PictureSaveResult> => {
        asked.push(bytes);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
  return { host, asked };
}

describe("the image the Download row is offered for (item 578)", () => {
  it("is exactly one selected image whose picture the window has met", async () => {
    const pictures = picturesOf();
    const hash = await pictures.lay(PNG);
    const { desk, entities } = deskOf([{ type: PHOTO_TYPE, blob: hash }]);
    expect(downloadablePicture(desk, entities, pictures)).toBe(hash);
  });

  it("is none for two objects, another kind, an image with no picture, or one whose picture has not come", async () => {
    const pictures = picturesOf();
    const hash = await pictures.lay(PNG);
    const two = deskOf([
      { type: PHOTO_TYPE, blob: hash },
      { type: PHOTO_TYPE, blob: hash },
    ]);
    expect(downloadablePicture(two.desk, two.entities, pictures)).toBeNull();
    const note = deskOf([{ type: NOTE_TYPE }]);
    expect(downloadablePicture(note.desk, note.entities, pictures)).toBeNull();
    const empty = deskOf([{ type: PHOTO_TYPE }]);
    expect(downloadablePicture(empty.desk, empty.entities, pictures)).toBeNull();
    const elsewhere = deskOf([{ type: PHOTO_TYPE, blob: "a".repeat(64) }]);
    expect(downloadablePicture(elsewhere.desk, elsewhere.entities, pictures)).toBeNull();
    expect(downloadablePicture(note.desk, [], pictures)).toBeNull();
  });

  it("is offered only where a save door exists", async () => {
    const pictures = picturesOf();
    const hash = await pictures.lay(PNG);
    const { desk, entities } = deskOf([{ type: PHOTO_TYPE, blob: hash }]);
    const { host } = doorOf({ status: "cancelled" });
    expect(downloadable(desk, entities, { pictures, host })).toBe(true);
    expect(downloadable(desk, entities, { pictures, host: null })).toBe(false);
    expect(downloadable(desk, entities, { pictures, host: {} })).toBe(false);
    const note = deskOf([{ type: NOTE_TYPE }]);
    expect(downloadable(note.desk, note.entities, { pictures, host })).toBe(false);
  });
});

describe("taking the Download row (item 578)", () => {
  const laid = async () => {
    const pictures = picturesOf();
    const hash = await pictures.lay(PNG);
    return { pictures, ...deskOf([{ type: PHOTO_TYPE, blob: hash }]) };
  };

  it("hands the door the picture and says where it was saved", async () => {
    const { pictures, desk, entities } = await laid();
    const { host, asked } = doorOf({ status: "saved", folder: "Downloads" });
    const said: string[] = [];
    const outcome = await downloadImage(desk, {
      pictures,
      host,
      selected: entities,
      say: (words) => said.push(words),
    });
    expect(outcome).toBe("saved");
    expect(asked).toEqual([PNG]);
    expect(said).toEqual(["Saved to Downloads"]);
    expect(DOWNLOAD_WORDS.saved("")).toBe("Saved");
  });

  it("says nothing when the panel was cancelled", async () => {
    const { pictures, desk, entities } = await laid();
    const { host } = doorOf({ status: "cancelled" });
    const said: string[] = [];
    expect(
      await downloadImage(desk, { pictures, host, selected: entities, say: (w) => said.push(w) }),
    ).toBe("cancelled");
    expect(said).toEqual([]);
  });

  it("says the one sentence for every picture that could not be saved, and never the cause", async () => {
    const { pictures, desk, entities } = await laid();
    const said: string[] = [];
    // the bridge's own error, as Electron words it: it names the channel and may name a path
    const bridge = `Error invoking remote method '${IPC_CHANNELS.pictureSave}': Error: EACCES /a/b`;
    const answers: (PictureSaveResult | Error)[] = [
      { status: "refused", reason: "failed" },
      { status: "refused", reason: "too-large", bytes: 99 },
      { status: "refused", reason: "not-a-picture" },
      { status: "refused", reason: "busy" },
      new Error(bridge),
    ];
    for (const answer of answers) {
      const { host } = doorOf(answer);
      expect(
        await downloadImage(desk, { pictures, host, selected: entities, say: (w) => said.push(w) }),
      ).toBe("failed");
    }
    expect(said).toEqual(
      answers.map(() => "Couldn't save this picture. Try again, or choose another place."),
    );
  });

  it("says the same sentence when the picture cannot be read again: refused, gone, or too long in coming", async () => {
    const { desk, entities } = await laid();
    const { host, asked } = doorOf({ status: "saved", folder: "Downloads" });
    const said: string[] = [];
    const reads: Array<() => Promise<undefined>> = [
      () => Promise.reject(new Error("the picture is damaged")),
      () => Promise.resolve(undefined),
      () => new Promise(() => {}),
    ];
    vi.useFakeTimers();
    for (const get of reads) {
      const taken = downloadImage(desk, {
        pictures: { met: () => true, get },
        host,
        selected: entities,
        say: (w) => said.push(w),
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await taken).toBe("failed");
    }
    expect(said).toEqual(reads.map(() => DOWNLOAD_WORDS.failed));
    expect(asked).toEqual([]);
  });

  it("does nothing where the row was offered in vain: no image, no picture here, no door", async () => {
    const { pictures, desk, entities } = await laid();
    const { host, asked } = doorOf({ status: "saved", folder: "Downloads" });
    const said: string[] = [];
    const say = (words: string) => said.push(words);
    const note = deskOf([{ type: NOTE_TYPE }]);
    expect(await downloadImage(note.desk, { pictures, host, selected: note.entities, say })).toBe(
      "none",
    );
    expect(await downloadImage(desk, { pictures, host: null, selected: entities, say })).toBe(
      "none",
    );
    expect(
      await downloadImage(desk, { pictures: picturesOf(), host, selected: entities, say }),
    ).toBe("none");
    expect(asked).toEqual([]);
    expect(said).toEqual([]);
  });
});
