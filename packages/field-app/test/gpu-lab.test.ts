// @vitest-environment node

import { describe, expect, it } from "vitest";
import { CHAT_STATES } from "../src/design-system/chat-fixtures";
import {
  GPU_LAB_GLASS_BY,
  GPU_LAB_MARKS,
  GPU_LAB_MOST_LOAD,
  GPU_LAB_SCENES,
  gpuLabAskOf,
} from "../src/design-system/GpuLab";

// THE GPU PIECES' LAB (GP-0, 2026-12-03): the catalog's page mounts one scene alone where its address asks for the
// lab, and the catalog everywhere else. What an address asks is read here; the scenes themselves are the catalog's own
// plates, held by their own tests.

describe("the GPU pieces' lab reads what a page's address asks of it", () => {
  it("is not asked by the catalog's own address, nor by a scene it does not have", () => {
    expect(gpuLabAskOf("")).toBeNull();
    expect(gpuLabAskOf("?section=chrome")).toBeNull();
    expect(gpuLabAskOf("?lab=godview")).toBeNull();
  });

  it("mounts each scene by its name, by day unless the address says the night", () => {
    for (const scene of GPU_LAB_SCENES) {
      expect(gpuLabAskOf(`?lab=${scene}`)).toEqual({
        scene,
        chat: "list",
        dark: false,
        flatFaces: false,
        marks: "all",
        load: 0,
        pan: false,
        by: "frame",
      });
      expect(gpuLabAskOf(`?lab=${scene}&theme=dark`)?.dark).toBe(true);
      expect(gpuLabAskOf(`?lab=${scene}&faces=flat`)?.flatFaces).toBe(true);
    }
  });

  it("asks for the desk scene — the at-work marks on the catalog's own desk — by day and by night (GP-6e)", () => {
    expect(GPU_LAB_SCENES).toContain("desk");
    expect(gpuLabAskOf("?lab=desk")?.scene).toBe("desk");
    expect(gpuLabAskOf("?lab=desk&theme=dark")).toEqual({
      scene: "desk",
      chat: "list",
      dark: true,
      flatFaces: false,
      marks: "all",
      load: 0,
      pan: false,
      by: "frame",
    });
  });

  it("lays a heavier desk by a count: more notes under the marked ones, none for a word that is no count, 400 at most (GP-9)", () => {
    expect(gpuLabAskOf("?lab=desk&load=120")?.load).toBe(120);
    expect(gpuLabAskOf("?lab=desk&marks=one&load=40")).toMatchObject({ marks: "one", load: 40 });
    expect(gpuLabAskOf("?lab=desk&load=many")?.load).toBe(0);
    expect(gpuLabAskOf("?lab=desk&load=-3")?.load).toBe(0);
    expect(gpuLabAskOf("?lab=desk&load=2.5")?.load).toBe(0);
    expect(gpuLabAskOf("?lab=desk&load=9000")?.load).toBe(GPU_LAB_MOST_LOAD);
    expect(GPU_LAB_MOST_LOAD).toBe(400);
  });

  it("reads the desk's marks apart: none, one moving mark, a waiting ring, a spark's own, the DOM form, and all for a word it does not know (GP-6g, GP-8)", () => {
    expect(GPU_LAB_MARKS).toEqual(["all", "one", "ring", "spark", "none", "dom"]);
    for (const marks of GPU_LAB_MARKS)
      expect(gpuLabAskOf(`?lab=desk&marks=${marks}`)?.marks).toBe(marks);
    expect(gpuLabAskOf("?lab=desk&marks=some")?.marks).toBe("all");
  });

  it("asks for the glass scene: the desk under a steady pan, its glass drawn by the frame, the lens or nobody (LG-2b)", () => {
    expect(GPU_LAB_SCENES).toContain("glass");
    // `seam` (2026-12-07): the over pass's seam alone, a pass that asks for the frame and draws nothing
    expect(GPU_LAB_GLASS_BY).toEqual(["frame", "lens", "none", "seam"]);
    expect(gpuLabAskOf("?lab=glass&pan=1&load=120")).toMatchObject({
      scene: "glass",
      pan: true,
      by: "frame",
      load: 120,
    });
    for (const by of GPU_LAB_GLASS_BY) expect(gpuLabAskOf(`?lab=glass&by=${by}`)?.by).toBe(by);
    // the runner's B arm appends its query to the scene's: the last word for a name is the one read
    expect(gpuLabAskOf("?lab=glass&pan=1&by=lens&by=frame")?.by).toBe("frame");
    expect(gpuLabAskOf("?lab=glass&by=frame&by=lens")?.by).toBe("lens");
    expect(gpuLabAskOf("?lab=desk&marks=one&marks=ring")?.marks).toBe("ring");
    expect(gpuLabAskOf("?lab=glass&by=glass")?.by).toBe("frame");
    expect(gpuLabAskOf("?lab=glass&pan=yes")?.pan).toBe(false);
  });

  it("gives Chat any of its plates' states, and the list for a state it does not know", () => {
    for (const state of CHAT_STATES)
      expect(gpuLabAskOf(`?lab=chat&state=${state}`)?.chat).toBe(state);
    expect(gpuLabAskOf("?lab=chat&state=nowhere")?.chat).toBe("list");
  });
});
