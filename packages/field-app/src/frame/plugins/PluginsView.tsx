import { UiButton } from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from "react";
import { PackMat } from "./PackMat";
import type { PackPictures } from "./pack-pictures";
import type { Pill } from "./packs-band";
import type { LaidMat, Pack, Pick } from "./packs-model";
import type { FootSentence, PluginsLayout } from "./plugins-model";
import {
  INSTALL_WORDS,
  PACK_WORDS,
  PLUGINS_CLOSE,
  PLUGINS_NAME,
  UPDATE_WORDS,
} from "./plugins-words";
import "./plugins.css";

// THE PLUGINS POPUP, AS DRAWN (MK-4a; DESIGN.md §8 "Plugins — the frame's second popup"; MK-S1…MK-S7, 2026-12-16, §8 "In
// packs"): the scrim, and over it the popup in the Peek's materials — the field (the `plugin` glyph, the words, close with
// esc printed under it, the field's end holding its close alone), then ONE page: the body, which scrolls, a grid of mats, a
// pack each (`PackMat.tsx`), the community tile at the order's end and the list's line after the last mat; and the band
// under it (`PackBand.tsx`). A pack's page turns the body and the band to it (`PackPage.tsx`). Numbers are §8's, in
// `plugins.css`; words are `plugins-words.ts`'s. The view holds no state: the controller (`Plugins.tsx`) owns the read,
// the order, the pick, the page, the flows and the keyboard, and hands the band and the page in as built.

export interface PluginsViewProps {
  open: boolean;
  layout: PluginsLayout;
  query: string;
  /** the packs in the order they hold while the popup stands; null: this desktop's plugins not read yet */
  packs: readonly Pack[] | null;
  /** said in the body while `packs` is null */
  waiting: string;
  laid: readonly LaidMat[];
  pictures: PackPictures;
  pick: Pick | null;
  pills: ReadonlyMap<string, Pill | null>;
  /** the community tile, at the order's end */
  community: ReactNode | null;
  /** the list's line, after the last mat; null: nothing stands there */
  listLine: FootSentence | null;
  /** its act: read the list again (Check again), or where neither door answered, the read again (Try again) */
  listAct: { readonly kind: "check" | "retry"; readonly live: boolean } | null;
  /** the band, as built; null on a pack's page */
  band: ReactNode | null;
  /** a pack's page, as built; null on the mats */
  page: ReactNode | null;
  inputRef: RefObject<HTMLInputElement | null>;
  bodyRef: RefObject<HTMLDivElement | null>;
  onQuery: (query: string) => void;
  onPick: (pick: Pick) => void;
  onPill: (pack: string, press: "install" | "update") => void;
  onListAct: () => void;
  onClose: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

function Mats(props: PluginsViewProps): ReactElement {
  const { packs, waiting, laid, pictures, pick, pills, query, community, listLine, listAct } =
    props;
  if (packs === null) return <p className="vf-pack-waiting">{waiting}</p>;
  const by = new Map(laid.map((mat) => [mat.pack, mat]));
  return (
    <>
      <section className="vf-pack-grid" aria-label={PACK_WORDS.body}>
        {packs.map((pack) => {
          const mat = by.get(pack.id);
          return mat === undefined ? null : (
            <PackMat
              key={pack.id}
              pack={pack}
              laid={mat}
              picture={pictures.get(pack.id)}
              pick={pick}
              query={query}
              pill={pills.get(pack.id) ?? null}
              onPick={props.onPick}
              onPill={props.onPill}
            />
          );
        })}
        {community}
      </section>
      {listLine !== null && (
        <div className="vf-pack-list-line">
          <span role="status" data-tone={listLine.attention ? "attention" : undefined}>
            {listLine.words}
          </span>
          {listAct !== null && (
            <UiButton disabled={!listAct.live} onClick={props.onListAct}>
              {listAct.kind === "check" ? UPDATE_WORDS.again : INSTALL_WORDS.tryAgain}
            </UiButton>
          )}
        </div>
      )}
    </>
  );
}

export function PluginsView(props: PluginsViewProps): ReactElement {
  const { open, layout, query, page, band, inputRef, bodyRef, onQuery, onClose, onKeyDown } = props;
  return (
    <div className="vf-plugins" data-open={open ? "true" : "false"}>
      {/* the scrim is a pointer's way out; Esc is the keyboard's */}
      <div className="vf-plugins-scrim" aria-hidden="true" onClick={onClose} />
      {open && (
        // its size and place are the controller's (MK-E1), projected inline
        <div
          className="vf-plugins-pop"
          role="dialog"
          aria-modal="true"
          aria-label={PLUGINS_NAME}
          style={{ width: layout.width, height: layout.height, top: layout.top }}
          onKeyDown={onKeyDown}
        >
          <div className="vf-plugins-field">
            <FieldGlyph name="plugin" size={18} />
            <input
              ref={inputRef}
              type="text"
              aria-label={PACK_WORDS.placeholder}
              spellCheck={false}
              autoComplete="off"
              placeholder={PACK_WORDS.placeholder}
              value={query}
              onChange={(event) => onQuery(event.target.value)}
            />
            <button
              type="button"
              className="vf-plugins-esc"
              aria-label={PLUGINS_CLOSE}
              onClick={onClose}
            >
              <FieldGlyph name="close" size={12} />
              <kbd className="vf-plugins-key">esc</kbd>
            </button>
          </div>
          <div ref={bodyRef} className="vf-plugins-body" data-page={page !== null}>
            {page ?? <Mats {...props} />}
          </div>
          {page === null && band}
        </div>
      )}
    </div>
  );
}
