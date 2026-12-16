/** The pictures row's judgement (testing/smoke-pictures.ts): a print on the screen has its picture. */
import { describe, expect, it } from "vitest";
import { judgePictures } from "../src/testing/smoke-pictures";

describe("the print's picture (2026-12-16)", () => {
  it("holds when every picture asked for is drawn", () => {
    expect(judgePictures({ ready: 1, loading: 0, failed: 0 }, true)).toEqual([]);
    expect(judgePictures({ ready: 2, loading: 0, failed: 0 }, false)).toEqual([]);
  });

  it("fails for one that did not come, one still on its way, and a print that never asked", () => {
    expect(judgePictures({ ready: 1, loading: 0, failed: 1 }, true)).toHaveLength(1);
    expect(judgePictures({ ready: 1, loading: 1, failed: 0 }, false)).toHaveLength(1);
    expect(judgePictures({ ready: 0, loading: 0, failed: 0 }, true)).toHaveLength(1);
    expect(judgePictures(null, true)).toHaveLength(1);
  });

  it("lets a desk whose prints may be out of sight ask for none", () => {
    expect(judgePictures({ ready: 0, loading: 0, failed: 0 }, false)).toEqual([]);
  });
});
