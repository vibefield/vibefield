// @vitest-environment happy-dom
/**
 * SA-3 (2026-12-24) — HOW WIDE THE SPARKS' ROW IS, as the head's centre hears it (`frame/sparks/row-width.ts`;
 * DESIGN.md §8 "The head"). The one who draws the row says a number; a reader in script hears it through the hook and
 * a stylesheet through `--vf-sparks-row-width` on the document. What gives way to it is each reader's own test: the
 * pill's room in `head.test`, Godview's circles in `godview-head.test`.
 */

import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publishSparksRowWidth, useSparksRowWidth } from "../src/frame/sparks/row-width";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The number a stylesheet reads, as the document carries it ("" while there is none). */
const inCss = (): string =>
  document.documentElement.style.getPropertyValue("--vf-sparks-row-width");

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  act(() => publishSparksRowWidth(0));
});

/** Two readers in script, as the pill's side and a later piece of the head are. */
function Readers(): ReactElement {
  return (
    <>
      <output>{useSparksRowWidth()}</output>
      <Second />
    </>
  );
}
function Second(): ReactElement {
  return <output>{useSparksRowWidth()}</output>;
}
const read = (): (string | null)[] =>
  [...host.querySelectorAll("output")].map((reader) => reader.textContent);
const mount = (): void => {
  root = createRoot(host);
  act(() => root?.render(<Readers />));
};

describe("the sparks' row's width, as the head's centre hears it", () => {
  it("is 0 while nobody draws the row, and the document carries no number, so a sheet's own fallback stands", () => {
    mount();
    expect(read()).toEqual(["0", "0"]);
    expect(inCss()).toBe("");
  });

  it("is one number said twice: every reader in script is drawn again, and the document carries the same px", () => {
    mount();
    act(() => publishSparksRowWidth(192));
    expect(read()).toEqual(["192", "192"]);
    expect(inCss()).toBe("192px");
    // a call joins the five stars: its pill widens the row
    act(() => publishSparksRowWidth(312));
    expect(read()).toEqual(["312", "312"]);
    expect(inCss()).toBe("312px");
  });

  it("stands for a reader that mounts after it was said", () => {
    act(() => publishSparksRowWidth(116));
    mount();
    expect(read()).toEqual(["116", "116"]);
  });

  it("goes back to nothing with the last star: 0 in script, and no number left on the document", () => {
    mount();
    act(() => publishSparksRowWidth(40));
    act(() => publishSparksRowWidth(0));
    expect(read()).toEqual(["0", "0"]);
    expect(inCss()).toBe("");
    expect(document.documentElement.getAttribute("style") ?? "").not.toContain("sparks-row");
  });

  it("the same number said again touches nothing: the document's style is not written a second time", async () => {
    act(() => publishSparksRowWidth(192));
    let writes = 0;
    const watch = new MutationObserver((records) => {
      writes += records.length;
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    // the row's owner draws again without a change in what stands in it
    act(() => publishSparksRowWidth(192));
    await Promise.resolve();
    writes += watch.takeRecords().length;
    expect(writes).toBe(0);
    // and the watch does hear a real change, so the 0 above is one that was counted
    act(() => publishSparksRowWidth(230));
    await Promise.resolve();
    writes += watch.takeRecords().length;
    watch.disconnect();
    expect(writes).toBeGreaterThan(0);
  });
});
