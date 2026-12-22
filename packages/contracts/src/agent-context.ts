import { z } from "zod";

// `agent.context` (2026-12-22): what stands in a running agent's context window,
// part by part, for the card its ring opens. The agent says it itself where it
// has a way to (puppeteer asks it: no turn, no model), and where it has none
// rosetta works it out from the session's record. fieldd puts the words on it,
// once, so every screen draws what it is sent.
//
// The parts add up. `usedTokens` is what the model itself counted at its last
// request, and whoever reads the parts closes their sum on it.
//
// A program the agent started could have written any name or number here (EL7):
// they are shown, and nothing acts on them but a person who opens a row's file.
//
// TS-only, like the rest of the agent plane: field-native reads no context.

/** `agent.context {runtimeRunId, device?}`: a run id, never a terminal id. */
export const AgentContextParams = z
  .object({ runtimeRunId: z.string().min(1), device: z.string().min(1).optional() })
  .passthrough();
export type AgentContextParams = z.infer<typeof AgentContextParams>;

const named = {
  /** what a person reads: our word for a part every agent has, or a server's, a
   * plugin's, a skill's, a tool's or a file's own name */
  name: z.string().min(1),
  /** absent: the agent gives no figure for it alone */
  tokens: z.number().int().nonnegative().optional(),
};

/** The file a row or a skill is: where it really is, links followed, while one
 * stands there. For this desktop's own windows alone: never on an answer to a
 * phone or another desktop (EL7 B1). */
const path = z.string().optional();

/** One thing a row holds: a server's tool, a source's skill. */
export const AgentContextItem = z
  .object({
    ...named,
    /** what it does, in one line of its author's */
    about: z.string().optional(),
    path,
  })
  .passthrough();
export type AgentContextItem = z.infer<typeof AgentContextItem>;

/** One row of a part: a server with its tools, the skills of one source, a file
 * of instructions, a kind of message. */
export const AgentContextRow = z
  .object({
    ...named,
    /** whose it is, for its mark (OPEN): `vibefield` · `agent` · `yours` ·
     * `project` · `plugin` */
    kind: z.string().min(1).optional(),
    /** the word after a file's name that tells two of them apart: the folder it
     * stands in, by name, or whose it is */
    of: z.string().optional(),
    path,
    /** how many things it holds, those not in `holds` too */
    count: z.number().int().nonnegative().optional(),
    holds: z.array(AgentContextItem).optional(),
    /** a server that can't be used, and why, in words */
    off: z.string().min(1).optional(),
  })
  .passthrough();
export type AgentContextRow = z.infer<typeof AgentContextRow>;

/** One part of the window. `id` is `system` · `mcp` · `skills` · `instructions` ·
 * `conversation`, in this order (OPEN: a screen draws one it does not know by its
 * `name`, in a plain colour). A part with no `rows` holds nothing ("None") unless it
 * has a `count` or `tokens`: some agents count what a part holds and name none of it. */
export const AgentContextPart = z
  .object({
    id: z.string().min(1),
    ...named,
    /** how many there are: servers, skills, files */
    count: z.number().int().nonnegative().optional(),
    rows: z.array(AgentContextRow),
  })
  .passthrough();
export type AgentContextPart = z.infer<typeof AgentContextPart>;

/** `agent.context`'s answer. Without `parts` it is the total alone, and `reason`
 * says why (OPEN): `unread` = nothing has been read yet, a later ask may answer;
 * `unsupported` = nobody can say this agent's parts. Where every part has a
 * figure they add up to `usedTokens`. A run that has not said how many tokens
 * of which window refuses UNAVAILABLE. */
export const AgentContextResult = z
  .object({
    usedTokens: z.number().int().nonnegative(),
    windowTokens: z.number().int().positive(),
    /** where the agent makes room by itself; absent: it waits until the window
     * is full */
    compactsAtTokens: z.number().int().positive().optional(),
    parts: z.array(AgentContextPart).optional(),
    reason: z.string().min(1).max(32).optional(),
  })
  .passthrough();
export type AgentContextResult = z.infer<typeof AgentContextResult>;

// rosetta's `GET /api/sessions/{id}/context`, as fieldd READS it: snake_case,
// `.passthrough()` at every level, never what a door hands on. The parts are the
// five above, by id and in the agent's own names; a figure it does not have is
// left out, never null. rosetta's lists of words are closed, and so are these: a
// word it adds fails its golden here, at the pin.

const tokens = z.number().int().nonnegative().optional();

const contextReading = z
  .object({
    used_tokens: z.number().int().nonnegative(),
    window_tokens: z.number().int().positive(),
    compacts_at_tokens: z.number().int().positive().optional(),
    parts: z.array(
      z
        .object({
          id: z.enum(["system", "mcp", "skills", "instructions", "conversation"]),
          tokens,
          count: z.number().int().nonnegative().optional(),
          entries: z.array(
            z
              .object({
                kind: z.enum(["section", "server", "skills", "file"]),
                name: z.string(),
                scope: z.enum(["agent", "user", "project", "plugin", "managed"]).optional(),
                tokens,
                state: z.enum(["pending", "failed", "needs_auth", "disabled"]).optional(),
                holds: z
                  .array(
                    z
                      .object({
                        name: z.string(),
                        tokens,
                        about: z.string().optional(),
                        path: z.string().optional(),
                      })
                      .passthrough(),
                  )
                  .optional(),
              })
              .passthrough(),
          ),
        })
        .passthrough(),
    ),
  })
  .passthrough();

/** The body of that route: the window at the model's last request, or why there
 * is none to show. `reason` (OPEN): `unsupported` = rosetta reads no window in
 * this agent's records, or in one as old as this session's; `missing`,
 * `uncounted` and `unreadable` = the record is not there, holds no count yet,
 * could not be read. */
export const IndexSessionContextResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("read"), reading: contextReading }).passthrough(),
  z.object({ status: z.literal("unavailable"), reason: z.string().min(1) }).passthrough(),
]);
export type IndexSessionContextResponse = z.infer<typeof IndexSessionContextResponse>;
