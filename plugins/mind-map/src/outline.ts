// THE MAP AS WORDS — what a copy carries, what a paste reads, and what an agent reads. Pure: no DOM (a rich list is
// read by a small reader of its own, so pasted markup is never made into a document).
//
// A COPY is one write of three (WW-D13 a): the words as a MARKDOWN LIST — two spaces a level, a keeper in bold, a line
// through in ~~ — which is also the map's Outline face; a RICH LIST for a word processor (nested lists; strong, u, s,
// mark); and the PIECE, the branch itself with its marks, rings, lists and folds, which only another map reads. A
// PASTE reads, in this order: a piece; a rich list's items (a notes app, a word processor, a web page); then the
// text's lines — a tab or an indent, a Markdown bullet, number or heading is a level; a whole bold item is a keeper.

import {
  decodeMarks,
  highlightOf,
  type InkPiece,
  strikeOf,
  underlineOf,
} from "@vibefield/plugin-sdk/desk";
import { IDEA_TEXT_MAX } from "./ids";
import { ideaOf, type MindMap } from "./model";

/** An idea lifted with what stands under it: its words and their marks as a cell keeps them (never its seeds). */
export interface Piece {
  readonly text: string;
  readonly marks: string;
  readonly ring: boolean;
  readonly fold: boolean;
  brk: boolean;
  /** A whole line struck through (a Markdown `~~item~~`), for a piece read from text. */
  readonly strike?: boolean;
  readonly kids: Piece[];
  /** The idea it was lifted from (a copy made by a drag glides on from where that idea was). */
  readonly src?: number;
}

/** What a piece's flavour holds on the clipboard: the words (so a note reads it as words) and the branches. */
export interface ClipPiece {
  readonly text: string;
  readonly marks?: string;
  readonly map?: Piece[];
}

const escHtml = (s: string): string =>
  s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
/** Words as one line of an idea: every run of space a space, cut at an idea's most. */
export const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, IDEA_TEXT_MAX);
const tidy = (s: string): string => s.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
/** Are two texts the same words (line ends and the last line's end aside)? */
export const sameWords = (a: string, b: string): boolean => tidy(a) === tidy(b);

interface Run {
  text: string;
  readonly strike: boolean;
  readonly underline: boolean;
  readonly highlight: boolean;
}
/** A piece's words in runs that share their marks (a line through, a line under, the highlighter). */
function runsOf(t: Pick<Piece, "text" | "marks">): Run[] {
  const marks = t.marks === "" ? undefined : decodeMarks(t.marks, t.text);
  const out: Run[] = [];
  for (let i = 0; i < t.text.length; i += 1) {
    const m = marks?.[i] ?? 0;
    const strike = strikeOf(m) !== 0;
    const underline = underlineOf(m) !== 0;
    const highlight = highlightOf(m) !== 0;
    const last = out[out.length - 1];
    if (
      last !== undefined &&
      last.strike === strike &&
      last.underline === underline &&
      last.highlight === highlight
    )
      last.text += t.text[i];
    else out.push({ text: t.text[i] as string, strike, underline, highlight });
  }
  return out;
}

/**
 * An idea's words as Markdown: what Markdown would read as its own escaped, a keeper in bold, a line through in ~~
 * (GFM's). The underline and the highlighter have no Markdown: they ride in the rich list and the piece.
 */
function mdWords(t: Piece): string {
  let s = runsOf(t)
    .map((r) => {
      const x = r.text.replace(/([\\`*~[\]<])/g, "\\$1");
      return r.strike && x.trim() !== "" ? `~~${x}~~` : x;
    })
    .join("");
  s = s.replace(/^(#{1,6}|[>+-])(?=\s|$)/, "\\$1").replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");
  return t.ring && s !== "" ? `**${s}**` : s;
}

/** THE WORDS A COPY CARRIES (WW-D13): a Markdown list, two spaces a level — or (`tabs`) an indented outline, a tab a level. */
export function plainOf(trees: readonly Piece[], fmt: "md" | "tabs" = "md"): string {
  const out: string[] = [];
  const walk = (t: Piece, d: number): void => {
    out.push(
      fmt === "md" ? `${"  ".repeat(d)}- ${mdWords(t)}` : `${"\t".repeat(d)}${oneLine(t.text)}`,
    );
    for (const k of t.kids) walk(k, d + 1);
  };
  for (const t of trees) walk(t, 0);
  return out.join("\n");
}

/** The rich list beside it: nested lists, a keeper in strong, the marks as u, s and mark. */
export function htmlOf(trees: readonly Piece[]): string {
  const words = (t: Piece): string =>
    runsOf(t)
      .map((r) => {
        let x = escHtml(r.text);
        if (r.underline) x = `<u>${x}</u>`;
        if (r.strike) x = `<s>${x}</s>`;
        if (r.highlight) x = `<mark>${x}</mark>`;
        return x;
      })
      .join("");
  const li = (t: Piece): string =>
    `<li>${t.ring ? `<strong>${words(t)}</strong>` : words(t)}${
      t.kids.length > 0 ? `<ul>${t.kids.map(li).join("")}</ul>` : ""
    }</li>`;
  return `<meta charset="utf-8"><ul>${trees.map(li).join("")}</ul>`;
}

/** THE OUTLINE an agent reads: the map as a Markdown list, a keeper in bold, an empty line where a new list starts. */
export function outlineOf(map: MindMap): string {
  const out: string[] = [];
  const walk = (id: number, depth: number, brk: boolean): void => {
    const i = ideaOf(map, id);
    if (brk) out.push("");
    const t = i.ink.text === "" ? "…" : oneLine(i.ink.text);
    out.push(`${"  ".repeat(depth)}- ${i.ring ? `**${t}**` : t}`);
    i.kids.forEach((k, n) => {
      walk(k, depth + 1, n > 0 && ideaOf(map, k).brk);
    });
  };
  if (map.root !== 0 && map.ideas.has(map.root)) walk(map.root, 0, false);
  return out.join("\n");
}

/**
 * One item's inline Markdown read off it: a whole bold item is a keeper, a whole struck one has a line through; links
 * keep their words, code its letters; escapes are undone.
 */
function inlineOf(s: string): { text: string; ring: boolean; strike: boolean } {
  let t = s.trim();
  let ring = false;
  let strike = false;
  const whole = (re: RegExp): boolean => {
    const m = t.match(re);
    if (m === null) return false;
    t = (m[1] as string).trim();
    return true;
  };
  // what was escaped is set aside first (a private-use letter each), so an escaped mark is never read as a mark
  const kept: string[] = [];
  t = t.replace(/\\([\\`*_{}[\]()#+\-.!>~|<])/g, (_m, ch: string) => {
    kept.push(ch);
    return String.fromCharCode(0xe000 + kept.length - 1);
  });
  if (whole(/^\*\*(.+)\*\*$/) || whole(/^__(.+)__$/)) ring = true;
  if (whole(/^~~(.+)~~$/)) strike = true;
  if (!ring && (whole(/^\*\*(.+)\*\*$/) || whole(/^__(.+)__$/))) ring = true;
  t = t
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/~~(\S(?:.*?\S)?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[\ue000-\uf8ff]/g, (c) => kept[c.charCodeAt(0) - 0xe000] ?? "");
  return { text: oneLine(t), ring, strike };
}

const pieceOf = (text: string, ring: boolean, strike: boolean): Piece => ({
  text,
  marks: "",
  ring,
  fold: false,
  brk: false,
  ...(strike ? { strike: true } : {}),
  kids: [],
});

/**
 * Text as ideas: a line an idea; its indent (a tab, or the smallest indent, a level), a Markdown bullet, number or
 * heading ("#" to "######" a level each, a list item's indent its parent) say where it goes. Blank lines, rules and
 * code fences' marks are skipped. Each line is at most one level deeper than the one before.
 */
export function treesFromText(text: string): Piece[] {
  interface Item {
    readonly head: number;
    readonly indent: number;
    readonly text: string;
    readonly ring: boolean;
    readonly strike: boolean;
    d: number;
  }
  const items: Item[] = [];
  let fence = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n").slice(0, 4000)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (raw.trim() === "" || (!fence && /^\s*([-*_])(\s*\1){2,}\s*$/.test(raw))) continue;
    const lead = (raw.match(/^[\t ]*/) as RegExpMatchArray)[0];
    const indent = lead.replace(/\t/g, "    ").length;
    let body = raw.slice(lead.length);
    const h = fence ? null : body.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h !== null) {
      const it = inlineOf(h[2] as string);
      if (it.text !== "") items.push({ head: (h[1] as string).length, indent: 0, ...it, d: 0 });
      continue;
    }
    if (!fence)
      body = body
        .replace(/^>\s?/, "")
        .replace(/^(?:[-*+•◦▪‣–—]|\d+[.)])\s+/, "")
        .replace(/^\[[ xX]\]\s+/, "");
    const it = fence ? { text: oneLine(body), ring: false, strike: false } : inlineOf(body);
    if (it.text !== "") items.push({ head: 0, indent, ...it, d: 0 });
  }
  const steps = items.filter((x) => x.head === 0 && x.indent > 0).map((x) => x.indent);
  const unit = steps.length > 0 ? Math.min(...steps) : 4;
  const heads = items.filter((x) => x.head > 0).map((x) => x.head);
  const top = heads.length > 0 ? Math.min(...heads) : 1;
  let base = 0;
  for (const x of items) {
    if (x.head > 0) {
      x.d = x.head - top;
      base = x.d + 1;
    } else x.d = base + Math.round(x.indent / unit);
  }
  const roots: Piece[] = [];
  const stack: Piece[] = [];
  let last = -1;
  const d0 = items[0]?.d ?? 0;
  for (const x of items) {
    const d = Math.min(Math.max(0, x.d - d0), last + 1);
    const node = pieceOf(x.text, x.ring, x.strike);
    stack.length = d;
    if (d === 0) roots.push(node);
    else (stack[d - 1] as Piece).kids.push(node);
    stack[d] = node;
    last = d;
  }
  return roots;
}

// ------------------------------------------------------------------------------------------------- a rich list, read

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const unentity = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });

/** An element of a rich list as it is read: a list, an item, or any other (its weight is all that is read of it). */
interface Node {
  readonly tag: string;
  /** Its weight as its own tag or style says it: heavy, light (set back to normal), or unsaid. */
  readonly weight: "heavy" | "light" | "";
  readonly kids: (Node | string)[];
}
const VOID = new Set([
  "br",
  "hr",
  "img",
  "input",
  "meta",
  "link",
  "col",
  "wbr",
  "source",
  "area",
  "base",
]);
const BLIND = new Set(["script", "style", "head", "title", "template", "noscript", "svg", "math"]);

/** The weight an element's own tag and style say (a word processor wraps all it copies in a `b` set back to normal). */
function weightOf(tag: string, attrs: string): Node["weight"] {
  const style = attrs.match(/\bstyle\s*=\s*("([^"]*)"|'([^']*)')/i);
  const css = style === null ? "" : (style[2] ?? style[3] ?? "");
  const w = css.match(/font-weight\s*:\s*([a-z0-9]+)/i)?.[1]?.toLowerCase() ?? "";
  if (/^(normal|lighter|[1-5]00)$/.test(w)) return "light";
  if (tag === "b" || tag === "strong" || /^(bold|bolder|[6-9]00)$/.test(w)) return "heavy";
  return "";
}

/** Markup as a tree of elements and text: tags and text alone (comments, scripts and styles left out), nothing run. */
function parse(html: string): Node {
  const root: Node = { tag: "", weight: "", kids: [] };
  const stack: Node[] = [root];
  const top = (): Node => stack[stack.length - 1] as Node;
  const re =
    /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)|</g;
  let blind = "";
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[2] !== undefined) {
      const tag = m[2].toLowerCase();
      const close = m[1] === "/";
      if (blind !== "") {
        if (close && tag === blind) blind = "";
        continue;
      }
      if (close) {
        for (let i = stack.length - 1; i > 0; i -= 1)
          if ((stack[i] as Node).tag === tag) {
            stack.length = i;
            break;
          }
        continue;
      }
      if (BLIND.has(tag)) {
        if (!/\/\s*$/.test(m[3] ?? "")) blind = tag;
        continue;
      }
      // an item ends the one before it in its list (a list item's end tag is often left out)
      if (tag === "li")
        for (let i = stack.length - 1; i > 0; i -= 1) {
          const t = (stack[i] as Node).tag;
          if (t === "ul" || t === "ol") break;
          if (t === "li") {
            stack.length = i;
            break;
          }
        }
      const node: Node = { tag, weight: weightOf(tag, m[3] ?? ""), kids: [] };
      top().kids.push(node);
      if (!VOID.has(tag) && !/\/\s*$/.test(m[3] ?? "") && stack.length < 200) stack.push(node);
    } else if (blind === "" && !m[0].startsWith("<!--"))
      // text, or a "<" that opens no tag: a letter like any other
      top().kids.push(m[4] === undefined ? "<" : unentity(m[4]));
  }
  return root;
}

const isList = (n: Node): boolean => n.tag === "ul" || n.tag === "ol";

/**
 * A rich list as ideas (a notes app, a word processor, a web page): each item its own words, its list's items under
 * it; a list that stands right in another (as a word processor writes them) belongs to the item before it. An item
 * whose every letter is bold is a keeper. Markup with no list in it reads as nothing.
 */
export function treesFromHtml(html: string): Piece[] {
  const own = (li: Node): string => {
    let s = "";
    const walk = (n: Node | string): void => {
      if (typeof n === "string") {
        s += n;
        return;
      }
      if (isList(n)) return;
      if (n.tag === "br") s += " ";
      for (const c of n.kids) walk(c);
    };
    for (const c of li.kids) walk(c);
    return oneLine(s);
  };
  const bold = (li: Node): boolean => {
    let all = 0;
    let thick = 0;
    const walk = (n: Node | string, on: boolean): void => {
      if (typeof n === "string") {
        const k = n.replace(/\s+/g, "").length;
        all += k;
        if (on) thick += k;
        return;
      }
      if (isList(n)) return;
      const h = n.weight === "light" ? false : on || n.weight === "heavy";
      for (const c of n.kids) walk(c, h);
    };
    for (const c of li.kids) walk(c, false);
    return all > 0 && thick === all;
  };
  const read = (list: Node): Piece[] => {
    const out: Piece[] = [];
    for (const c of list.kids) {
      if (typeof c === "string") continue;
      if (c.tag === "li") {
        const kids: Piece[] = [];
        const lists = (n: Node): void => {
          for (const k of n.kids) {
            if (typeof k === "string") continue;
            if (isList(k)) kids.push(...read(k));
            else if (k.tag !== "li") lists(k);
          }
        };
        lists(c);
        const text = own(c);
        if (text !== "") out.push({ ...pieceOf(text, bold(c), false), kids });
        else out.push(...kids);
      } else if (isList(c)) {
        const kids = read(c);
        const last = out[out.length - 1];
        if (last !== undefined) last.kids.push(...kids);
        else out.push(...kids);
      }
    }
    return out;
  };
  const roots: Piece[] = [];
  const find = (n: Node): void => {
    for (const c of n.kids) {
      if (typeof c === "string") continue;
      if (isList(c)) roots.push(...read(c));
      else find(c);
    }
  };
  find(parse(html));
  return roots;
}

/** How many ideas a list of pieces holds. */
export function countPieces(trees: readonly Piece[]): number {
  let n = 0;
  const walk = (t: Piece): void => {
    n += 1;
    t.kids.forEach(walk);
  };
  trees.forEach(walk);
  return n;
}

/** What a paste's pieces were read from, for the words that say so. */
export type PasteHow = "kept" | "list" | "md" | "indent" | "lines";

/**
 * A paste read as ideas: the branch a map copied (`piece`, the clipboard's own flavour, or the last one this desk
 * copied when its words are exactly the clipboard's), else a rich list's items, else the text's lines.
 */
export function readPaste(d: {
  readonly plain: string;
  readonly html?: string;
  readonly piece?: ClipPiece | undefined;
}): { readonly trees: Piece[]; readonly how: PasteHow } {
  if (d.piece?.map !== undefined && d.piece.map.length > 0)
    return { trees: d.piece.map, how: "kept" };
  if (d.html !== undefined && /<li[\s>]/i.test(d.html)) {
    const trees = treesFromHtml(d.html);
    if (trees.length > 0) return { trees, how: "list" };
  }
  const trees = treesFromText(d.plain);
  const how: PasteHow = /^\s*(?:[-*+]|\d+[.)])\s|^#{1,6}\s/m.test(d.plain)
    ? "md"
    : /^(?:\t| {2,})\S/m.test(d.plain)
      ? "indent"
      : "lines";
  return { trees, how };
}

/** A piece's flavour read as a stranger's: `{ text, marks?, map? }` with words, its branches checked — else undefined. */
export function readClipPiece(json: string | undefined): ClipPiece | undefined {
  if (json === undefined || json === "") return undefined;
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof v !== "object" || v === null) return undefined;
  const { text, marks, map } = v as { text?: unknown; marks?: unknown; map?: unknown };
  if (typeof text !== "string") return undefined;
  let budget = 4000;
  const piece = (p: unknown, depth: number): Piece | undefined => {
    if (typeof p !== "object" || p === null || depth > 64 || budget <= 0) return undefined;
    budget -= 1;
    const q = p as Record<string, unknown>;
    if (typeof q["text"] !== "string") return undefined;
    const kids = Array.isArray(q["kids"])
      ? q["kids"].map((k) => piece(k, depth + 1)).filter((k): k is Piece => k !== undefined)
      : [];
    return {
      text: q["text"],
      marks: typeof q["marks"] === "string" ? q["marks"] : "",
      ring: q["ring"] === true,
      fold: q["fold"] === true,
      brk: q["brk"] === true,
      ...(q["strike"] === true ? { strike: true } : {}),
      kids,
    };
  };
  const trees = Array.isArray(map)
    ? map.map((p) => piece(p, 0)).filter((p): p is Piece => p !== undefined)
    : undefined;
  return {
    text,
    ...(typeof marks === "string" ? { marks } : {}),
    ...(trees !== undefined && trees.length > 0 ? { map: trees } : {}),
  };
}

/** A note's piece (`{ text, marks }`) out of a clipboard piece, for words pasted while an idea is written. */
export const inkPieceOf = (p: ClipPiece | undefined): InkPiece | undefined =>
  p === undefined || p.map !== undefined ? undefined : { text: p.text, marks: p.marks ?? "" };
