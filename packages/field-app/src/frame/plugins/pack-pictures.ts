import type { PackPictureUrls, PluginPicturesResult } from "@vibefield/contracts";
import { useEffect, useState } from "react";
import type { PluginsPort } from "./plugins-port";

// THE PACKS' PICTURES, IN THE WINDOW (PK-8; MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"). Each pack carries
// a picture of its objects lying on the desk's mat, by day and by night, drawn by the desk's engine when the pack is built.
// fieldd hands the window a URL of main's plugin scheme for each file (`plugins.pictures`), never a byte over JSON-RPC (EL2),
// for every pack it found, on or off, so one a person does not have shows itself. This reads them through the popup's own
// port: when the popup opens, and again whenever the registry's generation moves while it stands (a pack installed,
// removed or redrawn mints new URLs). Until an answer lands, and for a pack that carries none, a pack has no picture here,
// and Plugins shows its objects' names on the ready fill instead. The app's theme picks the day's file or the night's.

/** The pictures by pack id. */
export type PackPictures = ReadonlyMap<string, PackPictureUrls>;

const NONE: PackPictures = new Map();

/** fieldd's answer, by pack. */
export function packPicturesOf(result: PluginPicturesResult): PackPictures {
  return new Map(result.pictures.map((picture) => [picture.pluginId, picture]));
}

/** One picture's URL in the app's theme — its mat, or its page — or undefined when the pack carries none. */
export function packPictureUrl(
  pictures: PackPictures,
  pluginId: string,
  which: "mat" | "page",
  theme: "light" | "dark",
): string | undefined {
  const urls = pictures.get(pluginId)?.[which];
  if (urls === undefined) return undefined;
  return theme === "dark" ? urls.night : urls.day;
}

/**
 * The packs' pictures while the popup stands: read as it opens and again as the registry's `generation` moves, through
 * the popup's port. An answer that lands after the popup closed, or after a newer read began, is dropped. A read that
 * fails keeps what the last one answered (a URL that no longer serves shows no picture, and Plugins says the pack's
 * names in its place). A port that reads no pictures (a plate's that names none) answers none.
 */
export function usePackPictures(
  port: Pick<PluginsPort, "pictures">,
  open: boolean,
  generation: number | null | undefined,
): PackPictures {
  const [pictures, setPictures] = useState<PackPictures>(NONE);
  // `generation` is what moves a read; the read itself asks the port alone
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new generation is a new read
  useEffect(() => {
    if (!open || port.pictures === undefined) return;
    let current = true;
    port.pictures().then(
      (result) => {
        if (current) setPictures(packPicturesOf(result));
      },
      () => {
        // kept: the last answer stands, or none
      },
    );
    return () => {
      current = false;
    };
  }, [port, open, generation]);
  return pictures;
}
