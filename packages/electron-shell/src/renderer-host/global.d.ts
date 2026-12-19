import type {
  BrowserCacheRequest,
  BrowserCacheResult,
  BrowserDataClearAnswer,
  BrowserDataClearRequest,
  BrowserProfileCreateParams,
  BrowserProfileDeleteParams,
  BrowserProfileRecolorParams,
  BrowserProfileRenameParams,
  BrowserProfileResult,
  BrowserProfiles,
  BrowserProfilesDoneResult,
  BrowserProfilesLastUsedParams,
  BrowserProfilesListResult,
  CloseReason,
  DeleteAllRequest,
  DeleteAllResult,
  DesktopShellState,
  FrameView,
  FrameViewState,
  FrameZoomAct,
  GodviewDeckState,
  MediaGrant,
  PictureSaveResult,
  RendererReplaceReason,
  ScreenshotCaptureResult,
  ScreenshotPreviewResult,
  ShellCommand,
  ShellPlatform,
  SimulatorSetupStatus,
  SimulatorSetupTarget,
  SoundAttention,
  SoundPlayerState,
  SoundPreviewCue,
  SoundPreviewResult,
  ThemePreference,
  ThemeState,
  UpdateChannel,
  UpdateCheckResult,
  UpdateConfirmResult,
  UpdateDoctorResult,
  UpdateDownloadResult,
  UpdateMoveResult,
  UpdatePrepareResult,
  VaultRequest,
  VaultResult,
  WindowConnection,
  WindowLightsState,
} from "@vibefield/contracts";
import type {
  CrashArtifactListV1,
  DiagnosticLeaseCreateV1,
  DiagnosticLeaseListV1,
  DiagnosticLeaseV1,
  DiagnosticLogDeltaV1,
  DiagnosticLogQueryV1,
  DiagnosticLogSnapshotV1,
  SupportBundleExportResultV1,
  SupportBundlePreviewV1,
  SupportBundleSelectionV1,
} from "@vibefield/contracts/diagnostics";
import type { VitalsDoor } from "@vibefield/field-app/vitals";
import type { ProductAppearanceRendererApi } from "../studio/product-preload-bridge";
import type { StudioRendererApi } from "../studio/studio-preload-bridge";

/** The whole user, the way every users door answers — a caller never has to
 * guess what its call did to the rest of the record. Declared once here because
 * UA-5 gave the door four verbs; `usersUpdate` keeps its own inline shape
 * because that is the shape it shipped with. */
interface BridgeUserRecord {
  userId: string;
  fuid: number;
  name: string;
  /** UA-D17 — absent until pane 2 is passed, or a pre-v0.3 user's first
   * attach deals one. */
  face?: BridgeUserFace;
  /** @deprecated the pre-v0.3 accent; W6 reads its presence, nothing draws it. */
  color?: string;
  resident: boolean;
  onboarded: boolean;
}

/** UA-D17 — one emoji; an absent frame is a sticker. */
interface BridgeUserFace {
  emoji: string;
  frame?: "sticker" | "coin";
}

declare global {
  /** Replaced by Vite. True only for the explicit `dev:onboarding` run mode. */
  const __VIBEFIELD_FORCE_ONBOARDING__: boolean;

  /** Replaced by Vite. True only in the `terminal-perf-lab` build (TP-S0c), so
   * every other bundle folds the perf-lab branch away statically. */
  const __VIBEFIELD_TERMINAL_PERF_LAB__: boolean;

  interface Window {
    vibefieldStudio: StudioRendererApi;
    /** VT-2 — the Vitals window's one door (its preload, `vitals/vitals-preload.ts`): a stream to read, (VT-5) the
     * captures' door, and (VT-4b) an incident's id to open. Present in that window alone. */
    vibefieldVitals: VitalsDoor;
    /** IN-2 — the app's window's strip door (its preload, `app-window/app-window-preload.ts`): the frame to hear and a
     * press to say, unread (the strip's document reads each with contracts' schemas). Present in that window's strip
     * alone. */
    vibefieldAppWindow: {
      subscribe(listener: (frame: unknown) => void): () => void;
      act(act: unknown): void;
    };
    vibefieldStudioAppearance: ProductAppearanceRendererApi;
    vibefield: {
      readonly platform: ShellPlatform;
      readonly haptics: { zoomTick(): void };
      /** SD-2 — the window's sound doors (preload `sound`). */
      readonly sound: {
        attention(attention: SoundAttention): void;
        preview(cue: SoundPreviewCue): Promise<SoundPreviewResult>;
        state(): Promise<SoundPlayerState>;
      };
      claimLiveSurfacePortBridge(): string;
      submitRendererLogs(serializedBatch: string): boolean;
      getConnection(): Promise<WindowConnection>;
      /** UA-3 — one door, two verbs: empty params READ the current record. */
      usersUpdate(params: {
        name?: string;
        face?: BridgeUserFace;
        resident?: boolean;
        onboarded?: boolean;
      }): Promise<BridgeUserRecord>;
      /** UA-5 — the roster plus main's live attachment. */
      usersList(): Promise<{
        attachedUserId: string | null;
        users: BridgeUserRecord[];
      }>;
      /** UA-5 — mint, then attach. The name is optional and the face is never
       * minted: the reloaded window's Setup Assistant is where identity is
       * decided (UA-D17). RELOAD RACE — see `usersSwitch`. */
      usersCreate(params: { name?: string }): Promise<BridgeUserRecord>;
      /** UA-5 — re-target the attachment and reload (UA-D15). This promise may
       * resolve, or may be torn down with the context it would resolve into;
       * callers fire-and-forget and gate nothing on it beyond disabling the
       * control they pressed. */
      usersSwitch(params: { userId: string }): Promise<BridgeUserRecord>;
      /** DK-9 — replace THIS window's renderer: main reloads the page, which reopens
       * its own board with a plugin's new kinds. The page saves its board first.
       * Item 212 (RV #29): also the status line's Try again (`field-service`), whose
       * reloaded window is the person's ask for the field service.
       * RELOAD RACE — see `usersSwitch`. */
      replaceRenderer(reason: RendererReplaceReason): Promise<{ replacing: true }>;
      /** HN-6 — a file another app handed over, by its path on disk; null for one not on disk.
       * The preload reads it itself (`webUtils`): no IPC. */
      pathForFile(file: File): string | null;
      onPrepareClose(handler: (requestId: string, reason: CloseReason) => void): () => void;
      completeClose(result: { requestId: string; ok: boolean; error?: string }): void;
      onShellCommand(handler: (command: ShellCommand) => void): () => void;
      onDesktopState(handler: (state: DesktopShellState) => void): () => void;
      view: {
        set(view: FrameView): Promise<FrameViewState>;
        onState(handler: (state: FrameViewState) => void): () => void;
        /** FR-4 (3b) — the View menu's zoom, as an act for the head. */
        onZoom(handler: (act: FrameZoomAct) => void): () => void;
      };
      /** FR-4 — the app's one theme (FC-D5), which main owns. */
      theme: {
        set(preference: ThemePreference): Promise<ThemeState>;
        onState(handler: (state: ThemeState) => void): () => void;
      };
      /** WP12d (L3c-i) — the desktop updater's host doors (its state rides `onDesktopState`'s `update`). */
      update: {
        check(): Promise<UpdateCheckResult>;
        setEnabled(enabled: boolean): Promise<void>;
        setChannel(channel: UpdateChannel): Promise<void>;
        decline(version: string): Promise<void>;
        /** AU-1 (AU-G5, AU-G6) — download THIS found version; a refusal in main's words */
        download(version: string): Promise<UpdateDownloadResult>;
        prepareRestart(): Promise<UpdatePrepareResult>;
        confirmRestart(token: string): Promise<UpdateConfirmResult>;
        doctor(): Promise<UpdateDoctorResult>;
        /** AU-7 (AU-G8) — Move to Applications through the quit gate */
        moveToApplications(): Promise<UpdateMoveResult>;
      };
      simulatorSetup: {
        check(): Promise<SimulatorSetupStatus>;
        open(target: SimulatorSetupTarget): Promise<void>;
      };
      vaultMaintenance(request: VaultRequest): Promise<VaultResult>;
      /** Quit VibeField as the person's own Quit does (the pause screen's act). */
      quit(): Promise<void>;
      deleteAllData(request: DeleteAllRequest): Promise<DeleteAllResult>;
      browserCache(request: BrowserCacheRequest): Promise<BrowserCacheResult>;
      /** BP-S3 — the person's browser profiles on this Mac, which main keeps: the list or its file's named failed state,
       * its changes, Clear by one profile or all, and the changed event (the whole list). BP-S7: `delete` is Delete…,
       * main's delete door (off the list, cleared at once, its open pages ended), in `remove`'s place. BP mend
       * (2026-11-27): `clear` is the page's one Clear; BP-D4's door, which asked it with nothing, is retired. */
      browserProfiles: {
        list(): Promise<BrowserProfilesListResult>;
        create(params: BrowserProfileCreateParams): Promise<BrowserProfileResult>;
        rename(params: BrowserProfileRenameParams): Promise<BrowserProfileResult>;
        recolor(params: BrowserProfileRecolorParams): Promise<BrowserProfileResult>;
        delete(params: BrowserProfileDeleteParams): Promise<BrowserProfilesDoneResult>;
        setLastUsed(params: BrowserProfilesLastUsedParams): Promise<BrowserProfilesDoneResult>;
        clear(request: BrowserDataClearRequest): Promise<BrowserDataClearAnswer>;
        onChanged(handler: (list: BrowserProfiles) => void): () => void;
      };
      /** VT-2c — Settings → Diagnostics' Open Vitals (main opens or focuses the window; nothing crosses). */
      vitals: {
        open(): Promise<void>;
      };
      /** Item 102 — a paste's read through main (design-03 §5.1's
       * `shell.clipboard.*`): the focused product window only; a refusal rejects. */
      clipboard: {
        readText(): Promise<string>;
        /** HN-5 — a copy's picture written through main, the read's other half: a PNG's
         * bytes and the copy's words in one write (LC-19), no focus asked (LC-18); a
         * refusal rejects typed (`ClipboardCopyRefusal`, a plain record), never in words. */
        writeImage(png: Uint8Array, text?: string): Promise<void>;
      };
      /** Item 578 — a print's picture saved where the person chooses: the bytes alone go to main, which names the
       * file and opens its own save panel; the answer names the folder, never a path. */
      pictures: {
        save(bytes: Uint8Array<ArrayBuffer>): Promise<PictureSaveResult>;
      };
      /** HR-V5 (S19.5) — the window's video door: main adds the newest grant to this window's media requests for
       * History's asset route; `null` clears it. The grant is the contracts' `MediaGrant` (`MediaGrantMessage`'s three
       * fields): one whose origin is not the service's loopback origin, or that is not fit for a header, throws here
       * and is never sent. */
      media: {
        setGrant(grant: MediaGrant | null): void;
      };
      /** Godview round 3 — the deck's state said by name; main owns the
       * window's lights (GV-D11) and lends ⌘W by the same word. */
      deck: {
        set(deck: GodviewDeckState | null): Promise<WindowLightsState>;
      };
      /** SNAP-D3 — the native screenshot helper through main; the answer is
       * the contract's own result (still on disk + clipboard, cancel, or a
       * typed error). */
      screenshot: {
        preview(name: string): Promise<ScreenshotPreviewResult>;
        /** HN-D7 — a retained still's PNG bytes by its basename; null once the
         * tool no longer keeps it. */
        stillBytes(name: string): Promise<Uint8Array<ArrayBuffer> | null>;
        /** HN-4 — whether the tool still keeps a still, by its basename. */
        stillKept(name: string): Promise<boolean>;
        writeHandPicture(png: Uint8Array<ArrayBuffer>): Promise<string | null>;
        writeHandFile(name: string, text: string): Promise<string | null>;
        handFileKept(path: string): Promise<boolean>;
        capture(): Promise<ScreenshotCaptureResult>;
        /** SNAP-3 — the result of a capture MAIN ran (the View menu's item);
         * the latest is retained until the renderer subscribes. */
        onResult(handler: (result: ScreenshotCaptureResult) => void): () => void;
      };
      diagnostics: {
        query(query: DiagnosticLogQueryV1): Promise<DiagnosticLogSnapshotV1>;
        subscribe(
          query: DiagnosticLogQueryV1,
          onEvent: (
            event:
              | { kind: "delta"; payload: DiagnosticLogDeltaV1 }
              | { kind: "snapshot"; payload: DiagnosticLogSnapshotV1 },
          ) => void,
        ): Promise<{ subId: string; snapshot: DiagnosticLogSnapshotV1 }>;
        unsubscribe(subId: string): Promise<{ removed: boolean }>;
        createLease(request: DiagnosticLeaseCreateV1): Promise<DiagnosticLeaseV1>;
        listLeases(): Promise<DiagnosticLeaseListV1>;
        revokeLease(request: { leaseId: string }): Promise<{ revoked: boolean }>;
        openLogs(): Promise<void>;
        listCrashes(): Promise<CrashArtifactListV1>;
        markCrashViewed(request: { artifactId: string }): Promise<{ viewed: boolean }>;
        previewSupport(selection: SupportBundleSelectionV1): Promise<SupportBundlePreviewV1>;
        exportSupport(request: { previewId: string }): Promise<SupportBundleExportResultV1>;
        copyText(text: string): Promise<void>;
      };
    };
  }
}
