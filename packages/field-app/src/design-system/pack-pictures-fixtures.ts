import { ESSENTIAL_PACK, type PluginPicturesResult } from "@vibefield/contracts";

// THE PACKS' PICTURES FOR THE CATALOG (PK-8; MK-S2, 2026-12-16): what a catalog plate's port answers for `plugins.pictures`
// — the files the packs carry, by URL, where the product has the tokens fieldd mints. The shipping reader takes them as it
// takes fieldd's answer (`usePackPictures`), so a plate draws Plugins with the pictures the packs ship; a fixture's own pack
// has none and shows its objects' names on the ready fill, as one does in the product. Each file is named whole, for Vite
// finds it by reading `new URL(…, import.meta.url)`. Kept out of the product's graph: the catalog alone imports it, so the
// app's bundle never carries a second copy of a pack's files.
const here = (url: URL): string => url.href;

export const PACK_PICTURES_FIXTURE: PluginPicturesResult = {
  generation: 1,
  pictures: [
    {
      pluginId: ESSENTIAL_PACK,
      mat: {
        day: here(
          new URL("../../../../plugins/essential/assets/picture/mat-day.webp", import.meta.url),
        ),
        night: here(
          new URL("../../../../plugins/essential/assets/picture/mat-night.webp", import.meta.url),
        ),
      },
    },
    {
      pluginId: "vibefield.browser-pane",
      mat: {
        day: here(
          new URL("../../../../plugins/browser-pane/assets/picture/mat-day.webp", import.meta.url),
        ),
        night: here(
          new URL(
            "../../../../plugins/browser-pane/assets/picture/mat-night.webp",
            import.meta.url,
          ),
        ),
      },
      page: {
        day: here(
          new URL("../../../../plugins/browser-pane/assets/picture/page-day.webp", import.meta.url),
        ),
        night: here(
          new URL(
            "../../../../plugins/browser-pane/assets/picture/page-night.webp",
            import.meta.url,
          ),
        ),
      },
    },
    {
      pluginId: "vibefield.simulator",
      mat: {
        day: here(
          new URL("../../../../plugins/simulator/assets/picture/mat-day.webp", import.meta.url),
        ),
        night: here(
          new URL("../../../../plugins/simulator/assets/picture/mat-night.webp", import.meta.url),
        ),
      },
      page: {
        day: here(
          new URL("../../../../plugins/simulator/assets/picture/page-day.webp", import.meta.url),
        ),
        night: here(
          new URL("../../../../plugins/simulator/assets/picture/page-night.webp", import.meta.url),
        ),
      },
    },
  ],
};
