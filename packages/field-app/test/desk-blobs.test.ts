/**
 * DK-4, DK-D27 — the keyed shelf (field/desk/desk-blobs.ts): pictures VibeField draws itself and can draw again, kept in
 * the origin-private file system under a key that names and replaces them, with their media type beside them. What a person
 * puts on a board is fieldd's (desk-pictures.test.ts).
 */
import { describe, expect, it } from "vitest";
import { createDeskBlobStore } from "../src/field/desk/desk-blobs";

/** An origin-private file system in memory: the handles' shapes the store uses, nothing more. */
function memoryOpfs(): {
  root: FileSystemDirectoryHandle;
  files: Map<string, Uint8Array | string>;
} {
  const files = new Map<string, Uint8Array | string>();
  const notFound = (): Error => Object.assign(new Error("not found"), { name: "NotFoundError" });
  const file = (path: string) => ({
    async getFile() {
      const data = files.get(path);
      if (data === undefined) throw notFound();
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
      return {
        arrayBuffer: async () => bytes.slice().buffer,
        text: async () => new TextDecoder().decode(bytes),
      };
    },
    async createWritable() {
      let pending: Uint8Array | string = "";
      return {
        write: async (data: Uint8Array | string) => {
          pending = typeof data === "string" ? data : data.slice();
        },
        close: async () => {
          files.set(path, pending);
        },
      };
    },
  });
  const dir = (prefix: string) => ({
    async getDirectoryHandle(name: string) {
      return dir(`${prefix}${name}/`);
    },
    async getFileHandle(name: string, opts?: { create?: boolean }) {
      const path = `${prefix}${name}`;
      if (!files.has(path) && opts?.create !== true) throw notFound();
      return file(path);
    },
    async removeEntry(name: string) {
      if (!files.delete(`${prefix}${name}`)) throw notFound();
    },
    async *entries() {
      for (const path of [...files.keys()]) {
        if (!path.startsWith(prefix)) continue;
        const name = path.slice(prefix.length);
        if (!name.includes("/")) yield [name, { kind: "file" as const, ...file(path) }] as const;
      }
    },
  });
  return { root: dir("") as unknown as FileSystemDirectoryHandle, files };
}

const bytesOf = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

describe("the desk's keyed shelf", () => {
  it("DK-4: keeps bytes on its KEYED shelf in place of what the key held — never by content", async () => {
    const opfs = memoryOpfs();
    const store = createDeskBlobStore({ root: async () => opfs.root });
    await store.keep("still-doc-a", bytesOf("first picture"), "image/png");
    await store.keep("still-doc-a", bytesOf("second picture"), "image/png");
    // one file per key, replaced: a board holds one picture, not every one it ever was
    expect(
      new TextDecoder().decode(
        opfs.files.get("vibefield-desk-blobs/keyed/still-doc-a") as Uint8Array,
      ),
    ).toBe("second picture");
    expect([...opfs.files.keys()].filter((path) => path.includes("/keyed/"))).toHaveLength(2);
    // a key's bytes and its type, and nothing beside the shelf
    expect(
      [...opfs.files.keys()].every((path) => path.startsWith("vibefield-desk-blobs/keyed/")),
    ).toBe(true);
    const relaunched = createDeskBlobStore({ root: async () => opfs.root });
    const kept = await relaunched.kept("still-doc-a");
    expect(kept?.type).toBe("image/png");
    expect(new TextDecoder().decode(kept?.bytes)).toBe("second picture");
    expect(await relaunched.kept("still-never")).toBeUndefined();
    await expect(store.keep("../escape", bytesOf("x"), "image/png")).rejects.toThrow(/not a key/);
  });

  it("DK-5: forgets what a key keeps — its bytes and its type, from the file system and from memory", async () => {
    const opfs = memoryOpfs();
    const store = createDeskBlobStore({ root: async () => opfs.root });
    await store.keep("still-doc-a", bytesOf("a picture"), "image/png");
    await store.keep("still-doc-b", bytesOf("its neighbour"), "image/png");
    await store.forget("still-doc-a");
    expect(opfs.files.has("vibefield-desk-blobs/keyed/still-doc-a")).toBe(false);
    expect(opfs.files.has("vibefield-desk-blobs/keyed/still-doc-a.type")).toBe(false);
    expect(await store.kept("still-doc-a")).toBeUndefined();
    expect(await createDeskBlobStore({ root: async () => opfs.root }).kept("still-doc-a")).toBe(
      undefined,
    );
    expect(new TextDecoder().decode((await store.kept("still-doc-b"))?.bytes)).toBe(
      "its neighbour",
    );
    await store.forget("still-never-kept"); // nothing kept is nothing to forget
    await expect(store.forget("../escape")).rejects.toThrow(/not a key/);

    const memoryOnly = createDeskBlobStore({ root: async () => undefined });
    await memoryOnly.keep("still-doc-c", bytesOf("held for the page"), "image/png");
    await memoryOnly.forget("still-doc-c");
    expect(await memoryOnly.kept("still-doc-c")).toBeUndefined();
  });

  it("DK-4: holds a kept picture in memory only where the origin has no file system", async () => {
    const store = createDeskBlobStore({
      root: async () => {
        throw new Error("SecurityError: no origin-private file system");
      },
    });
    await store.keep("still-doc-b", bytesOf("held for the page"), "image/png");
    const kept = await store.kept("still-doc-b");
    expect(kept?.type).toBe("image/png");
    expect(new TextDecoder().decode(kept?.bytes)).toBe("held for the page");
  });

  it("forgets everything it keeps at one ask, whatever its name: files, their types, and what it held in memory", async () => {
    // 2026-12-19: a window that opens for a person who stands where a deleted one stood leaves no picture behind
    const opfs = memoryOpfs();
    const store = createDeskBlobStore({ root: async () => opfs.root });
    await store.keep("still-doc-a", bytesOf("a board"), "image/png");
    await store.keep("still-doc-b", bytesOf("another person's board"), "image/png");
    await store.keep("page.doc-a.pane-1", bytesOf("a page"), "application/x-vibefield-page-still");
    expect(opfs.files.size).toBe(6);
    expect(await store.forgetAll()).toBe(6);
    expect(opfs.files.size).toBe(0);
    for (const key of ["still-doc-a", "still-doc-b", "page.doc-a.pane-1"])
      expect(await store.kept(key), key).toBeUndefined();
    // and nothing is left to forget
    expect(await store.forgetAll()).toBe(0);
    // a shelf that is memory only holds nothing after it either
    const memoryOnly = createDeskBlobStore({ root: async () => undefined });
    await memoryOnly.keep("still-doc-a", bytesOf("a board"), "image/png");
    expect(await memoryOnly.forgetAll()).toBe(0);
    expect(await memoryOnly.kept("still-doc-a")).toBeUndefined();
    // the shelf goes on keeping afterwards
    await store.keep("still-doc-c", bytesOf("the next person's board"), "image/png");
    expect((await store.kept("still-doc-c"))?.type).toBe("image/png");
  });
});
