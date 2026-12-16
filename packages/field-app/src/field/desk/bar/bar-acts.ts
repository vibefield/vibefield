import {
  type CanvasEngine,
  type Entity,
  type MenuActionRange,
  Position,
  PrefabId,
  Size,
  selectedEntities,
} from "@vibecook/ice";
import type { DeskEditor, EditorCommand } from "@vibecook/ice/desk";
import { getRendererLogger } from "../../../logging";
import { duplicateKeeping } from "../homes/home-props";
import { makeHere } from "../homes/host-make";
import type { DeskKeys } from "./bar-model";
import { pasteUnread, wordsMissed } from "./bar-words-more";

// THE BAR'S ACTS (DK-11; DESIGN.md §8 "The doors": "the acts run through the engine's ops"; "More, and a choice's menu"). Each
// act of the bar and its menu is ONE engine op on the selection — `ops.runMenuAction` for a kind's,
// `ops.duplicateSelection`, `ops.setLocked`, `ops.deleteSelection`, `ops.reorder`, `ops.arrange` (Clean up — one
// undo step, DK-D29), `ops.open` (`ops.enterContainer` for a container) — never a write of the chrome's own. The one act that is VibeField's composition is
// COMMENT (DK-D24 — the C key's wrap of the selection, which left the keymap with field-tools at DK-8): a comment pad
// laid at the selection's edge, one undo step, the pad selected so it can be written on.

/** The comment pad's type (the Essential pack's, plugins/essential — named by its TYPE, as the seed names it; DK-8). */
export const COMMENT_PAD_TYPE = "vibefield.comment-pad";

/** The comment pad's gap from the selection it comments on (world units — Clean up's own gutter). */
export const COMMENT_GAP = 24;

/** The act ids the bar and its menu run (a kind's act is `act:<id>`). */
export type BarActId =
  | `act:${string}`
  | "duplicate"
  | "tape"
  | "delete"
  | "open"
  | "comment"
  | "front"
  | "back"
  | "cleanup";

/** The selection's box in WORLD units (its objects' Position + Size), or null when nothing selected has one. */
export function selectionWorldBox(
  engine: CanvasEngine,
  entities: readonly Entity[] = selectedEntities(engine.world),
): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const e of entities) {
    const p = engine.world.get(e, Position);
    const s = engine.world.get(e, Size);
    if (p === undefined || s === undefined) continue;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x + s.w);
    y1 = Math.max(y1, p.y + s.h);
  }
  return x0 === Number.POSITIVE_INFINITY ? null : { x0, y0, x1, y1 };
}

/**
 * COMMENT — a comment pad laid at the selection's right edge (its top on the selection's top, the gutter between),
 * at its kind's own size, in the frame the selection lies in: ONE spawn, one undo step; the pad becomes the
 * selection. Returns the pad, or null when nothing selected has a box or the pad's type is not here.
 */
export function layComment(engine: CanvasEngine): Entity | null {
  const box = selectionWorldBox(engine);
  const pad = engine.catalog.widget(COMMENT_PAD_TYPE);
  if (box === null || pad === undefined) return null;
  // WO mend C (2026-11-30): through the host's one maker (homes/host-make.ts), as every host door that makes an object
  const made = makeHere(engine, COMMENT_PAD_TYPE, {
    x: box.x1 + COMMENT_GAP,
    y: box.y0,
    w: pad.defaultSize.w,
    h: pad.defaultSize.h,
  });
  if (!made.ok) return null;
  engine.ops.setSelection([made.e]);
  return made.e;
}

/**
 * IK (DESIGN.md §8 "The words bar"; ICE I60 on I62's call) — run a WORDS act on the words: THE ONE place the bar names
 * `ops.runMenuAction`'s arguments, so when ICE's call shape moves this function alone changes. `choice`: the id of one of the
 * act's choices, for a choice act — handed as the TAKEN choice (`{ id }`); `range`: the object being written and the range
 * selected, as the anchor last said them.
 */
export function runWordsAct(
  engine: CanvasEngine,
  press: { readonly act: string; readonly choice?: string },
  range: MenuActionRange,
): void {
  engine.ops.runMenuAction(
    press.act,
    press.choice === undefined ? undefined : { id: press.choice },
    {
      range,
    },
  );
}

/**
 * IK (DESIGN.md §8 "The words bar" — More; ICE I60) — run one of the words' More rows, Cut, Copy, Paste or Select all,
 * through the desk's ONE editor's `command`: the one place the bar runs the editor's items. Called INSIDE the press's own
 * event, as the platform grants the clipboard to a person's gesture, while the field keeps its focus (the bar's presses
 * prevent their defaults). PASTE with `read` (round two: the shell's clipboard door, main's read) reads the words first and
 * hands them in — `command("paste", { text })`, the editor reading no clipboard; a read refused is said and logged, and the
 * editor is not asked. A command that did nothing is said on the status line with the key that does it (never a silent
 * nothing); a refusal is logged. Resolves what the editor answered.
 */
export function runWordsCommand(
  editor: Pick<DeskEditor, "command"> | null | undefined,
  name: EditorCommand,
  keys: DeskKeys,
  say: (words: string) => void,
  read?: () => Promise<string>,
): Promise<boolean> {
  const missed = (): false => {
    const words = wordsMissed(name, keys);
    if (words !== undefined) say(words);
    return false;
  };
  const failed = (event: string, message: string, error: unknown): void => {
    getRendererLogger()
      .child({ component: "canvas.desk.bar" })
      .warn(event, message, {
        command: name,
        error: error instanceof Error ? error.message : String(error),
      });
  };
  if (editor === null || editor === undefined) return Promise.resolve(missed());
  if (name === "paste" && read !== undefined) {
    let asked: Promise<string>;
    try {
      asked = read();
    } catch (error) {
      asked = Promise.reject(error);
    }
    return asked.then(
      (text) =>
        editor.command("paste", { text }).then(
          (done) => done || missed(),
          (error: unknown) => {
            failed("renderer.desk.words-command-failed", "The editor's command failed", error);
            return missed();
          },
        ),
      (error: unknown) => {
        failed("renderer.desk.words-paste-unread", "The clipboard door refused its read", error);
        say(pasteUnread(keys));
        return false;
      },
    );
  }
  return editor.command(name).then(
    (done) => done || missed(),
    (error: unknown) => {
      failed("renderer.desk.words-command-failed", "The editor's command failed", error);
      return missed();
    },
  );
}

/** Run one of the bar's acts on the selection — through the engine's ops alone. `locked`: every selected object
 * is taped (the anchor's), so the tape act lifts it. */
export function runBarAct(engine: CanvasEngine, id: BarActId, locked: boolean): void {
  if (id.startsWith("act:")) {
    engine.ops.runMenuAction(id.slice("act:".length));
    return;
  }
  const selection = selectedEntities(engine.world);
  switch (id) {
    case "duplicate":
      // WO mend B (2026-11-28): ICE's op, its copies keeping what their sources keep on this desktop (home-props.ts)
      duplicateKeeping(engine);
      return;
    case "tape":
      engine.ops.setLocked(selection, !locked);
      return;
    case "delete":
      engine.ops.deleteSelection();
      return;
    case "open": {
      const one = selection[0];
      if (selection.length !== 1 || one === undefined) return;
      // as ⏎ does: an object whose kind opens comes into the hand; a container (the mini mat) is gone into
      const type = engine.world.get(one, PrefabId)?.id;
      const opens = typeof type === "string" && engine.catalog.widget(type)?.openable === true;
      try {
        if (opens) engine.ops.open(one);
        else engine.ops.enterContainer(one);
      } catch {
        // refused (its type no longer opens, or another object is in hand): the row was offered in vain — nothing
      }
      return;
    }
    case "comment":
      layComment(engine);
      return;
    case "front":
      engine.ops.reorder(selection, "top");
      return;
    case "back":
      engine.ops.reorder(selection, "bottom");
      return;
    case "cleanup":
      engine.ops.arrange();
      return;
  }
}
