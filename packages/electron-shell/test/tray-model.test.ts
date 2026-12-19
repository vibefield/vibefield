import { describe, expect, it, vi } from "vitest";
import {
  buildTrayMenu,
  type TrayActions,
  type TraySnapshot,
  type TrayUpdateState,
  trayUpdateOf,
  updateMenuEntry,
} from "../src/main/tray-model";

const snapshot = (patch: Partial<TraySnapshot> = {}): TraySnapshot => ({
  link: "ready",
  evidence: "healthy",
  update: { kind: "idle" },
  backgroundShell: true,
  showTray: true,
  windowOpen: true,
  quitting: false,
  ...patch,
});

function actions(): TrayActions {
  return {
    openPrimaryWindow: vi.fn(),
    openSettings: vi.fn(),
    openDiagnostics: vi.fn(),
    checkForUpdates: vi.fn(),
    restartToUpdate: vi.fn(),
    downloadUpdate: vi.fn(),
    setBackgroundShell: vi.fn(),
    setTrayVisible: vi.fn(),
    quit: vi.fn(),
  };
}

const byId = (items: ReturnType<typeof buildTrayMenu>, id: string) => {
  const item = items.find((candidate) => candidate.id === id);
  expect(item, `missing tray item ${id}`).toBeDefined();
  if (item === undefined) throw new Error(`missing tray item ${id}`);
  return item;
};

describe("buildTrayMenu", () => {
  it.each(["win32", "darwin", "linux"] as const)(
    "offers Reconnect Vault only for an offline drive on %s",
    (platform) => {
      const retryFieldService = vi.fn();
      const a = { ...actions(), retryFieldService };
      const menu = buildTrayMenu(snapshot({ link: "vault-offline" }), a, platform);
      const button = byId(menu, "retry-field-service");
      expect(button.label).toBe("Reconnect Vault");
      button.click?.();
      expect(retryFieldService).toHaveBeenCalledOnce();
      const unmatched = buildTrayMenu(snapshot({ link: "vault-incompatible" }), a, platform);
      expect(unmatched.some((item) => item.id === "retry-field-service")).toBe(false);
    },
  );
  it("says a different drive and a vault left in use in their own words, each with Check Again", () => {
    const retryFieldService = vi.fn();
    const a = { ...actions(), retryFieldService };
    for (const [link, row] of [
      ["vault-wrong-drive", "A different drive is connected"],
      ["vault-unclean", "Vault still marked as in use"],
    ] as const) {
      const menu = buildTrayMenu(snapshot({ link }), a, "darwin");
      expect(menu.some((item) => item.label === row)).toBe(true);
      expect(byId(menu, "retry-field-service").label).toBe("Check Again");
    }
  });
  it("offers a screenshot when a helper exists, and releases the action while quitting", () => {
    const takeScreenshot = vi.fn();
    const a = { ...actions(), takeScreenshot };
    byId(buildTrayMenu(snapshot(), a, "darwin"), "screenshot").click?.();
    expect(takeScreenshot).toHaveBeenCalledTimes(1);
    expect(
      byId(buildTrayMenu(snapshot({ quitting: true }), a, "darwin"), "screenshot").click,
    ).toBeUndefined();
    expect(
      buildTrayMenu(snapshot(), actions(), "darwin").some((item) => item.id === "screenshot"),
    ).toBe(false);
  });
  it("projects the exact Windows/Linux ordering and check states", () => {
    const menu = buildTrayMenu(snapshot(), actions(), "win32");
    expect(menu.map((item) => item.id ?? item.type)).toEqual([
      "open",
      "status",
      "settings",
      "diagnostics",
      "update",
      "separator",
      "background-shell",
      "show-tray",
      "separator",
      "quit",
    ]);
    expect(byId(menu, "background-shell").checked).toBe(true);
    expect(byId(menu, "show-tray").checked).toBe(true);
  });

  // AL-6 (AL-D2, §5.8) — a quit that kept VibeField running: the status item says so first, inert
  it("says first that VibeField is running in the background, and only then", () => {
    const menu = buildTrayMenu(
      snapshot({ inBackground: true, windowOpen: false }),
      actions(),
      "darwin",
    );
    expect(menu[0]).toMatchObject({
      id: "background",
      label: "VibeField is running in the background",
    });
    expect(menu[0]?.click).toBeUndefined();
    expect(menu[1]?.type).toBe("separator");
    expect(menu[2]?.id).toBe("open");
    expect(byId(menu, "quit").label).toBe("Quit VibeField");
    expect(
      buildTrayMenu(snapshot(), actions(), "darwin").some((item) => item.id === "background"),
    ).toBe(false);
  });

  it("omits the inapplicable background toggle on macOS", () => {
    const menu = buildTrayMenu(snapshot(), actions(), "darwin");
    expect(menu.some((item) => item.id === "background-shell")).toBe(false);
    expect(menu.some((item) => item.id === "show-tray")).toBe(true);
    for (const item of menu) expect(item.enabled).toBeUndefined();
    expect(byId(menu, "status").click).toBeUndefined();
  });

  it.each([
    ["starting", "healthy", "Field service: Starting…"],
    ["ready", "healthy", "Field service: Ready"],
    ["ready", "degraded", "Field service: Ready — diagnostics need attention"],
    ["reconnecting", "healthy", "Field service: Reconnecting…"],
    ["unavailable", "healthy", "Field service: Unavailable"],
  ] as const)("renders %s/%s as %s", (link, evidence, expected) => {
    const menu = buildTrayMenu(snapshot({ link, evidence }), actions(), "linux");
    expect(byId(menu, "status")).toMatchObject({ label: expected, enabled: false });
  });

  it.each([
    [{ kind: "idle" }, "Check for Updates…", true],
    [{ kind: "checking" }, "Checking for Updates…", false],
    // AU-4 (AU-G5; LC-41) — found with updates off, it downloads in place: no "…", it asks nothing. A skip is the
    // person's own (the page has Download anyway), and a found version on its way down reads as at rest
    [
      { kind: "available", version: "2.0.0", declined: false, enabled: false },
      "Download Update",
      true,
    ],
    [
      { kind: "available", version: "2.0.0", declined: true, enabled: false },
      "Check for Updates…",
      true,
    ],
    [
      { kind: "available", version: "2.0.0", declined: false, enabled: true },
      "Check for Updates…",
      true,
    ],
    [{ kind: "downloading", percent: 41.6 }, "Downloading Update… 42%", false],
    // WP12c (§10 S2) — the verb follows the census: none read yet or unreadable holds the verb; zero is the plain
    // restart; live sessions make the wording the consequence (EDP-35), singular and plural
    [{ kind: "staged", version: "2.0.0" }, "Update Downloaded", false],
    [{ kind: "staged", version: "2.0.0", sessions: "unknown" }, "Update Downloaded", false],
    [{ kind: "staged", version: "2.0.0", sessions: 0 }, "Restart to Update", true],
    [{ kind: "staged", version: "2.0.0", sessions: 1 }, "Update Ends 1 Session…", true],
    [{ kind: "staged", version: "2.0.0", sessions: 3 }, "Update Ends 3 Sessions…", true],
    // L3b-i (B3) — a release that leaves the floor alone keeps its sessions. Item 192 (RV #6): its stop is fieldd's
    // own, which ends the agent runs whose agents don't re-attach — the verb names them, and an unread count holds it
    [
      { kind: "staged", version: "2.0.0", sessions: 0, keepsSessions: true },
      "Restart to Update",
      true,
    ],
    [
      { kind: "staged", version: "2.0.0", sessions: 1, keepsSessions: true },
      "Update Ends 1 Agent Run…",
      true,
    ],
    [
      { kind: "staged", version: "2.0.0", sessions: 3, keepsSessions: true },
      "Update Ends 3 Agent Runs…",
      true,
    ],
    [
      { kind: "staged", version: "2.0.0", sessions: "unknown", keepsSessions: true },
      "Update Downloaded",
      false,
    ],
    // L3b-i (B1) — the policy's answers are not failures
    [{ kind: "paused" }, "Updates Paused", false],
    [{ kind: "unsupported" }, "Update Needs a Newer macOS", false],
    [{ kind: "failed" }, "Update Check Failed", false],
  ] satisfies readonly (readonly [TrayUpdateState, string, boolean])[])(
    "projects update state $kind",
    (update, label, enabled) => {
      const menu = buildTrayMenu(snapshot({ update }), actions(), "linux");
      expect(byId(menu, "update")).toMatchObject({ label, enabled });
    },
  );

  it("says a staged update is downloaded, not 'Restart', while no apply exists (WP12c's gate)", () => {
    const a = actions();
    delete a.restartToUpdate;
    const menu = buildTrayMenu(
      snapshot({ update: { kind: "staged", version: "2.0.0", sessions: 0 } }),
      a,
      "linux",
    );
    expect(byId(menu, "update")).toMatchObject({ label: "Update Downloaded", enabled: false });
    expect(byId(menu, "update")?.click).toBeUndefined();
  });

  it("downloads the found version from Download Update, and checks from a skipped one (AU-4)", () => {
    const a = actions();
    const off = { kind: "available", version: "2.0.0", declined: false, enabled: false } as const;
    byId(buildTrayMenu(snapshot({ update: off }), a, "darwin"), "update").click?.();
    expect(a.downloadUpdate).toHaveBeenCalledWith("2.0.0");
    expect(a.checkForUpdates).not.toHaveBeenCalled();
    const skipped = { ...off, declined: true };
    byId(buildTrayMenu(snapshot({ update: skipped }), a, "darwin"), "update").click?.();
    expect(a.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(a.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  it("offers no Download without the act, and releases it while quitting (AU-4)", () => {
    const off = { kind: "available", version: "2.0.0", declined: false, enabled: false } as const;
    const a = actions();
    delete a.downloadUpdate;
    expect(byId(buildTrayMenu(snapshot({ update: off }), a, "linux"), "update")).toMatchObject({
      label: "Download Update",
      enabled: false,
    });
    const quitting = snapshot({ update: off, quitting: true });
    expect(byId(buildTrayMenu(quitting, actions(), "darwin"), "update").click).toBeUndefined();
  });

  it("honestly disables the idle update item when no updater capability exists", () => {
    const a = actions();
    delete a.checkForUpdates;
    const menu = buildTrayMenu(snapshot(), a, "linux");
    expect(byId(menu, "update")).toMatchObject({
      label: "Check for Updates…",
      enabled: false,
    });
  });

  it("disables every actionable item while quitting", () => {
    const menu = buildTrayMenu(snapshot({ quitting: true }), actions(), "win32");
    for (const item of menu) {
      if (item.type !== "separator") expect(item.enabled).toBe(false);
    }
  });

  it("removes every macOS click handler while quitting instead of relying on enabled", () => {
    const menu = buildTrayMenu(snapshot({ quitting: true }), actions(), "darwin");
    for (const item of menu) {
      expect(item.enabled).toBeUndefined();
      expect(item.click).toBeUndefined();
    }
  });

  it("inverts preference actions from the rendered snapshot", () => {
    const a = actions();
    const menu = buildTrayMenu(snapshot({ backgroundShell: false, showTray: true }), a, "linux");
    byId(menu, "background-shell").click?.();
    byId(menu, "show-tray").click?.();
    expect(a.setBackgroundShell).toHaveBeenCalledWith(true);
    expect(a.setTrayVisible).toHaveBeenCalledWith(false);
  });
});

describe("Connect Your Devices… (TS-4; TS-D7)", () => {
  it("is a row under the status while this Mac is not connected, and opens the Connect door", () => {
    const connectDevices = vi.fn();
    const menu = buildTrayMenu(
      snapshot({ connectDevices: true }),
      { ...actions(), connectDevices },
      "darwin",
    );
    expect(menu.map((item) => item.id ?? item.type).slice(0, 4)).toEqual([
      "open",
      "status",
      "connect-devices",
      "settings",
    ]);
    byId(menu, "connect-devices").click?.();
    expect(connectDevices).toHaveBeenCalledTimes(1);
    expect(byId(menu, "connect-devices").label).toBe("Connect Your Devices…");
  });

  it("is gone once connected, and from older callers without the act", () => {
    const connectDevices = vi.fn();
    const has = (menu: ReturnType<typeof buildTrayMenu>) =>
      menu.some((item) => item.id === "connect-devices");
    expect(has(buildTrayMenu(snapshot(), { ...actions(), connectDevices }, "darwin"))).toBe(false);
    expect(has(buildTrayMenu(snapshot({ connectDevices: true }), actions(), "darwin"))).toBe(false);
  });

  it("is released while quitting", () => {
    const a = { ...actions(), connectDevices: vi.fn() };
    const snap = snapshot({ connectDevices: true, quitting: true });
    expect(byId(buildTrayMenu(snap, a, "darwin"), "connect-devices").click).toBeUndefined();
    expect(byId(buildTrayMenu(snap, a, "win32"), "connect-devices").enabled).toBe(false);
  });
});

// Item 212 (RV #29; DESIGN.md §9 "The field service's words", at the lean James ruled (rv-service-recovery, 11-06))
describe("the field service's row and its Try Again (item 212, RV #29)", () => {
  const has = (menu: ReturnType<typeof buildTrayMenu>) =>
    menu.some((item) => item.id === "retry-field-service");

  it("says Restarting… while main starts it again, and offers nothing", () => {
    const menu = buildTrayMenu(
      snapshot({ link: "recovering" }),
      { ...actions(), retryFieldService: vi.fn() },
      "darwin",
    );
    expect(byId(menu, "status").label).toBe("Field service: Restarting…");
    expect(has(menu)).toBe(false);
  });

  // RV #67 (§9, the words at the lean James ruled (rv-service-recovery, 11-06)): up, and its replies silent
  it("says Not responding while the field service is up and silent, and offers nothing under it", () => {
    const menu = buildTrayMenu(
      snapshot({ link: "unresponsive" }),
      { ...actions(), retryFieldService: vi.fn() },
      "darwin",
    );
    expect(byId(menu, "status").label).toBe("Field service: Not responding");
    expect(has(menu)).toBe(false);
  });

  it("says it stopped after its tries, with Try Again under the row, which asks for the field service", () => {
    const retryFieldService = vi.fn();
    const menu = buildTrayMenu(
      snapshot({ link: "crash-loop", serviceTries: 3, connectDevices: true }),
      { ...actions(), retryFieldService, connectDevices: vi.fn() },
      "darwin",
    );
    expect(byId(menu, "status").label).toBe("Field service: Stopped after 3 tries");
    expect(menu.map((item) => item.id ?? item.type).slice(0, 4)).toEqual([
      "open",
      "status",
      "retry-field-service",
      "connect-devices",
    ]);
    expect(byId(menu, "retry-field-service").label).toBe("Try Again");
    byId(menu, "retry-field-service").click?.();
    expect(retryFieldService).toHaveBeenCalledTimes(1);
  });

  it("never guesses a count, and says one try as one", () => {
    const status = (patch: Partial<TraySnapshot>) => {
      const menu = buildTrayMenu(snapshot({ link: "crash-loop", ...patch }), actions(), "darwin");
      return byId(menu, "status").label;
    };
    expect(status({})).toBe("Field service: Stopped");
    expect(status({ serviceTries: 1 })).toBe("Field service: Stopped after 1 try");
  });

  it("offers Try Again only in crash-loop, only with the act, and releases it while quitting", () => {
    const a = { ...actions(), retryFieldService: vi.fn() };
    expect(has(buildTrayMenu(snapshot({ link: "ready" }), a, "darwin"))).toBe(false);
    expect(has(buildTrayMenu(snapshot({ link: "unavailable" }), a, "darwin"))).toBe(false);
    const stopped = snapshot({ link: "crash-loop", serviceTries: 3 });
    expect(has(buildTrayMenu(stopped, actions(), "darwin"))).toBe(false);
    const quitting = snapshot({ link: "crash-loop", serviceTries: 3, quitting: true });
    expect(byId(buildTrayMenu(quitting, a, "darwin"), "retry-field-service").click).toBeUndefined();
    expect(byId(buildTrayMenu(quitting, a, "win32"), "retry-field-service").enabled).toBe(false);
  });
});

describe("the Switch User submenu (UA-5)", () => {
  const users = [
    { userId: "01AAA", name: "James", attached: true },
    { userId: "01BBB", name: "Work", attached: false },
  ];

  it("renders the roster: attached checked and inert, others clickable, New User last", () => {
    const acts = { ...actions(), switchUser: vi.fn(), newUser: vi.fn() };
    const menu = buildTrayMenu(snapshot({ userName: "James", users }), acts, "darwin");
    const sub = byId(menu, "switch-user").submenu ?? [];
    expect(sub.map((s) => s.id ?? s.type)).toEqual([
      "switch-user-01AAA",
      "switch-user-01BBB",
      "separator",
      "new-user",
    ]);
    expect(sub[0]?.checked).toBe(true);
    expect(sub[0]?.enabled).toBe(false);
    expect(sub[0]?.click).toBeUndefined();
    expect(sub[1]?.checked).toBe(false);
    sub[1]?.click?.();
    expect(acts.switchUser).toHaveBeenCalledWith("01BBB");
    sub[3]?.click?.();
    expect(acts.newUser).toHaveBeenCalledTimes(1);
  });

  it("hides the submenu without a roster or without the action (older callers)", () => {
    const withoutAction = buildTrayMenu(snapshot({ users }), actions(), "darwin");
    expect(withoutAction.some((i) => i.id === "switch-user")).toBe(false);
    const acts = { ...actions(), switchUser: vi.fn() };
    const withoutRoster = buildTrayMenu(snapshot(), acts, "darwin");
    expect(withoutRoster.some((i) => i.id === "switch-user")).toBe(false);
  });

  it("quitting strips every switch click", () => {
    const acts = { ...actions(), switchUser: vi.fn(), newUser: vi.fn() };
    const menu = buildTrayMenu(snapshot({ users, quitting: true }), acts, "darwin");
    const sub = byId(menu, "switch-user").submenu ?? [];
    expect(sub.length).toBeGreaterThan(0);
    expect(sub.every((s) => s.click === undefined)).toBe(true);
  });
});

// Item 290 (D2, James 2026-11-10 06:49Z; DESIGN.md §9 "The quit's words") — while the quit box is up, Switch User, New
// User… and Try Again do nothing: every click under them goes, the submenu's rows are dimmed everywhere, and the two
// top-level rows are dimmed where the menu can draw it (on macOS a status item's top-level rows keep their look: the
// availability rule, held above). Nothing else in the menu changes while the box is up.
describe("while the quit box is up (item 290, D2)", () => {
  const users = [
    { userId: "01AAA", name: "James", attached: true },
    { userId: "01BBB", name: "Work", attached: false },
  ];
  const acts = () => ({
    ...actions(),
    switchUser: vi.fn(),
    newUser: vi.fn(),
    retryFieldService: vi.fn(),
  });
  const deciding = snapshot({
    users,
    decidingQuit: true,
    link: "crash-loop",
    serviceTries: 3,
  });

  it("on macOS: the people and New User… are dimmed with no click, and Try Again keeps its look with no click", () => {
    const a = acts();
    const menu = buildTrayMenu(deciding, a, "darwin");
    const rows = (byId(menu, "switch-user").submenu ?? []).filter((s) => s.type !== "separator");
    expect(rows.map((s) => s.id)).toEqual(["switch-user-01AAA", "switch-user-01BBB", "new-user"]);
    for (const row of rows) {
      expect(row.enabled, row.id).toBe(false);
      expect(row.click, row.id).toBeUndefined();
    }
    expect(byId(menu, "retry-field-service").click).toBeUndefined();
    expect(byId(menu, "retry-field-service").enabled).toBeUndefined();
    expect(byId(menu, "switch-user").enabled).toBeUndefined();
  });

  it("elsewhere the two top-level rows are dimmed as well", () => {
    for (const platform of ["win32", "linux"] as const) {
      const menu = buildTrayMenu(deciding, acts(), platform);
      expect(byId(menu, "switch-user").enabled, platform).toBe(false);
      expect(byId(menu, "retry-field-service").enabled, platform).toBe(false);
      expect(byId(menu, "retry-field-service").click, platform).toBeUndefined();
    }
  });

  it("nothing else changes while the box is up: Open VibeField, Settings… and Quit VibeField still act", () => {
    const a = acts();
    const menu = buildTrayMenu(deciding, a, "darwin");
    byId(menu, "open").click?.();
    byId(menu, "settings").click?.();
    byId(menu, "quit").click?.();
    expect(a.openPrimaryWindow).toHaveBeenCalledTimes(1);
    expect(a.openSettings).toHaveBeenCalledTimes(1);
    expect(a.quit).toHaveBeenCalledTimes(1);
  });
});

describe("the face in the tray (UA-7)", () => {
  // DESIGN.md §2.8: the emoji leads the item's label, and the name sits beside
  // it (I-4). A native menu draws no frame, so only the emoji travels.
  const faced = [
    { userId: "01AAA", name: "James", face: "🦊", attached: true },
    { userId: "01BBB", name: "Work", face: "🐙", attached: false },
  ];

  it("leads the user row with the attached user's face", () => {
    const menu = buildTrayMenu(snapshot({ userName: "James", userFace: "🦊" }), actions(), "linux");
    expect(byId(menu, "user")).toMatchObject({ label: "🦊 James", enabled: false });
  });

  it("keeps the old label when no face travels (older callers)", () => {
    const menu = buildTrayMenu(snapshot({ userName: "James" }), actions(), "linux");
    expect(byId(menu, "user").label).toBe("User: James");
  });

  it("a face alone shows no row: the name is what the row is for", () => {
    const menu = buildTrayMenu(snapshot({ userFace: "🦊" }), actions(), "linux");
    expect(menu.some((item) => item.id === "user")).toBe(false);
  });

  it("leads every Switch User row with that user's face", () => {
    const acts = { ...actions(), switchUser: vi.fn(), newUser: vi.fn() };
    const menu = buildTrayMenu(
      snapshot({ userName: "James", userFace: "🦊", users: faced }),
      acts,
      "darwin",
    );
    const sub = byId(menu, "switch-user").submenu ?? [];
    expect(sub.slice(0, 2).map((s) => s.label)).toEqual(["🦊 James", "🐙 Work"]);
    // the face changes the words, never the behaviour
    expect(sub[0]).toMatchObject({ checked: true, enabled: false });
    sub[1]?.click?.();
    expect(acts.switchUser).toHaveBeenCalledWith("01BBB");
  });

  it("a row without a face is the bare name", () => {
    const acts = { ...actions(), switchUser: vi.fn() };
    const menu = buildTrayMenu(
      snapshot({ users: [{ userId: "01CCC", name: "Lab", attached: false }] }),
      acts,
      "darwin",
    );
    expect(byId(menu, "switch-user").submenu?.[0]?.label).toBe("Lab");
  });
});

// WP12d (L3c-i, §13 C6) — the tray's item comes from the controller's ONE projection, the view the Settings card also
// renders: the two cannot drift. Offline is quiet (idle); the policy's own answers are not failures.
describe("trayUpdateOf — the tray's half of the one projection", () => {
  const base = {
    channel: "stable",
    buildChannel: "stable",
    enabled: true,
    lastCheckAt: null,
    applyWired: true,
  } as const;
  it.each([
    [{ phase: "idle" }, { kind: "idle" }],
    [{ phase: "offline" }, { kind: "idle" }],
    [{ phase: "checking" }, { kind: "checking" }],
    // AU-4 (X13) — a found update held by a skip or the off switch stays found: the item offers what it can
    [
      { phase: "available", version: "1.2.0", declined: true },
      { kind: "available", version: "1.2.0", declined: true, enabled: true },
    ],
    [
      { phase: "available", version: "1.2.0", enabled: false },
      { kind: "available", version: "1.2.0", declined: false, enabled: false },
    ],
    [
      { phase: "downloading", version: "1.2.0", percent: 41 },
      { kind: "downloading", percent: 41 },
    ],
    // AU-4 (AU-G14) — whether an install waits on the person rides along: it picks the status item's image
    [
      { phase: "staged", version: "1.2.0", sessions: 2, keepsSessions: true },
      { kind: "staged", version: "1.2.0", sessions: 2, keepsSessions: true, applyWired: true },
    ],
    [
      { phase: "staged", version: "1.2.0", applyWired: false },
      { kind: "staged", version: "1.2.0", applyWired: false },
    ],
    [{ phase: "paused" }, { kind: "paused" }],
    [{ phase: "unsupported" }, { kind: "unsupported" }],
    [{ phase: "failed", unavailable: "feed-unverified" }, { kind: "failed" }],
  ] as const)("%o → %o", (view, tray) => {
    expect(trayUpdateOf({ ...base, ...view })).toEqual(tray);
  });
});

// AU-4 (AU-L4) — the status item and the app menu say the update in ONE entry: same words, same acts.
describe("updateMenuEntry — the update item both menus wear", () => {
  const STATES: readonly TrayUpdateState[] = [
    { kind: "idle" },
    { kind: "checking" },
    { kind: "available", version: "2.0.0", declined: false, enabled: false },
    { kind: "available", version: "2.0.0", declined: true, enabled: false },
    { kind: "downloading", percent: 7 },
    { kind: "staged", version: "2.0.0" },
    { kind: "staged", version: "2.0.0", sessions: 0, applyWired: true },
    { kind: "staged", version: "2.0.0", sessions: 3, applyWired: true },
    { kind: "paused" },
    { kind: "unsupported" },
    { kind: "failed" },
  ];

  it.each(STATES)("says what the status item says for $kind", (update) => {
    const acts = { check: vi.fn(), restart: vi.fn(), download: vi.fn() };
    const entry = updateMenuEntry(update, acts, true);
    const item = byId(buildTrayMenu(snapshot({ update }), actions(), "linux"), "update");
    expect(entry.label).toBe(item.label);
    expect(entry.enabled).toBe(item.enabled);
    expect(entry.click === undefined).toBe(item.click === undefined);
  });

  it("runs the act it names: the restart, the check, this version's Download", () => {
    const check = vi.fn();
    const restart = vi.fn();
    const download = vi.fn();
    const acts = { check, restart, download };
    const staged = { kind: "staged", version: "2.0.0", sessions: 0, applyWired: true } as const;
    expect(updateMenuEntry(staged, acts, true)).toEqual({
      label: "Restart to Update",
      enabled: true,
      click: restart,
    });
    expect(updateMenuEntry({ kind: "idle" }, acts, true).click).toBe(check);
    const off = { kind: "available", version: "2.0.0", declined: false, enabled: false } as const;
    updateMenuEntry(off, acts, true).click?.();
    expect(download).toHaveBeenCalledWith("2.0.0");
  });

  it("acts on nothing while the app quits, nor without the act (an absent click, never undefined)", () => {
    const acts = { check: vi.fn(), restart: vi.fn(), download: vi.fn() };
    expect(updateMenuEntry({ kind: "idle" }, acts, false)).toEqual({
      label: "Check for Updates…",
      enabled: false,
    });
    expect(updateMenuEntry({ kind: "idle" }, {}, true)).not.toHaveProperty("click");
  });
});

// SD-2 (DESIGN.md §14 "Quiet", SD-D22) — the status item's Quiet row, above Settings…, in title case as macOS
// menus are: Quiet Sounds ▸ For an Hour · Until Tomorrow; while quiet, "Quiet Until 8:00 AM", checked, which ends
// Quiet. No row while Play sounds is off, or while there is no player to quiet.
describe("the Quiet row (SD-2)", () => {
  const sounds = (patch: Partial<NonNullable<TraySnapshot["sounds"]>> = {}) =>
    ({ on: true, player: "ready", ...patch }) as NonNullable<TraySnapshot["sounds"]>;
  it("sits above Settings…, offering an hour or until tomorrow", () => {
    const quietSounds = vi.fn();
    const menu = buildTrayMenu(
      snapshot({ sounds: sounds() }),
      { ...actions(), quietSounds },
      "darwin",
    );
    const ids = menu.map((item) => item.id ?? item.type);
    expect(ids.indexOf("quiet-sounds")).toBe(ids.indexOf("settings") - 1);
    const row = byId(menu, "quiet-sounds");
    expect(row.label).toBe("Quiet Sounds");
    expect(row.submenu?.map((item) => item.label)).toEqual(["For an Hour", "Until Tomorrow"]);
    row.submenu?.[0]?.click?.();
    row.submenu?.[1]?.click?.();
    expect(quietSounds.mock.calls).toEqual([["hour"], ["tomorrow"]]);
  });
  it("while quiet, reads until when, checked, and choosing it turns the sounds back on", () => {
    const quietSounds = vi.fn();
    const row = byId(
      buildTrayMenu(
        snapshot({ sounds: sounds({ quietUntilText: "8:00 AM" }) }),
        { ...actions(), quietSounds },
        "darwin",
      ),
      "quiet-sounds",
    );
    expect(row).toMatchObject({ label: "Quiet Until 8:00 AM", type: "checkbox", checked: true });
    expect(row.submenu).toBeUndefined();
    row.click?.();
    expect(quietSounds).toHaveBeenCalledWith(null);
  });
  it("is not drawn while Play sounds is off, without a player, or before main can quiet", () => {
    const has = (s: TraySnapshot, a: TrayActions) =>
      buildTrayMenu(s, a, "darwin").some((item) => item.id === "quiet-sounds");
    const quietSounds = vi.fn();
    expect(has(snapshot({ sounds: sounds({ on: false }) }), { ...actions(), quietSounds })).toBe(
      false,
    );
    expect(
      has(snapshot({ sounds: sounds({ player: "missing" }) }), { ...actions(), quietSounds }),
    ).toBe(false);
    expect(has(snapshot(), { ...actions(), quietSounds })).toBe(false);
    expect(has(snapshot({ sounds: sounds() }), actions())).toBe(false);
  });
  it("is held still while quitting", () => {
    // the availability rule: Electron does not support `enabled` on a top-level macOS tray item, so there the
    // submenu's own items are disabled and nothing acts; elsewhere the row itself is disabled too
    const quiet = (platform: "darwin" | "linux", quietUntilText?: string) =>
      byId(
        buildTrayMenu(
          snapshot({
            sounds: sounds(quietUntilText === undefined ? {} : { quietUntilText }),
            quitting: true,
          }),
          { ...actions(), quietSounds: vi.fn() },
          platform,
        ),
        "quiet-sounds",
      );
    const mac = quiet("darwin");
    expect(mac).not.toHaveProperty("enabled");
    expect(mac.submenu?.every((item) => item.enabled === false && item.click === undefined)).toBe(
      true,
    );
    expect(quiet("linux").enabled).toBe(false);
    expect(quiet("darwin", "8:00 AM").click).toBeUndefined();
  });
});

// 2026-12-19 (DESIGN.md §9 "Ejecting the vault's drive")
describe("the Eject row", () => {
  const has = (menu: ReturnType<typeof buildTrayMenu>) =>
    menu.some((item) => item.id === "eject-vault-drive");

  it("says the drive by name under the service row, and asks VibeField's Eject", () => {
    const ejectVaultDrive = vi.fn();
    const menu = buildTrayMenu(
      snapshot({ vaultDrive: "Studio SSD", connectDevices: true }),
      { ...actions(), ejectVaultDrive, connectDevices: vi.fn() },
      "darwin",
    );
    expect(menu.map((item) => item.id ?? item.type).slice(0, 4)).toEqual([
      "open",
      "status",
      "eject-vault-drive",
      "connect-devices",
    ]);
    const row = byId(menu, "eject-vault-drive");
    expect(row.label).toBe("Eject Studio SSD…");
    row.click?.();
    expect(ejectVaultDrive).toHaveBeenCalledOnce();
  });

  it("is not drawn without a drive to eject, or where there is no Eject", () => {
    expect(
      has(buildTrayMenu(snapshot(), { ...actions(), ejectVaultDrive: vi.fn() }, "darwin")),
    ).toBe(false);
    expect(has(buildTrayMenu(snapshot({ vaultDrive: "Studio SSD" }), actions(), "darwin"))).toBe(
      false,
    );
  });

  it("does nothing while VibeField quits or the quit box is up", () => {
    const a = { ...actions(), ejectVaultDrive: vi.fn() };
    for (const patch of [{ quitting: true }, { decidingQuit: true }]) {
      const snap = snapshot({ vaultDrive: "Studio SSD", ...patch });
      expect(byId(buildTrayMenu(snap, a, "darwin"), "eject-vault-drive").click).toBeUndefined();
      expect(byId(buildTrayMenu(snap, a, "win32"), "eject-vault-drive").enabled).toBe(false);
    }
  });
});
