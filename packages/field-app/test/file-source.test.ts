// One file by its absolute path, through the files door as the Files room goes: a ticket for the file's own folder, the
// window's Worker, mille's client on the port it hands over. The Worker and mille's client are doubles here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WorkspaceOpenTicketResult, WorkspaceRootsResult } from "@vibefield/contracts";
import { beforeEach, expect, it, vi } from "vitest";
import { fileSourceOver } from "../src/workspace/file-source";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../contracts/fixtures", `${name}.valid.json`),
      "utf8",
    ),
  );
const { roots } = WorkspaceRootsResult.parse(fixture("workspace-roots"));
const grant = WorkspaceOpenTicketResult.parse(fixture("workspace-open-ticket"));
const home = roots.find((root) => root.browse === "home")!;

const tree = vi.hoisted(() => ({ resolvePath: vi.fn(), readFile: vi.fn() }));
const connect = vi.hoisted(() => vi.fn(async (_port: unknown) => tree));
vi.mock("@vibecook/mille/port", () => ({ connectFileExplorer: connect }));

const SKILL = `${home.path}/.claude/skills/hello/SKILL.md`;
const bytes = new TextEncoder().encode("# Hello\n");

beforeEach(() => {
  vi.clearAllMocks();
  tree.resolvePath.mockImplementation(async (name: string) => (name === "SKILL.md" ? 7 : null));
  tree.readFile.mockResolvedValue(bytes);
});

/** The door, and a Worker that hands its ports over as soon as it is given a ticket. */
function world(listed = roots) {
  const request = vi.fn(
    async (method: string, _params: Record<string, unknown>): Promise<unknown> => {
      if (method === "workspace.roots") return { roots: listed, clipped: false };
      if (method === "workspace.openTicket") return grant;
      return { closed: true };
    },
  );
  const treePort = { close: vi.fn() };
  const worker = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: { type: string }) => {
      if (message.type === "attach")
        worker.onmessage?.({ data: { type: "ports", treePort, gitPort: { close: vi.fn() } } });
    }),
  };
  const source = fileSourceOver({ request }, { worker: () => worker as unknown as Worker });
  const viewer = new AbortController();
  return {
    request,
    worker,
    treePort,
    viewer,
    read: (path: string) => source.read({ path }, viewer.signal),
    asked: () => request.mock.calls.map(([method]) => method),
  };
}
const ALL = ["workspace.roots", "workspace.openTicket", "workspace.closeTicket"];

it("reads a file under a ticket for its own folder, and lets the folder go", async () => {
  const w = world();
  expect(await w.read(SKILL)).toBe(bytes);
  expect(w.request).toHaveBeenCalledWith("workspace.openTicket", {
    rootId: home.rootId,
    path: ".claude/skills/hello",
  });
  expect(connect).toHaveBeenCalledExactlyOnceWith(w.treePort);
  expect(tree.resolvePath).toHaveBeenCalledExactlyOnceWith("SKILL.md");
  expect(tree.readFile).toHaveBeenCalledExactlyOnceWith(7);
  expect(w.asked()).toEqual(ALL);
  expect(w.worker.terminate).toHaveBeenCalledOnce();
});

it("says that no file stands at a path, and lets the folder go", async () => {
  const w = world();
  await expect(w.read(`${home.path}/.claude/skills/hello/GONE.md`)).rejects.toThrow(
    "There is no file at this path.",
  );
  expect(w.asked()).toEqual(ALL);
  expect(w.worker.terminate).toHaveBeenCalledOnce();
});

// fieldd opens no tree at home itself or at a whole drive (its tickets.ts), an agent's own folder or not
it.each([
  ["under no root", "/etc/codex/AGENTS.md", roots],
  ["right in home", `${home.path}/CLAUDE.md`, roots],
  ["at a drive's top", "/Volumes/Backup/CLAUDE.md", roots],
  [
    "right in home, where an agent ran",
    `${home.path}/CLAUDE.md`,
    [{ ...home, rootId: "r_place", kind: "place" as const, browse: undefined }, ...roots],
  ],
])("asks for no ticket for a file %s, and says it can't open it", async (_, path, listed) => {
  const w = world(listed);
  await expect(w.read(path)).rejects.toThrow("VibeField can't open files in this folder.");
  expect(w.asked()).toEqual(["workspace.roots"]);
});

it("says the door's own words when it refuses", async () => {
  const w = world();
  w.request.mockImplementation(async (method) => {
    if (method === "workspace.roots") return { roots, clipped: false };
    throw Object.assign(new Error("no folder at that path under the root"), { kind: "NOT_FOUND" });
  });
  await expect(w.read(SKILL)).rejects.toThrow("no folder at that path under the root");
  expect(w.asked()).toEqual(["workspace.roots", "workspace.openTicket"]);
});

it("ends when the connection does, and tries no second time", async () => {
  const w = world();
  tree.readFile.mockReturnValue(new Promise(() => {}));
  const read = w.read(SKILL);
  await vi.waitFor(() => expect(tree.readFile).toHaveBeenCalled());
  w.worker.onmessage?.({ data: { type: "closed" } });
  await expect(read).rejects.toThrow("The files connection stopped.");
  expect(w.asked()).toEqual(ALL);
});

it("lets the folder go when the viewer closes over a slow read", async () => {
  const w = world();
  tree.readFile.mockReturnValue(new Promise(() => {}));
  const read = w.read(SKILL);
  await vi.waitFor(() => expect(tree.readFile).toHaveBeenCalled());
  w.viewer.abort();
  await expect(read).rejects.toThrow();
  expect(w.asked()).toEqual(ALL);
  expect(w.worker.terminate).toHaveBeenCalledOnce();
});
