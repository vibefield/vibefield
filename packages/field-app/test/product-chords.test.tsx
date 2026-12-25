// @vitest-environment happy-dom
/**
 * GT-D21 — the chords VibeField keeps, and why they have to be caught where
 * they are. A focused Godview pane is ghosttea's: its workspace listens on the
 * window's capture phase and its terminal surface consumes at the target, both
 * stopping the event. These cases stand a pane in for that surface — a target
 * listener that stops propagation, as `TerminalSurface.onKeyDown` does — and
 * hold two facts: the product handler still hears the chord, and the pane
 * never does.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSettingsChord } from "../src/field/me-menu-wiring";
import {
  isCardsChord,
  isCommandPaletteChord,
  isCopyChord,
  isNewSparkChord,
  isSearchChord,
  listenForProductChord,
  PRODUCT_CHORDS,
} from "../src/field/product-chords";
import { type FieldHost, setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let pane: HTMLElement | null = null;
let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  pane?.remove();
  root = null;
  host = null;
  pane = null;
});

/** A focused pane that consumes every key, as a ghosttea terminal does. */
function focusedPane(onKey: (event: KeyboardEvent) => void): HTMLElement {
  pane = document.createElement("div");
  pane.tabIndex = 0;
  pane.addEventListener("keydown", (event) => {
    onKey(event);
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.appendChild(pane);
  pane.focus();
  return pane;
}

function press(target: EventTarget, init: KeyboardEventInit): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

describe("the product chords (GT-D21)", () => {
  it("names each chord in Ghostty's spelling, beside the Ghostty default it overrides", () => {
    expect(PRODUCT_CHORDS.map((chord) => chord.trigger)).toEqual([
      "super+k",
      "super+,",
      "super+shift+v",
      // One Frame FR-2 (§11): New terminal, Godview's create and History's (HN-7), over
      // ghostty's new_tab
      "super+t",
      // SP-1c: New spark, Chat's create, over ghostty's new_window
      "super+n",
      // the Peek (GV-D10, 2026-10-08): search, over ghostty's start_search
      "super+f",
      // the desk's Make a card (CS-D11 A; HN-D3's Copy): over ghostty's copy_to_clipboard, which
      // keeps it in a pane
      "super+c",
      // One Frame FR-1 (FC-D4): the four views, over ghostty's goto_tab
      "super+1",
      "super+2",
      "super+3",
      "super+4",
      // SA-6: the five pinned sparks, over ghostty's goto_tab and last_tab
      "super+5",
      "super+6",
      "super+7",
      "super+8",
      "super+9",
      // AL-9 (AL-D14/D15): the shell's two, over ghostty's quit and toggle_fullscreen
      "super+q",
      "super+ctrl+f",
    ]);
    // a chord main takes above the page is heard by no page listener, so it
    // carries no matcher (`ProductChord`'s two shapes hold that for the compiler)
    expect(
      PRODUCT_CHORDS.filter((chord) => chord.takenBy === "shell").map((chord) => chord.id),
    ).toEqual(["quit", "full-screen"]);
    expect(
      isCommandPaletteChord({
        key: "k",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
      }),
    ).toBe(true);
    expect(
      isCommandPaletteChord({
        key: "k",
        metaKey: true,
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
        repeat: false,
      }),
    ).toBe(false);
    expect(
      isCardsChord({
        key: "V",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: true,
        repeat: false,
      }),
    ).toBe(true);
    expect(
      isCardsChord({
        key: "v",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
      }),
    ).toBe(false);
    // HN: the clipboard tray's chord raises the hand now, its row named for it
    expect(PRODUCT_CHORDS.find((chord) => chord.trigger === "super+shift+v")).toMatchObject({
      id: "cards",
      label: "Your hand",
    });
    expect(PRODUCT_CHORDS.some((chord) => (chord.id as string) === "clipboard-tray")).toBe(false);
  });

  it("⌘F is search's — Ctrl+F off the Mac — never with ⇧ or ⌥, never the other platform's modifier, and SAYS when it is kept (K4)", () => {
    const key = (init: Partial<KeyboardEvent>) => ({
      key: "f",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      ...init,
    });
    expect(isSearchChord(key({ metaKey: true }), "mac")).toBe(true);
    expect(isSearchChord(key({ key: "F", metaKey: true }), "mac")).toBe(true);
    expect(isSearchChord(key({ ctrlKey: true }), "mac")).toBe(false);
    expect(isSearchChord(key({ metaKey: true, shiftKey: true }), "mac")).toBe(false);
    expect(isSearchChord(key({ metaKey: true, altKey: true }), "mac")).toBe(false);
    expect(isSearchChord(key({ ctrlKey: true }), "other")).toBe(true);
    expect(isSearchChord(key({ metaKey: true }), "other")).toBe(false);
    expect(isSearchChord(key({ key: "g", metaKey: true }), "mac")).toBe(false);
    const search = PRODUCT_CHORDS.find((chord) => chord.id === "search");
    expect(search).toMatchObject({
      trigger: "super+f",
      label: "Search",
      // the design lens's 16: the two rows the views share name them in one order, ⌘T's
      when: "while Godview or History is the view",
    });
    // the chords kept always say no when
    expect(PRODUCT_CHORDS.filter((chord) => chord.when !== undefined).map((c) => c.id)).toEqual([
      "new-terminal",
      "new-spark",
      "search",
      "desk-copy",
      "spark-1",
      "spark-2",
      "spark-3",
      "spark-4",
      "spark-5",
    ]);
  });

  it("⌘N is New spark's — Ctrl+N off the Mac — never with ⇧ or ⌥, never the other platform's modifier, and SAYS when it is kept (SP-1c)", () => {
    const key = (init: Partial<KeyboardEvent>) => ({
      key: "n",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      ...init,
    });
    expect(isNewSparkChord(key({ metaKey: true }), "mac")).toBe(true);
    expect(isNewSparkChord(key({ key: "N", metaKey: true }), "mac")).toBe(true);
    expect(isNewSparkChord(key({ metaKey: true, shiftKey: true }), "mac")).toBe(false);
    expect(isNewSparkChord(key({ metaKey: true, altKey: true }), "mac")).toBe(false);
    expect(isNewSparkChord(key({ ctrlKey: true }), "mac")).toBe(false);
    expect(isNewSparkChord(key({ ctrlKey: true }), "other")).toBe(true);
    expect(isNewSparkChord(key({ metaKey: true }), "other")).toBe(false);
    expect(isNewSparkChord(key({ key: "m", metaKey: true }), "mac")).toBe(false);
    // the line takes it in Chat alone; a pane in Godview keeps Ghostty's new_window
    expect(PRODUCT_CHORDS.find((chord) => chord.id === "new-spark")).toMatchObject({
      trigger: "super+n",
      label: "New spark",
      when: "while Chat is the view",
    });
  });

  it("⌘5 to ⌘9 are the pinned sparks', one row each, matching its own digit and no other, and SAY when they are kept (SA-6)", () => {
    // the sparks' row claims each only while a spark is pinned there (sparks-row.test.tsx's rows)
    const rows = PRODUCT_CHORDS.filter((chord) => chord.id.startsWith("spark-"));
    expect(rows.map((chord) => chord.id)).toEqual([
      "spark-1",
      "spark-2",
      "spark-3",
      "spark-4",
      "spark-5",
    ]);
    setHost({ platform: "darwin" } as unknown as FieldHost);
    for (const [at, chord] of rows.entries()) {
      expect(chord).toMatchObject({
        trigger: `super+${at + 5}`,
        label: "Open a pinned spark's chat",
        when: "while a spark is pinned there",
      });
      // kept from a pane, so Settings → Terminal → Keyboard names it
      expect(chord.scope).toBeUndefined();
      const taken = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((digit) =>
        chord.matches?.({
          key: String(digit),
          code: `Digit${digit}`,
          metaKey: true,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
          repeat: false,
        }),
      );
      expect(taken).toEqual([at + 5]);
    }
  });

  it("⌘T is New terminal's — and SAYS when it is kept: in Godview and, since HN-7, in History", () => {
    // the line takes it on the capture phase in those two views alone (composer-line.test.tsx's
    // rows: from a focused pane in Godview and in History, left alone on Canvas)
    expect(PRODUCT_CHORDS.find((chord) => chord.id === "new-terminal")).toMatchObject({
      trigger: "super+t",
      label: "New terminal",
      when: "while Godview or History is the view",
    });
    // a pane's chord to keep, not the desk's: Settings → Terminal → Keyboard names it
    expect(PRODUCT_CHORDS.find((chord) => chord.id === "new-terminal")?.scope).toBeUndefined();
  });

  it("⌘C is the desk's Make a card — Ctrl+C off the Mac — never with ⇧ or ⌥, never the other platform's modifier, and SAYS when it is kept (HN-D3)", () => {
    const key = (init: Partial<KeyboardEvent>) => ({
      key: "c",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      ...init,
    });
    expect(isCopyChord(key({ metaKey: true }), "mac")).toBe(true);
    expect(isCopyChord(key({ key: "C", metaKey: true }), "mac")).toBe(true);
    // Ctrl+C on the Mac is a shell's interrupt; ⇧⌘C and ⌥⌘C are other chords
    expect(isCopyChord(key({ ctrlKey: true }), "mac")).toBe(false);
    expect(isCopyChord(key({ metaKey: true, shiftKey: true }), "mac")).toBe(false);
    expect(isCopyChord(key({ metaKey: true, altKey: true }), "mac")).toBe(false);
    expect(isCopyChord(key({ ctrlKey: true }), "other")).toBe(true);
    expect(isCopyChord(key({ metaKey: true }), "other")).toBe(false);
    expect(isCopyChord(key({ key: "v", metaKey: true }), "mac")).toBe(false);
    expect(PRODUCT_CHORDS.find((chord) => chord.id === "desk-copy")).toMatchObject({
      trigger: "super+c",
      label: "Make a card",
      when: "on the desk, with something selected",
      scope: "desk",
    });
    // kept only over the desk, which no pane is ever on — the one row the deck's keyboard page
    // leaves to Ghostty (terminal-keyboard-model.test.ts)
    expect(PRODUCT_CHORDS.filter((chord) => chord.scope === "desk").map((c) => c.id)).toEqual([
      "desk-copy",
    ]);
  });

  it("hears ⌘K over a focused pane, and the pane never sees it", () => {
    const paneHeard = vi.fn();
    const target = focusedPane(paneHeard);
    const palette = vi.fn();
    const stop = listenForProductChord(isCommandPaletteChord, palette);

    press(target, { key: "k", metaKey: true });
    // An ordinary key still belongs to the pane.
    press(target, { key: "l", metaKey: false });

    expect(palette).toHaveBeenCalledTimes(1);
    expect(paneHeard.mock.calls.map(([event]) => (event as KeyboardEvent).key)).toEqual(["l"]);
    stop();
  });

  it("toggles Settings with ⌘, over a focused pane (ghosttea's open_config never runs)", () => {
    const paneHeard = vi.fn();
    const target = focusedPane(paneHeard);
    const onOpen = vi.fn();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    function Harness(): null {
      useSettingsChord(false, onOpen, vi.fn());
      return null;
    }
    act(() => root?.render(<Harness />));

    press(target, { key: ",", metaKey: true });

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(paneHeard).not.toHaveBeenCalled();
  });

  it("was deaf to ⌘K in the bubble phase — the failure this table fixes", () => {
    // The control: the listener shape ⌘K used to have. A pane that consumes
    // the key leaves a bubble-phase window listener with nothing to hear.
    const target = focusedPane(() => undefined);
    const bubble = vi.fn();
    window.addEventListener("keydown", bubble);
    press(target, { key: "k", metaKey: true });
    window.removeEventListener("keydown", bubble);
    expect(bubble).not.toHaveBeenCalled();
  });
});
