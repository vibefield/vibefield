// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { WizardShellView } from "../src/boot/onboarding/wizard-ui";
import { pourDisc, VaultPour } from "../src/setup/storage-picture/VaultPour";

// VS (2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step") — where a new person's data will live, right
// after their name: the step in a new person's words, its picture poured in, choosing the drive, importing an
// existing vault, the holds while the work runs, and what a window made again after it reads.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const POUR_CSS = readFileSync(
  join(process.cwd(), "src/setup/storage-picture/vault-pour.css"),
  "utf8",
);

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

function show(element: ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <WizardShellView dark={false} onToggleTheme={() => undefined}>
        {element}
      </WizardShellView>,
    ),
  );
  return container;
}

describe("the Storage step's picture, poured in (VS-D16 (b))", () => {
  it("names the six kinds in the key, in words a new person knows, and hides the drawing itself", () => {
    const at = show(<VaultPour drive="This Mac" />);
    const key = Array.from(at.querySelectorAll(".vf-pour-key li")).map((li) => li.textContent);
    expect(key).toEqual(["Conversations", "Apps", "Pages", "Notes", "Pictures", "App data"]);
    for (const drawing of at.querySelectorAll(".vf-pour-art, .vf-pour-discs, .vf-pour-plate")) {
      expect(drawing.getAttribute("aria-hidden")).toBe("true");
    }
    expect(at.querySelector(".vf-pour-plate")?.textContent).toBe("This Mac");
    expect(at.textContent).not.toMatch(/board|spark|history|your work/iu);
  });

  it("stands ten discs part of the way down their lines into the box's mouth, smaller as they go", () => {
    const at = show(<VaultPour drive="Studio SSD" />);
    const discs = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc"));
    expect(discs).toHaveLength(10);
    expect(new Set(discs.map((disc) => disc.dataset.kind))).toEqual(
      new Set(["conversations", "apps", "pages", "notes", "pictures", "appData"]),
    );
    // the first stands .06 of the way from (96, 14) to the mouth (280, 106), at 0.97 of its size
    const first = pourDisc(0, { x: 96, y: 14 });
    expect(first.x).toBeCloseTo(107.04);
    expect(first.y).toBeCloseTo(19.52);
    expect(first.scale).toBeCloseTo(0.97);
    expect(discs[0]?.style.getPropertyValue("--vf-pour-x")).toBe(`${first.x}px`);
    // the fifth stands .7 of the way, at 0.65; the sixth starts again at .06
    expect(pourDisc(4, { x: 70, y: 34 }).scale).toBeCloseTo(0.65);
    expect(pourDisc(5, { x: 330, y: 22 }).scale).toBeCloseTo(0.97);
    // one after another, 90ms apart, as the Devices step's constellation arrives
    expect(discs.map((disc) => disc.style.getPropertyValue("--vf-pour-delay"))).toEqual(
      Array.from({ length: 10 }, (_, index) => `${index * 90}ms`),
    );
  });

  it("arrives once on the island curve and stands; with reduced motion it stands from the first frame", () => {
    // §6's loop law: a picture that only shows never loops
    expect(POUR_CSS).not.toMatch(/infinite|alternate/u);
    expect(POUR_CSS).toMatch(
      /\.vf-pour-disc \{[^}]*animation: vf-pour-fall 640ms var\(--vf-ease-island\) var\(--vf-pour-delay\) backwards;/u,
    );
    const reduced = POUR_CSS.slice(POUR_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.vf-pour-disc \{\s*animation: none;/u);
    // no colour of its own: every colour is a token
    expect(POUR_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/iu);
  });

  it("lights a kind's own discs while its name is pointed at", () => {
    const at = show(<VaultPour drive="This Mac" />);
    const apps = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-key li"))[1];
    act(() => apps?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    act(() => apps?.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false })));
    const dim = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc[data-dim]"));
    const lit = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc:not([data-dim])"));
    expect(lit.map((disc) => disc.dataset.kind)).toEqual(["apps", "apps"]);
    expect(dim).toHaveLength(8);
    act(() => apps?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true })));
    act(() => apps?.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false })));
    expect(at.querySelectorAll(".vf-pour-disc[data-dim]")).toHaveLength(0);
  });
});
