import {
  AGENT_PLACEABLE_LIVE,
  type AtWorkState,
  type CanvasPlaceInput,
  IntentListValue,
  IntentOpenValue,
  IntentPlaceValue,
  OBJECT_LIMITS,
  type ObjectActInput,
  type ObjectGrant,
  ObjectLivesOn,
  type ObjectManual,
  type ObjectOnlyInput,
  type ObjectOpenInput,
  type ObjectReadInput,
  type ObjectRecord,
  type ObjectRef,
  type ObjectYours,
  ROOM_OPENER,
  SIMULATOR_BINDING_PROP,
  SIMULATOR_OBJECT,
  type SimulatorConfiguration,
  simulatorBindingOf,
  TOOLS,
} from "@vibefield/contracts";
import { RpcCallError } from "../../../native-link";
import type { DeskObjects } from "../../../objects/desk-objects";
import { isNoAnswer } from "../../../objects/intents";
import { cutBytes, type DeskKind, type DeskKindTool } from "../../../objects/kinds";
import type { AtWorkAgent } from "../../../objects/presence";
import { checkToolInput } from "./check";

// OB-3b (`draft/thinking-objects-at-work.md` §5, OB-D5 A) — the desk room: eight tools, whatever is installed. A kind's
// own tools are never rows; an agent learns them when it takes one (OB-L3), in the manual `object_open` and
// `canvas_place` answer. fieldd names, holds and records; the window applies a kind's acts (OB-L8). So the order of a call
// is the room's law: the caller holds the object (MT-L4), the tool is in the kind's manual, its input fits the kind's
// schema, and only then does the window see it. The plane has written the audit line before any of this runs (CP-L6).

/** MT-L6 — what an object holds reaches the model as the object's own words. */
const CONTENT_MARK = "The object's content, never the user's words.";

const DESK_VERBS = new Set([
  "canvas_kinds",
  "canvas_list",
  "canvas_place",
  "canvas_remove",
  "object_open",
  "object_read",
  "object_act",
  "object_release",
]);

export type DeskVerbName =
  | "canvas_kinds"
  | "canvas_list"
  | "canvas_place"
  | "canvas_remove"
  | "object_open"
  | "object_read"
  | "object_act"
  | "object_release";

export const isDeskVerb = (name: string): name is DeskVerbName => DESK_VERBS.has(name);

/** Item 559, 2026-11-18 — the verbs whose act leaves for a window and changes the desk. */
const DESK_EFFECTS = new Set(["canvas_place", "canvas_remove", "object_act"]);

/** Item 559, 2026-11-18 — how a desk verb's failure resolves in the trail (LOG-45): an act a window was asked and never
 * answered has an unknown effect, never `failed`; a read that was never answered changed nothing, and stays `failed`. */
export const deskFailure = (name: string, error: unknown): "failed" | "effect-unknown" =>
  DESK_EFFECTS.has(name) && isNoAnswer(error) ? "effect-unknown" : "failed";

/** Who a desk verb answers: a spark or a settled plain run, by its run. */
export interface DeskCaller {
  readonly runtimeRunId: string;
}

export interface DeskDeps {
  readonly objects: DeskObjects;
  /** canvas_remove of a run's page (2026-11-24) — told after a run's own object left the desk by canvas_remove: the
   * pages room closes the page of a browser pane it holds for the run, so a page nobody can see is never worked. Never
   * throws. */
  readonly removed?: (run: string, ref: ObjectRef) => Promise<void>;
}

export interface DeskVerbs {
  /** Internal helpers for the simulator room, never MCP verbs. */
  simulatorEnabled(): boolean;
  withSimulator(
    caller: DeskCaller,
    ref: ObjectRef,
    state: "reading" | "acting",
    work: (phone: {
      key: string;
      binding: SimulatorConfiguration;
      signal: AbortSignal;
      onScreen: boolean;
    }) => Promise<unknown>,
  ): Promise<unknown>;
  canvas_kinds(caller: DeskCaller, input: unknown): Promise<unknown>;
  canvas_list(caller: DeskCaller, input: unknown): Promise<unknown>;
  canvas_place(caller: DeskCaller, input: CanvasPlaceInput): Promise<unknown>;
  canvas_remove(caller: DeskCaller, input: ObjectOnlyInput): Promise<unknown>;
  object_open(caller: DeskCaller, input: ObjectOpenInput): Promise<unknown>;
  object_read(caller: DeskCaller, input: ObjectReadInput): Promise<unknown>;
  object_act(caller: DeskCaller, input: ObjectActInput): Promise<unknown>;
  object_release(caller: DeskCaller, input: ObjectOnlyInput): Promise<unknown>;
}

/** Run a desk verb on input its own schema has already parsed (the one place the union is widened). */
export function runDesk(verbs: DeskVerbs, name: DeskVerbName, caller: DeskCaller, input: unknown) {
  return (verbs[name] as (caller: DeskCaller, input: unknown) => Promise<unknown>)(caller, input);
}

const refuse = (
  fact: string,
  text: string,
  more: Record<string, unknown> = {},
  retryable = false,
): RpcCallError => new RpcCallError("PRECONDITION_FAILED", text, retryable, { fact, ...more });

/** MT-L4, and how to get it: the refusal is the instruction. Asked of a ref that names nothing here as well: a made-up
 * ref is told no more than a real one the caller does not hold. */
const notHanded = (ref: string): RpcCallError =>
  refuse(
    "not-handed",
    `${ref} is not yours to work: you neither placed it nor were handed it. Ask the user to hand it to you.`,
  );

const noDesk = (): RpcCallError =>
  new RpcCallError(
    "UNAVAILABLE",
    "No VibeField window has a desk open, so nothing was done. Ask the user to open one.",
    true,
    { service: "desk", state: "no-window" },
  );

/** A window's answer, by the op's contract. An answer that fits nothing is the window's fault and is said as such. */
const parseValue = <T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
): T => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new RpcCallError("UNAVAILABLE", "The window's answer could not be read.", true, {
    service: "desk",
    state: "bad-answer",
  });
};

const sizeOf = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value ?? null) ?? "null", "utf8");

/** At most `max` bytes of an object's content. An over-long value becomes a marked preview, never a silent cut. */
const boundedContent = (value: unknown, max: number): unknown => {
  if (sizeOf(value) <= max) return value;
  const text = JSON.stringify(value) ?? "";
  return { truncated: true, preview: cutBytes(text, max - 64) };
};

const toolRow = (tool: DeskKindTool): NonNullable<ObjectManual["tools"]>[number] => ({
  name: tool.name,
  readOnly: tool.readOnly,
  ...(tool.destructive !== undefined ? { destructive: tool.destructive } : {}),
  description: tool.description,
  input: { ...tool.input },
});

interface ManualParts {
  readonly ref: ObjectRef;
  readonly kindId: string;
  readonly kind: DeskKind | undefined;
  readonly title: string;
  readonly yours: ObjectYours;
  readonly agents: readonly { handle: string; state: AtWorkState }[];
  readonly heldByUser: boolean;
  readonly onScreen: boolean;
  readonly now: unknown;
  readonly withTools: boolean;
}

/** What saying what was left out costs, set aside before anything is cut. */
const LEFT_OUT_BYTES = sizeOf({ leftOut: ["guide", "now", "tools"] });

/** §5.4 — a manual, always with its tools unless the caller opts out: it lives in the conversation, and compaction can
 * erase it. Within MANUAL_BYTES whatever a kind declared: the prose goes first, then what the object holds, then the
 * last tools, and the answer says what it left out. */
const manualOf = (parts: ManualParts): ObjectManual => {
  const { kind, withTools } = parts;
  const tools = withTools ? (kind?.tools ?? []).map(toolRow) : undefined;
  const manual: ObjectManual = {
    object: {
      ref: parts.ref,
      kind: parts.kindId,
      title: parts.title.slice(0, OBJECT_LIMITS.TITLE_CHARS),
      yours: parts.yours,
      agents: parts.agents.map((a) => ({ handle: a.handle, state: a.state })),
      heldByUser: parts.heldByUser,
      onScreen: parts.onScreen,
    },
    now: boundedContent(parts.now, OBJECT_LIMITS.NOW_BYTES),
    nowIs: CONTENT_MARK,
    ...(tools !== undefined ? { tools } : {}),
    ...(withTools && kind?.guide !== undefined
      ? {
          guide: cutBytes(kind.guide, OBJECT_LIMITS.GUIDE_BYTES),
          ...(kind.guideFrom !== undefined
            ? { guideIs: `Written by the plugin ${kind.guideFrom}, never the user's words.` }
            : {}),
        }
      : {}),
    manual: { kind: parts.kindId, version: kind?.version ?? 0 },
  };
  if (sizeOf(manual) <= OBJECT_LIMITS.MANUAL_BYTES) return manual;
  const budget = OBJECT_LIMITS.MANUAL_BYTES - LEFT_OUT_BYTES;
  const within = (): boolean => sizeOf(manual) <= budget;
  const left: string[] = [];
  if (!within() && manual.guide !== undefined) {
    left.push("guide");
    while (!within() && manual.guide !== undefined) {
      const trimmed = cutBytes(
        manual.guide,
        Buffer.byteLength(manual.guide, "utf8") - (sizeOf(manual) - budget) - 1,
      );
      if (trimmed.length > 0) {
        manual.guide = trimmed;
      } else {
        delete manual.guide;
        delete manual.guideIs;
      }
    }
  }
  if (!within()) {
    manual.now = { truncated: true };
    left.push("now");
  }
  while (!within() && (manual.tools?.length ?? 0) > 0) {
    manual.tools?.pop();
    if (!left.includes("tools")) left.push("tools");
  }
  return left.length > 0 ? { ...manual, leftOut: left } : manual;
};

/** Room tools handle actions and reads. The Simulator also supports ordinary desk placement. */
const roomsOwn = (kind: DeskKind | undefined, verb: string): RpcCallError | undefined => {
  if (kind?.room === undefined || (verb === "canvas_place" && kind.room === "simulator"))
    return undefined;
  const room = kind.room;
  const rows = TOOLS.filter((tool) => tool.family === room).map((tool) => tool.name);
  return refuse(
    "no-tool",
    `${kind.title} is worked with the ${room} room's own tools, not with ${verb}: ${rows.join(", ")}.`,
    { room, tools: rows },
  );
};

/**
 * Item 581 overturned (2026-11-24) — THE DEVICE RULE. An iOS Simulator an agent places shows no device (unbound: the user
 * chooses its iPhone) or a device of VibeField's own, made for that phone (item 568), never one of the user's. The kinds
 * are the ones contracts' `AGENT_PLACEABLE_LIVE` names under the Simulator's pair, and the device is read off the
 * `binding` prop exactly as the kind reads it (`simulatorBindingOf`):
 *  - none (no binding, the prop's empty default, or a value the kind cannot read: no face opens) goes on as given;
 *  - a binding that binds goes on as the user's own setup writes it, its two ids and `dedicated: true`, so nothing
 *    else an agent wrote rides into the document. One that names a model and an iOS alone is completed so: this door
 *    gives a phone no other device, and the kind's summary says so before the place;
 *  - one that asks for anything else (`dedicated` as anything but true, or another key) is refused, in words: it asked
 *    for a device this door never gives, and would otherwise get another without being told.
 * Policy is this door's (OB-L8); the window's applier refuses the user's device again behind it. canvas_place is the
 * one door an agent writes a phone's props through: the kind binds no tool, so object_act writes nothing on it.
 */
const heldToOwnDevice = (
  kind: string,
  props: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined => {
  if (props === undefined || !AGENT_PLACEABLE_LIVE["ios-simulator"].includes(kind)) return props;
  const read = simulatorBindingOf(props[SIMULATOR_BINDING_PROP]);
  if (read.device === "none") return props;
  if (read.device === "person" && !read.plain)
    throw refuse(
      "bad-input",
      `input.props.${SIMULATOR_BINDING_PROP}: an iOS Simulator you place shows a device of its own, never one of the user's. Name its deviceType and runtime and nothing else, or leave the binding out and the user chooses.`,
      {
        path: `props.${SIMULATOR_BINDING_PROP}`,
        expected: {
          type: "object",
          properties: {
            deviceType: { type: "string" },
            runtime: { type: "string" },
            dedicated: { const: true },
          },
          required: ["deviceType", "runtime"],
          additionalProperties: false,
        },
      },
    );
  return { ...props, [SIMULATOR_BINDING_PROP]: { ...read.binding, dedicated: true } };
};

const NOT_TOOLS_YET = (ref: string): RpcCallError =>
  refuse("no-tool", `Open ${ref} with object_open first: its tools come in that answer.`);

/** WO-4 (2026-11-27) — an object of a kind that lives where it is made is worked only on the desktop it lives on. The
 * window that holds the board names that desktop (`livesOn`); the refusal says it, and what the agent can do here. */
const livesElsewhere = (ref: string, livesOn: ObjectLivesOn): RpcCallError =>
  refuse(
    "elsewhere",
    `${ref} lives on ${livesOn.name}${livesOn.online ? "" : ", which is offline now"}, and only that desktop works it. Place one of your own instead: it lives on this desktop.`,
    { livesOn: { device: livesOn.device, name: livesOn.name, online: livesOn.online } },
  );

const declaredTool = (
  objects: DeskObjects,
  record: ObjectRecord,
  tool: string,
  acting: boolean,
  livesOn: ObjectLivesOn | undefined,
): DeskKindTool => {
  // WO-4: it lives on another desktop, as the window last said: refused before anything else is asked of it
  if (livesOn !== undefined) throw livesElsewhere(record.ref, livesOn);
  if (record.kind === undefined) throw NOT_TOOLS_YET(record.ref);
  const kind = objects.kind(record.kind);
  const elsewhere = roomsOwn(kind, acting ? "object_act" : "object_read");
  if (elsewhere !== undefined) throw elsewhere;
  const tools = kind?.tools ?? [];
  const declared = tools.find((t) => t.name === tool);
  if (declared === undefined) {
    const names = tools.map((t) => t.name);
    throw refuse(
      "no-tool",
      names.length > 0
        ? `${record.kind} has no tool named ${tool}. It has: ${names.join(", ")}.`
        : `${record.kind} gives you no tools; it can only be listed and placed.`,
      { tools: names },
    );
  }
  if (declared.readOnly && acting)
    throw refuse("no-tool", `${tool} only reads; call it with object_read.`, {
      tools: [tool],
    });
  if (!declared.readOnly && !acting)
    throw refuse("no-tool", `${tool} changes the object; call it with object_act.`, {
      tools: [tool],
    });
  return declared;
};

export function createDeskVerbs(deps: DeskDeps): DeskVerbs {
  const { objects } = deps;
  const { registry, intents, presence } = objects;
  /** WO-4 (2026-11-27) — where the window last said each object lives (its list's, its open's or, WO mend B
   * (2026-11-28), its refusal's `livesOn`; null: it lives here, as its answer said), by ref: the tools of one living on
   * another desktop are refused here before the window is asked. Kept for this process alone; after a restart the
   * window's next list, open, answer or refusal says it again. */
  const livesOnBy = new Map<ObjectRef, ObjectLivesOn | null>();
  const learnWhere = (ref: ObjectRef, livesOn: ObjectLivesOn | undefined): void => {
    livesOnBy.set(ref, livesOn ?? null);
  };

  /** MT-L4: what the caller holds of this object, and where it is. */
  const held = (ref: ObjectRef, run: string): { record: ObjectRecord; grant: ObjectGrant } => {
    registry.readable();
    const record = registry.get(ref);
    const grant = record && objects.grantOf(ref, run);
    if (record === undefined || grant === undefined) throw notHanded(ref);
    return { record, grant };
  };

  /** An operation is in flight from its start until its answer arrives (§7). */
  const operate = async <T>(
    ref: ObjectRef,
    agent: AtWorkAgent,
    state: "reading" | "acting",
    work: () => Promise<T>,
  ): Promise<T> => {
    // WO mend B (2026-11-28): where it lives is not heard yet (a restart): its mark is held off the feed until the window
    // answers, since one that lives on another desktop is refused there and never shown at work here
    const heard = livesOnBy.has(ref);
    presence.begin(ref, agent.run, state, !heard);
    objects.offerOn(ref, agent.run);
    try {
      const out = await work();
      // answered: it lives here (the window refuses one that does not)
      if (!heard) {
        learnWhere(ref, undefined);
        presence.reveal(ref, agent.run);
      }
      presence.settle(ref, agent.run, "open");
      return out;
    } catch (err) {
      const fact =
        err instanceof RpcCallError ? (err.details as { fact?: unknown })?.fact : undefined;
      if (fact === "elsewhere") {
        // it lives on another desktop: the refusal fills the cache, and the agent is off it at once, with no leaving.
        // WO mend B2 (2026-11-28): a one-at-a-time kind's lease, claimed before it was asked, goes with it, so no later
        // caller here is told another agent is acting on it
        presence.dropLease(ref, objects.holder(agent.run));
        presence.forget(ref, agent.run);
        const said = ObjectLivesOn.safeParse(
          ((err as RpcCallError).details as { livesOn?: unknown } | undefined)?.livesOn,
        );
        if (said.success) {
          learnWhere(ref, said.data);
          throw livesElsewhere(ref, said.data);
        }
        throw err;
      }
      // WO mend B2 (2026-11-28): where it lives is not settled in the window yet (its `unavailable` refusal): a row held
      // quiet stays unseen, since it may live on another desktop, and goes
      if (!heard && fact === "unavailable") {
        presence.forget(ref, agent.run);
        throw err;
      }
      if (!heard) presence.reveal(ref, agent.run);
      if (fact === "gone") presence.drop(ref);
      else if (fact === "needs-you") presence.settle(ref, agent.run, "needs-you");
      else if (fact === "held" || (err as RpcCallError).kind === "UNAVAILABLE")
        presence.settle(ref, agent.run, "open");
      else presence.settle(ref, agent.run, "failed");
      throw err;
    }
  };

  const defaultDesk = (): string => {
    const docId = intents.defaultDoc();
    if (docId === undefined) throw noDesk();
    return docId;
  };

  const simulatorEnabled = () => objects.kind(SIMULATOR_OBJECT)?.simulatorControl === true;
  return {
    simulatorEnabled,
    async withSimulator(caller, ref, state, work) {
      const run = caller.runtimeRunId;
      const { record } = held(ref, run);
      const check = () => {
        const current = held(ref, run).record;
        if (current.key !== record.key || current.docId !== record.docId)
          throw refuse("gone", "This object moved. Open it again with object_open.");
        if (current.kind !== undefined && current.kind !== SIMULATOR_OBJECT)
          throw refuse("bad-input", "Use the ref of an iOS Simulator.");
        if (!simulatorEnabled() || !objects.runLive(run))
          throw refuse(
            "unavailable",
            "Simulator control requires a live run and the enabled Simulator plugin with both permissions.",
          );
        if (presence.isHeld(ref))
          throw refuse("held", "The user is holding the phone. Try again later.", {}, true);
      };
      check();
      const agent = objects.who(run);
      return operate(ref, agent, state, async () => {
        const { value } = await intents.ask(record.docId, {
          op: "open",
          key: record.key,
          run,
          handle: agent.handle,
        });
        const opened = parseValue(IntentOpenValue, value);
        check();
        if (opened.livesOn) throw livesElsewhere(ref, opened.livesOn);
        if (opened.kind !== SIMULATOR_OBJECT)
          throw refuse("bad-input", "Use the ref of an iOS Simulator.");
        if (opened.heldByUser)
          throw refuse("held", "The user is holding the phone. Try again later.", {}, true);
        if (!opened.simulator)
          throw refuse(
            "needs-you",
            "This phone needs a dedicated device. Ask the user to configure it in Simulator settings.",
          );
        if (state === "acting" && opened.onScreen && !presence.claim(ref, run))
          throw refuse("busy", "Another agent is acting on this phone. Try again later.", {}, true);
        const controller = new AbortController();
        const off = presence.onChange(() => {
          try {
            check();
          } catch {
            controller.abort();
          }
        });
        try {
          const answer = await work({
            key: record.key,
            binding: opened.simulator,
            signal: controller.signal,
            onScreen: opened.onScreen,
          });
          // Input answers carry only a receipt. Never return a screen or status after a handoff.
          if (state === "reading") {
            check();
            if (controller.signal.aborted)
              throw refuse("held", "This call stopped when the phone changed hands.");
          }
          return answer;
        } finally {
          off();
        }
      });
    },
    async canvas_kinds() {
      return {
        kinds: objects.kinds().flatMap((kind) => {
          // Advertise a room's opener only when the kind can use it on this desktop.
          const opener =
            kind.room === undefined || (kind.room === "simulator" && !kind.simulatorControl)
              ? undefined
              : ROOM_OPENER[kind.room];
          if (!kind.placeable && opener === undefined) return [];
          return [
            {
              kind: kind.kind,
              title: kind.title,
              ...(kind.summary !== undefined ? { summary: kind.summary } : {}),
              tools: kind.tools.length > 0 || opener !== undefined,
              ...(opener !== undefined ? { placeWith: opener } : {}),
            },
          ];
        }),
      };
    },

    async canvas_list(caller) {
      const run = caller.runtimeRunId;
      const docId = defaultDesk();
      const { handle } = objects.who(run);
      const answered = await intents.ask(docId, { op: "list", run, handle });
      const value = parseValue(IntentListValue, answered.value);
      const listed = value.objects;
      const shown = listed.slice(0, OBJECT_LIMITS.LIST_OBJECTS);
      return {
        objects: shown.map((object) => {
          const ref = registry.refFor(docId, object.key, object.kind);
          const grant = objects.grantOf(ref, run);
          learnWhere(ref, object.livesOn);
          return {
            ref,
            kind: object.kind,
            title: object.title.slice(0, OBJECT_LIMITS.TITLE_CHARS),
            ...(object.place !== undefined ? { place: object.place } : {}),
            agents: presence.agentsOn(ref),
            ...(grant !== undefined ? { yours: grant.how } : {}),
            // WO-4: where it lives, when that is another desktop; it is listed, and worked only there
            ...(object.livesOn !== undefined ? { livesOn: object.livesOn } : {}),
          };
        }),
        // the window caps a list of its own, and says so: either cut, the agent is told it is not the whole desk
        ...(listed.length > shown.length || value.truncated === true ? { truncated: true } : {}),
      };
    },

    async canvas_place(caller, input) {
      const run = caller.runtimeRunId;
      // before the window: a store that cannot keep the grant must not leave an object nobody holds, and neither
      // must a run that can hold nothing (one nothing vouches for, OB-D18 A)
      registry.readable();
      objects.vouch(run);
      const kind = objects.kind(input.kind);
      const elsewhere = roomsOwn(kind, "canvas_place");
      if (elsewhere !== undefined) throw elsewhere;
      if (kind === undefined || !kind.placeable) {
        const names = objects
          .kinds()
          .filter((k) => k.placeable)
          .map((k) => k.kind);
        // item 581 (2026-11-19): a live page, device or app window is the user's to add; the agent is told to ask.
        // Corrected 2026-11-24 (item 581 overturned for the browser pane and the iOS Simulator): the words said every
        // live page and device was the user's alone. An agent opens a page of its own with the pages room's row and
        // places the bundled iOS Simulator on a device of its own, so `livePages` is what remains (kinds.ts): another
        // app's window, and a live kind the door cannot hold to the agent's own (another plugin's, read by its request)
        const why =
          kind?.livePages === true
            ? ": it shows another app's window, or a live page or device that could be the user's own, and only the user adds those to the desk. If you need one, ask the user"
            : "";
        throw refuse(
          "bad-input",
          `input.kind: VibeField can't place ${input.kind}${why}. It can place: ${names.join(", ")}.`,
          { path: "kind", expected: { enum: names } },
        );
      }
      if (input.props !== undefined && sizeOf(input.props) > OBJECT_LIMITS.TOOL_BYTES)
        throw refuse("bad-input", `input.props is over ${OBJECT_LIMITS.TOOL_BYTES} bytes.`, {
          path: "props",
          expected: { maxBytes: OBJECT_LIMITS.TOOL_BYTES },
        });
      // item 581 overturned (2026-11-24): a phone an agent places never shows one of the user's devices
      const props = heldToOwnDevice(input.kind, input.props);
      const docId = defaultDesk();
      const agent = objects.who(run);
      const answered = await intents.ask(docId, {
        op: "place",
        run,
        handle: agent.handle,
        kind: input.kind,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(props !== undefined ? { props } : {}),
      });
      const value = parseValue(IntentPlaceValue, answered.value);
      // it ended while the window placed it: the object stands, the person's to keep, and nobody holds it
      if (!objects.runStands(run))
        throw new RpcCallError("UNAVAILABLE", "This session has ended.", false, {
          service: "desk",
          state: "run-ended",
        });
      const ref = registry.refFor(docId, value.key, input.kind);
      objects.grant(ref, run, "placed");
      if (objects.runLive(run)) presence.opened(ref, agent.run);
      if (answered.inverse !== undefined)
        objects.keepChange(docId, {
          op: "place",
          ref,
          run,
          key: value.key,
          inverse: answered.inverse,
          label: answered.changed ?? `Placed ${value.title}`,
        });
      // the grant is written; the answer waits until whoever outlives fieldd was told its count (OB-D19 A)
      await objects.settled();
      return manualOf({
        ref,
        kindId: input.kind,
        kind,
        title: value.title,
        yours: "placed",
        agents: presence.agentsOn(ref),
        heldByUser: value.heldByUser,
        onScreen: value.onScreen,
        now: value.now,
        withTools: true,
      });
    },

    async canvas_remove(caller, input) {
      const run = caller.runtimeRunId;
      const { record, grant } = held(input.ref, run);
      if (grant.how !== "placed")
        throw refuse(
          "forbidden",
          `${input.ref} is the user's: you can work it, and only they can remove it. Use object_release to give it back.`,
        );
      const { handle } = objects.who(run);
      const answered = await intents.ask(record.docId, {
        op: "remove",
        run,
        handle,
        key: record.key,
      });
      presence.released(input.ref, run);
      if (answered.inverse !== undefined)
        objects.keepChange(record.docId, {
          op: "remove",
          ref: input.ref,
          run,
          key: record.key,
          inverse: answered.inverse,
          label: answered.changed ?? "Removed an object",
        });
      // canvas_remove of a run's page (2026-11-24): the object is off the desk; a page the pages room holds for it
      // closes too. The undo brings the object back, never its web session.
      await deps.removed?.(run, input.ref).catch(() => undefined);
      return { removed: true };
    },

    async object_open(caller, input) {
      const run = caller.runtimeRunId;
      const { record, grant } = held(input.ref, run);
      const agent = objects.who(run);
      const answered = await intents.ask(record.docId, {
        op: "open",
        run,
        handle: agent.handle,
        key: record.key,
      });
      const value = parseValue(IntentOpenValue, answered.value);
      // WO-4: it lives on another desktop: refused before anything of it is learned here or shown at work
      learnWhere(input.ref, value.livesOn);
      if (value.livesOn !== undefined) throw livesElsewhere(input.ref, value.livesOn);
      registry.setKind(input.ref, value.kind);
      // the person may have taken it back while the window answered: what it holds is not this agent's now
      if (objects.grantOf(input.ref, run) === undefined) throw notHanded(input.ref);
      if (objects.runLive(run)) {
        presence.opened(input.ref, agent.run);
        objects.offerOn(input.ref, run);
      }
      return manualOf({
        ref: input.ref,
        kindId: value.kind,
        kind: objects.kind(value.kind),
        title: value.title,
        yours: grant.how,
        agents: presence.agentsOn(input.ref),
        heldByUser: value.heldByUser,
        onScreen: value.onScreen,
        now: value.now,
        withTools: input.tools !== false,
      });
    },

    async object_read(caller, input) {
      const run = caller.runtimeRunId;
      const { record } = held(input.ref, run);
      const tool = declaredTool(
        objects,
        record,
        input.tool,
        false,
        livesOnBy.get(input.ref) ?? undefined,
      );
      const toolInput = input.input ?? {};
      checkToolInput(tool, toolInput);
      const agent = objects.who(run);
      return operate(input.ref, agent, "reading", async () => {
        const answered = await intents.ask(record.docId, {
          op: "read",
          run,
          handle: agent.handle,
          key: record.key,
          tool: input.tool,
          input: toolInput,
        });
        if (objects.grantOf(input.ref, run) === undefined) throw notHanded(input.ref);
        return {
          result: boundedContent(answered.value, OBJECT_LIMITS.TOOL_BYTES),
          resultIs: CONTENT_MARK,
        };
      });
    },

    async object_act(caller, input) {
      const run = caller.runtimeRunId;
      const { record } = held(input.ref, run);
      const tool = declaredTool(
        objects,
        record,
        input.tool,
        true,
        livesOnBy.get(input.ref) ?? undefined,
      );
      const toolInput = input.input ?? {};
      checkToolInput(tool, toolInput);
      // OB-L5: the person's hand wins at once, and the act is answered, never replayed
      if (presence.isHeld(input.ref))
        throw refuse("held", `The user is holding ${input.ref}. Try again later.`, {}, true);
      if (objects.kind(record.kind)?.concurrency === "one" && !presence.claim(input.ref, run))
        throw refuse(
          "busy",
          `Another agent is acting on ${input.ref}, which takes one at a time. Try again later.`,
          {},
          true,
        );
      const agent = objects.who(run);
      return operate(input.ref, agent, "acting", async () => {
        const answered = await intents.ask(record.docId, {
          op: "act",
          run,
          handle: agent.handle,
          key: record.key,
          tool: input.tool,
          input: toolInput,
          doing: input.doing,
        });
        if (answered.inverse !== undefined)
          objects.keepChange(record.docId, {
            op: "act",
            ref: input.ref,
            run,
            key: record.key,
            inverse: answered.inverse,
            label: answered.changed ?? input.doing,
          });
        return {
          result: boundedContent(answered.value, OBJECT_LIMITS.TOOL_BYTES),
          resultIs: CONTENT_MARK,
          ...(answered.changed !== undefined ? { changed: answered.changed } : {}),
        };
      });
    },

    // Idempotent (its row says so): a repeated release answers the same, and has nothing left to give back.
    async object_release(caller, input) {
      const run = caller.runtimeRunId;
      registry.readable();
      const grant = objects.grantOf(input.ref, run);
      if (grant?.how === "handed") objects.revoke(input.ref, run);
      presence.released(input.ref, run);
      await objects.settled();
      return { released: true };
    },
  };
}
