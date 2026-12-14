import { lstatSync, symlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** NTFS junctions exercise real link traversal without needing Developer Mode. */
export function directoryLink(target: string, link: string): void {
  symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
}

/** For tests that must reject a link at the leaf before following it. Where
 * creating file symlinks needs privileges, plant a real NTFS reparse point
 * there instead. Never use this for a test that needs to read through it. */
export function plantLeafLink(target: string, link: string): void {
  try {
    symlinkSync(target, link, "file");
  } catch (error) {
    if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM")
      throw error;
    directoryLink(dirname(resolve(dirname(link), target)), link);
  }
  if (!lstatSync(link).isSymbolicLink()) throw new Error(`Expected a link at ${link}`);
}
