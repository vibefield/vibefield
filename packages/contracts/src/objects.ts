import { z } from "zod";
import { SparkId } from "./agent-session";
import { DEVICE_LIMITS } from "./devices";
import { LiveSurfaceIdV1, SimulatorConfiguration } from "./live-surfaces";

// Objects at Work (track OB; `draft/thinking-objects-at-work.md`). The wire truth of the desk's room: what a chip can be
// (OB-D1), what a desk object's name looks like (OB-L1: a name, never a grant), the eight desk tools' inputs and answers
// (§5.2, OB-D5), and the window's door, by which fieldd asks the one window holding a board to read or change an object
// (CP-D13: fieldd records an intent and the window applies it). TS-only: field-native reads none of it.

/** OB-D1 A — every card face and every chip in a message is exactly one of these. */
export const CHIP_TYPES = ["text", "image", "file", "link", "session", "ref"] as const;
export type ChipType = (typeof CHIP_TYPES)[number];
export const ChipType = z.enum(CHIP_TYPES);

/** OB-L1 — a desk object's address on this desktop. Knowing it grants nothing: only the person's play does. */
export const OBJECT_REF_PATTERN = /^vf:obj\/[a-z0-9]{8}$/;
export const ObjectRef = z
  .string()
  .regex(OBJECT_REF_PATTERN, "must look like vf:obj/ and eight lowercase letters or digits");
export type ObjectRef = z.infer<typeof ObjectRef>;

/** Whether the door can name the process that runs an agent's MCP servers: a pane's own, or a helper of the run's own that
 * puppeteer names to the host before anything can start a server (OB-3d). A string, not puppeteer-core's enum:
 * contracts imports no sibling (wall R22). The one authority: fieldd's briefing and the window's landing table both read
 * it. Corrected 2026-11-18 (item 550): this gave the string's reason as the installed enum not having `run-helper` yet;
 * the pinned puppeteer-core lists it (since 0.4.2). */
export function doorCanName(process: string | undefined): boolean {
  return process === "terminal" || process === "run-helper";
}

export const OBJECT_LIMITS = {
  /** A manual's whole answer. MCP clients warn near 10K tokens; at about 3 characters a token this is 8K. */
  MANUAL_BYTES: 24_000,
  /** What `now` may hold of an object: the bounded summary an open returns, marked as the object's own content (MT-L6). */
  NOW_BYTES: 8_000,
  /** A kind's guide, the manual's prose. */
  GUIDE_BYTES: 6_000,
  /** The tools one kind may give an agent. */
  TOOLS_PER_KIND: 24,
  /** One tool call's input, and the most one tool answers. */
  TOOL_BYTES: 64_000,
  /** The objects one `canvas_list` names. */
  LIST_OBJECTS: 200,
  /** The words an approval prompt shows for an act. */
  DOING_CHARS: 120,
  TITLE_CHARS: 200,
  /** How long fieldd waits for the window to answer one intent. */
  INTENT_ANSWER_MS: 15_000,
  /** An agent's changes kept for its separate undo, per agent per object (OB-D11 A); a board has a ceiling of its own. */
  UNDO_KEPT: 100,
} as const;

/** The refusals only the desk room gives (§5.2's facts, errors as results, MT §8). The plane's own (`bad-input`,
 * `unavailable`, `forbidden`) are its own. `desk-full` (EY-1 1f, 2026-11-19): the desk has no room to place a page
 * an agent's run made; the same word main's make refusal says, never `busy`, which is an object at work.
 * `elsewhere` (WO-4, 2026-11-27): the object lives on another of the user's desktops (`ObjectLivesOn`), and only that
 * desktop works it; an agent here can place one of its own, which lives here. */
export const OBJECT_FACTS = [
  "not-handed",
  "held",
  "busy",
  "gone",
  "no-tool",
  "needs-you",
  "conflict",
  "desk-full",
  "elsewhere",
] as const;
export type ObjectFact = (typeof OBJECT_FACTS)[number];

/** §7 — what an agent is doing with an object. An operation stops being in flight when its answer arrives. */
export const AT_WORK_STATES = [
  "open",
  "reading",
  "acting",
  "needs-you",
  "paused",
  "failed",
  "released",
] as const;
export type AtWorkState = (typeof AT_WORK_STATES)[number];
export const AtWorkState = z.enum(AT_WORK_STATES);

/** How a caller holds an object: it placed it, or the person handed it over (MT-L4). */
export const ObjectYours = z.enum(["placed", "handed"]);
export type ObjectYours = z.infer<typeof ObjectYours>;

/** OB-D9 — whether every agent may act at once, or one holder at a time. */
export const ObjectConcurrency = z.enum(["many", "one"]);
export type ObjectConcurrency = z.infer<typeof ObjectConcurrency>;

const Title = z.string().max(OBJECT_LIMITS.TITLE_CHARS);
const ToolName = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/, "must be a tool's name, as object_open lists them");
const KindId = z.string().min(1).max(128);
/** A tool's input, as its kind's manual declares it; fieldd checks it against the kind's schema before the window sees it. */
const ToolInput = z.record(z.unknown());

const AgentOnObject = z.object({ handle: z.string().min(1), state: AtWorkState }).passthrough();

/** Where an object stands on the desk, in the desk's units. */
const ObjectPlace = z
  .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
  .passthrough();

/** WO-4 (2026-11-27) — the desktop an object of a kind that lives where it is made lives on (`ObjectContribution.lives`),
 * as this desktop names it: the desktop its home names, by its STABLE id (fieldd's `localDeviceId`, `ObjectHome.device`);
 * its name as the roster gives it, "Another desktop" for one the roster does not name (DESIGN.md §9); and `online`,
 * false only while the roster says that desktop is offline (§8: a desktop nothing says is offline is not said to be).
 * Carried for an object that lives on ANOTHER desktop, never for one that lives here or a kind that lives everywhere. */
export const ObjectLivesOn = z
  .object({
    device: z.string().min(1).max(DEVICE_LIMITS.LOCAL_ID_CHARS),
    name: z.string().min(1).max(DEVICE_LIMITS.NAME_CHARS),
    online: z.boolean(),
  })
  .passthrough();
export type ObjectLivesOn = z.infer<typeof ObjectLivesOn>;

// ── The eight desk tools (§5.2) ────────────────────────────────────────────────────────────────

export const CanvasKindsInput = z.object({}).passthrough();
export const CanvasKindsOutput = z
  .object({
    kinds: z.array(
      z
        .object({
          kind: KindId,
          title: Title,
          summary: z.string().optional(),
          /** whether placing one gives you tools */
          tools: z.boolean(),
          /** Preferred tool for adding this kind. Without one use canvas_place. */
          placeWith: z.string().min(1).max(64).optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export const CanvasListInput = z.object({}).passthrough();
export const CanvasListOutput = z
  .object({
    objects: z.array(
      z
        .object({
          ref: ObjectRef,
          kind: KindId,
          title: Title,
          place: ObjectPlace.optional(),
          agents: z.array(AgentOnObject),
          /** absent: not yours, so it is listed and its contents stay closed */
          yours: ObjectYours.optional(),
          /** WO-4 (2026-11-27) — present: it lives on another of the user's desktops, named here, and only that desktop
           * works it. It is listed, and object_open and its tools refuse it here (`elsewhere`). Place your own instead:
           * it lives on this desktop. */
          livesOn: ObjectLivesOn.optional(),
        })
        .passthrough(),
    ),
    /** more objects stand on the desk than one list names */
    truncated: z.boolean().optional(),
  })
  .passthrough();

/** One tool of a kind, as the manual teaches it: the JSON Schema is the kind's declaration, unchanged. */
const ManualTool = z
  .object({
    name: ToolName,
    readOnly: z.boolean(),
    destructive: z.boolean().optional(),
    description: z.string().min(1),
    input: z.record(z.unknown()),
  })
  .passthrough();

/** What `object_open` and `canvas_place` answer (§5.4), always with its tools unless the caller opts out: a manual lives
 * in the conversation, and compaction can erase it. `now` is the object's content, never the user's words (MT-L6). */
export const ObjectManual = z
  .object({
    object: z
      .object({
        ref: ObjectRef,
        kind: KindId,
        title: Title,
        yours: ObjectYours,
        agents: z.array(AgentOnObject),
        heldByUser: z.boolean(),
        onScreen: z.boolean(),
      })
      .passthrough(),
    now: z.unknown(),
    /** absent when the caller passed `tools: false` */
    tools: z.array(ManualTool).max(OBJECT_LIMITS.TOOLS_PER_KIND).optional(),
    guide: z.string().max(OBJECT_LIMITS.GUIDE_BYTES).optional(),
    manual: z.object({ kind: KindId, version: z.number().int().min(0) }).passthrough(),
  })
  .passthrough();
export type ObjectManual = z.infer<typeof ObjectManual>;

export const CanvasPlaceInput = z
  .object({
    kind: KindId,
    title: Title.optional(),
    /** the kind's durable props, as its manifest declares them */
    props: z.record(z.unknown()).optional(),
  })
  .passthrough();
export type CanvasPlaceInput = z.infer<typeof CanvasPlaceInput>;

export const ObjectOnlyInput = z.object({ ref: ObjectRef }).passthrough();
export type ObjectOnlyInput = z.infer<typeof ObjectOnlyInput>;

export const CanvasRemoveOutput = z.object({ removed: z.literal(true) }).passthrough();

export const ObjectOpenInput = z
  .object({
    ref: ObjectRef,
    /** false: leave out the tools and guide, when you still have them in front of you */
    tools: z.boolean().optional(),
  })
  .passthrough();
export type ObjectOpenInput = z.infer<typeof ObjectOpenInput>;

export const ObjectReadInput = z
  .object({ ref: ObjectRef, tool: ToolName, input: ToolInput.optional() })
  .passthrough();
export type ObjectReadInput = z.infer<typeof ObjectReadInput>;

/** `doing` comes first because a harness's approval prompt shows these fields in order, and a raw ref tells a person
 * nothing. */
export const ObjectActInput = z
  .object({
    doing: z.string().min(1).max(OBJECT_LIMITS.DOING_CHARS),
    ref: ObjectRef,
    tool: ToolName,
    input: ToolInput.optional(),
  })
  .passthrough();
export type ObjectActInput = z.infer<typeof ObjectActInput>;

/** A tool's answer: what the kind returned, bounded, as the object's content (MT-L6). */
export const ObjectToolOutput = z
  .object({
    result: z.unknown(),
    /** an act's one change: what the user's undo will say */
    changed: z.string().optional(),
  })
  .passthrough();
export type ObjectToolOutput = z.infer<typeof ObjectToolOutput>;

export const ObjectReleaseOutput = z.object({ released: z.literal(true) }).passthrough();

// ── The window's door (CP-D13; §5.5) ───────────────────────────────────────────────────────────

export const ObjectIntentId = z.string().min(1).max(64);
export type ObjectIntentId = z.infer<typeof ObjectIntentId>;
export const DeskDocId = z.string().min(1);
/** An object's durable key on its board (`store.keyOf`). */
export const DeskObjectKey = z.string().min(1);

const IntentBase = {
  intent: ObjectIntentId,
  /** whose act this is: the run, and the name the desk shows */
  run: z.string().min(1),
  handle: z.string().min(1),
  /** ms since the epoch. Past it fieldd has told the caller it does not know what happened, so the window refuses: an
   * act it applied then would be one nobody could undo. */
  expiresAt: z.number().int().min(0),
};

/** One thing fieldd asks the window holding a board to do. Only the window knows the board's meaning and whether the
 * person's hand is on an object, so `held` is answered there. */
export const ObjectIntent = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list"), ...IntentBase }).passthrough(),
  z
    .object({
      op: z.literal("place"),
      ...IntentBase,
      kind: KindId,
      title: Title.optional(),
      props: z.record(z.unknown()).optional(),
      /** EY-1 (1f) — the made pane the placed object adopts: the pages room places a pane a call made, and the
       * window binds the new object to it (its open's `made`). */
      made: LiveSurfaceIdV1.optional(),
    })
    .passthrough(),
  z.object({ op: z.literal("remove"), ...IntentBase, key: DeskObjectKey }).passthrough(),
  z.object({ op: z.literal("open"), ...IntentBase, key: DeskObjectKey }).passthrough(),
  z
    .object({
      op: z.literal("read"),
      ...IntentBase,
      key: DeskObjectKey,
      tool: ToolName,
      input: ToolInput,
    })
    .passthrough(),
  z
    .object({
      op: z.literal("act"),
      ...IntentBase,
      key: DeskObjectKey,
      tool: ToolName,
      input: ToolInput,
      doing: z.string().min(1).max(OBJECT_LIMITS.DOING_CHARS),
    })
    .passthrough(),
  z
    .object({
      op: z.literal("undo"),
      ...IntentBase,
      key: DeskObjectKey,
      /** the change the act made, as the window recorded it */
      inverse: z.unknown(),
    })
    .passthrough(),
]);
export type ObjectIntent = z.infer<typeof ObjectIntent>;

export const ObjectIntentAnswer = z.discriminatedUnion("ok", [
  z
    .object({
      intent: ObjectIntentId,
      ok: z.literal(true),
      /** the op's own answer: list's objects, open's title and now, a tool's result */
      value: z.unknown(),
      /** an act's undo, kept by fieldd newest first: a reload of the window must not lose it */
      inverse: z.unknown().optional(),
      changed: z.string().optional(),
    })
    .passthrough(),
  z
    .object({
      intent: ObjectIntentId,
      ok: z.literal(false),
      fact: z.string().min(1),
      text: z.string().min(1),
    })
    .passthrough(),
]);
export type ObjectIntentAnswer = z.infer<typeof ObjectIntentAnswer>;

// What the window's `value` is for each op that fieldd reads (OB-3b); a tool's `read` or `act` value is its result, whole.

export const IntentListValue = z
  .object({
    objects: z.array(
      z
        .object({
          key: DeskObjectKey,
          kind: KindId,
          title: Title,
          place: ObjectPlace.optional(),
          /** WO-4 (2026-11-27) — it lives on another desktop, as the window names it (CanvasListOutput's) */
          livesOn: ObjectLivesOn.optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();
export type IntentListValue = z.infer<typeof IntentListValue>;

export const IntentOpenValue = z
  .object({
    kind: KindId,
    title: Title,
    /** the object's bounded summary: its content, never the user's words */
    now: z.unknown(),
    heldByUser: z.boolean(),
    onScreen: z.boolean(),
    /** Window-only evidence of the current local, dedicated binding. Absent for unbound and personal devices. */
    simulator: SimulatorConfiguration.optional(),
    /** WO-4 (2026-11-27) — it lives on another desktop: fieldd refuses the open with `elsewhere`, naming it */
    livesOn: ObjectLivesOn.optional(),
  })
  .passthrough();
export type IntentOpenValue = z.infer<typeof IntentOpenValue>;

export const IntentPlaceValue = IntentOpenValue.extend({ key: DeskObjectKey });
export type IntentPlaceValue = z.infer<typeof IntentPlaceValue>;

/** A remove's undo re-spawns the object under a new key, and fieldd moves its ref there. */
export const IntentUndoValue = z.object({ key: DeskObjectKey.optional() }).passthrough();
export type IntentUndoValue = z.infer<typeof IntentUndoValue>;

export const ObjectsIntentsSubscribeParams = z.object({ docId: DeskDocId }).passthrough();
export const ObjectsIntentAnswerResult = z.object({ taken: z.boolean() }).passthrough();

// ── Where a where-made object lives, and what stays there (WO-2, WO-3, 2026-11-27) ─────────────────
// A kind that lives where it is made (`ObjectContribution.lives`, WO-1) runs each of its objects only on the desktop that
// made it. That desktop is written on the board as the object's HOME, a cell the host keeps beside the kind's props and
// never one of them. The props its kind's `travels` does not name stay on that desktop alone: in fieldd's record of the
// object, behind the three `objects.home.*` doors, which answer this desktop's own windows only. TS-only: the window,
// its own fieldd and the board document's cell; field-native reads none of it.

export const OBJECT_HOME_LIMITS = {
  /** A desktop's stable id, as a home names it: fieldd's `localDeviceId` (`local-` and a UUID), which no link, unlink
   * or relink moves. */
  DEVICE_CHARS: 128,
  /** An ISO 8601 instant. */
  AT_CHARS: 40,
  /** The props one object keeps on its desktop: as many as its kind may declare (PLUGIN_LIMITS.PROPS_MAX). */
  PROPS: 64,
  /** A kept prop's name. */
  PROP_NAME_CHARS: 64,
  /** One object's kept values as JSON: an address, a run, a binding and its settings. */
  ENTRY_BYTES: 64_000,
  /** WO mend A, 2026-11-28 (A11): the objects one board keeps props for on one desktop, and so the entries one
   * `objects.home.subscribe` frame carries: the where-made objects of a board that live on this Mac. */
  ENTRIES: 256,
  /** WO mend A2, 2026-11-28 (cost 4): how long an entry whose object left the board is kept, should an undo on another
   * desktop bring the object back; sooner, oldest first, where the board's entries are needed. */
  GONE_KEEP_MS: 30 * 24 * 60 * 60 * 1000,
  /** WO mend A3, 2026-11-28 (T7): the keys one frame names unread (kept entries this build cannot read: a later build's,
   * or a file edited by hand), at most. A sanity bound, far above `ENTRIES`: this build never makes such an entry and
   * `ENTRIES` counts none, so a board may hold more than 256. A frame past it is still read (the window reads the list
   * apart, key by key: home-door.ts `readHomeFrame`). */
  UNREAD: 4_096,
} as const;

/** WO-2 — how an object's home was written: by the desktop that made it (`made`), or, for an object made before homes
 * were, by the first desktop that showed it after the update (`claimed`: the one-time legacy claim). Only a claimed
 * object's staying props are moved off the board into the store (WO-3). */
export const ObjectHomeHow = z.enum(["made", "claimed"]);
export type ObjectHomeHow = z.infer<typeof ObjectHomeHow>;

const HomeDevice = z.string().min(1).max(OBJECT_HOME_LIMITS.DEVICE_CHARS);

/** WO-2 — the home a where-made object carries on its board: written by the window of the desktop it names, in a
 * transaction no undo takes back, and never by a kind, a plugin or an agent's tool. Read tolerantly: a cell this build
 * cannot read is no home. */
export const ObjectHome = z
  .object({
    device: HomeDevice,
    at: z.string().min(1).max(OBJECT_HOME_LIMITS.AT_CHARS),
    how: ObjectHomeHow,
  })
  .passthrough();
export type ObjectHome = z.infer<typeof ObjectHome>;

const HomePropName = z.string().min(1).max(OBJECT_HOME_LIMITS.PROP_NAME_CHARS);

/** One object's kept values, within the store's bounds: its kind's props at most, and the entry's bytes. */
const HomeProps = z.record(HomePropName, z.unknown()).superRefine((props, ctx) => {
  if (Object.keys(props).length > OBJECT_HOME_LIMITS.PROPS)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "more props than a kind may declare" });
  const bytes = new TextEncoder().encode(JSON.stringify(props)).byteLength;
  if (bytes > OBJECT_HOME_LIMITS.ENTRY_BYTES)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "more than one object may keep" });
});

/** WO-3 — a where-made object's staying props as fieldd keeps them, on the object's own record (`ObjectRecord.home`).
 * `version` rises with every change; `moved` marks the one-time move of a claimed object's values off the board. A json
 * prop is kept as its value, never the board's string of it. `gone` (WO mend A, 2026-11-28, A11): the window found the
 * object no longer on its board.
 * *Corrected WO mend A2, 2026-11-28 (cost 4):* this said fieldd drops a gone entry at its next start. A fieldd start
 * replaces the window's document, so this desktop's own undo cannot bring the object back after it, but another
 * desktop's can; so a gone entry is kept `GONE_KEEP_MS` from `goneAt`, and goes sooner only oldest first, where the
 * board's `ENTRIES` are needed for an object on the board. */
const homeKeptShape = {
  version: z.number().int().min(1),
  props: HomeProps,
  moved: z.boolean().optional(),
  gone: z.literal(true).optional(),
  /** WO mend A2, 2026-11-28 (cost 4): when the entry was marked gone (fieldd's clock, ms) */
  goneAt: z.number().int().min(0).optional(),
  /** WO mend A, 2026-11-28 (the put-back, bounded): the staying props the move took off the board, as the board held
   * them before the claim, kept once and never changed. A desktop whose legacy claim lost late puts back these alone,
   * never a write it made after them. */
  took: HomeProps.optional(),
};

/** WO mend A2 (R14): one object's kept values and what its move took, together within the entry's bound. */
const withinEntry = (
  kept: { readonly props: unknown; readonly took?: unknown },
  ctx: z.RefinementCtx,
): void => {
  const bytes = new TextEncoder().encode(
    JSON.stringify([kept.props, kept.took ?? null]),
  ).byteLength;
  if (bytes > OBJECT_HOME_LIMITS.ENTRY_BYTES)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "more than one object may keep" });
};

export const ObjectHomeKept = z.object(homeKeptShape).passthrough().superRefine(withinEntry);
export type ObjectHomeKept = z.infer<typeof ObjectHomeKept>;

/** WO-3 — one object's kept props on the wire: its key on the board beside them. */
export const ObjectHomeEntry = z
  .object({ ...homeKeptShape, key: DeskObjectKey })
  .passthrough()
  .superRefine(withinEntry);
export type ObjectHomeEntry = z.infer<typeof ObjectHomeEntry>;

/** WO-3 — `objects.home.get`: one object's kept props, and the desktop this fieldd is. */
export const ObjectsHomeGetParams = z
  .object({ docId: DeskDocId, key: DeskObjectKey })
  .passthrough();
export type ObjectsHomeGetParams = z.infer<typeof ObjectsHomeGetParams>;
export const ObjectsHomeGetResult = z
  .object({ device: HomeDevice, entry: ObjectHomeEntry.nullable() })
  .passthrough();
export type ObjectsHomeGetResult = z.infer<typeof ObjectsHomeGetResult>;

/** WO-3 — `objects.home.set`: a patch of one object's kept props (each named prop's value; `null` takes it out), the
 * move's mark, or the whole entry dropped (a desktop whose claim lost keeps nothing). A drop carries nothing else.
 * `gone` (WO mend A, 2026-11-28, A11): `true` marks an entry whose object the board no longer holds, `false` takes the
 * mark back (an undo brought it back); it changes nothing else, and is refused for an object this desktop keeps nothing
 * for. */
export const ObjectsHomeSetParams = z
  .object({
    docId: DeskDocId,
    key: DeskObjectKey,
    patch: HomeProps.optional(),
    moved: z.literal(true).optional(),
    drop: z.literal(true).optional(),
    gone: z.boolean().optional(),
    /** WO mend A (the put-back, bounded): what the move took off the board; with the move's mark alone, kept once */
    took: HomeProps.optional(),
  })
  .passthrough()
  .superRefine((set, ctx) => {
    if (
      set.drop === true &&
      (set.patch !== undefined ||
        set.moved !== undefined ||
        set.gone !== undefined ||
        set.took !== undefined)
    )
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a drop carries nothing else" });
    if (set.took !== undefined && set.moved !== true)
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "what a move took rides its mark" });
    if (
      set.drop !== true &&
      set.patch === undefined &&
      set.moved === undefined &&
      set.gone === undefined
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "a patch, the move's mark, the gone mark or a drop",
      });
  });
export type ObjectsHomeSetParams = z.infer<typeof ObjectsHomeSetParams>;
export const ObjectsHomeSetResult = z.object({ entry: ObjectHomeEntry.nullable() }).passthrough();
export type ObjectsHomeSetResult = z.infer<typeof ObjectsHomeSetResult>;

/** WO-3 — `objects.home.subscribe`: one board's kept entries for this desktop's window, whole at every change, and the
 * desktop this fieldd is (what the window's home stamp names). */
export const ObjectsHomeSubscribeParams = z.object({ docId: DeskDocId }).passthrough();
export const ObjectsHomeSnapshot = z
  .object({
    docId: DeskDocId,
    device: HomeDevice,
    entries: z.array(ObjectHomeEntry).max(OBJECT_HOME_LIMITS.ENTRIES),
    /** WO mend A2, 2026-11-28 (R7): the objects whose kept props this fieldd cannot read: left alone by the window, and
     * every write over them refused */
    unread: z.array(DeskObjectKey).max(OBJECT_HOME_LIMITS.UNREAD).optional(),
  })
  .passthrough();
export type ObjectsHomeSnapshot = z.infer<typeof ObjectsHomeSnapshot>;

// ── What fieldd keeps per object (§5.6; OB-L1, EY-D9 B) ────────────────────────────────────────

export const OBJECT_RECORD_FORMAT = 1;
export const OBJECT_GRANTS_FORMAT = 1;

/** Who holds a grant: a plain run by its id, or a spark, whose run id changes each time it sleeps and wakes, as
 * `spark:<id>`. A person's hand is meant to outlast that (§5.6, EY-D9 B). */
export const ObjectGrant = z
  .object({ holder: z.string().min(1), how: ObjectYours, at: z.number().int().min(0) })
  .passthrough();
export type ObjectGrant = z.infer<typeof ObjectGrant>;

/** One object's NAME: a file per object under LAYOUT.OBJECTS_DIR, signed by the objects store's signer. A name grants
 * nothing (OB-L1); an unsigned or forged record is still set aside, never served, because a ref re-pointed at another
 * object would carry its grants there.
 * *Corrected 2026-11-10 (OB custody, C4):* this record carried `grants`, one list per object. Every grant is in
 * `ObjectGrantsFile` now, one file, so that a take-back is one write and an older state put back is seen. The format
 * stays 1: the store has shipped nowhere. A record written before this still parses, its `grants` an unread key. */
export const ObjectRecord = z
  .object({
    format: z.literal(OBJECT_RECORD_FORMAT),
    ref: ObjectRef,
    docId: DeskDocId,
    key: DeskObjectKey,
    /** absent until the window has told fieldd what it is */
    kind: KindId.optional(),
    /** WO-3 (2026-11-27) — a where-made object's staying props, kept on this desktop alone (`objects.home.*`). Absent
     * on a record that keeps none, as every record written before it is; the format stays 1.
     * WO mend A, 2026-11-28 (A3): read tolerantly — a `home` that does not parse reads as none, so the record keeps its
     * name and its grants (fieldd's store says the problem in its log, `fieldd.objects.home_unreadable`); it is never a
     * reason to set the whole record aside. */
    home: ObjectHomeKept.optional().catch(undefined),
  })
  .passthrough();
export type ObjectRecord = z.infer<typeof ObjectRecord>;

/** One grant in the grants file: the object's ref beside who holds it. */
export const ObjectGrantEntry = ObjectGrant.extend({ ref: ObjectRef }).passthrough();
export type ObjectGrantEntry = z.infer<typeof ObjectGrantEntry>;

/** OB custody (C4, C5) — who may work which object, for one user root: ONE file at LAYOUT.OBJECTS_GRANTS_FILE, 0600,
 * written beside and renamed, signed by the objects store's signer. A grant lets a run work the person's object, so a
 * file that is unsigned, forged, unparseable or exposed is set aside and nothing in it is granted.
 *  - `sealed`: the key that signed it was HANDED (custody's `sealed` level), never a file. A fieldd at `files` cannot
 *    judge such a file, so it leaves it where it is and refuses in the objects' words: it never sets it aside.
 *  - `generation`: raised by every change. A file below the mark a survivor remembers
 *    (`CUSTODY.MARK_OBJECT_GRANTS`) is an older state put back: stale, nothing in it granted, and the count goes on
 *    above the mark.
 *  - `signature`: the signer's HMAC over the rest, as every signed record carries it. Absent only on the body before
 *    it is signed. */
export const ObjectGrantsFile = z
  .object({
    format: z.literal(OBJECT_GRANTS_FORMAT),
    sealed: z.boolean(),
    generation: z.number().int().min(0),
    grants: z.array(ObjectGrantEntry),
    signature: z.string().optional(),
  })
  .passthrough();
export type ObjectGrantsFile = z.infer<typeof ObjectGrantsFile>;

/** The window names an object it is making a card of, and is told its ref. */
export const ObjectsRefParams = z
  .object({
    docId: DeskDocId,
    key: DeskObjectKey,
    /** the object's kind, when the window knows it: a `one` kind's hand moves it only once fieldd knows it is one */
    kind: KindId.optional(),
  })
  .passthrough();
export const ObjectsRefResult = z.object({ ref: ObjectRef }).passthrough();

/** OB-L1 — the grant: only VibeField's own window may call this, on the person's play. */
export const ObjectsHandParams = z.object({ ref: ObjectRef, run: z.string().min(1) }).passthrough();
export const ObjectsHandResult = z.discriminatedUnion("handed", [
  z
    .object({
      handed: z.literal(true),
      /** the holder held it before this hand: a later play that fails has no grant of its own to take back */
      already: z.literal(true).optional(),
    })
    .passthrough(),
  z.object({ handed: z.literal(false), reason: z.string().min(1) }).passthrough(),
]);
export type ObjectsHandResult = z.infer<typeof ObjectsHandResult>;

/** `run`: a run's id, or a holder as `objects.grants` names it, for a spark with no run now. */
export const ObjectsRunParams = z.object({ ref: ObjectRef, run: z.string().min(1) }).passthrough();
export const ObjectsUndoResult = z.discriminatedUnion("undone", [
  z.object({ undone: z.literal(true), changed: z.string().optional() }).passthrough(),
  z.object({ undone: z.literal(false), reason: z.string().min(1) }).passthrough(),
]);
/** A take-back always takes (OB custody, C5): the grant is gone from fieldd's memory before anything is written, so
 * `taken` is true whatever the disk does. `kept` says whether the grants file holds it yet: absent or true, it does;
 * false, the write failed, the take-back stands in memory and under the raised mark, and fieldd writes again. */
export const ObjectsTakeBackResult = z
  .object({ taken: z.literal(true), kept: z.boolean().optional() })
  .passthrough();

export const ObjectsResolveParams = z.object({ ref: ObjectRef }).passthrough();
export const ObjectsResolveResult = z.discriminatedUnion("found", [
  z.object({ found: z.literal(true), docId: DeskDocId, key: DeskObjectKey }).passthrough(),
  z.object({ found: z.literal(false) }).passthrough(),
]);

/** §11 — every grant still standing, or one object's: a grant outlives the app, so a forgotten one must be findable. */
export const ObjectsGrantsParams = z.object({ ref: ObjectRef.optional() }).passthrough();
export const ObjectGrantRow = z
  .object({
    ref: ObjectRef,
    docId: DeskDocId,
    key: DeskObjectKey,
    kind: KindId.optional(),
    /** what `objects.takeBack` takes as `run` */
    holder: z.string().min(1),
    /** how the desk names the holder */
    name: z.string().min(1),
    how: ObjectYours,
    at: z.number().int().min(0),
  })
  .passthrough();
export type ObjectGrantRow = z.infer<typeof ObjectGrantRow>;
export const ObjectsGrantsResult = z.object({ grants: z.array(ObjectGrantRow) }).passthrough();

/** The window says the person's hand came onto or left an object (OB-L5): every agent on it reads `paused`. */
export const ObjectsHeldParams = z
  .object({ docId: DeskDocId, key: DeskObjectKey, held: z.boolean() })
  .passthrough();

/** Item 550 (2026-11-18) — the project a run works in, as this desktop deals it. Ids, never a colour: each is absent
 * while fieldd does not know it, and a mark with none takes a neutral ink. Each is read tolerantly (2026-11-19): a
 * malformed one is no id, and the row that carries it stays. */
export const ObjectAtWorkProject = z
  .object({
    /** a folder NAME, never a path (EL7 B1) */
    name: z.string().min(1).optional().catch(undefined),
    /** the project's colour sequence as the agent field deals it: this desktop's own windows only (M16) */
    seq: z.number().int().nonnegative().optional().catch(undefined),
    /** the deal index of the project's ink (PJ-L7), as the project grouping holds it */
    ink: z.number().int().nonnegative().optional().catch(undefined),
  })
  .passthrough();
export type ObjectAtWorkProject = z.infer<typeof ObjectAtWorkProject>;

/** §7 — one agent on one object, as the desk shows it. The window's feed alone carries it: an agent is told who is on
 * an object by its handle and state, and never a project, a spark or who started a run. */
export const ObjectAtWork = z
  .object({
    run: z.string().min(1),
    handle: z.string().min(1),
    /** the agent's catalog id */
    agent: z.string().min(1),
    state: AtWorkState,
    /** when this state began, so a flickering "reading" can be held on screen */
    since: z.number().int().min(0),
    /** present: the separate undo is available and this says what it undoes */
    lastChange: z
      .object({ label: z.string().min(1) })
      .passthrough()
      .optional(),
    /** Item 550 (2026-11-18) — absent when fieldd knows none of the project's ids */
    project: ObjectAtWorkProject.optional().catch(undefined),
    /** Item 550 (2026-11-18) — the run is this spark's own session, as fieldd launched it (never a record's word) */
    spark: SparkId.optional().catch(undefined),
    /** Item 550 (2026-11-18) — a spark started this run, as this fieldd started it for that spark (never a record's
     * word). Absent after fieldd restarts: what it started before then, it no longer knows. */
    startedBy: SparkId.optional().catch(undefined),
  })
  .passthrough();
export type ObjectAtWork = z.infer<typeof ObjectAtWork>;

export const ObjectPresence = z
  .object({
    ref: ObjectRef,
    docId: DeskDocId,
    key: DeskObjectKey,
    agents: z.array(ObjectAtWork),
    /** a `one` kind's holder, by run, and who waits */
    holder: z.string().min(1).optional(),
    waiters: z.array(z.string().min(1)).optional(),
  })
  .passthrough();
export type ObjectPresence = z.infer<typeof ObjectPresence>;

export const ObjectsPresenceSnapshot = z.object({ objects: z.array(ObjectPresence) }).passthrough();
export type ObjectsPresenceSnapshot = z.infer<typeof ObjectsPresenceSnapshot>;

// ── Where a where-made object's home is kept, and its agents shown on the person's other desktops (WO mend B, 2026-11-28)
// Two names and one shape the window alone reads and writes, kept here because they are wire truth all the same: the
// home's cell on the board (WO-2), and the facet a home window publishes its at-work rows on, in the board's presence
// room (WO-4, WO-D3 A). fieldd carries the facet as opaque presence bytes and parses none of it; the windows on each end
// read it as this says (EL9: `fixtures/at-work-here.valid.json`, parsed by contracts' and field-app's rows).

/** WO-2 — the home's cell on the board: the data cell of a durable behavior the window defines and no engine runs, so an
 * older build skips it. Its namespace holds an underscore, which no plugin id may, so no plugin's behavior is named into
 * it. */
export const OBJECT_HOME_CELL = "vibefield_host:home";

/** WO-4 — the at-work share's bounds. */
export const AT_WORK_SHARE_LIMITS = {
  /** the presence facet's name on a window's own presence peer */
  FACET: "vibefield.desk.atWorkHere",
  /** one share's JSON: the room carries a window's whole presence at most `MESHDATA_LOSSY_MAX_LOGICAL_BYTES` (64 KiB),
   * its pointer's included, so the marks never crowd it out. Objects past it are left out, in the feed's order. */
  BYTES: 8_192,
  /** the objects one share's rows are read for */
  OBJECTS: 64,
  /** the agents read for one object */
  AGENTS: 16,
  /** an object's key on the board */
  KEY_CHARS: 128,
  /** a mark's id: the home window's own, never a run's */
  MARK_CHARS: 16,
  /** an agent's handle, as the mark's chip says it */
  HANDLE_CHARS: 64,
  /** the agent's catalog id */
  AGENT_CHARS: 64,
  /** what its separate undo would undo */
  LABEL_CHARS: OBJECT_LIMITS.TITLE_CHARS,
  /** its project's folder NAME */
  PROJECT_CHARS: 128,
} as const;

const AtWorkShareMark = z
  .string()
  .regex(/^[a-z0-9]+$/)
  .max(AT_WORK_SHARE_LIMITS.MARK_CHARS);

/** WO-4, WO mend B — one agent on one object as another of the person's desktops draws it. It carries no `run`: a run's
 * id is a run's pane's `agentRun`, a prop that stays on its Mac (WO-D2 A), so a mark is named by an id the home window
 * deals for the share (`mark`) and the reader tells agents apart by it. No project colour (`seq`, `ink`: each desktop's
 * own deal) and no id or path beyond these: its project's NAME, and the spark ids its words read ("‹spark›'s crew", a
 * spark's own session), each bounded. */
export const AtWorkSharedRow = z
  .object({
    mark: AtWorkShareMark,
    handle: z.string().min(1).max(AT_WORK_SHARE_LIMITS.HANDLE_CHARS),
    agent: z.string().min(1).max(AT_WORK_SHARE_LIMITS.AGENT_CHARS),
    state: AtWorkState,
    since: z.number().int().min(0),
    lastChange: z
      .object({ label: z.string().min(1).max(AT_WORK_SHARE_LIMITS.LABEL_CHARS) })
      .passthrough()
      .optional()
      .catch(undefined),
    project: z
      .object({ name: z.string().min(1).max(AT_WORK_SHARE_LIMITS.PROJECT_CHARS) })
      .passthrough()
      .optional()
      .catch(undefined),
    spark: SparkId.optional().catch(undefined),
    startedBy: SparkId.optional().catch(undefined),
  })
  .passthrough();
export type AtWorkSharedRow = z.infer<typeof AtWorkSharedRow>;

/** WO-4 — one object's rows in a share: its key on the board and its agents. */
export const AtWorkSharedObject = z
  .object({
    key: DeskObjectKey.max(AT_WORK_SHARE_LIMITS.KEY_CHARS),
    agents: z.array(z.unknown()).min(1),
  })
  .passthrough();

/** WO-4 — the facet's value: the desktop that says it sent the rows, by its stable id (fieldd's `localDeviceId`), and the
 * rows as JSON (`AtWorkSharedObject[]`). A reader binds `device` to the peer the room says sent it (WO mend B): the room's
 * word, never the facet's alone. */
export const AtWorkHereFacet = z
  .object({
    device: z.string().min(1).max(OBJECT_HOME_LIMITS.DEVICE_CHARS),
    rows: z.string().max(AT_WORK_SHARE_LIMITS.BYTES),
  })
  .passthrough();
export type AtWorkHereFacet = z.infer<typeof AtWorkHereFacet>;

/** A shared row's own fields and nothing else: whatever else a sender put on it (a `run`, a colour) is never read on. */
function sharedRowOnly(row: AtWorkSharedRow): AtWorkSharedRow {
  const { mark, handle, agent, state, since, lastChange, project, spark, startedBy } = row;
  return {
    mark,
    handle,
    agent,
    state,
    since,
    ...(lastChange === undefined ? {} : { lastChange: { label: lastChange.label } }),
    ...(project === undefined ? {} : { project: { name: project.name } }),
    ...(spark === undefined ? {} : { spark }),
    ...(startedBy === undefined ? {} : { startedBy }),
  };
}

/** WO-4, WO mend B — a share's rows as far as they read: at most OBJECTS objects, each with at most AGENTS rows read as
 * `AtWorkSharedRow` says, one by one (a bad row drops alone, an object with none is no object); anything else, none. A
 * share past BYTES is none. PURE. */
export function readAtWorkShared(
  rows: unknown,
): { readonly key: string; readonly agents: readonly AtWorkSharedRow[] }[] {
  if (typeof rows !== "string" || rows === "") return [];
  if (new TextEncoder().encode(rows).byteLength > AT_WORK_SHARE_LIMITS.BYTES) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rows);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: { key: string; agents: AtWorkSharedRow[] }[] = [];
  for (const raw of parsed.slice(0, AT_WORK_SHARE_LIMITS.OBJECTS)) {
    const object = AtWorkSharedObject.safeParse(raw);
    if (!object.success) continue;
    const agents: AtWorkSharedRow[] = [];
    for (const agent of object.data.agents.slice(0, AT_WORK_SHARE_LIMITS.AGENTS)) {
      const row = AtWorkSharedRow.safeParse(agent);
      if (row.success) agents.push(sharedRowOnly(row.data));
    }
    if (agents.length > 0) out.push({ key: object.data.key, agents });
  }
  return out;
}
