import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { SegmentedControl } from "@vibefield/design-kit/primitives";
import {
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
  useLayoutEffect,
  useRef,
} from "react";
import { PLUGINS_DOOR } from "../../../frame/plugins/plugins-words";
import { boardStats } from "./board-stats";
import {
  type BandPlace,
  type ChipPlace,
  type EmptyPlace,
  type FilterOption,
  PEGBOARD,
} from "./pegboard-model";
import { BOARD_WORDS, nothingWords } from "./pegboard-words";
import "./pegboard.css";

// THE PEGBOARD'S CHROME, controller-free (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; UI_SYSTEM's
// controller/view split): the board itself is the DESK's — drawn on the GPU behind the line, its specimens hung by
// category over their names — and what VibeField draws over it is screen-space chrome. BD-2 (2026-12-05): the board's
// clear HEADER BAND holds three things carved into the wood and filled with the names' bone (the wood's inks are
// tokens, §8 "The wood's inks"): the SEARCH FIELD at its left end, a real input whose slot is routed under it while it
// is in use; THE FILTERS centred (the kit's segmented control, cut for the wood: carved words, the chosen one filled
// whole over a brass bar, the kit's thumb); and MORE IN PLUGINS… at its right end (MK-D1), which opens the Plugins
// popup on Discover. Under the band, the BOARD's keyboard stop — a listbox naming the specimens, its focused one
// ringed in the select ink over where the desk draws it. BD-4: AN EMPTY SEARCH's words on the face, under the band —
// its sentence half filled, and under it the offer of Plugins carrying the words, drawn as More in Plugins… is — the
// last stop of Tab; what they stand on as inked is reported to the controller, which keeps the board's holes off it.
// BD-5: THE NAME CHIP, on the line's glass — the focused object's name under the ring, or the name of the specimen
// under the pointer. The controller (`Pegboard.tsx`) places the band, the empty words, the ring and the chip
// imperatively each time the tray publishes (the chip under the pointer as it moves, too); the catalog hands a fixture
// place.

/** The board's listbox, which the field's combobox controls. */
export const BOARD_LISTBOX_ID = "vf-pegboard-objects";

export interface PegboardViewProps {
  /** The board is out (the tray's `open`): the chrome is reachable; shut, it is inert. */
  readonly open: boolean;
  readonly options: readonly FilterOption[];
  /** The category the board shows (`""` All), or null while a search stands: no word chosen, no bar. */
  readonly category: string | null;
  readonly onCategory: (id: string) => void;
  /** Where the header band stands — the catalog's fixture; the product writes it imperatively through `bandRef`. */
  readonly band?: BandPlace | null;
  readonly bandRef?: Ref<HTMLDivElement>;
  /** The search field's words, as typed. */
  readonly query: string;
  /** The field is in use — it holds the caret or words — and its slot is routed (BD-D6 (a)). */
  readonly fieldInUse: boolean;
  readonly fieldRef?: Ref<HTMLInputElement>;
  readonly onQuery?: (words: string) => void;
  readonly onFieldKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onFieldFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  readonly onFieldBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  /** The field's ×: its words cleared. */
  readonly onClearQuery?: () => void;
  /** The specimens the board hangs now, in reading order: the listbox's options. */
  readonly specimens: readonly { readonly type: string; readonly label: string }[];
  /** The specimen the keyboard is on (its type), or null. */
  readonly focused: string | null;
  readonly boardRef?: Ref<HTMLDivElement>;
  readonly ringRef?: Ref<HTMLDivElement>;
  /** The ring over the focused specimen — the catalog's fixture rect; the product writes it through `ringRef`. */
  readonly ring?: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  } | null;
  readonly onBoardKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly onBoardFocus?: (event: FocusEvent<HTMLDivElement>) => void;
  readonly onBoardBlur?: (event: FocusEvent<HTMLDivElement>) => void;
  /** More in Plugins… pressed: the controller opens the Plugins popup on Discover; the catalog's does nothing. */
  readonly onMore?: () => void;
  /** What a search finds, said to assistive tech as its words change (§9 "The pegboard's words"); "" says nothing. */
  readonly said?: string;
  /** The words of an empty search shown on the face (BD-D9 (a)), or "" for none. */
  readonly empty?: string;
  /** Where the empty search's words stand — the catalog's fixture; the product writes it through `emptyRef`. */
  readonly emptyPlace?: EmptyPlace | null;
  readonly emptyRef?: Ref<HTMLDivElement>;
  /** The offer pressed: the controller opens Plugins on Discover searching the words; the catalog's does nothing. */
  readonly onOffer?: () => void;
  /** What the empty search's sentence and its offer's contents span as inked, widths in CSS px (0, 0 for none). */
  readonly onEmptyInked?: (sentence: number, offer: number) => void;
  /** The name the chip says and where it stands (BD-5) — the catalog's fixture; the product writes both, and whether
   * it shows, through `chipRef`, so this view never renders its words there. */
  readonly chip?: string | null;
  readonly chipPlace?: ChipPlace | null;
  readonly chipRef?: Ref<HTMLDivElement>;
}

/** The chip's place as a style: its top edge centred on the place. */
export function chipStyle(place: ChipPlace | null | undefined): CSSProperties {
  if (place === null || place === undefined) return {};
  return { transform: `translate(${place.x}px, ${place.y}px) translateX(-50%)` };
}

/** The listbox option's id for a specimen's type. */
export const specimenOptionId = (type: string): string =>
  `vf-pegboard-${type.replace(/[^\w-]/gu, "_")}`;

/** The header band's place as a style — lengths as CSS strings, so the controller can write it to the element's own
 * style as it is (a bare number written there is no length at all). */
export function bandStyle(place: BandPlace | null | undefined): CSSProperties {
  if (place === null || place === undefined) return { opacity: 0, visibility: "hidden" };
  return {
    transform: `translate(${place.x}px, ${place.y}px)`,
    width: `${place.w}px`,
    height: `${place.h}px`,
    opacity: place.opacity,
    visibility: place.opacity > 0 ? "visible" : "hidden",
  };
}

/** An empty search's place as a style: its sentence's line centred on the place, the offer under it. */
export function emptyStyle(place: EmptyPlace | null | undefined): CSSProperties {
  if (place === null || place === undefined) return { opacity: 0, visibility: "hidden" };
  return {
    transform: `translate(${place.x}px, ${place.y - PEGBOARD.emptyLine / 2}px) translateX(-50%)`,
    opacity: place.opacity,
    visibility: place.opacity > 0 ? "visible" : "hidden",
  };
}

/** Where more lies beyond a track that scrolls past its band: `start`, `end`, `both`, or nothing. */
export function moreOf(track: {
  readonly scrollLeft: number;
  readonly clientWidth: number;
  readonly scrollWidth: number;
}): "start" | "end" | "both" | null {
  const start = track.scrollLeft > 1;
  const end = track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
  return start && end ? "both" : start ? "start" : end ? "end" : null;
}

/** The ring's place as a style: 2 out from the object, its 2px ring outside that (the focus ring's offset 2). */
export function ringStyle(
  rect:
    | { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
    | null
    | undefined,
): CSSProperties {
  if (rect === null || rect === undefined) return {};
  return {
    transform: `translate(${rect.x0 - 2}px, ${rect.y0 - 2}px)`,
    width: `${rect.x1 - rect.x0 + 4}px`,
    height: `${rect.y1 - rect.y0 + 4}px`,
  };
}

export function PegboardView({
  open,
  options,
  category,
  onCategory,
  band,
  bandRef,
  query,
  fieldInUse,
  fieldRef,
  onQuery,
  onFieldKeyDown,
  onFieldFocus,
  onFieldBlur,
  onClearQuery,
  specimens,
  focused,
  boardRef,
  ringRef,
  ring,
  onBoardKeyDown,
  onBoardFocus,
  onBoardBlur,
  onMore,
  said = "",
  empty = "",
  emptyPlace,
  emptyRef,
  onOffer,
  onEmptyInked,
  chip,
  chipPlace,
  chipRef,
}: PegboardViewProps): ReactElement {
  boardStats.renders += 1;
  const active = specimens.some((s) => s.type === focused) ? focused : null;
  // past the band's room the filters scroll inside it, the end where more lies fading (the track's own measure)
  const trackRef = useRef<HTMLFieldSetElement | null>(null);
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (track === null) return;
    const mark = (): void => {
      const more = moreOf(track);
      if (more === null) delete track.dataset["more"];
      else track.dataset["more"] = more;
    };
    mark();
    track.addEventListener("scroll", mark, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    resize?.observe(track);
    return () => {
      track.removeEventListener("scroll", mark);
      resize?.disconnect();
    };
  }, []);
  // an empty search's words as inked, measured as they show and again as they reflow (a face loading, a theme)
  const sentenceRef = useRef<HTMLSpanElement | null>(null);
  const offerRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const sentence = sentenceRef.current;
    const offer = offerRef.current;
    if (empty === "" || sentence === null || offer === null) {
      onEmptyInked?.(0, 0);
      return;
    }
    const measure = (): void =>
      onEmptyInked?.(sentence.getBoundingClientRect().width, offer.getBoundingClientRect().width);
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(sentence);
    resize?.observe(offer);
    return () => resize?.disconnect();
  }, [empty, onEmptyInked]);
  return (
    <div className="vf-pegboard" data-open={open ? "true" : "false"} inert={!open}>
      {/* THE HEADER BAND (BD-2): the field, the filters, More in Plugins… — in the order Tab reaches them */}
      <div ref={bandRef} className="vf-pegboard-band" style={bandStyle(band)}>
        <div className="vf-pegboard-field" data-in-use={fieldInUse ? "true" : "false"}>
          {/* the slot routed into the wood under the field while it is in use (BD-D6 (a)) */}
          <span className="vf-pegboard-slot" aria-hidden="true" />
          <FieldGlyph name="search" size={14} className="vf-pegboard-field-glyph" />
          <input
            ref={fieldRef}
            className="vf-pegboard-field-input"
            type="text"
            role="combobox"
            aria-label={BOARD_WORDS.field}
            aria-controls={BOARD_LISTBOX_ID}
            aria-expanded={open}
            aria-autocomplete="list"
            {...(fieldInUse && active !== null
              ? { "aria-activedescendant": specimenOptionId(active) }
              : {})}
            placeholder={fieldInUse ? BOARD_WORDS.field : BOARD_WORDS.search}
            value={query}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              onQuery?.(event.currentTarget.value)
            }
            onKeyDown={onFieldKeyDown}
            onFocus={onFieldFocus}
            onBlur={onFieldBlur}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          {query !== "" && (
            <button
              type="button"
              className="vf-pegboard-field-clear"
              aria-label={BOARD_WORDS.clear}
              tabIndex={-1}
              onClick={onClearQuery}
            >
              <FieldGlyph name="close" size={11} />
            </button>
          )}
        </div>
        <div className="vf-pegboard-filters">
          <SegmentedControl
            ref={trackRef}
            className="vf-pegboard-track"
            options={options}
            value={category}
            onChange={onCategory}
            label={BOARD_WORDS.filters}
          />
        </div>
        {/* MORE IN PLUGINS… (MK-D1; BD-D5 (a)): the board's door to more objects, at the band's right end */}
        <button type="button" className="vf-pegboard-more" onClick={onMore}>
          <FieldGlyph name="plugin" size={15} />
          <span>{PLUGINS_DOOR.more}</span>
          <FieldGlyph name="chevron" size={9} className="vf-pegboard-chevron" />
        </button>
      </div>
      {/* the board's keyboard stop: a listbox of the specimens the DESK draws (no native select can stand for them) */}
      <div
        ref={boardRef}
        id={BOARD_LISTBOX_ID}
        className="vf-pegboard-board"
        role="listbox"
        aria-label={BOARD_WORDS.board}
        tabIndex={0}
        {...(active === null ? {} : { "aria-activedescendant": specimenOptionId(active) })}
        onKeyDown={onBoardKeyDown}
        onFocus={onBoardFocus}
        onBlur={onBoardBlur}
      >
        {specimens.map((s) => (
          <div
            key={s.type}
            id={specimenOptionId(s.type)}
            role="option"
            tabIndex={-1}
            aria-selected={s.type === active}
            data-type={s.type}
            className="vf-pegboard-option"
          >
            {s.label}
          </div>
        ))}
      </div>
      <div
        ref={ringRef}
        className="vf-pegboard-ring"
        aria-hidden="true"
        {...(ring === undefined || ring === null ? {} : { "data-shown": "true" })}
        style={ringStyle(ring)}
      />
      {/* THE NAME CHIP (BD-5; BD-D4 (d)): chrome over the board, never in it, as the ring is; the listbox says the
          focused one's name, so the chip is not said again */}
      <div
        ref={chipRef}
        className="vf-pegboard-chip"
        aria-hidden="true"
        {...(chip === null || chip === undefined || chipPlace === null || chipPlace === undefined
          ? {}
          : { "data-shown": "true" })}
        style={chipStyle(chipPlace)}
      >
        {chip ?? undefined}
      </div>
      {/* AN EMPTY SEARCH (BD-4; BD-D9 (a)): its sentence — the status line below says it to assistive tech — and the
          offer of Plugins carrying its words, after the board in Tab's order */}
      {empty !== "" && (
        <div ref={emptyRef} className="vf-pegboard-empty" style={emptyStyle(emptyPlace)}>
          <p className="vf-pegboard-empty-said" aria-hidden="true">
            <span ref={sentenceRef}>{nothingWords(empty)}</span>
          </p>
          <button ref={offerRef} type="button" className="vf-pegboard-offer" onClick={onOffer}>
            <FieldGlyph name="plugin" size={15} />
            <span>{PLUGINS_DOOR.searchFor(empty)}</span>
            <FieldGlyph name="chevron" size={9} className="vf-pegboard-chevron" />
          </button>
        </div>
      )}
      {/* what a search finds, said as its words change (BD-3); unseen */}
      <p className="vf-pegboard-said" role="status">
        {said}
      </p>
    </div>
  );
}
