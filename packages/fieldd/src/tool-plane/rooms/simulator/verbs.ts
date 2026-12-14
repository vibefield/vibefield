import {
  ObjectManual,
  PAGES_RUN_STILLS_MAX_BYTES,
  PAGES_STILL_MAX_BYTES,
  ShellSimulatorControlParams,
  ShellSimulatorControlResult,
  SIMULATOR_OBJECT,
  SIMULATOR_SCHEMAS,
  type SimulatorVerb,
} from "@vibefield/contracts";
import { RpcCallError } from "../../../native-link";
import type { DeskCaller, DeskVerbs } from "../desk/verbs";
import type { PagesStillsPort } from "../pages/stills";

export interface SimulatorDeps {
  control(params: ShellSimulatorControlParams, signal?: AbortSignal): Promise<unknown>;
  readonly stills: PagesStillsPort;
}

export const isSimulatorVerb = (name: string): name is SimulatorVerb =>
  Object.hasOwn(SIMULATOR_SCHEMAS, name);

const refuse = (fact: string, words: string) =>
  new RpcCallError("PRECONDITION_FAILED", words, false, { fact });

const unavailable = () =>
  new RpcCallError(
    "UNAVAILABLE",
    "Check the iOS Simulator plugin, its permissions and Xcode setup on this Mac.",
    true,
  );

// Once an input may have left fieldd, neither a timeout nor a partial gesture means "nothing happened".
export class SimulatorInterrupted extends RpcCallError {
  constructor() {
    super(
      "UNAVAILABLE",
      "Input stopped and may have partially reached the iPhone. Check the screen before retrying.",
      false,
    );
  }
}

const reasons = {
  busy: "Another call is using this phone. Try again shortly.",
  gone: "This phone changed or closed. Check it with object_open.",
  held: "The user is holding the phone. Wait for them to put it down.",
  parked: "Keep the phone visible on the desk and check simulator_status again.",
  loading: "The iPhone is not ready. Check simulator_status before trying again.",
  limit: "This screenshot would exceed the session’s storage limit.",
  unavailable:
    "The live simulator is unavailable. Check simulator_status and the phone on the desk.",
};

async function control(
  deps: SimulatorDeps,
  params: ShellSimulatorControlParams,
  signal?: AbortSignal,
) {
  const acting =
    params.op === "device" &&
    params.command.action !== "simulator_status" &&
    params.command.action !== "simulator_screenshot";
  let answer: ShellSimulatorControlResult;
  try {
    answer = ShellSimulatorControlResult.parse(await deps.control(params, signal));
  } catch {
    if (acting) throw new SimulatorInterrupted();
    throw unavailable();
  }
  if (answer.result === "refused") {
    if (answer.fact === "interrupted") throw new SimulatorInterrupted();
    throw refuse(answer.fact, reasons[answer.fact]);
  }
  return answer;
}

function screenshotBudget(stills: PagesStillsPort, run: string) {
  try {
    const folder = stills.folderFor(run);
    const budget = Math.min(PAGES_STILL_MAX_BYTES, PAGES_RUN_STILLS_MAX_BYTES - stills.used(run));
    if (budget > 0) return { folder, budget };
  } catch {
    throw new RpcCallError("UNAVAILABLE", "The session’s screenshot folder is unavailable.", true);
  }
  throw refuse("limit", reasons.limit);
}

/** Every call goes through the same desk grant, home and hold checks. No hidden device is
 * created on a read. Only simulator_open can place a new phone, through canvas_place. */
export async function runSimulator(
  deps: SimulatorDeps,
  desk: DeskVerbs,
  caller: DeskCaller,
  name: SimulatorVerb,
  input: unknown,
): Promise<unknown> {
  const run = caller.runtimeRunId;
  if (name === "simulator_models" || name === "simulator_open") {
    if (!desk.simulatorEnabled()) throw unavailable();
    const reply = await control(deps, { op: "models" });
    if (reply.result !== "models" || !desk.simulatorEnabled()) throw unavailable();
    const { setup } = reply;
    if (name === "simulator_models") return { setup };
    if (setup.stage !== "ready")
      throw refuse(
        "needs-you",
        `Simulator setup needs attention (${setup.stage}). Ask the user to finish setup on this Mac.`,
      );
    const choice = SIMULATOR_SCHEMAS.simulator_open.input.parse(input);
    const config = setup.configurations.find(
      (c) =>
        (!choice.runtime || c.runtime === choice.runtime) &&
        (!choice.deviceType || c.models.some((m) => m.deviceType === choice.deviceType)),
    );
    const deviceType = choice.deviceType ?? config?.models[0]?.deviceType;
    if (!config || !deviceType)
      throw refuse(
        "bad-input",
        "Choose a compatible deviceType and runtime from simulator_models.",
      );
    const binding = { deviceType, runtime: config.runtime };
    const manual = ObjectManual.parse(
      await desk.canvas_place(caller, {
        kind: SIMULATOR_OBJECT,
        props: { model: deviceType, binding },
      }),
    );
    return { ref: manual.object.ref, ...binding };
  }

  const { ref, ...args } = SIMULATOR_SCHEMAS[name].input.parse(input);
  const read = name === "simulator_status" || name === "simulator_screenshot";
  return desk.withSimulator(
    caller,
    ref,
    read ? "reading" : "acting",
    async ({ key, binding, signal, onScreen }) => {
      if (!onScreen) {
        if (name === "simulator_status")
          return { ref, ...binding, condition: "parked", ready: false };
        throw refuse("parked", reasons.parked);
      }
      const screenshot =
        name === "simulator_screenshot" ? screenshotBudget(deps.stills, run) : undefined;
      const request = ShellSimulatorControlParams.safeParse({
        op: "device",
        key,
        ...binding,
        command: { action: name, ...args, ...screenshot },
      });
      if (!request.success) throw unavailable();
      const reply = await control(deps, request.data, signal);
      if (name === "simulator_status" && reply.result === "status")
        return { ref, ...binding, condition: reply.condition, ready: reply.ready };
      if (
        screenshot &&
        reply.result === "screenshot" &&
        reply.bytes <= screenshot.budget &&
        deps.stills.holds(run, reply.file)
      ) {
        const { result: _result, ...still } = reply;
        return { ref, ...still };
      }
      if (!read) {
        if (reply.result !== "sent" || signal.aborted) throw new SimulatorInterrupted();
        return { ref, sent: true };
      }
      throw unavailable();
    },
  );
}
