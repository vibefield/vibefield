// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SetupLedger } from "@vibefield/contracts/setup";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryHead, HistoryOfferCard, HistoryUpdateCard } from "../src/history/HistoryOffer";
import { offerFor, offerOf, updateOwed } from "../src/history/history-offer";
import { type FieldHost, setHost } from "../src/host";
import {
  onHistorySettingsAsked,
  takeHistorySettingsFocus,
} from "../src/panels/history-settings-focus";
import type { HistoryAgentRow } from "../src/setup/history-consent";
import { HISTORY_WORDS } from "../src/setup/history-words";
import type { HistoryCensus } from "../src/setup/use-history-census";

// HR-V3 (track HR; HR-D1, HR-D8, HR-D23 and HR-D31 ruled 2026-11-26; DESIGN.md §8 "The moments" — earlier
// sessions, offered once; History keeps what you run). Once History's room is open, its head holds one row at most:
// the update row while `history-kept` is owed, then the offer, which names EVERY agent with sessions from outside
// VibeField that are not brought in, once, and no longer waits for History's question to be answered with something
// brought in. It replaces AO-6b's one row per agent (`new-agent-past.test.tsx`, retired with its module).

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));

const noopLogger: FieldHost["logger"] = {
  child: () => noopLogger,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  isLevelEnabled: () => false,
};

const NOW = new Date("2026-11-26T12:00:00").getTime();
const DAY = 86_400_000;

/** The catalog as `agent.catalog` answers it: the contracts' own fixture. */
const CATALOG = JSON.parse(
  readFileSync(join(HERE, "../../contracts/fixtures/agent-catalog.valid.json"), "utf8"),
) as unknown;

const row = (
  agent: string,
  kind: string,
  label: string,
  extra: Partial<HistoryAgentRow> = {},
): HistoryAgentRow => ({
  kind,
  agent,
  label,
  root: `~/.${kind}`,
  bytes: 1_100_000_000,
  newestModifiedMs: NOW,
  consented: false,
  conversations: null,
  held: null,
  ...extra,
});

const found = (rows: HistoryAgentRow[]): HistoryCensus => ({
  kind: "found",
  rows,
  consented: rows.filter((r) => r.consented).map((r) => r.kind),
  vault: null,
});

const ledger = (moments: Record<string, unknown> = {}, history: "answered" | null = null) =>
  ({
    format: 1,
    steps: history === null ? {} : { history: { state: history, at: "2026-11-26T05:41:30.000Z" } },
    hidden: false,
    moments,
  }) as SetupLedger;

const RETIRED = { state: "retired", at: "2026-11-26T15:00:00.000Z" };
const OWED = { state: "owed", at: "2026-11-26T05:31:00.000Z" };

describe("the offer's rule (pure)", () => {
  const rows = [
    row("claude", "claude-code", "Claude Code", { consented: true }),
    row("codex", "codex", "Codex", { bytes: 304_000_000, newestModifiedMs: NOW - DAY }),
    row("grok", "grok", "Grok", { bytes: 4_100_000_000 }),
  ];

  it("names every agent not brought in at once, with no question answered first", () => {
    // HR-D23: History's step was never answered and nothing is brought in, and the row still asks
    const offer = offerOf(found(rows), ledger(), new Set(), NOW);
    expect(offer?.rows.map((r) => r.agent)).toEqual(["codex", "grok"]);
    expect(offer?.title).toBe("Codex and Grok have earlier sessions on this Mac.");
    // their sizes together, as the census counts them
    expect(offer?.facts).toBe("4.4 GB from outside VibeField.");
  });

  it("names one agent with when it was last used", () => {
    const offer = offerOf(found(rows), ledger({ "agent-past:grok": RETIRED }), new Set(), NOW);
    expect(offer?.title).toBe("Codex has earlier sessions on this Mac.");
    expect(offer?.facts).toBe("304 MB from outside VibeField, last used yesterday.");
  });

  it("names three or more as a list (Q33, ruled at its lean)", () => {
    const three = [...rows.slice(1), row("kimi", "kimi-code", "Kimi Code")];
    expect(offerFor(three, NOW)?.title).toBe(
      "Codex, Grok and Kimi Code have earlier sessions on this Mac.",
    );
  });

  it("skips an agent whose moment is retired, or answered in this window; none left is no row", () => {
    const retired = ledger({ "agent-past:codex": RETIRED });
    expect(offerOf(found(rows), retired, new Set(), NOW)?.rows.map((r) => r.agent)).toEqual([
      "grok",
    ]);
    expect(
      offerOf(found(rows), ledger(), new Set(["grok"]), NOW)?.rows.map((r) => r.agent),
    ).toEqual(["codex"]);
    expect(offerOf(found(rows), retired, new Set(["grok"]), NOW)).toBeNull();
    // a moment's other state is no answer here, nor one a newer build writes
    const asked = ledger({ "agent-past:codex": { state: "asked", at: "x" } });
    expect(offerOf(found(rows), asked, new Set(["grok"]), NOW)?.rows).toHaveLength(1);
  });

  it("offers nothing before the ledger and the census are read", () => {
    expect(offerOf(found(rows), null, new Set(), NOW)).toBeNull();
    expect(offerOf({ kind: "looking" }, ledger(), new Set(), NOW)).toBeNull();
    expect(offerOf({ kind: "unavailable" }, ledger(), new Set(), NOW)).toBeNull();
  });

  it("owes the update row only while `history-kept` is owed", () => {
    expect(updateOwed(ledger({ "history-kept": OWED }))).toBe(true);
    expect(updateOwed(ledger({ "history-kept": RETIRED }))).toBe(false);
    // a fresh install never has it
    expect(updateOwed(ledger())).toBe(false);
    expect(updateOwed(null)).toBe(false);
  });
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
beforeEach(() => {
  setHost({
    logger: noopLogger,
    getConnection: async () => ({ port: 1, token: "test" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
  });
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

async function mount(element: ReturnType<typeof createElement>): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(element));
}

/** Let the census's reads and the ledger's snapshot land, and the row draw them. */
async function settled(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const button = (label: string): HTMLButtonElement => {
  const hit = Array.from(container?.querySelectorAll("button") ?? []).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (hit === undefined) throw new Error(`no button "${label}" in ${container?.textContent}`);
  return hit;
};
const words = (): string | null | undefined =>
  container?.querySelector(".vf-history-offer-words")?.textContent;

describe("the rows (the shipping faces the catalog mounts)", () => {
  it("the offer: its marks, a second overlapping the first, its words, Bring them in and Not now", async () => {
    const onBringIn = vi.fn();
    const onNotNow = vi.fn();
    const offer = offerFor(
      [
        row("claude", "claude-code", "Claude Code", { bytes: 4_100_000_000 }),
        row("codex", "codex", "Codex", { bytes: 304_000_000 }),
      ],
      NOW,
    );
    if (offer === null) throw new Error("no offer");
    await mount(createElement(HistoryOfferCard, { offer, onBringIn, onNotNow }));
    expect(container?.querySelector("section")?.getAttribute("aria-label")).toBe(
      "Claude Code and Codex have earlier sessions on this Mac.",
    );
    expect(words()).toBe(
      "Claude Code and Codex have earlier sessions on this Mac. 4.4 GB from outside VibeField.",
    );
    expect(container?.querySelectorAll(".vf-history-offer-mark")).toHaveLength(2);
    // the kit's small buttons, sized in the row's own sheet (no kit size)
    expect(container?.querySelectorAll(".vf-ui-button.vf-history-offer-act")).toHaveLength(2);
    await act(async () => button("Bring them in").click());
    await act(async () => button("Not now").click());
    expect(onBringIn).toHaveBeenCalledTimes(1);
    expect(onNotNow).toHaveBeenCalledTimes(1);
  });

  it("the offer says Bringing in… while its act runs, its look kept, and a refusal on the row", async () => {
    const offer = offerFor([row("codex", "codex", "Codex")], NOW);
    if (offer === null) throw new Error("no offer");
    await mount(
      createElement(HistoryOfferCard, {
        offer,
        busy: true,
        error: "Couldn't bring in your history.",
        onBringIn: () => undefined,
        onNotNow: () => undefined,
      }),
    );
    expect(button("Bringing in…").hasAttribute("data-running")).toBe(true);
    expect(button("Not now").disabled).toBe(true);
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't bring in your history.",
    );
  });

  it("the update row: the history glyph, its two sentences, OK, and History Settings… only where it opens", async () => {
    const onOk = vi.fn();
    const onSettings = vi.fn();
    await mount(createElement(HistoryUpdateCard, { onOk, onSettings }));
    expect(words()).toBe(
      "History now keeps what you run in VibeField. Sessions from outside VibeField still wait until you bring them in.",
    );
    expect(container?.querySelector('[data-glyph="history"]')).not.toBeNull();
    await act(async () => button("OK").click());
    await act(async () => button("History Settings…").click());
    expect(onOk).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledTimes(1);
    await act(async () => root?.render(createElement(HistoryUpdateCard, { onOk })));
    expect(
      Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent),
    ).toEqual(["OK"]);
  });
});

const discovery = (kind: string, agent: string, bytes: number, consented: boolean) => ({
  kind,
  agent,
  dataRoot: `~/.${kind}`,
  installed: true,
  files: 40,
  bytes,
  newestModifiedMs: Date.now(),
  consented,
});

/** fieldd as History's head asks it: the catalog, the census (`discoveries`, a later read answering `later` when
 * given — another door changed the set), the ledger's subscription, and every write recorded. */
function fieldd(opts: {
  ledger: SetupLedger;
  later?: unknown;
  refuse?: (method: string) => string | null;
}): FielddClient {
  const discoveries = {
    discoveries: [
      discovery("claude-code", "claude", 6_200_000_000, true),
      discovery("codex", "codex", 1_100_000_000, false),
      discovery("grok", "grok", 240_000_000, false),
    ],
  };
  let reads = 0;
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async (method: string) => {
      if (method === "setup.subscribe") {
        return { subId: "setup", snapshot: opts.ledger, unsubscribe: (): void => undefined };
      }
      throw new Error(`unexpected subscription: ${method}`);
    }),
    request: vi.fn(async (method: string) => {
      const refusal = opts.refuse?.(method) ?? null;
      if (refusal !== null) throw new Error(refusal);
      if (method === "agent.catalog") return CATALOG;
      if (method === "index.discoveries") {
        reads += 1;
        return reads > 1 && opts.later !== undefined ? opts.later : discoveries;
      }
      return { ok: true };
    }),
  } as unknown as FielddClient;
}

const mountHead = (client: FielddClient) =>
  mount(createElement(FielddProvider, { client }, createElement(HistoryHead)));

describe("History's head (the controller)", () => {
  it("offers every waiting agent in one row, and Bring them in sends one set read afresh and retires each", async () => {
    // since the census, Settings → History brought OpenCode in: it stays in
    const later = {
      discoveries: [
        discovery("claude-code", "claude", 6_200_000_000, true),
        discovery("codex", "codex", 1_100_000_000, false),
        discovery("grok", "grok", 240_000_000, false),
        discovery("opencode", "opencode", 9_000_000, true),
      ],
    };
    const client = fieldd({ ledger: ledger(), later });
    await mountHead(client);
    await settled();
    expect(words()).toBe(
      "Codex and Grok have earlier sessions on this Mac. 1.3 GB from outside VibeField.",
    );

    await act(async () => button("Bring them in").click());
    await settled();
    const enrolls = (client.request as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([method]) => method === "index.enroll",
    );
    expect(enrolls).toEqual([
      ["index.enroll", { kinds: ["claude-code", "codex", "grok", "opencode"] }],
    ]);
    for (const agent of ["codex", "grok"])
      expect(client.request).toHaveBeenCalledWith("setup.moment", {
        moment: `agent-past:${agent}`,
        state: "retired",
      });
    // it leaves at once, before the ledger says so
    expect(container?.querySelector(".vf-history-offer")).toBeNull();
  });

  it("retires every named moment with Not now, reads nothing, and leaves even when the write is refused", async () => {
    const client = fieldd({
      ledger: ledger(),
      refuse: (method) => (method === "setup.moment" ? "the ledger is not writable" : null),
    });
    await mountHead(client);
    await settled();
    await act(async () => button("Not now").click());
    await settled();
    for (const agent of ["codex", "grok"])
      expect(client.request).toHaveBeenCalledWith("setup.moment", {
        moment: `agent-past:${agent}`,
        state: "retired",
      });
    expect(client.request).not.toHaveBeenCalledWith("index.enroll", expect.anything());
    expect(container?.querySelector(".vf-history-offer")).toBeNull();
  });

  it("stays and says the act's own refusal when bringing them in is refused, never the daemon's words", async () => {
    const client = fieldd({
      ledger: ledger(),
      refuse: (method) =>
        method === "index.enroll" ? "History can't change what it reads now" : null,
    });
    await mountHead(client);
    await settled();
    await act(async () => button("Bring them in").click());
    await settled();
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't bring in your history.",
    );
    expect(button("Bring them in").disabled).toBe(false);
    expect(client.request).not.toHaveBeenCalledWith("setup.moment", expect.anything());
  });

  it("draws nothing once every named agent's moment is retired", async () => {
    await mountHead(
      fieldd({ ledger: ledger({ "agent-past:codex": RETIRED, "agent-past:grok": RETIRED }) }),
    );
    await settled();
    expect(container?.querySelector(".vf-history-offer")).toBeNull();
  });

  it("puts the update row first while it is owed; OK retires it and the offer takes its place", async () => {
    const client = fieldd({ ledger: ledger({ "history-kept": OWED }) });
    await mountHead(client);
    await settled();
    expect(container?.querySelector('.vf-history-offer[data-kind="update"]')).not.toBeNull();
    // nothing opens Settings → History here: the act is not drawn, never a press that does nothing
    expect(
      Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent),
    ).toEqual(["OK"]);
    await act(async () => button("OK").click());
    await settled();
    expect(client.request).toHaveBeenCalledWith("setup.moment", {
      moment: "history-kept",
      state: "retired",
    });
    expect(words()).toBe(
      "Codex and Grok have earlier sessions on this Mac. 1.3 GB from outside VibeField.",
    );
  });

  it("History Settings… retires the update row and asks the frame for Settings → History", async () => {
    const asked = vi.fn();
    const stop = onHistorySettingsAsked(asked);
    try {
      const client = fieldd({ ledger: ledger({ "history-kept": OWED }) });
      await mountHead(client);
      await settled();
      await act(async () => button("History Settings…").click());
      expect(asked).toHaveBeenCalledTimes(1);
      expect(takeHistorySettingsFocus()).toEqual({ agent: null });
      expect(client.request).toHaveBeenCalledWith("setup.moment", {
        moment: "history-kept",
        state: "retired",
      });
    } finally {
      stop();
    }
  });

  it("the frame answers the door: with ChromeLayer's subscription the row draws both acts, and History Settings… opens Settings on History", async () => {
    // HR-V3 (2026-11-27): the frame's chrome subscribes to the door exactly so, after its own Settings → History
    const chrome = readFileSync(join(HERE, "../src/field/ChromeLayer.tsx"), "utf8");
    expect(chrome).toContain(
      'const openHistorySettings = useCallback(() => openSettings("history"), [openSettings]);',
    );
    expect(chrome).toContain(
      "useEffect(() => onHistorySettingsAsked(openHistorySettings), [openHistorySettings]);",
    );
    // that subscription, as the chrome holds it: a press opens Settings on the page it names
    const opened: string[] = [];
    const openSettings = (page: string): void => {
      opened.push(page);
    };
    const openHistorySettings = (): void => openSettings("history");
    const stop = onHistorySettingsAsked(openHistorySettings);
    try {
      const client = fieldd({ ledger: ledger({ "history-kept": OWED }) });
      await mountHead(client);
      await settled();
      expect(
        Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent),
      ).toEqual(["OK", "History Settings…"]);
      await act(async () => button("History Settings…").click());
      expect(opened).toEqual(["history"]);
    } finally {
      stop();
      takeHistorySettingsFocus();
    }
  });
});

describe("the words are DESIGN.md's (S21)", () => {
  const design = readFileSync(join(HERE, "../../../DESIGN.md"), "utf8");
  it("says every sentence of History's head, the card and the pane as DESIGN.md writes them", () => {
    for (const sentence of [
      HISTORY_WORDS.kept,
      HISTORY_WORDS.updateTitle,
      HISTORY_WORDS.updateVoice,
      HISTORY_WORDS.couldnt,
      HISTORY_WORDS.historySettings,
      HISTORY_WORDS.bringThemIn,
      HISTORY_WORDS.continueOn,
      HISTORY_WORDS.tick("‹agent›"),
      "Claude Code and Codex have earlier sessions on this Mac.",
      "Codex has earlier sessions on this Mac.",
      "4.4 GB from outside VibeField.",
      "304 MB from outside VibeField, last used yesterday.",
      HISTORY_WORDS.emptyTitle,
      HISTORY_WORDS.sample,
    ])
      expect(design, sentence).toContain(sentence);
    // the words the code says for those two examples are DESIGN.md's to the letter
    expect(HISTORY_WORDS.offerTitle(["Claude Code", "Codex"])).toBe(
      "Claude Code and Codex have earlier sessions on this Mac.",
    );
    expect(HISTORY_WORDS.offerFacts("304 MB", "yesterday")).toBe(
      "304 MB from outside VibeField, last used yesterday.",
    );
  });
});
