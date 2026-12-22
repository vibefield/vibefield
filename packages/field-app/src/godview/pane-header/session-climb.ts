import type { AgentSpendOpen, AgentSpendStep } from "@vibefield/contracts";

// HOW A SESSION'S MONEY CLIMBS (DESIGN.md §8 "Time and cost"): the steps `agent.spend` answers, laid along the time the
// session was open, and what had been used by any moment of it.

/** What a figure is made of, as the card lists it. `other` is all that no kind here holds: money of no token, and a kind
 * this build doesn't know. */
export const KINDS = ["input", "cacheWrite", "cacheRead", "output", "other"] as const;
export type Kind = (typeof KINDS)[number];
const TOKEN_KINDS = ["input", "cacheWrite", "cacheRead", "output"] as const;
/** the picture's bands: the list from its end, so that the two read alike from the top */
export const BANDS: readonly Kind[] = [...KINDS].reverse();

const MICRO = 1_000_000;

/** The time a session was open: where a moment stands on it, and how long the whole of it is. */
export interface OpenTime {
  readonly length: number;
  at(ms: number): number;
}

/** The stretches it was open, end to end: a moment while it was closed stands at the joint of the two around it, and a
 * stretch open for only a part of itself is spread evenly over that part. `ran` is the header's own figure, which goes on
 * past the answer. */
export function openTimeOf(open: readonly AgentSpendOpen[], ran: number): OpenTime {
  const whole = open.reduce((sum, { openMs }) => sum + openMs, 0);
  return {
    length: Math.max(ran, whole, 1),
    at(ms) {
      let before = 0;
      for (const { fromMs, toMs, openMs } of open) {
        if (ms < fromMs) break;
        if (ms < toMs) return before + ((ms - fromMs) / (toMs - fromMs)) * openMs;
        before += openMs;
      }
      return before;
    },
  };
}

export interface Amount {
  readonly tokens: number;
  /** absent when nothing of it has a price */
  readonly usd?: number | undefined;
}
interface Used extends Amount {
  readonly workedMs: number;
  readonly kinds: Readonly<Record<Kind, Amount>>;
}
/** A step on the open time. One that fell while the session was closed has no length. */
export interface Laid extends Used {
  readonly from: number;
  readonly to: number;
  /** where its climb begins: a request is counted as it ends, and was worked on in the steps before that used nothing */
  readonly since: number;
}

type Sum = { tokens: number; usd?: number };
const add = (sum: Sum, { tokens, usd }: Amount, part = 1): void => {
  sum.tokens += tokens * part;
  if (usd !== undefined) sum.usd = (sum.usd ?? 0) + usd * part;
};
const nothing = () => ({
  tokens: 0,
  workedMs: 0,
  kinds: Object.fromEntries(KINDS.map((kind) => [kind, { tokens: 0 }])) as Record<Kind, Sum>,
});
const uses = ({ tokens, usd = 0 }: Amount): boolean => tokens > 0 || usd > 0;
/** Whether a step goes on from an end before it: less between them than the picture could show. */
const goesOn = (step: Laid, end: number): boolean => step.from - end <= (step.to - step.from) / 4;

/** One agent's steps, or several agents' together: they are cut alike, so those at one moment are one step. */
export function laidOut(
  steps: readonly AgentSpendStep[],
  stepMs: number,
  time: OpenTime,
): readonly Laid[] {
  const amount = (tokens: number, micro: number | undefined): Amount =>
    micro === undefined ? { tokens } : { tokens, usd: micro / MICRO };
  const at = new Map<
    number,
    ReturnType<typeof nothing> & { from: number; to: number; since: number }
  >();
  for (const step of steps) {
    const from = time.at(step.at);
    const here = at.get(step.at) ?? {
      ...nothing(),
      from,
      to: time.at(step.at + stepMs),
      since: from,
    };
    at.set(step.at, here);
    here.workedMs += step.workedMs ?? 0;
    add(here, amount(step.tokens, step.costMicroUsd));
    let [tokens, micro] = [step.tokens, step.costMicroUsd];
    for (const kind of TOKEN_KINDS) {
      const of = step.byKind?.[kind];
      if (of === undefined) continue;
      add(here.kinds[kind], amount(of.tokens, of.costMicroUsd));
      tokens -= of.tokens;
      if (micro !== undefined) micro -= of.costMicroUsd ?? 0;
    }
    add(here.kinds.other, amount(Math.max(0, tokens), micro && Math.max(0, micro)));
  }
  const laid = [...at.values()].sort((a, b) => a.from - b.from || a.to - b.to);
  for (const [n, step] of laid.entries()) {
    const before = laid[n - 1];
    if (before && !uses(before) && goesOn(step, before.to)) step.since = before.since;
  }
  return laid;
}

/** What had been used by a moment of the open time: of a climb the moment stands in, the part below it. Something with a
 * price later on has cost nothing yet. */
export function stoodAt(laid: readonly Laid[], moment = Number.POSITIVE_INFINITY): Used {
  const passed = (from: number, to: number): number =>
    moment >= to ? 1 : Math.max(0, (moment - from) / (to - from));
  const stood = nothing();
  for (const step of laid) {
    const part = passed(step.since, step.to);
    add(stood, step, part);
    for (const kind of KINDS) add(stood.kinds[kind], step.kinds[kind], part);
    stood.workedMs += step.workedMs * passed(step.from, step.to);
  }
  return stood;
}

/** An edge of the picture: how high each of `BANDS` stands at a moment, on the ones under it, as a share of the whole. */
export interface Edge {
  readonly at: number;
  readonly tops: readonly number[];
}

/** The picture climbs to each request and lies flat between them, and it ends at `now`, the header's own figure, which
 * goes on past the answer. */
export function edgesOf(
  laid: readonly Laid[],
  time: OpenTime,
  of: "usd" | "tokens",
  now: number,
): readonly Edge[] {
  const read = laid.reduce((sum, step) => sum + (step[of] ?? 0), 0);
  const stands = nothing().kinds;
  const edge = (at: number, whole: number): Edge => {
    let under = 0;
    return { at, tops: BANDS.map((kind) => (under += (stands[kind][of] ?? 0) / (whole || 1))) };
  };
  const whole = Math.max(read, now);
  const edges = [edge(0, whole)];
  for (const step of laid) {
    if (!uses(step)) continue;
    edges.push(edge(step.since, whole));
    for (const kind of KINDS) add(stands[kind], step.kinds[kind]);
    edges.push(edge(step.to, whole));
  }
  edges.push(edge(time.length, read));
  return edges;
}

/** How high the picture's own line stands at a moment. */
export function heightAt(edges: readonly Edge[], moment: number): number {
  let [at, high] = [0, 0];
  for (const edge of edges) {
    const top = edge.tops.at(-1) ?? 0;
    if (edge.at > moment) return high + ((moment - at) / (edge.at - at)) * (top - high);
    [at, high] = [edge.at, top];
  }
  return high;
}

/** Where it worked, for the strip under the picture. A step says how long, not when: work that goes on from the step
 * before stands at its start, and work that begins in it at its end. */
export function workedIn(laid: readonly Laid[]): readonly { from: number; to: number }[] {
  const pieces: { from: number; to: number }[] = [];
  for (const step of laid) {
    if (step.workedMs === 0) continue;
    const long = Math.min(step.to - step.from, step.workedMs);
    const last = pieces.at(-1);
    if (last && goesOn(step, last.to)) last.to = step.from + long;
    else pieces.push({ from: step.to - long, to: step.to });
  }
  return pieces;
}
