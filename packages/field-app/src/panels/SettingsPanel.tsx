import { CameraLimits, type CanvasEngine, SnapConfig, writeRuntimeResource } from "@vibecook/ice";
import {
  AgentsProfileSetsListResult,
  type DesktopShellState,
  type SettingsUndoResult,
  type ShellPlatform,
} from "@vibefield/contracts";
import { useFielddClient, useSubscription } from "@vibefield/fieldd-client/react";
import {
  lazy,
  type ReactElement,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { hasLink, linkFace, type UserLinkStatus } from "../account/link";
import { refusalSentence, useAccountSnapshot } from "../account/use-account";
import { leaveFor, QuitHeldRefusal } from "../boot/switch";
import { makeHere } from "../field/desk/homes/host-make";
import { getHost } from "../host";
import { finishSetupRows, useSetupLedger } from "../setup/ledger";
import { SetupSheet } from "../setup/SetupSheet";
import { useHistoryCensus } from "../setup/use-history-census";
import { AccountSection } from "./AccountSection";
import { AppearanceSection } from "./AppearanceSection";
import { AgentsSection } from "./agents/AgentsSection";
import { type ProfilesRoute, ProfilesSection } from "./agents/ProfilesSection";
import { ProfileMark } from "./agents/ProfilesView";
import { profileNavItems } from "./agents/profiles-model";
import { LightSection } from "./canvas/LightSection";
import { DeskReadout } from "./DeskReadout";
import { DesktopSection } from "./DesktopSection";
import { DevicesSection } from "./DevicesSection";
import { HistorySettings } from "./HistorySettings";
import { PluginsDiagnosticsSection } from "./PluginsDiagnosticsSection";
import { PluginsSection } from "./PluginsSection";
import {
  type SettingsAccountHead,
  SettingsDialog,
  type SettingsFinishSetup,
  type SettingsPage,
  type SettingsProfilesNav,
  type SettingsSubpage,
} from "./SettingsDialog";
import { SparksSettings } from "./SparksSettings";
import { StorageSettings } from "./StorageSettings";
import { SystemSection } from "./SystemSection";
import {
  buttonCls,
  fieldCls,
  labelCls,
  SettingsPill,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "./settings-ui";
import { SoundSection } from "./sound/SoundSection";
import { TerminalSettings } from "./terminal/TerminalSettings";
import { UpdatesDevicesSection } from "./UpdatesDevicesSection";
import { UpdatesDoctorSection, UpdatesSection } from "./UpdatesSection";
import { updateWaits } from "./update-words";
import { VitalsRecorderSection } from "./VitalsRecorderSection";

const LazyDiagnosticsSection = lazy(() =>
  import("./DiagnosticsSection").then((module) => ({
    default: module.DiagnosticsSection,
  })),
);

export interface SettingsPanelProps {
  engine: CanvasEngine;
  stressWidgetType?: string;
  platform?: ShellPlatform;
  desktopState?: DesktopShellState | null;
  diagnosticsRequest?: number;
  diagnosticsInitiallyOpen?: boolean;
  /** TS-4 — Connect Your Devices… from outside the window: Devices begins the link */
  connectPending?: boolean;
  onConnectTaken?: () => void;
  /** The page to open on when diagnostics was not asked for — the Me menu
   * opens Account from its name row (UA-D19). */
  initialPage?: SettingsPage;
  /** Where Agent Profiles opens: the limit moment opens it on New profile…
   * (AO-6b); This Mac's page otherwise. */
  initialProfiles?: ProfilesRoute;
  /** AU-6 (LC-7) — the Me row's What's new: Settings → Updates opens at the
   * release's notes, on its first showing only. */
  updatesAtNotes?: boolean;
  /** ICE's devtools, which left the corner for Settings → Advanced (One Frame
   * FC-D12): shown in development builds only, and only where a host lends
   * the switch. */
  devtools?: { open: boolean; onToggle: () => void };
  onClose: () => void;
}

function NumberField({
  label,
  value,
  onChange,
  onBlur,
  step,
  min,
  max,
  width = "w-24",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  onBlur?: () => void;
  step?: number | string;
  min?: number;
  max?: number;
  width?: string;
}): ReactElement {
  return (
    <label className="flex items-center gap-2">
      <span className={labelCls}>{label}</span>
      <input
        type="number"
        aria-label={label}
        className={`${fieldCls} ${width} text-right tabular-nums`}
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(event) => onChange(Number(event.target.value))}
        onBlur={onBlur}
      />
    </label>
  );
}

function SliderControl({
  label,
  value,
  min,
  max,
  step,
  disabled = false,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  display: string;
  onChange: (value: number) => void;
}): ReactElement {
  return (
    <div className="flex w-[min(280px,40vw)] items-center gap-3">
      <input
        type="range"
        aria-label={label}
        className="min-w-0 flex-1 accent-black disabled:opacity-40 dark:accent-white"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="w-12 text-right text-[12px] tabular-nums text-black/50 dark:text-white/50">
        {display}
      </span>
    </div>
  );
}

function historyReason(direction: "undo" | "redo", reason: SettingsUndoResult["reason"]): string {
  if (reason === "horizon") return "Settings history limit reached";
  if (reason === "not-undoable") return "That change is not part of synced settings history";
  return direction === "undo" ? "Nothing left to undo" : "Nothing left to redo";
}

export function SettingsPanel({
  engine,
  stressWidgetType,
  platform = "other",
  desktopState = null,
  diagnosticsRequest = 0,
  diagnosticsInitiallyOpen = false,
  connectPending = false,
  onConnectTaken,
  initialPage = "general",
  initialProfiles,
  updatesAtNotes = false,
  devtools,
  onClose,
}: SettingsPanelProps): ReactElement {
  const client = useFielddClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  // UA-D19 — Settings is headed by whoever it belongs to. The same reading the
  // Me menu makes, so the corner and the head never disagree.
  const account = useAccountSnapshot();
  const [switching, setSwitching] = useState(false);
  const [switchRefusal, setSwitchRefusal] = useState<string | null>(null);
  const usersSwitch = getHost().usersSwitch;
  const accountHead: SettingsAccountHead | undefined =
    account.me === null
      ? undefined
      : {
          me: {
            userId: account.me.userId,
            name: account.me.name,
            face: account.me.face,
            detail: account.me.detail,
            detailIsLogin: account.me.detailIsLogin,
          },
          others: account.others,
          busy: switching,
          notice: switchRefusal,
          // THE RELOAD IS THE FEEDBACK (host.ts): a switch re-targets this
          // window and reloads it, so only a refusal ever comes back — and it
          // is said under the faces, in main's words. The switch (DESIGN.md
          // §8) carries the pressed face and asks main once it has converged.
          onSwitch:
            usersSwitch === undefined
              ? undefined
              : (userId, from) => {
                  const person = account.others.find((other) => other.userId === userId);
                  const name = person?.name ?? "that user";
                  setSwitching(true);
                  setSwitchRefusal(null);
                  void leaveFor(
                    person === undefined ? null : { userId, name, face: person.face },
                    from ?? null,
                    () => usersSwitch({ userId }),
                  ).catch((cause: unknown) => {
                    setSwitching(false);
                    // item 315 — a face pressed while VibeField quits is ignored: nothing is said
                    if (cause instanceof QuitHeldRefusal) return;
                    setSwitchRefusal(refusalSentence(`Couldn't switch to ${name}`, cause));
                  });
                },
        };
  // AO-D10 — Finish setting up: the Setup Assistant's steps put off, read from
  // fieldd's ledger and judged against today's facts (a link answers Devices,
  // wherever it was made). Continue setup opens their panes as a sheet.
  const setupLedger = useSetupLedger();
  const link = useSubscription<UserLinkStatus>("user.link.subscribe");
  const linked = hasLink(
    linkFace(link.status, link.status === "live" ? (link.data ?? null) : null),
  );
  const { census: historyCensus } = useHistoryCensus(client);
  const finishRows = finishSetupRows(setupLedger, {
    linked,
    historyToBringIn:
      historyCensus.kind === "found" && historyCensus.rows.some((row) => !row.consented),
  });
  const [setupSheet, setSetupSheet] = useState(false);
  const closeSetupSheet = useCallback(() => setSetupSheet(false), []);
  const finishSetup: SettingsFinishSetup | undefined =
    finishRows.length === 0
      ? undefined
      : {
          rows: finishRows,
          onContinue: () => setSetupSheet(true),
          onHide: () => {
            void client.request("setup.hide", { hidden: true }).catch(() => undefined);
          },
        };
  const handledDiagnosticsRequest = useRef(diagnosticsRequest);
  const [activePage, setActivePage] = useState<SettingsPage>(
    diagnosticsInitiallyOpen ? "diagnostics" : initialPage,
  );
  // A page below Agents (one agent's page) names itself in the header; a
  // press on a nav item — the current one included — returns to the page.
  const [agentsSubpage, setAgentsSubpage] = useState<SettingsSubpage | null>(null);
  const [pageRequest, setPageRequest] = useState(0);
  // an agent's app page asked for from elsewhere (a profile's app row); a nav
  // press is a plain visit, so it drops any such ask and the page opens on its list
  const [agentOpenRequest, setAgentOpenRequest] = useState<{ provider: string; n: number } | null>(
    null,
  );
  const selectPage = useCallback((page: SettingsPage): void => {
    setActivePage(page);
    setPageRequest((request) => request + 1);
    setAgentOpenRequest(null);
  }, []);
  // AR-S2 — Agent Profiles: the feed the sidebar lists on every page, the
  // profile page that is open, and the hops between an agent's app page and
  // its sign-ins (the Agents page opens an agent when asked to).
  const profilesFeed = useSubscription<unknown>("agents.profileSets.subscribe", {});
  const profileSets = useMemo(() => {
    const parsed = AgentsProfileSetsListResult.safeParse(profilesFeed.data);
    return parsed.success ? parsed.data : null;
  }, [profilesFeed.data]);
  const [profilesRoute, setProfilesRoute] = useState<ProfilesRoute>(
    () => initialProfiles ?? { kind: "profile", set: "native" },
  );
  const [profilesSubpage, setProfilesSubpage] = useState<SettingsSubpage | null>(null);
  // GT-7: the theme browser, a page below Terminal.
  const [terminalSubpage, setTerminalSubpage] = useState<SettingsSubpage | null>(null);
  // A part's own page below Storage (DESIGN.md §8 "Settings → Storage", Manage).
  const [storageSubpage, setStorageSubpage] = useState<SettingsSubpage | null>(null);
  const openProfiles = useCallback((route: ProfilesRoute): void => {
    setProfilesRoute(route);
    setActivePage("profiles");
  }, []);
  const openAgentApp = useCallback((provider: string): void => {
    setActivePage("agents");
    setAgentOpenRequest((current) => ({ provider, n: (current?.n ?? 0) + 1 }));
  }, []);
  const profilesNav = useMemo<SettingsProfilesNav | undefined>(() => {
    if (profileSets === null) return undefined;
    return {
      items: profileNavItems(profileSets.sets).map((item) => ({
        id: item.id,
        label: item.label,
        mark: (
          <ProfileMark
            set={{ kind: item.kind, glyph: item.glyph, default: item.isDefault }}
            size={18}
          />
        ),
      })),
      current: profilesRoute.kind === "new" ? "new" : profilesRoute.set,
      onSelect: (id) => openProfiles({ kind: "profile", set: id }),
      onNew: () => openProfiles({ kind: "new" }),
    };
  }, [profileSets, profilesRoute, openProfiles]);
  const profilesHead = useMemo(() => {
    if (profilesRoute.kind === "new") {
      return {
        title: "New agent profile",
        description: "An empty folder for each agent. Nothing is signed in until you add one.",
      };
    }
    const set = profileSets?.sets.find((candidate) => candidate.id === profilesRoute.set);
    return set === undefined ? null : { title: set.label, description: "Agent profile" };
  }, [profileSets, profilesRoute]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(true);
  const [redoAvailable, setRedoAvailable] = useState(true);
  const [historyNote, setHistoryNote] = useState<string | null>(null);

  const cameraLimits = engine.world.getResource(CameraLimits);
  const [minZoom, setMinZoom] = useState(cameraLimits?.minZoom ?? 0.1);
  const [maxZoom, setMaxZoom] = useState(cameraLimits?.maxZoom ?? 4);
  const snapConfig = engine.world.getResource(SnapConfig);
  const [snapEnabled, setSnapEnabled] = useState(snapConfig?.enabled ?? true);
  const [snapThreshold, setSnapThreshold] = useState(snapConfig?.thresholdPx ?? 5);
  const [breakpointMicro, setBreakpointMicro] = useState(80);
  const [breakpointCompact, setBreakpointCompact] = useState(160);
  const [breakpointNormal, setBreakpointNormal] = useState(320);
  const [breakpointExpanded, setBreakpointExpanded] = useState(640);

  useEffect(() => {
    if (diagnosticsRequest <= handledDiagnosticsRequest.current) return;
    handledDiagnosticsRequest.current = diagnosticsRequest;
    setActivePage("diagnostics");
  }, [diagnosticsRequest]);

  // TS-4 — an open Settings moves to Devices, where the link begins
  useEffect(() => {
    if (connectPending) setActivePage("devices");
  }, [connectPending]);

  // What had the keyboard as Settings opened, read as it first renders: a page
  // that moves the focus as it mounts (Agent Profiles' New profile…, AO-6b3)
  // runs its effect before this panel's, so read there it would be a node of
  // this dialog. It is given back on close only while it is still in the page.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(() => {
    dialogRef.current?.focus();
    return () => {
      if (opener?.isConnected === true) opener.focus();
    };
  }, [opener]);

  useEffect(() => {
    // Finish setting up's sheet sits over this dialog and keeps the keys while
    // it is open: its Escape closes it alone, and its Tab stays in it.
    if (setupSheet) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, setupSheet]);

  const runHistory = useCallback(
    async (direction: "undo" | "redo"): Promise<void> => {
      if (historyBusy) return;
      setHistoryBusy(true);
      setHistoryNote(null);
      try {
        const result = (await client.request(
          `storage.settings.${direction}`,
          {},
        )) as SettingsUndoResult;
        if (result.applied) {
          setUndoAvailable(true);
          setRedoAvailable(true);
          setHistoryNote(direction === "undo" ? "Last synced change undone" : "Change restored");
        } else {
          if (direction === "undo") setUndoAvailable(false);
          else setRedoAvailable(false);
          setHistoryNote(historyReason(direction, result.reason));
        }
      } catch (caught) {
        setHistoryNote(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setHistoryBusy(false);
      }
    },
    [client, historyBusy],
  );

  useEffect(() => {
    const onHistoryKey = (event: KeyboardEvent): void => {
      if (
        (event.key !== "z" && event.key !== "Z") ||
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      void runHistory(event.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", onHistoryKey, true);
    return () => window.removeEventListener("keydown", onHistoryKey, true);
  }, [runHistory]);

  const markSettingsChanged = useCallback((undoable: boolean): void => {
    if (!undoable) return;
    setUndoAvailable(true);
    setRedoAvailable(false);
    setHistoryNote("Synced change saved");
  }, []);

  const applyZoom = (): void => {
    writeRuntimeResource(engine.world, CameraLimits, { minZoom, maxZoom });
  };

  const applySnap = (enabled: boolean, thresholdPx: number): void => {
    setSnapEnabled(enabled);
    setSnapThreshold(thresholdPx);
    writeRuntimeResource(engine.world, SnapConfig, { enabled, thresholdPx });
  };

  const spawnStressWidgets = (count: number): void => {
    if (stressWidgetType === undefined || engine.docs.current() === undefined) return;
    const columns = Math.ceil(Math.sqrt(count));
    for (let index = 0; index < count; index++) {
      const column = index % columns;
      const row = Math.floor(index / columns);
      // WO mend C (2026-11-30): through the host's one maker (field/desk/homes/host-make.ts)
      makeHere(engine, stressWidgetType, {
        x: column * 270 + Math.random() * 20 - 10,
        y: row * 200 + Math.random() * 20 - 10,
      });
    }
    engine.ops.zoomToFit();
  };

  let pageContent: ReactElement;
  if (activePage === "account") {
    pageContent = <AccountSection onSettingsChanged={markSettingsChanged} />;
  } else if (activePage === "general") {
    pageContent = (
      <div className="space-y-4">
        <DesktopSection
          platform={platform}
          desktopState={desktopState}
          onSettingsChanged={markSettingsChanged}
        />
        {/* BP-S6 (2026-11-27; BP-D21 A): the Browser's data is its plugin's own, on its page in Plugins…, and
            BP-D4's Browsing data card left this page with BP-1c's state */}
        <SettingsSection
          title="Settings history"
          description="User preferences are stored in the synced Loro settings document."
        >
          <SettingsRow
            title="Synced preference history"
            description="Undo and redo restore your own user-scope preference edits without rolling back remote changes. Device settings, secrets, plugin grants, and live canvas tuning are excluded."
            divider={false}
          >
            <SettingsPill>Loro-backed</SettingsPill>
          </SettingsRow>
        </SettingsSection>
      </div>
    );
  } else if (activePage === "appearance") {
    // One Frame FC-D5: the SAME setting as the Me menu's Theme.
    pageContent = <AppearanceSection />;
  } else if (activePage === "sound") {
    // SD-2 (DESIGN.md §8 "Settings → Sound"): Play sounds, the family, Quiet
    pageContent = <SoundSection />;
  } else if (activePage === "canvas") {
    pageContent = (
      <div className="space-y-4">
        {/* Item 583 (DESIGN.md §8 "Settings → Canvas"): the desk's light, above Navigation and Objects */}
        <LightSection />
        <SettingsSection
          title="Navigation"
          description="Set the camera range and quickly reframe the current canvas."
        >
          <SettingsRow
            title="Zoom range"
            description="The camera will not zoom beyond these world-scale limits."
          >
            <div className="flex items-center gap-3">
              <NumberField
                label="Minimum"
                value={minZoom}
                step={0.01}
                width="w-20"
                onChange={setMinZoom}
                onBlur={applyZoom}
              />
              <NumberField
                label="Maximum"
                value={maxZoom}
                step={0.1}
                width="w-20"
                onChange={setMaxZoom}
                onBlur={applyZoom}
              />
            </div>
          </SettingsRow>
          <SettingsRow
            title="Current view"
            description="Frame every object, or return from the current nested layer."
            divider={false}
          >
            <div className="flex items-center gap-2">
              <button type="button" className={buttonCls} onClick={() => engine.ops.zoomToFit()}>
                Zoom to fit
              </button>
              <button
                type="button"
                className={buttonCls}
                disabled={engine.nav.depth() === 0}
                onClick={() => engine.ops.exitContainer()}
              >
                Exit layer
              </button>
            </div>
          </SettingsRow>
        </SettingsSection>

        <SettingsSection title="Objects" description="How objects line up on this desk.">
          <SettingsRow
            title="Snap objects"
            description="Show alignment guides and settle nearby object edges into place."
          >
            <SettingsSwitch
              label="Snap objects"
              checked={snapEnabled}
              onChange={(enabled) => applySnap(enabled, snapThreshold)}
            />
          </SettingsRow>
          <SettingsRow
            title="Snap range"
            description="Distance in screen pixels at which guides engage."
            divider={false}
          >
            <SliderControl
              label="Snap range"
              value={snapThreshold}
              min={1}
              max={20}
              step={1}
              disabled={!snapEnabled}
              display={`${snapThreshold}px`}
              onChange={(value) => applySnap(snapEnabled, value)}
            />
          </SettingsRow>
        </SettingsSection>
      </div>
    );
  } else if (activePage === "agents") {
    pageContent = (
      <AgentsSection
        platform={platform}
        rootRequest={pageRequest}
        onSubpage={setAgentsSubpage}
        openRequest={agentOpenRequest}
        profiles={profileSets}
        onOpenSignIn={(set, provider) => openProfiles({ kind: "agent", set, provider })}
      />
    );
  } else if (activePage === "profiles") {
    pageContent = (
      <ProfilesSection
        platform={platform}
        feed={profileSets}
        route={profilesRoute}
        onRoute={openProfiles}
        onLeave={() => selectPage("agents")}
        onSubpage={setProfilesSubpage}
        onOpenApp={openAgentApp}
      />
    );
  } else if (activePage === "storage") {
    pageContent = (
      <StorageSettings
        key={pageRequest}
        onSubpage={setStorageSubpage}
        profiles={profileSets}
        linked={link.status === "live" && linked}
      />
    );
  } else if (activePage === "history") {
    // HR-V4 — its Sparks row's Sparks settings opens the sparks' own page
    pageContent = <HistorySettings onOpenSparks={() => selectPage("sparks")} />;
  } else if (activePage === "sparks") {
    // HR-V4 (HR-D17) — the sparks' own page: their conversations, and the one clear that reaches them
    pageContent = <SparksSettings />;
  } else if (activePage === "plugins") {
    // N18: Plugins… holds every switch, so this page lists no plugin and sends nothing
    pageContent = <PluginsSection />;
  } else if (activePage === "devices") {
    pageContent = (
      <DevicesSection
        onSettingsChanged={markSettingsChanged}
        connectPending={connectPending}
        onConnectTaken={onConnectTaken}
      />
    );
  } else if (activePage === "terminal") {
    // GT-7: one page over two owners — this window's look and this Mac's
    // config.ghostty — each section saying which it is (GT-D18).
    pageContent = <TerminalSettings rootRequest={pageRequest} onSubpage={setTerminalSubpage} />;
  } else if (activePage === "updates") {
    // AU-3 (AU-D8 A) — the updater's own page: two controllers apart, so the updater's half
    // works with fieldd broken and the devices' half waits on fieldd alone; "alone" is said
    // only once the link is known
    pageContent = (
      <div className="space-y-4">
        <UpdatesSection
          desktopState={desktopState}
          onOpenDiagnostics={() => selectPage("diagnostics")}
          // AU-6 (LC-7) — the Me row's What's new opens the page at the release's notes; a press on the rail (any
          // `selectPage`) moves past the opening, so a return to the page opens at its top
          atNotes={updatesAtNotes && pageRequest === 0}
        />
        <UpdatesDevicesSection
          current={desktopState?.update?.currentVersion}
          linked={link.status === "live" ? linked : undefined}
        />
      </div>
    );
  } else if (activePage === "diagnostics") {
    pageContent = (
      <div className="space-y-4">
        <SystemSection />
        {/* VT-2b (VT-D2) — the vitals recorder's switch */}
        <VitalsRecorderSection onSettingsChanged={markSettingsChanged} />
        {/* WP12d (L3c-ii, §13 C4) — the updater's doctor lines, the same a support bundle carries */}
        <UpdatesDoctorSection />
        {/* MK-5 (MK-D10, MK-E12) — each plugin's runtime, moved from Settings → Plugins */}
        <PluginsDiagnosticsSection />
        <SettingsSection
          title="Diagnostics viewer"
          description="Inspect logs, crashes, debug leases, and support bundle contents."
        >
          <Suspense fallback={<div className={labelCls}>Loading diagnostics…</div>}>
            {/* LP-7 — Report a problem's link carries the version Settings → Updates says */}
            <LazyDiagnosticsSection appVersion={desktopState?.update?.currentVersion} />
          </Suspense>
        </SettingsSection>
      </div>
    );
  } else {
    const breakpoints = [
      ["Micro", breakpointMicro, setBreakpointMicro],
      ["Compact", breakpointCompact, setBreakpointCompact],
      ["Normal", breakpointNormal, setBreakpointNormal],
      ["Expanded", breakpointExpanded, setBreakpointExpanded],
    ] as const;
    pageContent = (
      <div className="space-y-4">
        <SettingsSection
          title="Breakpoint preview"
          description="Preview-only thresholds for future card level-of-detail tuning. The current renderer uses reviewed constants, so these values are local to this panel."
        >
          <SettingsRow
            title="Screen-pixel thresholds"
            description="Use these fields to compare prospective micro, compact, normal, and expanded breakpoints."
            divider={false}
          >
            <div className="grid grid-cols-2 gap-3">
              {breakpoints.map(([label, value, setter]) => (
                <NumberField
                  key={label}
                  label={label}
                  value={value}
                  width="w-20"
                  onChange={setter}
                />
              ))}
            </div>
          </SettingsRow>
        </SettingsSection>
        {import.meta.env.DEV && devtools !== undefined && (
          // FC-D12: devtools left the corner (F12, "in every build") for a
          // section here, in development builds only.
          <SettingsSection
            title="Developer"
            description="Tools for working on VibeField itself. Development builds only."
          >
            {/* DK-3 (ruling 2): the desk's own numbers — no panel of ICE's */}
            <DeskReadout />
            <SettingsRow
              title="ICE devtools"
              description="The canvas engine's inspector — the world, the systems, the documents — docked over the canvas."
              divider={false}
            >
              <SettingsSwitch
                label="ICE devtools"
                checked={devtools.open}
                onChange={() => devtools.onToggle()}
              />
            </SettingsRow>
          </SettingsSection>
        )}
        <SettingsSection
          title="Canvas stress test"
          description="Spawn a grid of test widgets in the current document, then zoom to fit."
        >
          <SettingsRow
            title="Add test widgets"
            description={
              stressWidgetType === undefined
                ? "No stress-test widget type is registered in this build."
                : "This changes the current document and may take a moment at higher counts."
            }
            divider={false}
          >
            <div className="flex items-center gap-2">
              {[50, 200, 500].map((count) => (
                <button
                  key={count}
                  type="button"
                  className={buttonCls}
                  disabled={stressWidgetType === undefined}
                  onClick={() => spawnStressWidgets(count)}
                >
                  +{count}
                </button>
              ))}
            </div>
          </SettingsRow>
        </SettingsSection>
      </div>
    );
  }

  return (
    <div
      className="vf-settings-backdrop fixed inset-0 z-[65] flex items-center justify-center p-4 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <SettingsDialog
        dialogRef={dialogRef}
        activePage={activePage}
        onSelectPage={selectPage}
        onClose={onClose}
        onUndo={() => void runHistory("undo")}
        onRedo={() => void runHistory("redo")}
        historyBusy={historyBusy}
        undoAvailable={undoAvailable}
        redoAvailable={redoAvailable}
        historyNote={historyNote}
        account={accountHead}
        finish={finishSetup}
        profiles={profilesNav}
        // AU-3 (AU-D2 A) — the Updates nav row's cyan mark while an install waits on you
        pageMarks={
          updateWaits(desktopState?.update)
            ? { updates: "an update is ready to install" }
            : undefined
        }
        head={activePage === "profiles" ? profilesHead : null}
        subpage={
          activePage === "agents"
            ? agentsSubpage
            : activePage === "profiles"
              ? profilesSubpage
              : activePage === "terminal"
                ? terminalSubpage
                : activePage === "storage"
                  ? storageSubpage
                  : null
        }
      >
        {pageContent}
      </SettingsDialog>
      {/* the sheet opens from the head, so the person it draws is the head's */}
      {setupSheet && account.me !== null && (
        <SetupSheet
          me={{ face: account.me.face, seed: account.me.userId }}
          steps={finishRows.map((row) => row.step)}
          onClose={closeSetupSheet}
        />
      )}
    </div>
  );
}
