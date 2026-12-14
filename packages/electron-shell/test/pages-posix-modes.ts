import type { Stats } from "node:fs";

// The pinned Pages engine runs on macOS. Windows chmod cannot express the
// modes its policy checks. In the Mac policy suites only, remember successful
// chmod requests and report those bits on stat for the same entry. All I/O,
// link detection, file types, ownership and other metadata remain real.
export function pagesPosixModes(fs: typeof import("node:fs")): object {
  if (process.platform !== "win32") return fs;
  const modes = new Map<string, number>();
  function remember(path: string, mode: number) {
    fs.chmodSync(path, mode);
    modes.set(path, mode);
  }
  function applyMode(path: string, stat: Stats): Stats {
    const mode = modes.get(path);
    if (mode !== undefined) stat.mode = (stat.mode & ~0o7777) | mode;
    return stat;
  }
  return {
    ...fs,
    chmodSync: remember,
    statSync: (path: string) => applyMode(path, fs.statSync(path)),
    lstatSync: (path: string) => applyMode(path, fs.lstatSync(path)),
  };
}
