import type { ReactElement } from "react";
import { Section, Specimen } from "../catalog-ui";
import { PluginsPlate } from "../PluginsPreview";

// Plugins (MK-4a; DESIGN.md §8 "Plugins — the frame's second popup"; MK-S1…MK-S7, 2026-12-16, "In packs"): the frame's
// second popup on fixture ports — the shipping controller in each of its states: one page of mats, a pack each, and the
// band; a pack's own page; the flows underneath (an install and its card, an update and its card, the community tile and
// its ask, a pack that isn't working, a held pack, Remove this pack…'s question, settings, the read's states).

export function PluginsSection(): ReactElement {
  return (
    <Section
      id="plugins"
      index="11b"
      eyebrow="Plugins"
      title="The frame's second popup"
      description="One place for plugins, built the way search is: the same materials over the same scrim. Each pack is a mat with its objects lying on it; the band says what is picked and what you can do with it, and Details opens the pack's own page. Each opening shows the plugin list VibeField holds at once and reads it once."
    >
      <Specimen
        title="Every pack installed — the Essential pack's wide mat, then each pack of one"
        source="frame/plugins/PackMat.tsx · frame/plugins/packs-model.ts"
        bleed
      >
        <PluginsPlate state="packs" />
      </Specimen>
      <Specimen
        title="Words typed — what doesn't match is dimmed, nothing moves"
        source="frame/plugins/packs-model.ts"
        bleed
      >
        <PluginsPlate state="words" />
      </Specimen>
      <Specimen
        title="A pack removed — its mat stays where it was and offers Install"
        source="frame/plugins/packs-band.ts"
        bleed
      >
        <PluginsPlate state="removed" />
      </Specimen>
      <Specimen
        title="Packs to add from the plugin list, then the community tile"
        source="frame/plugins/packs-model.ts · frame/plugins/CommunityTile.tsx"
        bleed
      >
        <PluginsPlate state="listed" />
      </Specimen>
      <Specimen
        title="The community tile's ask, in place"
        source="frame/plugins/CommunityTile.tsx"
        bleed
      >
        <PluginsPlate state="community-ask" />
      </Specimen>
      <Specimen
        title="An update — Update on its mat"
        source="frame/plugins/packs-band.ts · frame/plugins/plugins-updates.ts"
        bleed
      >
        <PluginsPlate state="update" />
      </Specimen>
      <Specimen
        title="An update that asks first — its card on the pack's page"
        source="frame/plugins/InstallCard.tsx · frame/plugins/plugins-updates.ts"
        bleed
      >
        <PluginsPlate state="update-card" />
      </Specimen>
      <Specimen
        title="Installing a pack from the list — its install card on its page"
        source="frame/plugins/InstallCard.tsx · frame/plugins/plugins-install.ts"
        bleed
      >
        <PluginsPlate state="install-card" />
      </Specimen>
      <Specimen
        title="A pack that isn't working — said in the band, with Try again"
        source="frame/plugins/packs-band.ts"
        bleed
      >
        <PluginsPlate state="not-working" />
      </Specimen>
      <Specimen
        title="A community pack held while community plugins are off"
        source="frame/plugins/packs-band.ts"
        bleed
      >
        <PluginsPlate state="held" />
      </Specimen>
      <Specimen
        title="A development plugin with nothing to lay"
        source="frame/plugins/PackMat.tsx · frame/plugins/packs-band.ts"
        bleed
      >
        <PluginsPlate state="dev" />
      </Specimen>
      <Specimen
        title="The Browser's page — its settings rows, its powers' switches"
        source="frame/plugins/PackPage.tsx · frame/plugins/PluginSettings.tsx"
        bleed
      >
        <PluginsPlate state="browser" />
      </Specimen>
      <Specimen
        title="The Browser's page while this desktop keeps sign-ins only until VibeField quits"
        source="frame/plugins/PluginSettings.tsx · frame/plugins/plugins-host-rows.ts"
        bleed
      >
        <PluginsPlate state="browser-until-quit" />
      </Specimen>
      <Specimen
        title="Remove this pack… — its question, in place"
        source="frame/plugins/RemoveQuestion.tsx · frame/plugins/plugins-remove.ts"
        bleed
      >
        <PluginsPlate state="remove" />
      </Specimen>
      <Specimen
        title="A pack's page with a setting of each kind"
        source="frame/plugins/PackPage.tsx · frame/plugins/PluginSettings.tsx"
        bleed
      >
        <PluginsPlate state="settings" />
      </Specimen>
      <Specimen
        title="Reading the plugin list — the list held, its time said"
        source="frame/plugins/plugins-model.ts"
        bleed
      >
        <PluginsPlate state="reading" />
      </Specimen>
      <Specimen
        title="Offline — the list from before, installs wait"
        source="frame/plugins/plugins-model.ts"
        bleed
      >
        <PluginsPlate state="offline" />
      </Specimen>
      <Specimen
        title="VibeField's plugins not answering"
        source="frame/plugins/PluginsView.tsx"
        bleed
      >
        <PluginsPlate state="away" />
      </Specimen>
      <Specimen
        title="A narrow window — two columns, the Essential pack keeping its shape"
        source="frame/plugins/packs-model.ts"
        bleed
      >
        <PluginsPlate state="narrow" />
      </Specimen>
    </Section>
  );
}
