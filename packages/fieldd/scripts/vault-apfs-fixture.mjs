// macOS only. The test owns a freshly created sparse image and a random
// volume label. It accepts neither an image nor a disk from the caller.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, realpathSync, rmdirSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

function imageCommand(...args) {
  return execFileSync("/usr/bin/hdiutil", args, {
    timeout: 60000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
function devices() {
  const input = imageCommand("info", "-plist");
  const data = execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], {
    input,
    encoding: "utf8",
  });
  return JSON.parse(data).images;
}

export function disposableAPFS() {
  return create();
}

function create(reuseLabel) {
  assert.equal(process.platform, "darwin");
  const parent = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-apfs-"));
  const path = join(parent, "scratch.sparseimage");
  const label = reuseLabel ?? basename(parent);
  const mount = join("/Volumes", label);
  assert.equal(lstatSync(mount, { throwIfNoEntry: false }), undefined);
  imageCommand(
    "create",
    "-size",
    "768m",
    "-fs",
    "APFS",
    "-volname",
    label,
    "-type",
    "SPARSE",
    path,
  );
  const own = lstatSync(path, { bigint: true });
  assert(own.isFile() && own.ino > 0n);
  function ours() {
    const file = lstatSync(path, { bigint: true });
    assert(file.isFile() && file.dev === own.dev && file.ino === own.ino);
    return devices().filter((image) => image["image-path"] === path);
  }
  function check() {
    const items = ours();
    assert.equal(items.length, 1, "Cannot identify the disposable image");
    const mounts = items[0]["system-entities"].filter((e) => e["mount-point"]);
    assert.equal(mounts.length, 1, "Unexpected mount count");
    assert.equal(mounts[0]["mount-point"], mount, "Unexpected mount identity");
    assert.equal(realpathSync(mount), mount);
    assert.notEqual(lstatSync(parent).dev, lstatSync(mount).dev);
    const disk = statfsSync(mount);
    assert(disk.blocks * disk.bsize > 0 && disk.blocks * disk.bsize <= 768 * 1024 * 1024);
  }
  function attach() {
    assert.equal(ours().length, 0);
    assert.equal(lstatSync(mount, { throwIfNoEntry: false }), undefined);
    imageCommand("attach", "-nobrowse", path);
    check();
  }
  function detach(force) {
    check();
    // hdiutil receives only our unique mount path. Never infer a disk
    // device name from the system's mount order.
    imageCommand("detach", ...(force ? ["-force"] : []), mount);
    assert.equal(ours().length, 0);
  }
  return {
    mount,
    attach,
    withReplacement(test) {
      assert.equal(ours().length, 0);
      // A distinct, fresh filesystem behind the very same /Volumes path.
      const replacement = create(label);
      try {
        replacement.attach();
        test();
      } finally {
        replacement.close();
      }
    },
    interrupt() {
      detach(true);
    },
    close() {
      if (ours().length) detach(false);
      assert.equal(ours().length, 0);
      // Do not recursively remove anything below a mount.
      rmSync(path);
      rmdirSync(parent);
    },
  };
}
