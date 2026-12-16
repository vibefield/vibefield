// @vitest-environment happy-dom
/**
 * CF-6 — MAKE A CARD ON A GODVIEW PANE (DESIGN.md §8 "Make a card, in Godview and in Chat"; `godview/pane-card/`). The
 * paper card stands bare, at 0.82, first in the band's own verbs' row — the views package's markup, mounted here whole
 * and never patched — so it comes and goes with the verbs; a press keeps the terminal's keyboard and deals the pane's
 * session's card from the pane's box: an agent's from the deck's facts, a shell's from the session. A card says what a
 * session is, never what it is doing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PANE_NARROW_ATTRIBUTE,
  PaneFrame,
  type PaneFrameAgent,
  type PaneFrameVerbs,
} from "@vibefield/puppeteer-views";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardsStore } from "../src/frame/cards/cards-store";
import { linePanesOf } from "../src/godview/line-panes";
import { dealPaneCard, PaneMakeCard } from "../src/godview/pane-card/PaneMakeCard";
import { paneCardSession, programName } from "../src/godview/pane-card/pane-card";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-16T09:00:00.000Z");
const VERBS: PaneFrameVerbs = {
  stop: () => ({ accepted: true }),
  resume: () => undefined,
  zoom: () => undefined,
};
/** A working agent, with every fact the band draws: its state, its context share and its clock never reach a card. */
const CLAUDE: PaneFrameAgent = {
  providerId: "claude",
  providerLabel: "Claude Code",
  status: "working",
  alive: true,
  statusSince: "2026-12-16T08:58:00.000Z",
  title: "Card stocks",
  project: "vibe-field",
  cwd: "/Users/me/vibe-field",
  model: "Opus 4.5",
  effort: { value: "high", configured: false },
  contextPercent: 62,
};

class StillResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const mounted: { root: Root; host: HTMLElement }[] = [];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
});

afterEach(() => {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  for (const card of cardsStore.snapshot().cards) cardsStore.remove(card.id);
  vi.unstubAllGlobals();
});

/** A pane as ghosttea lays one out, its terminal's input focused, with the shipping frame and Make a card in it, as the
 * deck's frame slot mounts them. */
function mountPane(agent: PaneFrameAgent | undefined, exited = false): HTMLElement {
  const host = document.createElement("div");
  host.className = "vf-deck-framed";
  document.body.append(host);
  const pane = document.createElement("div");
  pane.className = "ghostty-pane";
  pane.dataset.paneId = "pane-1";
  pane.getBoundingClientRect = () => new DOMRect(590, 52, 590, 640);
  const input = document.createElement("textarea");
  pane.append(input);
  host.append(pane);
  input.focus();
  const root = createRoot(host.appendChild(document.createElement("div")));
  mounted.push({ root, host });
  const session = { id: "pty-1", exited, cwd: "/Users/me/rosetta" };
  act(() =>
    root.render(
      <>
        <PaneFrame
          pane={pane}
          session={session}
          {...(agent === undefined ? {} : { agent })}
          zoomed={false}
          nowMs={NOW}
          verbs={VERBS}
        />
        <PaneMakeCard
          pane={pane}
          agent={agent !== undefined}
          onMake={() =>
            dealPaneCard(pane, {
              session,
              agent,
              ...(agent === undefined ? {} : { run: "run-1" }),
              executable: "/bin/zsh",
              desktop: "MacBook Pro",
            })
          }
        />
      </>,
    ),
  );
  return pane;
}

const button = (pane: HTMLElement): HTMLButtonElement => {
  const found = pane.querySelector<HTMLButtonElement>(".vf-pane-card");
  if (found === null) throw new Error("no Make a card on the pane");
  return found;
};

describe("Make a card stands among a pane's verbs (CF, 2026-12-16)", () => {
  it("stands inside the band's own verbs' row, first, bare: the paper card at 0.82, named Make a card", () => {
    const pane = mountPane(CLAUDE);
    const make = button(pane);
    const verbs = pane.querySelector(".vf-pane-verbs");
    expect(make.parentElement).toBe(verbs);
    expect(make.getAttribute("aria-label")).toBe("Make a card");
    expect(make.getAttribute("title")).toBe("Make a card");
    expect(make.textContent).toBe("");
    const paper = make.querySelector<HTMLElement>(".vf-paper-card");
    expect(paper?.dataset.size).toBe("band");
    // an agent's card is printed on the film
    expect(paper?.dataset.stock).toBe("holo");
    // the package's verbs are still all there, its own
    expect(verbs?.querySelectorAll(".vf-pane-verb").length).toBeGreaterThan(0);
    const css = readFileSync(
      join(import.meta.dirname, "../src/godview/pane-card/pane-card.css"),
      "utf8",
    );
    // first in the row, so it stands before the verbs whatever order the package inserts its own in
    expect(css).toMatch(/\.vf-pane-card \{[^}]*order: -1;[^}]*pointer-events: auto;/su);
  });

  it("wears a plain terminal's black on a shell's pane, and stays on an ended pane and a narrow one", () => {
    const shell = mountPane(undefined);
    expect(button(shell).querySelector<HTMLElement>(".vf-paper-card")?.dataset.stock).toBe("black");
    const ended = mountPane({ ...CLAUDE, alive: false, status: "idle" }, true);
    // an ended agent's pane shows resume, and Make a card beside it
    expect(ended.querySelector(".vf-pane-verb.is-resume")).not.toBeNull();
    expect(button(ended).parentElement?.classList.contains("vf-pane-verbs")).toBe(true);
    act(() => ended.setAttribute(PANE_NARROW_ATTRIBUTE, ""));
    expect(button(ended).parentElement?.classList.contains("vf-pane-verbs")).toBe(true);
  });

  it("keeps the terminal's keyboard and does not choose the pane: the press's pointer-down is the verbs' own", () => {
    const pane = mountPane(CLAUDE);
    const input = pane.querySelector("textarea");
    const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      button(pane).dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("deals the agent's card from the pane's box, and a second press lifts it and deals nothing", () => {
    const pane = mountPane(CLAUDE);
    act(() => button(pane).click());
    const [card] = cardsStore.snapshot().cards;
    expect(card).toMatchObject({
      title: "Card stocks",
      origin: { view: "godview", place: "vibe-field", how: "copy" },
      faces: [
        {
          id: "live",
          type: "session",
          who: "agent",
          handle: "vibe-field",
          run: "run-1",
          terminal: "pty-1",
          agent: "claude",
          project: "vibe-field",
          model: "Opus 4.5",
          effort: "high",
        },
      ],
    });
    expect(cardsStore.snapshot().arriving.get(card?.id ?? "")).toEqual({
      left: 590,
      top: 52,
      width: 590,
      height: 640,
    });
    act(() => button(pane).click());
    expect(cardsStore.snapshot().cards).toHaveLength(1);
    expect(cardsStore.snapshot().nudged?.id).toBe(card?.id);
  });
});

describe("what a pane's card names (pane-card.ts)", () => {
  it("names an agent's session as the line names its pane, with what it is and nothing of what it is doing", () => {
    const session = { id: "pty-1", cwd: "/Users/me/rosetta" };
    const made = paneCardSession({ session, agent: CLAUDE, run: "run-1" });
    expect(made).toEqual({
      who: "agent",
      handle: "vibe-field",
      terminal: "pty-1",
      agent: "claude",
      run: "run-1",
      title: "Card stocks",
      project: "vibe-field",
      model: "Opus 4.5",
      effort: "high",
    });
    // the line's own name for the pane: one rule
    const [line] = linePanesOf(
      [{ id: "pane-1", session }],
      new Map([["pty-1", CLAUDE]]),
      undefined,
    );
    expect(made.who === "agent" ? made.handle : "").toBe(line?.name);
    // another desktop's agent has no run here: its card is still made, named by its handle
    const elsewhere = paneCardSession({ session, agent: { ...CLAUDE, title: "  " } });
    expect(elsewhere).not.toHaveProperty("run");
    expect(elsewhere).not.toHaveProperty("title");
  });

  it("names a shell by its folder as the badge does, the desktop it runs on and its program", () => {
    expect(
      paneCardSession({
        session: { id: "pty-2", cwd: "/Users/me/rosetta/" },
        executable: "/bin/zsh",
        desktop: "MacBook Pro",
      }),
    ).toEqual({
      who: "terminal",
      terminal: "pty-2",
      folder: "rosetta",
      desktop: "MacBook Pro",
      shell: "zsh",
    });
    // a fresh split that has said no folder yet: the one the deck remembers, as the badge does
    expect(
      paneCardSession({ session: { id: "pty-3", cwd: null }, fallbackCwd: "/Users/me/vibe-field" }),
    ).toEqual({ who: "terminal", terminal: "pty-3", folder: "vibe-field" });
    expect(programName("/opt/homebrew/bin/fish")).toBe("fish");
    expect(programName("C:\\Windows\\System32\\cmd.exe")).toBe("cmd");
    expect(programName("")).toBeUndefined();
  });
});
