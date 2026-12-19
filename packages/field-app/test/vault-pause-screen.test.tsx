// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FielddLinkUnavailable } from "@vibefield/contracts";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AwayDoors, AwayFace, AwayView, type AwayViewProps } from "../src/boot/AwayFace";
import { resetSwitchForTests } from "../src/boot/switch";
import type { FieldUserProfile } from "../src/host";
import {
  type PausedVault,
  pausedVault,
  pauseLine,
  pauseScreen,
  whenChecked,
} from "../src/vault-pause";

// THE VAULT'S PAUSE SCREEN (DESIGN.md §8, §9 "The vault's words while it is paused", added 2026-12-19): each cause's
// words from main's state as the contract's fixtures write it, and each act through the door the window has for it.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../contracts/fixtures");
const fixture = (name: string): PausedVault => {
  const parsed = FielddLinkUnavailable.parse(
    JSON.parse(readFileSync(join(FIXTURES, `fieldd-link-unavailable.${name}.json`), "utf8")),
  );
  const paused = pausedVault(parsed);
  if (paused === null) throw new Error(`${name} is no pause of the vault's`);
  return paused;
};
/** The fixtures' vault was measured at 2026-12-18 18:04 by this clock; "now" is the next afternoon. */
const CHECKED = new Date(2026, 11, 18, 18, 4).getTime();
const NOW = new Date(2026, 11, 19, 15, 0).getTime();
const at = (paused: PausedVault): PausedVault =>
  paused.vault === undefined || paused.vault.checkedAt === null
    ? paused
    : { ...paused, vault: { ...paused.vault, checkedAt: CHECKED } };
const clock = new Date(CHECKED).toLocaleTimeString(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  resetSwitchForTests();
  vi.restoreAllMocks();
});
const render = (node: ReactElement) => act(async () => root.render(node));
const text = () => container.textContent ?? "";
const buttons = () => Array.from(container.querySelectorAll("button"));
/** What a button says: its words, after the face a person's row carries. */
const says = (b: HTMLButtonElement) => b.lastChild?.textContent ?? "";
const button = (label: string): HTMLButtonElement => {
  const hit = buttons().find((b) => says(b) === label);
  if (hit === undefined) throw new Error(`no button says ${label}: ${buttons().map(says)}`);
  return hit;
};
const flush = () => act(async () => {});

describe("the vault's words while it is paused", () => {
  it("says which drive is not connected, what is on it, and its last size and when", () => {
    const screen = pauseScreen(at(fixture("vault-offline.away")), NOW);
    expect(screen).toEqual({
      headline: "Studio SSD isn’t connected",
      body: "Your boards, sparks, History and apps are in your vault, on Studio SSD. Connect it to open them.",
      hint: "If you renamed your vault’s drive or moved its folder, name the drive Studio SSD again or put the folder VibeField Vault back where it was, then choose Reconnect.",
      last: `78.1 GB when last checked, yesterday at ${clock}`,
      acts: [
        { kind: "retry", label: "Reconnect", working: "Reconnecting…" },
        { kind: "unshare", label: "Stop sharing links…", working: "Stopping…" },
      ],
      others: true,
    });
  });

  it("never says a drive is not connected when it is, or when none can be named", () => {
    const away = at(fixture("vault-offline.away"));
    const here = pauseScreen({ ...away, vault: { ...away.vault!, present: true } }, NOW);
    expect(here?.headline).toBe("VibeField can’t open your vault");
    expect(here?.body).toBe(
      "Your boards, sparks, History and apps are in your vault, on Studio SSD. Its folder isn’t there, or it changed.",
    );
    expect(here?.acts[0]).toMatchObject({ kind: "retry", label: "Check again" });
    expect(here?.hint).toBe(
      "If you renamed your vault’s drive or moved its folder, name the drive Studio SSD again or put the folder VibeField Vault back where it was, then choose Check again.",
    );
    const unnamed = pauseScreen({ ...away, vault: { ...away.vault!, drive: null } }, NOW);
    expect(unnamed?.body).toBe(
      "Your boards, sparks, History and apps are in your vault. Its folder isn’t there, or it changed.",
    );
    // main could say nothing of the vault: the same honest words, and no size
    const bare = pauseScreen(fixture("vault-offline"), NOW);
    expect(bare?.headline).toBe("VibeField can’t open your vault");
    expect(bare?.last).toBeNull();
    expect(bare?.hint).toBe(
      "If you moved or renamed your vault’s folder, put it back where it was, then choose Check again.",
    );
    // each shape of the folder's name. A name a person gave it is said:
    expect(pauseScreen(away, NOW)?.hint).toBe(
      "If you renamed your vault’s drive or moved its folder, name the drive Studio SSD again or put the folder VibeField Vault back where it was, then choose Reconnect.",
    );
    // a number is a name VibeField gave it, and a folder main could not name has none: the drive's name alone
    const unnamedFolder =
      "If you renamed your vault’s drive or moved its folder, name the drive Studio SSD again or put its folder back where it was, then choose Reconnect.";
    for (const folder of ["1", "17", "0042", null]) {
      const screen = pauseScreen({ ...away, vault: { ...away.vault!, folder } }, NOW);
      expect(screen?.hint, String(folder)).toBe(unnamedFolder);
    }
    // a name that only begins or ends with digits is a person's
    for (const folder of ["2026 Vault", "Vault 2", "1a"]) {
      const screen = pauseScreen({ ...away, vault: { ...away.vault!, folder } }, NOW);
      expect(screen?.hint, folder).toContain(`put the folder ${folder} back where it was`);
    }
    for (const screen of [here, unnamed, bare]) expect(screen?.headline).not.toContain("connected");
  });

  it("says a check of its own that did not finish as that, and nothing of a drive or a folder", () => {
    const unchecked = pauseScreen(fixture("vault-offline.unchecked"), NOW);
    expect(unchecked).toEqual({
      headline: "VibeField couldn’t check your vault",
      body: "It checks your vault before it opens it, and that check didn’t finish, so your vault stays closed. Nothing in it was changed.",
      hint: null,
      last: null,
      acts: [{ kind: "retry", label: "Check again", working: "Checking…" }],
      others: true,
    });
    expect(JSON.stringify(unchecked)).not.toMatch(/folder|drive|connected|put it back/);
    // whatever else main could say of the vault, the check's own failure is what stopped the start
    const away = at(fixture("vault-offline.away"));
    expect(pauseScreen({ ...away, unchecked: true }, NOW)?.headline).toBe(
      "VibeField couldn’t check your vault",
    );
    expect(pauseLine(fixture("vault-offline.unchecked"))).toEqual({
      text: "VibeField couldn’t check your vault, so it stays closed. Your field stays in this window and is saved when your vault opens again.",
      action: "Check again",
    });
  });

  it("says a different drive, and never an unmeasured vault as a size", () => {
    const wrong = pauseScreen(at(fixture("vault-wrong-drive")), NOW);
    expect(wrong?.headline).toBe("This isn’t your vault’s drive");
    expect(wrong?.body).toBe(
      "A drive named Studio SSD is connected, but it isn’t the one your vault is on. VibeField won’t write to it.",
    );
    expect(wrong?.last).toBe(`Your vault: Studio SSD, 78.1 GB, last checked yesterday at ${clock}`);
    expect(wrong?.others).toBe(false);
    expect(wrong?.hint).toBe(
      "If you renamed your vault’s drive or moved its folder, name the drive Studio SSD again or put the folder VibeField Vault back where it was, then choose Check again.",
    );
    expect(wrong?.acts.map((a) => a.label)).toEqual(["Check again"]);
    const never = { drive: null, folder: "17", present: true, bytes: null, checkedAt: null };
    const unnamed = pauseScreen({ ...fixture("vault-wrong-drive"), vault: never }, NOW);
    expect(unnamed?.body).toBe(
      "The drive that’s connected isn’t the one your vault is on. VibeField won’t write to it.",
    );
    expect(unnamed?.last).toBeNull();
    // with no drive to name, the folder is not named either: its own name says nothing without the drive's
    expect(unnamed?.hint).toBe(
      "If you moved or renamed your vault’s folder, put it back where it was, then choose Check again.",
    );
    expect(`${unnamed?.headline} ${unnamed?.body} ${unnamed?.hint}`).not.toMatch(/\d|null/);
  });

  it("says a sudden stop by what the check after a restart found", () => {
    const unclean = fixture("vault-unclean");
    const restart = pauseScreen(unclean, NOW);
    expect(restart).toMatchObject({
      headline: "VibeField stopped suddenly last time",
      body: "Your data is safe, but your vault is still marked as in use. Restart this Mac, then open VibeField: it finishes the check by itself.",
      last: null,
      acts: [{ kind: "quit", label: "Quit VibeField" }],
    });
    const found = (recovery: "running" | "unproven") =>
      pauseScreen({ ...unclean, vault: { ...unclean.vault!, recovery } }, NOW);
    expect(found("running")?.body).toBe(
      "Your data is safe, but your vault is still marked as in use, and VibeField couldn’t confirm that nothing from before is still using it. Restart this Mac, then open VibeField.",
    );
    // the check could not rule it out; it never says VibeField was running
    expect(found("running")?.body).not.toMatch(/was (?:still )?running/);
    expect(found("running")?.acts.map((a) => a.kind)).toEqual(["quit"]);
    // nothing a person can press opens a vault whose check did not pass
    expect(found("unproven")?.body).toBe(
      "Your data is safe, but your vault is still marked as in use, and VibeField can’t tell by itself that nothing is using it, so it won’t open your vault.",
    );
    // the same check may be tried again, which opens nothing it would not have opened
    expect(found("unproven")?.acts).toEqual([
      { kind: "retry", label: "Check again", working: "Checking…" },
    ]);
    // a restart mends it, not a place: no way back is said
    for (const screen of [restart, found("running"), found("unproven")])
      expect(screen?.hint).toBeNull();
    // no reason given: the restart's words, which are true of every such stop
    expect(pauseScreen({ service: "fieldd", state: "vault-unclean" }, NOW)?.body).toBe(
      restart?.body,
    );
  });

  it("offers an update for a copy of VibeField that cannot open the vault, and keeps a sentence for the rest", () => {
    expect(pauseScreen(fixture("vault-incompatible"), NOW)).toMatchObject({
      headline: "This VibeField can’t open your vault",
      acts: [{ kind: "update", label: "Check for updates" }],
    });
    for (const name of ["vault-busy", "vault-maintenance", "vault-private"]) {
      expect(pauseScreen(fixture(name), NOW)).toBeNull();
      expect(pauseLine(fixture(name)).text).toMatch(/vault/i);
    }
    for (const name of ["recovering", "crash-loop", "unresponsive"]) {
      const state = FielddLinkUnavailable.parse(
        JSON.parse(readFileSync(join(FIXTURES, `fieldd-link-unavailable.${name}.json`), "utf8")),
      );
      expect(pausedVault(state)).toBeNull();
    }
    expect(pausedVault(null)).toBeNull();
  });

  it("names no part of VibeField and no path on any screen", () => {
    const screens = [
      "vault-offline",
      "vault-offline.away",
      "vault-offline.unchecked",
      "vault-wrong-drive",
      "vault-unclean",
      "vault-incompatible",
    ].map((name) => JSON.stringify(pauseScreen(at(fixture(name)), NOW)));
    for (const said of screens) {
      expect(said).not.toMatch(/fieldd|daemon|writer|epoch|worker|lock|\/Volumes|vault-/i);
    }
  });

  it("says when the vault was last measured as a person would", () => {
    expect(whenChecked(new Date(2026, 11, 19, 9, 30).getTime(), NOW)).toMatch(/^today at /);
    expect(whenChecked(CHECKED, NOW)).toMatch(/^yesterday at /);
    expect(whenChecked(new Date(2026, 11, 12, 9, 30).getTime(), NOW)).toBe(
      `on ${new Date(2026, 11, 12).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
    );
    expect(whenChecked(new Date(2025, 11, 12, 9, 30).getTime(), NOW)).toContain("2025");
  });
});

const SCREEN = pauseScreen(at(fixture("vault-offline.away")), NOW)!;
const view = (over: Partial<AwayViewProps> = {}): ReactElement =>
  createElement(AwayView, {
    screen: SCREEN,
    doors: new Set(["retry", "unshare", "quit", "update"] as const),
    working: null,
    note: null,
    others: [],
    choosing: false,
    leaving: null,
    onAct: () => {},
    onChoose: () => {},
    onSwitch: () => {},
    ...over,
  });
const OTHERS = [
  { userId: "u2", name: "Ada", face: { emoji: "🦉" } },
  { userId: "u3", name: "Lin", face: { emoji: "🐙" } },
];

describe("the pause screen", () => {
  it("draws the cause, the vault's last size and the acts, the first as the lead", async () => {
    const onAct = vi.fn();
    await render(view({ onAct }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Studio SSD isn’t connected",
    );
    expect(text()).toContain("78.1 GB when last checked");
    expect(buttons().map(says)).toEqual(["Reconnect", "Stop sharing links…"]);
    expect(button("Reconnect").hasAttribute("data-lead")).toBe(true);
    // the way back is said, since no act finds a vault at a new place
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "put the folder VibeField Vault back where it was, then choose Reconnect.",
    );
    expect(text()).not.toContain("Locate");
    expect(button("Stop sharing links…").hasAttribute("data-lead")).toBe(false);
    await act(async () => button("Reconnect").click());
    expect(onAct).toHaveBeenCalledWith("retry");
    // alone on this Mac: no line for other people
    expect(text()).not.toContain("Other people");
  });

  it("draws no act this window has no door for, and says an act that runs in its own label", async () => {
    const unclean = pauseScreen(fixture("vault-unclean"), NOW)!;
    await render(view({ screen: unclean, doors: new Set(["retry"] as const) }));
    expect(buttons()).toEqual([]);
    await render(view({ doors: new Set(["retry"] as const) }));
    expect(buttons().map(says)).toEqual(["Reconnect"]);
    await render(view({ screen: unclean, working: "quit" }));
    expect(button("Quitting…").disabled).toBe(true);
    await render(view({ working: "retry", others: OTHERS }));
    expect(button("Reconnecting…").disabled).toBe(true);
    expect(button("Switch user").disabled).toBe(true);
    await render(view({ note: "VibeField is up to date." }));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "VibeField is up to date.",
    );
  });

  it("offers the other people on this Mac in the row's place, and only where the cause says so", async () => {
    const onChoose = vi.fn();
    const onSwitch = vi.fn();
    await render(view({ others: OTHERS, onChoose, onSwitch }));
    expect(text()).toContain("Other people on this Mac start as usual.");
    await act(async () => button("Switch user").click());
    expect(onChoose).toHaveBeenCalledWith(true);
    await render(view({ others: OTHERS, choosing: true, onChoose, onSwitch }));
    expect(buttons().map(says)).toEqual(["Ada", "Lin", "Back"]);
    await act(async () => button("Lin").click());
    expect(onSwitch).toHaveBeenCalledWith(OTHERS[1], button("Lin"));
    await act(async () => button("Back").click());
    expect(onChoose).toHaveBeenLastCalledWith(false);
    await render(view({ others: OTHERS, choosing: true, leaving: "u3" }));
    expect(buttons().every((b) => b.disabled)).toBe(true);
    // a cause that is the same for everyone on this Mac's drive draws no such line
    await render(view({ screen: pauseScreen(fixture("vault-unclean"), NOW)!, others: OTHERS }));
    expect(text()).not.toContain("Other people");
  });
});

const person = (userId: string, name: string, fuid: number): FieldUserProfile =>
  ({ userId, name, fuid, resident: true, onboarded: true }) as FieldUserProfile;
const face = (
  pause: PausedVault,
  doors: AwayDoors,
  over: { checking?: boolean; onRetry?: () => void } = {},
) =>
  createElement(AwayFace, {
    pause,
    checking: over.checking ?? false,
    doors,
    onRetry: over.onRetry ?? (() => {}),
    now: () => NOW,
  });

describe("the pause screen's acts", () => {
  it("starts VibeField again for Reconnect, and holds the row while that start is tried", async () => {
    const onRetry = vi.fn();
    await render(face(at(fixture("vault-offline.away")), {}, { onRetry }));
    await act(async () => button("Reconnect").click());
    expect(onRetry).toHaveBeenCalledTimes(1);
    await render(face(at(fixture("vault-offline.away")), {}, { onRetry, checking: true }));
    await act(async () => button("Reconnecting…").click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("asks main to stop the links, which asks and answers in its own box", async () => {
    const vaultMaintenance = vi.fn();
    await render(face(at(fixture("vault-offline.away")), { vaultMaintenance }));
    for (const answer of [
      { state: "done", action: "unshare" },
      { state: "cancelled" },
      { state: "failed", reason: "operation" },
    ] as const) {
      vaultMaintenance.mockResolvedValueOnce(answer);
      await act(async () => button("Stop sharing links…").click());
      await flush();
      expect(vaultMaintenance).toHaveBeenLastCalledWith({ action: "unshare" });
      // what happened is main's to say: the window adds no second sentence, and the row is the person's again
      expect(container.querySelector('[role="status"]')).toBeNull();
      expect(button("Stop sharing links…").disabled).toBe(false);
    }
    // a shell that cannot do it at all, or a door that failed: one line, none of the door's own words
    vaultMaintenance.mockResolvedValueOnce({ state: "unavailable" });
    await act(async () => button("Stop sharing links…").click());
    await flush();
    expect(text()).toContain("VibeField couldn’t stop your links. Try again.");
    vaultMaintenance.mockRejectedValueOnce(new Error("Storage needs the focused window"));
    await act(async () => button("Stop sharing links…").click());
    await flush();
    expect(text()).toContain("VibeField couldn’t stop your links. Try again.");
    expect(text()).not.toContain("focused");
    // no door, no act
    await render(face(at(fixture("vault-offline.away")), {}));
    expect(buttons().map(says)).toEqual(["Reconnect"]);
  });

  it("quits through the shell's door, and says so when the door fails", async () => {
    const quit = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("ipc"));
    await render(face(fixture("vault-unclean"), { quit }));
    await act(async () => button("Quit VibeField").click());
    await flush();
    expect(quit).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')).toBeNull();
    await act(async () => button("Quit VibeField").click());
    await flush();
    expect(text()).toContain("Couldn’t quit VibeField. Choose Quit from the VibeField menu.");
    expect(text()).not.toContain("ipc");
    // a window with no such door draws no such act
    await render(face(fixture("vault-unclean"), {}));
    expect(buttons()).toEqual([]);
  });

  it("checks for updates and says what the check found", async () => {
    const check = vi.fn();
    const updates = { check } as unknown as NonNullable<AwayDoors["updates"]>;
    await render(face(fixture("vault-incompatible"), { updates }));
    for (const [outcome, said] of [
      ["up-to-date", "VibeField is up to date."],
      ["found", "Found a newer VibeField."],
      ["held", "Found a newer VibeField."],
      ["busy", "Found a newer VibeField."],
      ["failed", "Couldn’t check for updates."],
    ] as const) {
      check.mockResolvedValueOnce({ outcome });
      await act(async () => button("Check for updates").click());
      await flush();
      expect(text()).toContain(said);
    }
    check.mockRejectedValueOnce(new Error("bridge"));
    await act(async () => button("Check for updates").click());
    await flush();
    expect(text()).toContain("Couldn’t check for updates.");
    expect(text()).not.toContain("bridge");
  });

  it("lists the other people on this Mac and leaves for the one chosen", async () => {
    const usersList = vi.fn().mockResolvedValue({
      attachedUserId: "u1",
      users: [person("u1", "Me", 1), person("u2", "Ada", 2)],
    });
    const usersSwitch = vi.fn().mockResolvedValue(person("u2", "Ada", 2));
    await render(face(at(fixture("vault-offline.away")), { usersList, usersSwitch }));
    await flush();
    await act(async () => button("Switch user").click());
    expect(buttons().map(says)).toEqual(["Ada", "Back"]);
    await act(async () => button("Ada").click());
    await flush();
    expect(usersSwitch).toHaveBeenCalledWith({ userId: "u2" });
    // the reload is the answer: the roster stays held and nothing is said
    expect(button("Ada").disabled).toBe(true);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("says a switch main refused, and gives the roster back", async () => {
    const usersList = vi.fn().mockResolvedValue({
      attachedUserId: "u1",
      users: [person("u1", "Me", 1), person("u2", "Ada", 2)],
    });
    const usersSwitch = vi.fn().mockRejectedValue(new Error("Finish the vault operation"));
    await render(face(at(fixture("vault-offline.away")), { usersList, usersSwitch }));
    await flush();
    await act(async () => button("Switch user").click());
    await act(async () => button("Ada").click());
    await flush();
    expect(text()).toContain("Couldn’t switch to Ada.");
    expect(button("Ada").disabled).toBe(false);
  });

  it("draws no line for other people where the roster cannot be read or switched from", async () => {
    await render(
      face(at(fixture("vault-offline.away")), {
        usersList: vi.fn().mockRejectedValue(new Error("x")),
        usersSwitch: vi.fn(),
      }),
    );
    await flush();
    expect(text()).not.toContain("Other people");
    const usersList = vi.fn().mockResolvedValue({
      attachedUserId: "u1",
      users: [person("u1", "Me", 1), person("u2", "Ada", 2)],
    });
    await render(face(at(fixture("vault-offline.away")), { usersList }));
    await flush();
    expect(usersList).not.toHaveBeenCalled();
    expect(text()).not.toContain("Other people");
  });
});
