import { z } from "zod";
import { AgentProviderId } from "./agent-index";
import { AGENT_SPEND } from "./registries";

// `agent.spend` (2026-12-22): what sessions used, and what that costs at API
// list prices, over any window. rosetta counts and prices, once, for every
// agent it reads (its `GET /api/spend`); fieldd says which running pane holds a
// session now and adds nothing to a figure.
//
// Money is whole micro-dollars, so the parts add up exactly: a session's steps,
// its models and its members each sum to its `window`, its members' steps to
// its own, and the kinds to the figure they stand under. Working time
// alone does not: subagents work side by side.
//
// Two asks, one answer. With `runtimeRunId`: that pane alone, every
// conversation it has held laid together, with its kinds, models, subagents and
// working time. Without: every session that used something in the window, its
// steps in tokens and money alone.
//
// TS-only, like the rest of the agent plane: field-native reads no figure.

/** Tokens and what they cost. `costMicroUsd` is absent when nothing of it has a
 * price: a reader shows the tokens, never $0. */
const amount = {
  tokens: z.number().int().nonnegative(),
  costMicroUsd: z.number().int().nonnegative().optional(),
};
export const AgentSpendAmount = z.object(amount).passthrough();
export type AgentSpendAmount = z.infer<typeof AgentSpendAmount>;

/** The four kinds of token a price list knows, and `other`: money that belongs
 * to no token (a web search, a fee on each request, what an agent's own saved
 * total adds). A kind with nothing in it is left out. `cacheWrite` holds both
 * cache lifetimes, `output` the reasoning too. */
export const AgentSpendKinds = z
  .object({
    input: AgentSpendAmount.optional(),
    cacheWrite: AgentSpendAmount.optional(),
    cacheRead: AgentSpendAmount.optional(),
    output: AgentSpendAmount.optional(),
    other: AgentSpendAmount.optional(),
  })
  .passthrough();
export type AgentSpendKinds = z.infer<typeof AgentSpendKinds>;

const figure = {
  ...amount,
  /** `partial`: at least this much. Part of it has no price (`unpricedTokens`),
   * was never written down by its agent (`unrecordedOutput`, replies with no
   * output on record), or has not been read yet (neither is above 0). */
  coverage: z.enum(["complete", "partial"]),
  unpricedTokens: z.number().int().nonnegative(),
  unrecordedOutput: z.number().int().nonnegative(),
  /** a named pane's figures alone */
  byKind: AgentSpendKinds.optional(),
};
export const AgentSpendFigure = z.object(figure).passthrough();
export type AgentSpendFigure = z.infer<typeof AgentSpendFigure>;

/** One step that holds something. `at` is its first moment, a whole multiple of
 * the ask's `stepMs`. */
export const AgentSpendStep = z
  .object({
    at: z.number().int().nonnegative(),
    ...amount,
    byKind: AgentSpendKinds.optional(),
    workedMs: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type AgentSpendStep = z.infer<typeof AgentSpendStep>;

/** One model's part of the window. */
export const AgentSpendModel = z.object({ model: z.string(), ...figure }).passthrough();
export type AgentSpendModel = z.infer<typeof AgentSpendModel>;

/** The agent itself (`root`), in every conversation the pane has held, or one of
 * its subagents: its part of the window. `kind` is a subagent's, in its agent's
 * own word, and `model` the one that used the most. Past
 * `AGENT_SPEND.MAX_SUBAGENTS` the dearest are said apart and the rest are one
 * member with no id, `others` of them. */
export const AgentSpendMember = z
  .object({
    id: z.string().min(1).optional(),
    root: z.boolean(),
    others: z.number().int().positive().optional(),
    kind: z.string().optional(),
    model: z.string().optional(),
    workedMs: z.number().int().nonnegative().optional(),
    ...figure,
    /** oldest first, as the session's */
    steps: z.array(AgentSpendStep).optional(),
  })
  .passthrough()
  .refine((member) => (member.id === undefined) !== (member.others === undefined), {
    message: "a member is one agent (`id`) or the rest of the subagents (`others`)",
  });
export type AgentSpendMember = z.infer<typeof AgentSpendMember>;

/** A stretch the pane was open: `openMs` of the time from `fromMs` to `toMs`,
 * all of it for a run fieldd timed itself. A clock kept without its moments (one
 * from before 2026-12-22, a session begun outside VibeField) is one stretch that
 * was open for part of it. */
export const AgentSpendOpen = z
  .object({
    fromMs: z.number().int(),
    toMs: z.number().int(),
    openMs: z.number().int().nonnegative(),
  })
  .passthrough()
  .refine((open) => open.openMs <= open.toMs - open.fromMs, {
    message: "a stretch is open for no longer than it lasts",
  });
export type AgentSpendOpen = z.infer<typeof AgentSpendOpen>;

/** One session, or one running pane with every conversation it has held.
 * `total` is its whole life and `window` what the ask's window holds of it;
 * both cover its subagents. `key` is the record's id of its first conversation,
 * so it stays the same when the pane closes. */
export const AgentSpendSession = z
  .object({
    key: z.string().min(1),
    /** the running row that holds it now */
    runtimeRunId: z.string().min(1).optional(),
    provider: AgentProviderId,
    title: z.string().optional(),
    /** a folder's name, never its path (EL7 B1), and the project's colour
     * sequence for this desktop's own windows alone (M16) */
    project: z
      .object({ name: z.string(), seq: z.number().int().nonnegative().optional() })
      .passthrough()
      .optional(),
    firstMs: z.number().int().optional(),
    lastMs: z.number().int().optional(),
    /** a named pane's alone: when it was open, oldest first, the last to the
     * answer's `untilMs` while the pane still runs. Laid end to end they are the
     * session's running time (`AgentRunningTime`): a picture drawn over it leaves
     * out the time it was closed */
    open: z.array(AgentSpendOpen).optional(),
    total: AgentSpendFigure,
    window: AgentSpendFigure,
    /** in the window; a named pane's alone, as `models` and `members` are */
    workedMs: z.number().int().nonnegative().optional(),
    models: z.array(AgentSpendModel).optional(),
    members: z.array(AgentSpendMember).optional(),
    /** oldest first; absent from an ask without `stepMs` */
    steps: z.array(AgentSpendStep).optional(),
  })
  .passthrough();
export type AgentSpendSession = z.infer<typeof AgentSpendSession>;

/** `agent.spend {runtimeRunId?, sinceMs, untilMs?, stepMs?, device?}`.
 * `untilMs` is the answering desktop's now when it is left out. A step is at
 * least `AGENT_SPEND.MIN_STEP_MS` and a window holds at most
 * `AGENT_SPEND.MAX_STEPS`; without `stepMs` a window has no longest. A named
 * pane's window begins at its own first moment at the earliest, so 0 asks for its
 * whole life, and a step finer than `MAX_PANE_STEPS` of them allow is made
 * coarser: the answer says the window and the step it was cut by. */
export const AgentSpendParams = z
  .object({
    runtimeRunId: z.string().min(1).optional(),
    sinceMs: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    untilMs: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    stepMs: z.number().int().min(AGENT_SPEND.MIN_STEP_MS).max(Number.MAX_SAFE_INTEGER).optional(),
    device: z.string().min(1).optional(),
  })
  .passthrough()
  .refine(
    ({ runtimeRunId, sinceMs, untilMs, stepMs }) =>
      untilMs === undefined ||
      (untilMs > sinceMs &&
        (runtimeRunId !== undefined ||
          stepMs === undefined ||
          untilMs - sinceMs <= stepMs * AGENT_SPEND.MAX_STEPS)),
    "untilMs after sinceMs, and at most AGENT_SPEND.MAX_STEPS steps between them",
  );
export type AgentSpendParams = z.infer<typeof AgentSpendParams>;

// Annotated by its named shape, as `PluginRegistrySnapshot` is: inferred whole,
// the type passes what the compiler will serialize (TS7056).
const spendResult = {
  sinceMs: z.number().int(),
  untilMs: z.number().int(),
  stepMs: z.number().int().optional(),
  truncated: z.boolean(),
  sessions: z.array(AgentSpendSession),
};
/** `agent.spend`'s answer. `truncated`: more sessions used something in the
 * window than are here (rosetta's cut, or the caller's: a phone's rows, a peer
 * desktop's bytes); the ones that used the most are kept. The board's scope
 * shows the sessions the board shows, so a caller without `index.search` is
 * answered the running panes alone. A pane that used something rosetta has read
 * nothing of (an agent it doesn't read, a session it has only begun to) answers
 * no session, and its row's own figure stands. A desktop that cannot read its
 * record refuses UNAVAILABLE, never an empty answer. */
export const AgentSpendResult: z.ZodObject<typeof spendResult, "passthrough"> = z
  .object(spendResult)
  .passthrough();
export type AgentSpendResult = z.infer<typeof AgentSpendResult>;

// rosetta's `GET /api/spend`, as fieldd READS it: snake_case, `.passthrough()`
// at every level, never what a door hands on.

const Count = z.number().finite();

/** rosetta's tokens and their cost; absent or null when nothing has a price. */
export const IndexSpendAmountRow = z
  .object({ tokens: Count, cost_micro_usd: Count.nullish() })
  .passthrough();
export type IndexSpendAmountRow = z.infer<typeof IndexSpendAmountRow>;

/** rosetta's split by kind (`split=kind`), one amount for each. */
export const IndexSpendKindsRow = z
  .object({
    input: IndexSpendAmountRow.nullish(),
    cache_write: IndexSpendAmountRow.nullish(),
    cache_read: IndexSpendAmountRow.nullish(),
    output: IndexSpendAmountRow.nullish(),
    other: IndexSpendAmountRow.nullish(),
  })
  .passthrough();
export type IndexSpendKindsRow = z.infer<typeof IndexSpendKindsRow>;

const figureRow = {
  /** rosetta's six buckets, which never overlap */
  tokens: z
    .object({
      input: Count.nullish(),
      output: Count.nullish(),
      cache_read: Count.nullish(),
      cache_write: Count.nullish(),
      cache_write_1h: Count.nullish(),
      thinking: Count.nullish(),
    })
    .passthrough(),
  cost_micro_usd: Count.nullish(),
  by_kind: IndexSpendKindsRow.nullish(),
  unpriced_tokens: Count,
  unrecorded_output: Count,
};
export const IndexSpendFigureRow = z.object(figureRow).passthrough();
export type IndexSpendFigureRow = z.infer<typeof IndexSpendFigureRow>;

const stepsRow = z
  .array(
    z
      .object({
        at_ms: Count,
        tokens: Count,
        cost_micro_usd: Count.nullish(),
        by_kind: IndexSpendKindsRow.nullish(),
        worked_ms: Count.nullish(),
      })
      .passthrough(),
  )
  .nullish();

/** One root session and its subagents, folded into it. */
export const IndexSpendSessionRow = z
  .object({
    id: z.string().min(1),
    /** the kind of agent it is, as rosetta names them (the agent catalog's `seams.rosetta`) */
    runtime: z.string(),
    first_ms: Count.nullish(),
    last_ms: Count.nullish(),
    total: IndexSpendFigureRow,
    window: IndexSpendFigureRow,
    models: z.array(z.object({ model: z.string(), ...figureRow }).passthrough()).nullish(),
    members: z
      .array(
        z
          .object({
            /** absent on the one member that stands for the rest, `others` */
            id: z.string().min(1).nullish(),
            root: z.boolean().nullish(),
            others: Count.nullish(),
            kind: z.string().nullish(),
            model: z.string().nullish(),
            worked_ms: Count.nullish(),
            ...figureRow,
            steps: stepsRow,
          })
          .passthrough(),
      )
      .nullish(),
    worked_ms: Count.nullish(),
    steps: stepsRow,
  })
  .passthrough();
export type IndexSpendSessionRow = z.infer<typeof IndexSpendSessionRow>;

const spendResponse = { truncated: z.boolean(), sessions: z.array(IndexSpendSessionRow) };
/** The body of `GET /api/spend`. Annotated for the reason `AgentSpendResult` is. */
export const IndexSpendResponse: z.ZodObject<typeof spendResponse, "passthrough"> = z
  .object(spendResponse)
  .passthrough();
export type IndexSpendResponse = z.infer<typeof IndexSpendResponse>;
