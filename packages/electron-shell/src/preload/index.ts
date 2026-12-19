import {
  BrowserCacheRequest,
  BrowserCacheResult,
  type BrowserDataClearAnswer,
  BrowserDataClearAnswer as BrowserDataClearAnswerSchema,
  BrowserDataClearRequest,
  BrowserProfileCreateParams,
  BrowserProfileDeleteParams,
  BrowserProfileRecolorParams,
  BrowserProfileRenameParams,
  type BrowserProfileResult,
  BrowserProfileResult as BrowserProfileResultSchema,
  type BrowserProfiles,
  type BrowserProfilesDoneResult,
  BrowserProfilesDoneResult as BrowserProfilesDoneResultSchema,
  BrowserProfilesLastUsedParams,
  type BrowserProfilesListResult,
  BrowserProfilesListResult as BrowserProfilesListResultSchema,
  ClipboardCopyRefusal,
  ClipboardReadRequest,
  ClipboardReadResult,
  ClipboardWriteImageResult,
  type CloseReason,
  CloseRequest,
  CloseResult,
  DeleteAllRequest,
  DeleteAllResult,
  type DesktopShellState,
  type FrameView,
  FrameViewSetRequest,
  type FrameViewState,
  FrameViewState as FrameViewStateSchema,
  type FrameZoomAct,
  GodviewDeckSetRequest,
  type GodviewDeckState,
  HandFileKeptRequest,
  HandFileWriteRequest,
  HandPictureWriteRequest,
  IPC_CHANNELS,
  LIVE_SURFACE_PORT_BRIDGE_MESSAGE_V1,
  PictureSaveResult,
  type RendererReplaceReason,
  RendererReplaceRequest,
  type RendererReplaceResult,
  RendererReplaceResult as RendererReplaceResultSchema,
  readMediaGrant,
  ScreenshotCaptureRequest,
  type ScreenshotCaptureResult,
  ScreenshotCaptureResult as ScreenshotCaptureResultSchema,
  ScreenshotPreviewRequest,
  ScreenshotPreviewResult,
  ScreenshotStillBytesRequest,
  ScreenshotStillKeptRequest,
  SHELL_CLIPBOARD,
  SHELL_PICTURE_SAVE,
  type ShellCommand,
  ShellPlatform,
  SimulatorSetupStatus,
  SimulatorSetupTarget,
  type SoundAttention,
  SoundAttention as SoundAttentionSchema,
  type SoundPlayerState,
  SoundPlayerState as SoundPlayerStateSchema,
  type SoundPreviewCue,
  SoundPreviewParams,
  type SoundPreviewResult,
  SoundPreviewResult as SoundPreviewResultSchema,
  type ThemePreference,
  ThemeSetRequest,
  type ThemeState,
  ThemeState as ThemeStateSchema,
  type UpdateChannel,
  UpdateCheckResult,
  UpdateConfirmRequest,
  UpdateConfirmResult,
  UpdateDeclineRequest,
  UpdateDoctorResult,
  UpdateDownloadRequest,
  UpdateDownloadResult,
  UpdateMoveResult,
  UpdatePrepareResult,
  UpdateSetChannelRequest,
  UpdateSetEnabledRequest,
  type UserRecord,
  UserRecord as UserRecordSchema,
  UsersCreateParams,
  UsersListSnapshot,
  UsersSwitchParams,
  UsersUpdateParams,
  utf8ByteLength,
  VaultRequest,
  VaultResult,
  WindowConnection,
  type WindowLightsState,
  WindowLightsState as WindowLightsStateSchema,
} from "@vibefield/contracts";
import { contextBridge, ipcRenderer, sharedTexture, webUtils } from "electron";
import { PreloadBrowserProfilesBridge } from "./browser-profiles";
import { PreloadDesktopStateBridge } from "./desktop-state";
import {
  clipboardTooLarge,
  type DiagnosticsRendererPort,
  PreloadDiagnosticsBridge,
} from "./diagnostics";
import {
  PreloadLiveSurfaceFrameMux,
  type PreloadLiveSurfacePort,
  type PreloadReceivedSharedTexture,
} from "./live-surfaces";
import { PreloadLogBridge, type RendererLogPort } from "./logging";
import { PreloadScreenshotResultBridge } from "./screenshot-result";
import { PreloadShellCommandBridge } from "./shell-commands";
import { PreloadThemeStateBridge } from "./theme";
import { PreloadViewStateBridge, PreloadZoomActBridge } from "./view";
import { installVitalsFrameCountInPreload } from "./vitals-frame-count";

// The bridge (ESR §5.2.5): contextBridge adaptation + validation, nothing else.
// Product traffic flows over the loopback WS (D27), never over IPC. BOTH
// directions validate against the contract schemas — a malformed main→renderer
// payload never reaches a handler, and a malformed renderer→main payload
// throws at its call site instead of crossing the boundary. No ipcRenderer,
// channel string, or Electron object escapes into the page.

const logging = new PreloadLogBridge();
const isolatedWindow = globalThis as unknown as {
  readonly location: { readonly origin: string };
  postMessage(message: unknown, targetOrigin: string, transfer: readonly object[]): void;
};
const bridgeNonceBytes = new Uint8Array(32);
(
  globalThis as unknown as {
    crypto: { getRandomValues<T extends ArrayBufferView>(array: T): T };
  }
).crypto.getRandomValues(bridgeNonceBytes);
const liveSurfaceBridgeNonce = [...bridgeNonceBytes]
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");
let liveSurfaceBridgeClaimed = false;
const claimLiveSurfacePortBridge = (): string => {
  if (liveSurfaceBridgeClaimed) throw new Error("Live Surfaces port bridge was already claimed");
  liveSurfaceBridgeClaimed = true;
  return liveSurfaceBridgeNonce;
};
const liveSurfaceFrames = new PreloadLiveSurfaceFrameMux({
  forwardPorts: (bootstrap, controlPort, framePort) => {
    if (!liveSurfaceBridgeClaimed) {
      throw new Error("Live Surfaces port bridge was not claimed by the renderer host");
    }
    isolatedWindow.postMessage(
      { type: LIVE_SURFACE_PORT_BRIDGE_MESSAGE_V1, bootstrap, bridgeNonce: liveSurfaceBridgeNonce },
      isolatedWindow.location.origin,
      [controlPort, framePort],
    );
  },
  onRejected: (reason) => {
    logging.submit(
      JSON.stringify({
        v: 1,
        records: [
          {
            v: 1,
            time: Date.now(),
            level: "error",
            event: "renderer.preload.live_surface_frame_rejected",
            msg: "Preload rejected a Live Surface frame or port handoff",
            component: "preload.live-surfaces",
            attrs: { reason },
          },
        ],
      }),
    );
  },
});
const diagnostics = new PreloadDiagnosticsBridge();
const desktopState = new PreloadDesktopStateBridge(
  (issueCount) => {
    logging.submit(
      JSON.stringify({
        v: 1,
        records: [
          {
            v: 1,
            time: Date.now(),
            level: "error",
            event: "renderer.preload.desktop_state_rejected",
            msg: "Preload rejected malformed desktop capability state",
            component: "preload.shell",
            attrs: { issueCount },
          },
        ],
      }),
    );
  },
  // Item 315 — the bridge fans out; a reader that throws is said here and the others still run
  (error) => {
    logging.submit(
      JSON.stringify({
        v: 1,
        records: [
          {
            v: 1,
            time: Date.now(),
            level: "error",
            event: "renderer.preload.desktop_state_reader_failed",
            msg: "A reader of the desktop state threw; the other readers still received it",
            component: "preload.shell",
            attrs: {
              error: (error instanceof Error ? error.message : String(error)).slice(0, 512),
            },
          },
        ],
      }),
    );
  },
);
const shellCommands = new PreloadShellCommandBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.shell_command_rejected",
          msg: "Preload rejected a malformed shell command",
          component: "preload.shell",
          attrs: { issueCount },
        },
      ],
    }),
  );
});
const screenshotResults = new PreloadScreenshotResultBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.screenshot_result_rejected",
          msg: "Preload rejected a malformed screenshot result",
          component: "preload.screenshot",
          attrs: { issueCount },
        },
      ],
    }),
  );
});
const viewState = new PreloadViewStateBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.view_state_rejected",
          msg: "Preload rejected a malformed view state",
          component: "preload.view",
          attrs: { issueCount },
        },
      ],
    }),
  );
});
const viewZoom = new PreloadZoomActBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.view_zoom_rejected",
          msg: "Preload rejected a malformed zoom act",
          component: "preload.view",
          attrs: { issueCount },
        },
      ],
    }),
  );
});
const themeState = new PreloadThemeStateBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.theme_state_rejected",
          msg: "Preload rejected a malformed theme state",
          component: "preload.theme",
          attrs: { issueCount },
        },
      ],
    }),
  );
});
// BP-S3 (2026-11-27): the browser profiles' changed event; a malformed one is said by its issue count, never its text
const browserProfilesChanged = new PreloadBrowserProfilesBridge((issueCount) => {
  logging.submit(
    JSON.stringify({
      v: 1,
      records: [
        {
          v: 1,
          time: Date.now(),
          level: "error",
          event: "renderer.preload.browser_profiles_rejected",
          msg: "Preload rejected a malformed browser profiles' list",
          component: "preload.browser-profiles",
          attrs: { issueCount },
        },
      ],
    }),
  );
});

/** A rejected `ipcMain.handle` reaches the page as `Error invoking remote method
 * '<channel>': Error: <message>`: main replies with the error's `toString()` and
 * `invoke` rewraps it (Electron #24427, verified in 43.1.1's own bundle). A users
 * refusal is a SENTENCE the page shows as written, e.g. "Work already wears 🐙 on
 * this machine." (UA-7), so the bridge hands back the handler's own words —
 * whichever Error class threw them: a `UsersError` from the §3.3 lock ("another
 * VibeField process is using this data folder…") is a sentence too. Every
 * users verb goes through it, and so does the window's bootstrap (item 280): the boot logs what it is handed,
 * so its log line is main's own words. A person reads none of them (DESIGN.md §9). */
const REMOTE_ERROR_PREFIX = /^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/u;

async function invokeInHandlerWords(channel: string, ...payload: [unknown?]): Promise<unknown> {
  try {
    return await ipcRenderer.invoke(channel, ...payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.replace(REMOTE_ERROR_PREFIX, ""));
  }
}

/** HN-D7 — a still's bytes as main sends them: a Uint8Array over a plain ArrayBuffer (a Buffer
 * arrives as one). Told by its tag, never `instanceof`, so the answer is read the same whichever
 * realm deserialized it. */
const isStillBytes = (value: unknown): value is Uint8Array<ArrayBuffer> =>
  ArrayBuffer.isView(value) &&
  Object.prototype.toString.call(value) === "[object Uint8Array]" &&
  Object.prototype.toString.call(value.buffer) === "[object ArrayBuffer]";

/** HN-5 — a copy's picture, or the words beside it, past its bound: the typed refusal the page
 * says in Copy's voice (`clipboardTooLarge`), never a sentence. Null when both are within. */
function pastBound(png: number, words: number): ClipboardCopyRefusal | null {
  const picture = SHELL_CLIPBOARD.WRITE_IMAGE_MAX_BYTES;
  const text = SHELL_CLIPBOARD.WRITE_TEXT_MAX_BYTES;
  if (png > picture) return clipboardTooLarge("picture", png, picture);
  if (words > text) return clipboardTooLarge("words", words, text);
  return null;
}

/** HN-5 — main's own too-large answer, typed as the page reads it: main measures the picture
 * before the words and answers the size it refused. Checked against the same bounds here first,
 * it refuses neither while the two agree; a size within its bound would make a refusal that reads
 * false, so that crosses as an error, which the page logs and says in its door's own words. */
function mainTooLarge(png: number, bytes: number | undefined): ClipboardCopyRefusal | Error {
  const picture = bytes === png;
  const refusal = ClipboardCopyRefusal.safeParse({
    reason: "too-large",
    what: picture ? "picture" : "words",
    bytes,
    max: picture ? SHELL_CLIPBOARD.WRITE_IMAGE_MAX_BYTES : SHELL_CLIPBOARD.WRITE_TEXT_MAX_BYTES,
  });
  if (refusal.success) return refusal.data;
  const size = bytes === undefined ? "no size" : `${bytes} bytes`;
  return new Error(`main refused a copy as too large, within its bound (${size})`);
}

const platform = ShellPlatform.parse(
  process.platform === "darwin" || process.platform === "win32" || process.platform === "linux"
    ? process.platform
    : "other",
);
ipcRenderer.on(IPC_CHANNELS.rendererLogPort, (event) => {
  const port = event.ports[0] as RendererLogPort | undefined;
  if (port !== undefined) logging.attach(port);
});
ipcRenderer.on(IPC_CHANNELS.diagnosticsPort, (event) => {
  const port = event.ports[0] as DiagnosticsRendererPort | undefined;
  if (port !== undefined) diagnostics.attach(port);
});
ipcRenderer.on(IPC_CHANNELS.liveSurfacePorts, (event, rawBootstrap: unknown) => {
  liveSurfaceFrames.bind(rawBootstrap, event.ports as unknown as readonly PreloadLiveSurfacePort[]);
});
sharedTexture.setSharedTextureReceiver(async (received, ...args) => {
  await liveSurfaceFrames.acceptSharedTexture(
    received as unknown as PreloadReceivedSharedTexture,
    args[0],
  );
});
// VT-5 — the desk window counts its own frames while a Vitals capture is armed, and only then (main asks)
installVitalsFrameCountInPreload(ipcRenderer);
ipcRenderer.on(IPC_CHANNELS.shellCommand, (_event, raw: unknown) => {
  shellCommands.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.screenshotResult, (_event, raw: unknown) => {
  screenshotResults.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.desktopState, (_event, raw: unknown) => {
  desktopState.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.viewState, (_event, raw: unknown) => {
  viewState.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.viewZoom, (_event, raw: unknown) => {
  viewZoom.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.themeState, (_event, raw: unknown) => {
  themeState.accept(raw);
});
ipcRenderer.on(IPC_CHANNELS.browserProfilesChanged, (_event, raw: unknown) => {
  browserProfilesChanged.accept(raw);
});

contextBridge.exposeInMainWorld("vibefield", {
  platform,
  haptics: {
    zoomTick: (): void => {
      if (platform === "darwin") ipcRenderer.send(IPC_CHANNELS.zoomHaptic);
    },
  },
  // One-shot same-world bridge authentication. renderer-host claims this
  // synchronously before mounting field-app; later plugin code can neither
  // recover the nonce nor forge the preload's transferred-port message.
  claimLiveSurfacePortBridge,
  submitRendererLogs: (serializedBatch: string): boolean => logging.submit(serializedBatch),
  getConnection: async (): Promise<WindowConnection> =>
    WindowConnection.parse(await invokeInHandlerWords(IPC_CHANNELS.windowBootstrap)),
  /** UA-3 — the Account page's profile write (name/face/resident/onboarded).
   * Validated both directions; main owns users.json and refuses empty or
   * unregistered-sender updates. UA-7: a face main refuses (another user's, a
   * refused emoji, not one emoji) rejects with main's sentence, unwrapped. */
  usersUpdate: async (params: UsersUpdateParams): Promise<UserRecord> =>
    UserRecordSchema.parse(
      await invokeInHandlerWords(IPC_CHANNELS.usersUpdate, UsersUpdateParams.parse(params)),
    ),
  /** UA-5 — the roster read: every user on this machine plus main's LIVE
   * attachment (never `lastAttached`, which is only the next-boot hint). The
   * one read behind both the Account switcher and the tray submenu, so they
   * cannot disagree about who is current. */
  usersList: async (): Promise<UsersListSnapshot> =>
    UsersListSnapshot.parse(await invokeInHandlerWords(IPC_CHANNELS.usersList, {})),
  /** UA-5 — mint user N under the §3.3 lock, then ATTACH to it. Identity is not
   * decided here: the mint only needs to exist, and the reloaded window runs
   * the Setup Assistant's second-user variant (§6.2) to ask for a name.
   *
   * THE RELOAD RACE (shared with `usersSwitch`): attaching re-targets this
   * window and reloads it (UA-D15), which tears down the very context this
   * promise would resolve into. It may resolve, or it may never settle — both
   * are correct. Callers fire-and-forget: disable the control that was pressed,
   * and gate nothing else on the answer. The reload IS the feedback. */
  usersCreate: async (params: UsersCreateParams): Promise<UserRecord> =>
    UserRecordSchema.parse(
      await invokeInHandlerWords(IPC_CHANNELS.usersCreate, UsersCreateParams.parse(params)),
    ),
  /** UA-5 — re-target the attachment to an existing user and reload (UA-D15).
   * Switching to the user already attached is main's no-op, not this bridge's
   * business. Same reload race as `usersCreate` — see it for the rule. */
  usersSwitch: async (params: UsersSwitchParams): Promise<UserRecord> =>
    UserRecordSchema.parse(
      await invokeInHandlerWords(IPC_CHANNELS.usersSwitch, UsersSwitchParams.parse(params)),
    ),
  /** DK-9 — replace THIS window's renderer (a plugin's kinds changed in a way the
   * page's realm cannot take): main reloads the page, which reopens its own board.
   * The page saves its board BEFORE asking. Same reload race as `usersCreate`. */
  replaceRenderer: async (reason: RendererReplaceReason): Promise<RendererReplaceResult> =>
    RendererReplaceResultSchema.parse(
      await ipcRenderer.invoke(
        IPC_CHANNELS.rendererReplace,
        RendererReplaceRequest.parse({ reason }),
      ),
    ),
  /** HN-6 — a file another app handed over (a paste's, a drop's) as its path on disk: what a pane
   * is given for it, the road a Finder drop takes into a terminal. Electron 43 gives a File no
   * `path`; `webUtils` reads it here in the sandboxed preload, so no IPC channel and no main
   * handler — the channel table is unchanged. A File not backed by a file on disk (one a page
   * made) has none, nor does anything that is not a File: null. */
  pathForFile: (file: File): string | null => {
    try {
      const path = webUtils.getPathForFile(file);
      return path === "" ? null : path;
    } catch {
      return null;
    }
  },
  simulatorSetup: {
    check: async (): Promise<SimulatorSetupStatus> =>
      SimulatorSetupStatus.parse(await ipcRenderer.invoke(IPC_CHANNELS.simulatorSetupCheck)),
    open: async (target: SimulatorSetupTarget): Promise<void> => {
      await ipcRenderer.invoke(IPC_CHANNELS.simulatorSetupOpen, SimulatorSetupTarget.parse(target));
    },
  },
  vaultMaintenance: async (request: VaultRequest): Promise<VaultResult> =>
    VaultResult.parse(
      await invokeInHandlerWords(IPC_CHANNELS.vaultMaintenance, VaultRequest.parse(request)),
    ),
  /** The pause screen's Quit VibeField: the person's own quit. No payload goes and none comes back. */
  quit: async (): Promise<void> => {
    await ipcRenderer.invoke(IPC_CHANNELS.appQuit);
  },
  // Delete all data (2026-12-19): an act by name alone, checked on both sides of the bridge
  deleteAllData: async (request: DeleteAllRequest): Promise<DeleteAllResult> =>
    DeleteAllResult.parse(
      await invokeInHandlerWords(IPC_CHANNELS.deleteAllData, DeleteAllRequest.parse(request)),
    ),
  browserCache: async (request: BrowserCacheRequest): Promise<BrowserCacheResult> =>
    BrowserCacheResult.parse(
      await invokeInHandlerWords(IPC_CHANNELS.browserCache, BrowserCacheRequest.parse(request)),
    ),
  /** BP-S3 (2026-11-27) — the person's browser profiles on this Mac, which main keeps: the list (or its file's named
   * failed state), its five changes, Clear by one profile or all, and the changed event with the whole list. Each request
   * is parsed here before it is sent, and each answer before the page has it; a refusal is an answer by name, and only
   * main's sentence (a stranger, a request it could not read, no user attached) rejects.
   * BP-S7 (2026-11-27): `delete` (Delete…) is main's delete door, in `remove`'s place: off the list, its data cleared at
   * once and its open pages ended, in one request.
   * BP mend (2026-11-27): `clear` is the page's one Clear. BP-D4's door, which asked Clear's channel with nothing, is
   * retired: its card went at BP-S6, and main takes no ask without a request. */
  browserProfiles: {
    list: async (): Promise<BrowserProfilesListResult> =>
      BrowserProfilesListResultSchema.parse(
        await invokeInHandlerWords(IPC_CHANNELS.browserProfilesList),
      ),
    create: async (params: BrowserProfileCreateParams): Promise<BrowserProfileResult> =>
      BrowserProfileResultSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserProfileCreate,
          BrowserProfileCreateParams.parse(params),
        ),
      ),
    rename: async (params: BrowserProfileRenameParams): Promise<BrowserProfileResult> =>
      BrowserProfileResultSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserProfileRename,
          BrowserProfileRenameParams.parse(params),
        ),
      ),
    recolor: async (params: BrowserProfileRecolorParams): Promise<BrowserProfileResult> =>
      BrowserProfileResultSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserProfileRecolor,
          BrowserProfileRecolorParams.parse(params),
        ),
      ),
    delete: async (params: BrowserProfileDeleteParams): Promise<BrowserProfilesDoneResult> =>
      BrowserProfilesDoneResultSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserProfileDelete,
          BrowserProfileDeleteParams.parse(params),
        ),
      ),
    setLastUsed: async (
      params: BrowserProfilesLastUsedParams,
    ): Promise<BrowserProfilesDoneResult> =>
      BrowserProfilesDoneResultSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserProfilesLastUsed,
          BrowserProfilesLastUsedParams.parse(params),
        ),
      ),
    clear: async (request: BrowserDataClearRequest): Promise<BrowserDataClearAnswer> =>
      BrowserDataClearAnswerSchema.parse(
        await invokeInHandlerWords(
          IPC_CHANNELS.browserDataClear,
          BrowserDataClearRequest.parse(request),
        ),
      ),
    onChanged: (handler: (list: BrowserProfiles) => void): (() => void) =>
      browserProfilesChanged.subscribe(handler),
  },
  /** VT-2c — Settings → Diagnostics' Open Vitals: main opens the Vitals window or brings it forward. Nothing is sent
   * and nothing comes back; the window's figures never pass through this page. */
  vitals: {
    open: async (): Promise<void> => {
      await ipcRenderer.invoke(IPC_CHANNELS.vitalsOpen);
    },
  },
  /** Item 102 — a paste's read: main reads the system clipboard for this window
   * while it and its page are focused (the shell session grants no Chromium
   * clipboard permission, ESP §7.4). Validated both ways; a refusal rejects with
   * its reason in words, so the terminal pastes nothing rather than part. */
  clipboard: {
    readText: async (): Promise<string> => {
      const result = ClipboardReadResult.parse(
        await ipcRenderer.invoke(IPC_CHANNELS.clipboardRead, ClipboardReadRequest.parse({})),
      );
      if (result.status === "read") return result.text;
      throw new Error(
        result.reason === "too-large"
          ? `the clipboard holds ${result.bytes ?? "more than"} bytes; a paste reads at most ${SHELL_CLIPBOARD.READ_MAX_BYTES}`
          : "the clipboard is read only for the focused window",
      );
    },
    /** HN-5 — a copy's picture onto the system clipboard, with the copy's words beside it
     * when it has any: main decodes the PNG and writes both formats in one write (LC-19),
     * for this window, asking no focus (LC-18). The bytes, the words and their bounds are
     * checked here first, so nothing past them crosses; the answer is parsed, and a
     * refusal rejects typed (`ClipboardCopyRefusal`), never in a sentence, so the copy deals
     * no card and the page says why in Copy's voice. */
    writeImage: async (png: Uint8Array, text?: string): Promise<void> => {
      if (!isStillBytes(png)) throw new Error("a picture is written from its PNG's bytes");
      if (text !== undefined && typeof text !== "string") {
        throw new Error("the words written beside a picture are text");
      }
      const past = pastBound(png.byteLength, text === undefined ? 0 : utf8ByteLength(text));
      if (past !== null) throw past;
      const answer: unknown =
        text === undefined
          ? await ipcRenderer.invoke(IPC_CHANNELS.clipboardWriteImage, png)
          : await ipcRenderer.invoke(IPC_CHANNELS.clipboardWriteImage, png, text);
      const result = ClipboardWriteImageResult.parse(answer);
      if (result.status === "written") return;
      if (result.reason === "not-an-image") {
        throw ClipboardCopyRefusal.parse({ reason: "not-an-image" });
      }
      throw mainTooLarge(png.byteLength, result.bytes);
    },
  },
  /** HR-V5 (2026-11-28, S19.5) — the window's video door: the newest grant one of Chat's thread's leases holds for
   * History's service, or `null` when the thread lets its leases go. Main holds it and adds it to this window's media
   * requests for the service's asset route alone, so a video plays in place from an address that carries no
   * credential. Validated here first, by the contracts' reading that main does again (`readMediaGrant` over
   * `MediaGrantMessage`: the service's loopback origin alone, a grant fit for a header, a time): a refusal throws,
   * synchronously, and nothing is sent. Nothing comes back. The grant's value is never logged, and never in a
   * refusal's words. */
  media: {
    setGrant: (grant: unknown): void => {
      const read = readMediaGrant(grant);
      if (!read.ok) throw new Error(`the video door refused a grant (${read.refusal})`);
      ipcRenderer.send(IPC_CHANNELS.mediaGrant, read.grant);
    },
  },
  /** Item 578 — a print's picture saved where the person chooses (DESIGN.md §8 "The bar grown": Download…). The
   * picture's bytes are all that crosses: main reads their format, makes the name and opens its own save panel, so
   * no name and no path is the page's. A picture past the bound is answered here and never sent; the answer is
   * parsed, so nothing outside the contract (a path among it) reaches the page. */
  pictures: {
    save: async (bytes: Uint8Array<ArrayBuffer>): Promise<PictureSaveResult> => {
      if (!isStillBytes(bytes)) throw new Error("a picture is saved from the picture's bytes");
      if (bytes.byteLength > SHELL_PICTURE_SAVE.MAX_BYTES) {
        return PictureSaveResult.parse({
          status: "refused",
          reason: "too-large",
          bytes: bytes.byteLength,
        });
      }
      const answer: unknown = await ipcRenderer.invoke(IPC_CHANNELS.pictureSave, bytes);
      return PictureSaveResult.parse(answer);
    },
  },
  onPrepareClose: (handler: (requestId: string, reason: CloseReason) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, raw: unknown) => {
      const request = CloseRequest.safeParse(raw);
      if (!request.success) {
        logging.submit(
          JSON.stringify({
            v: 1,
            records: [
              {
                v: 1,
                time: Date.now(),
                level: "error",
                event: "renderer.preload.close_payload_rejected",
                msg: "Preload rejected a malformed prepare-close payload",
                component: "preload.close",
                attrs: { issueCount: request.error.issues.length },
              },
            ],
          }),
        );
        return;
      }
      handler(request.data.requestId, request.data.reason);
    };
    ipcRenderer.on(IPC_CHANNELS.prepareClose, listener);
    return () => ipcRenderer.off(IPC_CHANNELS.prepareClose, listener);
  },
  completeClose: (result: { requestId: string; ok: boolean; error?: string }): void => {
    ipcRenderer.send(IPC_CHANNELS.closeResult, CloseResult.parse(result));
  },
  onShellCommand: (handler: (command: ShellCommand) => void): (() => void) =>
    shellCommands.subscribe(handler),
  onDesktopState: (handler: (state: DesktopShellState) => void): (() => void) =>
    desktopState.subscribe(handler),
  // TP-S3e: the `terminal` namespace (bridge connect + status) retired — the
  // renderer dials the cells' T1 doors itself; shell/home policy rides the
  // window bootstrap.
  view: {
    /** Ask for a view by name; main owns the window's view (FR-1) and the
     * answer is what it holds now — a refused view answers unchanged. */
    set: async (view: FrameView): Promise<FrameViewState> =>
      FrameViewStateSchema.parse(
        await ipcRenderer.invoke(IPC_CHANNELS.viewSet, FrameViewSetRequest.parse({ view })),
      ),
    onState: (handler: (state: FrameViewState) => void): (() => void) =>
      viewState.subscribe(handler),
    /** The View menu's Actual Size, Zoom In and Zoom Out (FR-4, 3b), as the
     * act main sends for the head to answer on Canvas. */
    onZoom: (handler: (act: FrameZoomAct) => void): (() => void) => viewZoom.subscribe(handler),
  },
  /** SD-2 — the window's sound doors (DESIGN.md §14, §8 "Settings → Sound"): where its agents are, a Play, and the
   * player's state for the page's switch line; every payload parsed both ways, as the theme's are. */
  sound: {
    attention: (attention: SoundAttention): void => {
      const parsed = SoundAttentionSchema.safeParse(attention);
      if (parsed.success) ipcRenderer.send(IPC_CHANNELS.soundAttention, parsed.data);
    },
    preview: async (cue: SoundPreviewCue): Promise<SoundPreviewResult> =>
      SoundPreviewResultSchema.parse(
        await ipcRenderer.invoke(IPC_CHANNELS.soundPreview, SoundPreviewParams.parse({ cue })),
      ),
    state: async (): Promise<SoundPlayerState> =>
      SoundPlayerStateSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.soundState)),
  },
  theme: {
    /** Choose the app's one theme by name (FR-4, FC-D5); main owns it and the
     * answer is what it holds now. */
    set: async (preference: ThemePreference): Promise<ThemeState> =>
      ThemeStateSchema.parse(
        await ipcRenderer.invoke(IPC_CHANNELS.themeSet, ThemeSetRequest.parse({ preference })),
      ),
    onState: (handler: (state: ThemeState) => void): (() => void) => themeState.subscribe(handler),
  },
  /** WP12d (L3c-i; §13 C1) — the desktop updater's host doors, the narrow set the Settings card needs: no path, no
   * URL, every payload parsed both ways (a malformed one throws here instead of crossing). Its state rides
   * `onDesktopState` (`update`). */
  update: {
    /** AU-1 (LC-5) — answered when the check settles; a found update's download goes on (the view says it) */
    check: async (): Promise<UpdateCheckResult> =>
      UpdateCheckResult.parse(await ipcRenderer.invoke(IPC_CHANNELS.updateCheck)),
    setEnabled: async (enabled: boolean): Promise<void> => {
      await ipcRenderer.invoke(
        IPC_CHANNELS.updateSetEnabled,
        UpdateSetEnabledRequest.parse({ enabled }),
      );
    },
    setChannel: async (channel: UpdateChannel): Promise<void> => {
      await ipcRenderer.invoke(
        IPC_CHANNELS.updateSetChannel,
        UpdateSetChannelRequest.parse({ channel }),
      );
    },
    decline: async (version: string): Promise<void> => {
      await ipcRenderer.invoke(IPC_CHANNELS.updateDecline, UpdateDeclineRequest.parse({ version }));
    },
    /** AU-1 (AU-G5, AU-G6) — download THIS found version; a refusal comes back in main's words */
    download: async (version: string): Promise<UpdateDownloadResult> =>
      UpdateDownloadResult.parse(
        await ipcRenderer.invoke(
          IPC_CHANNELS.updateDownload,
          UpdateDownloadRequest.parse({ version }),
        ),
      ),
    prepareRestart: async (): Promise<UpdatePrepareResult> =>
      UpdatePrepareResult.parse(await ipcRenderer.invoke(IPC_CHANNELS.updatePrepareRestart)),
    confirmRestart: async (token: string): Promise<UpdateConfirmResult> =>
      UpdateConfirmResult.parse(
        await ipcRenderer.invoke(
          IPC_CHANNELS.updateConfirmRestart,
          UpdateConfirmRequest.parse({ token }),
        ),
      ),
    doctor: async (): Promise<UpdateDoctorResult> =>
      UpdateDoctorResult.parse(await ipcRenderer.invoke(IPC_CHANNELS.updateDoctor)),
    /** AU-7 (AU-G8) — Move to Applications through the quit gate; answered when the gate decides */
    moveToApplications: async (): Promise<UpdateMoveResult> =>
      UpdateMoveResult.parse(await ipcRenderer.invoke(IPC_CHANNELS.updateMoveToApplications)),
  },
  deck: {
    /** Say Godview's deck state by name — or null for none — never a position
     * (Godview round 3, GV-D11). Main owns the window's lights and answers
     * with the word it now holds and where the lights stand for it. */
    set: async (deck: GodviewDeckState | null): Promise<WindowLightsState> =>
      WindowLightsStateSchema.parse(
        await ipcRenderer.invoke(IPC_CHANNELS.deckSet, GodviewDeckSetRequest.parse({ deck })),
      ),
  },
  /** SNAP-D3 — one native screenshot through main: the still's path on disk
   * (it is on the clipboard too), a cancel, or a typed error. Main serialises
   * captures — a second call while one is live answers `busy` — and the View
   * menu's item runs the same capture. Validated both ways, like every door. */
  screenshot: {
    preview: async (name: string): Promise<ScreenshotPreviewResult> =>
      ScreenshotPreviewResult.parse(
        await ipcRenderer.invoke(
          IPC_CHANNELS.screenshotPreview,
          ScreenshotPreviewRequest.parse({ name }),
        ),
      ),
    /** HN-D7 — a retained still's PNG bytes by its basename, or null once the
     * tool no longer keeps it: what the desk prints a snapshot from. The answer
     * is bytes or null and nothing else, checked here like every answer. */
    stillBytes: async (name: string): Promise<Uint8Array<ArrayBuffer> | null> => {
      const answer: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.screenshotStillBytes,
        ScreenshotStillBytesRequest.parse({ name }),
      );
      if (answer === null || isStillBytes(answer)) return answer;
      throw new Error("screenshot still: main answered something other than bytes");
    },
    /** HN-4 — whether the tool still keeps a still, by its basename: what a snapshot's card
     * asks before its still's path is pasted into a pane. The answer is a boolean and nothing
     * else, checked here like every answer. */
    stillKept: async (name: string): Promise<boolean> => {
      const answer: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.screenshotStillKept,
        ScreenshotStillKeptRequest.parse({ name }),
      );
      if (typeof answer === "boolean") return answer;
      throw new Error("screenshot still: main answered something other than kept or not");
    },
    /** OB-D10 A — a card's picture written to the hand's folder at the play: its path, or null when main could not.
     * The answer is a path or null and nothing else, checked here like every answer. */
    writeHandPicture: async (png: Uint8Array<ArrayBuffer>): Promise<string | null> => {
      const answer: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.handPictureWrite,
        HandPictureWriteRequest.parse({ png }),
      );
      if (answer === null || typeof answer === "string") return answer;
      throw new Error("hand picture: main answered something other than a path");
    },
    /** A card's file face written to the hand's folder at the play: its path, or null when main could not. */
    writeHandFile: async (name: string, text: string): Promise<string | null> => {
      const answer: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.handFileWrite,
        HandFileWriteRequest.parse({ name, text }),
      );
      if (answer === null || typeof answer === "string") return answer;
      throw new Error("hand file: main answered something other than a path");
    },
    /** Whether main still keeps a file it wrote to the hand's folder. A boolean and nothing else, checked here like every answer. */
    handFileKept: async (path: string): Promise<boolean> => {
      const answer: unknown = await ipcRenderer.invoke(
        IPC_CHANNELS.handFileKept,
        HandFileKeptRequest.parse({ path }),
      );
      if (typeof answer === "boolean") return answer;
      throw new Error("hand file: main answered something other than kept or not");
    },
    capture: async (): Promise<ScreenshotCaptureResult> =>
      ScreenshotCaptureResultSchema.parse(
        await ipcRenderer.invoke(
          IPC_CHANNELS.screenshotCapture,
          ScreenshotCaptureRequest.parse({}),
        ),
      ),
    /** SNAP-3 — the View menu's capture, told to the page that holds the
     * still; validated at this boundary, the latest retained until the
     * renderer's one handler exists. */
    onResult: (handler: (result: ScreenshotCaptureResult) => void): (() => void) =>
      screenshotResults.subscribe(handler),
  },
  diagnostics: {
    query: (query: unknown) => diagnostics.query(query),
    subscribe: (query: unknown, onEvent: Parameters<typeof diagnostics.subscribe>[1]) =>
      diagnostics.subscribe(query, onEvent),
    unsubscribe: (subId: string) => diagnostics.unsubscribe(subId),
    createLease: (request: unknown) => diagnostics.createLease(request),
    listLeases: () => diagnostics.listLeases(),
    revokeLease: (request: unknown) => diagnostics.revokeLease(request),
    openLogs: () => diagnostics.openLogs(),
    listCrashes: () => diagnostics.listCrashes(),
    markCrashViewed: (request: unknown) => diagnostics.markCrashViewed(request),
    previewSupport: (selection: unknown) => diagnostics.previewSupport(selection),
    exportSupport: (request: unknown) => diagnostics.exportSupport(request),
    copyText: (text: unknown) => diagnostics.copyText(text),
  },
});
