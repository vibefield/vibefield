// WO mend B2 (2026-11-28) — THE DESK'S ⌘D TAKES THE DESK'S SELECTION ALONE. The desk's keymap listens on the window
// (ICE's `attachKeymap`, bound by `<Desk keymapOverrides>` with the field's `DESK_KEYMAP`), so a ⌘D typed anywhere
// reaches it. It copies the desk's selection (keeping what each source keeps here) only while the frame shows the desk
// and the keyboard is the desk's: never from a text field, never from the terminal (its input, or the terminal's view
// over the desk), never from a pane's page (a kind's lease on the desk's editor). Real engines and documents (the homes
// fixture), under happy-dom, the window's own key events.
import type { Entity } from "@vibecook/ice";
import { KEYBOARD_CLAIM_ATTR } from "@vibecook/ice/dom";
import { attachKeymap } from "@vibecook/ice/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cedeEnterToButtons, DESK_KEYMAP } from "../src/field/desk/desk-keys";
import { publishHomes } from "../src/field/desk/homes/homes";
import { subscribeActiveView } from "../src/frame/view-state";
import { type FieldHost, peekHost, setHost } from "../src/host";
import {
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
} from "./desk-homes-fixture";

const PAGE = "https://mail.example/inbox";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
const was = peekHost();
/** the host's view, as main says it: the row moves it */
let say: ((state: { view: string }) => void) | undefined;
setHost({
  ...(was ?? {}),
  view: {
    set: () => Promise.resolve(),
    onState: (fn: (state: { view: string }) => void) => {
      say = fn;
      return () => undefined;
    },
  },
} as unknown as FieldHost);
offs.push(subscribeActiveView(() => undefined));

afterEach(() => {
  say?.({ view: "canvas" });
  for (const off of offs.splice(1)) off();
  for (const d of opened.splice(0)) d.dispose();
  document.body.replaceChildren();
});

/** a made a pane that keeps its address here, the pane selected, the desk's keymap on the window */
async function board() {
  const a = desktop("a");
  opened.push(a);
  const net = link([a]);
  a.start();
  await net.settleDown();
  iceMakes(a, PANE);
  await net.settleDown();
  offs.push(publishHomes(a.homes));
  const [pane] = keysOf(a, PANE);
  if (pane === undefined) throw new Error("the board is not laid");
  await a.homes.keep(pane, { url: PAGE, muted: true });
  await microtasks();
  a.ce.step(16);
  a.ce.ops.setSelection([a.entity(pane) as Entity]);
  offs.push(attachKeymap(a.ce, window, DESK_KEYMAP));
  return { a, pane };
}

/** ⌘D typed with `on` holding the keyboard; answers the panes it made */
async function cmdD(a: Desktop, on: HTMLElement): Promise<string[]> {
  const before = new Set(keysOf(a, PANE));
  on.focus();
  on.dispatchEvent(
    new KeyboardEvent("keydown", { key: "d", code: "KeyD", metaKey: true, bubbles: true }),
  );
  await microtasks();
  return keysOf(a, PANE).filter((key) => !before.has(key));
}

const focusable = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  into: HTMLElement = document.body,
) => {
  const el = document.createElement(tag);
  el.tabIndex = 0;
  into.append(el);
  return el;
};

describe("the desk's ⌘D takes the desk's selection alone (WO mend B2)", () => {
  it("copies the selection when the desk holds the keyboard, keeping what its source keeps here", async () => {
    const { a } = await board();
    const [copy] = await cmdD(a, focusable("div"));
    if (copy === undefined) throw new Error("no copy was made");
    expect(a.homes.kept(copy)?.props).toMatchObject({ url: PAGE, muted: true });
  });

  it("never from a text field", async () => {
    const { a } = await board();
    expect(await cmdD(a, focusable("input"))).toEqual([]);
  });

  it("never from the terminal's input", async () => {
    const { a } = await board();
    const input = focusable("textarea");
    input.className = "terminal-input";
    expect(await cmdD(a, input)).toEqual([]);
  });

  it("never while the terminal's view covers the desk, wherever the keyboard is there", async () => {
    const { a } = await board();
    say?.({ view: "godview" });
    // a pane's chrome in Godview, a button that is no field
    expect(await cmdD(a, focusable("button"))).toEqual([]);
    expect(await cmdD(a, focusable("div"))).toEqual([]);
  });

  it("never from a pane's page: a kind's lease on the desk's editor holds the keyboard", async () => {
    const { a } = await board();
    const lease = focusable("div");
    lease.setAttribute(KEYBOARD_CLAIM_ATTR, "");
    expect(await cmdD(a, focusable("div", lease))).toEqual([]);
  });
});

describe("⏎ on a button the keyboard stands on is the button's (PK-9)", () => {
  /** ⏎ typed with `on` holding the keyboard; answers whether the desk's keymap took it (a key it prevents presses no button) */
  const enter = (on: HTMLElement, more: KeyboardEventInit = {}): boolean => {
    on.focus();
    const key = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...more,
    });
    on.dispatchEvent(key);
    return key.defaultPrevented;
  };

  it("was the desk's wherever the keyboard stood but in a field: the bug, and what stays so on the desk itself", async () => {
    await board();
    expect(enter(focusable("button"))).toBe(true);
    expect(enter(focusable("input"))).toBe(false);
    offs.push(cedeEnterToButtons());
    expect(enter(focusable("div"))).toBe(true);
  });

  it("is left to a button, a link and what is drawn as a button, after every handler of the frame's own", async () => {
    await board();
    offs.push(cedeEnterToButtons());
    const heard = vi.fn();
    const button = focusable("button");
    button.addEventListener("keydown", heard);
    expect(enter(button)).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    const link = focusable("a");
    link.href = "#there";
    expect(enter(link)).toBe(false);
    const drawn = focusable("div");
    drawn.setAttribute("role", "button");
    expect(enter(drawn)).toBe(false);
  });

  it("is still the desk's on a button a pointer pressed, whose focus is not seen, and with a modifier", async () => {
    await board();
    offs.push(cedeEnterToButtons());
    const pressed = focusable("button");
    // the browser shows no ring on what a pointer focused: `:focus-visible` does not match it
    vi.spyOn(pressed, "matches").mockReturnValue(false);
    expect(enter(pressed)).toBe(true);
    const heard = vi.fn();
    const hear = (event: KeyboardEvent): void => heard(event.metaKey);
    window.addEventListener("keydown", hear);
    offs.push(() => window.removeEventListener("keydown", hear));
    enter(focusable("button"), { metaKey: true });
    expect(heard).toHaveBeenCalledWith(true);
  });

  it("goes with the stage that asked for it", async () => {
    await board();
    cedeEnterToButtons()();
    expect(enter(focusable("button"))).toBe(true);
  });
});
