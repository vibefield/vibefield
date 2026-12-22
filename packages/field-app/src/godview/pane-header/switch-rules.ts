import type {
  AgentModelChoice,
  AgentModelControl,
  AgentSwitchModelChange,
} from "@vibefield/contracts";
import type { ChromeRun } from "../monitor/chrome-facts";

// WHAT A RUN'S MODEL AND EFFORT STAND AT (DESIGN.md §8 "Model and effort"): the agent's own list read against the run's own
// row, and what has been asked of it since. Its header's words and its card both read these, so they can't disagree.

/** The part of a run that is its model; its other parts go by their control's role. */
export const MODEL = "model";
export const EFFORT = "effort";

/** An ask is worn this long on its way, and as long once it was sent, unless the row says it sooner; then the row's own word
 * stands again. */
export const WORN_MS = 30_000;

/** One part of a run, asked for. */
export interface Ask {
  readonly part: string;
  readonly value: string;
  readonly change: AgentSwitchModelChange;
}

export const askModel = (choice: AgentModelChoice): Ask => ({
  part: MODEL,
  value: choice.id,
  change: { kind: "model", modelId: choice.id },
});

export const askValue = (control: AgentModelControl, value: string): Ask => ({
  part: control.role,
  value,
  change: { kind: "control", controlId: control.id, value },
});

/** Whether a run's row says it runs this one. Two may be true of one model: an agent lists a default beside its name. */
function runs(run: ChromeRun, choice: AgentModelChoice): boolean {
  const id = run.local?.modelSwitch?.now?.model;
  if (id !== undefined) return choice.id === id || choice.resolvedModelId === id;
  const word = (run.model?.displayName ?? run.model?.id)?.toLowerCase();
  return choice.id.toLowerCase() === word || choice.label.toLowerCase() === word;
}

/** The listed model that serves a run: the last that is true of it, since the later is the one named for it. */
export const servingOf = (
  models: readonly AgentModelChoice[],
  run: ChromeRun,
): AgentModelChoice | undefined => models.filter((choice) => runs(run, choice)).at(-1);

/** The model asked for, else the one that serves. */
export function chosenOf(
  models: readonly AgentModelChoice[],
  run: ChromeRun,
  asks: readonly Ask[],
): AgentModelChoice | undefined {
  const asked = asks.find((ask) => ask.part === MODEL);
  return asked === undefined
    ? servingOf(models, run)
    : models.find((choice) => choice.id === asked.value);
}

/** A model's control of one role; for a model not known, the one every listed model has with the same values. */
export function controlOf(
  models: readonly AgentModelChoice[],
  choice: AgentModelChoice | undefined,
  role: string,
): AgentModelControl | undefined {
  const of = (one: AgentModelChoice | undefined): AgentModelControl | undefined =>
    one?.controls.find((control) => control.role === role);
  if (choice !== undefined) return of(choice);
  const values = (one: AgentModelChoice | undefined): string =>
    JSON.stringify(of(one)?.values.map((value) => value.id));
  return models.every((one) => values(one) === values(models[0])) ? of(models[0]) : undefined;
}

export const offers = (
  control: AgentModelControl | undefined,
  value: string | undefined,
): boolean => control?.values.some((one) => one.id === value) === true;

/** What a run's row says of one of its controls. */
const saysOf = (run: ChromeRun, role: string): string | undefined =>
  role === EFFORT ? run.effort?.value : run.local?.modelSwitch?.now?.controls?.[role];

/** Whether a run's row already says what was asked. */
export function says(run: ChromeRun, ask: Ask, models: readonly AgentModelChoice[]): boolean {
  if (ask.part !== MODEL) return saysOf(run, ask.part) === ask.value;
  const choice = models.find((one) => one.id === ask.value);
  return choice !== undefined && runs(run, choice);
}

/** What one of a run's controls stands at: what was asked of it, else its row's word. A model asked for has its own
 * levels, so a level it doesn't have gives way to its default. Undefined is not known, or nothing to stand at. */
export function standsAt(
  role: string,
  run: ChromeRun,
  models: readonly AgentModelChoice[],
  asks: readonly Ask[],
): { readonly value: string; readonly asked: boolean } | undefined {
  const asked = asks.find((ask) => ask.part === role);
  if (asked !== undefined) return { value: asked.value, asked: true };
  const said = saysOf(run, role);
  if (asks.some((ask) => ask.part === MODEL)) {
    const control = controlOf(models, chosenOf(models, run, asks), role);
    if (!offers(control, said)) {
      const its = control?.defaultValue;
      return its === undefined ? undefined : { value: its, asked: true };
    }
  }
  return said === undefined ? undefined : { value: said, asked: false };
}

/** Why an agent didn't take a change, in the phone's words. `reason` is the owner's own. */
export function refusalWords(reason: string): string {
  if (reason === "working") return "It's mid-turn. Ask again when it's idle.";
  if (reason === "blocked") return "It's waiting on an answer. Ask again after.";
  return `It couldn't take that: ${reason.replace(/\.$/, "")}.`;
}
