import { type RefObject, useLayoutEffect } from "react";
import {
  GLASS_CARRIED_ATTRIBUTE,
  type GlassWearer,
  glassThemeTurned,
  standGlassWearer,
} from "./glass-carrier";
import {
  acquireLens,
  acquireLight,
  type LensHandle,
  type LensSpec,
  type LightHandle,
  type LightSpec,
} from "./lens-registry";
// the material's sheet travels with its class: whoever names GLASS_CLASS reaches this module (index.ts says why)
import "./glass.css";

// The liquid glass on a wearer (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03, rebuilt on a lens model at LG-2a,
// 2026-12-06). A wearer is an element wearing the material's class; the lens and the light are put on it here, for the
// size it stands at. The CSS needs none of this to be safe: without a script the class is the Line tier (glass.css).
//
// The rules, each said where it is kept:
// - a piece that mounts at a size is not moving: it wears the lens and the light for that size from its first frame
//   (LG-1g), and the observer's first report of the size it was just given changes nothing;
// - a piece whose size is moving is not bent: every real change of its border box takes the lens and the light off at
//   once and puts on the plain glass (`data-glass-plain`: the tint, the shadow, a plain blur and colour), and the lens
//   and light for the size it settles at go on GLASS_SETTLE_MS after the last change (one ResizeObserver per wearer);
// - a change of theme re-reads the tokens: every wearer that wears a lens wears the new theme's lens and light in the
//   frame the theme changes, from ONE watcher per document on the root's class (theme.ts stamps the theme there);
// - lenses and lights are the registry's, made once per size and numbers and shared; the wearer only holds them, and
//   lets them go when it moves, stops wearing the class, or unmounts;
// - no glass on glass: an element inside another wearer gets neither lens nor plain glass, and keeps the Line tier;
// - where the browser cannot take an SVG filter as a backdrop filter, nothing is done at all;
// - LG-2b (2026-12-06): a wearer is offered to its document's carrier (glass-carrier.ts) before it wears the lens or
//   the plain glass; carried, it wears `data-glass-carried` and nothing else of the material, and its size moving puts
//   on no plain glass (the carrier reads its box itself); let go, it wears the lens for the size it stands at, in that
//   task, with no settle. A nested wearer, and every wearer where nothing is done at all, is never offered.
// The lens is said on the element as `--vf-glass-lens` (the filter's `url(#id)`) and the light as `--vf-glass-light`
// (its picture's `url("…")`) beside the `data-glass-lens` attribute, which is what the class's lens rule matches.

/** The material's class (glass.css). */
export const GLASS_CLASS = "vf-glass";

/** How long a wearer's size holds still before its lens goes on (DESIGN.md §5: 120ms). */
export const GLASS_SETTLE_MS = 120;

/** The attribute the class's lens rule matches, set while the lens and the light are on. */
export const GLASS_LENS_ATTRIBUTE = "data-glass-lens";

/** The attribute the class's plain rule matches, set while the wearer's size moves (and where no lens can be made for
 * the size it settles at). */
export const GLASS_PLAIN_ATTRIBUTE = "data-glass-plain";

/** The custom property that carries the lens's `url(#id)` to the backdrop filter. */
export const GLASS_LENS_PROPERTY = "--vf-glass-lens";

/** The custom property that carries the light's picture to the wearer's background, over its tint. */
export const GLASS_LIGHT_PROPERTY = "--vf-glass-light";

/** Whether this window can wear a lens: an SVG filter as a backdrop filter, and a ResizeObserver to settle by. */
export function glassLensSupported(view: Window & typeof globalThis): boolean {
  return (
    typeof view.ResizeObserver === "function" &&
    typeof view.CSS?.supports === "function" &&
    view.CSS.supports("backdrop-filter", "url(#a)")
  );
}

/** What the lens and the light for this element at this size are made of: its corner and the tokens' numbers, read
 * off its computed style as the theme stands now; null when one cannot be read (no lens, and the plain glass
 * stands). A guard's token is a luminance or `none`. */
function specsOf(
  element: HTMLElement,
  view: Window,
  width: number,
  height: number,
): { readonly lens: LensSpec; readonly light: LightSpec } | null {
  const style = view.getComputedStyle(element);
  const number = (name: string): number => Number.parseFloat(style.getPropertyValue(name));
  const guard = (name: string): number | null => {
    const value = style.getPropertyValue(name).trim();
    return value === "none" ? null : Number.parseFloat(value);
  };
  const radius = Number.parseFloat(style.borderTopLeftRadius);
  const bezel = number("--vf-glass-bezel");
  const lens: LensSpec = {
    width,
    height,
    radius,
    thickness: number("--vf-glass-thickness"),
    bezel,
    blur: number("--vf-glass-blur"),
    saturate: number("--vf-glass-saturate"),
    brightness: number("--vf-glass-brightness"),
    floor: guard("--vf-glass-guard-floor"),
    ceiling: guard("--vf-glass-guard-ceiling"),
  };
  const light: LightSpec = {
    width,
    height,
    radius,
    bezel,
    highlight: number("--vf-glass-highlight"),
    shade: number("--vf-glass-shade"),
  };
  const read = [...Object.values(lens), ...Object.values(light)].every(
    (value) => value === null || Number.isFinite(value),
  );
  return read ? { lens, light } : null;
}

/** The document's one watcher of its theme, and the wearers it re-wears. */
interface ThemeWatch {
  readonly observer: MutationObserver;
  readonly wearers: Set<() => void>;
}

const themeWatches = new WeakMap<Document, ThemeWatch>();

/** Re-wears `rewear` whenever the document's root changes its class (the theme), from one watcher per document made
 * with its first wearer and stopped with its last. Returns the call that stops watching for this wearer. */
function watchTheme(
  document: Document,
  view: Window & typeof globalThis,
  rewear: () => void,
): () => void {
  let watch = themeWatches.get(document);
  if (watch === undefined) {
    const wearers = new Set<() => void>();
    const observer = new view.MutationObserver(() => {
      for (const each of [...wearers]) each();
      // LG-2b: the carrier, once a turn, after the wearers' own
      glassThemeTurned(document);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    watch = { observer, wearers };
    themeWatches.set(document, watch);
  }
  const held = watch;
  held.wearers.add(rewear);
  return () => {
    held.wearers.delete(rewear);
    if (held.wearers.size > 0) return;
    held.observer.disconnect();
    themeWatches.delete(document);
  };
}

/** Wears the liquid glass's lens and light on `element` while it carries the class, by the rules above. Returns the
 * call that stops: the observers go, the timer is cleared and the lens and the light let go. */
export function wearGlass(element: HTMLElement): () => void {
  const view = element.ownerDocument.defaultView;
  if (view === null || !glassLensSupported(view)) return () => undefined;
  let lens: LensHandle | null = null;
  let light: LightHandle | null = null;
  // the whole-pixel size the lens on the element was made for (the registry makes it at that size)
  let madeFor: readonly [number, number] | null = null;
  let timer: number | null = null;
  let width = element.offsetWidth;
  let height = element.offsetHeight;
  // LG-2b: whether the document's carrier draws its glass now, and the call that withdraws its offer
  let carried = false;
  let withdraw: (() => void) | null = null;

  const isWearer = (): boolean =>
    element.classList.contains(GLASS_CLASS) &&
    element.parentElement?.closest(`.${GLASS_CLASS}`) == null;
  const plain = (on: boolean): void => {
    element.toggleAttribute(GLASS_PLAIN_ATTRIBUTE, on);
  };
  const takeOff = (): void => {
    if (lens === null) return;
    element.removeAttribute(GLASS_LENS_ATTRIBUTE);
    element.style.removeProperty(GLASS_LENS_PROPERTY);
    element.style.removeProperty(GLASS_LIGHT_PROPERTY);
    lens.release();
    light?.release();
    lens = null;
    light = null;
    madeFor = null;
  };
  const settleNoMore = (): void => {
    if (timer !== null) view.clearTimeout(timer);
    timer = null;
  };
  // the lens and the light for the size it stands at, from the tokens as they stand now; what it wore is let go only
  // after the new is held, so a lens both share (the same theme, the same size) is never remade
  const wear = (): void => {
    timer = null;
    if (carried) return;
    if (!isWearer()) {
      takeOff();
      plain(false);
      return;
    }
    const specs = specsOf(element, view, width, height);
    const nextLens = specs === null ? null : acquireLens(element.ownerDocument, specs.lens);
    const nextLight =
      specs === null || nextLens === null ? null : acquireLight(element.ownerDocument, specs.light);
    if (nextLens === null || nextLight === null) {
      nextLens?.release();
      takeOff();
      plain(true);
      return;
    }
    const was = [lens, light] as const;
    lens = nextLens;
    light = nextLight;
    madeFor = [Math.round(width), Math.round(height)];
    element.style.setProperty(GLASS_LENS_PROPERTY, `url(#${nextLens.id})`);
    element.style.setProperty(GLASS_LIGHT_PROPERTY, `url("${nextLight.url}")`);
    element.setAttribute(GLASS_LENS_ATTRIBUTE, "");
    plain(false);
    for (const held of was) held?.release();
  };
  /** Mounted at a size, or let go by the carrier: the lens for the size it stands at, with no settle. */
  const wearNow = (): void => {
    if (width >= 1 && height >= 1) wear();
  };
  const moved = (): void => {
    takeOff();
    plain(isWearer());
    settleNoMore();
    timer = view.setTimeout(wear, GLASS_SETTLE_MS);
  };

  // LG-2b: the wearer as the carrier moves it
  const wearer: GlassWearer = {
    element,
    carry() {
      if (carried || !isWearer()) return;
      carried = true;
      settleNoMore();
      takeOff();
      plain(false);
      element.setAttribute(GLASS_CARRIED_ATTRIBUTE, "");
    },
    release() {
      if (!carried) return;
      carried = false;
      element.removeAttribute(GLASS_CARRIED_ATTRIBUTE);
      // the size it stands at now: the observer's last report may be behind the layout
      width = element.offsetWidth;
      height = element.offsetHeight;
      wearNow();
    },
  };
  /** Offered to the document's carrier, once, while it is a wearer. */
  const stand = (): void => {
    if (withdraw === null && isWearer()) withdraw = standGlassWearer(element.ownerDocument, wearer);
  };
  /** Its offer withdrawn, and out of the carried state. */
  const leave = (): void => {
    const was = withdraw;
    withdraw = null;
    was?.();
    if (!carried) return;
    carried = false;
    element.removeAttribute(GLASS_CARRIED_ATTRIBUTE);
  };

  // offered first; mounted at a size and not carried, it is not moving: the lens for that size from its first frame
  stand();
  if (!carried) wearNow();

  const sizes = new view.ResizeObserver((entries) => {
    const box = entries.at(-1)?.borderBoxSize?.[0];
    width = box?.inlineSize ?? element.offsetWidth;
    height = box?.blockSize ?? element.offsetHeight;
    // carried: no plain glass and no settle — the carrier reads its box in its own frame
    if (carried) return;
    // the size the lens on it was made for (the observer's first report of the size it mounted at): nothing moved
    if (lens !== null && madeFor?.[0] === Math.round(width) && madeFor[1] === Math.round(height)) {
      return;
    }
    moved();
  });
  sizes.observe(element);
  // the class it wears is what makes it a wearer: a change there is read again, as a move is (a wearer no more
  // withdraws its offer; one again is offered)
  const classes = new view.MutationObserver(() => {
    if (!isWearer()) leave();
    else stand();
    if (!carried) moved();
  });
  classes.observe(element, { attributes: true, attributeFilter: ["class"] });
  // a turn of the theme: a lens it wears is re-made from the new tokens at once; a moving wearer reads them as it settles
  const unwatch = watchTheme(element.ownerDocument, view, () => {
    if (lens !== null) wear();
  });

  return () => {
    sizes.disconnect();
    classes.disconnect();
    unwatch();
    settleNoMore();
    leave();
    takeOff();
    plain(false);
  };
}

/** The wearer's hook: the element behind `ref` wears the liquid glass's lens and light for as long as it is mounted (it
 * must also carry `GLASS_CLASS`, which is what draws the material). A layout effect, so a piece mounted at a size is
 * drawn with its lens in its first frame (LG-1g), never the plain glass or the Line tier first. */
export function useGlassLens(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    return element === null ? undefined : wearGlass(element);
  }, [ref]);
}
