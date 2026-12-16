import { UiButton, UiSwitch } from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement, Ref } from "react";
import type { Band, PackAct } from "./packs-band";
import { INSTALL_WORDS, PACK_WORDS } from "./plugins-words";

// THE BAND (MK-S2, MK-S4, 2026-12-16; DESIGN.md §8 "In packs", "The band", "The act", "On the pegboard", "Details"): under
// the body over a hairline, what is picked and what can be done with it. Left, its name, one line about it, and what your
// agents can do with it; right, in a column of 268, the act with ↵ printed on it, On the pegboard with its switch, and
// Details. An object that hangs on no hook says how one comes in the place of the act and the switch. The act's parts are
// drawn again on a pack's page (`PackPage.tsx`), so they live here once. Numbers are `plugins.css`'s.

/** The act's control or words. `actRef` reaches the act's button, so a press elsewhere can hand it the keyboard. */
export function PackActView({
  act,
  onAct,
  actRef,
}: {
  act: PackAct;
  onAct: () => void;
  actRef?: Ref<HTMLButtonElement> | undefined;
}): ReactElement | null {
  const button = (words: string, live: boolean): ReactElement => (
    <UiButton
      ref={actRef}
      variant="primary"
      className="vf-pack-act"
      aria-keyshortcuts={live ? "Enter" : undefined}
      disabled={!live}
      onClick={onAct}
    >
      {words}
      {live && <kbd className="vf-pack-act-key">↵</kbd>}
    </UiButton>
  );
  switch (act.kind) {
    case "lay":
      return button(PACK_WORDS.lay, true);
    case "install":
      return (
        <>
          {button(PACK_WORDS.install, act.live)}
          {act.note !== null && <p className="vf-pack-note">{act.note}</p>}
        </>
      );
    case "step":
      return button(act.words, false);
    case "retry":
      return button(INSTALL_WORDS.tryAgain, act.live);
    case "how":
      return <p className="vf-pack-how">{act.words}</p>;
    case "needs-newer":
      return <p className="vf-pack-how">{INSTALL_WORDS.needsNewer}</p>;
    case "none":
      return null;
  }
}

/** On the pegboard and its switch, one row. */
export function PegRow({
  peg,
  onPeg,
}: {
  peg: NonNullable<Band["peg"]>;
  onPeg: (on: boolean) => void;
}): ReactElement {
  return (
    <div className="vf-pack-row">
      <span>{PACK_WORDS.onPegboard}</span>
      <UiSwitch
        checked={peg.on}
        disabled={!peg.live}
        label={PACK_WORDS.onPegboard}
        className="vf-plugins-switch"
        onChange={onPeg}
      />
    </div>
  );
}

export function PackBand({
  band,
  empty,
  actRef,
  detailsRef,
  onAct,
  onPeg,
  onDetails,
}: {
  /** what is picked; null: nothing is, and `empty` says why */
  band: Band | null;
  empty: string | null;
  actRef?: Ref<HTMLButtonElement> | undefined;
  detailsRef?: Ref<HTMLButtonElement> | undefined;
  onAct: () => void;
  onPeg: (on: boolean) => void;
  onDetails: () => void;
}): ReactElement {
  if (band === null)
    return (
      <div className="vf-pack-band">
        <div className="vf-pack-band-said">
          {empty !== null && (
            <p className="vf-pack-line" role="status">
              {empty}
            </p>
          )}
        </div>
      </div>
    );
  return (
    <div className="vf-pack-band">
      <div className="vf-pack-band-said">
        <h2 className="vf-pack-band-name">{band.name}</h2>
        {band.line !== null && (
          <p className="vf-pack-line" data-tone={band.attention ? "attention" : undefined}>
            {band.line}
          </p>
        )}
        {band.agents !== null && (
          <p className="vf-pack-agents">
            <FieldGlyph name="agents" size={16} />
            <span>{band.agents}</span>
          </p>
        )}
      </div>
      <div className="vf-pack-acts">
        <PackActView act={band.act} onAct={onAct} actRef={actRef} />
        {band.peg !== null && <PegRow peg={band.peg} onPeg={onPeg} />}
        {band.details && (
          <button ref={detailsRef} type="button" className="vf-pack-details" onClick={onDetails}>
            <span>{PACK_WORDS.details}</span>
            <FieldGlyph name="chevron" size={12} />
          </button>
        )}
        {band.note !== null && (
          <p className="vf-pack-note" data-tone="refused" role="status">
            {band.note}
          </p>
        )}
      </div>
    </div>
  );
}
