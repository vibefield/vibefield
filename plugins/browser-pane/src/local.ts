// The pane's DESK STATE — the kind's own state on ONE desk (`ObjectKind.local`): each pane's HEAD raster, drawn by the
// head service its DOM half lends (`HEAD_RASTER` — head-canvas.ts) and cached by what it says and the band it is drawn
// at (head.ts `headKey`): re-drawn when its address, its viewport or its rung moves, never on a pan or a frame. Flux,
// never a world fact: the facts are the pane's props and its size.
//
// And the desk's WAKE for a page the pass deferred (pass.ts `PAGE_REMAKE_MS` — a resize remakes the page as the hand
// pauses, not every frame): while one waits the kind is due a little later, and its tick asks for a frame, in which the
// pass makes it (K7a: nothing polled at rest — with nothing waiting the kind is never due on its own).
//
// A desk lending no head service (a Node still, a bare host) draws no head from here: the record names the committed
// raster its key names instead (head-still.ts), or none.
//
// PT-2 — and each pane's LIVE FACE (live.ts): its page, opened by the object's durable key on the host's `LIVE` service, taken
// when it says something arrived, asked of by the pane's demand law over the desk's SIGHT. Its tick takes and asks; its due is
// the sight's step owed after a drawn frame, or a held-back viewport — nothing polled at rest.
//
// PT-3 — and the pane IN USE: what the hand does with it in hand (`held` — ICE's `HeldEvent`, in its open extent's units):
// a press on its PAGE, the press's moves and its release wherever they go, the hover over it and the wheel over it, sent to the
// face in the displayed frame's logical px (the page's CSS px through the pane's own eye, scaled to `texture().logical` —
// never the texels, never the viewport the law last asked: a resize in flight shows an older frame); a press on an engraved
// CONTROL of its head acted on its release (back, forward, reload — stop while it loads — and the address, the hand's). Its
// page is NAVIGATED through the host's second service (`BROWSER_NAVIGATION`, by the face's key), never re-opened.
// WO-5 (2026-11-27): and its page is where it is. The record tells the desk state the url it read (`urlRead`), so the page's
// own navigation is told from it (`addressed`, which the hand writes), and nothing more: an address that moved under a live
// page is no longer followed. It was followed while the url rode the board (a peer's navigation arriving through the
// document, an undo); a pane lives on one desktop now, and its address in that desktop's store (home.ts).
//
// WO-5 — and WHERE each pane lives (`where`, home.ts): the desk's `DESK_HOMES`, asked by the pane's durable key. A pane
// that lives on another desktop is drawn covered (kind.ts): no face, no input, its film's READOUT (`notice`'s words
// variant) naming the desktop. What a pane keeps on its Mac is read through `propsOf` and written through `keep`, never to
// the board; the desk is told to remake the panes it answered for whenever their homes move.
//
// BP-S5a (2026-11-27) — and each pane's BADGE: the browser profile the host says it wears (`PANE_BADGES`, by its durable key —
// the profile is kept on its Mac, off the board), read tolerantly; when the host says a badge moved, the panes it answered
// for are remade. None lent: none worn.
//
// BP mend 3 (2026-11-28; DESIGN.md §8 "A pane's browser profile", "The bar's cell") — the bar's cell SAYS ITS REFUSALS: ICE's
// act shows no words of its own, so a switch or a New browser profile… the host refuses is said on the refused pane's
// capsule for a moment (its momentary "saying", as a refused download is), in the host's words — a name taken, this Mac's
// most, a store that would not keep it. A pane already in the profile taken is not switched again.

import {
  BROWSER_NAVIGATION,
  BROWSER_PROFILES,
  type BrowserNavigationCommand,
  type BrowserProfileBadgeAt,
  type BrowserProfiles,
  type BrowserProfileTaken,
  DESK_HOLD,
  DESK_HOMES,
  type DeskHold,
  type Entity,
  type KindHost,
  type KindLocal,
  type LiveBrowserSpec,
  type LiveFace,
  type LiveInfo,
  type LiveInput,
  type LiveState,
  type Sight,
} from "@vibefield/plugin-sdk/desk";
import {
  badgeOf,
  faviconId,
  GENERIC_FAVICON,
  HEAD_RASTER,
  type HeadBadge,
  type HeadState,
  headKey,
  PANE_BADGES,
  type PaneBadges,
  pageDocument,
  pageFavicon,
  REFUSAL_SAY_MS,
  refusalWords,
} from "./head";
import { stillBadge, stillNotice } from "./head-still";
import { PANE_ON_ITS_BOARD, type PaneKeeper, type PaneWhere, paneProps, paneWhere } from "./home";
import { BROWSER_PANE_KIND } from "./ids";
import { lastAnswer } from "./last-answer";
import {
  type BadgePlace,
  badgeRect,
  badgeTapped,
  HELD_CONTROLS,
  type HeldPart,
  heldPagePoint,
  heldPartAt,
  type PaneGeometry,
  type PaneShape,
  wheelToPage,
} from "./law";
import type { HeadBitmap, NoticePlan } from "./layout";
import { createPaneFaces, isPageUrl, noticeBudgetKey, type PaneFaceStats } from "./live";
import {
  failureWords,
  type NoticeBitmap,
  type NoticeReadout,
  noticeKey,
  noticeScale,
  RETRY_LABEL,
  readoutKey,
} from "./notice";
import { PAGE_REMAKE_MS } from "./pass";
import { BROWSER_SETTINGS, NEW_PROFILE, profileChoices } from "./profile";

/** The pass's doors the local reads (the root pass, once the ground has made it). */
interface PaneDoors {
  pending(): number;
  onPending(fn: (() => void) | undefined): void;
  forget(entity: number): void;
  made(entity: number): number;
  /** PT-5b — told a pane's notice texture was made (its bytes) or let go (0); and a notice let go at the budget's word. */
  onNotice?(fn: ((entity: number, bytes: number) => void) | undefined): void;
  unnotice?(entity: number): boolean;
}

/** The pane's open extent on the desk: its centre and size (law.ts `openExtent`). */
export interface PaneExtent {
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly h: number;
}

/** The hand's doors the desk state calls (its DOM half — hand.ts): a press on the head's capsule takes up the address. */
export interface PaneHandDoors {
  address(e: Entity): void;
  /** BP-S5b (2026-11-28): a press on the badge in hand — the hand places the badge's list on the screen where it stands. */
  badge?(e: Entity): void;
}

/** BP-S5b — where the badge's list grows from (the SDK's shape): the badge on the desk at rest, on the screen in hand. */
export type BadgeAnchor = BrowserProfileBadgeAt;

export interface PaneLocal extends KindLocal, PaneKeeper {
  /** A pane's head for what it says at `tpu`: its key, and the service's raster (none lent: the key alone). */
  head(
    e: Entity,
    S: PaneShape,
    state: HeadState,
    tpu: number,
  ): { readonly key: string; readonly bitmap?: HeadBitmap };
  /** What `e`'s head says now — its address, its viewport readout — as its record last asked (a smoke's witness, read through the desk door). */
  said(e: Entity): HeadState | undefined;
  /** Heads drawn since the desk was made (a test's witness). */
  stats(): { readonly heads: number };
  /** PT-2 — `e`'s live face for the page `spec` names (opened at its first ask; undefined: no `LIVE` lent, no durable key).
   * PT-4 — a spec that MOVED under its open face (another device, another scheme, another viewport with it) is told to the
   * page through the host's `respec`, never by re-opening it; its url is not part of that (an address moves by `follow`). */
  face(e: Entity, spec: LiveBrowserSpec, S: PaneShape): LiveFace | undefined;
  /**
   * PT-4 — what `e`'s head says of its page's favicon (`HeadState.favicon`): the page's own once the head's service has
   * decoded its picture (the pane is remade when it has), the generic mark where the page has none or it cannot be read
   * — and null where the host says nothing of favicons (a still's face).
   */
  icon(e: Entity, info: LiveInfo | undefined): string | null;
  /** PT-4 — specs told to the host under an open face (a test's witness). */
  readonly respecs: number;
  /** PT-2 — `e`'s face closed: its address is no longer a page. */
  drop(e: Entity): void;
  /** PT-2 — the sight the pass tells, carried on the records of panes with a face. */
  readonly sight: Sight;
  /** PT-2 — `e`'s page's words now (its state and info), or undefined: no face. */
  page(
    e: Entity,
  ): { readonly key: string; readonly state: LiveState; readonly info: LiveInfo } | undefined;
  /** PT-2 — what the faces did (a test's and a smoke's witness). */
  faces(): PaneFaceStats;
  /** PT-3 — `e` as its record laid it IN HAND: its geometry, its open extent, the hand's zoom (CSS px a desk unit). */
  laid(e: Entity, G: PaneGeometry, ext: PaneExtent, zoom: number): void;
  /** PT-3 — `e`'s layout in hand, as its record last laid it (the hand's lease places the editor by it). */
  layout(
    e: Entity,
  ): { readonly G: PaneGeometry; readonly ext: PaneExtent; readonly zoom: number } | undefined;
  /** PT-3 — send `e`'s page an input (the hand's lease: keys, text, the IME); false — no face, or a view-only one. */
  send(e: Entity, input: LiveInput): boolean;
  /** PT-6a (M7 C1) — when `e`'s page last STIRRED its pane (a frame of it arrived, an input was sent it; `performance.now()`
   * ms), or undefined: no face. */
  stirred(e: Entity): number | undefined;
  /** PT-3 — navigate `e`'s page through the host's `BROWSER_NAVIGATION`, by its face's key; false — none lent, no page. */
  navigate(e: Entity, command: BrowserNavigationCommand): boolean;
  /** PT-3 — a control's act: back, forward, reload (stop while the page loads), the address (the hand's). */
  act(e: Entity, control: HeldPart): void;
  /** PT-3 — the url `e`'s record read, which its page's own navigation is told from (`addressed`). WO-5 (2026-11-27): only
   * that: a url that moved under a live page is never followed (it was, while a peer's navigation could arrive through the
   * document). EY S2a — `run`: the page is the one main made for the pane's run, opened before the pane: at the record's
   * first read nothing is waited for, and wherever the page already stands is its own (addressed, the hand writes it). */
  urlRead(e: Entity, url: string, run?: boolean): void;
  /** PT-3 — the panes whose page WENT, of its own, to a web address the record has not read (from where it stood when the record
   * last read a new url): the hand writes it, not undoably (ruling 9). A page that has not yet followed the document is not one;
   * nor is a page's plumbing (its bootstrap `about:blank`, an error page). */
  addressed(): ReadonlyMap<Entity, string>;
  /** PT-3 — the hand's doors (its DOM half binds them as it joins). */
  bind(hand: PaneHandDoors | undefined): void;
  /**
   * PT-5a — a FAILED page's notice as the pass lays it (the words' light, drawn by the lent raster — once a reason, a size
   * and an ink; PT-5b: the words' BLOCK alone, its own texture), or undefined: no raster lent on this desk — the page
   * carries no words. WO-5 (2026-11-27) — its words variant: a covered pane's READOUT (notice.ts `NoticeReadout`), drawn by
   * the lent raster's `readout`; with none lent (a Node still), the committed one its key names, else none.
   */
  notice(
    e: Entity,
    S: PaneShape,
    said: Extract<LiveState, { is: "failed" }> | NoticeReadout,
    ink: string,
  ): NoticePlan | undefined;
  /** WO-5 (2026-11-27) — where pane `e` lives, as the desk's homes say it now (home.ts): none lent, here on its board. */
  where(e: Entity): PaneWhere;
  /** WO-5 — the desk's hold as the host lends it (`DESK_HOLD`): a pane that lives elsewhere is put down through it. */
  hold(): DeskHold | undefined;
  /** PT-5a — what `e`'s head says for a moment instead of its address (a download refused), or undefined. */
  saying(e: Entity): string | undefined;
  /** PT-5a — notices drawn since the desk was made (a test's witness). */
  readonly notices: number;
  /** BP-S5a — the browser profile's badge `e` wears, as the host says it (`PANE_BADGES`, by its durable key), or undefined:
   * none — none lent, no durable key, or an answer this pane cannot read. */
  badge(e: Entity): HeadBadge | undefined;
  /** BP-S5b (2026-11-28) — where `e`'s last head laid its badge (none: it wears none), in the pane's frame. */
  badgePlace(e: Entity): BadgePlace | undefined;
  /** BP-S5b — a TAP at rest on `e`, drawn as `G`, at the world point (`wx`, `wy`) (ICE tells every tap to the kinds' text
   * parts: object.ts): one on its badge opens the badge's list. True: it was the badge's. */
  tapped(e: Entity, G: PaneGeometry, wx: number, wy: number): boolean;
  /** BP-S5b — open the badge's list of `e`, grown from `at` (the host's own menu). False: none lent, no key, no list. */
  openList(e: Entity, at: BadgeAnchor): boolean;
  /** BP-S5b — the browser profile `e`'s pages open in, as the host says it (`BROWSER_PROFILES.own`; undefined: none of the
   * person's — a run's pane, one living elsewhere, none lent). */
  profileOf(e: Entity): string | undefined;
}

const doorsOf = (host: KindHost | undefined): PaneDoors | undefined => {
  const pass = host?.pass() as Partial<PaneDoors> | undefined;
  return typeof pass?.pending === "function" && typeof pass.onPending === "function"
    ? (pass as PaneDoors)
    : undefined;
};

export function createPaneLocal(host: KindHost | undefined): PaneLocal {
  const nav = host?.use?.(BROWSER_NAVIGATION);
  // BP-S5b (2026-11-28) — this Mac's browser profiles, the one each pane opens in, and the person's switch (none lent: no
  // pane switches, and each opens in the host's one profile, as before)
  const profiles: BrowserProfiles | undefined = host?.use?.(BROWSER_PROFILES);
  /** The pane's durable key, where the document keys it now (last-answer.ts: what every read by the key goes through). */
  const keyOf = (e: Entity): string | undefined => host?.keyOf?.(e);
  // (a pane the document keys no longer opens in the profile it last opened in, until it is forgotten: WO mend C4's
  // rule. Asked by the key alone a removed pane's profile read as none, which the faces take for a switch: its face
  // was closed at the first frame of its delete's fade)
  const ownWas = lastAnswer<string | undefined>(keyOf);
  const ownOf = (e: Entity): string | undefined => {
    if (profiles === undefined) return undefined;
    return ownWas.of(
      e,
      (key) => {
        try {
          const own = profiles.own(key);
          return typeof own === "string" ? own : undefined;
        } catch {
          return undefined;
        }
      },
      undefined,
    );
  };
  // PT-5b — a face's texture the desk's budget evicted is the HOST's to let go (a host older than PT-5b lends no `evict`:
  // its texture stands, uncharged until its next frame)
  const live = createPaneFaces(host, undefined, { evict: (key) => nav?.evict?.(key) });
  // WO-5 (2026-11-27) — where each pane lives (none lent: every pane is its board's, as before). The panes it answered
  // for are remade whenever their homes move: a home settled, a desktop renamed or gone offline, what is kept changed.
  const homes = host?.use?.(DESK_HOMES);
  const homed = new Set<Entity>();
  const offHomes = homes?.subscribe(() => {
    for (const e of homed) host?.remake?.(e);
    host?.wake?.();
  });
  // WO mend C4 (2026-11-30) — and what each was last told. A pane removed from the board is still drawn, through the
  // fade of its delete, from the props of its last record, and the document keys it no longer, so its home cannot be
  // asked. It read as its board's own then (a new pane's address, no page): it let go of its page at the first frame of
  // the fade and faded as a pane with no address, or covered. It reads its last answer, whatever that was, until it is forgotten;
  // a pane an undo brings back is asked afresh (last-answer.ts: the one helper every read by the key takes).
  const whereWas = lastAnswer<PaneWhere>(keyOf);
  const where = (e: Entity): PaneWhere => {
    if (homes === undefined) return PANE_ON_ITS_BOARD;
    homed.add(e);
    return whereWas.of(e, (key) => paneWhere(homes, key), PANE_ON_ITS_BOARD);
  };
  // BP-S5a — the badge each pane wears, by the same rule: a removed pane fades wearing the badge it wore
  const badgeWas = lastAnswer<HeadBadge | undefined>(keyOf);
  /** PT-3 — each pane's layout in hand, its press (on its page, or on a control until its release), and the url its record read. */
  const laidOut = new Map<
    Entity,
    { readonly G: PaneGeometry; readonly ext: PaneExtent; readonly zoom: number }
  >();
  const pressing = new Map<Entity, HeldPart>();
  const urls = new Map<Entity, string>();
  /** PT-4 — each open face's spec less its address, as one string: what a `respec` is told when it moves. */
  const specs = new Map<Entity, string>();
  let respecs = 0;
  /** Where each page stood when its record read a NEW url — what the page does from there is its own navigation. */
  const stoodAt = new Map<Entity, string | undefined>();
  /** PT-5d (M7 H10): the page's document when its record read that url — the page moved once it is another. */
  const followedAt = new Map<Entity, number | undefined>();
  let hand: PaneHandDoors | undefined;
  const navigate = (e: Entity, command: BrowserNavigationCommand): boolean => {
    const key = live.words(e)?.key;
    return key !== undefined && nav?.navigate(key, command) === true;
  };
  const act = (e: Entity, control: HeldPart): void => {
    const words = live.words(e);
    // PT-5a — a FAILED page: "Try again" on its film, and ↻ on its head and on the bar, are the face's own retry (a reload
    // of the address that failed, a stopped page loaded again, a lost one opened again); with nothing to try, nothing
    if (control === "retry" || (control === "reload" && words?.state.is === "failed")) {
      if (words?.state.is === "failed") words.state.retry?.();
      return;
    }
    // BP-S5b: the badge's press in hand opens its list where the hand shows it
    if (control === "badge") {
      hand?.badge?.(e);
      return;
    }
    if (control === "back" || control === "forward") {
      // nowhere to go: nothing is asked (the bar's slot is disabled, the head's chevron a hairline — and its chord the same)
      if ((control === "back" ? words?.info.back : words?.info.forward) !== true) return;
      navigate(e, { action: control });
    } else if (control === "reload")
      navigate(e, { action: words?.info.loading !== undefined ? "stop" : "reload" });
    else if (control === "address") hand?.address(e);
  };
  /** PT-5a — each failed pane's notice, by what it is drawn from. */
  const noticed = new Map<Entity, NoticePlan>();
  /**
   * PT-5b (ruling 4) — a failed pane's NOTICE charged to the desk's budget: the pass says when its texture is made (its
   * bytes on the device, mips and all) or let go; evicted, the pass lets it go (it is laid again from its record when the
   * pane is next drawn — and charged again).
   */
  /** PT-5b2 (ruling 7): the notice rows charged, by pane — a row is named by its face's key, and must be found again when
   * the face is gone (the pane deleted, its address no page any more): it goes WITH ITS PANE, as the face's row does. */
  const noticeRows = new Map<Entity, string>();
  const releaseNotice = (e: Entity): void => {
    const row = noticeRows.get(e);
    if (row === undefined) return;
    noticeRows.delete(e);
    host?.budget?.release(BROWSER_PANE_KIND, row);
  };
  const chargeNotice = (entity: number, bytes: number): void => {
    const e = entity as Entity;
    if (bytes <= 0) {
      releaseNotice(e);
      return;
    }
    const key = live.words(e)?.key;
    if (key === undefined || host?.budget === undefined) return;
    const row = noticeBudgetKey(key);
    noticeRows.set(e, row);
    host.budget.charge(BROWSER_PANE_KIND, row, bytes, () => {
      // (the ledger has dropped the row itself)
      noticeRows.delete(e);
      doors()?.unnotice?.(entity);
    });
  };
  let notices = 0;
  const heads = new Map<Entity, { readonly key: string; readonly bitmap: HeadBitmap }>();
  /** BP-S5b — where each pane's last head laid its badge. */
  const placed = new Map<Entity, BadgePlace>();
  /** BP-S5b — open `e`'s badge's list, grown from `at`. */
  const openList = (e: Entity, at: BadgeAnchor): boolean => {
    const key = host?.keyOf?.(e);
    if (profiles?.openList === undefined || key === undefined) return false;
    try {
      return profiles.openList(key, at) === true;
    } catch {
      return false;
    }
  };
  const saying = new Map<Entity, HeadState>();
  let drawn = 0;
  let wired: PaneDoors | undefined;
  /** The root pass's doors, its deferral wired to the desk's wake the first time they are there. */
  const doors = (): PaneDoors | undefined => {
    const d = doorsOf(host);
    if (d !== undefined && d !== wired) {
      d.onPending(() => host?.wake?.());
      d.onNotice?.(chargeNotice);
      wired = d;
    }
    return d;
  };
  const waiting = (): boolean => (doors()?.pending() ?? 0) > 0;
  /** BP-S5a — the panes whose badge was asked (a badge that moves remakes them), and the source told to say so. */
  const badged = new Set<Entity>();
  let badges:
    | { readonly source: PaneBadges; readonly unwatch: (() => void) | undefined }
    | undefined;
  const watch = (source: PaneBadges): void => {
    if (badges?.source === source) return;
    badges?.unwatch?.();
    const moved = (): void => {
      for (const e of badged) host?.remake?.(e);
      host?.wake?.();
    };
    let unwatch: (() => void) | undefined;
    try {
      unwatch = source.changed?.(moved);
    } catch {
      unwatch = undefined;
    }
    badges = { source, unwatch };
  };
  /** BP-S5a — the badge `e` wears as the host says it, read tolerantly (its source told to say when badges move). */
  const badgeFor = (e: Entity): HeadBadge | undefined => {
    const source = host?.use?.(PANE_BADGES);
    if (source === undefined) return undefined;
    watch(source);
    badged.add(e);
    // (an entity the document keys no longer wears the badge it last wore, until it is forgotten: last-answer.ts)
    return badgeWas.of(
      e,
      (key) => {
        try {
          return badgeOf(source.badge(key));
        } catch {
          // a host that throws is a host that says nothing: no badge, never a struck kind
          return undefined;
        }
      },
      undefined,
    );
  };
  /** BP mend 3 — what each pane's capsule says of a refused switch, until when (set at the first tick after it). */
  const said = new Map<Entity, { readonly words: string; until: number | undefined }>();
  let sayClock = 0;
  /** The host's answer to a switch, read tolerantly: a refusal in words is said on pane `e`'s capsule for a moment. */
  const told = (e: Entity, taken: BrowserProfileTaken | undefined): void => {
    const words = taken?.is === "refused" ? taken.said : undefined;
    if (typeof words !== "string" || words.trim() === "") return;
    said.set(e, { words: words.trim(), until: undefined });
    host?.remake?.(e);
    host?.wake?.();
  };
  const choose = (e: Entity, key: string, id: string): void => {
    if (profiles === undefined) return;
    void profiles.choose(key, id).then(
      (taken) => told(e, taken),
      () => undefined,
    );
  };
  return {
    head(e, S, state, tpu) {
      doors();
      saying.set(e, state);
      const key = headKey(S, state, tpu);
      const had = heads.get(e);
      if (had?.key === key) return had;
      const bitmap = host?.use?.(HEAD_RASTER)?.raster(S, state, tpu);
      // BP-S5b: where it laid its badge — the raster's, or the committed head's its key names (a Node still)
      const place = bitmap === undefined ? stillBadge(key) : bitmap.badge;
      if (place === undefined) placed.delete(e);
      else placed.set(e, place);
      if (bitmap === undefined) return { key };
      const next = { key, bitmap };
      heads.set(e, next);
      drawn += 1;
      return next;
    },
    said: (e) => saying.get(e),
    stats: () => ({ heads: drawn }),
    face(e, spec, S) {
      // BP-S5b (2026-11-28): a face is of ONE profile — one that moved (a switch) is another face, the same address fresh
      const face = live.face(e, spec, S, ownOf(e));
      if (face === undefined) return undefined;
      // the spec less its address (an address moves by `follow`): the device, the scheme, the viewport, the density, the label
      const { url: _url, ...shape } = spec;
      const now = JSON.stringify(shape);
      const was = specs.get(e);
      specs.set(e, now);
      if (was !== undefined && was !== now) {
        const key = live.words(e)?.key;
        // (a host older than PT-4 lends a navigation with no `respec`: the page keeps the device it was opened on)
        if (key !== undefined && nav?.respec?.(key, { ...spec }) === true) respecs += 1;
      }
      return face;
    },
    icon(e, info) {
      const favicon = pageFavicon(info);
      if (favicon === undefined) return null;
      if (favicon === null) return GENERIC_FAVICON;
      const printed = host?.use?.(HEAD_RASTER)?.picture?.(favicon, () => {
        // its picture is decoded: the head is made again, saying it
        host?.remake?.(e);
        host?.wake?.();
      });
      return printed === true ? faviconId(favicon.key) : GENERIC_FAVICON;
    },
    get respecs() {
      return respecs;
    },
    notice(e, S, said, ink) {
      doors();
      const raster = host?.use?.(HEAD_RASTER);
      const scale = noticeScale(S.viewport);
      let key: string;
      let draw: () => NoticeBitmap | undefined;
      if ("is" in said) {
        const spec = {
          viewport: S.viewport,
          scale,
          words: failureWords(said.reason),
          retry: said.retry === undefined ? null : RETRY_LABEL,
          ink,
        };
        key = noticeKey(spec);
        draw = () => raster?.notice?.(spec);
      } else {
        // WO-5: a covered pane's readout — the lent raster's; none lent (a Node still), the committed one its key names
        const spec = { viewport: S.viewport, scale, readout: said, ink };
        key = readoutKey(spec);
        draw = () => (raster === undefined ? stillNotice(key) : raster.readout?.(spec));
      }
      const had = noticed.get(e);
      if (had?.key === key) return had;
      const drawn = draw();
      if (drawn === undefined) return undefined;
      const plan: NoticePlan = { key, viewport: S.viewport, ...drawn };
      noticed.set(e, plan);
      notices += 1;
      return plan;
    },
    saying(e) {
      const refusal = live.saying(e);
      if (refusal !== undefined) return refusalWords(refusal);
      const s = said.get(e);
      return s !== undefined && (s.until === undefined || sayClock < s.until) ? s.words : undefined;
    },
    get notices() {
      return notices;
    },
    badgePlace: (e) => placed.get(e),
    tapped(e, G, wx, wy) {
      if (where(e).is !== "here" || G.badge === undefined || !badgeTapped(G, wx, wy)) return false;
      const rect = badgeRect(G, G.badge);
      return openList(e, { on: "desk", cx: rect.cx, cy: rect.cy, w: rect.w, h: rect.h });
    },
    openList,
    profileOf: ownOf,
    profileChoices(entities) {
      const [first] = entities;
      if (profiles === undefined || first === undefined) return undefined;
      // BP mend 3: a gone profile's panes are named in their badge's words
      return profileChoices(
        profiles,
        entities.map((e) => ownOf(e)),
        badgeFor(first)?.text,
      );
    },
    chooseProfile(entities, taken) {
      if (profiles === undefined || taken === undefined || entities.length === 0) return false;
      const panes: { readonly e: Entity; readonly key: string; readonly own: string }[] = [];
      for (const e of entities) {
        const own = ownOf(e);
        const key = own === undefined ? undefined : host?.keyOf?.(e);
        if (own === undefined || key === undefined) return false;
        panes.push({ e, key, own });
      }
      // BP mend 3: Browser settings… opens the Browser's page in Plugins… (the host's door), for the first pane's kind
      if (taken.id === BROWSER_SETTINGS) {
        const [first] = panes;
        if (first === undefined || profiles.openSettings === undefined) return false;
        try {
          return profiles.openSettings(first.key) === true;
        } catch {
          return false;
        }
      }
      if (taken.id === NEW_PROFILE) {
        const name = taken.values?.name;
        const [first, ...rest] = panes;
        if (typeof name !== "string" || name.trim() === "" || first === undefined) return false;
        // made once, then each other pane taken to it (DESIGN.md §8: a profile taken opens each of them in it); a refusal
        // is said on the pane it was asked for
        void profiles.create(first.key, name).then(
          (made) => {
            if (made?.is !== "chosen") told(first.e, made);
            else for (const pane of rest) choose(pane.e, pane.key, made.id);
          },
          () => undefined,
        );
        return true;
      }
      // (a pane already in it — a gone profile's own row among them — is not switched again)
      for (const pane of panes) if (pane.own !== taken.id) choose(pane.e, pane.key, taken.id);
      return true;
    },
    badge: badgeFor,
    drop(e) {
      // A pane with no address is recorded with no face every time. Only losing an actual page cancels an in-flight press.
      if (live.opened(e) !== undefined) pressing.delete(e);
      live.drop(e);
      urls.delete(e);
      specs.delete(e);
      noticed.delete(e);
      releaseNotice(e);
    },
    sight: live.sight,
    // PT-5b — the kind's word on a raster it charged (`live <key>`, `notice <key>`): kept while its pane is seen or held
    keeps(key) {
      const at = key.indexOf(" ");
      const e = at < 0 ? undefined : live.entityOf(key.slice(at + 1));
      return e !== undefined && live.shown(e);
    },
    page: (e) => live.words(e),
    faces: () => live.stats(),
    // the faces' takes and asks answer nothing of their own: a landed frame asks a redraw, new words a remake of its pane
    tick: (now) => {
      live.tick(now);
      // BP mend 3: a refusal's moment starts at the first tick after it, and its pane is made again when it ends
      sayClock = now;
      for (const [e, s] of said) {
        if (s.until === undefined) s.until = now + REFUSAL_SAY_MS;
        else if (now >= s.until) {
          said.delete(e);
          host?.remake?.(e);
        }
      }
      return waiting();
    },
    due: (now) => {
      let next = Math.min(
        waiting() ? now + PAGE_REMAKE_MS / 3 : Number.POSITIVE_INFINITY,
        live.due(now),
      );
      for (const s of said.values()) next = Math.min(next, Math.max(now, s.until ?? now));
      return next;
    },
    // a page made after its record (a deferred one) changes how the pane looks with no fact of its own moving
    landed: (e) => doors()?.made(e as number) ?? 0,
    laid(e, G, ext, zoom) {
      laidOut.set(e, { G, ext, zoom });
    },
    layout: (e) => laidOut.get(e),
    send: (e, input) => live.send(e, input),
    stirred: (e) => live.stirred(e),
    navigate,
    act,
    // THE HAND'S INPUT (ruling 3): its page's press, the press's moves and release wherever they go, the hover and the wheel over
    // the page — in the displayed frame's logical px; a control's press is the control's, acted on its release over it
    held(e, events) {
      // WO-5 (2026-11-27): a pane that lives on another desktop takes no input here (DESIGN.md §8)
      if (where(e).is !== "here") return;
      const at = laidOut.get(e);
      if (at === undefined) return;
      const S = at.G.shape;
      const logical = live.opened(e)?.texture()?.logical ?? S.viewport;
      const sx = logical[0] / S.viewport[0];
      const sy = logical[1] / S.viewport[1];
      const page = (x: number, y: number): readonly [number, number] => {
        const [px, py] = heldPagePoint(at.G, at.ext, x, y);
        return [px * sx, py * sy];
      };
      for (const ev of events) {
        if (ev.type === "wheel") {
          if (heldPartAt(at.G, at.ext.cx + ev.x, at.ext.cy + ev.y) !== "page") continue;
          const [x, y] = page(ev.x, ev.y);
          live.send(e, {
            kind: "wheel",
            x,
            y,
            dx: wheelToPage(ev.dx, at.zoom, S) * sx,
            dy: wheelToPage(ev.dy, at.zoom, S) * sy,
          });
          continue;
        }
        const pressed = pressing.get(e);
        // a control's press: its moves are its own, its release over it acts
        if (pressed !== undefined && pressed !== "page") {
          if (ev.phase === "up") {
            pressing.delete(e);
            if (ev.part === pressed) act(e, pressed);
          }
          continue;
        }
        const part = ev.part as HeldPart | "content" | null;
        if (ev.phase === "down" && part !== "page") {
          if (part !== null && HELD_CONTROLS.includes(part as HeldPart))
            pressing.set(e, part as HeldPart);
          continue;
        }
        // a hover off the page with nothing pressed is not the page's
        if (part !== "page" && pressed !== "page") continue;
        if (ev.phase === "down") pressing.set(e, "page");
        else if (ev.phase === "up") pressing.delete(e);
        const [x, y] = page(ev.x, ev.y);
        live.send(e, {
          kind: "pointer",
          x,
          y,
          button: ev.button,
          buttons: ev.buttons,
          count: ev.count,
          phase: ev.phase,
        });
      }
    },
    // the url the record read, where the page's own navigation is told from — WO-5: never followed, the page's own never
    // echoed back (an address that moved under a live page used to send the page there: a peer's through the document)
    urlRead(e, url, run = false) {
      const was = urls.get(e);
      if (was === url) return;
      urls.set(e, url);
      const words = live.words(e);
      // (a run's page at its pane's first read was sent nowhere: it is not waiting to arrive anywhere)
      stoodAt.set(e, run && was === undefined ? undefined : words?.info.address);
      followedAt.set(e, pageDocument(words?.info));
    },
    where,
    propsOf: (e, board) => paneProps(board, where(e)),
    keeping(e) {
      const at = where(e);
      if (at.is !== "here") return "away";
      const key = host?.keyOf?.(e);
      // WO mend C6 (2026-11-30): a pane the document keys no longer that it keyed before is a REMOVED pane, drawn
      // through the fade of its delete from what it was last told (`where`). Nothing of it is written, to this
      // desktop's store or to its board: the store refuses an edit of an entity it no longer holds, by a throw
      if (key === undefined && whereWas.had(e)) return "away";
      return at.kept === undefined || homes === undefined || key === undefined ? "board" : "store";
    },
    // WO-5: what a pane keeps on its Mac goes to this desktop's store, never the board; with no homes for it, the caller
    // writes its board as before; where it does not live, nothing is written
    keep(e, patch) {
      const at = where(e);
      if (at.is !== "here") return "refused";
      const key = host?.keyOf?.(e);
      // WO mend C6 (2026-11-30): a removed pane (`keeping`): refused, so its caller writes nothing. Before, it answered
      // "board", and the hand's write of a page's own navigation (hand.ts) edited an entity the store no longer held
      if (key === undefined && whereWas.had(e)) return "refused";
      if (at.kept === undefined || homes === undefined || key === undefined) return "board";
      // (a refusal writes nothing: the homes moved under it, and their next word remakes the pane). WO mend B2
      // (2026-11-28): the host says each refusal in its log by the pane's type, why and the props it named (a kind has
      // no log of its own), so nothing is lost by this catch
      void homes.setHomeProps(key, patch).catch(() => undefined);
      return "kept";
    },
    hold: () => host?.use?.(DESK_HOLD),
    addressed() {
      const out = new Map<Entity, string>();
      for (const [e, url] of urls) {
        const info = live.words(e)?.info;
        const at = info?.address;
        if (at === undefined) continue;
        // PT-5d (ruling 5) — THE DOCUMENT'S WAIT FOR ITS PAGE ENDS WHEN THE PAGE ARRIVES at the document's address: from
        // then on every address the page says is its own move — written, the one where it stood too. (Before: never
        // ended — a page the document sent from A to B that went back to A by itself was never written, and the document
        // kept B: PT-5a's finding 6.) PT-5d (M7 H10): ARRIVES — its document moved since the follow, where the host counts
        // them: a page that said B and then A between two looks (its own ‹ at once) was never seen at B.
        const was = followedAt.get(e);
        const now = pageDocument(info);
        if (was !== undefined && now !== undefined && now !== was) stoodAt.delete(e);
        if (at === url) {
          stoodAt.delete(e);
          continue;
        }
        if (at === stoodAt.get(e) || !isPageUrl(at)) continue;
        out.set(e, at);
      }
      return out;
    },
    bind(next) {
      hand = next;
    },
    forget(e) {
      heads.delete(e);
      saying.delete(e);
      doors()?.forget(e as number);
      live.forget(e);
      laidOut.delete(e);
      pressing.delete(e);
      urls.delete(e);
      specs.delete(e);
      stoodAt.delete(e);
      followedAt.delete(e);
      noticed.delete(e);
      releaseNotice(e);
      homed.delete(e);
      whereWas.forget(e);
      badgeWas.forget(e);
      ownWas.forget(e);
      badged.delete(e);
      placed.delete(e);
      said.delete(e);
    },
    dispose() {
      for (const e of [...noticeRows.keys()]) releaseNotice(e);
      offHomes?.();
      homed.clear();
      whereWas.clear();
      badgeWas.clear();
      ownWas.clear();
      badges?.unwatch?.();
      badges = undefined;
      badged.clear();
      said.clear();
      live.dispose();
      heads.clear();
      saying.clear();
      laidOut.clear();
      pressing.clear();
      urls.clear();
      noticed.clear();
      hand = undefined;
      wired?.onPending(undefined);
      wired?.onNotice?.(undefined);
      wired = undefined;
    },
  };
}
