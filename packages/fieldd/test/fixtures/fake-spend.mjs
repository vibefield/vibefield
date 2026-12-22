// rosetta's `GET /api/spend` in miniature (protocol 31, 2026-12-22), for the scripted daemon and for the rows that need
// no daemon. It really counts: the script is a list of requests, and every figure in an answer is a sum of them, cut by
// the ask's window and steps as the real route cuts them. Its fields are those of the `spend` entry of rosetta's wire
// golden, which is contracts' `index-spend-response.valid.json`.
//
//   { "requests": [ { "root", "member"?, "kind"?, "model", "at", "tokens": {input…}, "cost"?: {input…, other}, … } ],
//     "worked": { "<session>": [[from, to], …] },   // its turns, epoch ms
//     "runtimes": { "<root>": "claude-code" }, "withheld": ["<root>"], "status": 503 }
//
// A request with no `cost` has no price. `withheld` roots stand in a store that is still being built: left out, and the
// answer says `truncated`.

const KINDS = ["input", "cache_write", "cache_read", "output", "other"];
const SIX = ["input", "output", "cache_read", "cache_write", "cache_write_1h", "thinking"];

const total = (tokens) => SIX.reduce((all, key) => all + (tokens?.[key] ?? 0), 0);
const kindTokens = (tokens = {}) => ({
  input: tokens.input ?? 0,
  cache_write: (tokens.cache_write ?? 0) + (tokens.cache_write_1h ?? 0),
  cache_read: tokens.cache_read ?? 0,
  output: (tokens.output ?? 0) + (tokens.thinking ?? 0),
  other: 0,
});

/** Amounts laid together; a cost is absent only where tokens were used and none has a price. */
function amount(parts) {
  const tokens = parts.reduce((all, part) => all + part.tokens, 0);
  const costs = parts.flatMap((part) => (part.cost === undefined ? [] : [part.cost]));
  if (costs.length === 0 && tokens > 0) return { tokens };
  return { tokens, cost_micro_usd: costs.reduce((all, cost) => all + cost, 0) };
}
const byKind = (requests) =>
  Object.fromEntries(
    KINDS.map((kind) => [
      kind,
      amount(
        requests
          .map((r) => ({ tokens: kindTokens(r.tokens)[kind], cost: r.cost?.[kind] }))
          .filter((part) => part.tokens > 0 || part.cost !== undefined),
      ),
    ]),
  );
const whole = (requests) =>
  amount(
    requests.map((r) => ({
      tokens: total(r.tokens),
      cost: r.cost && KINDS.reduce((all, kind) => all + (r.cost[kind] ?? 0), 0),
    })),
  );
function figure(requests, kinds) {
  const { tokens: _tokens, ...cost } = whole(requests);
  return {
    tokens: Object.fromEntries(
      SIX.map((key) => [key, requests.reduce((all, r) => all + (r.tokens?.[key] ?? 0), 0)]),
    ),
    ...cost,
    ...(kinds ? { by_kind: byKind(requests) } : {}),
    unpriced_tokens: requests.reduce((all, r) => all + (r.cost ? 0 : total(r.tokens)), 0),
    unrecorded_output: requests.filter((r) => r.unrecorded === true).length,
  };
}

/** Spans laid over each other, then cut to a window. */
function worked(spans, from, to) {
  let at = Number.NEGATIVE_INFINITY;
  let ms = 0;
  for (const [begin, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const start = Math.max(begin, at, from);
    if (Math.min(end, to) > start) ms += Math.min(end, to) - start;
    at = Math.max(at, end);
  }
  return ms;
}

/** The route's answer: `{ status, body }`. `query` is the ask's URLSearchParams. */
export function spendAnswer(script, query, nowMs = Date.now()) {
  if (script.status !== undefined) return { status: script.status, body: { error: "scripted" } };
  const since = Number(query.get("since_ms"));
  const until = Number(query.get("until_ms") ?? nowMs);
  const step = query.has("step_ms") ? Number(query.get("step_ms")) : undefined;
  if (!query.has("since_ms") || until <= since) return { status: 400, body: { error: "window" } };
  const kinds = query.get("split") === "kind";
  const named = query.get("sessions")?.split(",");
  const requests = script.requests ?? [];
  const inWindow = (r) => r.at >= since && r.at < until;
  const known = [
    ...new Set(requests.map((r) => r.root).concat(Object.keys(script.runtimes ?? {}))),
  ];
  const wanted = known.filter((root) =>
    named ? named.includes(root) : requests.some((r) => r.root === root && inWindow(r)),
  );
  const withheld = wanted.filter((root) => script.withheld?.includes(root));

  const steps = (list, spans) => {
    if (step === undefined) return {};
    const at = (ms) => Math.floor(ms / step) * step;
    const found = new Set(list.map((r) => at(r.at)));
    if (query.get("worked") === "true")
      for (const [from, to] of spans)
        for (let s = at(Math.max(from, since)); s < Math.min(to, until); s += step) found.add(s);
    return {
      steps: [...found]
        .sort((a, b) => a - b)
        .map((ms) => {
          const mine = list.filter((r) => at(r.at) === ms);
          return {
            at_ms: ms,
            ...whole(mine),
            ...(kinds ? { by_kind: byKind(mine) } : {}),
            ...workedOf(spans, Math.max(ms, since), Math.min(ms + step, until)),
          };
        }),
    };
  };
  const workedOf = (spans, from, to) =>
    query.get("worked") === "true" ? { worked_ms: worked(spans, from, to) } : {};

  const session = (root) => {
    const all = requests.filter((r) => r.root === root);
    const list = all.filter(inWindow);
    const memberOf = (r) => r.member ?? root;
    const members = [...new Set([root, ...list.map(memberOf)])];
    const spansOf = (ids) => ids.flatMap((id) => script.worked?.[id] ?? []);
    const treeSpans = spansOf([...new Set([root, ...all.map(memberOf)])]);
    const models = [...new Set(list.map((r) => r.model))];
    return {
      id: root,
      runtime: script.runtimes?.[root] ?? "claude-code",
      ...(all.length > 0
        ? {
            first_ms: Math.min(...all.map((r) => r.at)),
            last_ms: Math.max(...all.map((r) => r.at)),
          }
        : {}),
      total: figure(all, kinds),
      window: figure(list, kinds),
      models: models.map((model) => ({
        model,
        ...figure(
          list.filter((r) => r.model === model),
          kinds,
        ),
      })),
      ...(query.get("members") === "true"
        ? {
            members: members.map((id) => {
              const mine = list.filter((r) => memberOf(r) === id);
              return {
                id,
                root: id === root,
                ...(mine[0]?.kind ? { kind: mine[0].kind } : {}),
                ...(mine[0] ? { model: mine[0].model } : {}),
                ...workedOf(spansOf([id]), since, until),
                ...figure(mine, kinds),
                ...steps(mine, spansOf([id])),
              };
            }),
          }
        : {}),
      ...workedOf(treeSpans, since, until),
      ...steps(list, treeSpans),
    };
  };
  return {
    status: 200,
    body: {
      as_of_ms: nowMs,
      since_ms: since,
      until_ms: until,
      ...(step !== undefined ? { step_ms: step } : {}),
      prices: { name: "scripted", date: "2026-12-22" },
      truncated: withheld.length > 0,
      sessions: wanted.filter((root) => !withheld.includes(root)).map(session),
    },
  };
}
