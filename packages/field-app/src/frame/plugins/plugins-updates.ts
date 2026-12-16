import type { PluginRecord, PluginRegistrySnapshot } from "@vibefield/contracts";
import { cardPowers, type InstallCard, type PageAct } from "./plugins-install";
import { listNames, UPDATE_CARD_WORDS, UPDATE_WORDS } from "./plugins-words";

// AN UPDATE AND THE UPDATE CARD'S WINDOW HALF (MK-UC's UC-C; DESIGN.md §8 "Updates" and §9
// "Updates"; James's pick on the board, 2026-11-12 06:08:01Z: "Yes: show the card when an update
// asks for more"). MK-S2 (2026-12-16; §8 "In packs"): a pack with a newer version in the plugin
// list says Update on its mat's pill, and its step while it runs; Updates' tab, its rows and Update
// all went with the tabs. An Update downloads first (`plugins.install.prepare` with `update`), and
// fieldd says what the downloaded plugin can do that the version you have can't; when that is
// nothing and it removes no object it is taken at once, still one press, and otherwise the update
// card stands where the act stands on the pack's page: the install card (`plugins-install.ts`,
// `InstallCard.tsx`), its ask, its lead and its act's word its own, naming the new powers alone.
// Pure: the controller holds the flow, and the tests read the same functions.

/** fieldd's own compare (`fieldd/src/plugin-install.ts`, `semverNewer`): a.b.c only, a prerelease
 * tag dropped, so the window lists the updates fieldd counts for the Me menu's row. */
export function versionNewer(candidate: string, installed: string): boolean {
  const parse = (version: string): number[] => version.split("-")[0]?.split(".").map(Number) ?? [];
  const a = parse(candidate);
  const b = parse(installed);
  for (let i = 0; i < 3; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** Each object a plugin adds, by its type, said by its pegboard label (or its title). */
function labelsOf(record: PluginRecord): Map<string, string> {
  return new Map<string, string>(
    record.contributions.objects.map((object) => [object.type, object.tray?.label ?? object.title]),
  );
}

/** The objects `installed` adds that `update` doesn't, by their labels: what an update leaves
 * missing on your desks. */
export function removedObjects(installed: PluginRecord, update: PluginRecord): string[] {
  const kept = new Set(update.contributions.objects.map((object) => object.type));
  return [...labelsOf(installed)].filter(([type]) => !kept.has(type)).map(([, label]) => label);
}

/** Where one update stands, for the plugin it updates: its download, its card (the row fieldd
 * answered for the download, what it can do that the version you have can't — null when fieldd
 * didn't say — and the objects it leaves missing), or its Update sent. */
export type UpdateStep =
  | { readonly step: "downloading" }
  | {
      readonly step: "card";
      readonly candidate: string;
      readonly record: PluginRecord;
      readonly asksFor: readonly string[] | null;
      readonly removes: readonly string[];
    }
  | { readonly step: "updating"; readonly version: string };

/** One update under way, the only one: started from its mat's pill (`mat`), or standing on its pack's page (`page`), where
 * its card stands. */
export interface UpdateFlow {
  readonly id: string;
  readonly where: "mat" | "page";
  readonly at: UpdateStep;
}

/** Whether an update's download stops at its card: fieldd says it can do more (or doesn't say), or
 * it leaves an object missing. Otherwise it is taken at once: one press. */
export function asksFirst(asksFor: readonly string[] | null, removes: readonly string[]): boolean {
  return asksFor === null || asksFor.length > 0 || removes.length > 0;
}

/** The update card (§9 "Updates", the update card): the install card's own, read from the plugin
 * just downloaded — its ask, the new powers alone under "This version can also:", the objects it
 * leaves missing, where it updates (this desktop alone), and its act's word. */
export function updateCard(
  record: PluginRecord,
  asksFor: readonly string[] | null,
  removes: readonly string[],
  snapshot: PluginRegistrySnapshot | null,
  onMac: boolean,
): InstallCard {
  const powers = asksFor === null ? [] : cardPowers(record, snapshot, onMac, asksFor);
  return {
    ask: UPDATE_CARD_WORDS.ask(record.title),
    adds: null,
    objects: [],
    tools: null,
    can: powers.length > 0 ? UPDATE_CARD_WORDS.can : null,
    powers,
    reaches: UPDATE_CARD_WORDS.here(onMac),
    desktops: [],
    missing: removes.length > 0 ? UPDATE_CARD_WORDS.missing(listNames(removes)) : null,
    confirm: UPDATE_CARD_WORDS.confirm,
  };
}

/** What an update under way puts where the act stands on its pack's page: its download, its card, or Updating…; null
 * while none is under way for this pack. */
export function updateAct(
  flow: UpdateFlow | null,
  id: string,
  snapshot: PluginRegistrySnapshot | null,
  onMac: boolean,
  away: boolean,
): PageAct | null {
  if (flow === null || flow.id !== id) return null;
  switch (flow.at.step) {
    case "downloading":
      return { kind: "downloading" };
    case "card":
      return {
        kind: "card",
        card: updateCard(flow.at.record, flow.at.asksFor, flow.at.removes, snapshot, onMac),
        live: !away,
      };
    case "updating":
      return { kind: "installing", words: UPDATE_WORDS.updating };
  }
}
