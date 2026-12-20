import type { ThemePreference } from "@vibefield/contracts";
import { SegmentedControl as UiSegmentedControl, UnavailableState } from "@vibefield/design-kit";
import { type CSSProperties, type ReactElement, useState } from "react";
import {
  LiveAppsPreview,
  type LiveAppsPreviewState,
  MADE_APPS_PREVIEW_STATES,
  MadeAppsPreview,
  type MadeAppsPreviewState,
  SESSION_STACK_PREVIEW_STATES,
  SessionStackPreview,
} from "../../frame/apps/design-system";
import { ShelfLiveIsland } from "../../frame/apps/ShelfIsland";
import {
  APP_WINDOW_PREVIEW_STATES,
  AppWindowPreview,
  type AppWindowPreviewState,
} from "../../frame/apps/window/design-system";
import { DEFAULT_DECK_APPEARANCE } from "../../godview/deck-appearance";
import { godviewTerminalGroundStyle } from "../../godview/deck-theme";
import { LoadingVeilView } from "../../hud/LoadingVeil";
import { AppearanceSectionView } from "../../panels/AppearanceSection";
import { ProfileMark } from "../../panels/agents/ProfilesView";
import { DeleteAllDataSheetView } from "../../panels/DeleteAllDataSheet";
import {
  DevicesSectionView,
  type DevicesSheet,
  type RemoveStep,
} from "../../panels/DevicesSection";
import { HistorySettingsView } from "../../panels/HistorySettings";
import { historySettingsOf } from "../../panels/history-settings-model";
import { historyKeptOf } from "../../panels/history-space";
import {
  SettingsDialog,
  type SettingsPage,
  type SettingsSubpage,
} from "../../panels/SettingsDialog";
import { buttonCls } from "../../panels/settings-ui";
import { UpdatesDevicesView } from "../../panels/UpdatesDevicesSection";
import { UpdatesDoctorView, UpdatesSectionView } from "../../panels/UpdatesSection";
import { updateWaits } from "../../panels/update-words";
import { finishSetupRows } from "../../setup/ledger";
import { AgentsSettingsPreview } from "../AgentsSettingsPreview";
import {
  FIXTURE_HISTORY_BULKS,
  FIXTURE_HISTORY_BULKS_NOW,
  FIXTURE_HISTORY_KEPT_STATUS,
  FIXTURE_HISTORY_LABELS,
  FIXTURE_ME,
  FIXTURE_OTHERS_WAITING,
  FIXTURE_SETUP_LEDGER,
  HISTORY_SETTINGS_FIXTURE_STATES,
  type HistorySettingsFixtureState,
  historyBulksFixture,
} from "../account-fixtures";
import { AGENTS_FIXTURE_STATES, type AgentsFixtureState } from "../agents-fixtures";
import { CommandPalettePreview } from "../CommandPalettePreview";
import { Section, Specimen } from "../catalog-ui";
import {
  DEVICES_FIXTURE_NOW,
  DEVICES_FIXTURE_STATES,
  type DevicesFixtureState,
  devicesFixture,
} from "../devices-settings-fixtures";
import { LightSettingsPreview } from "../LightSettingsPreview";
import { LIGHT_FIXTURE_STATES, type LightFixtureState } from "../light-settings-fixtures";
import { ProfilesSettingsPreview, profilesPreviewHead } from "../ProfilesSettingsPreview";
import {
  FIXTURE_PROFILE_SETS,
  PROFILES_FIXTURE_STATES,
  type ProfilesFixtureState,
} from "../profiles-fixtures";
import { SoundSettingsPreview } from "../SoundSettingsPreview";
import {
  SPARKS_SETTINGS_STATES,
  SparksSettingsPreview,
  type SparksSettingsState,
} from "../SparksSettingsPreview";
import {
  STORAGE_SETTINGS_STATES,
  StorageSettingsPreview,
  type StorageSettingsState,
} from "../StorageSettingsPreview";
import { TerminalSettingsPreview } from "../TerminalSettingsPreview";
import { TERMINAL_FIXTURE_STATES, type TerminalFixtureState } from "../terminal-settings-fixtures";
import {
  UPDATES_DEVICES_FIXTURE,
  UPDATES_DOCTOR_FIXTURE,
  UPDATES_EDGE_STATES,
  UPDATES_FIXTURE_NOW,
  UPDATES_HELD_STATES,
  UPDATES_PATH_STATES,
  type UpdatesFixtureState,
  updatesFixture,
} from "../updates-settings-fixtures";
import { VaultSheetsSpecimen } from "../VaultSheetsPreview";

export function SurfacesSection(): ReactElement {
  const [appearancePick, setAppearancePick] = useState<ThemePreference>("auto");
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("appearance");
  // A press on a nav item returns to that page's top (the Agents shelf).
  const [settingsVisit, setSettingsVisit] = useState(0);
  // HD-1 — Settings → History's Clear History… asked, in the specimen
  const [historyClearAsked, setHistoryClearAsked] = useState<string | null>(null);
  const [settingsSubpage, setSettingsSubpage] = useState<SettingsSubpage | null>(null);
  // AO-D10 — Finish setting up under the account, until Hide is pressed here.
  const [finishHidden, setFinishHidden] = useState(false);
  return (
    <Section
      id="surfaces"
      index="08"
      eyebrow="Panels & overlays"
      title="Large surfaces stay calm"
      description="Sheets use space, blur, and hairlines for hierarchy. They do not become a new visual language when the amount of information grows."
    >
      <Specimen title="Settings dialog" source="panels/SettingsPanel.tsx" bleed>
        <div className="vf-ds-settings-stage">
          <SettingsDialog
            className="vf-ds-settings-dialog"
            activePage={settingsPage}
            onSelectPage={(page) => {
              setSettingsPage(page);
              setSettingsVisit((visit) => visit + 1);
            }}
            onClose={() => undefined}
            onUndo={() => undefined}
            onRedo={() => undefined}
            historyBusy={false}
            undoAvailable={false}
            redoAvailable={false}
            account={{
              me: FIXTURE_ME,
              others: FIXTURE_OTHERS_WAITING,
              onSwitch: () => undefined,
            }}
            finish={
              finishHidden
                ? undefined
                : {
                    rows: finishSetupRows(FIXTURE_SETUP_LEDGER, {
                      linked: false,
                      historyToBringIn: true,
                    }),
                    onContinue: () => undefined,
                    onHide: () => setFinishHidden(true),
                  }
            }
            subpage={
              settingsPage === "agents" || settingsPage === "terminal" || settingsPage === "storage"
                ? settingsSubpage
                : null
            }
          >
            {settingsPage === "appearance" ? (
              // The shipping Appearance page (One Frame FC-D5), on fixture state.
              <AppearanceSectionView preference={appearancePick} onChange={setAppearancePick} />
            ) : settingsPage === "sound" ? (
              // SD-2 — Settings → Sound, the shipping view on a fixture model (Play sounds on).
              <SoundSettingsPreview key={settingsVisit} state="on" />
            ) : settingsPage === "canvas" ? (
              // Item 583 — Settings → Canvas's Light section, the shipping view on a fixture (every row at its rest).
              <LightSettingsPreview key={settingsVisit} state="rest" />
            ) : settingsPage === "agents" ? (
              <AgentsSettingsPreview
                key={settingsVisit}
                state="installed"
                onSubpage={setSettingsSubpage}
              />
            ) : settingsPage === "storage" ? (
              // Settings → Storage, the shipping page over a fixture reading (DESIGN.md §8)
              <StorageSettingsPreview
                key={settingsVisit}
                state="every day"
                onSubpage={setSettingsSubpage}
              />
            ) : settingsPage === "history" ? (
              // HR-V4 — Settings → History, the shipping view over a fixture reading of `index.bulks` (SEAMS S16 item
              // 1's example) and of what History keeps; each Clear… asks, as it does in the product
              <HistorySettingsView
                model={historySettingsOf(
                  FIXTURE_HISTORY_BULKS,
                  FIXTURE_HISTORY_LABELS,
                  FIXTURE_HISTORY_BULKS_NOW,
                )}
                kept={historyKeptOf(FIXTURE_HISTORY_KEPT_STATUS)}
                asking={historyClearAsked}
                busy={null}
                refusal={null}
                onLookAgain={() => undefined}
                onBringIn={() => undefined}
                onAsk={(ask) => setHistoryClearAsked(ask.bulk)}
                onConfirm={() => setHistoryClearAsked(null)}
                onCancel={() => setHistoryClearAsked(null)}
                onOpenSparks={() => {
                  setSettingsPage("sparks");
                  setSettingsVisit((visit) => visit + 1);
                }}
              />
            ) : settingsPage === "sparks" ? (
              // HR-V4 — Settings → Sparks, the shipping view over a fixture reading of the sparks' history
              <SparksSettingsPreview key={settingsVisit} state="kept" />
            ) : settingsPage === "terminal" ? (
              <TerminalSettingsPreview
                key={settingsVisit}
                state="everyday"
                onSubpage={setSettingsSubpage}
              />
            ) : (
              <UnavailableState
                compact
                title={`${settingsPage[0]?.toUpperCase()}${settingsPage.slice(1)} is runtime-backed`}
                description="The production frame is exact; this page's data stays with its runtime controller."
              />
            )}
          </SettingsDialog>
        </div>
      </Specimen>

      <Specimen
        title="The vault's sheets — Move your vault and Export your data, at each step"
        source="panels/vault-sheets/VaultSheets.tsx"
        bleed
      >
        <VaultSheetsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → Canvas — Light, in each state a person meets it in"
        source="panels/canvas/LightSettings.tsx"
        bleed
      >
        <LightSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → Storage — Delete all data: the question, the system's check waited on, a refusal, and the deletion under way"
        source="panels/DeleteAllDataSheet.tsx"
      >
        <DeleteAllDataSpecimen />
      </Specimen>

      <Specimen title="Agents settings" source="panels/agents/AgentsSection.tsx" bleed>
        <AgentsSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → History — each kind listed, measured and cleared on its own; a kind being cleared keeps its question at Clearing… until it settles (HR-V4)"
        source="panels/HistorySettings.tsx"
        bleed
      >
        <HistorySettingsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → Storage — the total and one bar, three parts, Free up space; each part's own page with its treemap"
        source="panels/StorageSettings.tsx"
        bleed
      >
        <StorageSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → Sparks — every spark's conversations, the ones you deleted, and the one clear that reaches them (HR-V4)"
        source="panels/SparksSettings.tsx"
        bleed
      >
        <SparksSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Devices — Settings › Devices: the account's reach (TS-3a)"
        source="panels/DevicesSection.tsx"
        bleed
      >
        <DevicesSettingsSpecimen />
      </Specimen>

      <Specimen title="Agent profiles" source="panels/agents/ProfilesSection.tsx" bleed>
        <ProfilesSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Terminal settings — this window's look, this Mac's config.ghostty"
        source="panels/terminal/TerminalSettings.tsx"
        bleed
      >
        <TerminalSettingsSpecimen />
      </Specimen>

      <Specimen
        title="Settings → Updates — on the path, and Your devices"
        source="panels/UpdatesSection.tsx"
        bleed
      >
        <UpdatesSettingsSpecimen states={UPDATES_PATH_STATES} label="Updates page state" />
      </Specimen>

      <Specimen
        title="Settings → Updates — at the edges: your choices, and an install that didn't take"
        source="panels/UpdatesSection.tsx"
        bleed
      >
        <UpdatesSettingsSpecimen states={UPDATES_EDGE_STATES} label="Updates page edge state" />
      </Specimen>

      <Specimen
        title="Settings → Updates — held, honest, and absent"
        source="panels/UpdatesSection.tsx"
        bleed
      >
        <UpdatesSettingsSpecimen states={UPDATES_HELD_STATES} label="Updates page held state" />
      </Specimen>

      <Specimen title="Updater — Settings › Diagnostics" source="panels/UpdatesSection.tsx" bleed>
        <UpdatesDoctorSpecimen />
      </Specimen>

      <div className="vf-ds-grid vf-ds-grid-2">
        <Specimen title="Command palette" source="hud/CommandPalette.tsx" darkStage>
          <div className="vf-ds-palette-stage">
            <CommandPalettePreview />
          </div>
        </Specimen>
        <Specimen
          title="Live — the Hub at the Apps shelf's width"
          source="frame/apps/LiveApps.tsx · DESIGN.md §8, §9"
          darkStage
        >
          <ArtifactsSpecimen />
        </Specimen>
      </div>

      <Specimen
        title="A session's stack — what it made, a pile in the pane's bottom-left corner"
        source="frame/apps/SessionStack.tsx · DESIGN.md §8, §9"
        darkStage
      >
        <SessionStackSpecimen />
      </Specimen>

      <Specimen
        title="The Apps shelf's islands — Favorites, Recent, each project, at the sheet's width"
        source="frame/apps/MadeApps.tsx · ShelfIsland.tsx · DESIGN.md §8, §2.9, §9"
        darkStage
      >
        <MadeAppsSpecimen />
      </Specimen>

      <Specimen
        title="The app's window on the Mac — its strip, card, ⋯ and faces, over a plain page"
        source="frame/apps/window/AppWindow.tsx · DESIGN.md §8, §9 The app's window"
        darkStage
      >
        <AppWindowSpecimen />
      </Specimen>

      <div className="vf-ds-grid vf-ds-grid-3">
        <Specimen title="Loading veil" source="hud/LoadingVeil.tsx">
          <div className="vf-ds-veil-stage">
            <LoadingVeilView view={{ progress: 0.38 }} shown details />
          </div>
        </Specimen>
        <Specimen title="Confirmation" source="destructive flows">
          <div className="vf-ds-confirm-specimen">
            <strong>Remove Notes?</strong>
            <span>Canvas cards it made are kept.</span>
            <div>
              <button type="button" className={`${buttonCls} text-[var(--vf-red)]`}>
                Remove data too
              </button>
              <button type="button" className={buttonCls}>
                Cancel
              </button>
            </div>
          </div>
        </Specimen>
        <Specimen title="Performance diagnostics" source="@vibecook/ice/devtools">
          <PerformanceDiagnosticsSpecimen />
        </Specimen>
      </div>
    </Section>
  );
}

/** Every production state of the Agents section in the shipping dialog; the
 * rows open their agent's page, and the header's back button returns. */
function AgentsSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<AgentsFixtureState>("installed");
  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-agents-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={AGENTS_FIXTURE_STATES}
          value={state}
          onChange={setState}
          label="Agents settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="agents"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={subpage}
      >
        <AgentsSettingsPreview key={state} state={state} onSubpage={setSubpage} />
      </SettingsDialog>
    </div>
  );
}

/** HR-V4 — Settings → History in the shipping dialog, one state at a time: the shipping view over the shipping model of
 * a fixture `index.bulks` (`account-fixtures.ts`). In the clearing state the kind's own Clear… is gone and the
 * question it asked stands under its row, its pill running, as the controller holds it while the clear finishes. */
function HistorySettingsSpecimen(): ReactElement {
  const [state, setState] = useState<HistorySettingsFixtureState>("kept");
  const [asked, setAsked] = useState<string | null>(null);
  const model = historySettingsOf(
    historyBulksFixture(state),
    FIXTURE_HISTORY_LABELS,
    FIXTURE_HISTORY_BULKS_NOW,
  );
  // the question a clear answered `clearing` keeps standing: the one This Mac's first kind asked while it was kept
  const kept = historySettingsOf(
    FIXTURE_HISTORY_BULKS,
    FIXTURE_HISTORY_LABELS,
    FIXTURE_HISTORY_BULKS_NOW,
  );
  const firstAct = kept.thisMac.kind === "agents" ? kept.thisMac.blocks[0]?.kinds[0]?.act : null;
  const held = state === "clearing" && firstAct?.kind === "clear" ? firstAct.ask : null;
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-history-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={HISTORY_SETTINGS_FIXTURE_STATES}
          value={state}
          onChange={(next) => {
            setState(next);
            setAsked(null);
          }}
          label="History settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="history"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
      >
        <HistorySettingsView
          model={model}
          kept={historyKeptOf(FIXTURE_HISTORY_KEPT_STATUS)}
          asking={held?.bulk ?? asked}
          busy={held?.bulk ?? null}
          held={held}
          refusal={null}
          onLookAgain={() => undefined}
          onBringIn={() => undefined}
          onAsk={(ask) => setAsked(ask.bulk)}
          onConfirm={() => setAsked(null)}
          onCancel={() => setAsked(null)}
          onOpenSparks={() => undefined}
        />
      </SettingsDialog>
    </div>
  );
}

/** HR-V4 — Settings → Sparks in the shipping dialog, one state at a time (`SparksSettingsPreview`). */
function SparksSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<SparksSettingsState>("kept");
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-sparks-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={SPARKS_SETTINGS_STATES}
          value={state}
          onChange={setState}
          label="Sparks settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="sparks"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
      >
        <SparksSettingsPreview key={state} state={state} />
      </SettingsDialog>
    </div>
  );
}

/** Settings → Storage in the shipping dialog (DESIGN.md §8, 2026-12-19): the page and its parts' pages are
 * `StoragePageView` and `StoragePartPageView` over the fixture adapter, never a replica. */
function StorageSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<StorageSettingsState>("every day");
  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-storage-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={STORAGE_SETTINGS_STATES}
          value={state}
          onChange={setState}
          label="Storage settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="storage"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={subpage}
      >
        <StorageSettingsPreview key={state} state={state} onSubpage={setSubpage} />
      </SettingsDialog>
    </div>
  );
}

/** Settings → Devices in the shipping dialog (TS-3a): the page is
 * `DevicesSectionView` over the fixture adapter, never a replica. */
function DevicesSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<DevicesFixtureState>("connected");
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-devices-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={DEVICES_FIXTURE_STATES}
          value={state}
          onChange={setState}
          label="Devices settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="devices"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
      >
        <DevicesSpecimenPage key={state} state={state} />
      </SettingsDialog>
    </div>
  );
}

function DevicesSpecimenPage({ state }: { state: DevicesFixtureState }): ReactElement {
  const fixture = devicesFixture(state);
  // the sheets open and close in place, as they do on the shipping page
  const [sheet, setSheet] = useState<DevicesSheet>(fixture.sheet);
  // ...and so does the switch for asking again (TS-4)
  const [connectAsks, setConnectAsks] = useState(fixture.connectAsks ?? true);
  // ...and Remove for a phone (item 406): the confirm in place, and the line once it is done
  const [remove, setRemove] = useState<RemoveStep>(fixture.remove ?? { kind: "idle" });
  const noop = (): void => undefined;
  return (
    <DevicesSectionView
      face={fixture.face}
      step={{ kind: "idle" }}
      disconnect={{ kind: "idle" }}
      sheet={sheet}
      devices={fixture.devices}
      platform="darwin"
      now={DEVICES_FIXTURE_NOW}
      onBegin={noop}
      onCancel={noop}
      onRenew={noop}
      onOpenAgain={noop}
      onCopyLink={async () => true}
      onCopyText={async () => true}
      onStartOver={noop}
      onSheet={setSheet}
      onDisconnect={noop}
      onSendLogs={noop}
      signOutMissed={fixture.signOutMissed ?? null}
      onRename={async () => null}
      onNewUser={noop}
      connectAsks={connectAsks}
      onConnectAsks={setConnectAsks}
      remove={remove}
      onRemoveAsk={(deviceId) =>
        setRemove(deviceId === null ? { kind: "idle" } : { kind: "asking", deviceId })
      }
      onRemove={(device) => setRemove({ kind: "removed", deviceId: device.id, name: device.name })}
    />
  );
}

/** Settings → Terminal in the shipping dialog, in every production state
 * (GT-7): the page is `TerminalSettingsView` over fixtures, never a replica. */
function TerminalSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<TerminalFixtureState>("everyday");
  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-terminal-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={TERMINAL_FIXTURE_STATES}
          value={state}
          onChange={setState}
          label="Terminal settings state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="terminal"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={subpage}
      >
        <TerminalSettingsPreview key={state} state={state} onSubpage={setSubpage} />
      </SettingsDialog>
    </div>
  );
}

/** Settings → Updates in the shipping dialog (WP12d L3c-ii, §13 C5; AU-3): `UpdatesSectionView` over the projections
 * and answers main gives, every production state, never a replica; the Updates nav row wears its mark while an install
 * waits, and Your devices stands under the page over the fixture roster. */
/** Item 583 — Settings → Canvas's Light section over each of its fixtures: at rest, a plant chosen, open light, under
 * the Moon, under Reduce motion, and while the preferences cannot be written. */
function LightSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<LightFixtureState>("rest");
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-light-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={LIGHT_FIXTURE_STATES}
          value={state}
          onChange={setState}
          label="Light section state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="canvas"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
      >
        <div className="space-y-4">
          <LightSettingsPreview key={state} state={state} />
        </div>
      </SettingsDialog>
    </div>
  );
}

function UpdatesSettingsSpecimen({
  states,
  label,
}: {
  states: readonly UpdatesFixtureState[];
  label: string;
}): ReactElement {
  const [state, setState] = useState<UpdatesFixtureState>(states[0] ?? "current");
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-updates-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl options={states} value={state} onChange={setState} label={label} />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="updates"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
        pageMarks={
          updateWaits(updatesFixture(state).view)
            ? { updates: "an update is ready to install" }
            : undefined
        }
      >
        <div className="space-y-4">
          <UpdatesSectionView key={state} now={UPDATES_FIXTURE_NOW} {...updatesFixture(state)} />
          <UpdatesDevicesView state={UPDATES_DEVICES_FIXTURE} />
        </div>
      </SettingsDialog>
    </div>
  );
}

/** Settings › Diagnostics' updater block over the doctor's lines main writes (C4). */
function UpdatesDoctorSpecimen(): ReactElement {
  return (
    <div className="vf-ds-settings-stage" data-updates-doctor-catalog="">
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="diagnostics"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        subpage={null}
      >
        <UpdatesDoctorView state={UPDATES_DOCTOR_FIXTURE} />
      </SettingsDialog>
    </div>
  );
}

/** Every production state of Agent Profiles in the shipping dialog, the
 * sidebar's "Agent Profiles" group listing the fixture's places. */
function ProfilesSettingsSpecimen(): ReactElement {
  const [state, setState] = useState<ProfilesFixtureState>("profile");
  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  const { head, current } = profilesPreviewHead(state);
  return (
    <div className="vf-ds-settings-stage vf-ds-agents-stage" data-profiles-settings-catalog="">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={PROFILES_FIXTURE_STATES}
          value={state}
          onChange={setState}
          label="Agent profiles state"
        />
      </div>
      <SettingsDialog
        className="vf-ds-settings-dialog"
        activePage="profiles"
        onSelectPage={() => undefined}
        onClose={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        historyBusy={false}
        undoAvailable={false}
        redoAvailable={false}
        account={{ me: FIXTURE_ME, others: FIXTURE_OTHERS_WAITING, onSwitch: () => undefined }}
        profiles={{
          items: FIXTURE_PROFILE_SETS.map((set) => ({
            id: set.id,
            label: set.label,
            mark: <ProfileMark set={set} size={18} />,
          })),
          current,
          onSelect: () => undefined,
          onNew: () => undefined,
        }}
        head={head}
        subpage={subpage}
      >
        <ProfilesSettingsPreview key={state} state={state} onSubpage={setSubpage} />
      </SettingsDialog>
    </div>
  );
}

/** The Artifact Hub in every production state, on Live's own island (the shipping
 * `ShelfLiveIsland`, A3) at the width the Apps sheet gives its shelf (HN-8, PL-D3) —
 * the stage is 512 inside, the sheet's 544 less its 16 at each side, and the island
 * a container, where the Hub answers with its tile form. The head's plates show the
 * shelf itself, in the sheet. */
function ArtifactsSpecimen(): ReactElement {
  const [state, setState] = useState<LiveAppsPreviewState>("empty");
  const options = ["empty", "populated", "loading", "unavailable"] as const;
  return (
    <div className="vf-ds-shelf-plate">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={options}
          value={state}
          onChange={setState}
          label="Artifact panel state"
        />
      </div>
      <div className="vf-ds-shelf-stage">
        <ShelfLiveIsland>
          <LiveAppsPreview state={state} />
        </ShelfLiveIsland>
      </div>
    </div>
  );
}

/** IN-2 (2026-12-03) — the app's window: the shipping `AppWindowView` over `frame/apps/window/design-system.tsx`'s
 * fixture frames, one per state; its presses go nowhere. */
function AppWindowSpecimen(): ReactElement {
  const [state, setState] = useState<AppWindowPreviewState>("strip");
  return (
    <div className="vf-ds-shelf-plate">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={APP_WINDOW_PREVIEW_STATES}
          value={state}
          onChange={setState}
          label="The app's window state"
        />
      </div>
      <AppWindowPreview state={state} />
    </div>
  );
}

/** The Apps shelf's islands (A3; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as
 * amended 2026-12-03) in every state its fixture adapter offers — many, few, none, night and the honest
 * states — on the same stage as the Hub's plate: the shipping `MadeApps` over
 * `frame/apps/design-system.tsx`'s client and fixture apps, never a copy. Its fieldd acts never
 * settle; its "Open in ‹host›" is the shipping link, to the fixture's hosted address. */
function MadeAppsSpecimen(): ReactElement {
  const [state, setState] = useState<MadeAppsPreviewState>("many");
  return (
    <div className="vf-ds-shelf-plate">
      <div className="vf-ds-production-statebar">
        <span>Production state</span>
        <UiSegmentedControl
          options={MADE_APPS_PREVIEW_STATES}
          value={state}
          onChange={setState}
          label="Apps shelf state"
        />
      </div>
      <div className="vf-ds-shelf-stage">
        <MadeAppsPreview state={state} />
      </div>
    </div>
  );
}

/** A session's stack (A6; DESIGN.md §8 "What a session made, in the pane's other corner"): the shipping
 * `SessionStackView` over fixture piles — one, three and many, folded, then many fanned — each at a pane's
 * bottom-left corner on a terminal's ground (the deck's own projection of its theme), never a copy. */
function SessionStackSpecimen(): ReactElement {
  const ground = godviewTerminalGroundStyle(DEFAULT_DECK_APPEARANCE, "dark") as CSSProperties;
  return (
    <div className="vf-ds-stack-plates">
      {SESSION_STACK_PREVIEW_STATES.map((state) => (
        <div key={state} className="vf-ds-stack-plate" data-state={state} style={ground}>
          <SessionStackPreview state={state} />
        </div>
      ))}
      <div className="vf-ds-stack-plate" data-state="many-fanned" style={ground}>
        <SessionStackPreview state="many" fanned />
      </div>
    </div>
  );
}

function PerformanceDiagnosticsSpecimen(): ReactElement {
  return (
    <div className="vf-ds-dev-specimen">
      <div className="vf-ds-perf-mini">
        <span>FPS</span>
        <strong>60</strong>
        <small>16.7 ms</small>
      </div>
      <p>
        Runtime frame forensics stay with ICE diagnostics; visual editing now lives in the canvas
        workbench.
      </p>
    </div>
  );
}

/** Delete all data's sheet, the shipping view on fixture sizes: every state a person meets it in. */
function DeleteAllDataSpecimen(): ReactElement {
  const fixture = {
    sizes: { prefs: 9_500_000_000, vault: 78_100_000_000, cache: 9_500_000_000 },
    exportBytes: 80_200_000_000,
    onCancel: () => undefined,
    onExport: () => undefined,
    onDelete: () => undefined,
    appsStay: false,
  };
  return (
    <div className="grid gap-6">
      <DeleteAllDataSheetView {...fixture} oldCopy={false} linked={false} stage={{ step: "ask" }} />
      <DeleteAllDataSheetView {...fixture} oldCopy linked appsStay stage={{ step: "confirm" }} />
      <DeleteAllDataSheetView
        {...fixture}
        sizes={{ ...fixture.sizes, cache: null }}
        exportBytes={null}
        oldCopy={false}
        linked={false}
        stage={{ step: "ask", refusal: "drive" }}
      />
      <DeleteAllDataSheetView
        {...fixture}
        oldCopy={false}
        linked={false}
        stage={{ step: "deleting", phase: "vault" }}
      />
      <DeleteAllDataSheetView
        {...fixture}
        oldCopy={false}
        linked={false}
        stage={{ step: "quit" }}
      />
    </div>
  );
}
