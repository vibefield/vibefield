// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { VaultSetupStatus } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardShellView } from "../src/boot/onboarding/wizard-ui";
import {
  FIXTURE_IMPORT,
  FIXTURE_IMPORTING,
  FIXTURE_STUDIO_SSD,
  FIXTURE_THIS_MAC,
  FIXTURE_THIS_MAC_LOW,
  fixtureVaultSetup,
} from "../src/design-system/storage-setup-fixtures";
import { type FieldHost, type FieldVaultSetupHost, setHost } from "../src/host";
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

function host(vaultSetup?: FieldVaultSetupHost): void {
  setHost({
    logger: noopLogger,
    getConnection: async () => ({ port: 1, token: "test" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    ...(vaultSetup === undefined ? {} : { vaultSetup }),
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
    for (let hop = 0; hop < 6; hop += 1) await Promise.resolve();
  });
}

async function step(options: {
  door?: FieldVaultSetupHost;
  resumed?: boolean;
}): Promise<{ fieldd: ReturnType<typeof client>; onDone: ReturnType<typeof vi.fn> }> {
  host(options.door);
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
function button(label: string): HTMLButtonElement {
  const found = Array.from(at().querySelectorAll("button")).find(
    (candidate) =>
      candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no button "${label}" in: ${at().textContent}`);
  return found;
}
const card = (title: string): HTMLButtonElement => {
  const found = Array.from(at().querySelectorAll<HTMLButtonElement>(".vf-storage-card")).find(
    (candidate) => candidate.querySelector(".vf-storage-card-title")?.textContent === title,
  );
  if (found === undefined) throw new Error(`no card "${title}"`);
  return found;
};
async function press(target: HTMLButtonElement): Promise<void> {
  await act(async () => target.click());
  await settle();
}
const answered = (fieldd: ReturnType<typeof client>): unknown[] =>
  fieldd.request.mock.calls.filter(([method]) => method === "setup.answer").map(([, p]) => p);

describe("the Storage step, its words and its two choices", () => {
  it("says where your data lives in a new person's words, and without main's doors shows This Mac and Continue", async () => {
    const { fieldd, onDone } = await step({});
    expect(title()).toBe("Your data, in one local vault.");
    expect(at().textContent).toContain(
      "All your data in VibeField is kept together, locally and safe.",
    );
    expect(at().textContent).toContain("You can move it later in Settings → Storage.");
    expect(at().querySelector(".vf-pour-plate")?.textContent).toBe("This Mac");
    // a card whose door main does not offer is not drawn
    expect(at().querySelectorAll(".vf-storage-card")).toHaveLength(0);
    expect(at().textContent).not.toMatch(/\bboards?\b|\bsparks?\b|your work/iu);
    await press(button("Continue"));
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
  });

  it("offers both choices in a row with the drive's room under the first, and Continue keeps the vault where it is", async () => {
    const door = fixtureVaultSetup({});
    const { fieldd, onDone } = await step({ door });
    expect(card("Choose the drive").textContent).toContain("This Mac · 212 GB free");
    expect(card("Import an existing vault").textContent).toContain("Choose its folder");
    const room = at().querySelector(".vf-storage-room");
    expect(room?.textContent).toBe("Pick one with lots of free space.Agents make a lot of data.");
    expect(room?.hasAttribute("data-attention")).toBe(false);
    await press(button("Continue"));
    expect(door.asked.some((asked) => asked.startsWith("use "))).toBe(false);
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("answered");
  });

  it("says little room in the attention ink, and Continue still works (AO-L3)", async () => {
    const door = fixtureVaultSetup({ drives: [FIXTURE_THIS_MAC_LOW, FIXTURE_STUDIO_SSD] });
    const { onDone } = await step({ door });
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
    const door = fixtureVaultSetup({});
    await step({ door });
    const opener = card("Choose the drive");
    await press(opener);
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
    // a drive that can't hold a vault is off, with its reason
    expect(rows[2]?.disabled).toBe(true);
    expect(rows[2]?.textContent).toContain(
      "Can't hold a vault: it's formatted for moving files between computers.",
    );
    // the bar says how full: This Mac's 282 of 494 GB in use
    const used = rows[0]?.querySelector<HTMLElement>(".vf-storage-bar > span")?.style.width;
    expect(Number.parseFloat(used ?? "")).toBeCloseTo((282 / 494) * 100);
    await press(rows[1] as HTMLButtonElement);
    expect(rows[1]?.getAttribute("aria-checked")).toBe("true");
    expect(rows[1]?.textContent).toContain("Keep it connected while VibeField is open.");
    // one way back: the foot's Back returns to the step, the pick kept and the focus on the card
    expect(at().textContent).not.toContain("Back to your vault");
    await press(button("Back to Storage"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(card("Choose the drive").textContent).toContain("Studio SSD · 412 GB free");
    expect(at().querySelector(".vf-storage-room")?.textContent).toBe(
      "Lots of room.Keep it connected while VibeField is open.",
    );
    expect(at().querySelector(".vf-pour-plate")?.textContent).toBe("Studio SSD");
    expect(document.activeElement).toBe(card("Choose the drive"));
  });

  it("moves the vault to the drive picked under a hold, and records the step when main says it finished", async () => {
    vi.useFakeTimers();
    const door = fixtureVaultSetup({
      statuses: [
        { state: "idle" },
        { state: "running", action: "use", phase: "pausing" },
        { state: "running", action: "use", phase: "writing", done: 0.4e9, total: 1.2e9 },
        { state: "idle", last: { action: "use", outcome: "finished" } },
      ],
    });
    const { fieldd, onDone } = await step({ door });
    await press(card("Choose the drive"));
    await press(
      Array.from(
        at().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      )[1] as HTMLButtonElement,
    );
    await press(button("Continue"));
    expect(door.asked).toContain(`use ${FIXTURE_STUDIO_SSD.ref}`);
    // a load: the logo and one line, no way out
    expect(holdLine()).toBe("Moving your vault to Studio SSD…");
    expect(at().querySelector(".vf-wizard-hold button")).toBeNull();
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(holdSub()).toBe("0.4 of 1.2 GB");
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered" }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("says a move that failed in the attention ink, with where the vault still is", async () => {
    const door = fixtureVaultSetup({
      statuses: [
        { state: "idle" },
        { state: "idle", last: { action: "use", outcome: "failed", reason: "space" } },
      ],
    });
    const { onDone } = await step({ door });
    await press(card("Choose the drive"));
    await press(
      Array.from(
        at().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      )[1] as HTMLButtonElement,
    );
    await press(button("Continue"));
    expect(title()).toBe("Your data, in one local vault.");
    const failure = at().querySelector('.vf-storage-failure[role="alert"]');
    expect(failure?.textContent).toBe("Couldn't move your vault. It's still on This Mac.");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("says main's refusal in words and moves nothing: a vault no longer empty, a drive gone, work already running", async () => {
    const cases: ReadonlyArray<readonly [VaultSetupStatus, string]> = [
      [
        { state: "refused", action: "use", reason: "not-empty" },
        "Your vault isn't empty any more, so setup can't move it or bring one in.",
      ],
      [{ state: "refused", action: "use", reason: "gone" }, "That drive isn't connected any more."],
      [
        { state: "refused", action: "use", reason: "busy" },
        "VibeField is already working on your vault. Try again in a moment.",
      ],
    ];
    for (const [answer, words] of cases) {
      const door = fixtureVaultSetup({ statuses: [{ state: "idle" }, answer] });
      const { onDone } = await step({ door });
      await press(card("Choose the drive"));
      await press(
        Array.from(
          at().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        )[1] as HTMLButtonElement,
      );
      await press(button("Continue"));
      expect(at().querySelector(".vf-storage-failure")?.textContent).toBe(words);
      expect(onDone).not.toHaveBeenCalled();
      act(() => root?.unmount());
      root = null;
      container?.remove();
      container = null;
    }
  });
});

describe("Import an existing vault, and the import", () => {
  it("reads the chosen folder in its owner's words, and where it goes, drawn", async () => {
    const door = fixtureVaultSetup({});
    await step({ door });
    await press(card("Import an existing vault"));
    expect(door.asked).toContain("choose-import");
    expect(title()).toBe("Import an existing vault.");
    expect(at().textContent).toContain("Nothing on this Mac changes until you press Import.");
    expect(at().querySelector(".vf-storage-folder")?.textContent).toBe(
      "VibeField Vault, 17 DecOn Archive Disk · 84 GBChoose another…",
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
    const vault = room?.querySelector<HTMLElement>("[data-vault]");
    expect(Number.parseFloat(vault?.style.width ?? "")).toBeCloseTo((84 / 494) * 100);
    expect(at().textContent).toContain("The folder you chose stays as it is.");
    expect(button("Import").disabled).toBe(false);
    await press(button("Back to Storage"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(document.activeElement).toBe(card("Import an existing vault"));
  });

  it("keeps Import off with too little room on the drive, the room line in the attention ink", async () => {
    const door = fixtureVaultSetup({ drives: [FIXTURE_THIS_MAC_LOW] });
    await step({ door });
    await press(card("Import an existing vault"));
    expect(button("Import").disabled).toBe(true);
    const room = at().querySelector(".vf-storage-room-line");
    expect(room?.hasAttribute("data-attention")).toBe(true);
    expect(room?.textContent).toBe("On This MacTakes 84 GB of 6.2 GB free");
  });

  it("brings the vault in under a hold, and records the step with its imported mark", async () => {
    vi.useFakeTimers();
    const door = fixtureVaultSetup({
      statuses: [
        { state: "idle" },
        FIXTURE_IMPORTING,
        { state: "idle", last: { action: "import", outcome: "finished" } },
      ],
    });
    const { fieldd, onDone } = await step({ door });
    await press(card("Import an existing vault"));
    await press(button("Import"));
    expect(door.asked).toContain(`import ${FIXTURE_IMPORT.source} ${FIXTURE_THIS_MAC.ref}`);
    expect(holdLine()).toBe("Bringing in your vault…");
    expect(holdSub()).toBe("52.9 of 84 GB");
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(answered(fieldd)).toEqual([{ step: "storage", state: "answered", imported: true }]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith("imported");
  });

  it("stays on the step for a folder put back, and says why a folder was refused", async () => {
    const put = fixtureVaultSetup({ choice: { state: "cancelled" } });
    await step({ door: put });
    await press(card("Import an existing vault"));
    expect(title()).toBe("Your data, in one local vault.");
    expect(at().querySelector(".vf-storage-failure")).toBeNull();
    act(() => root?.unmount());
    root = null;
    container?.remove();
    container = null;
    const refused = fixtureVaultSetup({ choice: { state: "refused", reason: "newer" } });
    await step({ door: refused });
    await press(card("Import an existing vault"));
    expect(at().querySelector(".vf-storage-failure")?.textContent).toBe(
      "That vault is from a newer VibeField.",
    );
  });
});

describe("a window made again after the work (W6)", () => {
  it("reads an import that finished under the read before the first pane, records it, and never draws the step", async () => {
    const door = fixtureVaultSetup({
      statuses: [{ state: "idle", last: { action: "import", outcome: "finished" } }],
    });
    host(door);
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
  });

  it("shows the step with what went wrong when the work it reads failed", async () => {
    const door = fixtureVaultSetup({
      statuses: [
        { state: "idle", last: { action: "import", outcome: "failed", reason: "verification" } },
      ],
    });
    const { onDone } = await step({ door, resumed: true });
    expect(title()).toBe("Your data, in one local vault.");
    expect(at().querySelector(".vf-storage-failure")?.textContent).toBe(
      "Couldn't bring in your vault. The folder you chose stays as it is.",
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it("holds again on work still running, where it cannot know a move's destination", async () => {
    vi.useFakeTimers();
    const door = fixtureVaultSetup({
      statuses: [
        { state: "running", action: "use", phase: "writing", done: 1e9, total: 2e9 },
        { state: "idle", last: { action: "use", outcome: "finished" } },
      ],
    });
    const { onDone } = await step({ door, resumed: true });
    expect(holdLine()).toBe("Moving your vault…");
    expect(holdSub()).toBe(ofWords(1e9, 2e9));
    await act(async () => vi.advanceTimersByTime(STORAGE_POLL_MS));
    await settle();
    expect(onDone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("walked into, takes no outcome kept from before as its own", async () => {
    const door = fixtureVaultSetup({
      statuses: [{ state: "idle", last: { action: "use", outcome: "failed", reason: "space" } }],
    });
    const { onDone } = await step({ door });
    expect(title()).toBe("Your data, in one local vault.");
    expect(at().querySelector(".vf-storage-failure")).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows the step once main has not answered for the wizard's own beat", async () => {
    vi.useFakeTimers();
    const door: FieldVaultSetupHost = {
      ...fixtureVaultSetup({}),
      status: () => new Promise<VaultSetupStatus>(() => undefined),
    };
    await step({ door, resumed: true });
    expect(holdLine()).toBe("Getting your field ready…");
    await act(async () => vi.advanceTimersByTime(1_200));
    expect(title()).toBe("Your data, in one local vault.");
  });
});
