import type { PackPictureUrls } from "@vibefield/contracts";
import { UiSwitch } from "@vibefield/design-kit";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement, ReactNode, Ref } from "react";
import { PackActView, PegRow } from "./PackBand";
import { pictureStyle } from "./PackMat";
import type { Band } from "./packs-band";
import type { Pack } from "./packs-model";
import { type PagePower, type Refusal, switchKey } from "./plugins-model";
import { PACK_WORDS, SWITCH_WORDS } from "./plugins-words";

// A PACK'S OWN PAGE (MK-S4, 2026-12-16; DESIGN.md §8 "In packs", "Details"; MK-D2's "a plugin's page opens in place"): the
// body and the band turned to one pack, All packs at its top going back. Left, its picture, 560 × 264, then its settings;
// right, 320 wide, its name, its line, the act and the pegboard's switch, What it can do with a switch for each power, what
// is wrong, Made by for one VibeField doesn't make, and Remove this pack… at the foot. While an install or an update stands,
// its download, its card or its step stand where the act stands (`InstallCard.tsx`). The view holds no state: the
// controller hands in the parts that do (the settings, the question).

/** What it can do: each power, its switch while the pack is installed, and why one can't be had here. */
function Powers({
  pack,
  powers,
  live,
  under,
  refused,
  onTurnPower,
}: {
  pack: string;
  powers: readonly PagePower[];
  live: boolean;
  under: ReadonlySet<string>;
  refused: ReadonlyMap<string, Refusal>;
  onTurnPower: (capability: string, on: boolean) => void;
}): ReactElement {
  if (powers.length === 0) return <p className="vf-pack-say">{PACK_WORDS.canNothing}</p>;
  return (
    <ul className="vf-pack-powers">
      {powers.map((power) => {
        const key = switchKey.power(pack, power.key);
        const turning = refused.get(key)?.turningOn;
        return (
          <li key={power.key} className="vf-pack-power">
            <span className="vf-pack-power-said">
              {power.words}
              {[power.under, power.whose, power.cant].map((under) =>
                under === null ? null : (
                  <span key={under} className="vf-pack-under">
                    {under}
                  </span>
                ),
              )}
              {turning !== undefined && (
                <span className="vf-pack-note" data-tone="refused">
                  {SWITCH_WORDS.refused(turning)}
                </span>
              )}
            </span>
            {power.switch !== null && (
              <UiSwitch
                checked={power.switch}
                disabled={!live || under.has(key)}
                label={power.words}
                className="vf-plugins-switch"
                onChange={(on) => onTurnPower(power.key, on)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PackPage({
  pack,
  picture,
  band,
  flowAct,
  powers,
  powersLive,
  under,
  refused,
  settings,
  remove,
  backRef,
  actRef,
  onBack,
  onAct,
  onPeg,
  onTurnPower,
}: {
  pack: Pack;
  picture: PackPictureUrls | undefined;
  /** the band of what the page acts on: its name, line, act and switch */
  band: Band;
  /** an install or an update under way, standing where the act stands; null: the act */
  flowAct: ReactNode | null;
  /** its powers; null: not known here (a pack read from the plugin list alone: its card says them) */
  powers: readonly PagePower[] | null;
  powersLive: boolean;
  under: ReadonlySet<string>;
  refused: ReadonlyMap<string, Refusal>;
  settings: ReactNode | null;
  remove: ReactNode | null;
  backRef?: Ref<HTMLButtonElement> | undefined;
  actRef?: Ref<HTMLButtonElement> | undefined;
  onBack: () => void;
  onAct: () => void;
  onPeg: (on: boolean) => void;
  onTurnPower: (capability: string, on: boolean) => void;
}): ReactElement {
  const files = picture?.page ?? picture?.mat;
  return (
    <div className="vf-pack-page">
      <button ref={backRef} type="button" className="vf-pack-back" onClick={onBack}>
        <FieldGlyph name="chevron" size={12} turn={180} />
        {PACK_WORDS.back}
      </button>
      <div className="vf-pack-cols">
        <div className="vf-pack-left">
          <div
            className="vf-pack-big"
            data-ground={files !== undefined ? "picture" : pack.pictured ? "mat" : "ready"}
            data-fit={picture?.page === undefined ? "mat" : "page"}
            style={files === undefined ? undefined : pictureStyle(files)}
          >
            {files === undefined && !pack.pictured && (
              <span className="vf-pack-names" aria-hidden="true">
                <FieldGlyph name="plugin" size={24} />
                {pack.objects.length > 0 && (
                  <span>{pack.objects.map((object) => object.name).join(" · ")}</span>
                )}
              </span>
            )}
          </div>
          {settings}
        </div>
        <div className="vf-pack-right">
          <h2 className="vf-pack-page-name">{pack.title}</h2>
          {(pack.trouble?.line ?? pack.line) !== null && (
            <p
              className="vf-pack-line"
              data-tone={pack.trouble?.ink === "attention" ? "attention" : undefined}
            >
              {pack.trouble?.line ?? pack.line}
            </p>
          )}
          <div className="vf-pack-block vf-pack-acts">
            {flowAct ?? <PackActView act={band.act} onAct={onAct} actRef={actRef} />}
            {flowAct === null && band.peg !== null && <PegRow peg={band.peg} onPeg={onPeg} />}
            {band.note !== null && (
              <p className="vf-pack-note" data-tone="refused" role="status">
                {band.note}
              </p>
            )}
          </div>
          {powers !== null && (
            <section className="vf-pack-block">
              <h3 className="vf-pack-head5">{PACK_WORDS.can}</h3>
              <Powers
                pack={pack.id}
                powers={powers}
                live={powersLive}
                under={under}
                refused={refused}
                onTurnPower={onTurnPower}
              />
            </section>
          )}
          {pack.madeBy !== null && (
            <section className="vf-pack-block">
              <h3 className="vf-pack-head5">{PACK_WORDS.madeBy}</h3>
              <p className="vf-pack-say">{pack.madeBy}</p>
            </section>
          )}
          {remove !== null && <div className="vf-pack-block">{remove}</div>}
        </div>
      </div>
    </div>
  );
}
