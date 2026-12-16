import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { CSSProperties, ReactElement } from "react";
import type { Pill } from "./packs-band";
import {
  type LaidMat,
  matches,
  type Pack,
  type PackObject,
  type Pick,
  samePick,
  thingsOf,
} from "./packs-model";
import { PACK_WORDS } from "./plugins-words";

// A PACK'S MAT (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "Each pack is a mat", "A mat", "What a mat needs", "The ring",
// "Search", "The pictures"): the pack's picture — its objects lying on the desk's mat, drawn by the desk's engine when the
// pack was built, by day and by night — with its name at its top left and what it needs in a pill at its top right. A pack
// of one object is one press, its whole mat the object's; on a pack of several each object is a press of its own, named
// under it. A picture not there yet keeps the mat's size and ground; a pack that carries none (one being written, or one
// read from the plugin list alone) shows its objects' names on the ready fill, with the `plugin` glyph. Numbers are
// `plugins.css`'s; where things lie is the controller's grid (`layMats`) and the manifest's places, scaled with the mat.

/** A pack's picture files, as the window reaches them through main's plugin scheme (MK-E9), by theme: its mat, and the
 * wider picture its page shows. */
export interface PackPictureFiles {
  readonly mat: { readonly day: string; readonly night: string };
  readonly page?: { readonly day: string; readonly night: string } | undefined;
}

/** Each pack's pictures, by its plugin id; a pack with none is absent. */
export type PackPictures = ReadonlyMap<string, PackPictureFiles>;

/** The two files of one picture as the stylesheet picks them by the app's theme. */
export function pictureStyle(files: {
  readonly day: string;
  readonly night: string;
}): CSSProperties {
  return {
    "--vf-pack-day": `url("${files.day}")`,
    "--vf-pack-night": `url("${files.night}")`,
  } as CSSProperties;
}

function Head({ pack }: { pack: Pack }): ReactElement {
  return (
    <span className="vf-pack-head">
      {pack.trouble?.attention === true && <span className="vf-pack-dot" aria-hidden="true" />}
      <b className="vf-pack-name">{pack.title}</b>
      {pack.always && <span className="vf-pack-said">{PACK_WORDS.always}</span>}
    </span>
  );
}

/** The objects' names on the ready fill, for a pack that carries no picture. */
function Names({ objects }: { objects: readonly PackObject[] }): ReactElement {
  return (
    <span className="vf-pack-names" aria-hidden="true">
      <FieldGlyph name="plugin" size={20} />
      {objects.length > 0 && <span>{objects.map((object) => object.name).join(" · ")}</span>}
    </span>
  );
}

export function PackMat({
  pack,
  laid,
  picture,
  pick,
  query,
  pill,
  onPick,
  onPill,
}: {
  pack: Pack;
  laid: LaidMat;
  picture: PackPictureFiles | undefined;
  pick: Pick | null;
  query: string;
  pill: Pill | null;
  onPick: (pick: Pick) => void;
  onPill: (pack: string, press: "install" | "update") => void;
}): ReactElement {
  const ground = picture !== undefined ? "picture" : pack.pictured ? "mat" : "ready";
  const style: CSSProperties = {
    gridColumn: `span ${laid.span}`,
    width: laid.w,
    height: laid.h,
    ...(picture === undefined ? {} : pictureStyle(picture.mat)),
  };
  const label = `${pack.title}${pack.installed || pack.always ? "" : PACK_WORDS.notInstalled}`;
  const things = thingsOf(pack);
  const one = !pack.placed;
  const whole = things[0];
  return (
    <div className="vf-pack-slot" style={style} data-pack={pack.id}>
      {one && whole !== undefined ? (
        <button
          type="button"
          tabIndex={-1}
          className="vf-pack-mat"
          data-ground={ground}
          data-dim={!matches(pack, whole, query)}
          aria-pressed={samePick(pick, whole)}
          aria-label={label}
          onClick={() => onPick(whole)}
        >
          <Head pack={pack} />
          {ground === "ready" && <Names objects={pack.objects} />}
        </button>
      ) : (
        <fieldset
          className="vf-pack-mat"
          data-ground={ground}
          data-small={laid.scale < 0.6}
          aria-label={label}
        >
          <Head pack={pack} />
          {pack.objects.map((object) => {
            const place = object.place;
            if (place === null) return null;
            const thing: Pick = { pack: pack.id, object: object.type };
            return (
              <button
                key={object.type}
                type="button"
                tabIndex={-1}
                className="vf-pack-object"
                data-dim={!matches(pack, thing, query)}
                aria-pressed={samePick(pick, thing)}
                style={{
                  left: place.x * laid.scale,
                  top: place.y * laid.scale,
                  width: place.w * laid.scale,
                  height: place.h * laid.scale,
                }}
                onClick={() => onPick(thing)}
              >
                <span className="vf-pack-object-name">{object.name}</span>
              </button>
            );
          })}
        </fieldset>
      )}
      {pill !== null &&
        (pill.press === null ? (
          <span className="vf-pack-pill" role="status">
            {pill.words}
          </span>
        ) : (
          <button
            type="button"
            className="vf-pack-pill"
            disabled={!pill.live}
            aria-label={`${pill.words} ${pack.title}`}
            onClick={() => {
              if (pill.press !== null) onPill(pack.id, pill.press);
            }}
          >
            {pill.words}
          </button>
        ))}
    </div>
  );
}
