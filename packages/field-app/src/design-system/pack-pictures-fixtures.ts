import { ESSENTIAL_PACK, type PluginPicturesResult } from "@vibefield/contracts";

// THE PACKS' PICTURES FOR THE CATALOG (PK-8; MK-S2, 2026-12-16): what a catalog plate's port answers for `plugins.pictures`
// — the files the packs carry, by URL, where the product has the tokens fieldd mints. The shipping reader takes them as it
// takes fieldd's answer (`usePackPictures`), so a plate draws Plugins with the pictures the packs ship. Only a pack whose
// picture is committed is here; any other shows its objects' names on the ready fill, as it does in the product. Kept out of
// the product's graph: the catalog alone imports it, so the app's bundle never carries a second copy of a pack's files.
export const PACK_PICTURES_FIXTURE: PluginPicturesResult = {
  generation: 1,
  pictures: [
    {
      pluginId: ESSENTIAL_PACK,
      mat: {
        day: new URL("../../../../plugins/essential/assets/picture/mat-day.webp", import.meta.url)
          .href,
        night: new URL(
          "../../../../plugins/essential/assets/picture/mat-night.webp",
          import.meta.url,
        ).href,
      },
    },
  ],
};
