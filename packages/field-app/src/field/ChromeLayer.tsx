import type { CanvasEngine } from "@vibecook/ice";
import { attachDevtools } from "@vibecook/ice/devtools";
import { useFrameFreeze } from "@vibecook/ice/react";
import type { DesktopShellState, ShellCommand } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import {
  type Dispatch,
  type ReactElement,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MeMenu } from "../account/MeMenu";
import { useSyncQuestion } from "../account/sync-question";
import { isSwitchCovering, useSwitchState } from "../boot/switch";
import { ChatView } from "../chat/ChatView";
import { crewsDoorOver } from "../chat/crews-port";
import { feedThings } from "../chat/feed-things";
import { useFirstJob } from "../chat/first-job";
import { NewSparkSheet } from "../chat/NewSparkSheet";
import { newSparkPortOver } from "../chat/new-spark";
import { sparksPortOver, startSparksFeed } from "../chat/sparks-feed";
import { prefetchThreadWhenIdle } from "../chat/thread-chunk";
import { ThreadHistoryFeed } from "../chat/thread-history";
import { transcriptDoorOver } from "../chat/transcript-port";
import { FrameDevices } from "../devices/Devices";
import type { DocManager, DocManagerState } from "../doc-manager";
import type { LineActs } from "../frame/Composer";
import { Cards } from "../frame/cards/Cards";
import { installObjectsDoor } from "../frame/cards/hand-over";
import { cardThings } from "../frame/cards/things/card-things";
import { followHand } from "../frame/cards/things/hand-follows";
import { fieldServiceTeller } from "../frame/field-service-notice";
import { type FrameSurface, foldSurface, type SheetShelf } from "../frame/frame-surface";
import { Head } from "../frame/Head";
import { HistoryImportSign } from "../frame/HistoryImportSign";
import { canvasHead } from "../frame/head-canvas";
import { runChosenSession } from "../frame/line-door";
import { needsNoticesPortOver, startNeedsNotices } from "../frame/needs-notices";
import { PackageCircle } from "../frame/PackageCircle";
import { FramePeek } from "../frame/Peek";
import type { FrameActRun } from "../frame/palette-acts";
import { publishPluginPageDoor } from "../frame/plugin-page-door";
import { FramePlugins } from "../frame/plugins/Plugins";
import { StatusLine } from "../frame/StatusLine";
import { SparksAnywhere, useFoldSurfaces } from "../frame/sparks/SparksAnywhere";
import { useStorageNotice } from "../frame/storage-notice";
import { runSystemControl } from "../frame/system-control-door";
import { ViewFrame } from "../frame/ViewFrame";
import { requestView, subscribeMenuZoom, useActiveView } from "../frame/view-state";
import { viewKeysOf } from "../frame/views";
import { runZoom } from "../frame/zoom";
import { GodviewOverlay } from "../godview";
import { openHistoryLiveFeed } from "../godview/monitor/live-feed";
import { handBoardOver, sessionThings } from "../godview/monitor/session-things";
import { HistoryView } from "../history/HistoryView";
import { prefetchHistoryRoomWhenIdle } from "../history/room-chunk";
import { getHost } from "../host";
import { CommandPalette } from "../hud/CommandPalette";
import { LoadingVeil } from "../hud/LoadingVeil";
import { PluginSurfaceHost } from "../hud/PluginSurfaceSlot";
import { SettingsPanelMount } from "../panels";
import { onHistorySettingsAsked } from "../panels/history-settings-focus";
import { VaultSheets } from "../panels/vault-sheets/VaultSheets";
import { deskAgentDoorOver, followDeskAgent } from "./desk/agent/applier";
import { SelectionBar } from "./desk/bar/SelectionBar";
import { deskThings } from "./desk/copy/desk-things";
import { followDeskHomes } from "./desk/homes/follow-homes";
import { homeDoorOver } from "./desk/homes/home-door";
import { followRoster } from "./desk/homes/home-roster";
import { useBoardFacts } from "./desk/pegboard/board-door";
import { type BoardPluginsAt, Pegboard } from "./desk/pegboard/Pegboard";
import { PaneProfileMenu, profileMenuHidden } from "./desk/profiles/PaneProfileMenu";
import { useSettingsChord } from "./me-menu-wiring";
import { isCommandPaletteChord, listenForProductChord } from "./product-chords";
import {
  INITIAL_SHELL_PRESENTATION,
  onShellPresentationRequest,
  reduceShellPresentation,
  type ShellPresentationState,
  settingsOpening,
} from "./shell-presentation";

// ChromeLayer (§5.4.3): the head, the pegboard's chrome (Objects, behind the
// line — the board itself is the desk's), the hand, the corner, settings, and
// overlays — WITHOUT owning document or engine lifetime. All the chrome-scoped
// effects live here too: the two keyboard additions, the hud-flight dock
// choreography, the devtools attach, and the switch's freeze. Sheet
// open/close STATE stays in FieldView (the canvas recede transform derives
// from it in the same render — a callback-up would land the recede one frame
// late; Objects never recedes it since DK-13). The theme is not here: it has
// one owner, main's, and `theme.ts` is its mirror (One Frame FC-D5).

// §13.1 windowId: the renderer has no per-window identity yet (v1 is one field
// window). A stable constant names it honestly; the id becomes real when
// multi-window lands (recorded delta).
export const FIELD_WINDOW_ID = "field";

/** Chrome-only state shared with FieldView's sheet/recede choreography. */
export interface ChromeState {
  showSettings: boolean;
  setShowSettings: Dispatch<SetStateAction<boolean>>;
  showEcs: boolean;
  setShowEcs: Dispatch<SetStateAction<boolean>>;
}

export function useChromeState(): ChromeState {
  const [showSettings, setShowSettings] = useState(false);
  const [showEcs, setShowEcs] = useState(false);
  return { showSettings, setShowSettings, showEcs, setShowEcs };
}

export function ChromeLayer({
  ce,
  manager,
  hudMotion,
  docState,
  surface,
  shelf,
  onSurfaceChange,
  chrome,
}: {
  ce: CanvasEngine;
  manager: DocManager;
  hudMotion: "out" | "in" | "idle";
  docState: DocManagerState;
  /** The frame's open surface (One Frame FR-2/FR-3/FR-4) and its one owner's
   * setter — FieldView's, where the explorer's recede is computed. */
  surface: FrameSurface | null;
  /** The shelf the pill's sheet shows: FieldView's one reading of `surface`
   * for the view (`useShownShelf`), handed on to the head and the package
   * circle as the recede reads it (HN-8). */
  shelf: SheetShelf | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  chrome: ChromeState;
}): ReactElement {
  const { showSettings, setShowSettings, showEcs } = chrome;
  // Objects (DK-13): the desk's pegboard behind the line — out while the frame's
  // surface says so, or while the desk's tray says it is (its fact leads by a
  // frame either way).
  const board = useBoardFacts();
  // TS-6 (TS-D13) — the sync question New field asks while a link owes it.
  const syncQuestion = useSyncQuestion();
  const boardOut = surface === "objects" || board?.open === true;
  // The pill's sheet, on either shelf (HN-8): the desk's gestures stop and the
  // selection bar steps out behind it, as they did behind the explorer — read
  // from the owner's one reading of the shelf it shows, as the head reads it.
  const docsOpen = shelf !== null;
  const paletteOpen = surface === "palette";
  // UA-D19 — the Me menu: one of the frame's open surfaces since FR-4, so the
  // one owner folds it when any other opens, and it folds them (DESIGN.md §10).
  const meOpen = surface === "me";
  const [shellPresentation, setShellPresentation] = useState(INITIAL_SHELL_PRESENTATION);
  const opening = settingsOpening(shellPresentation.target);
  const [desktopState, setDesktopState] = useState<DesktopShellState | null>(null);
  // Whether a view covers the field (One Frame FR-1): every view but the
  // canvas. The window's view is main's (one owner); this is its mirror.
  const view = useActiveView();
  const covered = view !== "canvas";
  const [keys] = useState(() => viewKeysOf(getHost().platform));
  // The head's door over this engine (its path and its zoom), and where the
  // line lends the palette its create (One Frame FR-3).
  const head = useMemo(() => canvasHead(ce), [ce]);
  const lineActs = useRef<LineActs | null>(null);
  // History's view in the frame's cover (AR-8c): rosetta's room over this
  // window's fieldd client, told whether it is the view showing. Its search is
  // the frame's Peek (below) since 2026-10-08, so the room is handed nothing of
  // the frame's open surface any more.
  const historyView = useCallback((active: boolean) => <HistoryView active={active} />, []);
  // Chat's view in the cover (SP-1b): the sparks' list over the window's one feed, which runs for the window's life
  // (`chat/sparks-feed.ts`) so Chat's cell hears a spark that needs you from any view. Only what reads the feed
  // redraws when the board moves; this layer never does.
  const fieldd = useFielddClient();
  useEffect(() => startSparksFeed(sparksPortOver(fieldd)), [fieldd]);
  // An agent's notify on the status line (CP-3, CP3-D5 A): heard over the same client for the window's life, in every
  // window, whatever main says outside the app (`frame/needs-notices.ts`).
  useEffect(() => startNeedsNotices(needsNoticesPortOver(fieldd)), [fieldd]);
  // An agent's work on the desk (OB-3c): the window that has the board carries out what fieldd asks of it.
  useEffect(() => followDeskAgent(deskAgentDoorOver(fieldd)), [fieldd]);
  // Where each object of a kind that lives where it is made lives (WO-2): its home stamped where it is made, the
  // one-time claim of one made before homes, over this desktop's own fieldd (`objects.home.*`)
  useEffect(() => followDeskHomes(homeDoorOver(fieldd)), [fieldd]);
  // and the desktops those homes name (WO-4): the roster, read by each desktop's stable id, so a home says its desktop's
  // name and whether it is offline (`desk/homes/home-roster.ts`)
  useEffect(() => followRoster(fieldd), [fieldd]);
  // The hand's doors to the desk's objects (OB-L1): the grant, a card's ref, and finding an object again
  useEffect(() => installObjectsDoor(fieldd), [fieldd]);
  // What the hand's cards are handles to, and whether it is there still (CF, 2026-12-17): a card goes with its thing
  useEffect(
    () => cardThings.install([deskThings, feedThings(), sessionThings(handBoardOver(fieldd))]),
    [fieldd],
  );
  useEffect(() => followHand(), []);
  // Chat's create (SP-1c): the New spark sheet asks fieldd through the same client — and so do @'s rows in Chat's
  // composer (SP-1d), whose list is one of the frame's open surfaces (`at`), so Chat is handed the one owner's value.
  const newSparkPort = useMemo(() => newSparkPortOver(fieldd), [fieldd]);
  // Chat's thread (TH-1): the shown spark's transcript, a ticket from fieldd through the same client and the
  // transcript worker's socket dialled by the window itself (EL2)
  const transcripts = useMemo(() => transcriptDoorOver(fieldd), [fieldd]);
  // SP-1e2 — the shown spark's crews, for its crew cards (`compose.sparks.crews.subscribe`, the same client)
  const crews = useMemo(() => crewsDoorOver(fieldd), [fieldd]);
  const closeNewSpark = useCallback(
    () => onSurfaceChange(foldSurface(surface, "new-spark")),
    [onSurfaceChange, surface],
  );
  // The room is its own chunk (DESIGN.md §8 "History"): fetched when the window
  // is next idle after the chrome has mounted — after the canvas has drawn,
  // never on its path — so the first ⌘3 finds it here. Code only: the room
  // still mounts on History's first open.
  useEffect(() => prefetchHistoryRoomWhenIdle(), []);
  // HR-V5 — Chat's thread is its own chunk too (`chat/thread-chunk.tsx`), fetched at the same idle moment
  useEffect(() => prefetchThreadWhenIdle(), []);

  /** Settings, on the page asked for — the Me menu's Settings… and ⌘, open
   * General; its name row and its Link… open Account (UA-D19); the limit
   * moment's Add a profile… opens Agent Profiles' New profile… (AO-6b). */
  const openSettings = useCallback(
    (page: ShellPresentationState["target"]) => {
      setShellPresentation((state) => ({ ...state, target: page }));
      onSurfaceChange(null);
      setShowSettings(true);
    },
    [onSurfaceChange, setShowSettings],
  );
  // MK-4b — the Plugins popup's one way in (DESIGN.md §9 "The doors"): the Me
  // menu's Plugins…, the palette's Plugins… and Check plugins for updates
  // (opening it is the read, MK-D5), the pegboard's More in Plugins…, and a
  // pane's badge's Browser settings…. Every door calls this; nothing else
  // outside the popup's own files hands the frame `plugins`. MK-S7
  // (2026-12-16; §8 "In packs"): the popup is one page of mats, so a door
  // names no tab. It may name the pack whose first thing is picked as it
  // opens (the pegboard's More in Plugins…, which names the pack itself), the
  // words it opens searching (BD-4: the pegboard's search's), or the pack
  // whose page it opens on (BP mend 2: Browser settings…, through the door
  // published below).
  const [pluginsPack, setPluginsPack] = useState<string | null>(null);
  const [pluginsQuery, setPluginsQuery] = useState("");
  const [pluginsPage, setPluginsPage] = useState<string | null>(null);
  const openPlugins = useCallback(
    (pack: string | null = null, page: string | null = null, words = "") => {
      setPluginsPack(pack);
      setPluginsQuery(words);
      setPluginsPage(page);
      onSurfaceChange("plugins");
    },
    [onSurfaceChange],
  );
  const openPluginsPlain = useCallback(() => openPlugins(), [openPlugins]);
  // DV-4 — the Devices map's one way in, the Me menu's Devices row (DV-D1; DESIGN.md §8 "The Me menu"), and its own
  // way out to Settings → Devices (the head's gear and Add a device)
  const openDevices = useCallback(() => onSurfaceChange("devices"), [onSurfaceChange]);
  const openDevicesSettings = useCallback(() => openSettings("devices"), [openSettings]);
  const openPluginsFromBoard = useCallback(
    (at: BoardPluginsAt) => openPlugins(at.pack ?? null, null, at.words ?? ""),
    [openPlugins],
  );
  // BP mend 2: the desk's way in, for a page its host names (the badge's Browser
  // settings…: the page of the plugin whose kind the pane is; frame/plugin-page-door.ts)
  useEffect(
    () => publishPluginPageDoor((plugin: string) => openPlugins(null, plugin)),
    [openPlugins],
  );
  // AO-6b — the limit moment's Add a profile…, handed to the cover while
  // Settings is closed (AO-6b3): an open panel takes no new page, so the
  // moment would retire without its form ever showing
  const openNewProfile = useCallback(() => openSettings("new-profile"), [openSettings]);
  // UM-3 (ruling 9) — the profiles column's Sign in and Agent Profiles…: that
  // profile's page, handed to the cover while Settings is closed, as above
  const openProfile = useCallback((profile: string) => openSettings({ profile }), [openSettings]);
  // The overlay observes its own visibility. Keep the same element when the frame
  // moves between other views, so it leaves the retained terminal deck alone.
  const godview = useMemo(
    () => (
      <GodviewOverlay
        openNewProfile={showSettings ? undefined : openNewProfile}
        openProfile={showSettings ? undefined : openProfile}
      />
    ),
    [openNewProfile, openProfile, showSettings],
  );
  // track ES — the night's Open Agents settings, while no agent here can be a spark: Settings → Agents
  const openAgents = useCallback(() => openSettings("agents"), [openSettings]);
  // HD-1 — the import sign's History Settings…: Settings → History
  const openHistorySettings = useCallback(() => openSettings("history"), [openSettings]);
  // HR-V3 (2026-11-27): History's update row and Godview's unseen line ask for Settings → History through the door
  useEffect(() => onHistorySettingsAsked(openHistorySettings), [openHistorySettings]);
  // ES-2 — the first job a starter on Chat's night hands the frame as it opens the sheet, for that opening alone
  const firstJob = useFirstJob(surface);
  const carryFirstJob = firstJob.carry;
  // Chat's view in the cover, handed the window's one Settings owner for the night's Open Agents settings, and the
  // sheet's own door for the night's agents (track ES)
  const chatView = useCallback(
    (active: boolean) => (
      <ChatView
        active={active}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        port={newSparkPort}
        transcripts={transcripts}
        crews={crews}
        runs={fieldd}
        agents={newSparkPort}
        keys={keys}
        onOpenAgents={openAgents}
        onFirstJob={carryFirstJob}
        historyFeed={ThreadHistoryFeed}
      />
    ),
    [
      carryFirstJob,
      crews,
      fieldd,
      keys,
      newSparkPort,
      onSurfaceChange,
      openAgents,
      surface,
      transcripts,
    ],
  );

  // Opening it is asking the owner (which folds Settings and every other
  // surface); a fold of its own leaves the others alone.
  const onMeOpenChange = useCallback(
    (open: boolean) => onSurfaceChange(open ? "me" : foldSurface(surface, "me")),
    [onSurfaceChange, surface],
  );

  useEffect(() => {
    const present = (command: ShellCommand): void => {
      setShellPresentation((state) => reduceShellPresentation(state, command));
      onSurfaceChange(null);
      setShowSettings(true);
    };
    const stopNative = getHost().onShellCommand?.(present);
    // TS-4 — the same commands, asked for by the page's own surfaces
    const stopLocal = onShellPresentationRequest(present);
    return () => {
      stopNative?.();
      stopLocal();
    };
  }, [setShowSettings, onSurfaceChange]);

  useEffect(() => {
    const onDesktopState = getHost().onDesktopState;
    if (onDesktopState === undefined) return;
    return onDesktopState(setDesktopState);
  }, []);
  // Item 212 (RV #29) — the field service as main holds it for this person (`desktopState.fieldd`), said on the status
  // line, which stands over every view's cover: Reconnecting… while main starts it again, the stopped notice with Try
  // again once it stopped trying (`frame/field-service-notice.ts`). The window detects nothing itself.
  const fieldService = useMemo(() => fieldServiceTeller(getHost()), []);
  const fielddLink = desktopState?.fieldd;
  useEffect(() => fieldService.tell(fielddLink), [fieldService, fielddLink]);
  useEffect(() => () => fieldService.stop(), [fieldService]);

  // A sheet (the fields explorer, Settings) and the loading veil take NO gate
  // (DK-17, the retire table's last row): their stage holds wrote ICE's
  // `StageMode`, which nothing on the desk reads — inert since the pin. Behind a
  // sheet the desk keeps its own idle, zero submits while nothing moves, its
  // wind the ambient's (DESIGN.md §6 M5). A covered view gets the gate that
  // parks the loop — taken since DK-15 by the still under the covers
  // (`desk/CoverStill.tsx`, mounted beside the scene in FieldView), in the ruled
  // order: the capture, the still blurred once and swapped in, the canvas
  // hidden, THEN `freeze("cover")` — zero frames and zero submits while the
  // cover stands (DESIGN.md §8 "The covers over the desk").
  // The switch covers the window too (DESIGN.md §8): the field it leaves is
  // frozen whole under the frost, and thaws if a refused switch hands it back.
  const switchCovering = isSwitchCovering(useSwitchState());
  useFrameFreeze(ce, switchCovering, "user-switch");
  useStorageNotice(fieldd, desktopState, switchCovering, openSettings);
  useEffect(() => {
    if (docsOpen || showSettings) ce.ops.cancelActiveGestures();
  }, [docsOpen, showSettings, ce]);

  // Keyboard shortcuts: the DESK's keymap is the one (DK-D24; ruling 4) — `<Desk>`
  // attaches it (⌫, ⌘Z/⇧⌘Z, ⌘D, ⌘A, ⇧⌘L, ⏎ open/enter, arrows, and the Esc
  // ladder: close the drawer → put down → fly out of the frame), with no
  // override of the field's: its keymap drops a tool letter the desk's canvas
  // does not allow, so `c` connects nothing (DK-17 retired the field's `c`
  // override). The Escape → `exitContainer` handler this layer carried is GONE:
  // it fired a second exit beside the ladder's (r1 §3).
  // *Corrected WO mend B2, 2026-11-28:* one override stands, the stage's ⌘D
  // (desk-keys.ts): ICE's duplicate, with what each copy keeps here.

  // ⌘K / Ctrl+K toggles the command palette (§8.3; One Frame §7). ⌘K is free —
  // the ICE keymap, the line's B and the tray's Esc never claim it. The palette
  // is one of the frame's surfaces, so opening it folds whichever was open —
  // the pill's sheet and the Me menu included — and the owner folds Settings.
  // GT-D21: caught in the window's capture phase, so a focused Godview pane
  // (whose Ghostty default for ⌘K is clear_screen) never sees it.
  useEffect(
    () =>
      listenForProductChord(isCommandPaletteChord, () => {
        if (surface === "palette") {
          onSurfaceChange(null);
          return;
        }
        onSurfaceChange("palette");
      }),
    [onSurfaceChange, surface],
  );

  // The palette's frame acts, run through the frame's own doors: the view's
  // one owner, the line's create, History's door for its chosen session (HN-7),
  // the head's zoom, Settings, the Plugins popup (MK-4b).
  const runFrameAct = useCallback(
    (run: FrameActRun) => {
      switch (run.kind) {
        case "view":
          void requestView(run.view);
          return;
        case "create":
          lineActs.current?.create();
          return;
        case "chosen-session":
          void runChosenSession();
          return;
        case "zoom":
          runZoom(head, run.act);
          return;
        case "system-control":
          runSystemControl();
          return;
        case "settings":
          openSettings("general");
          return;
        case "plugins":
          openPlugins();
      }
    },
    [head, openSettings, openPlugins],
  );
  const closePalette = useCallback(
    () => onSurfaceChange(foldSurface(surface, "palette")),
    [onSurfaceChange, surface],
  );

  // ⌘, / Ctrl+, — Settings from anywhere (DESIGN.md §8, the Me menu).
  const openGeneralSettings = useCallback(() => openSettings("general"), [openSettings]);
  const closeSettings = useCallback(() => setShowSettings(false), [setShowSettings]);
  useSettingsChord(showSettings, openGeneralSettings, closeSettings);
  // a spark's chat is none of the frame's surfaces: opening it folds whichever is open, and Settings (DESIGN.md §10)
  const foldSurfaces = useFoldSurfaces({
    surface,
    onSurfaceChange,
    settingsOpen: showSettings,
    onCloseSettings: closeSettings,
  });

  // ECS devtools while the switch is on (Settings → Advanced → Developer).
  // The FACADE goes in (not ce.engine): the strata observer's durable tab
  // tracks docs.current() live only through it. (The handle no longer rides a
  // ref to the stage: the GL lanes it fed left with the islands, DK-3.)
  useEffect(() => {
    if (!showEcs) return;
    const d = attachDevtools(ce, { presence: () => ce.docs.presence() });
    return () => d.detach();
  }, [showEcs, ce]);

  useLayoutEffect(() => {
    const dock = document.querySelector<HTMLElement>(".ice-dock");
    if (!dock) return;

    dock.classList.add("hud-flight");
    if (hudMotion === "idle") {
      delete dock.dataset.docTransition;
      return;
    }

    if (hudMotion === "out") {
      const rect = dock.getBoundingClientRect();
      const dx = rect.left + rect.width / 2 - window.innerWidth / 2;
      const dy = rect.top + rect.height / 2 - window.innerHeight / 2;
      const length = Math.hypot(dx, dy) || 1;
      const distance =
        Math.hypot(window.innerWidth, window.innerHeight) + Math.hypot(rect.width, rect.height);
      dock.style.setProperty("--hud-flight-x", `${(dx / length) * distance}px`);
      dock.style.setProperty("--hud-flight-y", `${(dy / length) * distance}px`);
    }

    dock.dataset.docTransition = hudMotion;
  }, [hudMotion, showEcs]);

  return (
    <>
      {/* Chrome overlays sit OUTSIDE the scene's recede (a sheet's) — they never
          scale with the desk. Under the Peek they recede with the cover and the
          still, in field.tsx's `.field-recede` (DESIGN.md §6). */}
      {/* THE PACKAGE CIRCLE (PL-D2, HN-8; A3, 2026-12-03: in all four views;
          DESIGN.md §8 "The head"): Apps' one door at the head's left, at 96,
          above the cover (62), folded into the terminals' title bar with
          search while they are maximized. It grows the Apps sheet, the frame's
          `artifacts`, and steps aside while the sheet stands in its place
          (M1). Before the head in the document, so the sheet, at the same 62,
          is the one on top as the two hand over. */}
      <PackageCircle
        view={view}
        surface={surface}
        shelf={shelf}
        onSurfaceChange={onSurfaceChange}
      />

      {/* SEARCH — THE PEEK (GV-D8/D9/D10, 2026-10-08; DESIGN.md §8 "Search — the
          Peek"): the frame's button beside Apps, above the cover in the views
          that search (History, and Godview since P2), ⌘F printed under it; its
          scrim and popup are drawn on the document's body, outside the field,
          so the view and the frame recede under them. One of the frame's open
          surfaces (`search`). History's Live now reads a feed of its own,
          opened only while it shows (docket PK5). Before the head in the
          document, as the circle is (SA-3, 2026-12-24): the Apps sheet opens
          over where this button and History's circle stand, and its dim, at
          the same 61, must lie on top of both; the keyboard passes over them
          while it does, as over the readout and the pill (Head.tsx). */}
      <div className="contents" inert={surface === "artifacts"}>
        <FramePeek
          view={view}
          keys={keys}
          surface={surface}
          onSurfaceChange={onSurfaceChange}
          openLiveFeed={openHistoryLiveFeed}
        />

        {/* HISTORY'S IMPORT SIGN (track IM, IM-1; DESIGN.md §8 "History", the import's sign): the History circle,
            one head gap after the search button while History is the view shown, and its panel under it. The
            room hands it the import (R11) through `import-sign-door.ts`; the frame draws it. */}
        <HistoryImportSign shown={view === "history"} onOpenSettings={openHistorySettings} />
      </div>

      {/* THE HEAD (One Frame FR-3, DESIGN.md §8 "The head"): the field's name
          pill with the crumbs folded in and the chevron, which grows its sheet
          on Fields (since A3 the pill holds no package), the zoom readout
          beside Apps, and the Apps sheet the package circle grows in every
          view. The pill and the readout are still the canvas's chrome, under
          the cover; the sheets stand with the frame (62). */}
      <Head
        manager={manager}
        canvas={head}
        view={view}
        keys={keys}
        surface={surface}
        shelf={shelf}
        onSurfaceChange={onSurfaceChange}
        menuZoom={subscribeMenuZoom}
        syncQuestion={syncQuestion}
      />

      {/* PLUGINS — THE FRAME'S SECOND POPUP (MK-4a; DESIGN.md §8 "Plugins —
          the frame's second popup"): drawn on the document's body over the
          search scrim, as the Peek is, so the view and the frame recede
          under it. One of the frame's open surfaces (`plugins`). Its doors
          (MK-4b) are the Me menu's Plugins… and the palette's two acts, and
          the pegboard's More in Plugins… (MK-4d), and (BP mend 2) a pane's
          badge's Browser settings…, each through `openPlugins` above, which
          says the pack it picks, the words it searches and the page a door
          names (MK-S7: one page, no tab). */}
      <FramePlugins
        view={view}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        openPack={pluginsPack}
        openQuery={pluginsQuery}
        openPage={pluginsPage}
        onMac={getHost().platform === "darwin"}
        browserSignIns={desktopState?.browser?.signIns}
      />

      {/* THE DEVICES MAP — THE FRAME'S THIRD POPUP (track DV, DV-D2 A; DESIGN.md §8 "The Devices map — the frame's
          third popup"): drawn on the document's body over the search scrim, as Plugins is. One of the frame's open
          surfaces (`devices`); its door is the Me menu's Devices row (DV-D1). */}
      <FrameDevices
        view={view}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        onOpenDevicesSettings={openDevicesSettings}
      />

      {/* THE HAND (track HN; DESIGN.md §8 "The hand", §10): every copy is a
          card at the window's foot, fanned like a hand you hold — the
          clipboard you can see, where the left edge's tray stood. The frame's,
          not the canvas's: it stands above the cover with the line in every
          view, and raised (⇧⌘V) or with a card picked up it is one of the
          frame's open surfaces. It steps down out of the pegboard's way, and
          at rest under Settings' backdrop it answers neither the pointer nor ⌫
          (Settings is not one of the frame's surfaces, so it is told). */}
      <Cards
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        tucked={boardOut}
        settingsOpen={showSettings}
      />

      {/* hud.attention (§8.4): the top-right attention stack, under the head.
          pointer-events-none wrapper so an empty slot never blocks the
          canvas; the host restores pointer-events on its own content. */}
      <div
        data-hud-flight="top-right"
        className="hud-flight pointer-events-none absolute top-16 right-4 z-40 flex w-72 max-w-[80vw] flex-col"
      >
        <PluginSurfaceHost slot="hud.attention" windowId={FIELD_WINDOW_ID} />
      </div>

      {/* THE CORNER (One Frame FR-4, DESIGN.md §8 "The Me menu", §10): the
          owner's face, the account's one door — the 44px button at 16 from
          the left and 24 from the foot, centred on the foot axis (y 734). Its
          menu opens ABOVE the line, never around the face (FC-D14), and it is
          the frame's, not the canvas's: it stands above the cover with the
          line (62) in every view. The corner keeps only the face — the
          devtools button left for Settings → Advanced (FC-D12). */}
      <div
        data-hud-flight="bottom-left"
        className="hud-flight no-drag absolute bottom-[24px] left-4 z-[62]"
      >
        <MeMenu
          open={meOpen}
          onOpenChange={onMeOpenChange}
          onOpenSettings={openSettings}
          onOpenPlugins={openPluginsPlain}
          onOpenDevices={openDevices}
          // AU-2 — the update row: null where no updater runs (R1), absent
          // until the desktop's state arrives (no row yet)
          update={
            getHost().updates === undefined
              ? null
              : desktopState === null
                ? undefined
                : (desktopState.update ?? null)
          }
          shortcut={getHost().platform === "darwin" ? "⌘," : "Ctrl+,"}
        />
      </div>

      {showSettings && (
        <SettingsPanelMount
          engine={ce}
          stressWidgetType="desk.note"
          platform={getHost().platform ?? "other"}
          desktopState={desktopState}
          diagnosticsRequest={shellPresentation.diagnosticsRequest}
          diagnosticsInitiallyOpen={shellPresentation.target === "diagnostics"}
          connectPending={shellPresentation.connect}
          onConnectTaken={() => setShellPresentation((state) => ({ ...state, connect: false }))}
          initialPage={opening.page}
          {...(opening.profiles !== undefined ? { initialProfiles: opening.profiles } : {})}
          {...(opening.atNotes === true ? { updatesAtNotes: true } : {})}
          devtools={{ open: showEcs, onToggle: () => chrome.setShowEcs((open) => !open) }}
          onClose={() => {
            setShellPresentation((state) => ({ ...state, target: "general", connect: false }));
            setShowSettings(false);
          }}
        />
      )}

      {/* The vault's sheets (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): over the window and above
          Settings, opened by Storage's rows, and by themselves where main has an operation running or a result this
          window hasn't shown, so a window made again during the restart opens the same sheet at the same step. */}
      <VaultSheets />

      {/* hud.panel (§8.4): the bottom-anchored panel area, above the Me menu's
          face, clear of the line. Empty → invisible (host null). */}
      <div
        data-hud-flight="bottom-left"
        className="hud-flight pointer-events-none absolute bottom-20 left-4 z-40 flex w-72 max-w-[80vw] flex-col"
      >
        <PluginSurfaceHost slot="hud.panel" windowId={FIELD_WINDOW_ID} />
      </div>

      {/* The ⌘K command palette (§8.3; One Frame §7) — a solid panel under
          the head, above the frame, below the modal loading veil. */}
      <CommandPalette
        ce={ce}
        open={paletteOpen}
        onClose={closePalette}
        windowId={FIELD_WINDOW_ID}
        view={view}
        keys={keys}
        onAct={runFrameAct}
      />

      {/* THE FRAME (One Frame FR-1, DESIGN.md §10): the cover the covered views
          live in — Godview, History, Chat — over every piece of the canvas's own
          chrome, and the views track standing above the cover. Below Settings,
          the palette and the loading veil: a document that is still opening
          owns the window more than any view does. */}
      <ViewFrame
        godview={godview}
        history={historyView}
        chat={chatView}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        lineActs={lineActs}
      />

      {/* THE NEW SPARK SHEET (SP-1c; DESIGN.md §8 "The New spark sheet"): Chat's create, ⌘N or the line's
          sparkle, one of the frame's open surfaces. Drawn outside the field like the Peek, which goes out of reach
          and recedes under it (`field.tsx`); over the cover and the line, under a carried card and the palette. */}
      <NewSparkSheet
        open={surface === "new-spark"}
        port={newSparkPort}
        onClose={closeNewSpark}
        job={firstJob.job}
      />

      {/* THE SELECTION BAR (DK-11; DESIGN.md §8 "The selection bar", "The
          bar grown"): object chrome on the desk's selection — over the desk
          and under the frame (§10), placed imperatively from the desk's
          anchor; More or a right-click grows it into its menu, one of the
          frame's open surfaces. After the line in the document, so Tab from
          the line's create reaches it (R9). Not shown over a covered view, nor
          over the field receded under a sheet. */}
      <SelectionBar
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        hidden={covered || boardOut || docsOpen || showSettings}
        keys={keys}
      />

      {/* THE BADGE'S LIST (BP-S5b, 2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list"): a
          click on a pane's badge grows this solid menu from it — this Mac's profiles, the pane's own
          checked, New browser profile…, and (BP mend 2) Browser settings…, which opens the Browser's
          page in Plugins… through `openPlugins` — in the bar's layer, over the desk and under the
          frame; it closes whenever the bar would hide, and (BP mend 3) under the palette's scrim. */}
      <PaneProfileMenu
        hidden={profileMenuHidden({ covered, boardOut, docsOpen, showSettings, paletteOpen })}
      />

      {/* THE PEGBOARD'S CHROME (DK-13; DESIGN.md §8 "The pegboard — Objects,
          behind the line"): the board is the desk's own drawer, risen behind
          the line by its create or B; over it, its clear header band (the
          search field, the filters, More in Plugins) and the board's keyboard
          stop (⏎ lays a specimen at the view's centre). Over the desk, under
          the frame (§10) — after the bar in the document, so Tab reaches the
          band, then the board. While the board
          is out the selection bar hides (the desk is inert under it, plan
          addendum 47); the selection persists, and the bar returns as the
          board folds. MK-4d: its More in Plugins… opens the Plugins popup on
          Discover through `openPlugins`, as the Me menu's row does, on the
          board's chosen category (item 433) — since BD-2 from its header
          band's right end, and since BD-4 searching a standing search's words,
          as an empty search's offer does — and a set shown on it after an
          install goes to Canvas first over a covered view (MK-E14). */}
      <Pegboard
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        covered={covered}
        onMorePlugins={openPluginsFromBoard}
      />

      {/* THE SPARKS' ROW (SA-6, 2026-12-24; DESIGN.md §8 "The sparks' row", §10): the pinned sparks at the head's
          right end in every view, over a sheet's dim and under each open sheet, the line and the popups (61). It
          and the chat a star opens stay as the view changes, and are none of the frame's open surfaces. Before the
          status line in the document, which lies over it, and outside the group the Apps sheet lies on. The chat
          (SA-7; §8 "A spark's chat, over any view") stands on the doors Chat's view is handed, and is told of
          Settings as the hand is. */}
      <SparksAnywhere
        view={view}
        keys={keys}
        onFoldSurfaces={foldSurfaces}
        settingsOpen={showSettings}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        port={newSparkPort}
        transcripts={transcripts}
        crews={crews}
        runs={fieldd}
        agents={newSparkPort}
        historyFeed={ThreadHistoryFeed}
      />

      {/* THE STATUS LINE (DESIGN.md §8, §10): the desk's notices under the
          head — a degraded desk's banner and its Reload (R18), a type the desk
          cannot draw, a type to remount (DK-11) — standing with the frame,
          above the cover, under the tools in hand while an object is held. */}
      <StatusLine />

      {/* The loading veil rides ABOVE all chrome — loading is modal (B4 §2). */}
      <LoadingVeil loading={docState.loading} />
    </>
  );
}
