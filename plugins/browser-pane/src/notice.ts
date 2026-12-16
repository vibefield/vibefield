// THE NOTICE (PT-5a ruling 3) — what a pane's FILM says when its page failed: a headline and a line of detail in a person's
// words, and — where trying again can help — a "Try again" capsule that takes a press in hand. Pure: the words by the host's
// word for the failure (`LIVE_BROWSER_FAILURES`, the SDK's — VibeField's contract for a failed browser face's reason), where
// each line and the capsule lie in the page's CSS px (the raster draws them there — notice-canvas.ts — and the hit test reads
// the capsule back), and the texels a notice is drawn at.
//
// The film is the pane's own dark film in both schemes (theme.ts `panelOff`), so the words are one light ink over it
// (`notice`), added as light: by day and by night they read as a page's light does.
//
// PT-5b — the notice's raster is the words' BLOCK alone (`noticeBlock`: as wide as its widest line, as tall as its lines
// and its capsule — never the page's whole area), its own texture in the pane's pass: what lies under it is what the
// HOST shows of the page — the film, or the page's last still dimmed under the words (the still is of the address that
// failed) — which the pane never touches (PA-22).

import { type LiveBrowserFailure, liveBrowserFailure } from "@vibefield/plugin-sdk/desk";
import { PAGE_TEXELS_MAX } from "./start-page";

/** What a failed page's film says. */
export interface NoticeWords {
  readonly headline: string;
  readonly detail: string;
}

/** The capsule's word. */
export const RETRY_LABEL = "Try again";

/** Each failure in a person's words (the SDK's word → what the film says). */
export const NOTICE_WORDS: Readonly<Record<LiveBrowserFailure, NoticeWords>> = {
  "name-not-resolved": {
    headline: "This site can’t be found",
    detail: "Check the address for a typing mistake.",
  },
  offline: {
    headline: "You’re offline",
    detail: "Check the connection, then try again.",
  },
  "connection-refused": {
    headline: "This site refused to connect",
    detail: "It may be down, or the address may be wrong.",
  },
  "connection-failed": {
    headline: "The connection was lost",
    detail: "The site may be down, or the network changed.",
  },
  "timed-out": {
    headline: "This site took too long to respond",
    detail: "It may be busy. Try again in a moment.",
  },
  certificate: {
    headline: "This connection isn’t private",
    detail: "The site’s certificate can’t be trusted, so the page was not opened.",
  },
  blocked: {
    headline: "This address can’t be opened here",
    detail: "A pane opens web pages: http and https addresses.",
  },
  "no-document": {
    headline: "There’s no page at this address",
    detail: "It answered with something a pane can’t show — a file, or nothing at all.",
  },
  "load-stopped": {
    headline: "This page was stopped",
    detail: "It hadn’t loaded yet. Try again to load it.",
  },
  "load-failed": {
    headline: "This page couldn’t be loaded",
    detail: "Something went wrong on the way.",
  },
  stopped: {
    headline: "This page stopped",
    detail: "It ran into a problem and was closed. Anything typed into it is gone.",
  },
  unresponsive: {
    headline: "This page stopped responding",
    detail: "It was closed. Try again to load it afresh.",
  },
  lost: {
    headline: "The page was lost",
    detail: "The desk lost its hold of it.",
  },
  "may-not": {
    headline: "Pages can’t be opened here",
    detail: "This desk isn’t allowed to open web pages for this pane.",
  },
  // EY-1 (1f, 2026-11-19; DESIGN.md §8): a page an agent's run made that never reached this window, in the person's
  // hand (it leaves the desk when put down); and the closed still, its run's page closed. Neither has a Try again.
  "never-opened": {
    headline: "This page didn’t open",
    detail: "It leaves the desk when you put it down.",
  },
  "run-ended": {
    headline: "This page closed when an agent’s work ended",
    detail: "Open its address in a page of your own to see it again.",
  },
  // BP-S7 (2026-11-27; DESIGN.md §8 "A pane's browser profile", "When its profile is gone"; §9's words): its browser
  // profile was deleted, and the host ended its page. No Try again: another profile is chosen from the badge.
  "profile-removed": {
    headline: "This page’s browser profile was deleted",
    detail: "Open it in another from its badge.",
  },
  // BP-S4 (2026-11-28; the same §8 and §9): the pane names a profile this Mac does not list, or the list can't be read.
  // Neither has a Try again: another profile is chosen from the badge, and the page opens by itself once the list reads
  "profile-unknown": {
    headline: "This page’s browser profile isn’t on this Mac",
    detail: "Open it in another from its badge.",
  },
  "profiles-unreadable": {
    headline: "VibeField can’t read this Mac’s browser profiles",
    detail:
      "This page opens again when it can. The desktop’s log says why (Settings › Diagnostics).",
  },
  failed: {
    headline: "This page couldn’t be shown",
    detail: "Something went wrong.",
  },
};

/** What the film says for a failed face's reason (the host's word leads it; its own detail after is a diagnostic's). */
export const failureWords = (reason: string): NoticeWords =>
  NOTICE_WORDS[liveBrowserFailure(reason)];

/** A notice's lines and its capsule in the page's CSS px. */
export interface NoticeLayout {
  /** The headline's size, and the smaller words' (the detail, the capsule's label). */
  readonly unit: number;
  readonly small: number;
  /** The lines' centre x, and the widest a line may be. */
  readonly cx: number;
  readonly width: number;
  /** The headline's baseline; the detail's first baseline and its line height (two lines at most). */
  readonly headline: number;
  readonly detail: number;
  readonly line: number;
  /** The capsule: its centre x, y and half extents. */
  readonly retry: readonly [number, number, number, number];
}

/**
 * Where a notice lies on a page `viewport` CSS px: a block — the headline, two lines of detail, the capsule — centred a little
 * above the page's middle and held on the page, its type a 24th of the page's width (never under 14 px nor over 26: a phone's
 * page and a desktop's both read).
 */
export function noticeLayout(viewport: readonly [number, number]): NoticeLayout {
  const [W, H] = viewport;
  const unit = Math.min(Math.max(W / 24, 14), 26);
  const small = Math.round(unit * 0.76);
  const line = small * 1.45;
  const hh = small * 1.3;
  const tall = unit + small * 1.9 + line + small * 2.5 + hh;
  const top = Math.max(H * 0.42 - tall / 2, small);
  const headline = top + unit;
  const detail = headline + small * 1.9;
  return {
    unit,
    small,
    cx: W / 2,
    width: Math.max(W - 2 * unit, 1),
    headline,
    detail,
    line,
    retry: [W / 2, detail + line + small * 2.5, small * 4.4, hh],
  };
}

/** Is a page point (CSS px) on the notice's capsule? (A hair's slop round it: a press is a finger's.) */
export function retryAt(viewport: readonly [number, number], x: number, y: number): boolean {
  const L = noticeLayout(viewport);
  const [cx, cy, hx, hy] = L.retry;
  const slop = L.small * 0.3;
  return Math.abs(x - cx) <= hx + slop && Math.abs(y - cy) <= hy + slop;
}

/** The texels a notice is drawn at, a CSS px: two (words, read in hand at the reading size) — fewer on a page so large
 * that two would pass the still's cap along its long side. */
export const noticeScale = (viewport: readonly [number, number]): number =>
  Math.min(2, PAGE_TEXELS_MAX / Math.max(viewport[0], viewport[1], 1));

/**
 * PT-5b — the notice's BLOCK: the rect of the page (CSS px — its centre and half extents) its words and its capsule lie
 * in, and all its raster covers. As wide as its widest line (`widest` — the raster measured it) or its capsule, a margin
 * round; from above the headline to under the capsule (the last line of detail where there is nothing to try); held on
 * the page.
 */
export function noticeBlock(
  viewport: readonly [number, number],
  widest: number,
  retry: boolean,
): readonly [number, number, number, number] {
  const L = noticeLayout(viewport);
  const pad = L.small * 0.6;
  const hx = Math.min(viewport[0] / 2, Math.max(widest / 2, retry ? L.retry[2] : 0) + pad);
  const top = Math.max(0, L.headline - L.unit * 1.1 - pad * 0.5);
  const foot = retry
    ? L.retry[1] + L.retry[3] + pad
    : L.detail + L.line + L.small * 0.5 + pad * 0.5;
  const bottom = Math.min(viewport[1], Math.max(foot, top + 1));
  return [L.cx, (top + bottom) / 2, hx, (bottom - top) / 2];
}

/** A notice as its raster drew it: opaque sRGB rgba8 rows from the top (the words' light over black), and the block of
 * the page (CSS px: centre, half extents) those texels cover. */
export interface NoticeBitmap {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  readonly block: readonly [number, number, number, number];
}

/** What a notice's raster is drawn from — a new key is a new raster. */
export interface NoticeSpec {
  readonly viewport: readonly [number, number];
  /** Texels a CSS px (`noticeScale`). */
  readonly scale: number;
  readonly words: NoticeWords;
  /** The capsule's label, or null: nothing to try again. */
  readonly retry: string | null;
  /** The words' ink, a CSS colour. */
  readonly ink: string;
}

export const noticeKey = (n: NoticeSpec): string =>
  [
    "notice",
    n.viewport.join("x"),
    `@${n.scale}`,
    n.words.headline,
    n.words.detail,
    n.retry ?? "",
    n.ink,
  ].join("|");

// WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", §9) — THE COVERED PANE'S WORDS: what a pane's
// film says on a desktop it does not live on, in the readout's figure (item 42's, §8 "A session another device is
// driving"): the name of the desktop it lives on, full, and its verb lighter, at 800 and −0.04em, over one caption line at
// 600 and 72%. Sized to the page, not item 42's 64 and 11 px: the words a sixteenth of its width (80 CSS px on a laptop's
// 1280), shrunk to fit, the caption 0.4 of them, the block centred at 42% of its height, the notice's anchor. No halo and
// no veil: the words are light over the film's black. Drawn by the same raster as a failure's notice (`HeadRaster.readout`),
// the words' block alone, and laid by the pass as a notice is.

/** What a covered pane's film says (DESIGN.md §9): the desktop it lives on, its verb, one caption line. */
export interface NoticeReadout {
  /** The desktop's name as the roster gives it ("Mac mini"), or "Another desktop" for one this desktop cannot name. */
  readonly name: string;
  /** "runs this", or "is offline" while the roster says that desktop is offline. */
  readonly verb: string;
  /** "Browser · open it on ‹Mac›". */
  readonly caption: string;
}

/** DESIGN.md §9's words for a covered pane ("is offline" is ‹draft› there). */
export const COVERED_WORDS = {
  runs: "runs this",
  offline: "is offline",
  caption: (name: string): string => `Browser · open it on ${name}`,
} as const;

/** What a covered pane's film says for the desktop it lives on. */
export function coveredReadout(desktop: {
  readonly name: string;
  readonly online: boolean;
}): NoticeReadout {
  return {
    name: desktop.name,
    verb: desktop.online ? COVERED_WORDS.runs : COVERED_WORDS.offline,
    caption: COVERED_WORDS.caption(desktop.name),
  };
}

/** WO mend A (2026-11-28): what a covered pane's film says while where it lives is not settled (DESIGN.md §9 ‹draft›):
 * "Checking where this runs", or "Can't check where this runs" while the desk cannot know, over "Browser". */
export const WAITING_WORDS = {
  settling: "Checking",
  unavailable: "Can't check",
  verb: "where this runs",
  caption: "Browser",
} as const;

/** What a covered pane's film says while where it lives is not settled. */
export function waitingReadout(
  why: { readonly why: "settling" | "unavailable" } | undefined,
): NoticeReadout {
  return {
    name: why?.why === "unavailable" ? WAITING_WORDS.unavailable : WAITING_WORDS.settling,
    verb: WAITING_WORDS.verb,
    caption: WAITING_WORDS.caption,
  };
}

/** The readout's figure on a page (DESIGN.md §8, "An object that lives on another desktop"). */
export const READOUT = {
  /** The words' size, a share of the page's width (a sixteenth: 80 CSS px on a laptop's 1280). */
  size: 1 / 16,
  /** The smallest the words shrink to (CSS px); past it the name is cut with an ellipsis. */
  floor: 12,
  /** The words' weight and their tracking (em). */
  weight: 800,
  tracking: -0.04,
  /** The verb's share of the words' light. */
  verb: 0.4,
  /** The caption's size, a share of the words'; its weight and its share of the light. */
  caption: 0.4,
  captionWeight: 600,
  captionAlpha: 0.72,
  /** Between the words' line and the caption's, a share of the caption's size. */
  gap: 0.9,
  /** Where the block's middle stands, a share of the page's height: the notice's anchor. */
  anchor: 0.42,
} as const;

/** Where a readout lies on a page `viewport` CSS px wide and high, before its words are measured: the words' size, the
 * widest a line may be, the lines' centre, and where the block's middle stands. */
export function readoutLayout(viewport: readonly [number, number]): {
  readonly size: number;
  readonly width: number;
  readonly cx: number;
  readonly middle: number;
} {
  const [W, H] = viewport;
  const size = W * READOUT.size;
  return {
    size,
    // the notice's own margin: a 24th of the page's width each side, within 14 and 26
    width: Math.max(W - 2 * Math.min(Math.max(W / 24, 14), 26), 1),
    cx: W / 2,
    middle: H * READOUT.anchor,
  };
}

/** The readout's two lines as drawn at `size` (the words', after any shrink): their middles, and the caption's size. */
export function readoutLines(
  viewport: readonly [number, number],
  size: number,
): { readonly words: number; readonly caption: number; readonly captionSize: number } {
  const L = readoutLayout(viewport);
  const captionSize = size * READOUT.caption;
  const gap = captionSize * READOUT.gap;
  const tall = size + gap + captionSize * 1.3;
  const top = L.middle - tall / 2;
  return { words: top + size / 2, caption: top + size + gap + captionSize * 0.65, captionSize };
}

/** The readout's BLOCK on the page (CSS px: centre, half extents): as wide as its widest line, a margin round, from the
 * words' line to the caption's, held on the page. All its raster covers. */
export function readoutBlock(
  viewport: readonly [number, number],
  widest: number,
  size: number,
): readonly [number, number, number, number] {
  const L = readoutLayout(viewport);
  const lines = readoutLines(viewport, size);
  const pad = size * 0.25;
  const hx = Math.min(viewport[0] / 2, widest / 2 + pad);
  const top = Math.max(0, lines.words - size * 0.6 - pad);
  const bottom = Math.min(
    viewport[1],
    Math.max(lines.caption + lines.captionSize * 0.8 + pad, top + 1),
  );
  return [L.cx, (top + bottom) / 2, hx, (bottom - top) / 2];
}

/** What a readout's raster is drawn from — a new key is a new raster. */
export interface ReadoutSpec {
  readonly viewport: readonly [number, number];
  /** Texels a CSS px (`noticeScale`). */
  readonly scale: number;
  readonly readout: NoticeReadout;
  /** The words' light, a CSS colour: the notice's. */
  readonly ink: string;
}

export const readoutKey = (n: ReadoutSpec): string =>
  [
    "readout",
    n.viewport.join("x"),
    `@${n.scale}`,
    n.readout.name,
    n.readout.verb,
    n.readout.caption,
    n.ink,
  ].join("|");
