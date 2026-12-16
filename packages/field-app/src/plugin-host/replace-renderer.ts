import type { RendererLogger } from "../logging";

// THE RENDERER MOVE, CARRIED OUT (DK-9, window-kinds.ts's RENDERER: a plugin's kinds changed in a way this
// realm cannot take — an update's new code or schema, a type a ghost stub defined faceless — so a NEW
// DOCUMENT carries them and reopens the window's own board, `vf-window-doc`). The board is SAVED first; then
// the shell's door replaces this renderer — main reloads the page,
// because the page's own `location.reload()` is a navigation the shell's contents policy refuses in every
// mode but dev (electron-shell security-policy.ts), which left the window on a drained board, its lane
// closed, its kinds never moved. A host with no door (a browser harness) reloads the page itself.
//
// 2026-12-16 — A save that is refused, or late, is WAITED FOR (`DocManager.letGo`): the line tells the person to keep the
// window open while it is tried again, and a reload would throw away what they kept it open for. The kinds they have go on
// until then.

export async function replaceThisRenderer(deps: {
  /** Save the board and let it go (DocManager.letGo): resolves only once nothing drawn is unsaved. */
  letGo(): Promise<void>;
  /** The shell's door (`FieldHost.replaceRenderer`); undefined where the host has none. */
  readonly door: ((reason: "plugin-kinds") => Promise<unknown>) | undefined;
  /** The page's own reload — the door's stand-in where there is none. */
  reload(): void;
  readonly log: RendererLogger;
}): Promise<void> {
  await deps.letGo();
  if (deps.door === undefined) {
    deps.reload();
    return;
  }
  deps.log.info(
    "renderer.plugins.replace_requested",
    "The shell is asked to replace this renderer",
  );
  try {
    await deps.door("plugin-kinds");
  } catch (error) {
    deps.log.error(
      "renderer.plugins.replace_refused",
      "The shell did not replace this renderer; it reloads itself",
      error,
    );
    deps.reload();
  }
}
