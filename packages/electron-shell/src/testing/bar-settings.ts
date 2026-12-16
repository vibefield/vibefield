// A SETTING TAKEN FROM THE BAR, AS A PERSON TAKES IT (2026-12-16; DESIGN.md §8 "An act that is a choice"): the smokes' one road to a
// choice act's settings, over a selection or in hand. A setting that stands on the bar is pressed there; one its track leaves out is
// a row of the bar's More; and an act whose settings are more than a track holds, or names alone, is a button whose menu lists them.

/** What a smoke's own hands do here. */
export interface BarHands {
  js<T>(expression: string): Promise<T>;
  until(label: string, timeoutMs: number, expression: string): Promise<void>;
  pressSelector(selector: string): Promise<unknown>;
}

/** Whose choice it is: the selected objects' act, or the held object's tool. */
export type SettingOf = "act" | "tool";

const ROW: Readonly<Record<SettingOf, string>> = {
  act: '[data-selection-bar] [data-face-row="selection"]',
  tool: '[data-selection-bar] [data-face-row="hand"]',
};
const MENU = "[data-selection-bar][data-open] .vf-bar-menu";

/** The act's settings on the bar: its track's. */
export const trackSetting = (of: SettingOf, act: string, choice: string): string =>
  `${ROW[of]} [data-track="${of}:${act}"] [data-choice="${choice}"]`;
/** The button that opens all of them. */
const button = (of: SettingOf, act: string): string => `${ROW[of]} [data-act="${of}:${act}"]`;
const more = (of: SettingOf): string => `${ROW[of]} [data-act="more"]`;
/** A setting's row in the open menu. */
export const settingRow = (act: string, choice: string): string =>
  `${MENU} [data-row="choice:${act}:${choice}"]`;

const there = (selector: string): string =>
  `document.querySelector(${JSON.stringify(selector)}) !== null`;
/** The act stands on the bar, whichever way its settings do, and the bar is shown. */
export const settingsShown = (of: SettingOf, act: string): string =>
  `(${there(`${ROW[of]} [data-track="${of}:${act}"]`)} || ${there(button(of, act))}) && document.querySelector("[data-selection-bar]")?.getAttribute("data-shown") === "true"`;
const folded = `document.querySelector("[data-selection-bar]")?.hasAttribute("data-open") === false`;

/** A setting's row brought up: the act's own menu where it is a button, else the bar's More; its fade over. */
export async function openSettingRow(
  h: BarHands,
  of: SettingOf,
  act: string,
  choice: string,
): Promise<void> {
  const opens = (await h.js<boolean>(there(button(of, act)))) ? button(of, act) : more(of);
  await h.pressSelector(opens);
  await h.until(
    `the menu with ${act}'s ${choice}`,
    5_000,
    `(() => { const r = document.querySelector(${JSON.stringify(settingRow(act, choice))}); const m = r?.closest(".vf-bar-menu"); return m != null && getComputedStyle(m).opacity === "1"; })()`,
  );
}

/** A setting taken: one press where it stands on the bar, else its row. */
export async function takeSetting(
  h: BarHands,
  of: SettingOf,
  act: string,
  choice: string,
): Promise<void> {
  const stands = trackSetting(of, act, choice);
  if (await h.js<boolean>(there(stands))) {
    await h.pressSelector(stands);
    return;
  }
  await openSettingRow(h, of, act, choice);
  await h.pressSelector(settingRow(act, choice));
  await h.until("the bar's menu folded", 5_000, folded);
}
