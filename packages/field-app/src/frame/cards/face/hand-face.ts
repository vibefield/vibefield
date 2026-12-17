import { type HandMetrics, PEN_FACES } from "@vibecook/ice/desk/kit";
import { useSyncExternalStore } from "react";
import { deskText } from "../../../field/desk/desk-assets";

/**
 * THE FACE THE HAND IS WRITTEN IN (CF, 2026-12-16; DESIGN.md §8 "A card"): the desk's own (ICE's `DEFAULT_FACE`), loaded
 * by the desk's own raster the first time anyone asks. Whatever a card writes in the desk's hand is laid in its metrics and
 * set in it, and is blank until it has landed, never in another face.
 */
const FACE = "caveat";
const { family, weight } = PEN_FACES[FACE] ?? { family: "Caveat", weight: 500 };
export const HAND_FACE = { family, weight } as const;

/** A DOM with no font loader (a test's) has no hand, and asks for none. */
const canWrite = (): boolean => typeof FontFace === "function";
const heard = (changed: () => void): (() => void) =>
  deskText().onVersion?.(changed) ?? (() => undefined);
const landed = (): HandMetrics | undefined => (canWrite() ? deskText().metrics(FACE) : undefined);

/** The face's metrics, or undefined until it has landed; the first reading asks for it. */
export const useHandMetrics = (): HandMetrics | undefined => useSyncExternalStore(heard, landed);

/** The face's metrics once it has landed; undefined where it cannot. */
export async function handMetrics(): Promise<HandMetrics | undefined> {
  return canWrite() && (await deskText().load(FACE)) ? landed() : undefined;
}
