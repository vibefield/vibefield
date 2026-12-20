// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WizardShellView, type WizardSize } from "../src/boot/onboarding/wizard-ui";
import { formatBytes } from "../src/format/bytes";
import { HistoryCard } from "../src/history/HistoryCard";
import { type FieldHost, setHost } from "../src/host";
import { enrollmentFor } from "../src/setup/consent-act";
import { lastUsedWords } from "../src/setup/HistoryConsentView";
import { HistoryVenn } from "../src/setup/HistoryVenn";
import { HistoryWizardPane } from "../src/setup/HistoryWizardPane";
import { firstReadingSentence, historyAgentRows } from "../src/setup/history-consent";

// AO-3 (track AO; AO-D3, AO-L5) — History's consent, one question for every door
// that asks it: the agents with history on this Mac, every switch on at first,
// nothing read before the button, one `index.enroll` with the COMPLETE set (so
// nothing already brought in is revoked by omission), and the ledger's answer.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const NOW = new Date("2026-10-27T12:00:00").getTime();
const DAY = 86_400_000;

/** The catalog as `agent.catalog` answers it: the contracts' own fixture (every
 * row but acp offers history). */
const CATALOG = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../contracts/fixtures/agent-catalog.valid.json",
    ),
    "utf8",
  ),
) as unknown;

/** Every kind the catalog brings history in for, with its agent (nine today). */
const HISTORY_KINDS = (
  CATALOG as {
    catalog: {
      id: string;
      offers: { history?: boolean };
      seams: { rosetta: { kind: string } | null };
    }[];
  }
).catalog.flatMap((row) =>
  row.offers.history === true && row.seams.rosetta !== null
    ? [[row.seams.rosetta.kind, row.id] as const]
    : [],
);

const HISTORY_CSS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/setup/history-consent.css"),
  "utf8",
);

/** The glass's rule for a list that can outgrow its pane's body (DESIGN.md §4
 * `--vf-scroll-fade`, the face deck's): it scrolls within itself, edge-faded,
 * with no scrollbar, and gives back the 4 that keep a focus ring in its clip. */
const scrollsWithin = (list: string): string =>
  [
    `.vf-wizard-shell[data-size="glass"] ${list} {`,
    "  min-height: 0;",
    "  margin: -4px -4px 0;",
    "  padding: 4px 4px var(--vf-scroll-fade);",
    "  overflow-y: auto;",
    "  scroll-padding-bottom: var(--vf-scroll-fade);",
    "  mask-image: linear-gradient(to bottom, black calc(100% - var(--vf-scroll-fade)), transparent);",
    "  scrollbar-width: none;",
    "}",
    "",
    `.vf-wizard-shell[data-size="glass"] ${list}::-webkit-scrollbar {`,
    "  display: none;",
    "}",
  ].join("\n");

const discovery = (
  kind: string,
  agent: string | undefined,
  bytes: number,
  extra: Partial<{
    files: number;
    consented: boolean;
    newestModifiedMs: number;
    conversations: number;
    held: number;
  }> = {},
) => ({
  kind,
  ...(agent === undefined ? {} : { agent }),
  dataRoot: `~/.${kind}`,
  installed: true,
  files: extra.files ?? 40,
  bytes,
  newestModifiedMs: extra.newestModifiedMs ?? NOW,
  consented: extra.consented ?? false,
  ...(extra.conversations === undefined ? {} : { conversations: extra.conversations }),
  ...(extra.held === undefined ? {} : { held: extra.held }),
});

const DISCOVERIES = {
  discoveries: [
    discovery("codex", "codex", 1_100_000_000, { newestModifiedMs: NOW - DAY }),
    discovery("claude-code", "claude", 6_200_000_000),
    discovery("grok", "grok", 240_000_000, { files: 0 }),
    discovery("acp", "acp", 50_000_000),
    discovery("mystery", undefined, 9_000),
  ],
};

describe("History's census, as the pane lists it", () => {
  it("lists the agents with history on this Mac that offer it, in the catalog's order", () => {
    const labels = new Map([
      ["claude", "Claude Code"],
      ["codex", "Codex"],
      ["grok", "Grok"],
    ]);
    const rows = historyAgentRows(DISCOVERIES.discoveries, labels);
    // grok has no files, acp is not in this map, mystery maps to no row
    expect(rows.map((row) => [row.kind, row.label])).toEqual([
      ["claude-code", "Claude Code"],
      ["codex", "Codex"],
    ]);
    expect(rows[0]).toMatchObject({
      agent: "claude",
      root: "~/.claude-code",
      bytes: 6_200_000_000,
    });
  });

  it("sends the complete set: the brought-in kinds it does not list, plus every switch left on", () => {
    expect(
      enrollmentFor({
        consented: ["opencode", "codex"],
        listed: ["claude-code", "codex"],
        chosen: new Set(["claude-code"]),
      }),
    ).toEqual(["claude-code", "opencode"]);
    expect(enrollmentFor({ consented: [], listed: ["codex"], chosen: new Set() })).toEqual([]);
  });

  it("says the first reading's time a quiet Mac takes, never a countdown", () => {
    expect(firstReadingSentence(13_300_000_000)).toBe(
      "About a minute on a quiet Mac, one time only. History fills in while you work.",
    );
    expect(firstReadingSentence(41_100_000_000)).toBe(
      "About 4 minutes on a quiet Mac, longer while it is busy. History fills in while you work.",
    );
  });

  it("says when an agent was last used as a person says it", () => {
    expect(lastUsedWords(NOW - 60_000, NOW)).toBe("today");
    expect(lastUsedWords(NOW - DAY, NOW)).toBe("yesterday");
    expect(lastUsedWords(NOW - 4 * DAY, NOW)).toBe("this week");
    expect(lastUsedWords(new Date("2026-08-14").getTime(), NOW)).toBe("in August");
    expect(lastUsedWords(new Date("2025-03-01").getTime(), NOW)).toBe("in 2025");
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
async function unmount(): Promise<void> {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
}
afterEach(unmount);

function fieldd(discoveries: unknown = DISCOVERIES, ledger?: unknown): FielddClient {
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async (method: string) => {
      if (method === "setup.subscribe" && ledger !== undefined) {
        return { subId: "setup", snapshot: ledger, unsubscribe: () => undefined };
      }
      throw new Error("no subscriptions here");
    }),
    request: vi.fn(async (method: string) => {
      if (method === "agent.catalog") return CATALOG;
      if (method === "index.discoveries") return discoveries;
      return { ok: true };
    }),
  } as unknown as FielddClient;
}

/** Let the census's two reads land and the pane draw them. */
async function answered(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** The pane alone, or in a shell of `frame`'s size: the glass, as the wizard
 * stands it, or Finish setting up's sheet. */
async function mountPane(
  client: FielddClient,
  onDone = vi.fn(),
  frame?: WizardSize,
): Promise<typeof onDone> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // The pane says "last used" against the suite's NOW, as the census's fixtures
  // are, never the wall clock: "today" was true on 2026-10-27 alone (item 84).
  const pane = createElement(HistoryWizardPane, { onDone, now: NOW });
  await act(async () => {
    root?.render(
      createElement(
        FielddProvider,
        { client },
        frame === undefined
          ? pane
          : createElement(WizardShellView, {
              dark: false,
              onToggleTheme: () => undefined,
              size: frame,
              children: pane,
            }),
      ),
    );
  });
  // the census answers
  await answered();
  return onDone;
}

const button = (label: string): HTMLButtonElement => {
  const found = Array.from(container?.querySelectorAll("button") ?? []).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (found === undefined) throw new Error(`no button "${label}" in ${container?.textContent}`);
  return found;
};
/** HR-V3 (HR-D22): a pane that only asks chooses with the kit's round tick, never a switch. */
const ticks = (): HTMLButtonElement[] =>
  Array.from(container?.querySelectorAll<HTMLButtonElement>('[role="checkbox"]') ?? []);

describe("the History pane (AO-3)", () => {
  it("opens with every tick on, says the time, where it stays and what is kept either way, and brings the complete set in", async () => {
    const client = fieldd();
    const onDone = await mountPane(client);
    expect(container?.textContent).toContain("Bring in your past sessions.");
    expect(container?.querySelector('[role="switch"]')).toBeNull();
    expect(
      ticks().map((s) => [s.getAttribute("aria-label"), s.getAttribute("aria-checked")]),
    ).toEqual([
      ["Bring in Claude Code's history", "true"],
      ["Bring in Codex's history", "true"],
    ]);
    expect(container?.textContent).toContain("6.2 GB · last used today");
    expect(container?.textContent).toContain("1.1 GB · last used yesterday");
    expect(container?.textContent).toContain("About a minute on a quiet Mac");
    expect(container?.textContent).toContain("Nothing is uploaded.");
    // HR-D22 — the third sentence under the rows
    expect(container?.textContent).toContain(
      "What you run in VibeField is kept in History either way.",
    );
    // nothing is read before the button
    expect(client.request).not.toHaveBeenCalledWith("index.enroll", expect.anything());

    await act(async () => button("Bring in history").click());
    expect(client.request).toHaveBeenCalledWith("index.enroll", {
      kinds: ["claude-code", "codex"],
    });
    expect(client.request).toHaveBeenCalledWith("setup.answer", {
      step: "history",
      state: "answered",
    });
    // AO-6b — an agent the pane asked about is never offered again as new
    for (const agent of ["claude", "codex"]) {
      expect(client.request).toHaveBeenCalledWith("setup.moment", {
        moment: `agent-past:${agent}`,
        state: "retired",
      });
    }
    expect(onDone).toHaveBeenCalledWith("answered");
  });

  it("turns into Continue with nothing ticked — a no is an answer (HR-D22)", async () => {
    const client = fieldd();
    const onDone = await mountPane(client);
    for (const toggle of ticks()) await act(async () => toggle.click());
    expect(ticks().map((tick) => tick.getAttribute("aria-checked"))).toEqual(["false", "false"]);
    // nothing to read, so no reading's time; the two other sentences stand
    expect(container?.textContent).not.toContain("About a minute");
    expect(container?.textContent).toContain(
      "What you run in VibeField is kept in History either way.",
    );
    expect(container?.textContent).not.toContain("Continue without history");
    await act(async () => button("Continue").click());
    expect(client.request).toHaveBeenCalledWith("index.enroll", { kinds: [] });
    // asked, whatever its switch said (AO-6b)
    expect(client.request).toHaveBeenCalledWith("setup.moment", {
      moment: "agent-past:codex",
      state: "retired",
    });
    expect(onDone).toHaveBeenCalledWith("answered");
  });

  it("lists only the agents not brought in: bringing in stands, and nothing on the pane turns it off (HR-D8)", async () => {
    const client = fieldd({
      discoveries: [
        discovery("codex", "codex", 1_100_000_000, { consented: true }),
        discovery("claude-code", "claude", 6_200_000_000),
      ],
    });
    await mountPane(client);
    expect(ticks().map((tick) => tick.getAttribute("aria-label"))).toEqual([
      "Bring in Claude Code's history",
    ]);
    // the act still sends the complete set: the kind brought in stays, whatever the pane lists
    await act(async () => button("Bring in history").click());
    expect(client.request).toHaveBeenCalledWith("index.enroll", {
      kinds: ["claude-code", "codex"],
    });
  });

  it("puts it off with Not now: nothing read, the step later, its home named", async () => {
    const client = fieldd();
    const onDone = await mountPane(client);
    // its home is the pane's later line, under the actions (FG-L3)
    expect(container?.querySelector(".vf-wizard-later")?.textContent).toBe(
      "Bring it in anytime from History.",
    );
    await act(async () => button("Not now").click());
    expect(client.request).not.toHaveBeenCalledWith("index.enroll", expect.anything());
    expect(client.request).not.toHaveBeenCalledWith("setup.moment", expect.anything());
    expect(client.request).toHaveBeenCalledWith("setup.answer", {
      step: "history",
      state: "later",
    });
    expect(onDone).toHaveBeenCalledWith("later");
  });

  it("moves on by itself when there is nothing to decide (AO-L2)", async () => {
    const onDone = await mountPane(
      fieldd({ discoveries: [discovery("codex", "codex", 1_000, { consented: true })] }),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith("skipped");
  });

  it("scrolls its rows within themselves on the glass alone, the two sentences standing under them (FG-L3)", async () => {
    // every agent that brings history in has some: nine rows today; from six, with a switch on, they
    // are 354 in a body of 322 by the CSS's own numbers (happy-dom lays nothing out; the pixels are
    // FG-4b's console rows)
    const every = {
      discoveries: HISTORY_KINDS.map(([kind, agent]) => discovery(kind, agent, 1_000_000_000)),
    };
    const glassRows = '.vf-wizard-shell[data-size="glass"] .vf-history-consent-rows';
    await mountPane(fieldd(every), vi.fn(), "glass");
    // HR-D8 — an agent already brought in has nothing to ask: every row here waits
    const rows = container?.querySelector(".vf-history-consent-rows");
    expect(rows?.querySelectorAll(".vf-history-consent-row")).toHaveLength(HISTORY_KINDS.length);
    expect(rows?.matches(glassRows)).toBe(true);
    expect(HISTORY_CSS).toContain(scrollsWithin(".vf-history-consent-rows"));
    // the rows scroll; the sentences stand under them, outside the scroll, and Bring in history on the foot
    const body = container?.querySelector(".vf-wizard-pane-body");
    expect(Array.from(body?.children ?? [], (part) => part.className)).toEqual([
      "vf-history-consent-rows",
      "vf-history-consent-summary",
    ]);
    expect(
      container?.querySelector('.vf-wizard-pane-foot button[type="submit"]')?.textContent,
    ).toBe("Bring in history");
    // only the glass bounds them: Finish setting up's sheet keeps them whole, and so does every host
    // without the glass (History's room, Settings → History)
    for (const frame of ["sheet", undefined] as const) {
      await unmount();
      await mountPane(fieldd(every), vi.fn(), frame);
      expect(container?.querySelector(".vf-history-consent-rows")?.matches(glassRows)).toBe(false);
    }
  });
});

describe("History's consent slot (AO-3, AO-D9)", () => {
  it("is the History pane in the room's place, with no Not now and nothing read before its button", async () => {
    const client = fieldd();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(FielddProvider, { client }, createElement(HistoryCard)));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container?.querySelector("h2")?.textContent).toBe("Bring in your past sessions.");
    expect(container?.textContent).not.toContain("Settings → Agents");
    expect(
      Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent),
    ).not.toContain("Not now");
    // with nothing ticked the card's one act is off: History has nowhere to continue to (HR-D22)
    for (const toggle of ticks()) await act(async () => toggle.click());
    expect(button("Bring in history").disabled).toBe(true);
  });
  it("rosetta 0.1.3 (ux:X7): tells its host once the grant has landed — the room asks its status then — and not when it was refused", async () => {
    const mountSlot = async (client: FielddClient, onGranted: () => void) => {
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      await act(async () => {
        root?.render(
          createElement(FielddProvider, { client }, createElement(HistoryCard, { onGranted })),
        );
      });
      await answered();
    };

    const granted = vi.fn();
    const client = fieldd();
    let landEnroll: (value: unknown) => void = () => undefined;
    const request = client.request as unknown as ReturnType<typeof vi.fn>;
    const answer = request.getMockImplementation();
    request.mockImplementation(async (method: string, params: unknown) =>
      method === "index.enroll"
        ? await new Promise((resolve) => {
            landEnroll = resolve;
          })
        : answer?.(method, params),
    );
    await mountSlot(client, granted);
    await act(async () => button("Bring in history").click());
    // enroll answers once the restarted service is ready: not before
    expect(granted).not.toHaveBeenCalled();
    await act(async () => {
      landEnroll({ changed: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(granted).toHaveBeenCalledTimes(1);
    await unmount();

    const refused = vi.fn();
    const refusing = fieldd();
    const refuse = refusing.request as unknown as ReturnType<typeof vi.fn>;
    const ordinary = refuse.getMockImplementation();
    refuse.mockImplementation(async (method: string, params: unknown) => {
      if (method === "index.enroll") throw new Error("the index refused the set");
      return ordinary?.(method, params);
    });
    await mountSlot(refusing, refused);
    await act(async () => button("Bring in history").click());
    await answered();
    // DESIGN.md §9 (IS-282-1; swept 2026-11-24): the page says the act, never the daemon's words, and the
    // button stays to try again
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't bring in your history.",
    );
    expect(container?.textContent).not.toContain("the index refused the set");
    expect(button("Bring in history").disabled).toBe(false);
    expect(refused).not.toHaveBeenCalled();
  });
});

// HG-2 (track HG; HG-D3, HG-D4, HG-D6 ruled by James 2026-11-08; DESIGN.md §8 "History" — before its past; §9): the
// card behind glass — the History pane in the Setup Assistant's glass, a line under its act saying the room behind it
// is a sample, an act that names its press, and a census with nothing to bring in that is never a dead end.
describe("History's card behind glass (HG-2)", () => {
  const mountCard = async (client: FielddClient): Promise<void> => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(FielddProvider, { client }, createElement(HistoryCard)));
    });
    await answered();
  };
  const card = (): Element | null => container?.querySelector("section.vf-history-consent") ?? null;

  it("says Bringing in… on its act while the act runs — its look kept, its hits off — and asks the index once", async () => {
    const client = fieldd();
    let land: (value: unknown) => void = () => undefined;
    const request = client.request as unknown as ReturnType<typeof vi.fn>;
    const answer = request.getMockImplementation();
    request.mockImplementation(async (method: string, params: unknown) =>
      method === "index.enroll"
        ? await new Promise((resolve) => {
            land = resolve;
          })
        : answer?.(method, params),
    );
    await mountCard(client);
    await act(async () => button("Bring in history").click());
    const pressed = button("Bringing in…");
    // §7's running press: the kit's own primary, held off without its Off (the kit's `data-running`)
    expect(pressed.getAttribute("data-variant")).toBe("primary");
    expect(pressed.disabled).toBe(true);
    expect(pressed.hasAttribute("data-running")).toBe(true);
    // the ticks rest while it runs
    for (const toggle of ticks()) expect(toggle.disabled).toBe(true);
    await act(async () => pressed.click());
    expect(request.mock.calls.filter(([method]) => method === "index.enroll")).toHaveLength(1);
    await act(async () => {
      land({ changed: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it("says under its act that the room behind it is a sample, and that yours takes its place", async () => {
    await mountCard(fieldd());
    const line = card()?.querySelector(".vf-history-consent-sample");
    expect(line?.textContent).toBe("The room behind this card is a sample. Yours takes its place.");
    // the card's last word, under the act
    expect(card()?.lastElementChild).toBe(line);
    expect(card()?.querySelector(".vf-history-consent-acts + .vf-history-consent-sample")).toBe(
      line,
    );
  });

  it("with nothing to bring in, says your history starts here and offers Look again, which asks afresh — never a dead end", async () => {
    const client = fieldd({ discoveries: [] });
    await mountCard(client);
    expect(card()?.querySelector("h2")?.textContent).toBe("Your history starts here.");
    expect(card()?.querySelector(".vf-history-consent-voice")?.textContent).toBe(
      "When you work with an agent on this Mac, its sessions appear here, by project, ready to pick up again.",
    );
    const labels = Array.from(card()?.querySelectorAll("button") ?? [], (b) => b.textContent);
    expect(labels).toEqual(["Look again"]);
    expect(card()?.querySelector(".vf-history-consent-sample")?.textContent).toBe(
      "The room behind this card is a sample.",
    );
    const request = client.request as unknown as ReturnType<typeof vi.fn>;
    const asks = (): number =>
      request.mock.calls.filter(([method]) => method === "index.discoveries").length;
    const before = asks();
    await act(async () => button("Look again").click());
    await answered();
    expect(asks()).toBeGreaterThan(before);
  });

  it("says only that History isn't available right now — the later is the Setup Assistant's to say", async () => {
    // the census gives up after its bounded while: the clock jumps past it at the first refusal
    let offset = 0;
    const realNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    try {
      const client = fieldd();
      (client.request as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        async (method: string) => {
          if (method === "agent.catalog") return CATALOG;
          if (method === "index.discoveries") {
            offset = 20_000;
            throw new Error("the agent index is starting");
          }
          return { ok: true };
        },
      );
      await mountCard(client);
      expect(card()?.querySelector(".vf-history-consent-note")?.textContent).toBe(
        "History isn't available right now.",
      );
      expect(card()?.textContent).not.toContain("later from History");
    } finally {
      clock.mockRestore();
    }
  });
});

/** VS (2026-12-19) — the ledger of a setup that brought in an exported vault. */
const IMPORTED = {
  format: 1,
  steps: { storage: { state: "answered", at: "2026-12-19T05:40:51.000Z", imported: true } },
  hidden: false,
};

/** The roll call after an import: this Mac's agents counted beside the vault's 1,388. */
const counted = (
  rows: ReadonlyArray<readonly [string, string, number, number]>,
  vault: number | null = 1388,
) => ({
  discoveries: rows.map(([kind, agent, conversations, held]) =>
    discovery(kind, agent, 1_000_000_000, { conversations, held }),
  ),
  ...(vault === null ? {} : { vault: { conversations: vault } }),
});

const venn = (): Element | null | undefined => container?.querySelector(".vf-history-venn");
const label = (side: "vault" | "mac"): string =>
  venn()?.querySelector(`.vf-history-venn-label[data-side="${side}"]`)?.textContent ?? "";
const facts = (): string[] =>
  Array.from(container?.querySelectorAll(".vf-history-consent-facts") ?? []).map(
    (node) => node.textContent ?? "",
  );

describe("History after an import, on the glass (VS)", () => {
  it("after Migration Assistant: what came, the two circles overlapping, and the rows' counts", async () => {
    const client = fieldd(
      counted([
        ["claude-code", "claude", 353, 312],
        ["codex", "codex", 12, 0],
      ]),
      IMPORTED,
    );
    await mountPane(client, vi.fn(), "glass");
    expect(container?.querySelector("h1")?.textContent).toBe("Your history came with you.");
    expect(container?.textContent).toContain(
      "1,388 conversations came with your vault. Bring in this Mac's too; nothing is added twice.",
    );
    expect(venn()?.getAttribute("data-case")).toBe("overlap");
    expect(venn()?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(label("vault")).toBe("Your vault1,388conversations");
    expect(label("mac")).toBe("This Mac+53312 already in your vault");
    expect(facts()).toEqual([
      "41 new · 312 already in your vault · ~/.claude-code",
      "12 new · ~/.codex",
    ]);
    // the three sentences a first History puts under its rows stand aside
    expect(container?.textContent).not.toContain("Nothing is uploaded.");
    expect(button("Bring in history")).toBeDefined();
    // the circles follow the ticks
    await act(async () => ticks()[1]?.click());
    expect(label("mac")).toBe("This Mac+41312 already in your vault");
    await act(async () => ticks()[0]?.click());
    expect(label("mac")).toBe("");
    expect(venn()?.getAttribute("data-case")).toBe("alone");
    expect(button("Continue")).toBeDefined();
  });

  it("a Mac with its own history: apart, every conversation new", async () => {
    const client = fieldd(
      counted([
        ["claude-code", "claude", 230, 0],
        ["codex", "codex", 12, 0],
      ]),
      IMPORTED,
    );
    await mountPane(client, vi.fn(), "glass");
    expect(venn()?.getAttribute("data-case")).toBe("apart");
    expect(label("mac")).toBe("This Mac+242new to your vault");
    expect(facts()).toEqual(["230 new · ~/.claude-code", "12 new · ~/.codex"]);
  });

  it("nothing new: the vault holds this Mac's own already, and Continue still brings the ticks in", async () => {
    const client = fieldd(counted([["claude-code", "claude", 353, 353]]), IMPORTED);
    const onDone = await mountPane(client, vi.fn(), "glass");
    expect(container?.textContent).toContain(
      "1,388 conversations came with your vault. This Mac's own are among them already.",
    );
    expect(venn()?.getAttribute("data-case")).toBe("inside");
    expect(label("mac")).toBe("This MacNothing newall 353 already in your vault");
    expect(facts()).toEqual(["All 353 already in your vault · ~/.claude-code"]);
    await act(async () => button("Continue").click());
    expect(client.request).toHaveBeenCalledWith("index.enroll", { kinds: ["claude-code"] });
    expect(onDone).toHaveBeenCalledWith("answered");
  });

  it("a new Mac: no history here, so the step passes by itself", async () => {
    const client = fieldd({ discoveries: [], vault: { conversations: 1388 } }, IMPORTED);
    const onDone = await mountPane(client, vi.fn(), "glass");
    expect(onDone).toHaveBeenCalledExactlyOnceWith("skipped");
  });

  it("draws the vault's circle alone where this Mac's are not counted, and says no number it does not know", async () => {
    const uncounted = fieldd(
      {
        discoveries: [discovery("claude-code", "claude", 6_200_000_000)],
        vault: { conversations: 1388 },
      },
      IMPORTED,
    );
    await mountPane(uncounted, vi.fn(), "glass");
    expect(venn()?.getAttribute("data-case")).toBe("alone");
    expect(facts()).toEqual(["6.2 GB · last used today · ~/.claude-code"]);
    expect(button("Bring in history")).toBeDefined();
    await unmount();
    // sessions are not conversations (a child session is none of its own): a row that counts only sessions is
    // not counted
    const sessionsOnly = fieldd(
      {
        discoveries: [
          { ...discovery("claude-code", "claude", 6_200_000_000), sessions: 400, held: 312 },
        ],
        vault: { conversations: 1388 },
      },
      IMPORTED,
    );
    await mountPane(sessionsOnly, vi.fn(), "glass");
    expect(venn()?.getAttribute("data-case")).toBe("alone");
    expect(facts()).toEqual(["6.2 GB · last used today · ~/.claude-code"]);
    await unmount();
    // the vault's own count unknown: no picture, the voice's second sentence alone
    const noVault = fieldd(counted([["claude-code", "claude", 353, 312]], null), IMPORTED);
    await mountPane(noVault, vi.fn(), "glass");
    expect(venn()).toBeNull();
    expect(container?.textContent).toContain("Bring in this Mac's too; nothing is added twice.");
    expect(container?.textContent).not.toContain("came with your vault");
  });

  it("says the overlap the circles draw: never more than the vault's count, nor this Mac's", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // the vault's total briefly behind what it holds: 100 in the vault, 300 of this Mac's 400 held
    await act(async () =>
      root?.render(createElement(HistoryVenn, { vault: 100, here: 400, held: 300 })),
    );
    expect(label("mac")).toBe("This Mac+300100 already in your vault");
    // what the vault holds briefly ahead of this Mac's own count: 80 held of 50
    await act(async () =>
      root?.render(createElement(HistoryVenn, { vault: 1388, here: 50, held: 80 })),
    );
    expect(label("mac")).toBe("This MacNothing newall 50 already in your vault");
  });

  it("asks as it does for anyone where the vault came with no history", async () => {
    const empty = fieldd(counted([["claude-code", "claude", 353, 0]], 0), IMPORTED);
    await mountPane(empty, vi.fn(), "glass");
    expect(container?.querySelector("h1")?.textContent).toBe("Bring in your past sessions.");
    expect(container?.textContent).not.toContain("came with your vault");
    expect(venn()).toBeNull();
    expect(container?.textContent).toContain("Nothing is uploaded.");
  });

  it("asks as it does for anyone where no vault came, and in Finish setting up's sheet", async () => {
    const rows = counted([["claude-code", "claude", 353, 312]]);
    await mountPane(fieldd(rows, { format: 1, steps: {}, hidden: false }), vi.fn(), "glass");
    expect(container?.textContent).toContain("Bring in your past sessions.");
    expect(venn()).toBeNull();
    await unmount();
    await mountPane(fieldd(rows, IMPORTED), vi.fn(), "sheet");
    expect(container?.textContent).toContain("Bring in your past sessions.");
    expect(venn()).toBeNull();
  });
});

// 2026-12-19 — right after an import History may still be taking in what came: the total is left out, and with it
// every row's `held`. The pane on the glass reads the census again, calmly, until the total comes, then never again,
// and the ticks the person set stand through it.
describe("History after an import, while History is still taking conversations in (VS)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A daemon whose History is still reading until `settle()`: no total and no `held`, then both. With `growing`,
   * each unsettled read finds Claude Code's folder a gigabyte bigger than the one before. */
  const settling = (ledger: unknown, growing = false) => {
    let settled = false;
    let reads = 0;
    const client = fieldd(undefined, ledger);
    vi.mocked(client.request).mockImplementation(async (method: string) => {
      if (method === "agent.catalog") return CATALOG;
      if (method === "index.discoveries") {
        reads += 1;
        return settled
          ? counted([
              ["claude-code", "claude", 353, 312],
              ["codex", "codex", 12, 0],
            ])
          : {
              discoveries: [
                {
                  ...discovery("claude-code", "claude", (growing ? reads : 1) * 1_000_000_000, {
                    conversations: 353,
                  }),
                  held: null,
                },
                {
                  ...discovery("codex", "codex", 1_000_000_000, { conversations: 12 }),
                  held: null,
                },
              ],
            };
      }
      return { ok: true };
    });
    const asked = (): number =>
      vi.mocked(client.request).mock.calls.filter(([method]) => method === "index.discoveries")
        .length;
    return {
      client,
      asked,
      settle: () => {
        settled = true;
      },
    };
  };
  const later = async (ms: number): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    await answered();
  };

  it("reads again on a calm interval until the total comes, then stops; the circles come with it and the ticks stand", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const daemon = settling(IMPORTED);
    await mountPane(daemon.client, vi.fn(), "glass");
    expect(daemon.asked()).toBe(1);
    expect(venn()).toBeNull();
    // the person leaves Codex out while History reads
    await act(async () => ticks()[1]?.click());
    expect(ticks()[1]?.getAttribute("aria-checked")).toBe("false");
    await later(5_000);
    expect(daemon.asked()).toBe(2);
    expect(venn()).toBeNull();
    // History has taken in what came: the next read brings the total, and the circles follow the ticks
    daemon.settle();
    await later(5_000);
    expect(daemon.asked()).toBe(3);
    expect(label("vault")).toBe("Your vault1,388conversations");
    expect(label("mac")).toBe("This Mac+41312 already in your vault");
    expect(ticks()[1]?.getAttribute("aria-checked")).toBe("false");
    // settled: nothing is asked again
    await later(60_000);
    expect(daemon.asked()).toBe(3);
  });

  it("reads again for two minutes at most: with no total by then it keeps its last reading, asks nothing more, and says what it knows", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const daemon = settling(IMPORTED, true);
    await mountPane(daemon.client, vi.fn(), "glass");
    expect(facts()[0]).toContain(formatBytes(1_000_000_000));
    await later(125_000);
    const asked = daemon.asked();
    // a read every five seconds for two minutes, the first at the visit
    expect(asked).toBeGreaterThan(20);
    expect(asked).toBeLessThanOrEqual(25);
    await later(120_000);
    expect(daemon.asked()).toBe(asked);
    // the last reading stands: Claude Code's folder as the last read found it
    expect(facts()[0]).toContain(formatBytes(asked * 1_000_000_000));
    // what the step knows: the vault came, its count not yet; no circles, and the rows still offered
    expect(container?.querySelector("h1")?.textContent).toBe("Your history came with you.");
    expect(container?.textContent).toContain("Bring in this Mac's too; nothing is added twice.");
    expect(venn()).toBeNull();
    expect(button("Bring in history")).toBeDefined();
  });

  it("reads nothing again where no vault came, and nothing once the pane is gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const plain = settling({ format: 1, steps: {}, hidden: false });
    await mountPane(plain.client, vi.fn(), "glass");
    await later(30_000);
    expect(plain.asked()).toBe(1);
    await unmount();
    const imported = settling(IMPORTED);
    await mountPane(imported.client, vi.fn(), "glass");
    await later(5_000);
    expect(imported.asked()).toBe(2);
    await unmount();
    await later(30_000);
    expect(imported.asked()).toBe(2);
  });
});
