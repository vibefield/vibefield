// @vitest-environment happy-dom

import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_CATALOG } from "@vibefield/contracts/agent-catalog";
import { dealFace, effectiveFaces } from "@vibefield/contracts/user-face";
import type { FielddClient } from "@vibefield/fieldd-client";
import { createElement, act as reactAct } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, vi, it as vitestIt } from "vitest";
import { BootRoot } from "../src/boot/BootRoot";
import type { BootMachine, BootOnboarding, BootView } from "../src/boot/machine";
import { OnboardingWizard } from "../src/boot/onboarding/OnboardingWizard";
import {
  errorCls,
  eyebrowCls,
  factCls,
  glassFit,
  quietCls,
  voiceCls,
  type WizardLeaving,
} from "../src/boot/onboarding/wizard-ui";
import { followQuitState } from "../src/boot/switch";
import { FIXTURE_IMPORTED, fixtureVaultDoor } from "../src/design-system/storage-setup-fixtures";
import { cardsStore } from "../src/frame/cards/cards-store";
import { type FieldHost, type FieldUserProfile, type FieldUserRoster, setHost } from "../src/host";
import { observeFrames } from "./wizard-frame-fixture";

// UA-3w — the Setup Assistant (spec §6). The cases that matter are the ones
// where the wizard must NOT behave like a form: it is entered from durable
// facts rather than remembered position (W6), it never blocks on validation
// (W2), every skip states where the question went (W3), and its answers end in
// a durable write that is the only thing allowed to release the boot (W5).
// AO-1 (track AO, AO-D2): pane 3 is retired, and Setting up is the end of
// every path — the write, the desk opening beneath the glass in the boot
// machine's own words, then the welcome and the hand-over.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Item 82 — no act() outlives its row. React keeps one act scope for the whole
 * module (`actScopeDepth`), and an act still pending when its row timed out held
 * it open: every act after it nested inside, flushed nothing, and the rows behind
 * read an empty DOM, so one slow row was 40 reds (item 81's verify at
 * `6e0da9902`, 2026-10-27). Each row runs in a scope of its own instead: vitest
 * aborts the row's signal at its timeout, which ends the act the row was in; a
 * row that is over starts no other; and afterEach lets the row's acts close
 * before the next row mounts. */
interface Row {
  signal: AbortSignal;
  /** Rejects with the row's own timeout once vitest aborts its signal. */
  ended: Promise<never>;
}
const row = new AsyncLocalStorage<Row>();
const rowActs: Promise<void>[] = [];

function inRow(body: () => void | Promise<void>) {
  return ({ signal }: { signal: AbortSignal }): void | Promise<void> => {
    const ended = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    ended.catch(() => undefined); // a row that times out between acts races nothing
    return row.run({ signal, ended }, body);
  };
}

function it(name: string, body: () => void | Promise<void>, timeout?: number): void {
  vitestIt(name, inRow(body), timeout);
}
/** A row that must fail: item 82's own proof times one out on purpose. */
it.fails = (name: string, body: () => void | Promise<void>, timeout?: number): void => {
  vitestIt.fails(name, inRow(body), timeout);
};

function act(callback: () => void | Promise<void>): Promise<void> {
  const current = row.getStore();
  current?.signal.throwIfAborted();
  return reactAct(() => {
    const result = callback();
    if (current === undefined || !(result instanceof Promise)) return result;
    const open = Promise.race([result, current.ended]);
    rowActs.push(open);
    return open;
  });
}

/** DESIGN.md §6, the hand-over: the welcome's beat before the glass leaves (1.6s since FG-5). */
const WELCOME_BEAT_MS = 1_600;
/** DESIGN.md §8 (AO-D4): how long past the desk Setting up waits for History's
 * first pass before it offers Start now. */
const START_NOW_AFTER_MS = 8_000;
const ENTRY_SETTLE_MS = 1_200;
const WIZARD_CSS = readFileSync(join(process.cwd(), "src/boot/onboarding/wizard-ui.css"), "utf8");
const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");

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

/** A user who has not been through setup — the only record that opens this. */
const FRESH: FieldUserProfile = {
  userId: "01J8ZQ7W9K3M5N7P9R1T3V5X7Z",
  fuid: 1,
  name: "james",
  resident: true,
  onboarded: false,
};

/** UA-D17 — the face the machine deals this user before pane 2 opens: the
 * contract's own deal, against nobody (the harness host has no roster door). */
const DEALT = dealFace(FRESH.userId, []);
const DEALT_FACE = { emoji: DEALT, frame: "sticker" } as const;

/** An unlinked desktop, as UA-P-0a's daemon reports one: `meshEnabled` is FALSE
 * because the mesh derives from the link, and the posture word is what says so.
 * UA-P-0g is where this pane stopped being a dead end for it. */
const NO_LINK = {
  link: null,
  meshEnabled: false,
  nodeState: null,
  authUrl: null,
  linkState: "offline",
  linkDetail: null,
};
const LINKED = {
  link: {
    login: "james@example.com",
    tailnet: "example.ts.net",
    linkedAt: "2026-08-05T09:00:00.000Z",
  },
  meshEnabled: true,
  nodeState: "running",
  authUrl: null,
  linkState: "linked",
  linkDetail: null,
};
/** A refusal on the wire, with the daemon's own sentence. */
const refused = (linkState: string, linkDetail: string): Record<string, unknown> => ({
  link: null,
  meshEnabled: false,
  nodeState: null,
  authUrl: null,
  linkState,
  linkDetail,
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("data-theme");
  window.localStorage.clear();
});
afterEach(async () => {
  await Promise.allSettled(rowActs.splice(0));
  if (root !== null) act(() => root?.unmount());
  root = null;
  mounted = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function host(
  usersUpdate: NonNullable<FieldHost["usersUpdate"]> | null,
  extra: Partial<FieldHost> = {},
): void {
  setHost({
    logger: noopLogger,
    getConnection: async () => ({ port: 1, token: "test" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    ...(usersUpdate === null ? {} : { usersUpdate }),
    ...extra,
  });
}

/** A roster door whose one read lands only when the test says so. */
function lateRoster(): {
  usersList: () => Promise<FieldUserRoster>;
  land: (users: FieldUserProfile[]) => Promise<void>;
} {
  let resolve: (roster: FieldUserRoster) => void = () => undefined;
  const read = new Promise<FieldUserRoster>((settle) => {
    resolve = settle;
  });
  return {
    usersList: () => read,
    land: async (users) => {
      await act(async () => {
        resolve({ attachedUserId: FRESH.userId, users });
        await Promise.resolve();
        await Promise.resolve();
      });
    },
  };
}

/** The machine's first user, set up — who a second user's chooser offers. */
const OWNER: FieldUserProfile = {
  userId: "01K0000000000000000000000A",
  fuid: 1,
  name: "James",
  face: { emoji: "🦊" },
  resident: true,
  onboarded: true,
};
/** The second user this window is setting up. */
const SECOND: FieldUserProfile = { ...FRESH, fuid: 2, setupVariant: "second-user" };

/** A chooser tile, found by what it does. */
const tile = (label: string): HTMLButtonElement | null =>
  container?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null;

/** Let a roster read land. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Another user on the machine, already wearing `emoji`. */
const wearing = (emoji: string): FieldUserProfile => ({
  userId: "01K0000000000000000000000B",
  fuid: 2,
  name: "Work",
  face: { emoji },
  resident: true,
  onboarded: true,
});

/** AO-2/AO-3/AO-5 — the ledger of someone who answered the agent chapter
 * before they quit: a record that resumes past the name lands where it did
 * before the chapter. */
const CHAPTER_ANSWERED = {
  format: 1,
  steps: {
    storage: { state: "answered", at: "2026-10-27T05:41:15.000Z" },
    agents: { state: "answered", at: "2026-10-27T05:41:20.000Z" },
    profiles: { state: "answered", at: "2026-10-27T05:41:25.000Z" },
    history: { state: "answered", at: "2026-10-27T05:41:30.000Z" },
  },
  hidden: false,
};

/** VS — the ledger of someone who answered Storage and nothing of the agent chapter yet. */
const STORAGE_ANSWERED = {
  format: 1,
  steps: { storage: { state: "answered", at: "2026-10-27T05:41:15.000Z" } },
  hidden: false,
};

/** AO-5 — an install as `agents.installs` answers it, for a catalog row. */
const installOf = (provider: string, version: string): Record<string, unknown> => ({
  provider,
  executable: `/usr/local/bin/${provider}`,
  realPath: `/usr/local/bin/${provider}`,
  version,
  method: "native-installer",
  autoUpdate: "enabled",
  active: true,
});
/** The catalog's supported agents — derived from the table, so no agent is
 * named here. */
const SUPPORTED = AGENT_CATALOG.filter((row) => row.status === "supported");

/** The product half. `link: undefined` makes `user.link.subscribe` REJECT,
 * which is what a daemon without the UA-3 method actually does. */
/** AO-4b — the daemon's next History status, pushed to whoever subscribed. */
let pushIndex: ((payload: unknown) => void) | null = null;

function client(
  options: {
    link?: unknown;
    preferences?: Record<string, unknown>;
    ledger?: unknown;
    /** History's status as `index.status.subscribe` answers it (absent: refused) */
    index?: unknown;
    /** AO-5 — what `agents.installs` answers, with the catalog beside it
     * (absent: the harness answers neither, and the Agents pane keeps looking) */
    installs?: readonly unknown[];
  } = {},
): FielddClient {
  const preferences = options.preferences ?? {
    showTray: true,
    backgroundShell: true,
    syncPosture: "automatic",
  };
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async (method: string, _params: unknown, frame: (p: unknown) => void) => {
      if (method === "index.status.subscribe" && options.index !== undefined) {
        pushIndex = frame;
        return { subId: "index-status", snapshot: options.index, unsubscribe: () => undefined };
      }
      if (method === "storage.appPreferences.subscribe") {
        return { subId: "app-preferences", snapshot: preferences, unsubscribe: () => undefined };
      }
      if (method === "user.link.subscribe") {
        if (options.link === undefined) throw new Error("method not found: user.link.subscribe");
        return { subId: "user-link", snapshot: options.link, unsubscribe: () => undefined };
      }
      // TS-2 — the Connect pane's arrival reads the account's devices
      if (method === "device.subscribe") {
        return { subId: "devices", snapshot: [], unsubscribe: () => undefined };
      }
      if (method === "setup.subscribe") {
        return {
          subId: "setup",
          snapshot: options.ledger ?? CHAPTER_ANSWERED,
          unsubscribe: () => undefined,
        };
      }
      throw new Error(`unexpected subscription: ${method}`);
    }),
    request: vi.fn(async (method: string) => {
      if (options.installs !== undefined && method === "agent.catalog") {
        return { catalog: AGENT_CATALOG };
      }
      if (options.installs !== undefined && method === "agents.installs") {
        return { installs: options.installs };
      }
      return { ok: true };
    }),
  } as unknown as FielddClient;
}

function onboarding(profile: Partial<FieldUserProfile> = {}): BootOnboarding {
  return { profile: { ...FRESH, ...profile } };
}

/** The boot machine's view, as the wizard is handed it. */
function bootAt(phase: BootView["phase"], patch: Partial<BootView> = {}): BootView {
  return { phase, unavailable: null, stage: "", progress: null, degradedReveal: false, ...patch };
}

interface MountProps {
  fieldd: FielddClient;
  onboarding: BootOnboarding;
  onComplete: (profile?: FieldUserProfile) => void;
  onReveal?: () => void;
  onRetry?: () => void;
  boot?: BootView;
  /** how far the boot has stepped the hand-over (FG-5) */
  leaving?: WizardLeaving | null;
}
let mounted: (MountProps & { boot: BootView }) | null = null;

function render(): void {
  if (mounted === null) return;
  root?.render(
    createElement(OnboardingWizard, {
      client: mounted.fieldd,
      onboarding: mounted.onboarding,
      boot: mounted.boot,
      leaving: mounted.leaving ?? null,
      onComplete: mounted.onComplete,
      onReveal: mounted.onReveal ?? (() => undefined),
      onRetry: mounted.onRetry ?? (() => undefined),
    }),
  );
}

async function mount(props: MountProps): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = { ...props, boot: props.boot ?? bootAt("onboarding") };
  await act(async () => render());
  // The entry pane may wait on the link snapshot (bounded) before it decides.
  await act(async () => {
    vi.advanceTimersByTime(ENTRY_SETTLE_MS);
  });
}

/** The boot machine moves on beneath the glass: the wizard is handed its view. */
async function boot(view: BootView): Promise<void> {
  if (mounted === null) throw new Error("nothing is mounted");
  mounted = { ...mounted, boot: view };
  await act(async () => render());
}

/** The boot steps the hand-over (FG-5): the wizard is told how far its glass has left. */
async function leave(leaving: WizardLeaving): Promise<void> {
  if (mounted === null) throw new Error("nothing is mounted");
  mounted = { ...mounted, leaving };
  await act(async () => render());
}

/** The visible title: a pane's, or the welcome's title card. A load says its
 * words as a hold's line instead (`holdLine`). */
const title = (): string => container?.querySelector("h1")?.textContent ?? "";

/** A hold's words standing (FG-L5; FG-4b): its line and the sub under it, never
 * the words leaving, which happy-dom keeps, running no CSS animations. */
const standingWords = (): Element | null =>
  container?.querySelector('.vf-wizard-status-words:not([data-state="out"])') ?? null;
const holdLine = (): string =>
  standingWords()?.querySelector(".vf-wizard-status-line")?.textContent ?? "";
const holdSub = (): string =>
  standingWords()?.querySelector(".vf-wizard-status-sub")?.textContent ?? "";

const text = (): string => container?.textContent ?? "";

/** The band's steps as `step:state` (FG-D22 A): done, now or next. */
const band = (): string[] =>
  Array.from(container?.querySelectorAll(".vf-wizard-steps li") ?? []).map(
    (step) => `${step.getAttribute("data-step")}:${step.getAttribute("data-state")}`,
  );

function button(label: string): HTMLButtonElement {
  const found = Array.from(container?.querySelectorAll("button") ?? []).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (found === undefined) throw new Error(`no button labelled "${label}" in: ${text()}`);
  return found;
}

async function click(label: string): Promise<void> {
  await act(async () => {
    button(label).click();
  });
}

/** A lazy pane's code arrives INSIDE act, so React retries the suspended pane in
 * the test's own scope rather than on its scheduler; turns until `done` holds,
 * bounded, so a loaded host waits longer and a wrong pane still fails. */
async function arrive(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 20 && !done(); turn += 1) {
    await act(async () => {
      await vi.dynamicImportSettled();
      // A row that timed out while the code arrived goes no further: the clock
      // these turns would advance is the next row's (item 82).
      row.getStore()?.signal.throwIfAborted();
      vi.advanceTimersByTime(10);
      for (let hop = 0; hop < 8; hop += 1) await Promise.resolve();
    });
  }
}

/** Agents' and History's looks are holds with no way out of their own (FG-L5;
 * VF-PM 2026-10-31 05:42Z): this harness's daemon answers neither, so each gives
 * up after 15s onto its pane, which claims nothing, and Continue moves on
 * recording nothing. A second at a time, the pane's code arriving inside act,
 * until `done` holds; bounded, so a wrong pane still fails. */
async function pastLook(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 40 && !done(); turn += 1) {
    await act(async () => {
      await vi.dynamicImportSettled();
      row.getStore()?.signal.throwIfAborted();
      await vi.advanceTimersByTimeAsync(1_000);
    });
  }
  expect(done()).toBe(true);
}

/** VS (2026-12-19) — Storage stands right after You. This harness's host has no vault doors, so the step shows This
 * Mac and Continue, live while its code arrives, and Continue records it (DESIGN.md §8 "The Setup Assistant's Storage
 * step"). */
async function pastStorage(): Promise<void> {
  expect(title()).toBe("Your data, in one local vault.");
  await click("Continue");
  expect(title()).not.toBe("Your data, in one local vault.");
}

/** AO-5 — Profiles has nothing to explain from this harness (its daemon has no
 * profiles feed), so once its code arrives it moves on by itself (AO-L2). */
async function pastProfiles(): Promise<void> {
  await arrive(() => title() !== "Your accounts, side by side.");
  expect(title()).not.toBe("Your accounts, side by side.");
}

async function tick(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

describe("Setup Assistant", () => {
  it("walks a fresh install: name and face, a named skip, then Setting up over the desk it opens, the welcome and the hand-over", async () => {
    const updates: unknown[] = [];
    const usersUpdate = vi.fn(async (params: Record<string, unknown>) => {
      updates.push(params);
      return { ...FRESH, ...params } as FieldUserProfile;
    });
    host(usersUpdate);
    const onComplete = vi.fn();
    const onReveal = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete,
      onReveal,
    });

    // 1 — Welcome. One decision, and it is not a question (W1).
    expect(text()).toContain("Welcome.");
    expect(text()).toContain("Your agents, sessions, and projects. Together in one field.");
    await click("Get started");

    // 2 — the mandatory core: a name, PRE-FILLED (W2).
    const name = container?.querySelector<HTMLInputElement>('input[aria-label="Your name"]');
    expect(name?.value).toBe("james");
    // The face was dealt before the pane opened (UA-D17): it is already on
    // screen, so Continue always writes one — which is what makes `face` a
    // trustworthy "pane 2 happened" fact for W6.
    expect(container?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      `james, ${DEALT}`,
    );
    // The picker is already open beside the name — the whole pane fits its
    // shell, so there is nothing to open and nothing to scroll to.
    const deck = container?.querySelectorAll<HTMLInputElement>(
      '[role="radiogroup"][aria-label="Face"] input',
    );
    expect(deck?.length).toBeGreaterThan(40);
    expect(
      container?.querySelector<HTMLInputElement>(`input[aria-label="${DEALT}"]`)?.checked,
    ).toBe(true);
    const other = DEALT === "🐧" ? "🦉" : "🐧";

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(name, "James");
      name?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container?.querySelector<HTMLInputElement>(`input[aria-label="${other}"]`)?.click();
    });
    await click("Continue");
    expect(updates).toEqual([{ name: "James", face: { emoji: other, frame: "sticker" } }]);

    // 3 — where your data lives (VS): the step, Continue on This Mac.
    await pastStorage();

    // 4 — the agent chapter (AO-5): Agents opens on the inventory. A load is a
    // hold (FG-L5): the logo and the look's own line, with no way out of its
    // own. This harness's daemon has none to give, so after 15s the look gives
    // up onto the pane, which claims nothing, and Continue moves on without
    // recording anything.
    expect(holdLine()).toBe("Looking on this Mac…");
    expect(container?.querySelector(".vf-wizard-hold button")).toBeNull();
    await pastLook(() => title() === "Your agents.");
    expect(text()).toContain("VibeField couldn't read the agents on this Mac.");
    await click("Continue");
    await pastProfiles();

    // History (AO-3) asks whose past comes in; with no census to give, its
    // look holds too, then gives up onto the pane, and Continue moves on.
    expect(holdLine()).toBe("Looking for past sessions…");
    await pastLook(() => text().includes("Bring in your past sessions."));
    expect(text()).not.toContain("Your field is already running"); // pane 3 retired (AO-D2)
    await click("Continue");

    // 5 — Connect. Skippable, and the skip says where the question went (W3).
    expect(text()).toContain("Your field, on every device.");
    expect(text()).toContain("Set up later — Settings → Devices");
    await click("Not now");

    // 6 — Setting up: the answers are written first, and only a landed write
    // releases the boot (W5) — the document opens beneath the glass.
    expect(updates).toEqual([
      { name: "James", face: { emoji: other, frame: "sticker" } },
      { onboarded: true },
    ]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ onboarded: true }));
    // Setting up is one line under the logo (FG-D21 B), the desk's while it opens.
    expect(container?.querySelector('.vf-wizard-hold[data-face="setting-up:line"]')).not.toBeNull();
    expect(holdLine()).toBe("Opening your field…");
    // W4 — the line is the boot machine's own, with nothing under it: the steps' words go to the log
    // (item 281). Never a bar of its own; the band's segment fills with the boot's own progress (FG-4b).
    await boot(bootAt("warming", { stage: "drawing the board", progress: 0.6 }));
    expect(holdLine()).toBe("Opening your field…");
    expect(holdSub()).toBe("");
    expect(container?.querySelector('[role="progressbar"]')).toBeNull();
    const segment = container?.querySelector<HTMLElement>(
      '.vf-wizard-steps li[data-step="setting-up"]',
    );
    expect(segment?.getAttribute("data-progress")).toBe("true");
    expect(segment?.style.getPropertyValue("--vf-wizard-progress")).toBe("0.6");
    expect(text()).not.toContain("Welcome to your field");

    // 6 — the desk is warm and stable behind the glass: the line becomes the
    // welcome in place, in ink, with where Settings went said once under it
    // (DESIGN.md §8)...
    await boot(bootAt("handing-over"));
    expect(holdLine()).toBe("Welcome to your field, James.");
    expect(standingWords()?.getAttribute("data-ink")).toBe("true");
    expect(holdSub()).toContain("Open Settings from your face in the bottom-left corner, or press");
    // ...and holds it one beat before the glass hands the window over (W5).
    await tick(WELCOME_BEAT_MS - 1);
    expect(onReveal).not.toHaveBeenCalled();
    await tick(1);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    // 30s: the file's first row pays its cold import, each lazy pane's code arriving
    // inside act on the way through: 1029–1347 ms alone (×5, 2026-10-27), 5022 ms under
    // item 81's verify at load 185 (item 82) — the 5s default flakes.
  }, 30_000);

  it("re-deals the proposal against the roster when it lands, if nobody picked", async () => {
    const roster = lateRoster();
    host(
      vi.fn(
        async (params: Record<string, unknown>) => ({ ...FRESH, ...params }) as FieldUserProfile,
      ),
      { usersList: roster.usersList },
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    await click("Get started");
    // Somebody else already wears the face dealt against nobody.
    const users = [FRESH, wearing(DEALT)];
    await roster.land(users);
    const redealt = effectiveFaces(users).get(FRESH.userId)?.face.emoji;
    expect(redealt).not.toBe(DEALT);
    expect(container?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      `james, ${redealt}`,
    );
  });

  it("keeps a face picked before the roster lands — a late read never re-deals a choice", async () => {
    const roster = lateRoster();
    host(
      vi.fn(
        async (params: Record<string, unknown>) => ({ ...FRESH, ...params }) as FieldUserProfile,
      ),
      { usersList: roster.usersList },
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    await click("Get started");
    const picked = DEALT === "🐧" ? "🦉" : "🐧";
    await act(async () => {
      container?.querySelector<HTMLInputElement>(`input[aria-label="${picked}"]`)?.click();
    });
    // The roster arrives after the pick, holding someone who wears the deal.
    await roster.land([FRESH, wearing(DEALT)]);
    expect(
      container?.querySelector<HTMLInputElement>(`input[aria-label="${picked}"]`)?.checked,
    ).toBe(true);
    expect(container?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      `james, ${picked}`,
    );
  });

  it("asks a migrated field two things, not five", async () => {
    const usersUpdate = vi.fn(
      async (params: Record<string, unknown>) =>
        ({
          ...FRESH,
          setupVariant: "migrated",
          ...params,
        }) as FieldUserProfile,
    );
    host(usersUpdate);
    const onComplete = vi.fn();
    const onReveal = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ setupVariant: "migrated" }),
      onComplete,
      onReveal,
    });

    expect(text()).toContain("Welcome back.");
    await click("Continue"); // → the name pane
    expect(container?.querySelector('input[aria-label="Your name"]')).not.toBeNull();
    await click("Continue"); // → straight to Setting up; no connect

    expect(text()).not.toContain("Your field, on every device.");
    expect(onComplete).toHaveBeenCalledTimes(1);
    await boot(bootAt("handing-over"));
    expect(holdLine()).toBe("Welcome to your field, james.");
    await tick(WELCOME_BEAT_MS);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it("opens a second user at the name pane and ends without a greeting", async () => {
    const updates: unknown[] = [];
    // The variant rides the record's passthrough, so the answer to a write
    // carries it back — exactly as a real supervisor's whole-record answer does.
    const usersUpdate = vi.fn(async (params: Record<string, unknown>) => {
      updates.push(params);
      return { ...FRESH, setupVariant: "second-user", ...params } as FieldUserProfile;
    });
    host(usersUpdate);
    const onComplete = vi.fn();
    const onReveal = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ setupVariant: "second-user" }),
      onComplete,
      onReveal,
    });

    // §6.2 — the name, then the rest. There is no Welcome: the field is already
    // set up and only this person is new.
    expect(text()).not.toContain("Your agents, sessions, and projects. Together in one field.");
    expect(text()).not.toContain("Welcome back.");
    expect(container?.querySelector('input[aria-label="Your name"]')).not.toBeNull();
    // the band stands on You: on the glass it names the step, where "New user" was the pane's eyebrow (FG-L7)
    expect(band()).toContain("you:now");
    // No roster door on this host, so no chooser to go back to — and nothing
    // offers to.
    expect(
      Array.from(container?.querySelectorAll("button") ?? []).some(
        (candidate) => candidate.textContent?.trim() === "Back",
      ),
    ).toBe(false);

    await click("Continue"); // the name → Storage: a second person's vault is their own
    await pastStorage(); // → Agents (each person's own chapter), which looks first
    expect(holdLine()).toBe("Looking on this Mac…");
    await pastLook(() => title() === "Your agents.");
    await click("Continue"); // → Profiles, which moves on here, → History
    await pastProfiles();
    await pastLook(() => text().includes("Bring in your past sessions."));
    await click("Continue"); // → Connect
    expect(text()).toContain("Your field, on every device.");

    await click("Not now");
    // The write goes out at once, as for anyone...
    expect(updates).toEqual([{ name: "james", face: DEALT_FACE }, { onboarded: true }]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    // ...and with the desk ready there is no welcome beat: the greeting a first
    // run gets is never shown to the second user, and the glass hands over.
    await boot(bootAt("handing-over"));
    expect(text()).not.toContain("Welcome to your field");
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it("takes a second user's Back to the users chooser, and Continue setup back again", async () => {
    const usersSwitch = vi.fn(async () => OWNER);
    host(
      vi.fn(
        async (params: Record<string, unknown>) => ({ ...SECOND, ...params }) as FieldUserProfile,
      ),
      {
        usersList: async () => ({ attachedUserId: SECOND.userId, users: [OWNER, SECOND] }),
        usersSwitch,
      },
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ fuid: 2, setupVariant: "second-user" }),
      onComplete: vi.fn(),
    });
    // the band stands on You: on the glass it names the step, where "New user" was the pane's eyebrow (FG-L7)
    expect(band()).toContain("you:now");

    // The user being set up already exists, so Back means: choose who to enter.
    await click("Back");
    await settle();
    expect(text()).toContain("Choose a user");
    expect(tile("Open James's field")).not.toBeNull();
    expect(tile("Continue setting up james")?.textContent).toContain("Setting up");

    await click("Continue setup");
    expect(container?.querySelector('input[aria-label="Your name"]')).not.toBeNull();

    // Choosing another user switches this window to them — the reload is the
    // feedback, so the tile says so and everything else waits.
    await click("Back");
    await settle();
    await act(async () => {
      tile("Open James's field")?.click();
      await Promise.resolve();
    });
    expect(usersSwitch).toHaveBeenCalledWith({ userId: OWNER.userId });
    expect(tile("Open James's field")?.textContent).toContain("Opening…");
    expect(tile("Continue setting up james")?.disabled).toBe(true);
  });

  it("says a refused switch on the chooser, in main's words, and gives the tiles back", async () => {
    host(
      vi.fn(async () => SECOND),
      {
        usersList: async () => ({ attachedUserId: SECOND.userId, users: [OWNER, SECOND] }),
        usersSwitch: vi.fn(async () => {
          throw new Error("a user switch is already in flight");
        }),
      },
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ fuid: 2, setupVariant: "second-user" }),
      onComplete: vi.fn(),
    });
    await click("Back");
    await settle();
    await act(async () => {
      tile("Open James's field")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't open James's field — a user switch is already in flight.",
    );
    expect(tile("Open James's field")?.disabled).toBe(false);
  });

  // Item 315 (James, 2026-11-10: "2. C" at 21:32Z) — once VibeField's quit has gone ahead, a tile pressed on the
  // chooser does nothing and says nothing: main is never asked, no alert is drawn, and the tiles stay as they were.
  it("ignores a tile pressed on the chooser while VibeField quits: main is not asked, nothing is said", async () => {
    const usersSwitch = vi.fn(async (): Promise<FieldUserProfile> => {
      throw new Error("VibeField is quitting");
    });
    host(
      vi.fn(async () => SECOND),
      {
        usersList: async () => ({ attachedUserId: SECOND.userId, users: [OWNER, SECOND] }),
        usersSwitch,
      },
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ fuid: 2, setupVariant: "second-user" }),
      onComplete: vi.fn(),
    });
    await click("Back");
    await settle();
    followQuitState({ quitting: true });
    try {
      await act(async () => {
        tile("Open James's field")?.click();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(usersSwitch).not.toHaveBeenCalled();
      expect(container?.querySelector('[role="alert"]')).toBeNull();
      expect(tile("Open James's field")?.disabled).toBe(false);
    } finally {
      followQuitState({});
    }
  });

  it("resumes a second user from users.json the same way as any other (W6)", async () => {
    const updates: unknown[] = [];
    host(
      vi.fn(async (params: Record<string, unknown>) => {
        updates.push(params);
        return {
          ...FRESH,
          face: { emoji: "🐙" },
          setupVariant: "second-user",
          ...params,
        } as FieldUserProfile;
      }),
    );
    const onComplete = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ face: { emoji: "🐙" }, setupVariant: "second-user" }),
      onComplete,
    });

    // A face on the record means pane 2 completed (UA-D17) — the derivation does
    // not care which variant asked it.
    expect(text()).toContain("Your field, on every device.");
    expect(container?.querySelector('input[aria-label="Your name"]')).toBeNull();

    await click("Not now");
    expect(updates).toEqual([{ onboarded: true }]);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("never claims a second user is set up on a flag write it could not land", async () => {
    let failFlag = true;
    host(
      vi.fn(async (params: Record<string, unknown>) => {
        if (params.onboarded === true && failFlag) throw new Error("users.json is locked");
        return {
          ...FRESH,
          color: "accent-2",
          setupVariant: "second-user",
          ...params,
        } as FieldUserProfile;
      }),
    );
    const onComplete = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2", setupVariant: "second-user" }),
      onComplete,
    });

    await click("Not now");
    // The variant drops the greeting, never the honesty that goes with it.
    expect(onComplete).not.toHaveBeenCalled();
    expect(text()).toContain("Your setup couldn't be saved");
    expect(text()).toContain("you'll see setup again next time");

    failFlag = false;
    await click("Try again");
    await tick(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("resumes at the first unanswered pane after a quit — from users.json, not memory", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    // A pre-v0.3 record's accent means pane 2 was answered before faces
    // existed, and no link means pane 4 is the first thing still unanswered.
    expect(text()).toContain("Your field, on every device.");
    expect(text()).not.toContain("Your agents, sessions, and projects. Together in one field.");
    expect(container?.querySelector('input[aria-label="Your name"]')).toBeNull();
  });

  it("resumes at Storage when the ledger holds no answer for it, before Agents (W6, VS)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: NO_LINK, ledger: { format: 1, steps: {}, hidden: false } });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    // the name was answered (a legacy accent says so); Storage was not. Entered here, the step holds on the read
    // before the first pane while its code arrives, then stands (no vault doors in this harness)
    await arrive(() => title() === "Your data, in one local vault.");
    expect(title()).toBe("Your data, in one local vault.");
    // nothing earlier to go back to
    expect(text()).not.toContain("Back");
    await click("Continue");
    expect(fieldd.request).toHaveBeenCalledWith("setup.answer", {
      step: "storage",
      state: "answered",
    });
    expect(holdLine()).toBe("Looking on this Mac…");
  });

  it("made again after an import, reads how it ended, records it and goes on from the next step (W6, VS)", async () => {
    // main replaces the window when the services restart: the wizard that reads the import is a new one
    host(
      vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile),
      { vaultMaintenance: fixtureVaultDoor({ statuses: [FIXTURE_IMPORTED] }).door },
    );
    const fieldd = client({ link: NO_LINK, ledger: { format: 1, steps: {}, hidden: false } });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    await arrive(() => holdLine() === "Looking on this Mac…");
    // Storage is not shown again: the read before the first pane carried into Agents' look
    expect(holdLine()).toBe("Looking on this Mac…");
    expect(fieldd.request).toHaveBeenCalledWith("setup.answer", {
      step: "storage",
      state: "answered",
      imported: true,
    });
    expect(band().slice(0, 3)).toEqual(["you:done", "storage:done", "agents:now"]);
    // and nothing behind Agents to go back to
    await pastLook(() => title() === "Your agents.");
    expect(text()).not.toContain("Back");
  });

  it("begins at Storage for an import main keeps, though the ledger has Storage answered, and writes its mark (W6, VS)", async () => {
    // Storage was answered on This Mac, then Back to it, and a vault brought in from there: the window made again
    // finds the ledger's row already written, and main's outcome kept
    const vault = fixtureVaultDoor({ statuses: [FIXTURE_IMPORTED] });
    host(
      vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile),
      {
        vaultMaintenance: vault.door,
      },
    );
    const fieldd = client({ link: NO_LINK, ledger: STORAGE_ANSWERED });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    await arrive(() => holdLine() === "Looking on this Mac…");
    expect(fieldd.request).toHaveBeenCalledWith("setup.answer", {
      step: "storage",
      state: "answered",
      imported: true,
    });
    expect(vault.asked).toContain("dismiss");
    await pastLook(() => title() === "Your agents.");
    expect(text()).not.toContain("Back");
  });

  it("begins where the ledger says when main keeps no move or import (W6, VS)", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "finished", action: "export", restarted: true }],
    });
    host(
      vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile),
      {
        vaultMaintenance: vault.door,
      },
    );
    const fieldd = client({ link: NO_LINK, ledger: STORAGE_ANSWERED });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    await arrive(() => holdLine() === "Looking on this Mac…");
    expect(fieldd.request).not.toHaveBeenCalledWith("setup.answer", expect.anything());
    expect(vault.asked).not.toContain("dismiss");
  });

  it("made again after a move that failed, shows the step with what went wrong (W6, VS)", async () => {
    host(
      vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile),
      {
        vaultMaintenance: fixtureVaultDoor({
          statuses: [{ state: "failed", action: "move", reason: "space" }],
        }).door,
      },
    );
    const fieldd = client({ link: NO_LINK, ledger: { format: 1, steps: {}, hidden: false } });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    await arrive(() => title() === "Your data, in one local vault.");
    // too little room says the room; a window made again cannot know which drive was asked for
    expect(text()).toContain(
      "There isn't room for your vault on that drive. It's still on This Mac.",
    );
    expect(fieldd.request).not.toHaveBeenCalledWith("setup.answer", expect.anything());
  });

  it("resumes at Agents when the ledger holds no answer for it, before History (W6, AO-5)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({ link: NO_LINK, ledger: STORAGE_ANSWERED }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });
    // the name was answered (a legacy accent says so); the chapter was not, and Agents looks first
    expect(holdLine()).toBe("Looking on this Mac…");
    expect(text()).not.toContain("Bring in your past sessions.");
    await pastLook(() => title() === "Your agents.");
    await click("Continue"); // nothing known from this harness's inventory
    await pastProfiles();
    await pastLook(() => text().includes("Bring in your past sessions."));
  });

  it("records Agents answered from the inventory and moves on to History (AO-5)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const first = SUPPORTED[0];
    if (first === undefined) throw new Error("the catalog has no supported agent");
    const fieldd = client({
      link: NO_LINK,
      ledger: STORAGE_ANSWERED,
      installs: [installOf(first.id, "2.1.270")],
    });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    // the pane's code arrives, then the inventory's answer
    await arrive(() => title() === "Your agents are ready.");
    expect(title()).toBe("Your agents are ready.");
    expect(text()).toContain(first.label);
    await click("Continue");
    expect(fieldd.request).toHaveBeenCalledWith("setup.answer", {
      step: "agents",
      state: "answered",
    });
    await pastProfiles();
    await pastLook(() => text().includes("Bring in your past sessions."));
  });

  it("resumes at History when the ledger holds no answer for it, before Connect (W6, AO-3)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({
        link: NO_LINK,
        ledger: {
          format: 1,
          steps: {
            ...STORAGE_ANSWERED.steps,
            agents: { state: "answered", at: "2026-10-27T05:41:20.000Z" },
            profiles: { state: "answered", at: "2026-10-27T05:41:25.000Z" },
          },
          hidden: false,
        },
      }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });
    // the name was answered (a legacy accent says so); History was not, and it looks first
    expect(holdLine()).toBe("Looking for past sessions…");
    await pastLook(() => text().includes("Bring in your past sessions."));
    expect(text()).not.toContain("Your field, on every device.");
    await click("Continue"); // nothing to ask from this harness's census
    expect(text()).toContain("Your field, on every device.");
  });

  it("does not re-ask a root that is already linked, and asks no sync question (TS-6, TS-D13)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({ link: LINKED }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    // straight to Setting up: the first new field after connecting asks it
    expect(container?.querySelector('.vf-wizard-hold[data-face="setting-up:line"]')).not.toBeNull();
    expect(text()).not.toContain("Your field, on every device.");
    expect(container?.querySelector('[role="radiogroup"][aria-label="Sync posture"]')).toBeNull();
  });

  // TS-2 — the Connect pane (DESIGN.md §8): the payoff asked once,
  // one click to the browser through the shared door, waiting that keeps its
  // exits, approval and the refusals in a person's words, other ways in.

  it("names the machine while it waits, keeps its four exits, and opens only when asked", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    await mount({
      fieldd: client({
        link: {
          ...NO_LINK,
          meshEnabled: true,
          nodeState: "NeedsLogin",
          linkState: "capturing",
          authUrl: "https://login.tailscale.com/a/abc",
          machineName: "truffle-vibefield-studio",
        },
      }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    expect(title()).toBe("Finish in your browser.");
    expect(text()).toContain("Tailscale will ask to connect truffle-vibefield-studio.");
    for (const exit of ["Open again", "Copy link", "Sign in on your phone", "Cancel"]) {
      expect(button(exit)).not.toBeUndefined();
    }
    // a capture this pane did not start opens nothing by itself (TS-D5)
    expect(opened).not.toHaveBeenCalled();
    await click("Open again");
    expect(opened).toHaveBeenCalledWith(
      "https://login.tailscale.com/a/abc",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("asks once with the payoff, and begins the link with exactly one begin", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: NO_LINK });
    await mount({
      fieldd,
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    expect(title()).toBe("Your field, on every device.");
    expect(text()).toContain("Private connections with Tailscale.");
    // ...and the sentence that was false since UA-P-0a is gone with its face.
    expect(text()).not.toContain("FIELD_NATIVE_MESH");

    await click("Continue with Tailscale");
    expect(fieldd.request).toHaveBeenCalledTimes(1);
    expect(fieldd.request).toHaveBeenCalledWith("user.link.begin", {});
  });

  it("is Not now on Esc, like the button", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    expect(title()).toBe("Your field, on every device.");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(title()).not.toBe("Your field, on every device.");
  });

  it("renders a refused begin on the pane instead of swallowing it", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: NO_LINK });
    (fieldd.request as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("link.json is present but unusable; move it aside to link again: /x/link.json"),
    );
    await mount({
      fieldd,
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    await click("Continue with Tailscale");

    expect(text()).toContain("move it aside to link again: /x/link.json");
    expect(container?.querySelector('[role="alert"]')).not.toBeNull();
    // A refusal is not a trap: the pane's other ways out are still there (W3).
    expect(button("Not now")).not.toBeUndefined();
    expect(button("Other ways to sign in")).not.toBeUndefined();
  });

  it("says each refused posture in a person's words, keeping the daemon's sentence", async () => {
    const cases = [
      {
        wire: refused(
          "login_unavailable",
          "the tailnet has no user for this node (a tagged node cannot link)",
        ),
        title: "That sign-in can't own this Mac.",
        act: true,
      },
      {
        wire: refused(
          "login_already_linked",
          'the local user "Work" is already linked to this tailscale account; unlink it first',
        ),
        title: "That account already has a field here.",
        act: true,
      },
      {
        wire: refused("link_corrupt", "link.json is present but unusable: /x/link.json"),
        title: "This Mac's link record is damaged.",
        act: false,
      },
    ];

    for (const shape of cases) {
      host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
      await mount({
        fieldd: client({ link: shape.wire }),
        onboarding: onboarding({ color: "accent-2" }),
        onComplete: vi.fn(),
      });

      expect(title()).toBe(shape.title);
      expect(text()).toContain(String(shape.wire.linkDetail));
      // The act is offered only where asking again is a real act: a corrupt
      // record refuses `begin` by construction until the file is moved aside.
      const offered = Array.from(container?.querySelectorAll("button") ?? []).some(
        (candidate) => candidate.textContent?.trim() === "Use another account",
      );
      expect(offered).toBe(shape.act);

      await act(async () => root?.unmount());
      root = null;
      container?.remove();
      container = null;
    }
  });

  it("starts over for another account: the refused identity is archived before the new sign-in", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({
      link: refused(
        "login_already_linked",
        'the local user "Work" is already linked to this tailscale account; unlink it first',
      ),
    });
    await mount({
      fieldd,
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    await click("Use another account");
    // the refused capture kept its keys: a plain begin would sign the same
    // account in again, so unlink archives them first
    expect(
      (fieldd.request as ReturnType<typeof vi.fn>).mock.calls.map(([method]) => method),
    ).toEqual(["user.link.unlink", "user.link.begin"]);
  });

  it("names the machine an admin approves, and lets the person carry on", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({
        link: {
          ...NO_LINK,
          meshEnabled: true,
          nodeState: "NeedsMachineAuth",
          linkState: "awaiting_approval",
          machineName: "truffle-vibefield-studio",
          adminUrl: "https://login.tailscale.com/admin/machines",
        },
      }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    expect(title()).toBe("Waiting for approval.");
    expect(text()).toContain("truffle-vibefield-studio");
    expect(button("Copy approval request")).not.toBeUndefined();
    await click("Tell me when it's approved");
    expect(title()).not.toBe("Waiting for approval.");
  });

  it("deals a copy from its button's box, under the glass (HN-5)", async () => {
    // DESIGN.md §8 "Make a card" (LC-22): a copy made under a sheet is dealt into the hand under
    // it, from the button pressed, and the button's "Copied" is its sign while the sheet stands
    const copied: string[] = [];
    host(
      vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile),
      {
        diagnostics: {
          copyText: async (words: string) => {
            copied.push(words);
          },
        } as unknown as NonNullable<FieldHost["diagnostics"]>,
      },
    );
    const admin = "https://login.tailscale.com/admin/machines";
    await mount({
      fieldd: client({
        link: {
          ...NO_LINK,
          meshEnabled: true,
          nodeState: "NeedsMachineAuth",
          linkState: "awaiting_approval",
          machineName: "truffle-vibefield-studio",
          adminUrl: admin,
        },
      }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    const copy = button("Copy approval request");
    const box = { left: 420, top: 560, width: 220, height: 32 };
    vi.spyOn(copy, "getBoundingClientRect").mockReturnValue(box as DOMRect);
    await act(async () => {
      copy.click();
      for (let hop = 0; hop < 30; hop += 1) await Promise.resolve();
    });
    expect(copied).toEqual([
      `Please approve truffle-vibefield-studio in the Tailscale admin console: ${admin}`,
    ]);
    const card = cardsStore.snapshot().cards.at(-1);
    expect(card).toMatchObject({
      faces: [{ type: "text", text: copied[0] }],
      origin: { place: "Setup Assistant", how: "copy" },
    });
    expect(cardsStore.snapshot().arriving.get(card?.id ?? "")).toEqual(box);
    expect(button("Copied")).not.toBeUndefined();
    if (card !== undefined) cardsStore.remove(card.id);
  });

  it("says what capture is waiting on before the node offers an address", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({
        link: { ...NO_LINK, meshEnabled: true, nodeState: "Starting", linkState: "capturing" },
      }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });

    // a load is a hold (FG-L5): Tailscale opening, its one line under the logo
    expect(holdLine()).toBe("Opening Tailscale…");
    expect(title()).toBe("");
    // Capture is already running — offering to start it again would be a lie.
    expect(
      Array.from(container?.querySelectorAll("button") ?? []).some(
        (candidate) => candidate.textContent?.trim() === "Continue with Tailscale",
      ),
    ).toBe(false);
    // its way out, Cancel, stands under the line once the opening has run 6s (FG-O7 (a))
    expect(button("Cancel").closest(".vf-wizard-hold-out")?.getAttribute("data-late")).toBe("true");
  });

  it("cancels Tailscale opening with Esc from the start, and says a slow one under its line (FG-O7 (a))", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({
      link: { ...NO_LINK, meshEnabled: true, nodeState: "Starting", linkState: "capturing" },
    });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    expect(holdLine()).toBe("Opening Tailscale…");
    expect(holdSub()).toBe("");
    // a slow opening (20s) says so under the line, where the pane said it in its voice
    await tick(20_000);
    expect(holdLine()).toBe("Opening Tailscale…");
    expect(holdSub()).toBe(
      "Still waiting for Tailscale. Check this Mac's internet connection; VibeField keeps trying.",
    );
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(fieldd.request).toHaveBeenCalledWith("user.link.cancel", {});
  });

  it("holds on the link's read with Continue under it after 6s: a read with no give-up of its own needs a way out (FG-4b)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: NO_LINK });
    const answered = fieldd.subscribe;
    // the link's read never answers
    fieldd.subscribe = vi.fn((method: string, ...rest: unknown[]) =>
      method === "user.link.subscribe"
        ? new Promise<never>(() => undefined)
        : (answered as (method: string, ...rest: unknown[]) => Promise<unknown>)(method, ...rest),
    ) as unknown as FielddClient["subscribe"];
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    expect(holdLine()).toBe("Asking this Mac about its link…");
    const out = button("Continue").closest(".vf-wizard-hold-out");
    expect(out?.getAttribute("data-late")).toBe("true");
    await click("Continue");
    expect(container?.querySelector('.vf-wizard-hold[data-face="setting-up:line"]')).not.toBeNull();
  });

  it("holds the pane and says why when the profile write is refused", async () => {
    host(vi.fn(async () => Promise.reject(new Error("users.json is locked"))));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    await click("Get started");
    await click("Continue"); // the write, which fails

    expect(text()).toContain("That did not save");
    expect(text()).toContain("users.json is locked");
    // Still on pane 2 — a refused write never counts as an answered question.
    expect(container?.querySelector('input[aria-label="Your name"]')).not.toBeNull();
    expect(text()).not.toContain("Welcome to your field");
  });

  it("never blocks Continue on an empty name — it keeps the one it came in with (W2)", async () => {
    const updates: unknown[] = [];
    host(
      vi.fn(async (params: Record<string, unknown>) => {
        updates.push(params);
        return { ...FRESH, ...params } as FieldUserProfile;
      }),
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    await click("Get started");
    const name = container?.querySelector<HTMLInputElement>('input[aria-label="Your name"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(name, "   ");
      name?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(button("Continue").disabled).toBe(false);
    await click("Continue");
    expect(updates).toEqual([{ name: "james", face: DEALT_FACE }]);
  });

  it("never claims to be finished on a flag write it could not land", async () => {
    let failFlag = true;
    const usersUpdate = vi.fn(async (params: Record<string, unknown>) => {
      if (params.onboarded === true && failFlag) throw new Error("users.json is locked");
      return { ...FRESH, color: "accent-2", ...params } as FieldUserProfile;
    });
    host(usersUpdate);
    const onComplete = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete,
    });

    await click("Not now"); // Connect → Setting up, whose first act is the write
    // The hold is NOT released: nothing durable says setup happened.
    expect(onComplete).not.toHaveBeenCalled();
    expect(text()).toContain("Your setup couldn't be saved");
    expect(text()).toContain("you'll see setup again next time");

    failFlag = false;
    await click("Try again");
    await tick(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("lets a stuck flag write out to the field anyway, saying what that costs", async () => {
    host(
      vi.fn(async (params: Record<string, unknown>) => {
        if (params.onboarded === true) throw new Error("users.json is locked");
        return { ...FRESH, color: "accent-2", ...params } as FieldUserProfile;
      }),
    );
    const onComplete = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete,
    });

    await click("Not now");
    await click("Continue anyway");
    // The boot proceeds — the wizard is a hold, never a trap — and the
    // unflipped record means it honestly asks again next launch.
    expect(onComplete).toHaveBeenCalledTimes(1);
    // Setting up carries on as for anyone: the desk opens beneath the glass, on its one line.
    expect(holdLine()).toBe("Opening your field…");
  });

  it("is operable from the keyboard alone: the field takes focus and Enter advances", async () => {
    host(
      vi.fn(
        async (params: Record<string, unknown>) => ({ ...FRESH, ...params }) as FieldUserProfile,
      ),
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    await click("Get started");
    const name = container?.querySelector<HTMLInputElement>('input[aria-label="Your name"]');
    expect(document.activeElement).toBe(name);

    // The primary action IS the form's submit, so Enter and the pointer take
    // the same path.
    const form = container?.querySelector("form");
    expect(button("Continue").type).toBe("submit");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    // → Storage, where your data lives (VS)
    expect(title()).toBe("Your data, in one local vault.");
  });

  it("respects reduced motion — the pane entrance has a fade fallback, no transitions survive", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    expect(WIZARD_CSS).toContain("prefers-reduced-motion: reduce");
    expect(WIZARD_CSS).toContain("vf-wizard-fade");
    // Every animated control carries the escape hatch too (M6).
    expect(button("Get started").className).toContain("motion-reduce:transition-none");
  });

  it("lays every pane into the one frame: its head at the top, its body under it, its actions on the foot over a kept later line, and the pane never scrolls (FG-L3)", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    await click("Get started");

    const pane = container?.querySelector(".vf-wizard-frame > form.vf-wizard-pane");
    expect(Array.from(pane?.children ?? [], (part) => part.className)).toEqual([
      "vf-wizard-pane-head",
      "vf-wizard-pane-body",
      "vf-wizard-pane-foot",
    ]);
    const foot = pane?.querySelector(".vf-wizard-pane-foot");
    expect(Array.from(foot?.children ?? [], (part) => part.className)).toEqual([
      "vf-wizard-navigation",
      "vf-wizard-later",
    ]);
    // a pane that names no later home still draws the line, so its room is kept and the actions never move
    expect(foot?.querySelector(".vf-wizard-later")?.textContent).toBe("");
    // the frame is the pane's whole room, and never a scroller; the head and the foot never give
    // way, so only the body yields room, and a list in it that can outgrow it scrolls within
    // itself (the Agents, History and Profiles panes' own rows hold that rule)
    const frame = WIZARD_CSS.match(/\n\.vf-wizard-frame \{([^}]*)\}/u)?.[1];
    expect(frame).toBeDefined();
    expect(frame).not.toMatch(/overflow|align-items|justify-content/u);
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-pane \{\s*position: absolute;\s*inset: 0;\s*display: flex;\s*flex-direction: column;/u,
    );
    expect(WIZARD_CSS).toMatch(/\n\.vf-wizard-pane-head \{[^}]*flex: none;[^}]*gap: 8px;/u);
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-pane-body \{[^}]*min-height: 0;[^}]*gap: 16px;\s*margin-top: 20px;/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-pane\[data-track="ts"\] \.vf-wizard-pane-body \{\s*gap: 18px;/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-pane-foot \{[^}]*flex: none;[^}]*margin-top: auto;\s*padding-top: 16px;/u,
    );
    expect(WIZARD_CSS).toMatch(/\n\.vf-wizard-later \{\s*min-height: 17px;/u);
    // the glass is never reflowed, so You keeps its one layout, its face in a slot of its own
    expect(WIZARD_CSS).not.toContain("@media (max-width");
    expect(pane?.querySelector(".vf-wizard-face > .vf-wizard-face-slot")).not.toBeNull();
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-face-slot \{\s*display: grid;\s*width: 112px;\s*height: 104px;\s*place-items: center;/u,
    );
  });

  it("draws no eyebrow on the glass, where the band names the step (FG-L7)", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    await click("Get started");

    expect(band()[0]).toBe("you:now");
    const head = container?.querySelector(".vf-wizard-pane-head");
    expect(Array.from(head?.children ?? [], (part) => part.tagName)).toEqual(["H1", "P"]);
  });

  it("fades the old pane out first and then the new one in, and nothing rises (FG-L3)", async () => {
    const animations: {
      target: HTMLElement;
      keyframes: Keyframe[];
      options: KeyframeAnimationOptions;
    }[] = [];
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value(this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        animations.push({ target: this, keyframes, options });
        return { finished };
      },
    });
    try {
      // the frame hears its swap by hand too: happy-dom can lose an observer to a collection
      const heard = observeFrames();
      host(vi.fn(async () => FRESH));
      await mount({
        fieldd: client({ link: NO_LINK }),
        onboarding: onboarding(),
        onComplete: vi.fn(),
      });
      // the welcome, a title card under the logo, arrives with the glass (FG-4b)
      const welcome = container?.querySelector(".vf-wizard-frame > form.vf-wizard-hold");
      expect(welcome?.getAttribute("data-face")).toBe("welcome");
      expect(animations).toHaveLength(1);
      // (happy-dom hands `animate` a form's own object, not the proxy a query returns: read its face)
      expect(animations[0]?.target.getAttribute("data-face")).toBe("welcome");
      expect(animations[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
      expect(animations[0]?.options).toMatchObject({ duration: 240, delay: 0, fill: "backwards" });
      expect(container?.querySelector(".vf-wizard-shell")?.getAttribute("data-logo")).toBe("shown");
      await click("Get started");
      heard.hear();

      expect(animations).toHaveLength(3);
      const [, leaving, entering] = animations;
      // the welcome leaves as a still copy laid over the frame, inert and hidden, fading out in 120ms
      expect(leaving?.target.classList.contains("vf-wizard-pane-leaving")).toBe(true);
      expect(leaving?.target.textContent).toBe(welcome?.textContent);
      expect(leaving?.target.hasAttribute("inert")).toBe(true);
      expect(leaving?.target.getAttribute("aria-hidden")).toBe("true");
      expect(leaving?.target.parentElement?.className).toBe("vf-wizard-frame");
      expect(leaving?.keyframes).toEqual([{ opacity: 1, easing: "ease" }, { opacity: 0 }]);
      expect(leaving?.options).toEqual({ duration: 120, fill: "forwards" });
      // its logo goes as it does, and You, mounted at once, waits under it for the logo's 280ms
      expect(container?.querySelector(".vf-wizard-shell")?.hasAttribute("data-logo")).toBe(false);
      expect(entering?.target.querySelector("h1")?.textContent).toBe(title());
      expect(entering?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
      expect(entering?.options).toMatchObject({
        duration: 240,
        delay: 280,
        easing: "ease",
        fill: "backwards",
      });
      // the copy goes once its fade ends
      await act(async () => finish());
      expect(container?.querySelectorAll(".vf-wizard-pane-leaving")).toHaveLength(0);
      // a pane's own changes never fade: typing redraws You, and nothing animates
      const name = container?.querySelector<HTMLInputElement>('input[aria-label="Your name"]');
      await act(async () => {
        if (name === null || name === undefined) return;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          name,
          "jam",
        );
        name.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(name?.value).toBe("jam");
      expect(animations).toHaveLength(3);
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
      vi.unstubAllGlobals();
    }

    // the frame plays the glass's fades, so its panes and holds carry no entrance of their own; the
    // sheet's pane rises in as it did, and under reduced motion fades in at 160ms
    expect(WIZARD_CSS).not.toMatch(/\n\.vf-wizard-pane \{[^}]*animation/u);
    expect(WIZARD_CSS).not.toMatch(/\n\.vf-wizard-hold \{[^}]*animation/u);
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell\[data-size="sheet"\] \.vf-wizard-pane \{[^}]*animation: vf-wizard-in 320ms var\(--vf-ease-island\) both;/u,
    );
    const reduced = WIZARD_CSS.slice(WIZARD_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.vf-wizard-shell\[data-size="sheet"\] \.vf-wizard-pane \{\s*animation: vf-wizard-fade 160ms ease both;/u,
    );
    // its keyframes stand outside the reduced-motion block, where a hold's line names them too
    expect(WIZARD_CSS.indexOf("@keyframes vf-wizard-fade")).toBeGreaterThan(-1);
    expect(WIZARD_CSS.indexOf("@keyframes vf-wizard-fade")).toBeLessThan(
      WIZARD_CSS.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
  });

  it("stands every pane in one glass on the field: 880 × 640, one frame, its material in layers (FG-L2, FG-L3)", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    const shell = container?.querySelector(".vf-wizard-shell");
    expect(shell?.getAttribute("data-ground")).toBe("field");
    expect(shell?.getAttribute("data-size")).toBe("glass");
    expect(
      shell?.querySelector('.vf-wizard-frame > form.vf-wizard-hold[data-face="welcome"]'),
    ).not.toBeNull();
    // the material in CSS's order, under everything the glass holds, then the logo over it (FG-4b)
    expect(Array.from(shell?.children ?? [], (child) => child.className).slice(0, 5)).toEqual([
      "vf-wizard-glass-shadow",
      "vf-wizard-glass-frost",
      "vf-wizard-glass-grain",
      "vf-wizard-glass-edge",
      "vf-wizard-logo",
    ]);
    expect(shell?.querySelector(".vf-wizard-logo")?.getAttribute("aria-hidden")).toBe("true");
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell \{[^}]*width: 880px;\s*height: 640px;\s*margin: -320px 0 0 -440px;\s*border-radius: var\(--vf-radius-island\);/,
    );
    expect(WIZARD_CSS).toMatch(
      /\.vf-wizard-frame \{[^}]*top: 96px;\s*right: 160px;\s*bottom: 40px;\s*left: 160px;/,
    );
    // §5's tier at full frost: the surface over the frost's blur and saturation, both tokens (FG-3b)
    expect(WIZARD_CSS).toContain("background: var(--vf-wizard-surface)");
    expect(WIZARD_CSS).toContain(
      "backdrop-filter: blur(calc(var(--vf-wizard-blur) * var(--vf-glass-frost)))",
    );
    expect(WIZARD_CSS).toContain(
      "saturate(calc(1 + (var(--vf-wizard-saturate) - 1) * var(--vf-glass-frost)))",
    );
    // on the field: the edge and its light, the field's own shadow, and the grain
    expect(WIZARD_CSS).toContain("box-shadow: var(--vf-shadow-wizard-field)");
    expect(WIZARD_CSS).toContain("inset 0 0 0 1px var(--vf-wizard-edge),");
    expect(WIZARD_CSS).toContain("inset 0 1px 0 var(--vf-wizard-edge-light)");
    expect(WIZARD_CSS).toContain("opacity: calc(var(--vf-wizard-grain) * var(--vf-glass-frost))");

    await click("Get started");
    expect(container?.querySelector(".vf-wizard-shell")).toBe(shell);
    expect(container?.querySelector("form.vf-wizard-pane")).not.toBeNull();
  });

  it("hands its one glass the boot's hand-over, step by step, taking no press from the first (FG-5)", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    const shell = container?.querySelector(".vf-wizard-shell");
    expect(shell?.hasAttribute("data-leaving")).toBe(false);
    expect(shell?.hasAttribute("inert")).toBe(false);

    await leave("words");
    expect(container?.querySelector(".vf-wizard-shell")).toBe(shell);
    expect(shell?.getAttribute("data-leaving")).toBe("words");
    expect(shell?.hasAttribute("inert")).toBe(true);
    await leave("clear");
    expect(container?.querySelector(".vf-wizard-shell")).toBe(shell);
    expect(shell?.getAttribute("data-leaving")).toBe("clear");
  });

  it("projects the glass's tokens from DESIGN.md §5: one frost, and on the field one shadow and one grain, for both themes", () => {
    const [day = "", night = ""] = TOKENS.split("\n.dark {");
    expect(day).toContain("--vf-wizard-blur: 32px;");
    expect(day).toContain("--vf-wizard-saturate: 1.12;");
    expect(day).toContain("--vf-wizard-edge: rgb(255 255 255 / 60%);");
    expect(day).toContain("--vf-wizard-edge-light: rgb(255 255 255 / 75%);");
    expect(day).toContain("--vf-wizard-grain: 0.03;");
    expect(day).toContain(
      "--vf-shadow-wizard-field: 0 40px 120px rgb(4 5 15 / 55%), 0 12px 32px rgb(4 5 15 / 28%);",
    );
    expect(night).toContain("--vf-wizard-edge: rgb(255 255 255 / 12%);");
    expect(night).toContain("--vf-wizard-edge-light: rgb(255 255 255 / 8%);");
    // the field is the dark in both themes, so its shadow and the grain never change; nor does the frost
    expect(night).not.toContain("--vf-shadow-wizard-field");
    expect(night).not.toContain("--vf-wizard-grain");
    expect(night).not.toContain("--vf-wizard-blur");
    expect(night).not.toContain("--vf-wizard-saturate");
  });

  it("reads its words at 4.5:1 over the field (FG-O2's judge; DESIGN.md §5, §8): the day's milk at 75%, the ramp stopped at t2 on the glass, the wizard's own inks on it", () => {
    const [day = "", night = ""] = TOKENS.split("\n.dark {");
    expect(day).toContain("--vf-wizard-surface: rgb(255 255 255 / 75%);");
    expect(night).toContain("--vf-wizard-surface: rgb(28 28 30 / 55%);");
    // on the glass t2, t3 and t4 read as the glass's own t2 (its value is the next row's), its panes' words with its
    // own; Settings keeps its ramp
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell \{\s*--vf-text-secondary: var\(--vf-wizard-text\);\s*--vf-text-tertiary: var\(--vf-wizard-text\);\s*--vf-text-faint: var\(--vf-wizard-text\);/u,
    );
    // its own words name their tier: the band's labels, done or to come, the line under the actions, a load's sub and a
    // user's detail, all t2
    for (const rule of ["step-label", "later", "status-sub", "user-detail"])
      expect(WIZARD_CSS).toMatch(
        new RegExp(`\\n\\.vf-wizard-${rule} \\{[^}]*color: var\\(--vf-text-secondary\\);`, "u"),
      );
    expect(WIZARD_CSS).not.toContain('li[data-state="done"] .vf-wizard-step-label');
    // the class inks on the ramp, never a fixed black or white (DESIGN.md §10): a fact and an eyebrow at t3, a voice at
    // t2, and a quiet button's words at t1 on its fill
    expect(factCls).toContain("text-[var(--vf-text-tertiary)]");
    expect(eyebrowCls).toContain("text-[var(--vf-text-tertiary)]");
    expect(voiceCls).toContain("text-[var(--vf-text-secondary)]");
    // (item 136, 2026-11-04: the quiet button's colours are its composition's, `.vf-wizard-quiet` in wizard-ui.css,
    // so its t1 is read there)
    expect(quietCls).toContain("vf-wizard-quiet");
    expect(WIZARD_CSS).toMatch(/\n\.vf-wizard-quiet \{[^}]*color: var\(--vf-text-primary\);/u);
    for (const cls of [factCls, eyebrowCls, voiceCls, quietCls])
      expect(cls).not.toMatch(/text-(black|white)\b/u);
  });

  it("holds its small words and its state words at 5:1 by day at the thinnest stroke row 32 measured (run59b; DESIGN.md §2.5, §5, §8)", () => {
    const [day = "", night = ""] = TOKENS.split("\n.dark {");
    // the glass's own t2: 80% by day; by night the ramp's t2
    expect(day).toContain("--vf-wizard-text: rgb(28 28 30 / 80%);");
    const nightT2 = night.match(/\n {2}--vf-text-secondary: ([^;]+);/u)?.[1];
    expect(nightT2).toBe("rgb(245 245 247 / 70%)");
    expect(night).toContain(`--vf-wizard-text: ${nightT2};`);
    // its two state inks, darker by day; by night the inks themselves
    expect(day).toContain("--vf-wizard-ink-healthy: #104c1f;");
    expect(day).toContain("--vf-wizard-ink-attention: #683400;");
    for (const [ink, fill] of [
      ["healthy", "green"],
      ["attention", "orange"],
    ]) {
      expect(night).toContain(`--vf-ink-${ink}: var(--vf-${fill});`);
      expect(night).toContain(`--vf-wizard-ink-${ink}: var(--vf-${fill});`);
    }
    // re-projected on the shell alone, so Settings keeps its inks; danger and info take theirs when a word in them
    // first comes onto the glass
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell \{[^}]*--vf-ink-healthy: var\(--vf-wizard-ink-healthy\);\s*--vf-ink-attention: var\(--vf-wizard-ink-attention\);/u,
    );
    expect(WIZARD_CSS.match(/--vf-ink-[a-z]+: var\(--vf-wizard-ink-/gu)).toHaveLength(2);
    expect(TOKENS + WIZARD_CSS).not.toMatch(/--vf-wizard-ink-(danger|info)/u);
    // the wizard's error line wears the attention ink, never a palette colour of its own
    expect(errorCls).toContain("text-[var(--vf-ink-attention)]");
    expect(errorCls).not.toMatch(/text-[a-z]+-\d{2,3}\b/u);
  });

  it("stands the browser's glass down where the field draws it, keeping the edge (FG-3b, FG-D24)", () => {
    // the shadow, the frost (its tint is its ::after) and the grain, hidden but keeping their style, which is the
    // recipe the field reads; the frost's backdrop filter off, so nothing blurs the field but the field
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell\[data-glass="field"\] \.vf-wizard-glass-shadow,\n\.vf-wizard-shell\[data-glass="field"\] \.vf-wizard-glass-frost,\n\.vf-wizard-shell\[data-glass="field"\] \.vf-wizard-glass-grain \{\s*visibility: hidden;\s*\}/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell\[data-glass="field"\] \.vf-wizard-glass-frost \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;\s*\}/u,
    );
    // the logo too, which the field draws over its frost from its own mark (FG-4b)
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-shell\[data-glass="field"\] \.vf-wizard-logo \{\s*visibility: hidden;\s*\}/u,
    );
    // the edge and its light stay the browser's, at the screen's own pixels
    expect(WIZARD_CSS).not.toMatch(/data-glass="field"\] \.vf-wizard-glass-edge/u);
    // nothing else answers to the attribute
    expect(WIZARD_CSS.match(/\[data-glass="field"\]/gu)).toHaveLength(5);
  });

  it("scales the glass as one picture to fit its ground, never reflowing it (FG-L2)", async () => {
    const glass = { width: 880, height: 640 };
    // at or above 976 × 736 the glass stands at its own size
    expect(glassFit({ width: 1180, height: 780 }, glass)).toBe(1);
    expect(glassFit({ width: 976, height: 736 }, glass)).toBe(1);
    // below it, 48 a side is kept and the tighter side decides
    expect(glassFit({ width: 800, height: 600 }, glass)).toBeCloseTo(504 / 640);
    expect(glassFit({ width: 700, height: 900 }, glass)).toBeCloseTo(604 / 880);
    // a ground not laid out yet draws it at its own size
    expect(glassFit({ width: 0, height: 0 }, glass)).toBe(1);
    expect(WIZARD_CSS).toMatch(
      /\.vf-wizard-fit \{[^}]*transform: scale\(var\(--vf-glass-fit, 1\)\);/,
    );

    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    const ground = container?.querySelector<HTMLElement>(".vf-wizard-ground");
    expect(ground?.style.getPropertyValue("--vf-glass-fit")).toBe("1");
  });

  it("stands the catalog's frames on FG-L2's ground of 976 × 736, the glass at its own size (the catalog judged)", () => {
    const scenes = readFileSync(join(process.cwd(), "src/design-system/styles/scenes.css"), "utf8");
    const height = /\n\.vf-ds-onboarding-production \{[^}]*\n {2}height: (\d+)px;/u.exec(
      scenes,
    )?.[1];
    // row 32's catalog walk reads every frame's words as the product draws them, never scaled under its size
    expect(glassFit({ width: 976, height: Number(height) }, { width: 880, height: 640 })).toBe(1);
  });

  it("forms the glass on the field by its frost and its rise, and fades nothing that holds the frost (DESIGN.md §6)", () => {
    expect(WIZARD_CSS).toMatch(
      /@property --vf-glass-frost \{[^}]*syntax: "<number>";[^}]*initial-value: 1;/,
    );
    expect(WIZARD_CSS).toMatch(
      /@property --vf-glass-rise \{[^}]*syntax: "<number>";[^}]*initial-value: 1;/,
    );
    expect(WIZARD_CSS).toContain(
      '.vf-wizard-shell[data-ground="field"] {\n  animation: vf-glass-form 560ms var(--vf-ease-island) both;',
    );
    // the edge and its shadow form with the frost, at their own level (FG-5)
    expect(WIZARD_CSS).toMatch(
      /@keyframes vf-glass-form \{\s*from \{\s*--vf-glass-frost: 0;\s*--vf-glass-edge: 0;\s*--vf-glass-rise: 0\.985;/,
    );
    // reduced motion: the frost alone, halved, and nothing rises (M6)
    expect(WIZARD_CSS).toContain("animation: vf-glass-frost-in 280ms ease both;");
    expect(WIZARD_CSS).toMatch(
      /@keyframes vf-glass-frost-in \{\s*from \{\s*--vf-glass-frost: 0;\s*--vf-glass-edge: 0;\s*\}/,
    );
    // A backdrop filter samples nothing past an ancestor that sets opacity, a
    // filter or a mask, so nothing that holds the frost may set one.
    for (const holder of ["vf-wizard-ground", "vf-wizard-fit", "vf-wizard-shell"]) {
      const rule = WIZARD_CSS.match(new RegExp(`\\n\\.${holder} \\{([^}]*)\\}`))?.[1];
      expect(rule, holder).toBeDefined();
      expect(rule, holder).not.toMatch(/opacity|filter|mask/);
    }
  });

  it("shows the chapter along the glass's top: absent on the welcome, filled as you arrive, emptied as you go back (FG-D22 A)", async () => {
    host(
      vi.fn(
        async (params: Record<string, unknown>) => ({ ...FRESH, ...params }) as FieldUserProfile,
      ),
    );
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    const steps = container?.querySelector(".vf-wizard-steps");
    expect(Array.from(steps?.querySelectorAll("li") ?? []).map((step) => step.textContent)).toEqual(
      ["You", "Storage", "Agents", "Profiles", "History", "Devices", "Setting up"],
    );
    // the welcome stands in no step: the band waits there, faded and silent
    expect(steps?.getAttribute("data-shown")).toBe("false");
    expect(steps?.getAttribute("aria-hidden")).toBe("true");
    expect(container?.querySelector('[aria-current="step"]')).toBeNull();

    await click("Get started");
    expect(steps?.getAttribute("data-shown")).toBe("true");
    expect(band()).toEqual([
      "you:now",
      "storage:next",
      "agents:next",
      "profiles:next",
      "history:next",
      "devices:next",
      "setting-up:next",
    ]);
    expect(container?.querySelector('[aria-current="step"]')?.textContent).toBe("You");

    await click("Continue");
    expect(band().slice(0, 3)).toEqual(["you:done", "storage:now", "agents:next"]);
    await click("Continue");
    // Agents' look holds first, the band already on its step
    expect(holdLine()).toBe("Looking on this Mac…");
    expect(band().slice(0, 3)).toEqual(["you:done", "storage:done", "agents:now"]);

    await pastLook(() => title() === "Your agents.");
    await click("Back");
    expect(band().slice(0, 3)).toEqual(["you:done", "storage:now", "agents:next"]);
    await click("Back");
    expect(band().slice(0, 3)).toEqual(["you:now", "storage:next", "agents:next"]);
    // one band for the chapter: only its states change
    expect(container?.querySelector(".vf-wizard-steps")).toBe(steps);
  });

  it("fills Setting up's segment with the boot's own progress, then stands it full (FG-4b)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    await mount({
      fieldd: client({ link: LINKED }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
    });
    const segment = (): HTMLElement | null | undefined =>
      container?.querySelector<HTMLElement>('.vf-wizard-steps li[data-step="setting-up"]');
    // nothing reported yet: an empty segment, not a full one
    expect(segment()?.getAttribute("data-state")).toBe("now");
    expect(segment()?.style.getPropertyValue("--vf-wizard-progress")).toBe("0");
    await boot(bootAt("warming", { stage: "drawing the board", progress: 0.42 }));
    expect(segment()?.style.getPropertyValue("--vf-wizard-progress")).toBe("0.42");
    await boot(bootAt("stabilizing", { progress: 1 }));
    expect(segment()?.style.getPropertyValue("--vf-wizard-progress")).toBe("1");
    // only the step it stands in carries it
    expect(container?.querySelectorAll(".vf-wizard-steps li[data-progress]")).toHaveLength(1);
    // as the work reports it, 260ms linear (at once reduced); any other step fills as you arrive
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-steps li\[data-state="now"\] \.vf-wizard-step-seg > span \{\s*transform: scaleX\(var\(--vf-wizard-progress, 1\)\);/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-steps li\[data-progress\] \.vf-wizard-step-seg > span \{\s*transition:\s*transform 260ms linear,\s*background-color 240ms ease;/u,
    );
    const reduced = WIZARD_CSS.slice(WIZARD_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.vf-wizard-steps li\[data-progress\] \.vf-wizard-step-seg > span \{\s*transition: background-color 120ms ease;/u,
    );
  });

  it("keeps the app's round light/dark control in the shell", async () => {
    host(vi.fn(async () => FRESH));
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });

    const toggle = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch to dark mode"]',
    );
    expect(toggle?.className).toContain("h-10 w-10");
    expect(toggle?.className).toContain("absolute top-5 right-5");
    await act(async () => toggle?.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(container?.querySelector('button[aria-label="Switch to light mode"]')).not.toBeNull();
  });

  it("keeps going when there is no supervisor bridge at all rather than trapping the boot", async () => {
    host(null);
    const onComplete = vi.fn();
    const onReveal = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete,
      onReveal,
    });

    await click("Get started");
    await click("Continue"); // nothing to write to — the pane still advances
    await pastStorage(); // Storage, on This Mac
    await pastLook(() => title() === "Your agents."); // Agents, with no inventory from this harness
    await click("Continue");
    await pastProfiles(); // Profiles, with nothing to explain
    await pastLook(() => text().includes("Bring in your past sessions.")); // History, with nothing to ask
    await click("Continue");
    await click("Not now");
    expect(onComplete).toHaveBeenCalledTimes(1);
    await boot(bootAt("handing-over"));
    await tick(WELCOME_BEAT_MS);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it("records Devices as put off in the ledger when the person moves on without a link (AO-2)", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: NO_LINK });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    await click("Not now");
    // Settings' "Finish setting up" lists it from here (AO-D10)...
    expect(fieldd.request).toHaveBeenCalledWith("setup.answer", {
      step: "devices",
      state: "later",
    });
  });

  it("asks nothing of the ledger for a linked person — a link answers Devices by itself", async () => {
    host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
    const fieldd = client({ link: LINKED });
    await mount({ fieldd, onboarding: onboarding({ color: "accent-2" }), onComplete: vi.fn() });
    // straight to Setting up: the sync question left setup at TS-6 (TS-D13)
    expect(container?.querySelector('.vf-wizard-hold[data-face="setting-up:line"]')).not.toBeNull();
    expect(fieldd.request).not.toHaveBeenCalledWith("setup.answer", expect.anything());
  });

  it("says a desk could not open beneath the glass in the boot's one sentence, and its Retry is the boot's own", async () => {
    host(
      vi.fn(
        async (params: Record<string, unknown>) =>
          ({ ...FRESH, color: "accent-2", ...params }) as FieldUserProfile,
      ),
    );
    const onRetry = vi.fn();
    const onReveal = vi.fn();
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding({ color: "accent-2" }),
      onComplete: vi.fn(),
      onReveal,
      onRetry,
    });
    await click("Not now");
    await boot(
      bootAt("opening-document", {
        stage: "opening doc",
        unavailable: {
          phase: "opening-document",
          reason: "VibeField couldn't start.",
          retryable: true,
        },
      }),
    );

    // The splash's rule, on the glass: what went wrong stays a pane — the boot's one
    // sentence, then Retry (§8; FG-4b; §9, item 280: what failed is in the log, never here).
    expect(container?.querySelector(".vf-wizard-hold")).toBeNull();
    expect(title()).toBe("Getting your desk ready.");
    expect(text()).toContain("VibeField couldn't start.");
    await click("Retry");
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onReveal).not.toHaveBeenCalled();

    // The retried boot reaches the desk, and the end goes on as for anyone.
    await boot(bootAt("handing-over"));
    expect(holdLine()).toBe("Welcome to your field, james.");
    await tick(WELCOME_BEAT_MS);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  describe("History's line (AO-4b; AO-D4)", () => {
    /** History's status: brought in, and its one agent where `backfill` says. */
    const reading = (
      backfill: Record<string, unknown>,
      extra: Record<string, unknown> = {},
    ): Record<string, unknown> => ({
      phase: "backfilling",
      rosettad: { phase: "ready", detail: null, pid: 1, protocolVersion: 20 },
      enrollment: { enabledKinds: ["claude-code"], runtimes: [], retired: [], updatedAt: null },
      runtimes: [
        {
          runtimeId: "rt-1",
          kind: "claude-code",
          provenance: "discovered",
          watched: true,
          backfill: {
            filesTotal: 5912,
            bytesTotal: 12_200_000_000,
            bytesStreamed: 0,
            records: 0,
            ...backfill,
          },
        },
      ],
      ...extra,
    });
    const FINDING = reading({ state: "skimming", filesSkimmed: 1215, sessionsTotal: 0 });
    // the skim has landed: rosetta queues the agent again to stream it
    const FOUND = reading(
      { state: "queued", filesSkimmed: 5912, sessionsTotal: 4441 },
      {
        projects: Array.from({ length: 74 }, (_, i) => ({
          key: `p1:project${i}`,
          sessionsTotal: 60,
          sessionsDone: 0,
          bytesTotal: 1,
          bytesStreamed: 0,
        })),
      },
    );
    async function toSettingUp(index: unknown, onReveal = vi.fn()): Promise<typeof onReveal> {
      host(vi.fn(async () => ({ ...FRESH, color: "accent-2" }) as FieldUserProfile));
      await mount({
        fieldd: client({ link: NO_LINK, index }),
        onboarding: onboarding({ color: "accent-2" }),
        onComplete: vi.fn(),
        onReveal,
      });
      await click("Not now"); // Connect, put off (TS-2's words)
      await boot(bootAt("handing-over"));
      return onReveal;
    }

    it("waits for the first pass in the room's own words, its count under the line, then welcomes and hands over", async () => {
      const onReveal = await toSettingUp(FINDING);
      // the desk is ready, but the first pass is not: the line is History's, and no welcome yet
      expect(holdLine()).toBe("Discovering conversations…");
      expect(holdSub()).toBe("1,215 files checked");
      await tick(WELCOME_BEAT_MS);
      expect(onReveal).not.toHaveBeenCalled();

      await act(async () => pushIndex?.(FOUND));
      // the pass is in, so the welcome follows on the same line at once: what it found, a line
      // never shown, is the room's to say (FG-4b)
      expect(holdLine()).toBe("Welcome to your field, james.");
      expect(text()).not.toContain("4,441 sessions found");
      expect(
        container?.querySelector('.vf-wizard-status-words[data-state="out"]')?.textContent,
      ).toContain("Discovering conversations…");
      await tick(WELCOME_BEAT_MS);
      expect(onReveal).toHaveBeenCalledTimes(1);
    });

    it("offers Start now 8s past the desk, and goes on without the first pass", async () => {
      const onReveal = await toSettingUp(FINDING);
      await tick(START_NOW_AFTER_MS - 1);
      expect(text()).not.toContain("Start now");
      await tick(1);
      // AO's reason and Start now stand under the line as soon as they are given, with no 6s of
      // their own: AO-D4's 8s have waited already
      const out = container?.querySelector(".vf-wizard-hold-out");
      expect(out?.hasAttribute("data-late")).toBe(false);
      expect(out?.querySelector(".vf-wizard-hold-why")?.textContent).toBe(
        "Your history is still loading. You can start now and follow its progress in History.",
      );
      expect(holdLine()).toBe("Discovering conversations…");
      await click("Start now");
      // History carries on in its room; the line welcomes, and nothing is left to start
      expect(holdLine()).toBe("Welcome to your field, james.");
      expect(container?.querySelector(".vf-wizard-hold-out")).toBeNull();
      await tick(WELCOME_BEAT_MS);
      expect(onReveal).toHaveBeenCalledTimes(1);
    });

    it("lists no History and waits for none when nothing was brought in, or History cannot be had", async () => {
      for (const index of [
        { ...reading({ state: "queued", filesSkimmed: 0, sessionsTotal: 0 }) },
        undefined,
      ]) {
        const nothing =
          index === undefined
            ? undefined
            : {
                ...index,
                enrollment: { enabledKinds: [], runtimes: [], retired: [], updatedAt: null },
              };
        const onReveal = await toSettingUp(nothing);
        expect(text()).not.toContain("Finding your history");
        expect(holdLine()).toBe("Welcome to your field, james.");
        await tick(WELCOME_BEAT_MS);
        expect(onReveal).toHaveBeenCalledTimes(1);
        await act(async () => root?.unmount());
        root = null;
        container?.remove();
        pushIndex = null;
      }
    });
  });

  it("crossfades a hold's line in its one cell, from where it had come, and halves it under reduced motion (FG-4b)", () => {
    // M1 — the words standing and the words leaving share one cell, so nothing under the line moves
    expect(WIZARD_CSS).toMatch(/\n\.vf-wizard-status \{\s*display: grid;\s*\}/u);
    expect(WIZARD_CSS).toMatch(/\n\.vf-wizard-status-words \{\s*grid-area: 1 \/ 1;\s*\}/u);
    // 140ms out from the opacity the words had come to, then 240ms in, each line's delay counted from its
    // own age, and from its place when it took the place of words never shown
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-status-words\[data-state="out"\] \{\s*animation: vf-wizard-fade-out 140ms ease both;\s*animation-delay: calc\(0ms - var\(--vf-wizard-age, 0ms\)\);/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-status-words\[data-state="in"\] \{\s*animation: vf-wizard-fade 240ms ease both;\s*animation-delay: calc\(140ms - var\(--vf-wizard-ahead, 0ms\) - var\(--vf-wizard-age, 0ms\)\);/u,
    );
    expect(WIZARD_CSS).toMatch(
      /@keyframes vf-wizard-fade-out \{\s*from \{\s*opacity: var\(--vf-wizard-from, 1\);\s*\}\s*to \{\s*opacity: 0;/u,
    );
    // the line and the sub both in t2, the sub told by its size (FG-O2's judge), in tabular figures, the sub's 17 kept;
    // the welcome's line in ink
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-status-line \{\s*margin: 0;\s*color: var\(--vf-text-secondary\);\s*font-size: 14px;\s*font-variant-numeric: tabular-nums;\s*font-weight: 400;\s*line-height: 1\.4;/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-status-sub \{\s*min-height: 17px;\s*margin: 4px 0 0;\s*color: var\(--vf-text-secondary\);\s*font-size: 12px;\s*font-variant-numeric: tabular-nums;\s*line-height: 1\.4;/u,
    );
    expect(WIZARD_CSS).toMatch(
      /\n\.vf-wizard-status-words\[data-ink="true"\] \.vf-wizard-status-line \{\s*color: var\(--vf-foreground\);/u,
    );
    // one line, so no title swaps and no phase breathes (FG-D21 B)
    expect(WIZARD_CSS).not.toContain("vf-wizard-title-swap");
    expect(WIZARD_CSS).not.toContain("vf-wizard-breath");
    expect(WIZARD_CSS).not.toContain("vf-wizard-phase");
    const reduced = WIZARD_CSS.slice(WIZARD_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.vf-wizard-status-words\[data-state="in"\] \{\s*animation-duration: 120ms;\s*animation-delay: calc\(60ms - var\(--vf-wizard-ahead, 0ms\) - var\(--vf-wizard-age, 0ms\)\);/u,
    );
    expect(reduced).toMatch(
      /\.vf-wizard-status-words\[data-state="out"\] \{\s*animation-duration: 60ms;\s*\}/u,
    );
  });
});

describe("BootRoot during onboarding", () => {
  /** A hand-driven machine: its view moves when the test says, and it holds the
   * wizard (client live, the onboarding input set) from the start — or from
   * when `holds` says so. */
  function heldMachine(
    initial: BootView = bootAt("onboarding"),
    holds: () => boolean = () => true,
  ): {
    machine: BootMachine;
    set: (next: BootView) => Promise<void>;
  } {
    let view = initial;
    const listeners = new Set<() => void>();
    const fieldd = client({ link: NO_LINK });
    const input = onboarding();
    const machine: BootMachine = {
      view: () => view,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      get ready() {
        return null;
      },
      get client() {
        return fieldd;
      },
      get onboarding() {
        return holds() ? input : null;
      },
      start: () => {},
      retry: () => {},
      closePlugins: async () => undefined,
      completeOnboarding: vi.fn(),
      revealDesk: vi.fn(),
    };
    const set = async (next: BootView): Promise<void> => {
      view = next;
      await act(async () => {
        for (const fn of [...listeners]) fn();
      });
    };
    return { machine, set };
  }

  async function mountBoot(machine: BootMachine): Promise<void> {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(BootRoot, { machine }));
    });
  }

  it("gives the wizard the splash's layer and ground, and stands the splash face down", async () => {
    host(vi.fn(async () => FRESH));
    const { machine } = heldMachine();
    await mountBoot(machine);

    // Same full-bleed ground the splash paints...
    const ground = container?.querySelector(".vf-splash");
    expect(ground).not.toBeNull();
    expect(ground?.className).toContain("absolute inset-0");
    // ...without the splash's own face: no bar, no stage line, and the field's
    // mark gone under the glass (track FG).
    expect(container?.querySelector('[role="progressbar"]')).toBeNull();
    expect(ground?.querySelector(".vf-field")?.getAttribute("data-mark")).toBe("hidden");
    expect(text()).toContain("Your agents, sessions, and projects. Together in one field.");
  });

  it("stands the glass on the splash's own field: one node from the first paint, its mark gone under the glass (track FG)", async () => {
    host(vi.fn(async () => FRESH));
    let holding = false;
    const { machine, set } = heldMachine(
      bootAt("connecting-fieldd", { stage: "waking the daemon" }),
      () => holding,
    );
    await mountBoot(machine);
    const field = container?.querySelector(".vf-splash .vf-field");
    expect(field?.getAttribute("data-mark")).toBe("shown");
    expect(container?.querySelector('[role="progressbar"]')).not.toBeNull();

    holding = true;
    await set(bootAt("onboarding"));
    expect(container?.querySelector(".vf-splash .vf-field")).toBe(field);
    expect(field?.getAttribute("data-mark")).toBe("hidden");
    expect(container?.querySelector('[role="progressbar"]')).toBeNull();
    expect(container?.querySelector(".vf-wizard-shell")).not.toBeNull();
  });

  it("keeps the wizard's glass while the desk opens beneath it, then leaves as the splash would (AO-D2)", async () => {
    host(vi.fn(async () => FRESH));
    const { machine, set } = heldMachine();
    await mountBoot(machine);
    const ground = container?.querySelector(".vf-splash");
    const field = ground?.querySelector(".vf-field");

    // Past the hold the document opens, warms, settles and waits — and the
    // wizard keeps the window the whole way: the splash never comes back, and
    // the field under the glass is the one it stood on.
    for (const phase of ["opening-document", "warming", "stabilizing", "handing-over"] as const) {
      await set(bootAt(phase, { stage: phase === "warming" ? "drawing the board" : "" }));
      expect(container?.querySelector(".vf-splash")).toBe(ground);
      expect(ground?.querySelector(".vf-field")).toBe(field);
      expect(container?.querySelector(".vf-wizard-shell")).not.toBeNull();
      expect(container?.querySelector('[role="progressbar"]')).toBeNull();
      expect(ground?.className).toContain("opacity-100");
    }

    // The reveal: the glass fades 240ms over the desk's settle, then is gone.
    await set(bootAt("interactive"));
    expect(ground?.className).toContain("opacity-0");
    expect(ground?.className).toContain("duration-[240ms]");
    expect(ground?.getAttribute("aria-hidden")).toBe("true");
    await tick(400);
    expect(container?.querySelector(".vf-splash")).toBeNull();
    expect(container?.querySelector(".vf-wizard-shell")).toBeNull();
  });
});

describe("item 82 — one slow row is one red", () => {
  it.fails("a row that times out inside an act fails alone (on purpose)", async () => {
    host(null);
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    await act(() => new Promise<void>(() => undefined));
  }, 100);

  it("leaves the row after it a wizard that renders and answers", async () => {
    host(null);
    await mount({
      fieldd: client({ link: NO_LINK }),
      onboarding: onboarding(),
      onComplete: vi.fn(),
    });
    expect(text()).toContain("Welcome.");
    await click("Get started");
    expect(container?.querySelector<HTMLInputElement>('input[aria-label="Your name"]')?.value).toBe(
      "james",
    );
  });
});
