import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { IndexOpenTicket } from "../src/agent-index";
import { ErrorKind } from "../src/errors";
import {
  BROWSER_DESK_PROFILE_REF,
  SURFACE_LIMITS,
  SurfaceOpenParamsV1,
} from "../src/live-surfaces";
import { METHODS } from "../src/methods";
import { ObjectIntent } from "../src/objects";
import {
  PAGES_NEEDS,
  PAGES_OUTPUT_EXHAUSTED_MESSAGE,
  PAGES_PANE_RUN_PROP,
  PAGES_RUN_PANES_MAX,
  PAGES_RUN_PROFILE_PREFIX,
  PAGES_RUN_STILLS_MAX_BYTES,
  PAGES_STILL_MAX_BYTES,
  PAGES_STILLS_MAX_AGE_MS,
  PAGES_UNAVAILABLE_STATES,
  PagesPaneRun,
} from "../src/pages";
import {
  IPC_CHANNELS,
  LAYOUT,
  MADE_APP_LIMITS,
  SCREENSHOT_STILL,
  SHELL_CLIPBOARD,
  TERMINAL_PIPELINE,
} from "../src/registries";
import {
  APP_PREFERENCE_KEYS,
  AppPreferenceSetParams,
  AppPreferences,
  BrowserDataClearResult,
  ClipboardCopyRefusal,
  ClipboardReadRequest,
  ClipboardReadResult,
  ClipboardWriteImageResult,
  CloseReason,
  CloseRequest,
  CloseResult,
  DesktopBrowserSignIns,
  DesktopShellState,
  FIELDD_LINK,
  FIELDD_VAULT_EXIT,
  FielddLinkState,
  FielddLinkUnavailable,
  FielddVaultState,
  FrameView,
  FrameViewSetRequest,
  FrameViewState,
  FrameZoomRequest,
  GodviewDeckSetRequest,
  GodviewDeckState,
  isUnambiguousLinkText,
  MEDIA_GRANT_MAX_CHARS,
  MediaGrantHandoff,
  MediaGrantMessage,
  ProductInfo,
  RendererParticipantIdentity,
  RendererReplaceRequest,
  RendererReplaceResult,
  readMediaGrant,
  resolveTheme,
  SHELL_INTERNAL_PROVIDER_METHODS,
  SHELL_PROVIDER_METHODS,
  SHELL_SURFACES_MADE_CLOSED,
  SHELL_SURFACES_RUN_ACTIONS,
  SHELL_SURFACES_SERVICE,
  ShellCommandRequest,
  ShellDialogPickFolderParams,
  ShellDialogPickFolderResult,
  ShellOpenExternalParams,
  ShellOpenLinkParams,
  ShellOpenLinkResult,
  ShellOpenMadeAppParams,
  ShellOpenMadeAppResult,
  ShellProviderCallParams,
  ShellProviderError,
  ShellProviderOutcome,
  ShellProviderRegisterParams,
  ShellProviderRegisterResult,
  ShellRendererRequestReplacementParams,
  ShellRendererRequestReplacementResult,
  ShellSurfacesControlParams,
  ShellSurfacesControlRefusalFact,
  ShellSurfacesControlResult,
  ShellSurfacesMintParams,
  ShellSurfacesRebindCommand,
  ShellSurfacesSimulatorDevicesParams,
  ShellSurfacesSimulatorDevicesResult,
  ShellWebContentsCaptureArtifactPreviewParams,
  ShellWebContentsCaptureArtifactPreviewResult,
  SURFACE_AUTHORITY_LIMITS,
  ThemePreference,
  ThemeSetRequest,
  ThemeState,
  VaultAction,
  VaultAwayAction,
  VaultRequest,
  VaultResult,
  WindowConnection,
  WindowLights,
  WindowLightsState,
  WindowTerminalBootstrap,
} from "../src/shell";
import { TOOL_FACTS } from "../src/tools";

// Shell-boundary contracts (ESR spec §6.1–6.2). These shapes cross the Electron
// seam — product.json on the daemon filesystem boundary and the CLOSED
// contextBridge IPC surface — so the fixtures here double as the EL9
// tolerant-reader proof for that seam. Shapes are today's reality; contracts
// describe what ships.

// The exact literal fieldd writes to `<dataRoot>/fieldd/run/product.json`
// (packages/fieldd/src/daemon.ts, `satisfies ProductInfo`): an ephemeral bound
// port that is read and never inferred, a real `fieldd-<hex>` bootId, and the
// shipped contractsVersion. nativePid is null when field-native is disabled.
const PRODUCT_JSON = {
  port: 49213,
  pid: 84217,
  bootId: "fieldd-1a2b3c4d5e6f7a8b",
  contractsVersion: "0.1.0",
  startedAt: 1753203698123,
  nativePid: null,
  buildId: null,
} satisfies ProductInfo;

describe("ProductInfo — fieldd's product.json adoption descriptor (design-02 §3.6/D10)", () => {
  it("parses the golden literal fieldd writes on boot", () => {
    const parsed = ProductInfo.parse(PRODUCT_JSON);
    expect(parsed.port).toBe(49213);
    expect(parsed.bootId).toBe("fieldd-1a2b3c4d5e6f7a8b");
    expect(parsed.nativePid).toBeNull();
    expect(parsed.buildId).toBeNull();
  });

  it("accepts a positive nativePid when field-native is ensured", () => {
    const parsed = ProductInfo.parse({ ...PRODUCT_JSON, nativePid: 84219 });
    expect(parsed.nativePid).toBe(84219);
  });

  it("accepts a bounded development build identity", () => {
    const parsed = ProductInfo.parse({ ...PRODUCT_JSON, buildId: "dev-96d85f4f9d3f" });
    expect(parsed.buildId).toBe("dev-96d85f4f9d3f");
  });

  it("accepts an older product file without buildId", () => {
    const { buildId: _buildId, ...legacyProduct } = PRODUCT_JSON;
    expect(ProductInfo.parse(legacyProduct).buildId).toBeUndefined();
  });

  it("preserves an unknown extra field (EL9 tolerant reader — passthrough)", () => {
    const withFuture = { ...PRODUCT_JSON, meshEpoch: 7 };
    const parsed = ProductInfo.parse(withFuture);
    // the future field survives the parse — removal would be silent data loss
    expect((parsed as Record<string, unknown>).meshEpoch).toBe(7);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(withFuture);
  });

  it("round-trips JSON.stringify → parse → schema (product.json is a file on disk)", () => {
    const onDisk = `${JSON.stringify(PRODUCT_JSON, null, 2)}\n`; // exactly how daemon.ts writes it
    const parsed = ProductInfo.parse(JSON.parse(onDisk));
    expect(parsed).toEqual(PRODUCT_JSON);
  });

  const BAD_PRODUCT: ReadonlyArray<[string, unknown]> = [
    ["port 0 (must be a real bound port, never inferred)", { ...PRODUCT_JSON, port: 0 }],
    ["a negative pid", { ...PRODUCT_JSON, pid: -1 }],
    ["a missing bootId", { ...PRODUCT_JSON, bootId: undefined }],
    ["a non-semver contractsVersion", { ...PRODUCT_JSON, contractsVersion: "1.2" }],
    ["an empty buildId", { ...PRODUCT_JSON, buildId: "" }],
  ];
  for (const [label, value] of BAD_PRODUCT) {
    it(`rejects ${label}`, () => {
      expect(ProductInfo.safeParse(value).success).toBe(false);
    });
  }
});

describe("WindowConnection — the D27 loopback endpoint + per-window scoped token", () => {
  const rendererParticipant = {
    participantId: "renderer:desktop-a1b2:window-1",
    incarnation: "renderer:desktop-a1b2:window-1:document-2",
  };

  it("parses a shell-minted participant identity and tolerates extra fields", () => {
    const parsed = WindowConnection.parse({
      port: 49213,
      token: "wnd_9f8e7d6c5b4a39281706",
      rendererParticipant,
      generation: 3, // an unknown field a future broker might add
    });
    expect(parsed.port).toBe(49213);
    expect(parsed.token).toBe("wnd_9f8e7d6c5b4a39281706");
    expect(parsed.rendererParticipant).toEqual(rendererParticipant);
    expect((parsed as Record<string, unknown>).generation).toBe(3);
  });

  it("carries main's per-generation terminal selector while older hosts remain readable", () => {
    const terminal = {
      transport: "routed" as const,
      defaultShell: "/bin/zsh",
      home: "/Users/test",
    };
    expect(
      WindowConnection.parse({
        port: 49213,
        token: "wnd_9f8e7d6c5b4a39281706",
        rendererParticipant,
        terminal,
      }).terminal,
    ).toEqual(terminal);
    expect(WindowTerminalBootstrap.safeParse({ ...terminal, transport: "guess" }).success).toBe(
      false,
    );
    expect(WindowTerminalBootstrap.safeParse({ ...terminal, home: "" }).success).toBe(false);
  });

  it("bounds both renderer identity parts to printable protocol-safe values", () => {
    expect(RendererParticipantIdentity.parse(rendererParticipant)).toEqual(rendererParticipant);
    for (const value of [
      { ...rendererParticipant, participantId: "" },
      { ...rendererParticipant, incarnation: "renderer window with spaces" },
      { ...rendererParticipant, incarnation: "x".repeat(257) },
    ]) {
      expect(RendererParticipantIdentity.safeParse(value).success).toBe(false);
    }
  });

  const BAD_CONNECTION: ReadonlyArray<[string, unknown]> = [
    ["a missing participant identity", { port: 49213, token: "wnd_abc" }],
    ["an empty token", { port: 49213, token: "", rendererParticipant }],
    ["a non-positive port", { port: 0, token: "wnd_abc", rendererParticipant }],
  ];
  for (const [label, value] of BAD_CONNECTION) {
    it(`rejects ${label}`, () => {
      expect(WindowConnection.safeParse(value).success).toBe(false);
    });
  }
});

describe("Close protocol — CloseReason / CloseRequest / CloseResult (ESR §6.4)", () => {
  it("CloseReason is the closed four-value set", () => {
    expect(CloseReason.options).toEqual(["window", "app-quit", "restart", "update"]);
  });

  for (const reason of CloseReason.options) {
    it(`accepts a CloseRequest with reason "${reason}"`, () => {
      const parsed = CloseRequest.parse({ requestId: "close-1", reason });
      expect(parsed.reason).toBe(reason);
    });
  }

  it("rejects an unknown close reason (the enum is closed)", () => {
    expect(CloseRequest.safeParse({ requestId: "close-1", reason: "sleep" }).success).toBe(false);
  });

  it("accepts a CloseResult with ok:true and no error (a clean drain)", () => {
    const parsed = CloseResult.parse({ requestId: "close-1", ok: true });
    expect(parsed.ok).toBe(true);
    expect(parsed.error).toBeUndefined();
  });

  it("accepts a CloseResult with ok:false and an honest error (Retry / Quit)", () => {
    const parsed = CloseResult.parse({
      requestId: "close-1",
      ok: false,
      error: "lane flush timed out",
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toBe("lane flush timed out");
  });

  it("rejects an empty requestId on both request and result", () => {
    expect(CloseRequest.safeParse({ requestId: "", reason: "window" }).success).toBe(false);
    expect(CloseResult.safeParse({ requestId: "", ok: true }).success).toBe(false);
  });
});

describe("IPC_CHANNELS — the CLOSED contextBridge surface (ESR §6.2)", () => {
  // The count lives here alone, in the literal: two lines that each add a channel
  // meet at it in a merge and conflict out loud, where a number in the title
  // went stale in silence (item 102, found at HN's rebase rehearsal).
  it("exposes exactly its channel keys, in order", () => {
    expect(Object.keys(IPC_CHANNELS)).toHaveLength(61);
    expect(Object.keys(IPC_CHANNELS)).toEqual([
      "zoomHaptic",
      "windowBootstrap",
      "prepareClose",
      "closeResult",
      "rendererLogPort",
      "diagnosticsPort",
      "liveSurfacePorts",
      "shellCommand",
      "desktopState",
      // WP12d (L3c-i) — the desktop updater's host doors (ESR §6.2's `update*` rows)
      "updateCheck",
      "updateSetEnabled",
      "updateSetChannel",
      "updateDecline",
      "updatePrepareRestart",
      "updateConfirmRestart",
      "updateDoctor",
      "updateDownload", // AU-1 — a person's download of one found version (AU-G5, AU-G6)
      "updateMoveToApplications", // AU-7 — Move to Applications through the quit gate (AU-G8)
      // TP-S3e: terminalConnect + terminalStatus retired with the bridge —
      // the renderer dials the cells' T1 doors itself.
      "viewState", // FR-1 — the window's active view (GT-D2's Godview bit, grown into four)
      "viewSet",
      "viewZoom", // FR-4 — main → renderer: the View menu's zoom, as an act for the head
      "themeState", // FR-4 — the app's one theme, main's (Light · Dark · Auto)
      "themeSet",
      "deckSet", // GV round 3 — Godview's deck said by name; main moves the lights and lends ⌘W by it
      "usersUpdate", // UA-3 — the Account page's profile write (main owns users.json)
      "usersList", // UA-5 — the roster; one truth for switcher + tray submenu
      "usersCreate", // UA-5 — mint user N under the §3.3 lock, then attach
      "usersSwitch", // UA-5/UA-D15 — attach re-target + window reload
      "screenshotCapture", // SNAP-D3 — the native screenshot helper, one capture at a time
      "screenshotResult", // SNAP-3 — main → renderer: the View menu's capture, told to the page
      "screenshotPreview",
      "screenshotStillBytes", // HN-D7 — a retained still's bytes, for the desk's print of a snapshot
      "screenshotStillKept", // HN-4 — whether a still is kept, before a pane is given its path
      "handPictureWrite",
      "handFileWrite",
      "handFileKept",
      "rendererReplace", // DK-9 — the window's renderer replaced at its own asking (a plugin's kinds)
      "appQuit", // the pause screen's Quit VibeField: the person's own quit, through its questions
      "browserCache", // HTTP cache review and single-use confirmation in Storage
      "vaultMaintenance",
      "deleteAllData", // Delete all data: one person, after the system's owner check
      // BP-D4's Clear, then Clear of one profile or all (BP-D19 A); since the BP mend (2026-11-27), when BP-D4's own door
      // retired, the browser profiles' `clear` is its one asker, so the channel stays
      "browserDataClear",
      // BP-S1b — the browser profiles' list main keeps on this Mac: its read, its five changes, and its changed event
      "browserProfilesList",
      "browserProfileCreate",
      "browserProfileRename",
      "browserProfileRecolor",
      "browserProfileDelete", // BP-S7 — Delete…, in BP-S3's remove's place: off the list, cleared, its pages ended
      "browserProfilesLastUsed",
      "browserProfilesChanged",
      "simulatorSetupCheck",
      "simulatorSetupOpen",
      // item 568's C — Settings' Remove VibeField's simulators: its read and its remove
      "simulatorsMadeRead",
      "simulatorsMadeRemove",
      "clipboardRead", // item 102 — a paste's read through main, for the focused product window
      // HN-5 — a copy's picture written through main, for a registered window (no focus, LC-18)
      "clipboardWriteImage",
      "pictureSave", // item 578 — a print's picture saved where the person chooses, through main's own panel
      // SD-2 (DESIGN.md §14, §8 "Settings → Sound") — the window's attention, a Play in Settings, the player's state
      "soundAttention",
      "soundPreview",
      "soundState",
      "vitalsOpen", // VT-2c — Settings → Diagnostics' Open Vitals: main opens or focuses the Vitals window
      "mediaGrant", // HR-V5 — the product window's video door: main adds its grant to its media requests
    ]);
  });

  it("pins the exact channel strings (a new or renamed channel must move the spec table first)", () => {
    expect(IPC_CHANNELS).toEqual({
      zoomHaptic: "vibefield:shell:zoom-haptic",
      windowBootstrap: "vibefield:shell:window-bootstrap",
      prepareClose: "vibefield:shell:prepare-close",
      closeResult: "vibefield:shell:close-result",
      rendererLogPort: "vibefield:logging:renderer-port",
      diagnosticsPort: "vibefield:diagnostics:host-port",
      liveSurfacePorts: "vibefield:live-surfaces:host-ports",
      shellCommand: "vibefield:shell:command",
      desktopState: "vibefield:shell:desktop-state",
      updateCheck: "vibefield:update:check",
      updateSetEnabled: "vibefield:update:set-enabled",
      updateSetChannel: "vibefield:update:set-channel",
      updateDecline: "vibefield:update:decline",
      updatePrepareRestart: "vibefield:update:prepare-restart",
      updateConfirmRestart: "vibefield:update:confirm-restart",
      updateDoctor: "vibefield:update:doctor",
      updateDownload: "vibefield:update:download",
      updateMoveToApplications: "vibefield:update:move-to-applications",
      viewState: "vibefield:view:state",
      viewSet: "vibefield:view:set",
      viewZoom: "vibefield:view:zoom",
      themeState: "vibefield:theme:state",
      themeSet: "vibefield:theme:set",
      deckSet: "vibefield:deck:set",
      usersUpdate: "vibefield:users:update",
      usersList: "vibefield:users:list",
      usersCreate: "vibefield:users:create",
      usersSwitch: "vibefield:users:switch",
      screenshotCapture: "vibefield:screenshot:capture",
      screenshotResult: "vibefield:screenshot:result",
      screenshotPreview: "vibefield:screenshot:preview",
      screenshotStillBytes: "vibefield:screenshot:still-bytes",
      screenshotStillKept: "vibefield:screenshot:still-kept",
      handPictureWrite: "vibefield:screenshot:hand-picture-write",
      handFileWrite: "vibefield:screenshot:hand-file-write",
      handFileKept: "vibefield:screenshot:hand-file-kept",
      rendererReplace: "vibefield:shell:renderer-replace",
      appQuit: "vibefield:shell:quit",
      browserCache: "vibefield:browser:http-cache",
      vaultMaintenance: "vibefield:storage:vault-maintenance",
      deleteAllData: "vibefield:storage:delete-all-data",
      browserDataClear: "vibefield:browser:clear-data",
      browserProfilesList: "vibefield:browser:profiles-list",
      browserProfileCreate: "vibefield:browser:profile-create",
      browserProfileRename: "vibefield:browser:profile-rename",
      browserProfileRecolor: "vibefield:browser:profile-recolor",
      browserProfileDelete: "vibefield:browser:profile-delete",
      browserProfilesLastUsed: "vibefield:browser:profiles-last-used",
      browserProfilesChanged: "vibefield:browser:profiles-changed",
      simulatorSetupCheck: "vibefield:simulator:setup-check",
      simulatorSetupOpen: "vibefield:simulator:setup-open",
      simulatorsMadeRead: "vibefield:simulator:made-read",
      simulatorsMadeRemove: "vibefield:simulator:made-remove",
      clipboardRead: "vibefield:clipboard:read",
      clipboardWriteImage: "vibefield:clipboard:write-image",
      pictureSave: "vibefield:picture:save",
      soundAttention: "vibefield:sound:attention",
      soundPreview: "vibefield:sound:preview",
      soundState: "vibefield:sound:state",
      vitalsOpen: "vibefield:vitals:open",
      mediaGrant: "vibefield:media:grant",
    });
  });

  it("the renderer replacement door (DK-9) names its reason and nothing else does", () => {
    expect(RendererReplaceRequest.parse({ reason: "plugin-kinds" })).toEqual({
      reason: "plugin-kinds",
    });
    // item 212 (RV #29) — the person's Try again on the field service's notice: the reload's bootstrap is their ask
    expect(RendererReplaceRequest.parse({ reason: "field-service" })).toEqual({
      reason: "field-service",
    });
    expect(() => RendererReplaceRequest.parse({})).toThrow();
    expect(() => RendererReplaceRequest.parse({ reason: "because" })).toThrow();
    expect(RendererReplaceResult.parse({ replacing: true })).toEqual({ replacing: true });
    expect(() => RendererReplaceResult.parse({ replacing: false })).toThrow();
  });

  it("Clear browsing data (BP-D4) answers counts only — no path, no site, no size", () => {
    expect(BrowserDataClearResult.parse({ profiles: 1, pages: 3 })).toEqual({
      profiles: 1,
      pages: 3,
    });
    expect(BrowserDataClearResult.parse({ profiles: 0, pages: 0 })).toEqual({
      profiles: 0,
      pages: 0,
    });
    for (const bad of [
      {},
      { profiles: 1 },
      { profiles: -1, pages: 0 },
      { profiles: 1.5, pages: 0 },
      { profiles: 65, pages: 0 },
    ])
      expect(BrowserDataClearResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("the clipboard read door (item 102)", () => {
  it("asks with nothing, and answers the text or an honest refusal", () => {
    expect(ClipboardReadRequest.parse({})).toEqual({});
    expect(ClipboardReadResult.parse({ status: "read", text: "ls\n" })).toEqual({
      status: "read",
      text: "ls\n",
    });
    expect(ClipboardReadResult.parse({ status: "refused", reason: "unfocused" })).toEqual({
      status: "refused",
      reason: "unfocused",
    });
    expect(
      ClipboardReadResult.parse({ status: "refused", reason: "too-large", bytes: 5_000_000 }),
    ).toMatchObject({ reason: "too-large", bytes: 5_000_000 });
    for (const bad of [
      {},
      { status: "read" },
      { status: "read", text: 1 },
      { status: "refused" },
      { status: "refused", reason: "because" },
      { status: "refused", reason: "too-large", bytes: -1 },
    ])
      expect(ClipboardReadResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("reads the cell's paste ceiling by reference, never a number of its own, in UTF-8 bytes", () => {
    expect(SHELL_CLIPBOARD.READ_MAX_BYTES).toBe(TERMINAL_PIPELINE.MAX_PASTE_BYTES);
    // the pane's own carry is smaller, and D6 refuses past it in the line's words
    expect(TERMINAL_PIPELINE.MAX_CONTROL_MESSAGE_BYTES).toBeLessThan(
      SHELL_CLIPBOARD.READ_MAX_BYTES,
    );
    const atBound = "é".repeat(SHELL_CLIPBOARD.READ_MAX_BYTES / 2);
    expect(ClipboardReadResult.safeParse({ status: "read", text: atBound }).success).toBe(true);
    expect(ClipboardReadResult.safeParse({ status: "read", text: `${atBound}x` }).success).toBe(
      false,
    );
  });
});

describe("the clipboard picture door (HN-5)", () => {
  it("answers written, or an honest refusal with the size it refused", () => {
    expect(ClipboardWriteImageResult.parse({ status: "written" })).toEqual({ status: "written" });
    expect(ClipboardWriteImageResult.parse({ status: "refused", reason: "not-an-image" })).toEqual({
      status: "refused",
      reason: "not-an-image",
    });
    const past = SHELL_CLIPBOARD.WRITE_IMAGE_MAX_BYTES + 1;
    expect(
      ClipboardWriteImageResult.parse({ status: "refused", reason: "too-large", bytes: past }),
    ).toMatchObject({ reason: "too-large", bytes: past });
    // a tolerant reader: a later field rides through
    expect(ClipboardWriteImageResult.parse({ status: "written", later: 1 })).toMatchObject({
      status: "written",
    });
    for (const bad of [
      {},
      { status: "wrote" },
      { status: "refused" },
      { status: "refused", reason: "because" },
      { status: "refused", reason: "too-large", bytes: -1 },
      { status: "refused", reason: "too-large", bytes: 1.5 },
      // LC-18: the write asks no focus, so a window behind is no refusal of it
      { status: "refused", reason: "unfocused" },
    ])
      expect(ClipboardWriteImageResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("bounds a picture by the kept still's cap, by reference — never a number of its own", () => {
    expect(SHELL_CLIPBOARD.WRITE_IMAGE_MAX_BYTES).toBe(SCREENSHOT_STILL.MAX_BYTES);
    expect(SCREENSHOT_STILL.MAX_BYTES).toBe(64 * 1024 * 1024);
  });

  it("bounds the words by the copy door's one bound, 64 KiB of UTF-8 (LC-19)", () => {
    expect(SHELL_CLIPBOARD.WRITE_TEXT_MAX_BYTES).toBe(64 * 1024);
  });
});

describe("a copy's refusal, typed for the page (HN-5)", () => {
  it("names its reason; a size refusal, what it measured, its size and its bound", () => {
    for (const refusal of [
      { reason: "too-large", what: "words", bytes: 80_000, max: 65_536 },
      { reason: "too-large", what: "picture", bytes: 70_000_000, max: 67_108_864 },
      { reason: "too-large", what: "words-as-sent", bytes: 80_000, max: 65_465 },
      { reason: "not-an-image" },
    ])
      expect(ClipboardCopyRefusal.parse(refusal)).toEqual(refusal);
    // a tolerant reader: a later field rides through
    expect(ClipboardCopyRefusal.parse({ reason: "not-an-image", later: 1 })).toMatchObject({
      reason: "not-an-image",
    });
  });

  it("is never a size within its bound, nor an Error — whose terms the bridge would drop", () => {
    for (const bad of [
      {},
      { reason: "unfocused" },
      { reason: "too-large" },
      { reason: "too-large", what: "sound", bytes: 2, max: 1 },
      { reason: "too-large", what: "words", bytes: 1.5, max: 1 },
      { reason: "too-large", what: "words", bytes: 65_536, max: 65_536 },
      { reason: "too-large", what: "picture", bytes: 8, max: 67_108_864 },
    ])
      expect(ClipboardCopyRefusal.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(ClipboardCopyRefusal.safeParse(new Error("the words hold 80 KB")).success).toBe(false);
  });
});

describe("the product window's video door (HR-V5, S19.5)", () => {
  // what Chat's thread hands main over IPC_CHANNELS.mediaGrant: the service's loopback origin, its grant (rosetta's
  // `<payload>.<mac>` in base64url), the ticket's expiry in epoch ms
  const ORIGIN = "http://127.0.0.1:51234";
  const GRANT = "eyJ2IjoxfQ.c2lnbmF0dXJl";
  const valid = { origin: ORIGIN, grant: GRANT, expiresAt: 1_700_000_000_000 };

  it("takes a grant and keeps its three fields alone; null is the clear", () => {
    expect(MediaGrantHandoff.parse(valid)).toEqual(valid);
    // a tolerant reader: a later field rides the schema, and the door's reading keeps the three alone
    expect(MediaGrantHandoff.parse({ ...valid, later: 1 })).toMatchObject({ later: 1 });
    expect(readMediaGrant({ ...valid, later: 1 })).toEqual({ ok: true, grant: valid });
    expect(MediaGrantMessage.parse(null)).toBeNull();
    expect(readMediaGrant(null)).toEqual({ ok: true, grant: null });
    expect(MediaGrantHandoff.safeParse(null).success).toBe(false);
  });

  it.each([
    ["base64url with its dot", GRANT],
    ["token68's padding", "abc+/~-_.xyz=="],
    ["at the bound", "a".repeat(MEDIA_GRANT_MAX_CHARS)],
  ])("takes a grant fit for a header: %s", (_case, grant) => {
    expect(MediaGrantHandoff.safeParse({ ...valid, grant }).success).toBe(true);
    expect(readMediaGrant({ ...valid, grant })).toEqual({ ok: true, grant: { ...valid, grant } });
  });

  it.each([
    ["a CR and LF", `${GRANT}\r\nX-Injected: 1`],
    ["a lone LF at its end", `${GRANT}\n`],
    ["a space", `Rosetta-Grant ${GRANT}`],
    ["a tab", `${GRANT}\tx`],
    ["a comma", `${GRANT},x`],
    ["a quote", `${GRANT}"`],
    ["a padding before its end", "ab=c"],
    ["empty", ""],
    ["past the bound", "a".repeat(MEDIA_GRANT_MAX_CHARS + 1)],
    ["not a string", 42],
  ])("refuses a grant that is not fit for a header: %s", (_case, grant) => {
    expect(MediaGrantHandoff.safeParse({ ...valid, grant }).success).toBe(false);
    expect(readMediaGrant({ ...valid, grant })).toEqual({ ok: false, refusal: "grant" });
  });

  it.each([
    "https://127.0.0.1:51234",
    "http://localhost:51234",
    "http://127.0.0.1:51234/api",
    "http://127.0.0.1:51234/",
    "http://127.0.0.1",
    "http://127.0.0.1:0",
    "http://127.0.0.1:65536",
    "http://127.0.0.1:051234",
    "http://127.0.0.2:51234",
    "ws://127.0.0.1:51234",
    "https://host.ts.net:9424",
    "",
  ])("refuses an origin that is not the service's loopback origin: %s", (origin) => {
    expect(MediaGrantHandoff.safeParse({ ...valid, origin }).success).toBe(false);
    expect(readMediaGrant({ ...valid, origin })).toEqual({ ok: false, refusal: "origin" });
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["not a number", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
    ["infinite, below", Number.NEGATIVE_INFINITY],
    ["a string", "1700000000000"],
    ["absent", undefined],
  ])("refuses an expiry that is not a time: %s", (_case, expiresAt) => {
    expect(MediaGrantHandoff.safeParse({ ...valid, expiresAt }).success).toBe(false);
    expect(readMediaGrant({ ...valid, expiresAt })).toEqual({ ok: false, refusal: "expires-at" });
  });

  it.each([
    ["a string", GRANT],
    ["a number", 1],
    ["a boolean", true],
    ["an array", [ORIGIN, GRANT, 1]],
    ["undefined", undefined],
  ])("refuses what is not an object: %s", (_case, raw) => {
    expect(MediaGrantMessage.safeParse(raw).success).toBe(false);
    expect(readMediaGrant(raw)).toEqual({ ok: false, refusal: "not-an-object" });
  });

  it("names the first field that failed, in the message's order, and never carries a value", () => {
    const bad = { origin: "https://evil.example", grant: `${GRANT}\r\n`, expiresAt: 0 };
    expect(readMediaGrant(bad)).toEqual({ ok: false, refusal: "origin" });
    expect(readMediaGrant({ ...bad, origin: ORIGIN })).toEqual({ ok: false, refusal: "grant" });
    const refused = readMediaGrant({ ...valid, grant: `${GRANT} x` });
    expect(JSON.stringify(refused)).not.toContain(GRANT);
  });

  it("bounds a grant by the window's ticket's own bound", () => {
    expect(IndexOpenTicket.shape.grant.maxLength).toBe(MEDIA_GRANT_MAX_CHARS);
  });
});

describe("the app's one theme (FR-4, FC-D5)", () => {
  it("is three states — Light, Dark, Auto — and resolves to two themes", () => {
    expect(ThemePreference.options).toEqual(["light", "dark", "auto"]);
    expect(ThemeState.parse({ preference: "auto", resolved: "dark" })).toEqual({
      preference: "auto",
      resolved: "dark",
    });
    // The old sticky boolean is not a theme: a `{dark}` from an older page is refused.
    expect(ThemeState.safeParse({ dark: true }).success).toBe(false);
    expect(ThemeState.safeParse({ preference: "auto", resolved: "auto" }).success).toBe(false);
    expect(ThemeState.safeParse({ preference: "sepia", resolved: "light" }).success).toBe(false);
  });

  it("chooses by name — there is no toggle to argue with", () => {
    expect(ThemeSetRequest.parse({ preference: "dark" })).toEqual({ preference: "dark" });
    expect(ThemeSetRequest.safeParse({}).success).toBe(false);
    expect(ThemeSetRequest.safeParse({ dark: true }).success).toBe(false);
  });

  it("reads Auto as the OS's theme and the other two as themselves", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("the frame's active view (FR-1)", () => {
  it("names the four views in the track's order, the canvas first", () => {
    expect(FrameView.options).toEqual(["canvas", "godview", "history", "assistant"]);
    expect(FrameViewState.parse({ view: "godview" })).toEqual({ view: "godview" });
    expect(FrameViewState.safeParse({}).success).toBe(false);
    // GT-D2's bit is gone, not aliased: an old main's `{open}` is not a view.
    expect(FrameViewState.safeParse({ open: true }).success).toBe(false);
    expect(FrameViewState.safeParse({ view: "rooms" }).success).toBe(false);
  });

  it("asks for a view by name — there is no flip to argue with", () => {
    expect(FrameViewSetRequest.parse({ view: "history" })).toEqual({ view: "history" });
    expect(FrameViewSetRequest.safeParse({}).success).toBe(false);
    expect(FrameViewSetRequest.safeParse({ open: true }).success).toBe(false);
  });

  it("sends the View menu's zoom as one of its three acts — never a level, never a fit (FR-4, 3b)", () => {
    for (const act of ["in", "out", "actual"] as const) {
      expect(FrameZoomRequest.parse({ act })).toEqual({ act });
    }
    // ⇧1's fit has no menu item (nothing new in the menu bar), and the camera
    // is the page's: main sends an act, never a zoom it would have to know.
    expect(FrameZoomRequest.safeParse({ act: "fit" }).success).toBe(false);
    expect(FrameZoomRequest.safeParse({ zoom: 1.25 }).success).toBe(false);
    expect(FrameZoomRequest.safeParse({}).success).toBe(false);
  });

  it("names the four views in the track's order, Chat by its wire id (SP-1b: every view is built)", () => {
    expect(FrameView.options).toEqual(["canvas", "godview", "history", "assistant"]);
  });

  it("passes unknown fields through, like every other inbound shape (EL9)", () => {
    expect(FrameViewState.parse({ view: "canvas", future: "field" })).toEqual({
      view: "canvas",
      future: "field",
    });
  });
});

describe("Godview's deck, said to main by name (round 3 — GV-D6, GV-D11)", () => {
  it("has three states — away, up, maximized — or none", () => {
    expect(GodviewDeckState.options).toEqual(["away", "up", "maximized"]);
    for (const deck of GodviewDeckState.options) {
      expect(GodviewDeckSetRequest.parse({ deck })).toEqual({ deck });
    }
    // A window whose page has no deck to speak of says so: null, never silence.
    expect(GodviewDeckSetRequest.parse({ deck: null })).toEqual({ deck: null });
    expect(GodviewDeckSetRequest.safeParse({}).success).toBe(false);
    expect(GodviewDeckSetRequest.safeParse({ deck: "full" }).success).toBe(false);
    expect(GodviewDeckSetRequest.safeParse({ deck: true }).success).toBe(false);
  });

  it("never carries a position: the page names a state and main owns the numbers", () => {
    // Coordinates are not a request…
    expect(GodviewDeckSetRequest.safeParse({ x: 12, y: 9 }).success).toBe(false);
    expect(GodviewDeckSetRequest.safeParse({ deck: { x: 12, y: 9 } }).success).toBe(false);
    // …and not an answer: the lights are named by where they stand.
    expect(WindowLights.options).toEqual(["head", "bar", "none"]);
    expect(
      WindowLightsState.safeParse({ deck: "maximized", lights: { x: 12, y: 9 } }).success,
    ).toBe(false);
  });

  it("is answered with what main holds: the deck as said, and where the lights stand", () => {
    expect(WindowLightsState.parse({ deck: "maximized", lights: "bar" })).toEqual({
      deck: "maximized",
      lights: "bar",
    });
    expect(WindowLightsState.parse({ deck: null, lights: "head" })).toEqual({
      deck: null,
      lights: "head",
    });
    // A window with no inset lights (not a Mac, a default title bar) is told so.
    expect(WindowLightsState.parse({ deck: "maximized", lights: "none" }).lights).toBe("none");
    expect(WindowLightsState.safeParse({ deck: "up" }).success).toBe(false);
    expect(WindowLightsState.safeParse({ lights: "head" }).success).toBe(false);
    expect(WindowLightsState.safeParse({ deck: "up", lights: "tray" }).success).toBe(false);
  });

  it("passes unknown fields through, like every other inbound shape (EL9)", () => {
    expect(GodviewDeckSetRequest.parse({ deck: "up", future: "field" })).toEqual({
      deck: "up",
      future: "field",
    });
    expect(WindowLightsState.parse({ deck: "up", lights: "head", future: 1 })).toEqual({
      deck: "up",
      lights: "head",
      future: 1,
    });
  });
});

describe("tray shell commands and app preferences", () => {
  it("keeps desired preferences separate from native desktop capability truth", () => {
    expect(
      DesktopShellState.parse({
        tray: {
          availability: "unavailable",
          placement: "unknown",
          backgroundShellEffective: false,
          issue: {
            code: "DESKTOP_TRAY_UNAVAILABLE",
            message: "status item creation failed",
          },
        },
      }).tray,
    ).toMatchObject({
      availability: "unavailable",
      placement: "unknown",
      backgroundShellEffective: false,
    });
    expect(
      DesktopShellState.parse({
        tray: {
          availability: "available",
          placement: "offscreen",
          backgroundShellEffective: false,
          issue: {
            code: "DESKTOP_TRAY_OFFSCREEN",
            message: "macOS placed the status item outside the visible menu bar",
          },
        },
      }).tray.issue?.code,
    ).toBe("DESKTOP_TRAY_OFFSCREEN");
    expect(
      DesktopShellState.safeParse({
        tray: {
          availability: "unavailable",
          placement: "unknown",
          backgroundShellEffective: true,
          issue: { code: "UNKNOWN", message: "bad" },
        },
      }).success,
    ).toBe(false);
  });

  it("item 315 — a quit that has gone ahead rides the desktop state as one boolean, absent from an older shell", () => {
    const tray = {
      availability: "available",
      placement: "visible",
      backgroundShellEffective: false,
      issue: null,
    };
    expect(DesktopShellState.parse({ tray, quitting: true }).quitting).toBe(true);
    expect(DesktopShellState.parse({ tray, quitting: false }).quitting).toBe(false);
    // a shell older than item 315 says nothing of it, which the window reads as not quitting
    expect(DesktopShellState.parse({ tray }).quitting).toBeUndefined();
    // a word or a number is not the quit's truth
    expect(DesktopShellState.safeParse({ tray, quitting: "yes" }).success).toBe(false);
    expect(DesktopShellState.safeParse({ tray, quitting: 1 }).success).toBe(false);
  });

  it("BP-1c — the desk browser's sign-ins ride the desktop state as one word, never a path", () => {
    const tray = {
      availability: "available",
      placement: "visible",
      backgroundShellEffective: false,
      issue: null,
    };
    expect(DesktopShellState.parse({ tray, browser: { signIns: "kept" } }).browser).toEqual({
      signIns: "kept",
    });
    expect(
      DesktopShellState.parse({ tray, browser: { signIns: "until-quit" } }).browser?.signIns,
    ).toBe("until-quit");
    // a shell older than BP-1c says nothing of it
    expect(DesktopShellState.parse({ tray }).browser).toBeUndefined();
    // the two words alone: anything else is not the desktop's truth
    expect(DesktopShellState.safeParse({ tray, browser: { signIns: "maybe" } }).success).toBe(
      false,
    );
    expect(DesktopBrowserSignIns.options).toEqual(["kept", "until-quit"]);
  });

  it("AU-1 — every update-view fixture parses as the desktop state's update", () => {
    // the preload drops the WHOLE desktop state when it fails to parse (`preload/desktop-state.ts`): a view field the
    // contract does not take blanks the tray facts and the Settings card together
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
    const views = readdirSync(fixtures).filter((f) => f.startsWith("update-view."));
    expect(views.length).toBeGreaterThanOrEqual(5);
    for (const f of views) {
      const raw: unknown = JSON.parse(readFileSync(join(fixtures, f), "utf8"));
      const parsed = DesktopShellState.shape.update.safeParse(raw);
      const issues = parsed.success ? "" : JSON.stringify(parsed.error.issues);
      expect(parsed.success, `${f}: ${issues}`).toBe(true);
    }
  });

  it("item 212 (RV #29) — the field service rides the desktop state typed, never as a passthrough blob", () => {
    const tray = {
      availability: "available",
      placement: "visible",
      backgroundShellEffective: false,
      issue: null,
    };
    const withFieldd = (fieldd: unknown) => DesktopShellState.safeParse({ tray, fieldd });
    // a state the shell has no name for is not the desktop's truth (the preload drops the whole state)
    expect(withFieldd({ service: "fieldd", state: "imaginary" }).success).toBe(false);
    expect(withFieldd({ service: "updates", state: "crash-loop" }).success).toBe(false);
    expect(withFieldd({ service: "fieldd", state: "crash-loop", failures: 0 }).success).toBe(false);
    expect(withFieldd({ service: "fieldd", state: "recovering", attempt: -1 }).success).toBe(false);
    const crashLoop = { service: "fieldd", state: "crash-loop", failures: 3 };
    expect(withFieldd(crashLoop).data?.fieldd).toEqual(crashLoop);
    // null: up, or coming up; absent: a shell older than item 212, which the window reads as unknown
    expect(DesktopShellState.parse({ tray, fieldd: null }).fieldd).toBeNull();
    expect(DesktopShellState.parse({ tray }).fieldd).toBeUndefined();
    expect(FIELDD_LINK.SERVICE).toBe("fieldd");
    expect(FielddLinkState.options).toEqual([
      "recovering",
      "crash-loop",
      "unresponsive",
      "vault-offline",
      "vault-busy",
      "vault-maintenance",
      "vault-incompatible",
      "vault-wrong-drive",
      "vault-unclean",
    ]);
    for (const state of FielddLinkState.options.filter((k) => k.startsWith("vault-"))) {
      expect(withFieldd({ service: "fieldd", state }).success).toBe(true);
    }
  });

  it("the pause screen's acts ride the vault door by name, and answer with an outcome of their own", () => {
    expect(VaultAwayAction.options).toEqual(["unshare"]);
    expect(VaultRequest.parse({ action: "unshare" })).toEqual({ action: "unshare" });
    // a name and nothing else, as every request through this door: no folder is ever a window's to give
    expect(VaultRequest.safeParse({ action: "unshare", count: 3 }).success).toBe(false);
    expect(VaultRequest.safeParse({ action: "unshare", path: "/Volumes/x" }).success).toBe(false);
    expect(VaultRequest.safeParse({ action: "locate" }).success).toBe(false);
    expect(VaultRequest.safeParse({ action: "stop-sharing" }).success).toBe(false);
    expect(VaultResult.parse({ state: "done", action: "unshare" })).toEqual({
      state: "done",
      action: "unshare",
    });
    expect(
      VaultResult.parse({
        state: "running",
        action: "unshare",
        phase: "review",
        cancellable: false,
      }).state,
    ).toBe("running");
    // nothing was paused, so nothing is said of a restart; and Storage's own acts keep their own answer
    expect(VaultResult.safeParse({ state: "done", action: "unshare", stopped: 3 }).success).toBe(
      false,
    );
    expect(VaultResult.safeParse({ state: "done", action: "move" }).success).toBe(false);
    expect(
      VaultResult.safeParse({ state: "finished", action: "unshare", restarted: false }).success,
    ).toBe(false);
    expect(VaultAction.options).toEqual(["place", "move", "export", "import", "remove-old-copy"]);
  });

  it("a paused vault's facts ride the field service typed: a name and numbers, never a guess", () => {
    const paused = (vault: unknown) =>
      FielddLinkUnavailable.safeParse({ service: "fieldd", state: "vault-offline", vault });
    const known = {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: false,
      bytes: 78_100_000_000,
      checkedAt: 1,
    };
    expect(paused(known).data?.vault).toEqual(known);
    // never measured is null, and a vault on the computer's own disk has no drive to name
    const bare = { drive: null, folder: null, present: true, bytes: null, checkedAt: null };
    expect(paused(bare).data?.vault).toEqual(bare);
    expect(paused({ ...bare, recovery: "running" }).data?.vault?.recovery).toBe("running");
    expect(paused({ ...known, drive: "" }).success).toBe(false);
    expect(paused({ ...known, drive: "x".repeat(256) }).success).toBe(false);
    expect(paused({ ...known, folder: "" }).success).toBe(false);
    expect(paused({ ...known, folder: undefined }).success).toBe(false);
    expect(paused({ ...known, bytes: -1 }).success).toBe(false);
    expect(paused({ ...known, bytes: 1.5 }).success).toBe(false);
    expect(paused({ ...known, present: undefined }).success).toBe(false);
    expect(paused({ ...known, recovery: "forced" }).success).toBe(false);
    // a check of the vault that did not finish says so, and is never said as a "false"
    const unchecked = { service: "fieldd", state: "vault-offline", unchecked: true };
    expect(FielddLinkUnavailable.parse(unchecked)).toEqual(unchecked);
    expect(FielddLinkUnavailable.safeParse({ ...unchecked, unchecked: false }).success).toBe(false);
    // each state has its own exit status, and no two share one
    const codes = Object.values(FIELDD_VAULT_EXIT);
    expect(new Set(codes).size).toBe(FielddVaultState.options.length);
    expect(FIELDD_VAULT_EXIT["vault-wrong-drive"]).toBe(85);
    expect(FIELDD_VAULT_EXIT["vault-unclean"]).toBe(86);
  });

  it("item 212 (RV #29, RV #67) — every fieldd-link fixture parses as the desktop state's fieldd, one per state", () => {
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
    const links = readdirSync(fixtures).filter((f) => f.startsWith("fieldd-link-unavailable."));
    const states = new Set<string>();
    for (const f of links) {
      const raw: unknown = JSON.parse(readFileSync(join(fixtures, f), "utf8"));
      const parsed = DesktopShellState.shape.fieldd.safeParse(raw);
      const issues = parsed.success ? "" : JSON.stringify(parsed.error.issues);
      expect(parsed.success, `${f}: ${issues}`).toBe(true);
      if (parsed.data) states.add(parsed.data.state);
    }
    // EL9: main writes every state and the window reads every one, so each has its fixture for both sides
    expect([...states].sort()).toEqual([...FielddLinkState.options].sort());
  });

  it("keeps the renderer command set closed", () => {
    expect(ShellCommandRequest.parse({ command: "open-settings" }).command).toBe("open-settings");
    expect(ShellCommandRequest.parse({ command: "open-diagnostics" }).command).toBe(
      "open-diagnostics",
    );
    // TS-4 — the status item's Connect Your Devices… and the away notice's Connect…
    expect(ShellCommandRequest.parse({ command: "open-connect" }).command).toBe("open-connect");
    expect(ShellCommandRequest.safeParse({ command: "run-plugin-code" }).success).toBe(false);
  });

  it("requires a complete effective preference snapshot", () => {
    expect(
      AppPreferences.parse({ showTray: true, backgroundShell: false, syncPosture: "opt-in" }),
    ).toEqual({
      showTray: true,
      backgroundShell: false,
      screenshotHotkey: true,
      syncPosture: "opt-in",
      // AL-3: an older daemon's snapshot has no confirmQuit; the default is to ask
      confirmQuit: true,
      // TS-4: nor connectAsks; the asks to connect stay on until the person turns them off
      connectAsks: true,
      // AL-6: nor keepRunningOnQuit; a quit quits until the person says otherwise
      keepRunningOnQuit: false,
      // SD-2: nor sounds; they play until the person turns them off (and with no Quiet, no soundsQuietUntil)
      sounds: true,
      // VT-2b: nor recordVitals; an older daemon records and has no switch
      recordVitals: true,
    });
    expect(AppPreferences.safeParse({ showTray: true }).success).toBe(false);
    // UA-6: the posture is part of the EFFECTIVE snapshot, so a caller can
    // never be handed one that leaves it to guess (the daemon folds the default).
    expect(AppPreferences.safeParse({ showTray: true, backgroundShell: true }).success).toBe(false);
  });

  it("accepts the boolean preference mutations, and the posture's own word", () => {
    expect(
      AppPreferenceSetParams.safeParse({ key: APP_PREFERENCE_KEYS.CONNECT_ASKS, value: false })
        .success,
    ).toBe(true);
    expect(
      AppPreferenceSetParams.safeParse({ key: APP_PREFERENCE_KEYS.CONNECT_ASKS, value: "opt-in" })
        .success,
    ).toBe(false);
    expect(
      AppPreferenceSetParams.safeParse({ key: APP_PREFERENCE_KEYS.SCREENSHOT_HOTKEY, value: false })
        .success,
    ).toBe(true);
    expect(
      AppPreferenceSetParams.safeParse({
        key: APP_PREFERENCE_KEYS.SCREENSHOT_HOTKEY,
        value: "opt-in",
      }).success,
    ).toBe(false);
    expect(
      AppPreferenceSetParams.parse({
        key: APP_PREFERENCE_KEYS.SHOW_TRAY,
        value: false,
      }),
    ).toMatchObject({ key: "desktop.showTray", value: false });
    expect(AppPreferenceSetParams.safeParse({ key: "desktop.unknown", value: true }).success).toBe(
      false,
    );
    expect(
      AppPreferenceSetParams.safeParse({
        key: APP_PREFERENCE_KEYS.BACKGROUND_SHELL,
        value: "yes",
      }).success,
    ).toBe(false);
    // UA-D7 — not every preference is a switch. The value union widened by
    // exactly the posture's vocabulary and nothing else.
    expect(
      AppPreferenceSetParams.parse({
        key: APP_PREFERENCE_KEYS.MESH_SYNC_POSTURE,
        value: "opt-in",
      }),
    ).toMatchObject({ key: "mesh.syncPosture", value: "opt-in" });
    expect(
      AppPreferenceSetParams.safeParse({
        key: APP_PREFERENCE_KEYS.MESH_SYNC_POSTURE,
        value: "paranoid",
      }).success,
    ).toBe(false);
  });
});

describe("AH-3/AH-4 static shell provider", () => {
  it("pins the folder picker to its two declared purposes and bounded result union", () => {
    expect(ShellDialogPickFolderParams.parse({ purpose: "workspace.export" })).toEqual({
      purpose: "workspace.export",
    });
    expect(ShellDialogPickFolderParams.parse({ purpose: "artifact.publish" })).toEqual({
      purpose: "artifact.publish",
    });
    expect(ShellDialogPickFolderParams.safeParse({ purpose: "browse-anywhere" }).success).toBe(
      false,
    );
    expect(ShellDialogPickFolderResult.parse({ canceled: true })).toEqual({ canceled: true });
    expect(
      ShellDialogPickFolderResult.parse({ canceled: false, path: "/Users/me/Sites/demo" }),
    ).toEqual({ canceled: false, path: "/Users/me/Sites/demo" });
    expect(ShellDialogPickFolderResult.parse({ canceled: false, path: "C:\\Sites\\demo" })).toEqual(
      { canceled: false, path: "C:\\Sites\\demo" },
    );
    expect(ShellDialogPickFolderResult.safeParse({ canceled: false }).success).toBe(false);
    expect(
      ShellDialogPickFolderResult.safeParse({ canceled: false, path: "relative/demo" }).success,
    ).toBe(false);
  });

  it("accepts only bounded credential-free HTTPS external URLs", () => {
    expect(ShellOpenExternalParams.parse({ url: "https://device.example.ts.net:12000/" }).url).toBe(
      "https://device.example.ts.net:12000/",
    );
    for (const url of [
      "http://device.example.ts.net:12000/",
      "https://user:pass@device.example.ts.net:12000/",
      " https://device.example.ts.net:12000/",
      "HTTPS://device.example.ts.net:12000/",
      "https://device.example.ts.net\\@evil.example/",
      "not a url",
      `https://example.com/${"x".repeat(2048)}`,
    ]) {
      expect(ShellOpenExternalParams.safeParse({ url }).success, url).toBe(false);
    }
  });

  it("GT-8a: opens a terminal link only as a canonical, credential-free http(s) URL", () => {
    for (const url of [
      // the dev server is the link a terminal prints most — http is admitted
      "http://localhost:3000/x",
      "https://example.com/",
      "http://127.0.0.1:8080/api?q=1#top",
      "http://[::1]:5173/",
      "https://xn--bcher-kva.example/docs",
      // exactly at the terminal's own bound
      `https://example.com/${"x".repeat(8192 - "https://example.com/".length)}`,
    ]) {
      expect(ShellOpenLinkParams.safeParse({ url }).success, url).toBe(true);
    }
    for (const url of [
      // credentials, in any arm
      "https://user:pass@example.com/",
      "https://user@example.com/",
      "http://:secret@localhost:3000/",
      // control characters: C0, DEL, C1
      "https://example.com/\u0007",
      "https://example.com/\u007f",
      "https://example.com/\u0085",
      // whitespace the parser would trim or encode
      " https://example.com/",
      "https://example.com/a b",
      "https://example.com/\t",
      "https://example.com/\u00a0",
      // invisible format characters the parser would erase or encode
      "https://exa\u200Bmple.com/",
      "https://example.com/\u202Egnp.exe",
      // backslashes, in the authority and in the query the parser keeps them in
      "https://example.com\\@evil.example/",
      "https://example.com/?next=\\evil",
      // every scheme but http and https
      "javascript:alert(1)",
      "file:///tmp/source.ts",
      "file:relative.ts",
      "mailto:team@example.com",
      "ftp://example.com/",
      "ftps://example.com/",
      "data:text/html,hi",
      "vscode://file/tmp/source.ts",
      // not the URL's own spelling: main opens only what the standard would print
      "HTTPS://example.com/",
      "https://example.com",
      "https:example.com",
      "http://0x7f.1/",
      "https://bücher.example/",
      // no host, or no URL at all
      "http://",
      "https:///",
      "http://[::1",
      "",
      // past the bound
      `https://example.com/${"x".repeat(8192)}`,
    ]) {
      expect(ShellOpenLinkParams.safeParse({ url }).success, JSON.stringify(url)).toBe(false);
    }
    expect(ShellOpenLinkResult.parse({ opened: true })).toEqual({ opened: true });
    expect(ShellOpenLinkResult.safeParse({ opened: false }).success).toBe(false);
    // the external door beside it keeps HTTPS-only for the callers that rely on it
    expect(ShellOpenExternalParams.safeParse({ url: "http://localhost:3000/x" }).success).toBe(
      false,
    );
  });

  it("GT-8a: names the characters a URL parser would silently repair", () => {
    expect(isUnambiguousLinkText("https://example.com/a%20b?q=1#top")).toBe(true);
    expect(isUnambiguousLinkText("file:///tmp/my%20project/source.ts#L42")).toBe(true);
    for (const text of [
      "a b",
      "a\tb",
      "a\nb",
      "a\u0000b",
      "a\u0085b",
      "a\u200Bb",
      "a\u2066b",
      "a\\b",
    ]) {
      expect(isUnambiguousLinkText(text), JSON.stringify(text)).toBe(false);
    }
  });

  it("GT-8a: reaches the browser through an INTERNAL provider verb no client calls", () => {
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.openLink");
    expect(SHELL_PROVIDER_METHODS).toContain("shell.openLink");
    expect(METHODS.some((method) => method.method === "shell.openLink")).toBe(false);
  });

  it("MA-D16: a made app's local view opens through an INTERNAL provider verb that takes no path", () => {
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.openMadeApp");
    expect(SHELL_PROVIDER_METHODS).toContain("shell.openMadeApp");
    expect(METHODS.some((method) => method.method === "shell.openMadeApp")).toBe(false);
    const hex = (digit: string) => digit.repeat(64);
    expect(ShellOpenMadeAppParams.safeParse({ appId: hex("a"), digest: hex("b") }).success).toBe(
      true,
    );
    for (const refused of [
      { appId: hex("a") },
      { appId: hex("a"), digest: "../../etc" },
      { appId: `${hex("a").slice(0, 60)}/../x`, digest: hex("b") },
      { appId: hex("A"), digest: hex("b") },
      { digest: hex("b"), path: "/tmp/x.html" },
    ]) {
      expect(ShellOpenMadeAppParams.safeParse(refused).success, JSON.stringify(refused)).toBe(
        false,
      );
    }
    expect(ShellOpenMadeAppResult.parse({ opened: true })).toEqual({ opened: true });
  });

  it("PT-S2 (R11); item 569: the attach's device list is a local `surface.simulator` read, carried by an INTERNAL provider verb, and its rows never hold a UDID", () => {
    expect(METHODS.find((method) => method.method === "surface.simulator.devices")).toEqual({
      surface: "product",
      method: "surface.simulator.devices",
      scope: "surface.simulator",
      idempotent: true,
      locality: "local",
    });
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.surfaces.simulatorDevices");
    expect(SHELL_PROVIDER_METHODS).toContain("shell.surfaces.simulatorDevices");
    expect(METHODS.some((method) => method.method === "shell.surfaces.simulatorDevices")).toBe(
      false,
    );
    // above main's own worst case for the call: the Xcode probe (5 s) and the list (8 s)
    expect(SURFACE_AUTHORITY_LIMITS.SIMULATOR_DEVICES_DEADLINE_MS).toBe(15_000);
    expect(ShellSurfacesSimulatorDevicesParams.parse({})).toEqual({});
    const row = {
      deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
      runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-1",
      name: "iPhone 17 Pro",
      booted: true,
    };
    expect(ShellSurfacesSimulatorDevicesResult.parse({ devices: [row] })).toEqual({
      devices: [row],
    });
    expect(ShellSurfacesSimulatorDevicesResult.parse({ devices: [] })).toEqual({ devices: [] });
    // a UDID anywhere refuses the whole list: main's own parse is the last door before fieldd
    expect(
      ShellSurfacesSimulatorDevicesResult.safeParse({
        devices: [{ ...row, udid: "F93EABF3-4281-4EB5-A5F6-A550FBE95CDC" }],
      }).success,
    ).toBe(false);
    expect(
      ShellSurfacesSimulatorDevicesResult.safeParse({
        devices: Array.from({ length: SURFACE_LIMITS.MAX_SIMULATOR_DEVICES + 1 }, () => row),
      }).success,
    ).toBe(false);
    // the runtimes installed here ride with them (the attach's third pick): CoreSimulator's ids, never a UDID
    const runtimes = ["com.apple.CoreSimulator.SimRuntime.iOS-26-1"];
    expect(ShellSurfacesSimulatorDevicesResult.parse({ devices: [], runtimes })).toEqual({
      devices: [],
      runtimes,
    });
    expect(
      ShellSurfacesSimulatorDevicesResult.safeParse({
        devices: [],
        runtimes: ["F93EABF3-4281-4EB5-A5F6-A550FBE95CDC"],
      }).success,
    ).toBe(false);
  });

  it("EY-0: an agent's call on a page is an INTERNAL provider verb, in a page form and a run-level form, and main's refusals are facts", () => {
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.surfaces.control");
    expect(SHELL_PROVIDER_METHODS).toContain("shell.surfaces.control");
    expect(METHODS.some((method) => method.method === "shell.surfaces.control")).toBe(false);
    // above main's worst case for any call: the act lease, or the longest read or wait EY-2 allows
    expect(SURFACE_AUTHORITY_LIMITS.CONTROL_DEADLINE_MS).toBe(30_000);
    const params = (value: unknown) => ShellSurfacesControlParams.safeParse(value).success;
    const page = {
      run: "run-01J8Z3K9",
      surfaceId: "surface_0123456789abcdef",
      window: "read",
      command: { action: "snapshot", interactive: true },
    };
    expect(ShellSurfacesControlParams.parse(page)).toEqual(page);
    // the run-level form names no page: an open with no page yet, a new tab, the tab list, the close
    const runLevel = {
      run: "run-01J8Z3K9",
      window: "act",
      command: { action: "navigate", url: "https://example.com/" },
    };
    expect(ShellSurfacesControlParams.parse(runLevel)).toEqual(runLevel);
    // the command is bounded as JSON's UTF-8 bytes, and passes exactly at its bound
    const max = SURFACE_AUTHORITY_LIMITS.CONTROL_COMMAND_MAX_BYTES;
    const frame = JSON.stringify({ action: "fill", text: "" }).length;
    const fits = { action: "fill", text: "x".repeat(max - frame) };
    expect(params({ ...page, command: fits })).toBe(true);
    for (const bad of [
      { surfaceId: page.surfaceId, window: "read", command: page.command },
      { ...page, run: "" },
      { ...page, window: "write" },
      { ...page, surfaceId: "short" },
      { ...page, command: { interactive: true } },
      { ...page, command: "snapshot -i" },
      { ...page, command: { ...fits, text: `${fits.text}x` } },
    ])
      expect(params(bad), JSON.stringify(bad).slice(0, 80)).toBe(false);

    const result = (value: unknown) => ShellSurfacesControlResult.safeParse(value).success;
    const done = { status: "done", output: { origin: "https://example.com", refs: 12 } };
    expect(ShellSurfacesControlResult.parse(done)).toEqual(done);
    expect(result({ status: "done", output: null })).toBe(true);
    // every refusal is a fact the model reads as a word; `needs-you` carries its need
    for (const fact of ShellSurfacesControlRefusalFact.options) {
      expect(TOOL_FACTS, fact).toContain(fact);
      expect(result({ status: "refused", fact }), fact).toBe(true);
    }
    expect(TOOL_FACTS).toContain("needs-you");
    for (const need of PAGES_NEEDS)
      expect(result({ status: "refused", fact: "needs-you", need }), need).toBe(true);
    for (const bad of [
      { status: "done" },
      { status: "done", output: "x".repeat(SURFACE_AUTHORITY_LIMITS.CONTROL_OUTPUT_MAX_BYTES) },
      { status: "refused", fact: "needs-you" },
      { status: "refused", fact: "needs-you", need: "money" },
      // fieldd's facts, never main's; and UNAVAILABLE stays an error kind
      { status: "refused", fact: "not-handed" },
      { status: "refused", fact: "forbidden" },
      { status: "refused", fact: "unavailable" },
      { status: "failed" },
    ])
      expect(result(bad), JSON.stringify(bad).slice(0, 80)).toBe(false);
  });

  it("EY-1: a still's call names the run's folder, and every arm may say the panes it made, the panes it closed and the still it wrote", () => {
    const params = (value: unknown) => ShellSurfacesControlParams.safeParse(value).success;
    const still = {
      run: "run-01J8Z3K9",
      surfaceId: "surface_0123456789abcdef",
      folder: "/srv/run-01J8Z3K9",
      window: "read",
      command: { action: "screenshot" },
    };
    expect(ShellSurfacesControlParams.parse(still)).toEqual(still);
    // named exactly, never by a walk: no `.` or `..` segment (a dot inside a name is a name)
    for (const folder of [
      "relative/folder",
      "",
      "C:folder",
      "/srv/run-01J8Z3K9/../other",
      "/srv/./run-01J8Z3K9",
      "/srv/run-01J8Z3K9/..",
      "C:\\runs\\..\\other",
    ])
      expect(params({ ...still, folder }), folder).toBe(false);
    expect(params({ ...still, folder: "/srv/run..01J8Z3K9" })).toBe(true);

    const result = (value: unknown) => ShellSurfacesControlResult.safeParse(value).success;
    const pane = {
      surfaceId: "surface_fedcba9876543210",
      url: "https://example.com/",
      by: "popup",
    };
    const carries = {
      made: [pane],
      closed: ["surface_0123456789abcdef"],
      still: {
        path: "/srv/run-01J8Z3K9/still-1.png",
        mime: "image/png",
        width: 1280,
        height: 800,
        bytes: 48_213,
      },
    };
    // on every arm: a call answered held may already have made a pane
    for (const arm of [
      { status: "done", output: { ok: true } },
      { status: "refused", fact: "held" },
      { status: "refused", fact: "needs-you", need: "sign-in" },
    ])
      expect(ShellSurfacesControlResult.parse({ ...arm, ...carries })).toMatchObject(carries);
    expect(PAGES_RUN_PANES_MAX).toBe(5);
    const done = { status: "done", output: { ok: true } };
    for (const bad of [
      { made: Array.from({ length: PAGES_RUN_PANES_MAX + 1 }, () => pane) },
      { made: [{ ...pane, by: "window" }] },
      { made: [{ ...pane, surfaceId: "short" }] },
      { closed: ["short"] },
      { still: { ...carries.still, path: "still-1.png" } },
      { still: { ...carries.still, mime: "image/gif" } },
      { still: { ...carries.still, width: 0 } },
      { still: { ...carries.still, bytes: 1.5 } },
      { still: { ...carries.still, bytes: PAGES_STILL_MAX_BYTES + 1 } },
    ])
      expect(result({ ...done, ...bad }), JSON.stringify(bad).slice(0, 80)).toBe(false);
    // the engine's own words for a run whose engine is down, after the window's, then the room's (EY-2)
    expect(PAGES_UNAVAILABLE_STATES).toEqual([
      "no-window",
      "engine-starting",
      "engine-stopped",
      "engine-refused",
      "not-installed",
      "no-answer",
      "bad-answer",
    ]);
    expect(PAGES_STILL_MAX_BYTES).toBe(64 * 1024 * 1024);
    expect(PAGES_RUN_STILLS_MAX_BYTES).toBe(4 * PAGES_STILL_MAX_BYTES);
    expect(PAGES_STILLS_MAX_AGE_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(LAYOUT.PAGES_STILLS_DIR).toEqual(["fieldd", "pages", "stills"]);
  });

  it("EY-1 (N5): a pages call whose answer passes the output bound is RESOURCE_EXHAUSTED in the page's words, never a preview's", () => {
    expect(ErrorKind.options).toContain("RESOURCE_EXHAUSTED");
    expect(PAGES_OUTPUT_EXHAUSTED_MESSAGE).toBe(
      "the page's answer is larger than one call may carry",
    );
    expect(PAGES_OUTPUT_EXHAUSTED_MESSAGE).not.toMatch(/preview|image|budget/);
    // the bound it names is the control call's own: an output past it is no `done`
    const over = "x".repeat(SURFACE_AUTHORITY_LIMITS.CONTROL_OUTPUT_MAX_BYTES);
    expect(ShellSurfacesControlResult.safeParse({ status: "done", output: over }).success).toBe(
      false,
    );
  });

  it("EY-1: the run form carries main's own actions, which never reach the engine, and a rebind names the run it moves from", () => {
    expect(SHELL_SURFACES_RUN_ACTIONS).toEqual(["rebind", "tab_list", "close"]);
    const params = (value: unknown) => ShellSurfacesControlParams.safeParse(value).success;
    const run = { run: "run-01J8Z3K9", window: "read" };
    const rebind = { ...run, command: { action: "rebind", from: "run-01J8Z2A1" } };
    expect(ShellSurfacesControlParams.parse(rebind)).toEqual(rebind);
    expect(ShellSurfacesRebindCommand.parse(rebind.command)).toEqual(rebind.command);
    expect(params({ ...run, command: { action: "tab_list" } })).toBe(true);
    expect(params({ ...run, window: "act", command: { action: "close" } })).toBe(true);
    for (const command of [
      { action: "rebind" },
      { action: "rebind", from: "" },
      { action: "rebind", from: "x".repeat(129) },
    ])
      expect(params({ ...run, command }), JSON.stringify(command)).toBe(false);
  });

  it("EY-1 (1f): a made pane's session is its run's memory profile, by one prefix", () => {
    expect(PAGES_RUN_PROFILE_PREFIX).toBe("run:");
    // the desk's own profile never begins with it
    expect(BROWSER_DESK_PROFILE_REF.startsWith(PAGES_RUN_PROFILE_PREFIX)).toBe(false);
    // a run key holds no `:`: its ref splits back to the run, and is never a run key itself
    const ref = `${PAGES_RUN_PROFILE_PREFIX}run-01J8Z3K9`;
    expect(PagesPaneRun.parse(ref.slice(PAGES_RUN_PROFILE_PREFIX.length))).toBe("run-01J8Z3K9");
    expect(PagesPaneRun.safeParse(ref).success).toBe(false);
  });

  it("EY-1 (1f): a mint, an open and a place may name the made pane they adopt, and every arm may say the pop-ups a call refused, and why", () => {
    const made = "surface_fedcba9876543210";
    for (const field of [ShellSurfacesMintParams.shape.made, SurfaceOpenParamsV1.shape.made]) {
      expect(field.safeParse(made).success).toBe(true);
      expect(field.safeParse(undefined).success).toBe(true);
      expect(field.safeParse("short").success).toBe(false);
    }
    const place = {
      op: "place",
      intent: "i1",
      run: "r1",
      handle: "claude·2",
      expiresAt: 1_000,
      kind: "vibefield.browser-pane",
    };
    expect(ObjectIntent.parse({ ...place, made })).toMatchObject({ made });
    expect(ObjectIntent.safeParse({ ...place, made: "short" }).success).toBe(false);
    // the run-naming prop (C1): VibeField's alone, its value a run key a session name cannot split on
    expect(PAGES_PANE_RUN_PROP).toBe("agentRun");
    for (const run of ["run-01J8Z3K9", "r1", "run_a-b", "x".repeat(128)])
      expect(PagesPaneRun.safeParse(run).success, run).toBe(true);
    for (const run of ["", "a:b/c", "run:1", "a/b", "run.1", "run 1", "x".repeat(129)])
      expect(PagesPaneRun.safeParse(run).success, run).toBe(false);
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
    const placed = ObjectIntent.parse(
      JSON.parse(readFileSync(join(fixtures, "object-intent.place-made.json"), "utf8")),
    );
    if (placed.op !== "place") throw new Error("the fixture is a place");
    expect(placed.kind).toBe("vibefield.browser-pane");
    expect(placed.made).toBe(made);
    expect(placed.props?.[PAGES_PANE_RUN_PROP]).toBe(placed.run);
    expect(PagesPaneRun.safeParse(placed.run).success).toBe(true);
    const done = { status: "done", output: { clicked: true } };
    // why each pop-up was refused, one count per reason: each alone, or two together
    for (const arm of [
      done,
      { status: "refused", fact: "held" },
      { status: "refused", fact: "needs-you", need: "sign-in" },
    ])
      for (const capped of [
        { runFull: 2 },
        { deskFull: 1 },
        { address: 3 },
        { noWindow: 1 },
        { runFull: 1, address: 2 },
      ])
        expect(ShellSurfacesControlResult.parse({ ...arm, capped })).toMatchObject({ capped });
    // a reason a newer main adds passes, for the reader to log; the known ones are whole numbers of at least one
    expect(ShellSurfacesControlResult.parse({ ...done, capped: { other: 1 } })).toMatchObject({
      capped: { other: 1 },
    });
    for (const capped of [
      {},
      { runFull: 0 },
      { deskFull: -1 },
      { address: 1.5 },
      { noWindow: 0 },
      2,
    ])
      expect(
        ShellSurfacesControlResult.safeParse({ ...done, capped }).success,
        JSON.stringify(capped),
      ).toBe(false);
  });

  it("EY-1 (1f): every arm may name the handed pages the run gave back, beside the panes it closed", () => {
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
    const given = ShellSurfacesControlResult.parse(
      JSON.parse(
        readFileSync(join(fixtures, "shell-surfaces-control-result.given-back.json"), "utf8"),
      ),
    );
    expect(given).toMatchObject({ status: "done", givenBack: ["surface_0123456789abcdef"] });
    for (const arm of [
      { status: "done", output: { closed: true } },
      { status: "refused", fact: "held" },
      { status: "refused", fact: "needs-you", need: "sign-in" },
    ])
      expect(
        ShellSurfacesControlResult.parse({ ...arm, givenBack: ["surface_0123456789abcdef"] }),
      ).toMatchObject({ givenBack: ["surface_0123456789abcdef"] });
    // a surface id each, at most the run's cap
    for (const givenBack of [
      ["short"],
      [""],
      Array.from(
        { length: PAGES_RUN_PANES_MAX + 1 },
        (_, i) => `surface_${String(i).padStart(16, "0")}`,
      ),
    ])
      expect(ShellSurfacesControlResult.safeParse({ ...given, givenBack }).success).toBe(false);
  });

  it("requires a unique registered static method set and exactly one outcome arm", () => {
    expect(
      ShellProviderRegisterParams.safeParse({
        methods: [...SHELL_PROVIDER_METHODS],
      }).success,
    ).toBe(true);
    expect(
      ShellProviderRegisterParams.safeParse({
        methods: ["shell.openExternal", "shell.openExternal"],
      }).success,
    ).toBe(false);
    expect(
      ShellProviderRegisterResult.safeParse({
        registered: [...SHELL_PROVIDER_METHODS],
      }).success,
    ).toBe(true);
    expect(
      ShellProviderRegisterResult.safeParse({
        registered: ["shell.openExternal", "shell.openExternal"],
      }).success,
    ).toBe(false);
    expect(
      ShellProviderRegisterResult.safeParse({ registered: ["shell.openExternal"] }).success,
    ).toBe(false);
    expect(ShellProviderOutcome.safeParse({ result: { opened: true } }).success).toBe(true);
    expect(ShellProviderOutcome.safeParse({}).success).toBe(false);
    expect(ShellProviderOutcome.safeParse({ result: undefined }).success).toBe(false);
    expect(
      ShellProviderOutcome.safeParse({
        result: { opened: true },
        error: { kind: "INTERNAL", message: "no", retryable: false },
      }).success,
    ).toBe(false);
  });

  it("EY-1: a provider error may say its service and state in two short words; details it cannot read cost that fact, never the error", () => {
    const error = {
      kind: "UNAVAILABLE",
      message: "the live-surface authority is unavailable",
      retryable: true,
    };
    const read = (details: unknown) => ShellProviderError.parse({ ...error, details }).details;
    const pages = { service: "pages", state: "not-installed" };
    expect(read(pages)).toEqual(pages);
    const newer = { service: "pages", state: "a-state-a-newer-main-says" };
    expect(read(newer)).toEqual(newer);
    expect(read({ service: "pages", state: "x".repeat(65) })).toBeUndefined();
    expect(read({ service: "", state: "not-installed" })).toBeUndefined();
    expect(read({ service: "pages" })).toBeUndefined();
    expect(ShellProviderError.parse(error).details).toBeUndefined();
  });

  it("EY-1 (7b): the gone-for-good refusal is two fixed words that fit a provider error's details", () => {
    expect(SHELL_SURFACES_SERVICE).toBe("surfaces");
    expect(SHELL_SURFACES_MADE_CLOSED).toBe("made-closed");
    const words = { service: SHELL_SURFACES_SERVICE, state: SHELL_SURFACES_MADE_CLOSED };
    const error = {
      kind: "PRECONDITION_FAILED",
      message: "the desktop operation failed",
      retryable: false,
    };
    expect(ShellProviderError.parse({ ...error, details: words }).details).toEqual(words);
  });

  it("bounds and validates server-originated call notifications", () => {
    expect(
      ShellProviderCallParams.parse({
        callId: "shell-abcdefghijklmnop",
        method: "shell.openExternal",
        params: { url: "https://device.example.ts.net:12000/" },
        caller: { kind: "plugin", pluginId: "vibefield.browser", clientKind: "renderer" },
        deadlineAt: Date.now() + 5_000,
      }).caller,
    ).toMatchObject({ kind: "plugin", pluginId: "vibefield.browser" });
  });

  it("pins exact renderer replacement requests while keeping the result non-authoritative", () => {
    const rendererParticipant = {
      participantId: "renderer:desktop-test:window-1",
      incarnation: "renderer:desktop-test:window-1:document-2",
    };
    expect(
      ShellRendererRequestReplacementParams.parse({
        rendererParticipant,
        reason: "plugin-update-deadline",
      }),
    ).toEqual({ rendererParticipant, reason: "plugin-update-deadline" });
    expect(
      ShellRendererRequestReplacementParams.safeParse({
        rendererParticipant,
        reason: "renderer-said-so",
      }).success,
    ).toBe(false);
    expect(ShellRendererRequestReplacementResult.parse({ requested: true })).toEqual({
      requested: true,
    });
  });

  it("confines preview capture to a local artifact id and canonical AH root URL", () => {
    expect(
      ShellWebContentsCaptureArtifactPreviewParams.parse({
        artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
        url: "https://device.tail1234.ts.net:12000/",
      }),
    ).toMatchObject({ artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" });
    for (const url of [
      "http://device.tail1234.ts.net:12000/",
      "https://device.tail1234.ts.net:9999/",
      "https://device.tail1234.ts.net:12000/path",
      "https://device.tail1234.ts.net:12000/?query=1",
      "https://device.example.com:12000/",
      "https://DEVICE.tail1234.ts.net:12000/",
      "https://user@device.tail1234.ts.net:12000/",
    ]) {
      expect(
        ShellWebContentsCaptureArtifactPreviewParams.safeParse({
          artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
          url,
        }).success,
        url,
      ).toBe(false);
    }
    expect(
      ShellWebContentsCaptureArtifactPreviewResult.parse({ captured: true, title: "Workbench" }),
    ).toEqual({ captured: true, title: "Workbench" });
    expect(
      ShellWebContentsCaptureArtifactPreviewResult.safeParse({
        captured: true,
        title: "x".repeat(129),
      }).success,
    ).toBe(false);
  });

  // MA-1a (MA-D10 (b); the build plan's §2.3, L11) — a made app's capture names
  // the hosts its served shell loads from, and answers the JPEG's digest.
  const madeCapture = {
    artifactId: "01JC4MA0PV0000000000000001",
    url: "https://studio.tail1234.ts.net:13377/",
  };
  const at = (allowHosts: string[]) =>
    ShellWebContentsCaptureArtifactPreviewParams.safeParse({ ...madeCapture, allowHosts }).success;

  it("admits a made app's hosts as bare canonical names, at most REACH_HOSTS of them", () => {
    const hosts = ["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com"];
    expect(
      ShellWebContentsCaptureArtifactPreviewParams.parse({ ...madeCapture, allowHosts: hosts }),
    ).toEqual({ ...madeCapture, allowHosts: hosts });
    // absent is every live artifact's capture, as before
    expect(ShellWebContentsCaptureArtifactPreviewParams.parse(madeCapture)).toEqual(madeCapture);
    expect(MADE_APP_LIMITS.REACH_HOSTS).toBe(16);
    const many = (n: number) => Array.from({ length: n }, (_, i) => `cdn${i}.example.com`);
    expect(at(many(16))).toBe(true);
    expect(at(many(17))).toBe(false);
    expect(at([])).toBe(true);
  });

  it("refuses a scheme, a port, a path, a wildcard, an IP, a tailnet name or a non-canonical host", () => {
    for (const host of [
      "https://cdn.jsdelivr.net",
      "cdn.jsdelivr.net:443",
      "cdn.jsdelivr.net/npm",
      "*.jsdelivr.net",
      "*",
      "CDN.jsdelivr.net",
      "cdn.jsdelivr.net.",
      "localhost",
      "10.0.0.1",
      "[::1]",
      "-cdn.example.com",
      "cdn..example.com",
      "laptop.tail1234.ts.net",
      "ts.net",
      " unpkg.com",
      "",
      `${"a".repeat(64)}.example.com`,
    ]) {
      expect(at([host]), host).toBe(false);
    }
  });

  it("answers the JPEG's SHA-256 in lowercase hex, and an older shell's silence still parses", () => {
    const digest = "7c9d5a180100e785385597f03324ba6969664076be51cd52dd7798ed96aaa739";
    const result = (value: unknown) =>
      ShellWebContentsCaptureArtifactPreviewResult.safeParse({ captured: true, digest: value });
    expect(result(digest).success).toBe(true);
    const refused = [digest.toUpperCase(), digest.slice(1), `${digest}0`, `sha256:${digest}`, 7];
    for (const bad of refused) expect(result(bad).success, String(bad)).toBe(false);
    const silent = ShellWebContentsCaptureArtifactPreviewResult.parse({ captured: true });
    expect(silent.digest).toBeUndefined();
  });
});
