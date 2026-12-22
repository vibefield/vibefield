import { connectFileExplorer } from "@vibecook/mille/port";
import {
  resolveWorkspaceRoot,
  WorkspaceClient,
  type WorkspaceClientOptions,
  type WorkspaceDoor,
  type WorkspaceLease,
} from "./client";

/**
 * One file of this desktop's by its absolute path, for the room's file viewer (its `FileSource`). The bytes come as the
 * Files room's do, by a ticket and the files worker's own socket (EL2). The ticket is for the file's own folder and is
 * let go with the read, so no folder is watched while a file is being looked at.
 */
export function fileSourceOver(door: WorkspaceDoor, options?: WorkspaceClientOptions) {
  return {
    async read(
      { path }: { readonly path: string | null },
      signal: AbortSignal,
    ): Promise<Uint8Array> {
      signal.throwIfAborted();
      const files = new WorkspaceClient(door, options);
      let lease: WorkspaceLease | undefined;
      let end!: (reason: unknown) => void;
      const ended = new Promise<never>((_, reject) => {
        end = reject;
      });
      const unlessEnded = <T>(step: Promise<T>) => Promise.race([step, ended]);
      signal.addEventListener("abort", () => end(signal.reason), { once: true });
      try {
        const { roots } = await unlessEnded(files.roots());
        const at = resolveWorkspaceRoot(roots, path ?? "");
        const folders = at?.path.split("/") ?? [];
        const name = folders.pop() ?? "";
        // fieldd opens no tree at home itself or at a whole drive, and what it says of one is about the Files room
        const wide =
          folders.length === 0 &&
          roots.some((root) => root.kind === "browse" && root.path === at?.root.path);
        if (at === null || wide) throw new Error("VibeField can't open files in this folder.");
        lease = await files.attach(at.root, folders.join("/"));
        const tree = await unlessEnded(
          connectFileExplorer(await unlessEnded(treePortOf(lease, end))),
        );
        const id = await unlessEnded(tree.resolvePath(name));
        if (id === null) throw new Error("There is no file at this path.");
        return await unlessEnded(tree.readFile(id));
      } finally {
        lease?.dispose();
        files.dispose();
      }
    },
  };
}

/** The lease's tree port, once it is open. What goes wrong with the lease then or later is said to `end`, since mille's
 * client hears nothing of a connection that is gone. */
function treePortOf(lease: WorkspaceLease, end: (reason: Error) => void): Promise<MessagePort> {
  return new Promise((resolve) => {
    let open = false;
    lease.ports((event) => {
      if (event.type === "ports") {
        open = true;
        resolve(event.treePort);
      } else if (event.state === "error")
        // an open lease says that it connects again, and this read waits for no second one
        end(new Error(open ? "The files connection stopped." : event.message));
    });
  });
}
