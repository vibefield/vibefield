// THE SERVICES A STILL LENDS (BP-S5a, 2026-11-27): a plugin whose kind reads a service the HOST lends — something it is
// told rather than something it keeps, as a browser pane is told which browser profile's badge it wears — authors what its
// stills are lent, `<plugin>/playground/services.ts`, default-exporting `(state) => Lent[]`: the services lent while that
// state's stills are drawn (`service(key, value)` entries, through the SDK's `/desk` door), and none for a state it does not
// name, so every other state is drawn as it always was. `--still` lends them beside the desk's hand and the faces, and a
// state whose kind READ one is drawn with them (`lent` names each one read). Absent: nothing more lent. Authoring-time only,
// as `states.ts` and `live.ts` are: never in a `.vfplugin`.

import type { service } from "@vibecook/ice/desk";
import { type Refusal, refusal } from "./verdict";

export const SERVICES_RELATIVE_PATH = "playground/services.ts";

/** The name a pack's PICTURE asks its services by (`--picture`, MK-S2, 2026-12-16): its mat and its page are drawn with what
 * the plugin lends this name, as a state's stills are with what it lends that state. A plugin that does not name it lends none. */
export const PICTURE_SERVICES = "picture";

/** One service as a still lends it (ICE's `Lent`: its key and the thing). */
export type StillLent = ReturnType<typeof service>;

/** What a plugin's `playground/services.ts` default-exports: the services a state's stills are lent. */
export type StillServices = (state: string) => readonly StillLent[];

export type StillServicesRead =
  | { readonly ok: true; readonly services: StillServices }
  | ({ readonly ok: false } & Refusal);

/** Read the loaded module's default export as the services a still lends. */
export function readServicesModule(mod: Record<string, unknown>): StillServicesRead {
  const declared = mod.default;
  if (typeof declared !== "function")
    return {
      ok: false,
      ...refusal(
        "services-invalid",
        `${SERVICES_RELATIVE_PATH} default-exports ${declared === undefined ? "nothing" : `a ${typeof declared}`}`,
        {
          expected:
            "export default (state) => [service(KEY, value), …] — none for a state it does not name",
        },
      ),
    };
  return { ok: true, services: declared as StillServices };
}

/** The services a state's stills are lent, each counted where it is USED (a method called on it, its name told) — whether the
 * kind READ what was lent. A state the plugin lends nothing is lent nothing; what it answers that is no service is refused. */
export function lendFor(
  services: StillServices | undefined,
  state: string,
  used: (name: string) => void,
): StillLent[] {
  if (services === undefined) return [];
  const lent = services(state);
  if (!Array.isArray(lent))
    throw new Error(`${SERVICES_RELATIVE_PATH} answered no list for the state "${state}"`);
  return lent.map((entry: StillLent) => {
    const name = (entry as Partial<StillLent> | undefined)?.key?.name;
    if (typeof name !== "string" || typeof entry.value !== "object" || entry.value === null)
      throw new Error(
        `${SERVICES_RELATIVE_PATH} lent "${state}" something that is no service(key, value) entry`,
      );
    const value = new Proxy(entry.value as object, {
      get(target, prop, receiver) {
        const got = Reflect.get(target, prop, receiver);
        if (typeof got !== "function") return got;
        return (...args: unknown[]) => {
          used(name);
          return Reflect.apply(got, target, args);
        };
      },
    });
    return { key: entry.key, value };
  });
}
