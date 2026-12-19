import { describe, expect, it, vi } from "vitest";
import { createDriveSystem, systemEject, volumeUuid } from "../src/main/drives";

// 2026-12-19 — the drives seam over a fake addon and a fake eject: nothing here lists, holds or ejects a real volume.

const SSD = `macos:${"a".repeat(32)}`;

function addon() {
  return {
    volumes: vi.fn(() => [
      { volume: SSD, name: "Studio SSD", device: "disk5", ejectable: true },
      { volume: "macos:short", name: "Odd", device: null, ejectable: true },
      { volume: SSD, name: 7, device: null, ejectable: true },
      { volume: SSD, name: null, device: 5, ejectable: true },
      { volume: SSD, name: null, device: null, ejectable: "yes" },
      null,
    ]),
    watch: vi.fn(() => true),
    hold: vi.fn(),
    unwatch: vi.fn(),
  };
}

describe("the drives seam", () => {
  it("is nothing off macOS or without the addon, and loads nothing there", () => {
    const load = vi.fn();
    expect(
      createDriveSystem({ platform: "linux", path: "/x/desktop-drives.node", load }),
    ).toBeNull();
    expect(createDriveSystem({ platform: "darwin", path: null, load })).toBeNull();
    expect(
      createDriveSystem({
        platform: "darwin",
        path: "/x/desktop-drives.node",
        exists: () => false,
        load,
      }),
    ).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("says once why an addon would not load, and is nothing", () => {
    const onError = vi.fn();
    expect(
      createDriveSystem({
        platform: "darwin",
        path: "/x/desktop-drives.node",
        exists: () => true,
        load: () => ({ volumes: () => [] }),
        onError,
      }),
    ).toBeNull();
    expect(
      createDriveSystem({ platform: "darwin", path: "desktop-drives.node", onError }),
    ).toBeNull();
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("lists only well-formed volumes, holds only volume ids, and ejects by the volume's id", async () => {
    const native = addon();
    const eject = vi.fn(async (_volume: string) => true);
    const drives = createDriveSystem({
      platform: "darwin",
      path: "/x/desktop-drives.node",
      exists: () => true,
      load: () => native,
      eject,
    });
    expect(drives).not.toBeNull();
    const listed = drives?.volumes() ?? [];
    expect(listed).toEqual([{ volume: SSD, name: "Studio SSD", device: "disk5", ejectable: true }]);
    drives?.hold([SSD, "/Volumes/Studio SSD"]);
    expect(native.hold).toHaveBeenCalledWith([SSD]);
    const heard = vi.fn();
    expect(drives?.watch(heard)).toBe(true);
    expect(native.watch).toHaveBeenCalledWith(heard);
    drives?.unwatch();
    expect(native.unwatch).toHaveBeenCalledOnce();
    const drive = listed[0];
    if (drive === undefined) throw new Error("no drive listed");
    await expect(drives?.eject(drive)).resolves.toBe(true);
    expect(eject).toHaveBeenCalledWith(SSD);
    eject.mockRejectedValueOnce(new Error("diskutil went away"));
    await expect(drives?.eject(drive)).resolves.toBe(false);
  });

  it("the system's eject is handed a volume's UUID, never a path", async () => {
    expect(volumeUuid(`macos:${"0123456789abcdef".repeat(2)}`)).toBe(
      "01234567-89AB-CDEF-0123-456789ABCDEF",
    );
    for (const not of ["/Volumes/Studio SSD", "/", "macos:short", `linux:${"a".repeat(32)}`])
      expect(volumeUuid(not)).toBeNull();
    // none of these reaches a program: each is refused before anything is run
    await expect(systemEject("/Volumes/Studio SSD")).resolves.toBe(false);
    await expect(systemEject("/")).resolves.toBe(false);
  });
});
