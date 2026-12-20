// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { VaultRequest, VaultResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardShellView } from "../src/boot/onboarding/wizard-ui";
import {
  FIXTURE_IMPORT,
  FIXTURE_IMPORTED,
  FIXTURE_IMPORTED_LEFT_OUT,
  FIXTURE_IMPORTING,
  FIXTURE_MOVED,
  FIXTURE_MOVING,
  FIXTURE_STUDIO_SSD,
  FIXTURE_THIS_MAC,
  FIXTURE_THIS_MAC_LOW,
  fixtureVaultDoor,
} from "../src/design-system/storage-setup-fixtures";
import { type FieldHost, setHost } from "../src/host";
import { NOT_RESTARTED } from "../src/panels/vault-sheets/vault-sheet-words";
import { STORAGE_POLL_MS, StorageWizardPane } from "../src/setup/StorageWizardPane";
import { pourDisc, VaultPour } from "../src/setup/storage-picture/VaultPour";
import { ofWords } from "../src/setup/storage-words";

// VS (2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step") — where a new person's data will live, right
// after their name: the step in a new person's words, its picture poured in, choosing the drive, importing an
// existing vault, the holds while the work runs, and what a window made again after it reads.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const POUR_CSS = readFileSync(
  join(process.cwd(), "src/setup/storage-picture/vault-pour.css"),
  "utf8",
);
const POUR_TSX = readFileSync(
  join(process.cwd(), "src/setup/storage-picture/VaultPour.tsx"),
  "utf8",
);
const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");
const STEP_CSS = readFileSync(join(process.cwd(), "src/setup/storage-pane.css"), "utf8");

/** A theme's own block of tokens.css: `:root` by day, `.dark` by night. */
function themeBlock(selector: ":root" | ".dark"): string {
  const start = TOKENS.indexOf(`\n${selector} {`);
  return TOKENS.slice(start, TOKENS.indexOf("\n}", start));
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
});

function show(element: ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <WizardShellView dark={false} onToggleTheme={() => undefined}>
        {element}
      </WizardShellView>,
    ),
  );
  return container;
}

describe("the Storage step's picture, poured in", () => {
  it("names the six kinds in the key, in words a new person knows, and hides the drawing itself", () => {
    const at = show(<VaultPour drive="This Mac" />);
    const key = Array.from(at.querySelectorAll(".vf-pour-key li")).map((li) => li.textContent);
    expect(key).toEqual(["Conversations", "Apps", "Pages", "Notes", "Pictures", "App data"]);
    for (const drawing of at.querySelectorAll(".vf-pour-art, .vf-pour-discs, .vf-pour-plate")) {
      expect(drawing.getAttribute("aria-hidden")).toBe("true");
    }
    expect(at.querySelector(".vf-pour-plate")?.textContent).toBe("This Mac");
    expect(at.textContent).not.toMatch(/board|spark|history|your work/iu);
  });

  it("stands ten discs part of the way down their lines into the box's mouth, smaller as they go", () => {
    const at = show(<VaultPour drive="Studio SSD" />);
    const discs = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc"));
    expect(discs).toHaveLength(10);
    expect(new Set(discs.map((disc) => disc.dataset.kind))).toEqual(
      new Set(["conversations", "apps", "pages", "notes", "pictures", "appData"]),
    );
    // the first stands .06 of the way from (96, 14) to the mouth (280, 106), at 0.97 of its size
    const first = pourDisc(0, { x: 96, y: 14 });
    expect(first.x).toBeCloseTo(107.04);
    expect(first.y).toBeCloseTo(19.52);
    expect(first.scale).toBeCloseTo(0.97);
    expect(discs[0]?.style.getPropertyValue("--vf-pour-x")).toBe(`${first.x}px`);
    // the fifth stands .7 of the way, at 0.65; the sixth starts again at .06
    expect(pourDisc(4, { x: 70, y: 34 }).scale).toBeCloseTo(0.65);
    expect(pourDisc(5, { x: 330, y: 22 }).scale).toBeCloseTo(0.97);
    // one after another, 90ms apart, as the Devices step's constellation arrives
    expect(discs.map((disc) => disc.style.getPropertyValue("--vf-pour-delay"))).toEqual(
      Array.from({ length: 10 }, (_, index) => `${index * 90}ms`),
    );
  });

  it("arrives once on the island curve and stands; with reduced motion it stands from the first frame", () => {
    // §6's loop law: a picture that only shows never loops
    expect(POUR_CSS).not.toMatch(/infinite|alternate/u);
    expect(POUR_CSS).toMatch(
      /\.vf-pour-disc \{[^}]*animation: vf-pour-fall 640ms var\(--vf-ease-island\) var\(--vf-pour-delay\) backwards;/u,
    );
    const reduced = POUR_CSS.slice(POUR_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.vf-pour-disc \{\s*animation: none;/u);
    // no colour of its own: every colour is a token
    expect(POUR_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/iu);
  });

  it("draws by day and by night from the picture's own tokens, its shadow the same in both", () => {
    const used = new Set(
      [...`${POUR_CSS}${POUR_TSX}`.matchAll(/var\((--vf-pour-[a-z-]+)/gu)].map((match) => match[1]),
    );
    const day = themeBlock(":root");
    const night = themeBlock(".dark");
    const tokens = [...used].filter((name) => day.includes(`${name}:`));
    // the per-disc places and delay are the picture's own, set on each disc
    expect([...used].filter((name) => !day.includes(`${name}:`)).sort()).toEqual([
      "--vf-pour-delay",
      "--vf-pour-from-x",
      "--vf-pour-from-y",
      "--vf-pour-scale",
      "--vf-pour-x",
      "--vf-pour-y",
    ]);
    expect(tokens.length).toBe(9);
    for (const name of tokens) {
      expect(night.includes(`${name}:`)).toBe(name !== "--vf-pour-shadow");
    }
    // the import's room bar: the vault's share alone wears the vault's colour, by day and by night
    expect(STEP_CSS.match(/var\(--vf-vault-[a-z-]+\)/gu)).toEqual(["var(--vf-vault-fill)"]);
    expect(day).toContain("--vf-vault-fill:");
    expect(night).toContain("--vf-vault-fill:");
  });

  it("lights a kind's own discs while its name is pointed at", () => {
    const at = show(<VaultPour drive="This Mac" />);
    const apps = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-key li"))[1];
    act(() => apps?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    act(() => apps?.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false })));
    const dim = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc[data-dim]"));
    const lit = Array.from(at.querySelectorAll<HTMLElement>(".vf-pour-disc:not([data-dim])"));
    expect(lit.map((disc) => disc.dataset.kind)).toEqual(["apps", "apps"]);
    expect(dim).toHaveLength(8);
    act(() => apps?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true })));
    act(() => apps?.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false })));
    expect(at.querySelectorAll(".vf-pour-disc[data-dim]")).toHaveLength(0);
  });
});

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

type Door = (request: VaultRequest) => Promise<VaultResult>;

function host(door?: Door, replaceRenderer?: FieldHost["replaceRenderer"]): void {
  setHost({
    logger: noopLogger,
    getConnection: async () => ({ port: 1, token: "test" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    ...(door === undefined ? {} : { vaultMaintenance: door }),
    ...(replaceRenderer === undefined ? {} : { replaceRenderer }),
  });
}

/** fieldd, as far as the step asks it: the ledger's answer. */
function client(): FielddClient & { request: ReturnType<typeof vi.fn> } {
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async () => {
      throw new Error("no subscriptions here");
    }),
    request: vi.fn(async () => ({ ok: true })),
  } as unknown as FielddClient & { request: ReturnType<typeof vi.fn> };
}

/** Let main's answers land. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let hop = 0; hop < 8; hop += 1) await Promise.resolve();
  });
}

async function step(options: {
  door?: Door;
  resumed?: boolean;
  /** main's door to start the services again (the status line's act) */
  replaceRenderer?: FieldHost["replaceRenderer"];
}): Promise<{ fieldd: ReturnType<typeof client>; onDone: ReturnType<typeof vi.fn> }> {
  host(options.door, options.replaceRenderer);
  const fieldd = client();
  const onDone = vi.fn();
  show(
    <FielddProvider client={fieldd}>
      <StorageWizardPane
        onDone={onDone}
        onBack={() => undefined}
        resumed={options.resumed ?? false}
      />
    </FielddProvider>,
  );
  await settle();
  return { fieldd, onDone };
}

function unmount(): void {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
}

const at = (): HTMLDivElement => {
  if (container === null) throw new Error("nothing is shown");
  return container;
};
const title = (): string => at().querySelector("h1")?.textContent ?? "";
const holdLine = (): string =>
  at().querySelector('.vf-wizard-status-words:not([data-state="out"]) .vf-wizard-status-line')
    ?.textContent ?? "";
const holdSub = (): string =>
  at().querySelector('.vf-wizard-status-words:not([data-state="out"]) .vf-wizard-status-sub')
    ?.textContent ?? "";
const failure = (): string | null =>
  at().querySelector('.vf-storage-failure[role="alert"]')?.textContent ?? null;
function button(label: string): HTMLButtonElement {
  const found = Array.from(at().querySelectorAll("button")).find(
    (candidate) =>
      candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no button "${label}" in: ${at().textContent}`);
  return found;
}
const card = (title: string): HTMLButtonElement => {
  const found = Array.from(at().querySelectorAll<HTMLButtonElement>(".vf-storage-choice")).find(
    (candidate) => candidate.querySelector(".vf-storage-choice-title")?.textContent === title,
  );
  if (found === undefined) throw new Error(`no card "${title}"`);
  return found;
};
async function press(target: HTMLButtonElement): Promise<void> {
  await act(async () => target.click());
  await settle();
}
/** Choose the drive → Studio SSD → Continue: the move is asked. */
async function moveToStudio(): Promise<void> {
  await press(card("Choose the drive"));
  await press(
    Array.from(at().querySelectorAll<HTMLButtonElement>('[role="radio"]'))[1] as HTMLButtonElement,
  );
  await press(button("Continue"));
}
const answered = (fieldd: ReturnType<typeof client>): unknown[] =>
  fieldd.request.mock.calls.filter(([method]) => method === "setup.answer").map(([, p]) => p);

describe("the Storage step, its words and its two choices", () => {
  it("says where your data lives in a new person's words, and where main lists no drives shows This Mac and Continue", async () => {
    // no door (a browser, the catalog), and a main that does not answer `drives`: the same face
    for (const door of [undefined, fixtureVaultDoor({ drives: null }).door]) {
      const { fieldd, onDone } = await step(door === undefined ? {} : { door });
      expect(title()).toBe("Your data, in one local vault.");
      expect(at().textContent).toContain(
        "All your data in VibeField is kept together, locally and safe.",
      );
      expect(at().textContent).toContain("You can move it later in Settings → Storage.");
      expect(at().querySelector(".vf-pour-plate")?.textContent).toBe("This Mac");
      expect(at().querySelectorAll(".vf-storage-choice")).toHaveLength(0);
      expect(at().textContent).not.toMatch(/\bboards?\b|\bsparks?\b|your work/iu);
      await press(button("Continue"));
      expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
      expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
      unmount();
    }
  });

  it("offers both choices in a row with the drive's room under the first, and Continue keeps the vault where it is", async () => {
    const vault = fixtureVaultDoor({});
    const { fieldd, onDone } = await step({ door: vault.door });
    expect(vault.asked.slice(0, 2)).toEqual(["status", "drives"]);
    expect(card("Choose the drive").textContent).toContain("This Mac · 212 GB free");
    expect(card("Import an existing vault").textContent).toContain("Choose its folder");
    const room = at().querySelector(".vf-storage-room");
    expect(room?.textContent).toBe("Pick one with lots of free space.Agents make a lot of data.");
    expect(room?.hasAttribute("data-attention")).toBe(false);
    await press(button("Continue"));
    expect(vault.asked.some((asked) => asked.startsWith("move"))).toBe(false);
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
  });

  it("says little room in the attention ink, and Continue still works (AO-L3)", async () => {
    const vault = fixtureVaultDoor({ drives: [FIXTURE_THIS_MAC_LOW, FIXTURE_STUDIO_SSD] });
    const { onDone } = await step({ door: vault.door });
    expect(card("Choose the drive").textContent).toContain("This Mac · 6.2 GB free");
    expect(card("Choose the drive").querySelector("[data-attention]")?.textContent).toBe(
      "6.2 GB free",
    );
    const room = at().querySelector(".vf-storage-room");
    expect(room?.textContent).toBe("Pick one with more room.Agents make a lot of data.");
    expect(room?.hasAttribute("data-attention")).toBe(true);
    await press(button("Continue"));
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
  });
});

describe("Choose the drive, and the move", () => {
  it("lists each drive with its room, keeps the pick through Back, and says what an outside drive needs", async () => {
    await step({ door: fixtureVaultDoor({}).door });
    await press(card("Choose the drive"));
    expect(title()).toBe("Choose the drive.");
    expect(at().textContent).toContain(
      "Pick one with lots of free space. Agents make a lot of data.",
    );
    const rows = Array.from(at().querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(rows.map((row) => row.querySelector(".vf-storage-name")?.textContent)).toEqual([
      "This Mac",
      "Studio SSDExternal",
      "Archive DiskExternal",
    ]);
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(rows[0]?.textContent).toContain("212 GB free");
    // a drive that can't hold a vault is off, with its reason, and stays in reach of the keyboard so it is read
    expect(rows[2]?.disabled).toBe(false);
    expect(rows[2]?.getAttribute("aria-disabled")).toBe("true");
    expect(rows[2]?.textContent).toContain(
      "Can't hold a vault: it's formatted for moving files between computers.",
    );
    // the bar says how full: This Mac's 282 of 494 GB in use
    const used = rows[0]?.querySelector<HTMLElement>(".vf-storage-room-bar > span")?.style.width;
    expect(Number.parseFloat(used ?? "")).toBeCloseTo((282 / 494) * 100);
    await press(rows[1] as HTMLButtonElement);
    expect(rows[1]?.getAttribute("aria-checked")).toBe("true");
    expect(rows[1]?.textContent).toContain("Keep it connected while VibeField is open.");
    // one way back: the foot's Back returns to the step, the pick kept and the focus on the card
    await press(button("Back to Storage"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(card("Choose the drive").textContent).toContain("Studio SSD · 412 GB free");
    expect(at().querySelector(".vf-storage-room")?.textContent).toBe(
      "Lots of room.Keep it connected while VibeField is open.",
    );
    expect(at().querySelector(".vf-pour-plate")?.textContent).toBe("Studio SSD");
    expect(document.activeElement).toBe(card("Choose the drive"));
  });

  it("moves the vault to the drive picked under a hold, records the step when main says it finished, then dismisses it", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "running", action: "move", phase: "pausing", cancellable: false },
        FIXTURE_MOVING,
        { ...FIXTURE_MOVING, step: "checking", done: 0.9e9, total: 1.2e9 },
        FIXTURE_MOVED,
      ],
    });
    const { fieldd, onDone } = await step({ door: vault.door });
    await moveToStudio();
    expect(vault.asked).toContain(`move ${FIXTURE_STUDIO_SSD.ref}`);
    // a load: the logo and one line, no way out
    expect(holdLine()).toBe("Moving your vault to Studio SSD…");
    expect(holdSub()).toBe("");
    expect(at().querySelector(".vf-wizard-hold button")).toBeNull();
    // the copy's bytes while it copies, and while it checks only what it is doing
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdSub()).toBe("0.4 of 1.2 GB");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdLine()).toBe("Moving your vault to Studio SSD…");
    expect(holdSub()).toBe("");
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
    // main forgets how it ended once the ledger holds it
    expect(vault.asked.at(-1)).toBe("dismiss");
  });

  it("says a move that failed in the attention ink, with where the vault still is, and dismisses it once said", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "idle" }, { state: "failed", action: "move", reason: "verification" }],
    });
    const { onDone } = await step({ door: vault.door });
    await moveToStudio();
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe("Couldn't move your vault. It's still on This Mac.");
    expect(vault.asked.at(-1)).toBe("dismiss");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("says why main would not move it, and a door that could not be asked, in words", async () => {
    const cases: ReadonlyArray<readonly [Door, string]> = [
      [
        // main cannot tell whether the switch happened: no "still"
        fixtureVaultDoor({
          statuses: [{ state: "idle" }, { state: "failed", action: "move", reason: "operation" }],
        }).door,
        "Couldn't check that your vault moved. Leave both drives as they are until you check it in Settings → Storage.",
      ],
      [
        fixtureVaultDoor({
          statuses: [{ state: "idle" }, { state: "failed", action: "move", reason: "restart" }],
        }).door,
        // a stop on `restart`: the services did not come back either, in the vault's sheets' one sentence
        NOT_RESTARTED,
      ],
      [
        // too little room says the room, and what is still true
        fixtureVaultDoor({
          statuses: [{ state: "idle" }, { state: "failed", action: "move", reason: "space" }],
        }).door,
        "There isn't room for your vault on Studio SSD. It's still on This Mac.",
      ],
      [
        // main answered without naming the operation: it is the one this window asked for
        fixtureVaultDoor({
          statuses: [{ state: "idle" }, { state: "failed", reason: "destination" }],
        }).door,
        "Couldn't move your vault. It's still on This Mac.",
      ],
      [
        async (request) => {
          if (request.action === "move") throw new Error("no handler");
          return fixtureVaultDoor({}).door(request);
        },
        "Couldn't move your vault. It's still on This Mac.",
      ],
    ];
    for (const [door, words] of cases) {
      const { onDone } = await step({ door });
      await moveToStudio();
      expect(failure()).toBe(words);
      expect(onDone).not.toHaveBeenCalled();
      unmount();
    }
  });
});

describe("a move or an import refused before anything was paused", () => {
  it("says why in the sheets' words, asks main's drives again, and the retry moves to the same drive", async () => {
    // real main mints refs at every list and voids every one of them when an operation ends
    let live = new Set<string>();
    let lists = 0;
    const asked: string[] = [];
    const moves: VaultResult[] = [
      { state: "failed", action: "move", reason: "sessions" },
      FIXTURE_MOVED,
    ];
    const door: Door = async (request) => {
      asked.push(request.action === "move" ? `move ${request.drive}` : request.action);
      if (request.action === "drives") {
        lists += 1;
        const drives = [FIXTURE_THIS_MAC, FIXTURE_STUDIO_SSD].map((drive) => ({
          ...drive,
          ref: `${drive.ref}${lists}`,
        }));
        live = new Set(drives.map((drive) => drive.ref));
        return { state: "drives", drives };
      }
      if (request.action === "move") {
        const known = live.has(request.drive);
        live = new Set();
        return known
          ? (moves.shift() ?? FIXTURE_MOVED)
          : { state: "failed", action: "move", reason: "confirmation" };
      }
      return { state: "idle" };
    };
    const { fieldd, onDone } = await step({ door });
    await moveToStudio();
    expect(failure()).toBe(
      "Couldn't move your vault. It's still on This Mac. Finish agent runs and close terminals, then try again.",
    );
    expect(asked.filter((each) => each === "drives")).toHaveLength(2);
    // the person finishes what ran, and presses Continue again: the same drive, by the new list's ref
    await press(button("Continue"));
    expect(asked.filter((each) => each.startsWith("move"))).toEqual([
      `move ${FIXTURE_STUDIO_SSD.ref}1`,
      `move ${FIXTURE_STUDIO_SSD.ref}2`,
    ]);
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("asks main's drives once it has read where the work stands, so the list it holds is the one main keeps", async () => {
    // real main keeps the refs of the list whose read finished last; the first list asked is slow to finish
    let live = new Set<string>();
    let lists = 0;
    let late: () => void = () => undefined;
    const asked: string[] = [];
    const listOf = (n: number): VaultResult => {
      const drives = [FIXTURE_THIS_MAC, FIXTURE_STUDIO_SSD].map((drive) => ({
        ...drive,
        ref: `${drive.ref}${n}`,
      }));
      live = new Set(drives.map((drive) => drive.ref));
      return { state: "drives", drives };
    };
    const door: Door = async (request) => {
      asked.push(request.action === "move" ? `move ${request.drive}` : request.action);
      if (request.action === "drives") {
        lists += 1;
        const n = lists;
        if (n === 1)
          return new Promise<VaultResult>((resolve) => (late = () => resolve(listOf(n))));
        return listOf(n);
      }
      if (request.action === "move") {
        const known = live.has(request.drive);
        live = new Set();
        return known ? FIXTURE_MOVED : { state: "failed", action: "move", reason: "confirmation" };
      }
      // a window made again finds a move main refused at the pause: it says it, and asks the drives again
      return request.action === "status"
        ? { state: "failed", action: "move", reason: "sessions" }
        : { state: "idle" };
    };
    const { onDone } = await step({ door, resumed: true });
    await act(async () => late());
    await settle();
    await press(card("Choose the drive"));
    await press(
      Array.from(
        at().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      )[1] as HTMLButtonElement,
    );
    await press(button("Continue"));
    // the press names a ref main still keeps
    expect(asked.filter((each) => each.startsWith("move"))).toEqual([
      `move ${FIXTURE_STUDIO_SSD.ref}1`,
    ]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
    // one list, asked after main said where the work stands
    expect(asked.slice(0, 2)).toEqual(["status", "drives"]);
    expect(lists).toBe(1);
  });

  it("says services that could not be paused safely, for a move and an import alike", async () => {
    const cases: ReadonlyArray<readonly [VaultResult, string]> = [
      [
        { state: "failed", action: "move", reason: "pause" },
        "Couldn't move your vault. It's still on This Mac. Couldn't pause services safely. Wait for a connection and try again.",
      ],
      [
        { state: "failed", action: "import", reason: "sessions" },
        "Couldn't bring in your vault. The folder you chose stays as it is. Finish agent runs and close terminals, then try again.",
      ],
    ];
    for (const [refused, words] of cases) {
      await step({ door: fixtureVaultDoor({ statuses: [{ state: "idle" }, refused] }).door });
      if (refused.state === "failed" && refused.action === "move") await moveToStudio();
      else {
        await press(card("Import an existing vault"));
        await press(button("Import"));
      }
      expect(failure()).toBe(words);
      unmount();
    }
  });
});

describe("Import an existing vault, and the import", () => {
  it("reads the chosen folder in its owner's words, and where it goes, drawn", async () => {
    const vault = fixtureVaultDoor({});
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    expect(vault.asked).toContain("choose-import");
    expect(title()).toBe("Import an existing vault.");
    expect(at().textContent).toContain("Nothing on this Mac changes until you press Import.");
    // the folder by its own size; what the copy takes is the room line's
    expect(at().querySelector(".vf-storage-folder")?.textContent).toBe(
      "VibeField Vault, 17 DecOn Archive Disk · 83.1 GBChoose another…",
    );
    const facts = Array.from(at().querySelectorAll(".vf-storage-has li")).map(
      (li) => li.textContent,
    );
    expect(facts).toEqual([
      "1,388 conversations",
      "37 apps and pages",
      "23 boards, with 410 pictures",
      "What 12 apps saved",
    ]);
    const room = at().querySelector(".vf-storage-room-line");
    expect(room?.textContent).toBe("On This MacTakes 84 GB of 212 GB free");
    expect(room?.hasAttribute("data-attention")).toBe(false);
    // the vault's share in the vault's one colour, after the room in use
    const share = room?.querySelector<HTMLElement>("[data-vault]");
    expect(Number.parseFloat(share?.style.width ?? "")).toBeCloseTo((84 / 494) * 100);
    expect(at().textContent).toContain("The folder you chose stays as it is.");
    expect(button("Import").disabled).toBe(false);
    await press(button("Back to Storage"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(document.activeElement).toBe(card("Import an existing vault"));
  });

  it("says no count the folder could not make, and no drive main could not name", async () => {
    const vault = fixtureVaultDoor({
      choice: {
        state: "chosen",
        summary: {
          ...FIXTURE_IMPORT,
          drive: null,
          counts: { ...FIXTURE_IMPORT.counts, sessions: null },
        },
      },
    });
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    expect(at().querySelector(".vf-storage-folder")?.textContent).toBe(
      "VibeField Vault, 17 Dec83.1 GBChoose another…",
    );
    expect(
      Array.from(at().querySelectorAll(".vf-storage-has li")).map((li) => li.textContent),
    ).toEqual(["37 apps and pages", "23 boards, with 410 pictures", "What 12 apps saved"]);
  });

  it("keeps Import off with too little room on the drive, the room line in the attention ink", async () => {
    await step({ door: fixtureVaultDoor({ drives: [FIXTURE_THIS_MAC_LOW] }).door });
    await press(card("Import an existing vault"));
    expect(button("Import").disabled).toBe(true);
    const room = at().querySelector(".vf-storage-room-line");
    expect(room?.hasAttribute("data-attention")).toBe(true);
    expect(room?.textContent).toBe("On This MacTakes 84 GB of 6.2 GB free");
  });

  it("brings the vault in under a hold, records the step with its imported mark, then dismisses it", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({
      statuses: [{ state: "idle" }, FIXTURE_IMPORTING, FIXTURE_IMPORTED],
    });
    const { fieldd, onDone } = await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(vault.asked).toContain(`import ${FIXTURE_IMPORT.source} ${FIXTURE_THIS_MAC.ref}`);
    expect(holdLine()).toBe("Bringing in your vault…");
    expect(holdSub()).toBe("52.9 of 84 GB");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
    expect(vault.asked.at(-1)).toBe("dismiss");
  });

  it("says an import that stopped on what the folder is, in the sheets' sentence for that cause", async () => {
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "import", reason: "verification", cause: "other-system" },
      ],
    });
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe(
      "Couldn't bring in your vault. The folder you chose stays as it is. Another kind of computer made this export, so it can't be imported here.",
    );
  });

  it("stays on the step for a folder put back, and says why a folder was refused in the sheets' sentence for it", async () => {
    await step({ door: fixtureVaultDoor({ choice: { state: "cancelled" } }).door });
    await press(card("Import an existing vault"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBeNull();
    unmount();
    // one fact, one sentence: what the sheets say of the same cause
    for (const [reason, words] of [
      ["newer", "A newer VibeField made this export. Update VibeField, then try again."],
      [
        "not-an-export",
        "This folder isn't one VibeField exported. Choose the folder you exported.",
      ],
      ["other-system", "Another kind of computer made this export, so it can't be imported here."],
      // not all there, or another account's folder: no fact of a copy's, so not the copy's remedy
      ["unreadable", "Part of this folder is missing or can't be read, so it can't be brought in."],
      ["not-empty", "Your vault already holds something, so an export can't be brought into it."],
    ] as const) {
      await step({ door: fixtureVaultDoor({ choice: { state: "refused", reason } }).door });
      await press(card("Import an existing vault"));
      expect(failure()).toBe(words);
      unmount();
    }
  });

  it("says a copy that the drive did not give a file in the sheets' sentence, and a folder not all there in its own", async () => {
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "import", reason: "operation", cause: "unreadable" },
      ],
    });
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(failure()).toBe(
      "Couldn't bring in your vault. The folder you chose stays as it is. The drive didn't give VibeField one of the files. Check the drive, then try again.",
    );
  });

  it("says History already set up on this Mac when the folder is chosen, before anything pauses, and as the import it stops", async () => {
    const history = "History is already set up on this Mac, so an export can't be brought in.";
    // a person who brought their history in, then went back to Storage: the folder is refused as it is chosen
    const chosen = fixtureVaultDoor({ choice: { state: "refused", reason: "history-set-up" } });
    await step({ door: chosen.door });
    await press(card("Import an existing vault"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe(history);
    expect(chosen.asked.some((asked) => asked.startsWith("import"))).toBe(false);
    unmount();
    // set up between the choice and the import: the copy refuses with the same cause, never the vault's
    const stopped = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "import", reason: "operation", cause: "history-set-up" },
      ],
    });
    await step({ door: stopped.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(failure()).toBe(
      `Couldn't bring in your vault. The folder you chose stays as it is. ${history}`,
    );
  });
});

describe("a window made again after the work (W6)", () => {
  it("reads an import that finished under the read before the first pane, records it, never draws the step, and dismisses it", async () => {
    const vault = fixtureVaultDoor({ statuses: [FIXTURE_IMPORTED] });
    host(vault.door);
    const fieldd = client();
    const onDone = vi.fn();
    show(
      <FielddProvider client={fieldd}>
        <StorageWizardPane onDone={onDone} resumed />
      </FielddProvider>,
    );
    // before main answers: the read before the first pane, never the step
    expect(holdLine()).toBe("Getting your field ready…");
    expect(title()).toBe("");
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
    expect(vault.asked).toContain("dismiss");
  });

  it("keeps main's outcome where the ledger would not record it, so the next start reads it again", async () => {
    const vault = fixtureVaultDoor({ statuses: [FIXTURE_IMPORTED] });
    host(vault.door);
    const fieldd = client();
    fieldd.request.mockRejectedValue(new Error("fieldd is restarting"));
    show(
      <FielddProvider client={fieldd}>
        <StorageWizardPane onDone={vi.fn()} resumed />
      </FielddProvider>,
    );
    await settle();
    expect(vault.asked).not.toContain("dismiss");
  });

  it("shows the step with what went wrong when the work it reads failed", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "failed", action: "import", reason: "verification" }],
    });
    const { onDone } = await step({ door: vault.door, resumed: true });
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe("Couldn't bring in your vault. The folder you chose stays as it is.");
    expect(vault.asked).toContain("dismiss");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("holds again on work still running, where it cannot know a move's destination", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({
      statuses: [{ ...FIXTURE_MOVING, done: 1e9, total: 2e9 }, FIXTURE_MOVED],
    });
    const { onDone } = await step({ door: vault.door, resumed: true });
    expect(holdLine()).toBe("Moving your vault…");
    expect(holdSub()).toBe(ofWords(1e9, 2e9));
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("walked into, takes no outcome kept from before as its own, and leaves it to be said where it belongs", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "failed", action: "move", reason: "space" }],
    });
    const { onDone } = await step({ door: vault.door });
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBeNull();
    expect(vault.asked).not.toContain("dismiss");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("entered here, leaves another operation's outcome to Settings", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "failed", action: "export", reason: "space" }],
    });
    const { onDone } = await step({ door: vault.door, resumed: true });
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBeNull();
    expect(vault.asked).not.toContain("dismiss");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows the step once main has not answered for the wizard's own beat", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({});
    await step({
      door: (request) =>
        request.action === "status"
          ? new Promise<VaultResult>(() => undefined)
          : vault.door(request),
      resumed: true,
    });
    expect(holdLine()).toBe("Getting your field ready…");
    await act(async () => vi.advanceTimersByTime(1_200));
    expect(title()).toBe("Your data, in one local vault.");
  });
});

/** The same root, drawn again with `element`: a parent's render, as the wizard's own body renders again. */
function rerender(element: ReactElement): void {
  act(() =>
    root?.render(
      <WizardShellView dark={false} onToggleTheme={() => undefined}>
        {element}
      </WizardShellView>,
    ),
  );
}

describe("main's drives and refs, as real main answers them", () => {
  it("asks for the drives once, keeps both cards through a render of the wizard, and Continue on the vault's drive moves nothing", async () => {
    // real main mints new refs at every list
    const vault = fixtureVaultDoor({ mint: true });
    host(vault.door);
    const fieldd = client();
    const onDone = vi.fn();
    const pane = (): ReactElement => (
      <FielddProvider client={fieldd}>
        <StorageWizardPane onDone={(end) => onDone(end)} onBack={() => undefined} />
      </FielddProvider>
    );
    show(pane());
    await settle();
    // the wizard draws again with a new onDone, as its subscriptions and the boot do
    rerender(pane());
    await settle();
    rerender(pane());
    await settle();
    expect(vault.asked.filter((asked) => asked === "drives")).toHaveLength(1);
    expect(card("Choose the drive").textContent).toContain("This Mac · 212 GB free");
    expect(card("Import an existing vault")).toBeDefined();
    await press(button("Continue"));
    expect(vault.asked.some((asked) => asked.startsWith("move"))).toBe(false);
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
  });
});

describe("main answers an operation only once it has ended", () => {
  it("holds from the press, polls where the move stands, and leaves no Back to press", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({
      settles: "at the end",
      statuses: [
        { state: "idle" },
        { state: "running", action: "move", phase: "pausing", cancellable: false },
        FIXTURE_MOVING,
        FIXTURE_MOVED,
      ],
    });
    const { fieldd, onDone } = await step({ door: vault.door });
    await moveToStudio();
    // main has answered nothing yet: the press itself holds
    expect(holdLine()).toBe("Moving your vault to Studio SSD…");
    expect(Array.from(at().querySelectorAll("button")).map((b) => b.textContent)).not.toContain(
      "Back",
    );
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdLine()).toBe("Moving your vault to Studio SSD…");
    expect(holdSub()).toBe("");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdSub()).toBe("0.4 of 1.2 GB");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("holds an import from the press, and an idle read before main starts it does not let the hold go", async () => {
    vi.useFakeTimers();
    const vault = fixtureVaultDoor({
      settles: "at the end",
      statuses: [{ state: "idle" }, { state: "idle" }, FIXTURE_IMPORTING, FIXTURE_IMPORTED],
    });
    const { fieldd, onDone } = await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(holdLine()).toBe("Bringing in your vault…");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdLine()).toBe("Bringing in your vault…");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdSub()).toBe("52.9 of 84 GB");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
  });
});

describe("where main says the services did not come back", () => {
  it("says the sheets' sentence with Try again, writes nothing, and goes on as a finished import once they start", async () => {
    const vault = fixtureVaultDoor({
      // once main has started the services, what it keeps of the import says so
      statuses: [
        { state: "idle" },
        { state: "finished", action: "import", restarted: false },
        FIXTURE_IMPORTED,
      ],
    });
    let started: () => void = () => undefined;
    const replaceRenderer = vi.fn(
      () =>
        new Promise<unknown>((resolve) => {
          started = () => resolve({ replacing: true });
        }),
    );
    const { fieldd, onDone } = await step({ door: vault.door, replaceRenderer });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe(NOT_RESTARTED);
    expect(failure()).toMatch(/^VibeField's services didn't start again\./u);
    expect(answered(fieldd)).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
    expect(vault.asked).not.toContain("dismiss");
    // what was done is done: no card offers to move or import again
    expect(at().querySelectorAll(".vf-storage-choice")).toHaveLength(0);
    // Try again is the status line's act: main starts the services for the person
    await press(button("Try again"));
    expect(replaceRenderer).toHaveBeenCalledExactlyOnceWith("field-service");
    expect(button("Try again").disabled).toBe(true);
    await act(async () => started());
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
    expect(vault.asked.at(-1)).toBe("dismiss");
  });

  it("offers Try again on a stop on restart too, keeps it with main until they start, then says main's word", async () => {
    const replaceRenderer = vi.fn(async () => ({ replacing: true }));
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "move", reason: "restart" },
        // the move itself was stopped: once the services start, main says so
        { state: "cancelled", action: "move" },
      ],
    });
    const { fieldd, onDone } = await step({ door: vault.door, replaceRenderer });
    await moveToStudio();
    expect(failure()).toBe(NOT_RESTARTED);
    expect(vault.asked).not.toContain("dismiss");
    await press(button("Try again"));
    expect(replaceRenderer).toHaveBeenCalledExactlyOnceWith("field-service");
    expect(failure()).toBeNull();
    expect(title()).toBe("Your data, in one local vault.");
    expect(vault.asked.at(-1)).toBe("dismiss");
    expect(answered(fieldd)).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("says what the work stopped on first beside the services, never losing an unsure end's word", async () => {
    const unsure =
      "Couldn't check that your vault came in. Leave the folder you chose as it is until you check it in Settings → Storage.";
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "import", reason: "restart", first: "operation" },
        { state: "failed", action: "import", reason: "operation" },
      ],
    });
    const { fieldd, onDone } = await step({
      door: vault.door,
      replaceRenderer: vi.fn(async () => ({ replacing: true })),
    });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(failure()).toBe(`${unsure} ${NOT_RESTARTED}`);
    expect(vault.asked).not.toContain("dismiss");
    // the services start: main's word is how the import itself ended, left with main for the window made again
    await press(button("Try again"));
    expect(failure()).toBe(unsure);
    expect(vault.asked).not.toContain("dismiss");
    expect(Array.from(at().querySelectorAll("button")).map((b) => b.textContent)).not.toContain(
      "Try again",
    );
    // where no window is made again, Continue dismisses it once the step is recorded
    await press(button("Continue"));
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
    expect(vault.asked.at(-1)).toBe("dismiss");
    unmount();
    // a window made again while the services are down says both, and dismisses nothing
    const kept = fixtureVaultDoor({
      statuses: [{ state: "failed", action: "import", reason: "restart", first: "operation" }],
    });
    await step({ door: kept.door, resumed: true });
    expect(failure()).toBe(`${unsure} ${NOT_RESTARTED}`);
    expect(kept.asked).not.toContain("dismiss");
  });

  it("records the step on Continue while the line is the services', and asks no second move of the drive still picked", async () => {
    for (const first of [undefined, "operation", "sessions"] as const) {
      const kept: VaultResult = {
        state: "failed",
        action: "move",
        reason: "restart",
        ...(first === undefined ? {} : { first }),
      };
      const vault = fixtureVaultDoor({ mint: true, statuses: [{ state: "idle" }, kept] });
      const { fieldd, onDone } = await step({ door: vault.door });
      await moveToStudio();
      expect(failure()).toContain(NOT_RESTARTED);
      // the drive picked stays picked in main's new list
      expect(card("Choose the drive").textContent).toContain("Studio SSD");
      await press(button("Continue"));
      expect([first, vault.asked.filter((asked) => asked.startsWith("move"))]).toEqual([
        first,
        [`move ${FIXTURE_STUDIO_SSD.ref}1`],
      ]);
      expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
      expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
      expect(vault.asked.at(-1)).toBe("dismiss");
      unmount();
    }
  });

  it("keeps Back waiting while main keeps the outcome, so a step left and come back to never forgets it", async () => {
    const cases: readonly VaultResult[] = [
      { state: "finished", action: "import", restarted: false },
      { state: "failed", action: "import", reason: "restart", first: "operation" },
    ];
    for (const kept of cases) {
      const vault = fixtureVaultDoor({ statuses: [{ state: "idle" }, kept] });
      await step({ door: vault.door });
      expect(button("Back").disabled).toBe(false);
      await press(card("Import an existing vault"));
      await press(button("Import"));
      expect(failure()).toContain(NOT_RESTARTED);
      expect(button("Back").disabled).toBe(true);
      unmount();
    }
    // a failure main no longer keeps lets Back go
    const said = fixtureVaultDoor({
      statuses: [{ state: "idle" }, { state: "failed", action: "import", reason: "verification" }],
    });
    await step({ door: said.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(said.asked.at(-1)).toBe("dismiss");
    expect(button("Back").disabled).toBe(false);
  });

  it("stands again for another Try again where main could not start them, and without the act says the words alone", async () => {
    const statuses: VaultResult[] = [
      { state: "idle" },
      { state: "finished", action: "move", restarted: false },
    ];
    const replaceRenderer = vi.fn(async () => {
      throw new Error("the field service did not start");
    });
    const { onDone } = await step({
      door: fixtureVaultDoor({ statuses }).door,
      replaceRenderer,
    });
    await moveToStudio();
    expect(failure()).toBe(NOT_RESTARTED);
    await press(button("Try again"));
    expect(button("Try again").disabled).toBe(false);
    expect(failure()).toBe(NOT_RESTARTED);
    expect(onDone).not.toHaveBeenCalled();
    unmount();
    // a window with no such door: the words, and Continue records what was done
    const vault = fixtureVaultDoor({ statuses });
    const alone = await step({ door: vault.door });
    await moveToStudio();
    expect(failure()).toBe(NOT_RESTARTED);
    expect(Array.from(at().querySelectorAll("button")).map((b) => b.textContent)).not.toContain(
      "Try again",
    );
    await press(button("Continue"));
    expect(vault.asked.some((asked) => asked === `move ${FIXTURE_STUDIO_SSD.ref}`)).toBe(true);
    expect(answered(alone.fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(alone.onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });
});

describe("an import that left setup files out", () => {
  const note = (): string[] =>
    Array.from(at().querySelectorAll(".vf-storage-left p")).map((line) => line.textContent ?? "");

  it("holds on the step's Done face, names each file and where they stay, and Continue records it", async () => {
    const vault = fixtureVaultDoor({ statuses: [{ state: "idle" }, FIXTURE_IMPORTED_LEFT_OUT] });
    const { fieldd, onDone } = await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(note()).toEqual([
      "3 files weren't brought in.",
      "sparks/vela",
      "They stay in the folder you chose.",
    ]);
    await press(button("Show"));
    expect(note()).toEqual([
      "3 files weren't brought in.",
      "sparks/vela",
      "skills/default/tidy",
      "and 1 more",
      "They stay in the folder you chose.",
    ]);
    // the work is done: no card offers it again, nothing is written yet, and Back waits
    expect(at().querySelectorAll(".vf-storage-choice")).toHaveLength(0);
    expect(failure()).toBeNull();
    expect(button("Back").disabled).toBe(true);
    expect(answered(fieldd)).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
    expect(vault.asked).not.toContain("dismiss");
    await press(button("Continue"));
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
    expect(vault.asked.at(-1)).toBe("dismiss");
  });

  it("holds the same for an import that switched but gave no answer, whose setup the restart's settling placed", async () => {
    // main knows only that it finished, and names what the settling could not place
    const unanswered: VaultResult = {
      state: "finished",
      action: "import",
      restarted: true,
      unplaced: { total: 1, items: ["sparks/vela"] },
    };
    const vault = fixtureVaultDoor({ statuses: [{ state: "idle" }, unanswered] });
    const { fieldd, onDone } = await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(note()).toEqual([
      "1 file wasn't brought in.",
      "sparks/vela",
      "It stays in the folder you chose.",
    ]);
    expect(onDone).not.toHaveBeenCalled();
    await press(button("Continue"));
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
  });

  it("holds the same in a window made again, and beside services that didn't start again", async () => {
    const kept = fixtureVaultDoor({ statuses: [FIXTURE_IMPORTED_LEFT_OUT] });
    const { onDone } = await step({ door: kept.door, resumed: true });
    expect(note()[0]).toBe("3 files weren't brought in.");
    expect(onDone).not.toHaveBeenCalled();
    expect(kept.asked).not.toContain("dismiss");
    unmount();
    const down = fixtureVaultDoor({
      statuses: [{ ...FIXTURE_IMPORTED_LEFT_OUT, restarted: false } as VaultResult],
    });
    await step({ door: down.door, resumed: true });
    expect(failure()).toBe(NOT_RESTARTED);
    expect(note()[0]).toBe("3 files weren't brought in.");
    unmount();
    // one file is said as one
    const one = fixtureVaultDoor({
      statuses: [
        {
          ...FIXTURE_IMPORTED_LEFT_OUT,
          unplaced: { total: 1, items: ["agents/profiles.json"] },
        } as VaultResult,
      ],
    });
    await step({ door: one.door, resumed: true });
    expect(note()).toEqual([
      "1 file wasn't brought in.",
      "agents/profiles.json",
      "It stays in the folder you chose.",
    ]);
    expect(Array.from(at().querySelectorAll("button")).map((b) => b.textContent)).not.toContain(
      "Show",
    );
  });
});

describe("a move or an import that stopped on a cause main names", () => {
  it("says the sheets' sentence for the cause after what failed and what is still true, one event one way", async () => {
    const cases: ReadonlyArray<readonly [VaultResult, string]> = [
      [
        // a drive that holds a vault's folder from an earlier use
        { state: "failed", action: "move", reason: "destination", cause: "taken" },
        "Couldn't move your vault. It's still on This Mac. A folder of that name is already on that drive. Move or rename it, then try again.",
      ],
      [
        // a file of the person's that kept changing, which main names: no "still" where main could not tell
        {
          state: "failed",
          action: "move",
          reason: "operation",
          cause: "writing",
          file: "scraper/run.log",
        },
        "Couldn't move your vault. A file kept changing while it was copied. Stop the program that writes it, then try again. scraper/run.log",
      ],
      [
        // a new person meets none of VibeField's own words: History's cause is said as what failed alone
        { state: "failed", action: "move", reason: "verification", cause: "history" },
        "Couldn't move your vault. It's still on This Mac.",
      ],
      [
        // someone bringing a vault in knows them
        { state: "failed", action: "import", reason: "verification", cause: "history" },
        "Couldn't bring in your vault. The folder you chose stays as it is. VibeField couldn't check your History, so it stopped.",
      ],
    ];
    for (const [stopped, words] of cases) {
      await step({ door: fixtureVaultDoor({ statuses: [{ state: "idle" }, stopped] }).door });
      if (stopped.state === "failed" && stopped.action === "move") await moveToStudio();
      else {
        await press(card("Import an existing vault"));
        await press(button("Import"));
      }
      expect(failure()).toBe(words);
      unmount();
    }
  });
});

describe("a move or an import main can't take now", () => {
  it("says so in plain words where it was asked, and lets the hold go", async () => {
    const unavailable: Door = async (request) =>
      request.action === "move" || request.action === "import"
        ? { state: "unavailable" }
        : fixtureVaultDoor({}).door(request);
    const { onDone } = await step({ door: unavailable });
    await moveToStudio();
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe("Moving your vault isn't available right now.");
    expect(button("Continue").disabled).toBe(false);
    unmount();
    await step({ door: unavailable });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe("Importing a vault isn't available right now.");
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("what an import says when it can't go on", () => {
  it("says a folder main could not check, and a main that cannot import now", async () => {
    await step({
      door: fixtureVaultDoor({ choice: { state: "failed", reason: "verification" } }).door,
    });
    await press(card("Import an existing vault"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(failure()).toBe("Couldn't read that folder.");
    unmount();
    await step({ door: fixtureVaultDoor({ choice: { state: "unavailable" } }).door });
    await press(card("Import an existing vault"));
    expect(failure()).toBe("Importing a vault isn't available right now.");
  });

  it("says a vault no longer empty as the import it stops, in the sheets' sentence for that cause", async () => {
    const vault = fixtureVaultDoor({
      statuses: [
        { state: "idle" },
        { state: "failed", action: "import", reason: "verification", cause: "not-empty" },
      ],
    });
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(failure()).toBe(
      "Couldn't bring in your vault. The folder you chose stays as it is. Your vault already holds something, so an export can't be brought into it.",
    );
  });

  it("comes back to the aside with the room in the attention ink and Import waiting, where main finds too little room", async () => {
    const vault = fixtureVaultDoor({
      statuses: [{ state: "idle" }, { state: "failed", action: "import", reason: "space" }],
    });
    await step({ door: vault.door });
    await press(card("Import an existing vault"));
    expect(button("Import").disabled).toBe(false);
    await press(button("Import"));
    expect(title()).toBe("Import an existing vault.");
    expect(at().querySelector(".vf-storage-room-line")?.hasAttribute("data-attention")).toBe(true);
    expect(button("Import").disabled).toBe(true);
    // another drive is another question
    await press(button("Back to Storage"));
    await press(card("Choose the drive"));
    await press(
      Array.from(
        at().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      )[1] as HTMLButtonElement,
    );
    await press(button("Back to Storage"));
    await press(card("Import an existing vault"));
    expect(button("Import").disabled).toBe(false);
  });
});

describe("the drives by the keyboard", () => {
  it("is one Tab stop the arrow keys move along, picking each drive that can hold a vault and reading the one that can't", async () => {
    await step({ door: fixtureVaultDoor({}).door });
    await press(card("Choose the drive"));
    const rows = (): HTMLButtonElement[] =>
      Array.from(at().querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(rows().map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    const key = async (target: HTMLElement, name: string): Promise<void> => {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
      });
    };
    act(() => rows()[0]?.focus());
    await key(rows()[0] as HTMLButtonElement, "ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    expect(rows().map((row) => row.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    // the drive that can't hold a vault takes the focus, so its reason is read, and is never picked
    await key(rows()[1] as HTMLButtonElement, "ArrowDown");
    expect(document.activeElement).toBe(rows()[2]);
    expect(rows().map((row) => row.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    await press(rows()[2] as HTMLButtonElement);
    expect(rows()[1]?.getAttribute("aria-checked")).toBe("true");
    // round to the first again, and up
    await key(rows()[2] as HTMLButtonElement, "ArrowDown");
    expect(document.activeElement).toBe(rows()[0]);
    expect(rows()[0]?.getAttribute("aria-checked")).toBe("true");
    await key(rows()[0] as HTMLButtonElement, "ArrowUp");
    expect(document.activeElement).toBe(rows()[2]);
  });
});
