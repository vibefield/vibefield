// The browser pane's IDS — durable: its type lives in boards. Pure (no import), so the manifest's emit (plain Node,
// before any bundle exists) and the kind read the same strings.

/**
 * The pane's durable type id — its plugin's id itself (an object may take the bare id: `isOwnedName`). Not
 * `vibefield.browser`: that is the Artifacts panel's plugin, untouched (PT-1 ruling 1).
 */
export const BROWSER_PANE_TYPE = "vibefield.browser-pane";

/**
 * The pane's KIND name — its key in the desk's registry, in every slot's objects and in `handle.local(…)`. The host's
 * rule (DK-6 input (b)): a kind's registry name IS its type, one id and no second namespace.
 */
export const BROWSER_PANE_KIND = BROWSER_PANE_TYPE;

/** The pane's category on the pegboard — a new chip, the portals' (thinking-the-desk §1: a portal is a window onto something live). */
export const BROWSER_PANE_CATEGORY = "portals";

/** The glasses a pane is cut from (BROWSER.md §3): low-iron (the default), float, smoke, bronze. */
export const PANE_FINISHES = ["low-iron", "float", "smoke", "bronze"] as const;
export type PaneFinishName = (typeof PANE_FINISHES)[number];

/** Whose colour scheme the page takes: the desk's (it follows the desk into dark, the default), or fixed per pane. */
export const PANE_SCHEMES = ["desk", "light", "dark"] as const;
export type PaneScheme = (typeof PANE_SCHEMES)[number];

/**
 * The address a new pane is made with (the manifest's default for `url`), under a reserved name (RFC 2606's `.example`:
 * never a real host). It named PT-1's sample landing page; since PK-3 (2026-12-16) it names no page at all: a pane at it
 * has no address yet (address.ts `hasNoAddress`) and shows the start page. People's boards and desktops store it, so its
 * value never changes.
 */
export const SAMPLE_URL = "https://lumen.example/";

/** The longest address a pane keeps, characters. */
export const URL_MAX = 2048;

/**
 * WO-5 (2026-11-27; WO-D2 A, "its shape travels, its page stays") — the props that go with the board: the device, the
 * device's scale (part of the cut), the glass and the page's scheme. Every other prop the pane declares stays on the
 * desktop it lives on (home.ts).
 */
export const PANE_TRAVELS = ["device", "deviceScaleFactor", "finish", "scheme"] as const;

/** BP-S4 (2026-11-28) — the longest browser profile id a pane keeps: `p-` and at most 32 characters (the host's id rule,
 * the contracts' `BROWSER_PROFILE_REF_PATTERN`; "desk" is shorter). */
export const PROFILE_ID_MAX = 34;
