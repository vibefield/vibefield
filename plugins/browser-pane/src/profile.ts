// A PANE'S BROWSER PROFILE, SWITCHED (track BP, BP-S5b, 2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list",
// "The bar's cell"; §9 "The browser pane's acts"; BP-D16 A with both doors, BP-D17 B) — the bar's Browser profile cell, a
// choice standing before Device on the selection bar and in the tools in hand: this Mac's profiles (the host's
// `BROWSER_PROFILES`), the panes' own marked, Mixed when they stand in different ones, and New browser profile… at the
// foot, which asks for a Name. Taking one switches each pane to it — through the host, which keeps it on the pane's Mac,
// never through the board: there is no transaction here, so ⌘Z never undoes a switch (switch back). A run's pane and
// one living elsewhere are none of the person's: the cell offers nothing over them (a host's `own` undefined).
//
// The badge's list (the host's own solid menu, grown from the badge) offers the same, under "Open this page in".

import type {
  ActChoice,
  BrowserProfiles,
  HeldToolDef,
  MenuActionDef,
} from "@vibefield/plugin-sdk/desk";
import { keeperOf, type PaneKeeper } from "./home";

/** The new-profile choice's id: no profile's id is it (theirs are "desk" and `p-…`). */
export const NEW_PROFILE = "new-profile";

/** BP mend 3 (2026-11-28): Browser settings…'s choice id: no profile's id is it either. */
export const BROWSER_SETTINGS = "browser-settings";

/** The most choices ICE reads of an act (0.23.0's `readActChoices`, its MAX_CHOICES): any past it are cut, last first. */
export const ACT_CHOICES_MAX = 64;

/** The longest name New browser profile… takes (DESIGN.md §9, ‹draft›). */
export const PROFILE_NAME_MAX = 40;

/** The cell's words (§9 "The browser pane's acts", BP-D13 A). */
export const PROFILE_WORDS = {
  label: "Browser profile",
  create: "New browser profile…",
  name: "Name",
  /** the word on the button that makes it, as the badge's list says it (2026-12-16; ICE I67) */
  make: "Create",
  /** BP mend 3: the bar's list's foot, as the badge's list's (DESIGN.md §8 "The bar's cell": its list is the badge's) */
  settings: "Browser settings…",
  /** BP mend 3: a pane's profile this Mac's list does not hold, where its host says no words for it (‹draft›). */
  gone: "Not on this Mac",
} as const;

/** The kit's `person` (DESIGN.md §13), by name: a head over shoulders. */
export const PROFILE_GLYPH = "person";

/**
 * THE CELL'S CHOICES NOW: each of this Mac's profiles by name alone (Default first; BP mend 3, 2026-11-28, DESIGN.md
 * §2.11: a profile's light is drawn in one place, the badge — its rows wore a swatch), the one every
 * pane is in marked (none marked while they stand in different ones: the pill says Mixed), then New browser profile…
 * asking for a Name. Undefined — nothing offered — where the list can't be read, or a pane is none of the person's
 * (`owns` holds an undefined: a run's pane, one living elsewhere).
 * BP mend 3 (2026-11-28; DESIGN.md §8 "When its profile is gone"): panes all in ONE profile the list does not hold (deleted,
 * or not on this Mac) are not Mixed: the cell names that state in `gone`'s words (their badge's), marked, at the list's
 * head in a group of its own, and the list offers the others. Taking it switches nothing.
 * BP mend 3 (§8 "The bar's cell": its list is the badge's): Browser settings… stands at its foot after New browser
 * profile… where the host lends a way into Plugins… (`openSettings`). And the list keeps within the ACT_CHOICES_MAX ICE
 * reads, so its foot is never cut: at the most a Mac keeps (Default and 63, 64 in all) the profiles give way first — never
 * Default and never the panes' own — the last in the list's order, each still in the badge's list.
 */
export function profileChoices(
  profiles: Pick<BrowserProfiles, "list" | "openSettings">,
  owns: readonly (string | undefined)[],
  gone?: string,
): ActChoice[] | undefined {
  const first = owns[0];
  if (first === undefined || owns.some((own) => own === undefined)) return undefined;
  let list: ReturnType<BrowserProfiles["list"]>;
  try {
    list = profiles.list();
  } catch {
    return undefined;
  }
  if (list === undefined || list.length === 0) return undefined;
  const on = owns.every((own) => own === first) ? first : undefined;
  const head: ActChoice[] =
    on !== undefined && !list.some((profile) => profile.id === on)
      ? [{ id: on, label: gone ?? PROFILE_WORDS.gone, group: "gone", current: true }]
      : [];
  const foot: ActChoice[] = [];
  foot.push({
    id: NEW_PROFILE,
    label: PROFILE_WORDS.create,
    group: "new",
    fields: [
      {
        id: "name",
        label: PROFILE_WORDS.name,
        kind: "text",
        value: "",
        maxLength: PROFILE_NAME_MAX,
      },
    ],
    verb: PROFILE_WORDS.make,
  });
  if (profiles.openSettings !== undefined)
    foot.push({ id: BROWSER_SETTINGS, label: PROFILE_WORDS.settings, group: "new" });
  // within ICE's bound: Default and the panes' own always, then the others in the list's order while there is room
  const room = ACT_CHOICES_MAX - head.length - foot.length;
  const kept = new Set<string>();
  for (const profile of list)
    if (profile === list[0] || owns.includes(profile.id)) kept.add(profile.id);
  for (const profile of list) {
    if (kept.size >= room) break;
    kept.add(profile.id);
  }
  const rows: ActChoice[] = list
    .filter((profile) => kept.has(profile.id))
    .map((profile) => ({
      id: profile.id,
      label: profile.name,
      group: "profiles",
      ...(profile.id === on ? { current: true } : {}),
    }));
  return [...head, ...rows, ...foot];
}

/** The pane keeper the act reaches: the kind's local where a context hands it, else its world's (hand.ts registers it). */
const keeperIn = (
  world: Parameters<typeof keeperOf>[0],
  local?: unknown,
): PaneKeeper | undefined =>
  typeof (local as Partial<PaneKeeper> | undefined)?.propsOf === "function"
    ? (local as PaneKeeper)
    : keeperOf(world);

/** Faint and inert where nothing can be offered (a run's pane: ICE keeps no act off one object of its type). */
const inert = { enabled: false } as const;

/** THE SELECTION BAR'S CELL — before Device (`PANE_ACTS`). */
export const PANE_PROFILE_ACT: MenuActionDef = {
  id: "profile",
  label: PROFILE_WORDS.label,
  glyph: PROFILE_GLYPH,
  choices: (c) => keeperIn(c.world, c.local)?.profileChoices?.(c.entities),
  state: (c) =>
    keeperIn(c.world, c.local)?.profileChoices?.(c.entities) === undefined ? inert : undefined,
  // the host's switch, never `api.transact`: ⌘Z never reaches it (BP-D17 B)
  run: (api, taken) => {
    keeperOf(api.world)?.chooseProfile?.(api.entities, taken);
  },
};

/** THE SAME IN HAND — before Device (`PANE_HELD_ACTS`). */
export const PANE_PROFILE_TOOL: HeldToolDef = {
  id: "profile",
  label: PROFILE_WORDS.label,
  kind: "action",
  glyph: PROFILE_GLYPH,
  choices: (c) => keeperIn(c.world, c.local)?.profileChoices?.([c.entity]),
  state: (c) =>
    keeperIn(c.world, c.local)?.profileChoices?.([c.entity]) === undefined ? inert : undefined,
  run: (api, taken) => {
    keeperOf(api.world)?.chooseProfile?.([api.entity], taken);
  },
};
