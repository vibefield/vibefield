import { mark } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { cloneMap, fromOutline, ideaOf, order, seeder } from "../src/model";
import { layTrees, treeOf } from "../src/ops";
import {
  countPieces,
  htmlOf,
  inkPieceOf,
  outlineOf,
  type Piece,
  plainOf,
  readClipPiece,
  readPaste,
  sameWords,
  treesFromHtml,
  treesFromText,
} from "../src/outline";

const shape = (trees: readonly Piece[]): unknown =>
  trees.map((t) =>
    t.kids.length > 0
      ? [t.ring ? `*${t.text}` : t.text, shape(t.kids)]
      : t.ring
        ? `*${t.text}`
        : t.text,
  );
const OCEAN = ["Ocean", [["tides", ["*flow", "ebb"]], "swell"]];

describe("what a copy carries", () => {
  const map = fromOutline("water\n  Ocean\n    tides\n      flow*\n      ebb\n    swell", 1);
  const ocean = 2;

  it("a Markdown list: two spaces a level, a keeper in bold, a line through in ~~", () => {
    const work = cloneMap(map);
    const ebb = ideaOf(work, 5);
    ebb.ink = mark(ebb.ink, 0, 3, { strike: true });
    expect(plainOf([treeOf(work, ocean)])).toBe(
      ["- Ocean", "  - tides", "    - **flow**", "    - ~~ebb~~", "  - swell"].join("\n"),
    );
  });

  it("or an indented outline, a tab a level, the words alone", () => {
    expect(plainOf([treeOf(map, ocean)], "tabs")).toBe(
      "Ocean\n\ttides\n\t\tflow\n\t\tebb\n\tswell",
    );
  });

  it("what Markdown would read as its own is escaped, and read back as it was written", () => {
    const odd = fromOutline(
      "c\n  1. first *star* [x] <b>\n  # not a heading\n  - dash\n  a_b ~ `code`",
      1,
    );
    const md = plainOf(ideaOf(odd, odd.root).kids.map((id) => treeOf(odd, id)));
    expect(md.split("\n")).toEqual([
      "- 1\\. first \\*star\\* \\[x\\] \\<b>",
      "- \\# not a heading",
      "- \\- dash",
      "- a_b \\~ \\`code\\`",
    ]);
    expect(treesFromText(md).map((t) => t.text)).toEqual([
      "1. first *star* [x] <b>",
      "# not a heading",
      "- dash",
      "a_b ~ `code`",
    ]);
  });

  it("a rich list: nested lists, a keeper in strong, the marks as u, s and mark, the words escaped", () => {
    const work = cloneMap(map);
    const tides = ideaOf(work, 3);
    tides.ink = mark(mark(tides.ink, 0, 2, { underline: true }), 2, 5, { highlight: "yellow" });
    const swell = ideaOf(work, 6);
    swell.ink = { ...swell.ink, text: "a<b&c" };
    expect(htmlOf([treeOf(work, ocean)])).toBe(
      '<meta charset="utf-8"><ul><li>Ocean<ul><li><u>ti</u><mark>des</mark><ul><li><strong>flow</strong></li><li>ebb</li></ul></li><li>a&lt;b&amp;c</li></ul></li></ul>',
    );
  });

  it("the Outline an agent reads is the whole map as that Markdown list, an empty line where a list starts", () => {
    const lists = fromOutline("c\n  a\n    one\n    two\n    -\n    three*\n  ", 1);
    expect(outlineOf(lists)).toBe("- c\n  - a\n    - one\n    - two\n\n    - **three**");
  });
});

describe("what a paste reads", () => {
  it("a Markdown list, a tabbed outline, spaces, bullets, numbers and tasks: the same ideas", () => {
    const want = OCEAN;
    for (const text of [
      "- Ocean\n  - tides\n    - **flow**\n    - ebb\n  - swell",
      "Ocean\n\ttides\n\t\t**flow**\n\t\tebb\n\tswell",
      "Ocean\n    tides\n        __flow__\n        ebb\n    swell",
      "* Ocean\r\n  + tides\r\n    1. **flow**\r\n    2) ebb\r\n  • swell\r\n",
      "- [ ] Ocean\n  - [x] tides\n    - **flow**\n    - ebb\n  - swell",
    ])
      expect(shape(treesFromText(text)), JSON.stringify(text)).toEqual([want]);
  });

  it("Markdown headings are levels, and a list under a heading stands under it", () => {
    const text = "## Ocean\n\n### tides\n- **flow**\n- ebb\n\n### swell\n";
    expect(shape(treesFromText(text))).toEqual([OCEAN]);
  });

  it("skips blank lines, rules and fences; a line goes at most one level deeper than the one before", () => {
    expect(shape(treesFromText("a\n\n---\n```\ncode line\n```\n\t\t\tdeep\n> quoted"))).toEqual([
      "a",
      ["code line", ["deep"]],
      "quoted",
    ]);
    expect(treesFromText("  \n\n")).toEqual([]);
  });

  it("links keep their words, a whole struck line is struck, long words are cut at an idea's most", () => {
    const [a, b, c] = treesFromText(
      `[the docs](https://example.com) and ![alt](x.png)\n~~gone~~\n${"x".repeat(900)}`,
    );
    expect(a?.text).toBe("the docs and alt");
    expect([b?.text, b?.strike]).toEqual(["gone", true]);
    expect(c?.text.length).toBe(400);
  });

  it("a rich list: items, lists inside items, and a word processor's list set beside an item", () => {
    const notes =
      "<ul><li>Ocean<ul><li>tides<ul><li><b>flow</b></li><li>ebb</li></ul></li><li>swell</li></ul></li></ul>";
    expect(shape(treesFromHtml(notes))).toEqual([OCEAN]);
    // a word processor wraps all it copies in a b set back to normal, sets a list beside its item, and bolds by a span's weight
    const docs =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><ul><li dir="ltr"><p><span style="font-weight:400">Ocean</span></p></li>' +
      '<ul><li><p><span>tides</span></p></li><ul><li><p><span style="font-weight:700">flow</span></p></li><li><p><span>ebb</span></p></li></ul>' +
      "<li><p><span>swell</span></p></li></ul></ul></b>";
    expect(shape(treesFromHtml(docs))).toEqual([OCEAN]);
  });

  it("reads markup as text alone: entities undone, scripts, styles and comments left out, end tags that are missing", () => {
    const html =
      "<style>li{color:red}</style><!-- <li>no</li> --><ol><li>a &amp; b &lt;c&gt; &#233;&nbsp;d<script>alert(1)</script><li>two<br>lines<li><em>half</em> <b>bold</b></ol>";
    const trees = treesFromHtml(html);
    expect(trees.map((t) => t.text)).toEqual(["a & b <c> é d", "two lines", "half bold"]);
    expect(trees.map((t) => t.ring)).toEqual([false, false, false]);
    expect(treesFromHtml("<p>no list here</p>")).toEqual([]);
    expect(treesFromHtml("<ul><li><<<</li><li>ok</ul")).toHaveLength(2);
  });

  it("takes a map's own piece first, then a rich list, then the text", () => {
    const piece = {
      text: "- a",
      map: [{ text: "a", marks: "", ring: true, fold: false, brk: false, kids: [] }],
    };
    expect(readPaste({ plain: "- a", html: "<ul><li>other</li></ul>", piece }).how).toBe("kept");
    expect(readPaste({ plain: "x", html: "<ul><li>other</li></ul>" })).toMatchObject({
      how: "list",
    });
    expect(readPaste({ plain: "- x\n  - y", html: "<p>x</p>" }).how).toBe("md");
    expect(readPaste({ plain: "x\n\ty" }).how).toBe("indent");
    expect(readPaste({ plain: "x\ny" }).how).toBe("lines");
    expect(readPaste({ plain: "x\ny" }).trees).toHaveLength(2);
  });

  it("a piece's flavour is read as a stranger's", () => {
    const map = fromOutline("c\n  a*\n    b", 1);
    const trees = [treeOf(map, 2)];
    const json = JSON.stringify({ text: plainOf(trees), map: trees });
    const back = readClipPiece(json);
    expect(shape(back?.map ?? [])).toEqual([["*a", ["b"]]]);
    expect(countPieces(back?.map ?? [])).toBe(2);
    // a note's piece is words with marks, and no branches
    const note = readClipPiece('{"text":"hello","marks":"5:8"}');
    expect(inkPieceOf(note)).toEqual({ text: "hello", marks: "5:8" });
    expect(inkPieceOf(back)).toBeUndefined();
    for (const bad of [undefined, "", "{", "[]", '{"map":[]}', "7"])
      expect(readClipPiece(bad)).toBeUndefined();
    expect(readClipPiece('{"text":"t","map":[{"text":"ok"},{"no":1},7]}')?.map).toHaveLength(1);
    expect(sameWords("a\r\nb\n", "a\nb")).toBe(true);
  });

  it("a copy laid again is the same branch: its words, marks, rings, lists and folds, in a fresh hand", () => {
    const map = fromOutline("c\n  a*\n    one\n    -\n    two\n  b", 1);
    const a = ideaOf(map, 2);
    a.ink = mark(a.ink, 0, 1, { highlight: "yellow" });
    a.fold = true;
    const trees = [treeOf(map, 2)];
    const back = readClipPiece(JSON.stringify({ text: plainOf(trees), map: trees }));
    const laid = layTrees(map, 5, back?.map ?? [], undefined, seeder(9));
    expect(laid.count).toBe(3);
    const copy = ideaOf(map, laid.made[0] as number);
    expect([copy.ink.text, copy.ring, copy.fold, copy.parent]).toEqual(["a", true, true, 5]);
    expect(copy.ink.marks).toEqual(a.ink.marks);
    expect(copy.ink.seeds).not.toEqual(a.ink.seeds);
    expect(copy.kids.map((k) => [ideaOf(map, k).ink.text, ideaOf(map, k).brk])).toEqual([
      ["one", false],
      ["two", true],
    ]);
    expect(order(map)).toHaveLength(8);
  });
});
