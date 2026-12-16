import { describe, expect, it } from "vitest";
import {
  type CalloutSize,
  INSPECT,
  layInspect,
  nextLit,
} from "../src/frame/cards/inspect/inspect-layout";

// WHERE THE INSPECT STANDS (CF-D4 (a); DESIGN.md §8 "Picking one up"): the callouts down the left, the last mark's the
// highest, the card in the middle, its maker's word on its right, and what gives way where the window does not hold them.

const LIVE: CalloutSize = { height: 17 + 148 + 23, picture: 148 };
const WORDS: CalloutSize = { height: 17 + 91 + 23, picture: 91 };
const bottom = (tops: readonly number[], sizes: readonly CalloutSize[]): number =>
  Math.max(...tops.map((top, i) => top + (sizes[i]?.height ?? 0)));

describe("in a window that holds it all", () => {
  it("stands the callouts 72 in, 300 wide, from 186 down and 20 apart, the last mark's the highest", () => {
    const at = layInspect({ width: 1180, height: 780 }, [LIVE, WORDS]);
    expect(at).toMatchObject({ tells: "pictures", left: 72, width: 300 });
    expect(at.tops).toEqual([186 + WORDS.height + 20, 186]);
    expect(at.card).toEqual({ middle: { x: 590, y: 398 }, scale: 2.4 });
    // the lines end level with the callouts' names, clear of their right side
    expect(at.ends).toEqual(at.tops.map((top) => ({ x: 386, y: top + 8.5 })));
    // the maker's word stands 66 off the card's side
    expect(at.word).toMatchObject({ left: 800, small: false });
  });

  it("stands a lone callout at 186, its picture as tall as it likes", () => {
    const at = layInspect({ width: 1180, height: 780 }, [LIVE]);
    expect(at.tops).toEqual([186]);
    expect(at.picture).toBe(INSPECT.picture.most);
  });
});

describe("a stack too tall for its window", () => {
  it("begins higher, and cuts its pictures down together until it fits", () => {
    const four = [LIVE, LIVE, LIVE, LIVE];
    const win = { width: 1180, height: 780 };
    const at = layInspect(win, four);
    expect(at.tells).toBe("pictures");
    expect(at.picture).toBeLessThan(138);
    expect(at.picture).toBeGreaterThanOrEqual(INSPECT.picture.least);
    // drawn again at that height, it fits: under the window's top, and over its foot
    const cut = four.map((size) => ({
      height: size.height - size.picture + at.picture + 10,
      picture: at.picture + 10,
    }));
    const again = layInspect(win, cut);
    expect(again.picture).toBe(at.picture);
    expect(again.tops).toEqual(at.tops);
    expect(Math.min(...again.tops)).toBeGreaterThanOrEqual(INSPECT.highest);
    expect(bottom(again.tops, cut)).toBeLessThanOrEqual(win.height - INSPECT.foot);
  });

  it("leaves its pictures once they would be too small, and is the same whether they are still drawn or gone", () => {
    const win = { width: 1180, height: 620 };
    const at = layInspect(win, [LIVE, LIVE, LIVE, LIVE]);
    expect(at).toMatchObject({ tells: "lines", picture: 0 });
    const gone = Array.from({ length: 4 }, () => ({ height: 40, picture: 0 }));
    expect(layInspect(win, gone)).toEqual(at);
  });

  it("stands the card alone over its marks' names where the window is too short for its lines", () => {
    const at = layInspect({ width: 1180, height: 320 }, [LIVE, LIVE, LIVE, LIVE]);
    expect(at).toMatchObject({ tells: "names", word: null, tops: [], ends: [] });
    expect(at.names).toBe(at.card.middle.y + 84 * at.card.scale + 16);
  });
});

describe("a narrow window", () => {
  const sizes = [LIVE, WORDS];
  it("under 1080, stands the callouts at 24 and 240 wide, and keeps the card 40 from them", () => {
    const at = layInspect({ width: 1079, height: 780 }, sizes);
    expect(at).toMatchObject({ tells: "pictures", left: 24, width: 240 });
    for (const width of [1440, 1180, 1080, 1079, 1000, 900, 899, 860, 800, 720]) {
      const each = layInspect({ width, height: 780 }, sizes);
      const side = each.card.middle.x - 60 * each.card.scale;
      expect(side, `${width}`).toBeGreaterThanOrEqual(each.left + each.width + 40);
      expect(side + 288, `${width}`).toBeLessThanOrEqual(width);
    }
    // in the middle while there is room, and to the right of it once there is not
    expect(layInspect({ width: 1000, height: 780 }, sizes).card.middle.x).toBe(500);
    expect(layInspect({ width: 800, height: 780 }, sizes).card.middle.x).toBe(448);
  });

  it("under 900 the callouts leave their pictures, and under 720 the card stands alone in the middle", () => {
    const tells = (width: number) => layInspect({ width, height: 780 }, sizes).tells;
    expect([900, 899, 720, 719].map(tells)).toEqual(["pictures", "lines", "lines", "names"]);
    expect(layInspect({ width: 700, height: 780 }, sizes).card.middle.x).toBe(350);
  });

  it("says the maker's word only where it has room, smaller where it has little, never past the window", () => {
    for (const width of [1440, 1180, 1000, 860, 800, 760, 720]) {
      const { word, card } = layInspect({ width, height: 780 }, sizes);
      if (word === null) continue;
      expect(word.left).toBeGreaterThanOrEqual(card.middle.x + 144 + 40);
      expect(word.left + word.width).toBeLessThanOrEqual(width - 24);
      expect(word.width).toBeGreaterThanOrEqual(INSPECT.word.least);
    }
    expect(layInspect({ width: 800, height: 780 }, sizes).word).toMatchObject({ small: true });
    expect(layInspect({ width: 720, height: 780 }, sizes).word).toBeNull();
  });
});

describe("↑ and ↓ walk the callouts as they stand", () => {
  it("down from the last mark's, the highest, and round; with none lit, from the end the key comes from", () => {
    expect(nextLit(3, -1, "ArrowDown")).toBe(2);
    expect(nextLit(3, 2, "ArrowDown")).toBe(1);
    expect(nextLit(3, 0, "ArrowDown")).toBe(2);
    expect(nextLit(3, -1, "ArrowUp")).toBe(0);
    expect(nextLit(3, 0, "ArrowUp")).toBe(1);
    expect(nextLit(3, 2, "ArrowUp")).toBe(0);
    expect(nextLit(1, 0, "ArrowDown")).toBe(0);
    expect(nextLit(0, -1, "ArrowDown")).toBe(-1);
  });
});
