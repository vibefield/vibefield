// FieldHost (ESR §5.4.1): the runtime-neutral capability seam between the
// field app and whatever hosts it. The Electron renderer-host adapter is one
// implementation (wrapping the preload bridge); browser harnesses and tests
// provide fakes. Product code NEVER touches window.vibefield — that global is
// the adapter's business (wall R1 keeps Electron out of this package).
//
// Electron's bootstrap includes an authenticated renderer participant identity;
// browser harnesses may omit it because they have no shell lifecycle witness.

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
  DesktopShellState,
  FrameView,
  FrameViewState,
  FrameZoomAct,
  GodviewDeckState,
  PictureSaveResult,
  RendererParticipantIdentity,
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
  VaultDrive,
  VaultDriveRef,
  VaultImportChoice,
  VaultRequest,
  VaultResult,
  VaultSetupStatus,
  VaultSourceRef,
  WindowLightsState,
  WindowTerminalBootstrap,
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
import type { LiveSurfaceRendererTransport } from "@vibefield/live-surfaces/renderer";
import type { RendererLogger } from "./logging";

export type FieldDiagnosticEvent =
  | { kind: "delta"; payload: DiagnosticLogDeltaV1 }
  | { kind: "snapshot"; payload: DiagnosticLogSnapshotV1 };

export interface FieldConnection {
  port: number;
  token: string;
  /** Present on the production Electron bridge; absent in browser harnesses. */
  rendererParticipant?: RendererParticipantIdentity;
  /** Present on the TP-aware Electron bridge; absent on older/browser hosts. */
  terminal?: WindowTerminalBootstrap;
}

/** WP12d (L3c-i; `build-wp12-updater.md` §13 C1) — the desktop updater's doors, which the HOST owns: main runs the
 * one updater, and the Settings card reaches it over the host bridge (an updater must work with fieldd broken, EDP
 * §11.3). Its state rides `onDesktopState` (`update`). Absent in browser harnesses and unpackaged builds. No door
 * takes a path or a URL. */
export interface FieldUpdatesHost {
  /** AU-1 (LC-5) — a person's check, answered when the CHECK settles; a found update's download goes on and the view
   * says it */
  check(): Promise<UpdateCheckResult>;
  setEnabled(enabled: boolean): Promise<void>;
  setChannel(channel: UpdateChannel): Promise<void>;
  /** "Skip this version": declined across restarts and a staged download (EDP §11.3) */
  decline(version: string): Promise<void>;
  /** AU-1 (AU-G5, AU-G6) — download THIS found version: with automatic updates off, or after a skip (its decline is
   * removed); a refusal comes back in main's words */
  download(version: string): Promise<UpdateDownloadResult>;
  /** C2's first phase: the snapshot a consent shows, and a token bound to its ids (or the refusal and its words) */
  prepareRestart(): Promise<UpdatePrepareResult>;
  /** C2's second phase: act on THAT snapshot; `expired` means prepare again, never a silent proceed */
  confirmRestart(token: string): Promise<UpdateConfirmResult>;
  /** C4 — the doctor's lines */
  doctor(): Promise<UpdateDoctorResult>;
  /** AU-7 (AU-G8) — move the app into Applications through the quit gate (it opens again from there); answered when
   * the gate decides, or a refusal before anything stops */
  moveToApplications(): Promise<UpdateMoveResult>;
}

/** BP-S3 (2026-11-27) — the person's browser profiles on this Mac, which main keeps (each Mac its own list, BP-D11):
 * - `list`: the named profiles, the ids removed and the one used last, or the list's file's NAMED failed state
 *   (`unreadable`), never an empty list for a file main can't read;
 * - `create` (main mints the id), `rename`, `recolor`, `delete` and `setLastUsed`: each answers the change done or a
 *   refusal by name (`unreadable`, `unwritable`, `full`, `not-listed`);
 * - `delete` (BP-S7, 2026-11-27; it took BP-S3's `remove`'s place): main's delete door, one request — the profile off
 *   the list, its data cleared at once and its open pages ended (each pane says its profile was deleted);
 * - `clear`: one profile (the desk's or a listed one) or all, answered with BP-D4's counts or a refusal. BP mend
 *   (2026-11-27): the one Clear; BP-D4's own door (a clear of all with nothing asked) retired after its card;
 * - `onChanged`: the whole list, after each change main made to it (no last value: read `list` first).
 * Absent in browser harnesses, where main keeps no list. */
export interface FieldBrowserProfilesHost {
  list(): Promise<BrowserProfilesListResult>;
  create(params: BrowserProfileCreateParams): Promise<BrowserProfileResult>;
  rename(params: BrowserProfileRenameParams): Promise<BrowserProfileResult>;
  recolor(params: BrowserProfileRecolorParams): Promise<BrowserProfileResult>;
  delete(params: BrowserProfileDeleteParams): Promise<BrowserProfilesDoneResult>;
  setLastUsed(params: BrowserProfilesLastUsedParams): Promise<BrowserProfilesDoneResult>;
  clear(request: BrowserDataClearRequest): Promise<BrowserDataClearAnswer>;
  onChanged(handler: (list: BrowserProfiles) => void): () => void;
}

/** VT-2c (track VT, 2026-11-24) — Settings → Diagnostics' Open Vitals: main opens the Vitals window or brings it
 * forward, as the Window menu's item does. Nothing is sent and nothing answered. Absent in browser harnesses (the
 * catalog), which have no main to open a window, and the button is then not drawn. */
export interface FieldVitalsHost {
  open(): Promise<void>;
}

/** Item 102 — the clipboard's read through main (design-03 §5.1's `shell.clipboard.*`):
 * the shell session grants no Chromium permission (ESP §7.4), so the web's own read is
 * denied in the desktop app. Main answers only the focused product window, and a
 * refusal rejects. Absent in browser harnesses (the catalog), where the web's read
 * stands. */
export interface FieldClipboardHost {
  readText(): Promise<string>;
  /** HN-5 — a copy's picture onto the system clipboard, its PNG's bytes written through
   * main (the web's write is denied in the app as its read is), with the copy's words
   * beside it when it has any: ONE write, both formats, so neither replaces the other
   * (LC-19). No focus is asked, the words' rule (LC-18); a refusal rejects typed
   * (`ClipboardCopyRefusal`, a plain record), and the copy then deals no card. Words alone
   * keep `FieldDiagnosticsHost.copyText`. */
  writeImage(png: Uint8Array, text?: string): Promise<void>;
}

/** Item 578 — a print's picture saved where the person chooses (DESIGN.md §8 "The bar grown": Download…). The page
 * hands main the picture's bytes as the desk holds them, and nothing else: main reads their format, makes the name
 * and opens its own save panel, so the page names no file and no place. The answer is saved with the folder's own
 * name, cancelled, or refused with its reason; never a path. Absent in browser harnesses (the catalog), where there
 * is no disk to save to, and the row is then not offered. */
/** Setup's Storage step (2026-12-19, track VS; DESIGN.md §8 "The Setup Assistant's Storage step"): main's doors for
 * where a new person's vault lives (`IPC_CHANNELS.vaultSetup`). The drives a vault could live on; an exported vault's
 * folder, chosen in main's own picker and read before anything is copied; the near-empty vault moved to a drive, or
 * replaced by an import; and where that work stands, its last outcome kept until the next, so a window made again
 * after the restart reads how it ended. Drives and folders are minted references, never paths. Absent where no main
 * answers (a browser harness, the catalog): the step then shows This Mac and Continue. */
export interface FieldVaultSetupHost {
  drives(): Promise<readonly VaultDrive[]>;
  chooseImport(): Promise<VaultImportChoice>;
  use(drive: VaultDriveRef): Promise<VaultSetupStatus>;
  import(source: VaultSourceRef, drive: VaultDriveRef): Promise<VaultSetupStatus>;
  status(): Promise<VaultSetupStatus>;
}

export interface FieldPicturesHost {
  save(bytes: Uint8Array<ArrayBuffer>): Promise<PictureSaveResult>;
}

export interface FieldDiagnosticsHost {
  query(query: DiagnosticLogQueryV1): Promise<DiagnosticLogSnapshotV1>;
  subscribe(
    query: DiagnosticLogQueryV1,
    onEvent: (event: FieldDiagnosticEvent) => void,
  ): Promise<{
    snapshot: DiagnosticLogSnapshotV1;
    dispose(): Promise<void>;
  }>;
  createLease(request: DiagnosticLeaseCreateV1): Promise<DiagnosticLeaseV1>;
  listLeases(): Promise<DiagnosticLeaseListV1>;
  revokeLease(request: { leaseId: string }): Promise<{ revoked: boolean }>;
  openLogs(): Promise<void>;
  listCrashes(): Promise<CrashArtifactListV1>;
  markCrashViewed(request: { artifactId: string }): Promise<{ viewed: boolean }>;
  previewSupport(selection: SupportBundleSelectionV1): Promise<SupportBundlePreviewV1>;
  exportSupport(request: { previewId: string }): Promise<SupportBundleExportResultV1>;
  /** HN-5 — a copy's words onto the system clipboard through main. Past main's bound, or past
   * what one request carries of them as sent, it rejects typed (`ClipboardCopyRefusal`) and
   * sends nothing; any other failure is the bridge's own error. */
  copyText(text: string): Promise<void>;
}

// The GT-D3 terminal bridge seam (`FieldTerminalHost` — connect + status)
// RETIRED at TP-S3e: the renderer dials the cells' T1 doors itself over the
// routed runtime, and shell/home policy rides the window bootstrap.

/** The window's active view, which the HOST owns (One Frame FR-1; GT-D2's
 * Godview bit grown into the four views): main's View menu marks it and lends
 * ⌘W to Godview's panes by it, so the renderer reads the view rather than
 * keeping one. `set` asks for a view by name and answers what main holds. */
export interface FieldViewHost {
  set(view: FrameView): Promise<FrameViewState>;
  onState(handler: (state: FrameViewState) => void): () => void;
  /** The View menu's Actual Size, Zoom In and Zoom Out (One Frame FR-4, 3b):
   * main sends the ACT and the head answers it on Canvas. Optional: a host
   * with no menu bar sends none. */
  onZoom?(handler: (act: FrameZoomAct) => void): () => void;
}

/** The app's one theme, which the HOST owns (One Frame FR-4, FC-D5): Light ·
 * Dark · Auto, Auto following the OS — main's, because main is where the OS's
 * theme is known. The renderer draws what it is told and asks by name; it
 * never keeps a theme of its own (`theme.ts`). */
/** SD-2 (DESIGN.md §14, §8 "Settings → Sound") — main's three sound doors: where this window's agents are (heard
 * only from the window in front), a Play in Settings → Sound, and whether this Mac can play at all. */
export interface FieldSoundHost {
  attention(attention: SoundAttention): void;
  preview(cue: SoundPreviewCue): Promise<SoundPreviewResult>;
  state(): Promise<SoundPlayerState>;
}

export interface FieldThemeHost {
  set(preference: ThemePreference): Promise<ThemeState>;
  onState(handler: (state: ThemeState) => void): () => void;
}

/** Godview's deck, said to the HOST by name (Godview round 3 — GV-D6, GV-D11):
 * away, up, maximized, or `null` for none. The host owns what follows from it
 * and the page never sends a position: main places the window's lights — on
 * the deck's bar only while Godview is the view AND the deck says maximized,
 * back on the head's axis in the same step as a change of view — and lends ⌘W
 * to the panes only while the deck is not away. The answer is the word the
 * host now holds and where the lights stand for it; `lights: "none"` is a
 * window with no inset lights (not a Mac, a default title bar), where the bar
 * is drawn the same with nothing at its left. */
export interface FieldDeckHost {
  set(deck: GodviewDeckState | null): Promise<WindowLightsState>;
}

/** The Live Surfaces seam (DT-2a). The renderer host claims the main-world port
 * handoff once per renderer generation — before product or plugin activation,
 * because the ports ARE the capability and a later listener must not see them —
 * and hands the resulting transport through here.
 *
 * A promise, not a transport: the claim happens at host bootstrap and the ports
 * arrive one window message later. Optional like `diagnostics`/`view`: the
 * browser-only catalog has no privileged main process to claim from, and
 * `getSurfacePool` answers null there rather than pretending.
 *
 * The HOST owns the transport's lifetime (it disposes on pagehide); the pool in
 * front of it owns only attachments. */
export interface FieldLiveSurfacesHost {
  readonly transport: Promise<LiveSurfaceRendererTransport<VideoFrame>>;
}

/** The profile record `usersUpdate` answers with — the whole user, so a caller
 * never has to guess what its write did to the rest of it. A structural subset
 * of the `UserRecord` contract (`contracts/src/users.ts`): the extra
 * `createdAt` a real record carries satisfies this shape, which is what lets
 * the adapter hand the parsed contract type straight through. */
export interface FieldUserProfile {
  userId: string;
  fuid: number;
  name: string;
  /** UA-D17 — the user's face. Absent until the Setup Assistant's pane 2 is
   * passed (W6), or for a pre-v0.3 user until main deals one on their first
   * attach; a face-less user is DRAWN with `effectiveFaces`' deal, never as a
   * blank. */
  face?: FieldUserFace;
  /** @deprecated the pre-v0.3 accent slot. W6 reads its presence as "pane 2
   * was answered once"; nothing draws it (UA-D17 — a person has no colour). */
  color?: string;
  resident: boolean;
  onboarded: boolean;
  /** UA-3w — set to "migrated" on the user the flat-v1 migration minted. A
   * PASSTHROUGH field on the record, deliberately absent from the `UserRecord`
   * schema: the Setup Assistant reads it to pick its two-decision variant, and
   * the tolerant reader carries it through untouched. Typed `string` because a
   * future writer may say something this build has never heard of. */
  setupVariant?: string;
}

/** UA-D17 — a face as the host carries it: one emoji, and a frame whose
 * absence means sticker. Structurally the contract's `UserFace`. */
export interface FieldUserFace {
  emoji: string;
  frame?: "sticker" | "coin";
}

/** UA-5 — the machine's roster as `usersList` answers it. `attachedUserId` is
 * main's LIVE attachment, not `users.json`'s `lastAttached` (which is only a
 * hint for the next boot), so the switcher's "current" marker is never a guess.
 * Null when the host cannot name one. */
export interface FieldUserRoster {
  attachedUserId: string | null;
  users: FieldUserProfile[];
}

/** HR-V5 (2026-11-27, S19.5) — a grant the window holds for History's service, as main adds it to a video's
 * requests: the loopback origin it was minted for, the grant, and when it expires (epoch ms). Never logged. */
export interface FieldMediaGrant {
  readonly origin: string;
  readonly grant: string;
  readonly expiresAt: number;
}

/** HR-V5 (2026-11-27, S19.5) — the packaged app's video door: main adds the window's newest grant to the product
 * window's media requests for History's asset route, so a video plays in place from its address (which carries no
 * credential). Main holds one grant; a new one replaces it, and `null` clears it. Validated in the preload: a refusal
 * throws. Present only where main installed its hook; absent (a browser harness, the catalog, an older shell), a
 * video is History's tile, which opens whole. */
export interface FieldMediaHost {
  setGrant(grant: FieldMediaGrant | null): void;
}

export interface FieldHost {
  readonly logger: RendererLogger;
  /** HR-V5 (S19.5) — the packaged app's video door (`FieldMediaHost`); absent where main installed no hook. */
  readonly media?: FieldMediaHost;
  /** Development renderer capability: reopen setup from its fresh-user pane on
   * every boot without changing the supervisor-owned durable profile. */
  readonly forceOnboarding?: boolean;
  readonly diagnostics?: FieldDiagnosticsHost;
  /** WP12d (L3c-i) — the desktop updater (`FieldUpdatesHost`); absent where no updater runs. */
  readonly updates?: FieldUpdatesHost;
  /** BP-S3 — the person's browser profiles (`FieldBrowserProfilesHost`); absent where main keeps no list. */
  readonly browserProfiles?: FieldBrowserProfilesHost;
  readonly vaultMaintenance?: (request: VaultRequest) => Promise<VaultResult>;
  /** VS — setup's Storage step's doors (`FieldVaultSetupHost`); absent where no main answers them. */
  readonly vaultSetup?: FieldVaultSetupHost;
  readonly browserCache?: (request: BrowserCacheRequest) => Promise<BrowserCacheResult>;
  /** VT-2c — the door to the Vitals window (`FieldVitalsHost`); absent where no main opens it. */
  readonly vitals?: FieldVitalsHost;
  readonly simulatorSetup?: {
    check(): Promise<SimulatorSetupStatus>;
    open(target: SimulatorSetupTarget): Promise<void>;
  };
  /** Item 102 — the clipboard's read (`FieldClipboardHost`); absent where no main reads it. */
  readonly clipboard?: FieldClipboardHost;
  /** Item 578 — a print's picture saved through main (`FieldPicturesHost`); absent where no main saves it. */
  readonly pictures?: FieldPicturesHost;
  /** Optional native tactile feedback; browser hosts provide no implementation. */
  readonly haptics?: { zoomTick(): void };
  /** SD-2 — the field's sounds (`FieldSoundHost`); absent where no main plays them (a browser harness). */
  readonly sound?: FieldSoundHost;
  readonly platform?: ShellPlatform;
  readonly view?: FieldViewHost;
  /** Optional like `view`: a browser harness has no main to own the theme, and
   * `theme.ts` keeps a stand-in there (the OS's theme, and a choice for the
   * page's life). */
  readonly theme?: FieldThemeHost;
  /** Optional like `view`: a browser harness has no window whose lights could
   * move and no menu to lend ⌘W, so the deck's publisher says nothing there. */
  readonly deck?: FieldDeckHost;
  readonly liveSurfaces?: FieldLiveSurfacesHost;
  /** The profile write seam (UA-3). `users.json` is SUPERVISOR-owned, not
   * fieldd's (UA-D10), so the one door to it is main — which is why this is a
   * host capability and not a product method. Every field is optional because
   * a caller changes one thing at a time; an EMPTY params object is the read,
   * and must not write.
   *
   * Optional like `diagnostics`/`terminal`/`view`: a browser harness has no
   * supervisor to ask, and the Account surface renders its controls disabled
   * and says so rather than pretending it can write. */
  readonly usersUpdate?: (params: {
    name?: string;
    /** UA-D17 — main refuses a face another user wears, a refused emoji, or
     * more than one grapheme, and the refusal's message is the sentence to
     * show (`faceProblem`). */
    face?: FieldUserFace;
    resident?: boolean;
    /** The §6 completion flag (UA-3w). Written ONCE, by the wizard's last pane,
     * and only after everything it promised to record actually landed. */
    onboarded?: boolean;
  }) => Promise<FieldUserProfile>;
  /** UA-5 — who else is on this machine. Optional for the same reason
   * `usersUpdate` is: absent means an older shell or a browser harness, and the
   * switcher says so rather than drawing an empty roster. */
  readonly usersList?: () => Promise<FieldUserRoster>;
  /** UA-5 — mint user N, then attach to it. No name is asked for here: the
   * reloaded window runs the Setup Assistant's second-user variant, which is
   * where identity is actually decided (§6.2).
   *
   * THE RELOAD RACE, shared with `usersSwitch`: attaching re-targets this
   * window and reloads it (UA-D15), tearing down the context this promise would
   * resolve into. It may resolve or it may never settle — a caller must treat
   * both as normal. Fire and forget: disable the control that was pressed and
   * gate nothing else on the answer, because the reload IS the feedback. There
   * is no success state to render; only a REJECTION is worth a face. */
  readonly usersCreate?: (params: { name?: string }) => Promise<FieldUserProfile>;
  /** UA-5 — attach to an existing user (UA-D15). Switching to the user already
   * attached is main's no-op. Same reload race as `usersCreate`. */
  readonly usersSwitch?: (params: { userId: string }) => Promise<FieldUserProfile>;
  /** DK-9 — replace THIS window's renderer: a plugin's kinds changed in a way the
   * realm cannot take (an update's new code or schema — ICE's catalog cannot
   * re-define a type in a realm), so a new document must carry them. Main reloads
   * the page, which reopens its own board (`vf-window-doc`) with them; the page's
   * own reload is a navigation the shell refuses outside dev. Save the board FIRST.
   * Same reload race as `usersCreate`. Optional: a browser harness has no main, and
   * reloads the page itself (plugin-host/replace-renderer.ts). Item 212 (RV #29): also
   * the status line's act (`field-service`), which starts the field service for the person
   * and reloads nothing (frame/field-service-notice.ts). */
  readonly replaceRenderer?: (reason: RendererReplaceReason) => Promise<unknown>;
  /** SNAP-D3 — the native screenshot helper, through main. Optional like the
   * users doors: a browser harness has no helper to spawn, and a surface that
   * offers the capture renders disabled and says so. The answer is the
   * contract's own result — a still on disk (and on the clipboard), a cancel,
   * or a typed error such as `helper-missing` or `permission-denied`. A still
   * reaches the page as a picture card dealt into the hand (HN-2): the line's
   * snapshot calls this. */
  readonly screenshotCapture?: () => Promise<ScreenshotCaptureResult>;
  /** SNAP-3 — the answer to a capture MAIN ran on the page's behalf (the View
   * menu's item, its accelerator). A capture this page asked for through
   * `screenshotCapture` already answered it; this is how the other door stops
   * being invisible to the hand that holds the still. Optional like the door:
   * a browser harness has no menu. */
  readonly onScreenshotResult?: (handler: (result: ScreenshotCaptureResult) => void) => () => void;
  /** SNAP-3 — the URL a retained still is shown through: the shell-owned
   * `vibefield-still://` scheme, which only main can serve. A harness without
   * the shell leaves this undefined; a picture's card then shows its ground,
   * never a broken image. */
  readonly screenshotStillUrl?: (path: string) => string;
  /** Preview a retained still through the native host; no window navigation. */
  readonly screenshotPreview?: (path: string) => Promise<ScreenshotPreviewResult>;
  /** HN-D7 — a retained still's PNG bytes, for the desk's print of a snapshot
   * played onto it: the still scheme can show a still but never hand script its
   * pixels. Null once main no longer keeps the still. Optional like its
   * neighbours: a harness without the shell has no stills, and the desk says it
   * cannot place the picture. */
  readonly screenshotStillBytes?: (path: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  /** HN-4 — whether main still keeps a retained still: a snapshot's card
   * played onto a pane pastes its still's path, and asks this first, so a pane
   * is never handed a path the ring has let go. Optional like its neighbours:
   * a harness without the shell has no stills to ask about. */
  readonly screenshotStillKept?: (path: string) => Promise<boolean>;
  /** OB-D10 A — write a card's picture (PNG bytes the window holds) to the hand's folder and answer its path, for a pane
   * or a draft that takes a path: a desk object's picture has no file until it is played. Null when main could not.
   * Optional like its neighbours: a harness without the shell has no disk to write to, and the play says so. */
  readonly writeHandPicture?: (png: Uint8Array<ArrayBuffer>) => Promise<string | null>;
  /** A card's file face written to the hand's folder at the play, under a safe form of its name; null when main could not. */
  readonly writeHandFile?: (name: string, text: string) => Promise<string | null>;
  /** Whether main still keeps a file it wrote to the hand's folder: a draft's path is checked before it is sent. */
  readonly handFileKept?: (path: string) => Promise<boolean>;
  /** HN-6 — a file another app handed over (a paste's, a drop's) as its path on disk, which a
   * pane is given for it (HN-L5); null for one not on disk. The preload's own read, no IPC.
   * Optional like its neighbours: a harness without the shell (the catalog) has no paths, and a
   * file card brought in there says it can't be pasted yet. */
  readonly pathForFile?: (file: File) => string | null;
  getConnection(): Promise<FieldConnection>;
  /** Main asks this window to save, and why (contracts' `CloseReason`): it closes, or (`restart`) fieldd restarted and the
   * document is replaced next. */
  onPrepareClose(handler: (requestId: string, reason: CloseReason) => void): () => void;
  completeClose(result: { requestId: string; ok: boolean; error?: string }): void;
  onShellCommand?(handler: (command: ShellCommand) => void): () => void;
  onDesktopState?(handler: (state: DesktopShellState) => void): () => void;
}

let current: FieldHost | null = null;

/** Wired once by mountFieldApp before anything else runs. */
export function setHost(host: FieldHost): void {
  current = host;
}

export function getHost(): FieldHost {
  if (current === null) throw new Error("FieldHost not set — mountFieldApp wires it first");
  return current;
}

/** The host if one is wired, else null — for the few readers that also serve a
 * page with none (the catalog, a component's own test) and keep a stand-in
 * there: the app's theme (`theme.ts`), and whether a still is kept
 * (`stillKept`). Everything else asks `getHost()`. */
export function peekHost(): FieldHost | null {
  return current;
}

/** HN-4 — whether main still keeps a retained still, the one reading of the
 * still door for every place that hands a snapshot's path on (Godview's panes,
 * Chat's Send): a path is never given while it names nothing. A host with no
 * still door (a harness without the shell) has no stills, so none to lose,
 * and is not asked. `host` undefined: the window's. */
export function stillKept(
  path: string,
  host: Pick<FieldHost, "screenshotStillKept"> | null = peekHost(),
): Promise<boolean> {
  const kept = host?.screenshotStillKept;
  return kept === undefined ? Promise.resolve(true) : kept(path);
}

/** Whether a file written to the hand's folder is still kept; a host with no such door has none to lose. */
export function handFileKept(
  path: string,
  host: Pick<FieldHost, "handFileKept"> | null = peekHost(),
): Promise<boolean> {
  return host?.handFileKept?.(path) ?? Promise.resolve(true);
}
