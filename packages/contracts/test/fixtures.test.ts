import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ZodTypeAny, z } from "zod";
import { AgentCatalogResult } from "../src/agent-catalog";
import {
  AgentContextParams,
  AgentContextResult,
  IndexSessionContextResponse,
} from "../src/agent-context";
import {
  AgentsExtensionsActResult,
  AgentsExtensionsAddResult,
  AgentsExtensionsAddSkillResult,
  AgentsExtensionsCatalogResult,
  AgentsExtensionsCheckResult,
  AgentsExtensionsListResult,
  AgentsExtensionsPlanResult,
  AgentsExtensionsPlanSkillResult,
  AgentsExtensionsPlanSourceResult,
  AgentsExtensionsSignInResult,
  AgentsExtensionsTerminalResult,
} from "../src/agent-extensions";
import {
  AgentDeskRow,
  AgentDeskTerminalRow,
  AgentFieldDelta,
  AgentFieldSlice,
  AgentFieldSnapshot,
  AgentInterruptParams,
  AgentInterruptResult,
  AgentLastRunForgetResult,
  AgentLastRunResult,
  AgentMeshFrame,
  AgentMeshOpen,
  AgentModelDeskRow,
  AgentModelMeshFrame,
  AgentModelMeshOpen,
  AgentPauseParams,
  AgentRecordedLanesParams,
  AgentRecordedLanesResult,
  AgentRemoteMeshFrame,
  AgentRemoteMeshOpen,
  AgentRemoteRow,
  AgentReportShownParams,
  AgentSubscribeParams,
  AgentSwitchModelParams,
  AgentSwitchModelResult,
  MonitorAgentRow,
} from "../src/agent-field";
import {
  AgentDistributionRecord,
  AgentPersona,
  AgentProfileDraftsFile,
  AgentsInstallsResult,
  AgentsProfileSetsDiscardResult,
  AgentsProfileSetsListResult,
  AgentsProfilesVerifyResult,
  AgentsReleasesResult,
  AgentsUpdateResult,
  IndexActivityParams,
  IndexActivityResponse,
  IndexActivityResult,
  IndexAppsCatalogDelta,
  IndexAppsCatalogOpen,
  IndexAppsCatalogSubscribeParams,
  IndexAppsParams,
  IndexAppsResult,
  IndexAppsSubscribeParams,
  IndexArtifactPageResponse,
  IndexArtifactsParams,
  IndexArtifactsResult,
  IndexCatalogApp,
  IndexCatalogDelta,
  IndexCatalogOpen,
  IndexCatalogProject,
  IndexCatalogSession,
  IndexCatalogSubscribeParams,
  IndexChangesSubscribeParams,
  IndexContributionResponse,
  IndexDayUsageResponse,
  IndexDiscoveriesResult,
  IndexDiscovery,
  IndexEnrollmentRecord,
  IndexHeatmapResponse,
  IndexOpenTicket,
  IndexOpenTicketParams,
  IndexProjectDayParams,
  IndexProjectDayResult,
  IndexProjectParams,
  IndexProjectResult,
  IndexProjectsResult,
  IndexRecentParams,
  IndexRecentResult,
  IndexSearchResponse,
  IndexSearchResult,
  IndexSessionParams,
  IndexSessionResponse,
  IndexSessionResult,
  IndexSessionSourcesResponse,
  IndexSessionSubscribeParams,
  IndexSessionsResult,
  IndexSessionTailDelta,
  IndexSessionTailOpen,
  IndexStatus,
  IndexThreadsParams,
  IndexThreadsResult,
  IndexTimelineEntryRow,
  IndexTimelineFrameRow,
  IndexTimelinePageResponse,
  IndexTimelineParams,
  IndexTimelineResult,
  IndexUsageResponse,
} from "../src/agent-index";
import {
  AgentListResult,
  AgentModelsParams,
  AgentModelsResult,
  AgentMonitorMirror,
  AgentProvidersResult,
  AgentResumeParams,
  AgentSessionRecord,
  AgentSessionSummary,
  AgentSpawnParams,
  AgentSpawnResult,
  AgentsProfilesLoginResult,
} from "../src/agent-session";
import { AgentSpendParams, AgentSpendResult, IndexSpendResponse } from "../src/agent-spend";
import { AgentAccountUsageBatch } from "../src/agent-usage";
import {
  AppApiError,
  AppDataManifest,
  AppDataPage,
  AppDataRemoved,
  AppInfo,
  AppLiveChange,
  AppLiveHello,
  AppLiveStatus,
  AppMe,
  AppRow,
} from "../src/app-data";
import {
  ShellAppsGoneParams,
  ShellAppsRetitledParams,
  ShellAppsToldResult,
  SystemShellAppsInstalledParams,
  SystemShellAppsInstalledResult,
} from "../src/app-install";
import { AppWindowAct, AppWindowFrame, ShellOpenAppWindowParams } from "../src/app-window";
import {
  ArtifactCatalogSlice,
  ArtifactMarkParams,
  ArtifactMarkResult,
  ArtifactOpenParams,
  ArtifactOpenResult,
  ArtifactPublishV2Params,
  ArtifactRevealParams,
  ArtifactRevealResult,
  ArtifactStatus,
  ArtifactView,
  LocalArtifactIntent,
  MadeAppIntentRow,
  MadeAppRegistry,
} from "../src/artifacts";
import {
  AgentInputQueueFile,
  ComposeAgentSendOutput,
  ComposeAgentSpawnOutput,
  ComposeAgentsAvailableOutput,
  ComposeAgentsListOutput,
  ComposeHistorySearchOutput,
  ComposeReadOutput,
  ComposeSparksCrewsFrame,
  ComposeSparksHatchParams,
  ComposeSparksListResult,
  ComposeSparksPinParams,
  ComposeSparksPinResult,
  ComposeSparksSayParams,
  ComposeSparksSayResult,
  NeedsAnswerParams,
  NeedsAnswerResult,
  NeedsItem,
  NeedsListResult,
  NeedsNotices,
  NeedsRecord,
  SparkKeptRecord,
  SparkRecord,
} from "../src/compose";
import { CustodyHandoff, CustodyMarksFrame } from "../src/custody";
import { ArtifactIconDealParams, ArtifactIconDealResult } from "../src/dealt-icon-door";
import { DealtIconDeal, ShellIconsDrawParams, ShellIconsDrawResult } from "../src/dealt-icons";
import {
  DeviceInfo,
  DeviceNameFile,
  DeviceRemoveParams,
  DeviceRemoveResult,
  DeviceRenameParams,
  DeviceSlice,
  KnownPhone,
  RefusedDevice,
} from "../src/devices";
import {
  AuditRecordV1,
  DiagnosticLeaseV1,
  DiagnosticLogDeltaV1,
  DiagnosticLogSnapshotV1,
  SupportBundleManifestV1,
} from "../src/diagnostics";
import {
  DocHoldersSlice,
  DocLibraryEntry,
  DocMeta,
  DocOpenResult,
  DocPictureRefusal,
  DocPicturesTicket,
  DocRegistryEntry,
  DocRenameParams,
  LaneErr,
  LaneHello,
  LaneHelloOk,
  LanePutMeta,
} from "../src/docs";
import { DriveHoldersSlice } from "../src/drive";
import { Hello, HelloAck, RpcRequest, RpcResponse, TerminalRouteSnapshot } from "../src/envelope";
import { ErrorData } from "../src/errors";
import {
  FlowApprovalRecord,
  FlowJournalHead,
  FlowJournalKnownLine,
  FlowProposalRecord,
  FlowProposeInput,
  FlowProposeOutput,
  FlowRead,
  FlowReadInput,
  FlowReadOutput,
  FlowRunInput,
  FlowRunRecord,
  FlowsListResult,
  FlowsRunParams,
  FlowsRunResult,
  FlowsScriptParams,
  FlowsScriptResult,
  FlowsStopResult,
  flowJournalLineOf,
} from "../src/flows";
import { ForwardEnvelope } from "../src/forwarding";
import {
  FreewayApproval,
  FreewayApproveResult,
  FreewayClose,
  FreewayDeclareParams,
  FreewayDeclareResult,
  FreewayHello,
  FreewayJoinsAckParams,
  FreewayJoinsAckResult,
  FreewayJoinsFrame,
  FreewayLinkMessage,
  FreewayOpen,
  FreewayOpened,
  FreewayOpenRefused,
  FreewayPeerHello,
  FreewayRefused,
  FreewayRevokeParams,
  FreewayRevokeResult,
  FreewayState,
  FreewayWelcome,
} from "../src/freeway";
import { ComposeSparksHistoryResult, IndexBulksResult } from "../src/history-bulks";
import {
  DeleteStoreResponse,
  IndexEnrollmentRecordV2,
  ReloadResponse,
  StoreSessionsResponse,
  StoresResponse,
} from "../src/index-stores";
import {
  BrowserProfiles,
  LiveSurfaceIosSimulatorBindingV1,
  LiveSurfaceRendererControlMessageV1,
  LiveSurfaceRuntimeSummaryV1,
  SimulatorsMadeRemoveResult,
  SimulatorsMadeStatus,
} from "../src/live-surfaces";
import { LoggingHealthV1, LogRecordV1 } from "../src/logging";
import { VibefieldAppManifest } from "../src/made-app-network";
import { NativeTickNotification, SystemTickNotification } from "../src/methods";
import {
  DesiredState,
  MeshEgressProxy,
  MeshEgressRouteAddParams,
  MeshEgressRouteBound,
  MeshEgressRouteRef,
  MeshEgressRouteTable,
  MeshLaneClosed,
  MeshLaneCloseRequest,
  MeshLaneOpenRequest,
  MeshLanePeerOpened,
  MeshNotUpDetails,
  MeshSelfIdentity,
  NativeBootstrap,
  NativeDetachParams,
  NativeDetachResult,
  NativeDoorClosed,
  NativeDoorCloseParams,
  NativeDoorCloseResult,
  NativeDoorInfoResult,
  NativeDoorOpen,
  NativeDoorRootsClearParams,
  NativeDoorRootsClearResult,
  NativeDoorRootsSetParams,
  NativeDoorRootsSetResult,
  NativeDoorSnapshot,
  NativeDoorSubscribeResult,
  NativeFileTransferDelta,
  NativeFileTransferPullParams,
  NativeFileTransferPullResult,
  NativeFileTransferRootsParams,
  NativeFileTransferRootsResult,
  NativeFileTransferSnapshot,
  NativeHealth,
  NativeLinkHealth,
  NativeMarksSetParams,
  NativeMarksSetResult,
  NativeMeshFunnelStatus,
  NativeMeshServeUpdateParams,
  NativeMeshServeUpdateResult,
  NativePrepareRestartParams,
  NativePrepareRestartResult,
  NativeShutdownParams,
  NativeShutdownResult,
  NativeTerminalStartedForSetParams,
  NativeTerminalStartedForSetResult,
  ObservedState,
  PeerInfo,
  PingAck,
  ServeConfig,
  ServeEntry,
  ServeRoute,
  StoreSnapshot,
  SystemHealthV1,
  SystemNativeRestartParams,
  SystemNativeRestartResult,
  SystemShellPageProxyResult,
  TerminalRoutesStreamPayload,
} from "../src/mgmt";
import {
  AtWorkHereFacet,
  IntentListValue,
  ObjectGrantsFile,
  ObjectIntent,
  ObjectIntentAnswer,
  ObjectRecord,
  ObjectsHomeSetParams,
  ObjectsHomeSnapshot,
  ObjectsPresenceSnapshot,
} from "../src/objects";
import {
  BundledPluginIndex,
  PluginsCatalog,
  PluginsInstallDiscardResult,
  PluginsInstallPrepareParams,
  RegistryIndex,
  RegistryIndexV2,
  RegistryProvenance,
} from "../src/plugin-distribution";
import {
  PluginRegistrySnapshot,
  PluginsInstallPrepareResult,
  PluginsInstallResult,
} from "../src/plugin-registry";
import {
  PluginManifestV1,
  SettingsRowDone,
  SettingsRowItems,
  SettingsRowRequest,
} from "../src/plugins";
import { IndexPriceBook, SystemShellUpdateChecksParams } from "../src/price-book";
import {
  ProjectChangesDelta,
  ProjectChangesOpen,
  ProjectFiguresDayParams,
  ProjectFiguresDayResult,
  ProjectFiguresParams,
  ProjectFiguresResult,
  ProjectGetParams,
  ProjectGetResult,
  ProjectIntentParams,
  ProjectIntentResult,
  ProjectListParams,
  ProjectListResult,
  ProjectRefusal,
  ProjectSessionsParams,
  ProjectSessionsResult,
  ProjectSubscribeParams,
  ProjectSummary,
} from "../src/project-doors";
import { PlaceFacts, PlaceRef } from "../src/project-places";
import {
  ArtifactVersionDropOlderParams,
  ArtifactVersionDropOlderResult,
  ArtifactVersionDropParams,
  ArtifactVersionDropResult,
  ArtifactVersionShowParams,
  ArtifactVersionsParams,
  ArtifactVersionsResult,
  PagePublishInput,
  PagePublishOutput,
  PageUpdateInput,
  PublishManifest,
  ShareBoard,
  ShareParams,
  ShareView,
} from "../src/publish";
import { SERVE_HEADER_LIMITS } from "../src/registries";
import { StagedReleaseIdentity } from "../src/release-identity";
import { RemoteEndpointSet } from "../src/remote-endpoints";
import {
  ScreenshotCaptureResult,
  ScreenshotHelperCommand,
  ScreenshotHelperEvent,
} from "../src/screenshot";
import { SessionMarksLine } from "../src/session-marks";
import {
  SetupAnswerParams,
  SetupLedger,
  SetupMomentParams,
  SetupTutorialParams,
} from "../src/setup";
import {
  AppPreferences,
  BrowserDataClearAnswer,
  BrowserDataClearRequest,
  BrowserProfileCreateParams,
  BrowserProfileDeleteParams,
  BrowserProfileRecolorParams,
  BrowserProfileRenameParams,
  BrowserProfileResult,
  BrowserProfilesDoneResult,
  BrowserProfilesLastUsedParams,
  BrowserProfilesListResult,
  CommunityStatement,
  FielddLinkUnavailable,
  ShellOpenMadeAppParams,
  ShellProviderOutcome,
  ShellSurfacesControlParams,
  ShellSurfacesControlResult,
  ShellWebContentsCaptureArtifactPreviewParams,
  ShellWebContentsCaptureArtifactPreviewResult,
} from "../src/shell";
import {
  DiagnosticsLastExitResult,
  ShellExitRecord,
  ShellLastExit,
  ShellRelaunchLog,
  SystemShellAttachResult,
  SystemShellLeaveParams,
} from "../src/shell-lease";
import {
  SparkTranscriptLine,
  SparkTranscriptOpen,
  SparkTranscriptOpenTicketParams,
  SparkTranscriptOpenTicketResult,
  SparkTranscriptServerFrame,
} from "../src/spark-transcript";
import { PluginStickersResult } from "../src/stickers";
import {
  StorageCacheClearResult,
  StorageCapacityResult,
  StorageDetailResult,
  StorageUsageResult,
} from "../src/storage-usage";
import {
  TerminalBindingsFile,
  TerminalCreateParams,
  TerminalListResult,
  TerminalReleaseParams,
  TerminalReleaseResult,
  TerminalReleasesFile,
  TerminalScheme,
  TerminalSchemeFile,
  TerminalSchemeSetResult,
} from "../src/terminal";
import {
  AttachControlLeg,
  AttachFramesLeg,
  AttachRefused,
  CellActivationStatus,
  CellTransportGrant,
  ClaimGeometry,
  ConnectionAccepted,
  ConnectionHello,
  ConnectionRefused,
  ControlLegAttached,
  DeclareDemand,
  FramesLegAttached,
  GeometryCommitted,
  GeometryState,
  InputRefused,
  PresentationEnvelopeHeader,
  PresentationStatus,
  ProductSessionRosterItem,
  ProtocolLimits,
  RequestScene,
  SceneApplied,
  SelectionTextRequest,
  SelectionTextResult,
  SendInput,
  SessionAttachGrant,
  SessionEvent,
  TaggedTpMessage,
  TerminalCreateOpenResult,
  TerminalOpenTicketResult,
  TerminalRenewAttachParams,
  TransferGeometry,
  TransportCredit,
} from "../src/terminal-pipeline";
import { TrustRoot } from "../src/trust-root";
import {
  ChannelHeads,
  ReleaseManifest,
  RestartScheduled,
  SystemShutdownCensusResult,
  SystemShutdownParams,
  SystemShutdownResult,
  UpdateCheckResult,
  UpdateClientStateFile,
  UpdateMoveResult,
  UpdatePolicy,
  UpdatePolicySource,
  UpdateView,
} from "../src/update-policy";
import { UserMeResult } from "../src/users";
import {
  NativeVitalsSnapshot,
  NativeVitalsWatchSetParams,
  VitalsDeltaV1,
  VitalsIncidentReportParams,
  VitalsIncidentV1,
  VitalsOwnReportParams,
  VitalsQueryResult,
  VitalsRosterSetParams,
  VitalsSnapshotV1,
} from "../src/vitals";
import {
  VitalsCaptureState,
  VitalsFrameCountReply,
  VitalsProfileCaptureResult,
} from "../src/vitals-captures";
import {
  WorkspaceCloseTicketParams,
  WorkspaceCloseTicketResult,
  WorkspaceFileActionParams,
  WorkspaceFileActionResult,
  WorkspaceGitFactsParams,
  WorkspaceGitFactsResult,
  WorkspaceGitOpen,
  WorkspaceGitOpened,
  WorkspaceGitPortTranscript,
  WorkspaceListParams,
  WorkspaceListResult,
  WorkspaceOpenTicketParams,
  WorkspaceOpenTicketResult,
  WorkspacePickFolderParams,
  WorkspacePickFolderResult,
  WorkspaceReadRefusalDetails,
  WorkspaceRootsDelta,
  WorkspaceRootsFile,
  WorkspaceRootsOpen,
  WorkspaceRootsParams,
  WorkspaceRootsResult,
  WorkspaceSearchParams,
  WorkspaceSearchResult,
  WorkspaceSubscribeParams,
  WorkspaceUnavailableDetails,
  WorkspaceWorktreeSizesParams,
  WorkspaceWorktreeSizesResult,
} from "../src/workspace";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

// filename prefix (before the first ".") → schema
const SCHEMA_BY_PREFIX: Record<string, ZodTypeAny> = {
  hello: Hello,
  "hello-ack": HelloAck,
  // WP12 L2b (build-wp12-updater.md §9 R2/R3) — the floor's restart intent and its self-stop (both generated for
  // field-native, parity-checked in fixture_parity.rs), and the product side of the consented stop (TS-only).
  "native-prepare-restart-params": NativePrepareRestartParams,
  "native-prepare-restart-result": NativePrepareRestartResult,
  "native-shutdown-params": NativeShutdownParams,
  "native-shutdown-result": NativeShutdownResult,
  "native-detach-params": NativeDetachParams,
  "native-detach-result": NativeDetachResult,
  "system-shutdown-params": SystemShutdownParams,
  // AL-7 — the shell lease (TS-only: fieldd and the shell)
  "system-shell-leave-params": SystemShellLeaveParams,
  "shell-exit-record": ShellExitRecord,
  "system-shell-attach-result": SystemShellAttachResult,
  // AT-D2 (a) (IN-3, 2026-12-04) — the shell's installed apps, a whole set per desktop (TS-only: fieldd and the shell)
  "system-shell-apps-installed-params": SystemShellAppsInstalledParams,
  "system-shell-apps-installed-result": SystemShellAppsInstalledResult,
  // 2026-12-22 — the published prices: the shell's word on the update switch, and rosetta's on the book in use
  "system-shell-update-checks-params": SystemShellUpdateChecksParams,
  "index-price-book": IndexPriceBook,
  // IN-3 (2026-12-04) — the two facts fieldd tells its shell about a thing this desktop installed, and main's answer
  "shell-apps-retitled-params": ShellAppsRetitledParams,
  "shell-apps-gone-params": ShellAppsGoneParams,
  "shell-apps-told-result": ShellAppsToldResult,
  // AL-11 — when fieldd relaunched the app (fieldd's alone, TS-only)
  "shell-relaunch-log": ShellRelaunchLog,
  // AL-12 — how a shell last left the pair, kept for Diagnostics' "Last exit" (TS-only: fieldd and the window)
  "shell-last-exit": ShellLastExit,
  "diagnostics-last-exit-result": DiagnosticsLastExitResult,
  "system-shutdown-result": SystemShutdownResult,
  // Item 192 (RV #6) — fieldd's own stop counted by fieldd: the census the shell reads before a fieldd-only update
  // (`system.shutdown.census`, TS-only). The consented runs ride `system-shutdown-params.fieldd-only-consented`.
  "system-shutdown-census-result": SystemShutdownCensusResult,
  "restart-scheduled": RestartScheduled,
  // WG-D1…D6 (draft/thinking-floor-wedge.md §7) — the wedge ladder. The floor's half is
  // generated for field-native and parity-checked in fixture_parity.rs: the pong, the tick (the
  // whole frame), the hello ack's pid (`hello-ack.pid`), a request's deadline
  // (`rpc-request.deadline`) and the floor's TIMEOUT for one past it
  // (`error-data.native-deadline-passed`). fieldd's half is TS-only: the native link's health,
  // one fixture per state plus the headless clause armed; the person's consented restart; and the
  // doors' UNAVAILABLE for an unresponsive floor (`error-data.native-unresponsive`), beside the
  // cell's (`error-data.terminal-unresponsive`). Their own rows: native-supervision.test.ts.
  "ping-ack": PingAck,
  "native-tick": NativeTickNotification,
  // VT-1 — the vitals census: the floor's snapshot (running, and `.unavailable`) and the watch list fieldd sets,
  // read in Rust too (fixture_parity.rs); then fieldd's door, TS-only: its snapshot (`.waiting` before the floor
  // answers), a delta (a sample with a roster change, and `.state` alone), a query's answer and the shell's roster.
  // Their own rows: vitals.test.ts.
  "native-vitals-snapshot": NativeVitalsSnapshot,
  "native-vitals-watch-set-params": NativeVitalsWatchSetParams,
  "vitals-snapshot": VitalsSnapshotV1,
  "vitals-delta": VitalsDeltaV1,
  "vitals-query-result": VitalsQueryResult,
  "vitals-own-report-params": VitalsOwnReportParams,
  "vitals-roster-set-params": VitalsRosterSetParams,
  // VT-5 — the armed captures (TS-only): the state the Vitals window hears (`.running`, `.saved` a frame count,
  // `.failed`), fieldd's profile answer and the desk window's frame count. Their own rows: vitals-captures.test.ts.
  "vitals-capture-state": VitalsCaptureState,
  "vitals-profile-capture-result": VitalsProfileCaptureResult,
  "vitals-frame-count-reply": VitalsFrameCountReply,
  // VT-4b — an incident whole (`.valid`, and `.pending`: the half minute after not yet recorded) and what Electron
  // main reports (`.valid`, a GPU process gone; `.unresponsive`). The delta's `.incidents` rides its prefix above.
  "vitals-incident": VitalsIncidentV1,
  "vitals-incident-report-params": VitalsIncidentReportParams,
  "native-link-health": NativeLinkHealth,
  "system-native-restart-params": SystemNativeRestartParams,
  "system-native-restart-result": SystemNativeRestartResult,
  // WP12 L3a (D5, D11) — a channel's committed policy source and the signed per-plane release manifest (TS-only).
  // AU-6: `release-manifest.notes-log` / `.notes-written` carry the signed notes (their own rows: update-view.test.ts).
  "update-policy-source": UpdatePolicySource,
  "release-manifest": ReleaseManifest,
  "rpc-request": RpcRequest,
  "rpc-response": RpcResponse,
  // SP-1 — the door's keepalive notification, whole (no id)
  "system-tick": SystemTickNotification,
  "error-data": ErrorData,
  "artifact-publish": ArtifactPublishV2Params,
  "artifact-intent": LocalArtifactIntent,
  "artifact-status": ArtifactStatus,
  "artifact-catalog": ArtifactCatalogSlice,
  "artifact-view": ArtifactView,
  // MA-1a — the acts on a made app: the phone's open and the window's (`.reveal`), the two answers
  // (`.serving`, `.starting`), a mark and its answer. The open's refusals ride the ErrorData prefix
  // (`error-data.apps-*`; their rows in made-apps.test.ts). The origin's private serve registry, the
  // keep-and-hide row slice 3h writes, and the capture's two new members (a made app's hosts, the
  // JPEG's digest).
  "artifact-open-params": ArtifactOpenParams,
  "artifact-open": ArtifactOpenResult,
  "artifact-mark-params": ArtifactMarkParams,
  "artifact-mark": ArtifactMarkResult,
  // FL-2a — the window opening a Live app: the row it names, and the answer once the shell has it.
  "artifact-reveal-params": ArtifactRevealParams,
  "artifact-reveal": ArtifactRevealResult,
  // PB-1 (publish.ts; TS-only) — a published app's versions, the version shown and dropped, and the manifest as
  // publish reads it. Their own rows: publish.test.ts.
  "artifact-versions-params": ArtifactVersionsParams,
  "artifact-versions": ArtifactVersionsResult,
  "artifact-version-show-params": ArtifactVersionShowParams,
  "artifact-version-drop-params": ArtifactVersionDropParams,
  "artifact-version-drop": ArtifactVersionDropResult,
  // 2026-12-19 — Settings → Storage's act on one app's old versions, and how many went
  "artifact-version-drop-older-params": ArtifactVersionDropOlderParams,
  "artifact-version-drop-older": ArtifactVersionDropOlderResult,
  "publish-manifest": PublishManifest,
  // PB-2 (publish.ts; TS-only) — Share: its params (an app, a page routed to its desktop), a share in four states, and
  // the board a desktop's subscription answers. Their own rows: publish.test.ts.
  "share-params": ShareParams,
  "share-view": ShareView,
  "share-board": ShareBoard,
  // PB-8 (publish.ts; TS-only: the tool door's side is fieldd's room) — a page's two tools: `page_publish` from a file, a
  // folder and a URL, `page_update` of a kept page and of a URL page, and their one answer shape. The views and the
  // catalog entries of a page ride the `artifact-view` and `artifact-catalog` prefixes, History's page source the
  // `index-apps` one. Their own rows: publish.test.ts.
  "page-publish-input": PagePublishInput,
  "page-update-input": PageUpdateInput,
  "page-publish-output": PagePublishOutput,
  "page-update-output": PagePublishOutput,
  // PB-2 — the public door's floor seam (mgmt.ts): routes replaced in place, and the node's Funnel status in three
  // states. field-native parses each (fixture_parity.rs `mesh_public_fixtures`); `serve-config.public*` is the door's
  // own add, open with one route and open and empty.
  "native-mesh-serve-update-params": NativeMeshServeUpdateParams,
  "native-mesh-serve-update-result": NativeMeshServeUpdateResult,
  "native-mesh-funnel-status": NativeMeshFunnelStatus,
  // AP-2 (2026-12-04) — the deal door (a page's, or an app's not dealt yet), the deal the settings document keeps,
  // and main's drawing door
  "artifact-icon-deal-params": ArtifactIconDealParams,
  "artifact-icon-deal": ArtifactIconDealResult,
  "dealt-icon-deal": DealtIconDeal,
  "shell-icons-draw-params": ShellIconsDrawParams,
  "shell-icons-draw-result": ShellIconsDrawResult,
  "made-app-registry": MadeAppRegistry,
  "made-app-intent": MadeAppIntentRow,
  // DR-1a — a built app's own `vibefield.app.json` (DR-D3 (a)); its hostile reads, the serve's
  // headers and the view are vectors, pinned by made-app-network.test.ts.
  "vibefield-app-manifest": VibefieldAppManifest,
  "shell-capture-preview-params": ShellWebContentsCaptureArtifactPreviewParams,
  // MA-D16 (2026-11-24) — a made app's local view, named by its app and its page's digest, never by a path.
  "shell-open-made-app-params": ShellOpenMadeAppParams,
  "shell-capture-preview-result": ShellWebContentsCaptureArtifactPreviewResult,
  // EY-0 — an agent's call on a page (`shell.surfaces.control`, TS-only): a read, an act and the run-level open, and
  // three answers (done, held, needs-you). fieldd's room and main's broker parse them through these schemas.
  "shell-surfaces-control-params": ShellSurfacesControlParams,
  "shell-surfaces-control-result": ShellSurfacesControlResult,
  // EY-1 — a provider's outcome as main sends it and fieldd reads it: a pages UNAVAILABLE with its state.
  "shell-provider-outcome": ShellProviderOutcome,
  // BP-S1b (2026-11-27) — the browser profiles' list as main keeps it and every window is told it (the changed event's
  // payload too), and its door, renderer → main (TS-only): main's store and the preload parse each through these.
  "browser-profiles": BrowserProfiles,
  "browser-profiles-list-result": BrowserProfilesListResult,
  "browser-profile-create-params": BrowserProfileCreateParams,
  "browser-profile-rename-params": BrowserProfileRenameParams,
  "browser-profile-recolor-params": BrowserProfileRecolorParams,
  // BP-S7 (2026-11-27): Delete…, in BP-S3's remove's place (`IPC_CHANNELS.browserProfileDelete`)
  "browser-profile-delete-params": BrowserProfileDeleteParams,
  "browser-profiles-last-used-params": BrowserProfilesLastUsedParams,
  "browser-profile-result": BrowserProfileResult,
  "browser-profiles-done-result": BrowserProfilesDoneResult,
  "browser-data-clear-request": BrowserDataClearRequest,
  "browser-data-clear-answer": BrowserDataClearAnswer,
  "native-health": NativeHealth,
  // Item 600 — fieldd's `system.health` as a product client reads it; fieldd's own blocks ride through unread.
  // Its own rows: system-health.test.ts.
  "system-health": SystemHealthV1,
  "desired-state": DesiredState,
  // IL-D4 (draft/thinking-inventory-latency.md §4.1) — three floors on purpose: a judging floor
  // with every cell fresh (`observed-state.fresh`: `inventoryBoundMs` alone), one with a stale
  // cell (`observed-state.stale-cell`: `staleCells` beside it), and an older floor that cannot
  // say (`observed-state.valid`, neither field). Generated for field-native and parity-checked
  // strict in fixture_parity.rs; their own rows: terminal-inventory.test.ts. Item 97 adds a
  // fourth: a husk listed `exited` beside a live row (`observed-state.exited-husk`). PS-D5 adds a
  // fifth: a host's activity on two rows beside one that cannot say (`observed-state.activity`).
  "observed-state": ObservedState,
  "peer-info": PeerInfo,
  "store-snapshot": StoreSnapshot,
  "serve-config": ServeConfig,
  "serve-entry": ServeEntry,
  "mesh-lane-open-request": MeshLaneOpenRequest,
  "mesh-lane-close-request": MeshLaneCloseRequest,
  "mesh-lane-peer-opened": MeshLanePeerOpened,
  "mesh-lane-closed": MeshLaneClosed,
  // CP-1a — the floor's door (mgmt.ts `NativeDoor*`). An open door in a pane and one outside every pane (`pane`
  // absent), a close the floor says and one past the hold, the snapshot with both doors and the EMPTY one a fresh
  // floor answers, the subscribe answer, fieldd's close and its answer, and the bridge command. Parsed on both sides:
  // fixture_parity.rs's `native_door_fixtures`; the door's own rows: native-door.test.ts.
  "native-door-open": NativeDoorOpen,
  "native-door-closed": NativeDoorClosed,
  "native-door-snapshot": NativeDoorSnapshot,
  "native-door-subscribe-result": NativeDoorSubscribeResult,
  "native-door-close-params": NativeDoorCloseParams,
  "native-door-close-result": NativeDoorCloseResult,
  "native-door-info": NativeDoorInfoResult,
  "native-door-roots-set-params": NativeDoorRootsSetParams,
  "native-door-roots-set-result": NativeDoorRootsSetResult,
  "native-door-roots-clear-params": NativeDoorRootsClearParams,
  "native-door-roots-clear-result": NativeDoorRootsClearResult,
  // OB custody — the hand-off a spawner writes on fieldd's stdin (with the marks it remembers, and one with none) and
  // the marks' product stream (one mark, and the EMPTY frame a fieldd holding none answers), both TS-only
  // (custody.ts); the floor's bootstrap line and the marks verb (mgmt.ts), the floor's half, parsed on both sides
  // (fixture_parity.rs). The hello ack that carries marks rides the `hello-ack` prefix (`hello-ack.marks`), and the
  // shell pairing's recipe is a vector (`shell-pairing.vector.json`), pinned by its maker's test and its verifier's.
  // Their own rows: custody.test.ts.
  "custody-handoff": CustodyHandoff,
  "custody-marks": CustodyMarksFrame,
  "native-bootstrap": NativeBootstrap,
  "native-marks-set-params": NativeMarksSetParams,
  "native-marks-set-result": NativeMarksSetResult,
  // OB custody (rule 6) — what a terminal was started for (mgmt.ts's verb, custody.ts's shapes), parsed on both sides:
  // a set of a plain run, of a spark's with its root, of a typed run with its process, and the CLEAR (no
  // `startedFor`); the empty answer. The table an ack hands over rides the `hello-ack` prefix
  // (`hello-ack.started-for`). Their own rows: custody-started-for.test.ts.
  "native-terminal-started-for-set-params": NativeTerminalStartedForSetParams,
  "native-terminal-started-for-set-result": NativeTerminalStartedForSetResult,
  // OB custody (C4) — every grant of one user root in ONE signed, counted file (objects.ts; TS-only, fieldd's alone):
  // a sealed one with a spark's hand and a run's own placing. Its own rows: objects.test.ts.
  "object-grants-file": ObjectGrantsFile,
  // WO mend A, 2026-11-28 (A3): a record whose `home` this build cannot read still parses, its name and grants kept
  "object-record": ObjectRecord,
  // OB at work (item 550): the desk's presence feed, each object's agents with their run's project,
  // spark and starter as ids (objects.ts; TS-only). Its own rows: objects.test.ts.
  "objects-presence": ObjectsPresenceSnapshot,
  // WO-3 (2026-11-27): the per-Mac store's doors (objects.ts; TS-only, fieldd and this desktop's windows): a board's kept
  // entries with the desktop fieldd is, and the window's sets (a patch, the move's mark, a drop). Their own rows:
  // object-home.test.ts, and both sides' (fieldd objects-home-doors, field-app desk-home-door).
  "objects-home": ObjectsHomeSnapshot,
  "objects-home-set": z.array(ObjectsHomeSetParams),
  // WO mend B (2026-11-28) — a home window's at-work facet (objects.ts; TS-only, window to window through the presence
  // room, which fieldd carries opaque). Its own rows: at-work-share.test.ts, and the reading side's (field-app
  // desk-at-work-elsewhere reads it as it reads a peer's facet).
  "at-work-here": AtWorkHereFacet,
  // EY-1 (1f) — the window's door: a place of a pane a pages call made, with `made` and the run-naming prop
  // (objects.ts, pages.ts; TS-only). Its own rows: shell.test.ts.
  "object-intent": ObjectIntent,
  // EY-1 (1f) — the window's answer to an intent: a refusal names its fact (the desk room's OBJECT_FACTS), as the
  // desk refuses a made page it has no room for. Its own rows: objects.test.ts.
  "object-intent-answer": ObjectIntentAnswer,
  // WO-4 (2026-11-27) — the window's list (objects.ts; TS-only): an object that lives on another desktop names it
  // (`livesOn`), one that lives here does not. Its own rows: object-lives-on.test.ts, and both sides' (fieldd
  // desk-room's canvas_list reads it as the window's answer; field-app desk-agent-applier answers its shape).
  "intent-list-value": IntentListValue,
  // DS-1 — the egress facade (mgmt.ts). The table has TWO fixtures on purpose:
  // a bound table (a MagicDNS target and a bracketed IPv6 one) and the EMPTY
  // snapshot a node teardown pushes, which is the facade's reset.
  "mesh-egress-proxy": MeshEgressProxy,
  "mesh-egress-route-add-params": MeshEgressRouteAddParams,
  "mesh-egress-route-bound": MeshEgressRouteBound,
  "mesh-egress-route-ref": MeshEgressRouteRef,
  "mesh-egress-route-table": MeshEgressRouteTable,
  // DS-9 (2026-12-03) — the page proxy as fieldd hands it to the local shell (`system.shell.pageProxy`): E3's answer,
  // the shape main reads before it sets an app's partition
  "system-shell-page-proxy": SystemShellPageProxyResult,
  // IN-2 (2026-12-03) — the app's window on the Mac: fieldd's ask of main (a made app, and a live one, which takes no
  // star), the frame main hands the strip (shown on its page's band; shared, with a link out waiting; unreachable) and
  // two of the strip's presses
  "shell-open-app-window-params": ShellOpenAppWindowParams,
  "app-window-frame": AppWindowFrame,
  "app-window-act": AppWindowAct,
  // DR-2a — the drive's file transfer (mgmt.ts `NativeFileTransfer*`): the roots asked for and as
  // the floor holds them (served, and held unregistered on an ungated node), a pull and its answer,
  // the stream's snapshot (one running pull, and the EMPTY one a fresh floor answers) and one delta
  // per kind. Its lane is `mesh-lane-open-request`'s `.drive` and its refusals are
  // `error-data.*`'s; the holders' slice is drive.ts's, TS-only. Their own rows: drive.test.ts.
  // field-native parses the floor's half (fixture_parity.rs `mesh_file_transfer_fixtures`).
  "native-file-transfer-roots-params": NativeFileTransferRootsParams,
  "native-file-transfer-roots-result": NativeFileTransferRootsResult,
  "native-file-transfer-pull-params": NativeFileTransferPullParams,
  "native-file-transfer-pull-result": NativeFileTransferPullResult,
  "native-file-transfer-snapshot": NativeFileTransferSnapshot,
  "native-file-transfer-delta": NativeFileTransferDelta,
  "drive-holders-slice": DriveHoldersSlice,
  // FW (thinking-freeway.md v0.3 §5.1, §5.2) — the freeway's link wire and its floor seam. The
  // welcome, the declaration, the state and the revoke each have TWO fixtures on purpose: a phone's
  // welcome and a desktop's (no client id, no rights), a phone-only declaration and a pair's (the
  // product door), the state up and down (the host gone: no port, no secrets), one client and all.
  // F1b — the params a home's forward of `freeway.approve` carries for its phone: the routing key
  // and the envelope, whose `onBehalfOf` names the phone's roster device. A fieldd-to-fieldd seam,
  // so both sides are TS: the forwarder's writer and the owner's tolerant reader each read this one
  // (fieldd's forward-envelope.test.ts).
  "forward-envelope": ForwardEnvelope,
  "freeway-approval": FreewayApproval,
  "freeway-approve-result": FreewayApproveResult,
  "freeway-hello": FreewayHello,
  "freeway-peer-hello": FreewayPeerHello,
  "freeway-welcome": FreewayWelcome,
  "freeway-refused": FreewayRefused,
  "freeway-link": FreewayLinkMessage,
  "freeway-open": FreewayOpen,
  "freeway-opened": FreewayOpened,
  "freeway-open-refused": FreewayOpenRefused,
  "freeway-close": FreewayClose,
  "freeway-declare-params": FreewayDeclareParams,
  "freeway-declare-result": FreewayDeclareResult,
  "freeway-state": FreewayState,
  "freeway-revoke-params": FreewayRevokeParams,
  "freeway-revoke-result": FreewayRevokeResult,
  "freeway-joins-frame": FreewayJoinsFrame,
  "freeway-joins-ack-params": FreewayJoinsAckParams,
  "freeway-joins-ack-result": FreewayJoinsAckResult,
  "doc-registry-entry": DocRegistryEntry,
  "doc-holders-slice": DocHoldersSlice,
  "doc-library-entry": DocLibraryEntry,
  "doc-open-result": DocOpenResult,
  // 2026-12-16 — the picture door: the ticket, and one refusal a board's window reads. fieldd writes both and the
  // window reads both (fieldd board-pictures.test.ts, field-app desk-pictures.test.ts).
  "doc-pictures-ticket": DocPicturesTicket,
  "doc-picture-refusal": DocPictureRefusal,
  "doc-rename-params": DocRenameParams,
  "doc-meta": DocMeta,
  "lane-hello": LaneHello,
  "lane-hello-ok": LaneHelloOk,
  "lane-put-meta": LanePutMeta,
  "lane-err": LaneErr,
  "device-slice": DeviceSlice,
  // UA-P-0e (D2) — TWO fixtures on purpose: the SELF row (everything, because
  // it is that process) and a SELF-PEER row (identity, liveness and a derived
  // door locator, with every slice-derived claim absent because the peer
  // publishes nothing). Item 406 adds a PHONE's row: the positive phone fact.
  "device-info": DeviceInfo,
  // UA-P-4 (RFC 025 §3.6) — TWO fixtures on purpose: a LINKED node (a login and
  // the one-entry gate it was built with) and a CAPTURING one (no login yet, so
  // `loginAllow` is the empty list truffle reads as "no gate"). The pair pins
  // that the gate is always stated and never inferred from the login's presence.
  "mesh-self-identity": MeshSelfIdentity,
  // TS-1 (track TS) — the not-up answer's details: a capture signing in (its
  // address and the name Tailscale will show), one held by device approval,
  // and a linked desktop whose floor has no sidecar to start. `expiring` and
  // `signed-out` above pin the facts the answer carries once the node is up.
  // On truffle 0.7.24: `logs-required` is a tailnet that refuses a node sending
  // no client logs (TS-D16), and `locked` above is a node Tailnet Lock holds
  // until it is signed (T11), with the embedded client's version and uploads off.
  "mesh-not-up-details": MeshNotUpDetails,
  "plugin-manifest": PluginManifestV1,
  // BP-S6 (2026-11-27): a row that keeps no value and is served by the plugin's own service: what the page sends its
  // method, and the two answers it reads (`plugin-manifest.settings-rows` declares the host-served kind)
  "settings-row-request": SettingsRowRequest,
  "settings-row-items": SettingsRowItems,
  "settings-row-done": SettingsRowDone,
  "plugin-registry-snapshot": PluginRegistrySnapshot,
  // TD-0 (trust-and-distribution.md §2, §6.3; WP12a): the trust-root, the registry's signed index v2
  // and the release's update policy. Their refusals live in trust-root.test.ts.
  "trust-root": TrustRoot,
  "registry-index-v2": RegistryIndexV2,
  // MK-1 (MK-D12, MK's J1): the registry's index v1 with listings, the maintainers' pick and the rung that says
  // VibeField's own or community (absent or unknown reads as community; plugin-market.test.ts); the catalog door's
  // answers; the install answer; the provenance sidecar with its display copies, which decide nothing.
  "registry-index-v1": RegistryIndex,
  "plugins-catalog": PluginsCatalog,
  "plugins-install-result": PluginsInstallResult,
  // MK-O2 (2026-11-12): the install card's prepare answer (a handle and the candidate's row) and its discard's
  "plugins-install-prepare-result": PluginsInstallPrepareResult,
  "plugins-install-discard-result": PluginsInstallDiscardResult,
  // MK-UC (2026-11-14): an update's card rides the same doors — prepare's params with `update`, and its answer with
  // the version you have and what the update asks for (`plugins-install-prepare-result.update`)
  "plugins-install-prepare-params": PluginsInstallPrepareParams,
  // OB-D16 (2026-11-25): `plugins.stickers` — each enabled plugin's sticker art as fieldd serves it, with its cut, its
  // paint and the prop that names one object (the window paints and draws it; godview-pane-stickers.test.tsx)
  "plugins-stickers": PluginStickersResult,
  "registry-provenance": RegistryProvenance,
  "update-policy": UpdatePolicy,
  // WP12a (build-wp12-updater.md D4): the channel heads every release carries (refusals in trust-root.test.ts).
  "channel-heads": ChannelHeads,
  // WP12b: the updater's persisted client state (Electron main's `updates/state.json`).
  "update-client-state": UpdateClientStateFile,
  // AU-1: the updater's one projection (`UpdateController.view()`, through `desktopState.update`) and a person's
  // check answered when the check settles. `update-view.pre-au1.json` is today's shape: the tolerant-reader witness.
  "update-view": UpdateView,
  "update-check-result": UpdateCheckResult,
  // AU-7: the Move door's answer (`update-view.read-only` / `.elsewhere` ride the view's prefix above).
  "update-move-result": UpdateMoveResult,
  // Item 212 (RV #29): the field service as main holds it for the attached pair (`desktopState.fieldd`, TS-only) —
  // written by main's link model (electron-shell fieldd-link.test.ts) and read by the window's status-line teller
  // (field-app field-service-notice.test.ts) and the preload's desktop-state bridge.
  "fieldd-link-unavailable": FielddLinkUnavailable,
  // WP8a: the packaged app's signed bundled-plugin index (refusals in plugin-distribution.test.ts).
  "bundled-plugin-index": BundledPluginIndex,
  // WP8b: the stage's public identity (Resources/identity/release-identity.json).
  "staged-release-identity": StagedReleaseIdentity,
  "log-record": LogRecordV1,
  "logging-health": LoggingHealthV1,
  // PT-S1 — the device a phone on the desk is bound to: a CoreSimulator device type and runtime, never a UDID
  // (live-surfaces.ts; TS-only, as all of Live Surfaces is) — the 17 Pro on iOS 26.1, and Apple's own spelling of the
  // 2nd-generation SE's id (its dashes kept).
  "ios-simulator-binding": LiveSurfaceIosSimulatorBindingV1,
  // Item 568's C — Settings' Remove VibeField's simulators: the read (ready, size unknown,
  // unavailable) and the remove (partial, unavailable); counts only. Its own rows:
  // simulators-made.test.ts.
  "simulators-made-status": SimulatorsMadeStatus,
  "simulators-made-remove-result": SimulatorsMadeRemoveResult,
  // EY-1 (1f) — two renderer → main messages on the control port: a window's room for agent pages, and a made
  // pane it declines (live-surfaces.ts; TS-only). Their own rows: live-surfaces.test.ts.
  "live-surface-renderer-control": LiveSurfaceRendererControlMessageV1,
  // BP-S7 (2026-11-27) — a page main ended because its browser profile was deleted: its closing summary says
  // `profile-removed` (live-surfaces.ts; TS-only). Main's runtime writes it, the window's face reads it.
  "live-surface-summary": LiveSurfaceRuntimeSummaryV1,
  "diagnostic-snapshot": DiagnosticLogSnapshotV1,
  "diagnostic-delta": DiagnosticLogDeltaV1,
  "diagnostic-lease": DiagnosticLeaseV1,
  "audit-record": AuditRecordV1,
  "support-manifest": SupportBundleManifestV1,
  "terminal-routes": TerminalRouteSnapshot,
  // E-F1 — the routes STREAM payload: the same snapshot plus the floor's live
  // `terminalMesh` push. Two fixtures on purpose — the boolean present (a floor
  // that speaks it) and ABSENT (one that predates it, whose deltas must leave a
  // reader's hello value alone).
  "terminal-routes-stream": TerminalRoutesStreamPayload,
  "terminal-create-params": TerminalCreateParams,
  "terminal-release-params": TerminalReleaseParams,
  "terminal-release-result": TerminalReleaseResult,
  "terminal-releases": TerminalReleasesFile,
  // IL-D4/IL-D5 (a) — `terminal.list` answering with every row and its age: the floor's own
  // stale cell (`terminal-list.stale-cell`), and fieldd's own half once the observed stream has
  // stopped reaching it (`terminal-list.link-silent`: every cell, `since` = the last delivery).
  // The stale refusal for an acting door is `error-data.terminal-inventory-stale` (the ErrorData
  // prefix). TS-only; their own rows: terminal-inventory.test.ts.
  "terminal-list": TerminalListResult,
  // SB-2 — fieldd's record of which shells were born under an Agent Profile
  // (`users/<fuid>/fieldd/terminal-bindings.json`); fieldd's store writes this
  // shape and its test parses what it wrote with the same schema.
  "terminal-bindings": TerminalBindingsFile,
  // TL-4a — the terminal scheme: what the deck says (`terminal-scheme`), what
  // fieldd answers for each cell (`terminal-scheme-set-result`, a cell that is
  // down among them) and what fieldd keeps (`terminal-scheme-file`). The
  // refusal when it cannot be kept is `error-data.terminal-scheme-unkept` (the
  // ErrorData prefix). TS-only; their own rows: terminal-scheme.test.ts.
  "terminal-scheme": TerminalScheme,
  "terminal-scheme-set-result": TerminalSchemeSetResult,
  "terminal-scheme-file": TerminalSchemeFile,
  // SNAP-D2 — the screenshot helper's stdout line and the shell's answer; the
  // Swift harness and the Rust crate parse these same files.
  "screenshot-helper-event": ScreenshotHelperEvent,
  "screenshot-capture-result": ScreenshotCaptureResult,
  // The warm macOS service (bc15f28f): one pipe, both directions — the host's
  // `capture` command and the helper's idle/ready lines — so one prefix parses
  // as either side. Its own suite pins each side separately (screenshot.test.ts).
  "screenshot-service": z.union([ScreenshotHelperCommand, ScreenshotHelperEvent]),
  // AR-1 — the enrollment record is rosettad's `--enroll` input as well as
  // VibeField's truth; the valid fixture is the exact shape rosetta's own
  // integration bench writes (crates/rosettad/tests/enrolled_serve.rs) plus
  // the keys only VibeField reads.
  // HR-V2 — and format 2 beside it: S1's example (`.format2.valid`, equal as JSON to rosetta's), the record as
  // VibeField writes it (`.format2.vibefield`), and S1's cases (`.format2.refusals`: `{case, record}` rows, its
  // accepted ones marked), each case held to its record in index-stores.test.ts
  "index-enrollment": z.union([
    IndexEnrollmentRecord,
    IndexEnrollmentRecordV2,
    z.array(
      z
        .object({
          case: z.string().min(1),
          accepted: z.literal(true).optional(),
          record: z.unknown(),
        })
        .passthrough(),
    ),
  ]),
  // HR-V2 — rosetta's answers about its stores, mirrored (each equal as JSON to the block of SEAMS that rosetta's wire
  // golden is written from): the list, one store's sessions, a reload, the remnant's delete
  "index-stores": StoresResponse,
  "index-store-sessions": StoreSessionsResponse,
  "index-reload": ReloadResponse,
  "index-store-delete": DeleteStoreResponse,
  // HR-V3, HR-V4 — History's bulks at the doors, and the sparks' own bulk in Settings → Sparks
  "history-bulks": IndexBulksResult,
  "spark-history": ComposeSparksHistoryResult,
  // Settings → Storage (2026-12-19) — the report (a vault measured, one whose drive is away with its last reading, a
  // moved one with its old copy, a profile with no vault), the fast check with and without the cache's figure, one
  // part's detail, and a clear's answer. Their own rows: storage-usage.test.ts.
  "storage-usage": StorageUsageResult,
  "storage-capacity": StorageCapacityResult,
  "storage-detail": StorageDetailResult,
  "storage-cache-clear": StorageCacheClearResult,
  // HR (S6) — one of rosetta's timeline rows as fieldd's projection and the phone read it: a turn's end, failed, with
  // its reason
  "index-timeline-row": IndexTimelineEntryRow,
  // HR-V1 — the marks record beside it: each line by its head (the head, a mark, a tomb, and a kind this build does not
  // know, which parses here and is skipped by its reader, `readSessionMarksLine`)
  "session-marks": SessionMarksLine,
  "index-discovery": IndexDiscovery,
  // the roll call with its counts: an agent whose conversations are counted and partly held, one the index cannot
  // count, one from a daemon before the counts, and what History holds in all
  "index-discoveries": IndexDiscoveriesResult,
  "index-status": IndexStatus,
  // AR-5e — the find sheet's two sides of one seam: what rosetta answers on
  // `/api/search` (transcribed from the reference's committed protocol-20
  // golden, digest cited in the file) and what `index.search` answers over it.
  "index-search": IndexSearchResponse,
  "index-search-result": IndexSearchResult,
  "index-sessions": IndexSessionsResult,
  // QL — the empty pane launcher's list: a folder's sessions (a worktree's
  // under its repo's project, a persona's with its profile) beside one with no
  // workspace, which is never "here"; and the ask.
  "index-recent": IndexRecentResult,
  "index-recent-params": IndexRecentParams,
  // rosetta's answer about the agents' own copies of sessions, mirrored (equal as JSON to the `session_sources` block
  // of rosetta's wire golden): held, not held, and "cannot say". `index-recent.stale` is the list over it: a row whose
  // agent session is missing, one missing its folder too, and one the index said nothing about.
  "index-session-sources": IndexSessionSourcesResponse,
  // DS-6 — the history catalog across desktops: each table's row as its owner
  // republishes it, the peer replication door's params and wire (the open
  // answer resumed or reset, a delta, the digest heartbeat), the mesh doors'
  // answers (`index-sessions.mesh`, `index-search-result.mesh` ride the
  // prefixes above) and the History page's ping params.
  // PJ-1 (build-pj.md L1) — `index-catalog-project.places` carries the
  // places its owner observed; a place's facts stand alone below.
  "index-catalog-project": IndexCatalogProject,
  "index-catalog-session": IndexCatalogSession,
  "index-catalog-subscribe-params": IndexCatalogSubscribeParams,
  "index-catalog-open": IndexCatalogOpen,
  "index-catalog-delta": IndexCatalogDelta,
  "index-projects": IndexProjectsResult,
  "index-changes-subscribe-params": IndexChangesSubscribeParams,
  // AR-8 (build-hf.md L1) — the delegated threads' door: the ask and a page
  // (a subagent, a team member under it, a role this build never heard of).
  "index-threads-params": IndexThreadsParams,
  "index-threads": IndexThreadsResult,
  // SP-3 — the direct plane's door, declared: the ask, and the ticket DS-7 will
  // answer (rosettad's endpoint set beside rosetta's own grant — the grant is
  // rosetta's first valid vector). Until DS-7 it answers
  // `error-data.index-direct-plane-unbuilt` (the ErrorData prefix).
  // AR-8b — and the ticket a window on this desktop is ANSWERED today
  // (`index-open-ticket.local`: the loopback pair beside the same vector), and
  // the plane switched off (`error-data.index-direct-plane-off`).
  // DS-7 — the tailnet ticket (`index-open-ticket.valid`) is what an owner
  // answers another desktop's daemon now, and the two road refusals ride the
  // ErrorData prefix (`error-data.index-egress-unavailable`,
  // `error-data.index-doors-not-published`; their rows in
  // agent-index-history.test.ts).
  "index-open-ticket-params": IndexOpenTicketParams,
  "index-open-ticket": IndexOpenTicket,
  // AR-8b — the History room's reads: each door's ask and answer, and the
  // rosetta bodies they fold, transcribed from the pinned checkout's
  // protocol-26 wire golden (revision and digest in each file's `//` note).
  "index-session-params": IndexSessionParams,
  "index-session": IndexSessionResult,
  "index-session-response": IndexSessionResponse,
  "index-project-params": IndexProjectParams,
  "index-project": IndexProjectResult,
  "index-project-day-params": IndexProjectDayParams,
  "index-project-day": IndexProjectDayResult,
  "index-heatmap": IndexHeatmapResponse,
  "index-usage": IndexUsageResponse,
  "index-contribution": IndexContributionResponse,
  "index-day-usage": IndexDayUsageResponse,
  // SP-6 — one session's transcript over the door: rosetta's page body and
  // its socket frames (both transcribed from the pin's `wire.json`), the page
  // door's ask and answer over that page, the tail's ask, its open and a
  // delta, and the cursor refusal (`error-data.index-timeline-cursor-expired`,
  // the ErrorData prefix).
  "index-timeline-page": IndexTimelinePageResponse,
  "index-timeline-frames": z
    .object({ frames: z.array(IndexTimelineFrameRow), mutations: z.array(z.unknown()) })
    .passthrough(),
  "index-timeline-params": IndexTimelineParams,
  "index-timeline": IndexTimelineResult,
  "index-session-subscribe-params": IndexSessionSubscribeParams,
  "index-session-tail-open": IndexSessionTailOpen,
  "index-session-tail-delta": IndexSessionTailDelta,
  // TL (docket v9, T4/T5) — the record's sessions and turns in a window: the
  // ask, the floor's answer (bounds alone, partial while the stream is down, a
  // session no catalog row maps, a field from a newer peer) and the route's
  // (turns with a silence, a group kind from a newer rosetta).
  "index-activity-params": IndexActivityParams,
  "index-activity": IndexActivityResult,
  // T4 — rosetta's own body for `/api/activity` (protocol 27), transcribed
  // from the checkout's wire golden, which fieldd parses
  "index-activity-response": IndexActivityResponse,
  // MA-1a — the made apps across desktops: the owner's row (a child session's
  // among them), the fold's ask and its answers (this desktop's, the mesh with
  // an asleep laptop, the phone's clipped page, two holders folded), the
  // shelf's pings, the peer door's ask and frames, and `index.artifacts`' ask
  // and answer over rosetta's library page, transcribed from the pin's
  // protocol-30 wire golden, and the protocol-29 one before it (revision and
  // digest in each one's `//` note).
  "index-catalog-app": IndexCatalogApp,
  "index-apps-params": IndexAppsParams,
  "index-apps": IndexAppsResult,
  "index-apps-subscribe-params": IndexAppsSubscribeParams,
  "index-apps-catalog-subscribe-params": IndexAppsCatalogSubscribeParams,
  "index-apps-catalog-open": IndexAppsCatalogOpen,
  "index-apps-catalog-delta": IndexAppsCatalogDelta,
  "index-artifacts-params": IndexArtifactsParams,
  "index-artifacts": IndexArtifactsResult,
  "index-artifacts-response": IndexArtifactPageResponse,
  // AO-2 — the Setup Assistant's ledger, as fieldd keeps it and a window reads
  // it: a row per step, Finish setting up hidden or not; and one from a newer
  // build (a step and a state this one has never heard of, a top-level key) that
  // must still parse — `setup.test.ts` holds that its rows are carried, unread.
  "setup-ledger": SetupLedger,
  "setup-answer-params": SetupAnswerParams,
  // TS-3b (P9, TS-D17 A) — a rename, and its reset to the computer's name; the
  // device-local file the name is kept in
  "device-rename-params": DeviceRenameParams,
  "device-name-file": DeviceNameFile,
  // Item 406 (track WI's Desktop slice; VF-PM 2026-11-14) — Remove for a phone: the act's ask and
  // answer, one entry of the settings document's grow-only refusals, one known phone. The phone's
  // row rides `device-info.phone` above; the door's word to a removed phone is
  // `error-data.device-removed` (the ErrorData prefix; its typed row in devices.test.ts).
  "device-remove-params": DeviceRemoveParams,
  "device-remove-result": DeviceRemoveResult,
  "refused-device": RefusedDevice,
  "known-phone": KnownPhone,
  // AO-6b (AO-D15) — the moments beside the steps, and one moment's answer
  "setup-ledger-moments": SetupLedger,
  "setup-moment-params": SetupMomentParams,
  // TS-4 (TS-D7) — the asks to connect after Not now, each said `asked` with its
  // time beside AO's retired moments (setup-moment-params.asked is one saying)
  "setup-ledger-connect-ask": SetupLedger,
  // TS-6 (TS-D13) — a link landed during setup: the sync question owed beside
  // AO's retired moment and TS-4's saying (fieldd's store reads it from disk)
  "setup-ledger-sync-question": SetupLedger,
  // SH-1 — the tutorials beside the moments: a chapter of each state and one a newer build wrote
  // (fieldd's store and the window's ledger read it from disk); and one chapter's answer, started
  // at a step
  "setup-ledger-tutorials": SetupLedger,
  "setup-tutorial-params": SetupTutorialParams,
  "agent-persona": AgentPersona,
  "agent-distribution": AgentDistributionRecord,
  "agents-installs": AgentsInstallsResult,
  "agents-releases": AgentsReleasesResult,
  "agents-update": AgentsUpdateResult,
  "agents-profiles-verify": AgentsProfilesVerifyResult,
  // AR-3 — the managed-session doors. `agent-monitor-state` is puppeteer's
  // OWN monitor contract fixture (packages/core/src/monitor/types.test.ts at
  // the pinned revision), transcribed: the mirror must read it and carry the
  // rest through — a wire change upstream is a red gate here (AR-D4, §12).
  "agent-monitor-state": AgentMonitorMirror,
  "agent-session-summary": AgentSessionSummary,
  "agent-session-record": AgentSessionRecord,
  "agent-spawn": AgentSpawnResult,
  // PJ-6 — a launch at a model: the agent's own ids, passed opaque (AR-L1)
  "agent-spawn-params": AgentSpawnParams,
  // PJ-6 — the agent's own picker for one Agent Profile: the ask, a catalog
  // with per-model effort, a read that needs a sign-in, and an older catalog
  // beside a timed-out read with one running behind it (a control role and a
  // key from a newer daemon ride through); PH — the model each choice runs
  // (`resolved`), and each level's own line (`levels`)
  "agent-models-params": AgentModelsParams,
  "agent-models": AgentModelsResult,
  // QL-D10 — both arms of agent.resume's params: a run (the record's), and a
  // conversation by its native id with the persona whose root holds it.
  "agent-resume-params": AgentResumeParams,
  "agent-list": AgentListResult,
  "agent-providers": AgentProvidersResult,
  // AC-1 — the catalog as `agent.catalog` answers it (the whole table; the
  // phone's kit mirrors this file byte for byte).
  "agent-catalog": AgentCatalogResult,
  "agents-profiles-login": AgentsProfilesLoginResult,
  // AR-S2 — Agent Profiles: the native set beside a managed one, a sign-in
  // mid-login, the display folders, the Add menu's candidates.
  "agents-profile-sets": AgentsProfileSetsListResult,
  // AO-5a (AO-D14) — a frame with a profile Add a profile… just made: a draft no
  // sign-in has kept; its Cancel's answer; fieldd's note of it on disk.
  "agents-profile-sets-draft": AgentsProfileSetsListResult,
  "agents-profile-sets-discard": AgentsProfileSetsDiscardResult,
  "agent-profile-drafts": AgentProfileDraftsFile,
  "agents-extensions": AgentsExtensionsListResult,
  // AR-S4c — an act's answer: the finished run and its receipt.
  "agents-extensions-act": AgentsExtensionsActResult,
  // AR-S4e — a plugin's update: the version the second read found moved.
  "agents-extensions-plugin-act": AgentsExtensionsActResult,
  // AR-S4c — a server's sign-in: the run while its pane is open, and the caller's ticket.
  "agents-extensions-sign-in": AgentsExtensionsSignInResult,
  // AR-S4d — Add server's answer (each agent's receipt), and the plan beside the form.
  "agents-extensions-add": AgentsExtensionsAddResult,
  "agents-extensions-plan": AgentsExtensionsPlanResult,
  // AR-S4d2 — Add skill's answer (the name it is kept under, each agent's receipt), and the plan beside the form.
  "agents-extensions-add-skill": AgentsExtensionsAddSkillResult,
  "agents-extensions-plan-skill": AgentsExtensionsPlanSkillResult,
  // AR-S4e2 — Claude's catalog in Work (review held with a newer version listed,
  // changelog to install in one click, deploy's install in a terminal, telemetry
  // flagged, the official marketplace suggested), a check's run, a typed source's
  // plan, and an install's pane
  "agents-extensions-catalog": AgentsExtensionsCatalogResult,
  "agents-extensions-check": AgentsExtensionsCheckResult,
  "agents-extensions-plan-source": AgentsExtensionsPlanSourceResult,
  "agents-extensions-terminal": AgentsExtensionsTerminalResult,
  // AR-5d — the usage column's feed: one batch with three states beside the
  // honest empty one the door answers before the first refresh.
  "agent-usage": AgentAccountUsageBatch,
  // MF-1 (§10.1) — the field projection's three frames and its two new doors.
  // The slice's five rows are the states a phone must draw without asking for
  // anything else: blocked on a named tool, working with bars, idle, a PENDING
  // row nothing observes (AR-4), and one whose PTY is gone. Content is
  // deliberately absent from every one of them — no reply line, no blocker
  // input, no title, no mirror.
  "agent-field-snapshot": AgentFieldSnapshot,
  "agent-field-delta": AgentFieldDelta,
  "agent-field-slice": AgentFieldSlice,
  // DS-3 — the desk row (the field row plus the reply line, the blocker's
  // question and the cost, each bounded), the mesh board's open (every self
  // desktop, an asleep one keeping its board, one never heard carrying none)
  // and its frames in order (a delta, a device going stale, its reset, live).
  "agent-desk-row": AgentDeskRow,
  "agent-mesh-open": AgentMeshOpen,
  "agent-mesh-frames": z.array(AgentMeshFrame),
  // MV-3a (MV-D22, MV-D18) — the model's row as the backend beside the runtime
  // emits it (mirroring the SDK's `MonitorAgentRow`); a bare terminal's row on
  // this desktop's own board (L8); the window's one door — this desktop's model
  // board with its terminal first, a peer's remote board beside it (PG-2; its
  // desk board before), an asleep desktop carrying none — and its frames in
  // order (a terminal going idle with the run's row removed, a peer going
  // stale, the peer's run leaving); the report of what a window shows (L5).
  "monitor-agent-row": MonitorAgentRow,
  "agent-desk-terminal-row": AgentDeskTerminalRow,
  "agent-model-mesh-open": AgentModelMeshOpen,
  "agent-model-mesh-frames": z.array(AgentModelMeshFrame),
  // MV-3d (M35) — a run's row on this desktop's own `model` board: the desk row
  // with the model's row whole and the chrome's facts (`local`) beside it.
  "agent-model-desk-row": AgentModelDeskRow,
  // PG-2 (PG-L1, PG-D5) — the model's REMOTE cut, as its owner cuts it for every
  // other screen: an agent's row (the model's row for a peer and the joins, no
  // field half), a bare terminal's (its directory as its folder); the phone's
  // mesh door — its home's board first, a peer's, an asleep desktop — and its
  // frames in order (the home's run answered and its terminal gone, the peer's
  // board re-presented with its doors down, the peer going stale).
  "agent-remote-row": AgentRemoteRow,
  "agent-remote-mesh-open": AgentRemoteMeshOpen,
  "agent-remote-mesh-frames": z.array(AgentRemoteMeshFrame),
  // PG-9 (PG-L4.4) — the phone's mesh subscribe naming its cursors, one per device (the open it is answered
  // is `agent-remote-mesh-open.resume`: resumed, a delta, a snapshot).
  "agent-subscribe-params": AgentSubscribeParams,
  "agent-report-shown": AgentReportShownParams,
  // TL (B-D6 (a)) — the lanes' past as the backend derives it (the SDK's
  // `MonitorPastSnapshot`): the ask; a live row's past with a silence across
  // a turn and an ended lane; the floor's one active band, partial; and the
  // honest unavailable.
  "agent-recorded-lanes-params": AgentRecordedLanesParams,
  "agent-recorded-lanes": AgentRecordedLanesResult,
  // `agent.spend` (2026-12-22): a pane's whole life asked for, and any window's
  // steps; a window's sessions, and one pane with its kinds, models, subagents
  // and working time (`agent-spend.pane`), which fieldd folds from rosetta's
  // body beside it (`index-spend-response`).
  "agent-spend-params": AgentSpendParams,
  "agent-spend": AgentSpendResult,
  "index-spend-response": IndexSpendResponse,
  // `agent.context` (2026-12-22): a window whose every part has figures; the same
  // for a phone or another desktop, no file's path in it (`remote`); an agent
  // that gives one figure for all its skills (`one-figure`), or that counts them
  // and names none (`counted`); the total alone. And rosetta's own answer, which
  // fieldd words: a window with every word of its closed lists, one it counts and
  // names nothing of, and each reason it has none to show.
  "agent-context-params": AgentContextParams,
  "agent-context": AgentContextResult,
  "index-session-context": IndexSessionContextResponse,
  "index-session-context-unavailable": z.array(IndexSessionContextResponse),
  // LR (2026-10-15) — what the last run left: the board whole with the rows
  // whose sessions did not survive, and nothing left; the forget's answer.
  "agent-last-run": AgentLastRunResult,
  "agent-last-run-forget": AgentLastRunForgetResult,
  // Both arms of the interrupt's union: the refusal carries the FLOOR's own
  // word, never a sentence composed at the door.
  "agent-interrupt": AgentInterruptResult,
  "agent-interrupt-params": AgentInterruptParams,
  "agent-pause-params": AgentPauseParams,
  // PF-3 — the switch: both kinds of change, and the answer's two arms (a refusal carries puppeteer's own word)
  "agent-switch-model-params": AgentSwitchModelParams,
  "agent-switch-model": AgentSwitchModelResult,
  // TPv3 (terminal-pipeline.ts; spec §20 item 1) — every wire shape has a pinned fixture.
  "tp-transport-grant": CellTransportGrant,
  "tp-attach-grant": SessionAttachGrant,
  "tp-open-ticket": TerminalOpenTicketResult,
  // TM-2 (thinking-terminal-mesh-cells.md §3 T) — the SAME ticket shape with
  // the TAILNET door set and a self peer's rights. Pinned beside the loopback
  // one so both arms of the endpoints union are golden, not just the arm the
  // desktop ships today.
  "tp-remote-open-ticket": TerminalOpenTicketResult,
  // SP-3 — the ticket template's own reader, which every instance's set
  // satisfies: the cell's pair rides `tp-remote-open-ticket` above (its
  // instance is `RemoteCellEndpointSet`), rosettad's one-leg set is
  // `remote-endpoint-set.rosetta` (its instance `RemoteIndexEndpointSet` —
  // remote-endpoints.test.ts parses it with both). *SP-7b's 7b-2a (2026-11-08):
  // not one leg now — the golden carries `rest`, the serve's origin, beside it.*
  "remote-endpoint-set": RemoteEndpointSet,
  "tp-create-open": TerminalCreateOpenResult,
  "tp-renew-attach-params": TerminalRenewAttachParams,
  "tp-connection-hello": ConnectionHello,
  "tp-connection-accepted": ConnectionAccepted,
  "tp-connection-refused": ConnectionRefused,
  "tp-attach-control-leg": AttachControlLeg,
  "tp-control-leg-attached": ControlLegAttached,
  "tp-attach-frames-leg": AttachFramesLeg,
  "tp-frames-leg-attached": FramesLegAttached,
  "tp-scene-applied": SceneApplied,
  "tp-request-scene": RequestScene,
  "tp-cell-activation-status": CellActivationStatus,
  "tp-presentation-status": PresentationStatus,
  "tp-declare-demand": DeclareDemand,
  "tp-claim-geometry": ClaimGeometry,
  "tp-transfer-geometry": TransferGeometry,
  "tp-geometry-committed": GeometryCommitted,
  // item 42 — the seat announced: a phone holding it (holder + face) and the
  // empty seat it leaves (`holder: null`, the last committed size). The grant
  // that carries the face rides `tp-attach-grant.with-face` above.
  "tp-geometry-state": GeometryState,
  "tp-transport-credit": TransportCredit,
  "tp-roster-item": ProductSessionRosterItem,
  "tp-send-input": SendInput,
  // audit C5's answer half — a SendInput the cell refused at its gate, told in words (`input-refusals`).
  "tp-input-refused": InputRefused,
  "tp-selection-text-request": SelectionTextRequest,
  "tp-selection-text-result": SelectionTextResult,
  "tp-session-event": SessionEvent,
  "tp-envelope-header": PresentationEnvelopeHeader,
  "tp-attach-refused": AttachRefused,
  "tp-protocol-limits": ProtocolLimits,
  "tp-tagged-message": TaggedTpMessage,
  // FS-1a — the files service's door tier (workspace.ts): every door's params
  // and answer, the roots' rows, the honest refusal, and the git port's
  // protocol (L7 — fieldd's tests run each exchange against the real worker).
  "workspace-pick-folder-params": WorkspacePickFolderParams,
  "workspace-pick-folder": WorkspacePickFolderResult,
  "workspace-roots-params": WorkspaceRootsParams,
  "workspace-roots": WorkspaceRootsResult,
  "workspace-list-params": WorkspaceListParams,
  "workspace-list": WorkspaceListResult,
  "workspace-search-params": WorkspaceSearchParams,
  "workspace-search": WorkspaceSearchResult,
  "workspace-git-facts-params": WorkspaceGitFactsParams,
  "workspace-git-facts": WorkspaceGitFactsResult,
  "workspace-worktree-sizes-params": WorkspaceWorktreeSizesParams,
  "workspace-worktree-sizes": WorkspaceWorktreeSizesResult,
  "workspace-subscribe-params": WorkspaceSubscribeParams,
  "workspace-roots-open": WorkspaceRootsOpen,
  "workspace-roots-delta": WorkspaceRootsDelta,
  "workspace-unavailable": WorkspaceUnavailableDetails,
  // M10 (mille c8160d5) — a folder read that did not answer: `timed-out`
  // (TIMEOUT) and `dataless` (PRECONDITION_FAILED), with their
  // `error-data.workspace-*` pair (the ErrorData prefix).
  "workspace-read-refusal": WorkspaceReadRefusalDetails,
  "workspace-git-port": WorkspaceGitPortTranscript,
  "workspace-roots-file": WorkspaceRootsFile,
  "workspace-open-ticket-params": WorkspaceOpenTicketParams,
  "workspace-open-ticket": WorkspaceOpenTicketResult,
  "workspace-close-ticket-params": WorkspaceCloseTicketParams,
  "workspace-close-ticket": WorkspaceCloseTicketResult,
  "workspace-git-open": WorkspaceGitOpen,
  "workspace-git-opened": WorkspaceGitOpened,
  "workspace-file-action-params": WorkspaceFileActionParams,
  "workspace-file-action": WorkspaceFileActionResult,
  // PJ-1 — a place as its owner publishes it (project-places.ts): a clone
  // with samples and a joining hit, a repository git refused (a fact, L3),
  // and a task folder with no git and an alias spelling.
  "place-facts": PlaceFacts,
  // PJ-3 — the `project.*` doors (project-doors.ts): a place named by
  // `PlaceRef`; a project as a window or a self phone is answered (paths) and
  // as any other tailnet caller is (none, place anchors only — D10), and the
  // Home bucket; each door's ask and answer (a key that regrouped answers
  // `movedTo`); the pings with a key move; the acts' asks and answer; the
  // refusals' details (and `error-data.projects-*`, the UNAVAILABLE pair).
  "place-ref": PlaceRef,
  "project-summary": ProjectSummary,
  "project-list-params": ProjectListParams,
  "project-list": ProjectListResult,
  "project-get-params": ProjectGetParams,
  "project-get": ProjectGetResult,
  "project-sessions-params": ProjectSessionsParams,
  "project-sessions": ProjectSessionsResult,
  "project-subscribe-params": ProjectSubscribeParams,
  "project-changes-open": ProjectChangesOpen,
  "project-changes-delta": ProjectChangesDelta,
  "project-intent-params": ProjectIntentParams,
  "project-intent": ProjectIntentResult,
  "project-refusal": ProjectRefusal,
  // PJ-4 (H2) — a project's merged figures: one desktop answered, one asleep,
  // one rosetta project held in part (its days left out, its rows kept for
  // this project's sessions), and one day's hours over the same parts.
  "project-figures-params": ProjectFiguresParams,
  "project-figures": ProjectFiguresResult,
  "project-figures-day-params": ProjectFiguresDayParams,
  "project-figures-day": ProjectFiguresDayResult,
  // CO — the compose plane, version 2 (compose.ts): a spark, its doors, and CP-1's verbs
  "compose-spark-record": SparkRecord,
  // item 159 (TH0-Q11 (b)) — the spark's kept record in its own folder (the unsigned body; its signature rides the
  // passthrough), and one carrying a section this build does not know
  "spark-kept-record": SparkKeptRecord,
  "compose-sparks-list": ComposeSparksListResult,
  "compose-sparks-hatch-params": ComposeSparksHatchParams,
  // SA-1 (2026-12-24) — a spark's pin: the ask, and the spark it answers. The record and the list that carry one are
  // `compose-spark-record.pinned` and `compose-sparks-list.pinned`, by the keys above
  "compose-sparks-pin-params": ComposeSparksPinParams,
  "compose-sparks-pin": ComposeSparksPinResult,
  // IOS-12a (PC-D3 A) — your words to a spark, and the send's receipt
  "compose-sparks-say-params": ComposeSparksSayParams,
  "compose-sparks-say": ComposeSparksSayResult,
  // TH-1 — the spark's transcript: each line by its head (one per kind, the person's words from Chat and from the
  // terminal, an uncertain outcome, VibeField's own served tool; a forged line, whose MAC no key of fieldd's made, and
  // a kind this build does not know, both of which parse here and are refused or skipped by their readers), the
  // ticket's ask and answer, and the wire both ways. HR (S17, S18): the spine's `session` line, a ticket from a desktop
  // that writes the spine, and a streamed reply's two frames
  "spark-transcript-line": SparkTranscriptLine,
  "spark-transcript-ticket-params": SparkTranscriptOpenTicketParams,
  "spark-transcript-ticket": SparkTranscriptOpenTicketResult,
  "spark-transcript-open": SparkTranscriptOpen,
  "spark-transcript-frame": SparkTranscriptServerFrame,
  "compose-agents-available": ComposeAgentsAvailableOutput,
  "compose-agents-list": ComposeAgentsListOutput,
  "compose-agent-read": ComposeReadOutput,
  "compose-history-search": ComposeHistorySearchOutput,
  // CP-2's input queue as fieldd keeps it, signed since CP-3 (LEANS P3): the signature rides the passthrough
  "agent-input-queue": AgentInputQueueFile,
  // CP-3 (the person): the held answers of agent_send and agent_spawn, the needs-you queue's items and doors, a
  // notify's frame, and the record fieldd keeps per item (the unsigned body; its signature rides the passthrough)
  "compose-agent-send": ComposeAgentSendOutput,
  "compose-agent-spawn": ComposeAgentSpawnOutput,
  "needs-item": NeedsItem,
  "needs-list": NeedsListResult,
  "needs-answer-params": NeedsAnswerParams,
  "needs-answer-result": NeedsAnswerResult,
  "needs-notices": NeedsNotices,
  "needs-record": NeedsRecord,
  // SP-1e2 — a spark's crews as compose.sparks.crews.subscribe frames them: four members at work, and one ended,
  // one resumed (`continues`). The kept record's crews ride "spark-kept-record", a spawn's crew "agent-session-record",
  // the board's "agent-field-snapshot", and a held spawn's "needs-record" (its launch's `crew`)
  "compose-sparks-crews": ComposeSparksCrewsFrame,
  // IOS-8f — who this desktop's person is: a written face with a name, and the deal with none
  "user-me": UserMeResult,
  // SD-2 — the effective preferences fieldd answers, with Play sounds and a Quiet, and an older daemon's without them
  "app-preferences": AppPreferences,
  // MK-O3D — the community statement's mark, as both of its doors answer it: this desktop has shown it
  "community-statement": CommunityStatement,
  // CP-4a1 — flows: the window's doors' params and answers, the static read, and the two records fieldd keeps (the
  // unsigned body; the signature rides the passthrough). A flow's needs-you items are `needs-item.flow-*`, above.
  "flows-list": FlowsListResult,
  "flows-run-params": FlowsRunParams,
  "flows-run": FlowsRunResult,
  "flows-stop": FlowsStopResult,
  "flows-script-params": FlowsScriptParams,
  "flows-script": FlowsScriptResult,
  "flow-read": FlowRead,
  "flow-approval-record": FlowApprovalRecord,
  "flow-proposal-record": FlowProposalRecord,
  // CP-4a2a — a run's journal: its head, a call, its answer, and that answer forged after it was signed (a line's shape,
  // its MAC the original's: the contract reads the shape, fieldd's journal checks the MAC and the chain)
  "flow-journal-head": FlowJournalHead,
  "flow-journal-line": FlowJournalKnownLine,
  // CP-4a2b — a run's record (13a's §13a.0b): the valid one, and one whose tail a same-uid agent forged (a shape still;
  // the store finds the forgery by the journal's MACs); and one that counts its steps' agents (the slices 7–9 review's
  // F4), the valid one being a record kept before that count
  "flow-run-record": FlowRunRecord,
  // CP-4a2b (13b.3's C8; Q-B6 (a): the verbs' shapes, unserved until CP-4b) — flow_run, flow_read and flow_propose;
  // flow_stop is the window's own pair ("flows-stop")
  "flow-run-input": FlowRunInput,
  "flow-read-input": FlowReadInput,
  "flow-read-output": FlowReadOutput,
  "flow-propose-input": FlowProposeInput,
  "flow-propose-output": FlowProposeOutput,
  // PB-3 — the app API at the app's own address (TS-only: the page's library and fieldd's app door are its sides):
  // who asks, the app, a row, a page of rows, a removal, the one error shape, the live stream's three events, and the
  // data half of a `vibefield.app.json`. Their own rows: app-data.test.ts.
  "app-api-me": AppMe,
  "app-api-app": AppInfo,
  "app-api-row": AppRow,
  "app-api-page": AppDataPage,
  "app-api-removed": AppDataRemoved,
  "app-api-error": AppApiError,
  "app-api-live-hello": AppLiveHello,
  "app-api-live-change": AppLiveChange,
  "app-api-live-status": AppLiveStatus,
  "app-data-manifest": AppDataManifest,
};

// *.vector.json = cross-language crypto vectors, not wire shapes — pinned by their own tests.
const isWireFixture = (f: string) => f.endsWith(".json") && !f.endsWith(".vector.json");

describe("golden fixtures parse (the fixture is the contract)", () => {
  const files = readdirSync(FIXTURES).filter(isWireFixture);
  it("covers every fixture with a schema", () => {
    for (const f of files) {
      const prefix = f.split(".")[0]!;
      expect(SCHEMA_BY_PREFIX[prefix], `no schema mapped for fixture ${f}`).toBeDefined();
    }
    expect(files.length).toBeGreaterThanOrEqual(16);
  });

  for (const f of readdirSync(FIXTURES).filter(isWireFixture)) {
    it(`parses ${f}`, () => {
      const prefix = f.split(".")[0]!;
      const schema = SCHEMA_BY_PREFIX[prefix]!;
      const raw = JSON.parse(readFileSync(join(FIXTURES, f), "utf8"));
      const parsed = schema.safeParse(raw);
      expect(parsed.success, JSON.stringify(parsed.success ? "" : parsed.error.issues)).toBe(true);
    });
  }
});

describe("MA-3f — a serve's response headers ride ServeConfig (DR-D11 (a))", () => {
  const base = { name: "made-app:x", target: { kind: "dir" as const, path: "/made/x" } };
  const csp = { name: "Content-Security-Policy", value: "default-src 'self'" };

  it("takes a bounded list, and a serve with none is the shape every other serve sends", () => {
    const parsed = ServeConfig.safeParse({ ...base, headers: [csp] });
    expect(parsed.success && parsed.data.headers).toEqual([csp]);
    const bare = ServeConfig.safeParse(base);
    expect(bare.success && bare.data.headers).toBeUndefined();
  });

  it("refuses a name a serve may never set and a list past its bound, before the floor sees it", () => {
    const one = (name: string) => ({ name, value: "1" });
    expect(ServeConfig.safeParse({ ...base, headers: [one("Set-Cookie")] }).success).toBe(false);
    expect(ServeConfig.safeParse({ ...base, headers: [one("X\r\nY")] }).success).toBe(false);
    const past = Array.from({ length: SERVE_HEADER_LIMITS.COUNT + 1 }, (_, i) => one(`X-H${i}`));
    expect(ServeConfig.safeParse({ ...base, headers: past }).success).toBe(false);
  });
});

describe("GT-2d — the hello ack wears a provenance label", () => {
  it("carries the build when the floor names it and stays silent when it does not", () => {
    const named = HelloAck.parse({
      contractsVersion: "0.1.0",
      serverKind: "field-native",
      grantedScopes: [],
      nativeBuild: "field-native/0.1.0+dev-4f3a91c07b2e5d68a1c40b93",
    });
    expect(named.nativeBuild).toBe("field-native/0.1.0+dev-4f3a91c07b2e5d68a1c40b93");

    // Additive: a daemon predating GT-2d acks exactly as it always did, and its
    // silence is the tell — never a parse failure.
    const silent = HelloAck.parse({
      contractsVersion: "0.1.0",
      serverKind: "field-native",
      grantedScopes: [],
    });
    expect(silent.nativeBuild).toBeUndefined();
  });

  it("refuses a non-string label rather than coercing one", () => {
    const parsed = HelloAck.safeParse({
      contractsVersion: "0.1.0",
      serverKind: "field-native",
      grantedScopes: [],
      nativeBuild: 20260728,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("TM-1 (MF-1l) — the hello says whether the terminal doors are on the tailnet", () => {
  const floor = {
    contractsVersion: "0.1.0",
    serverKind: "field-native" as const,
    grantedScopes: [],
  };

  it("carries the boolean both ways and keeps absence distinct from false", () => {
    expect(HelloAck.parse({ ...floor, terminalMesh: true }).terminalMesh).toBe(true);
    expect(HelloAck.parse({ ...floor, terminalMesh: false }).terminalMesh).toBe(false);
    // A floor predating the field says nothing — which a reader that needs the
    // distinction must be able to tell from a floor that says "no".
    expect(HelloAck.parse(floor).terminalMesh).toBeUndefined();
  });

  it("refuses a non-boolean rather than coercing one", () => {
    // The field gates a remote-attach path, so a truthy string must never read
    // as `true` on the way in.
    expect(HelloAck.safeParse({ ...floor, terminalMesh: "yes" }).success).toBe(false);
    expect(HelloAck.safeParse({ ...floor, terminalMesh: 1 }).success).toBe(false);
  });
});

describe("TM-2 (F-H3) — the mgmt wire's THIRD serve target, and the routes it carries", () => {
  // The contract described `port` and `dir` while fieldd had been sending
  // `routes` and field-native had been implementing it since TM-2. These rows
  // are the floor's own admission rules (`parse_cell_routes`,
  // field-native/src/mgmt/mesh.rs), restated where the wire is described, so a
  // spec the floor would refuse is refused before it is sent.
  const base = {
    serveId: "terminal",
    name: "terminal",
    listenPort: 9422,
    target: { kind: "routes" as const },
    tls: false,
    allow: ["james@github"],
  };

  it("admits the routes target and its prefix/port pairs", () => {
    const parsed = ServeConfig.safeParse({
      ...base,
      routes: [{ prefix: "/cell/01JCELLBOOT0000000000000004", targetPort: 49152 }],
    });
    expect(parsed.success, JSON.stringify(parsed.success ? "" : parsed.error.issues)).toBe(true);
  });

  it("refuses a relative prefix and a TRAILING SLASH, which never matches at all", () => {
    // measured against the shipped sidecar (TM-2b): `/cell/<boot>/` did not
    // take `/cell/<boot>/control`, and `stripPrefix` then has nothing to act on
    expect(ServeRoute.safeParse({ prefix: "cell/x", targetPort: 49152 }).success).toBe(false);
    expect(ServeRoute.safeParse({ prefix: "/cell/x/", targetPort: 49152 }).success).toBe(false);
    expect(ServeRoute.safeParse({ prefix: "", targetPort: 49152 }).success).toBe(false);
    // the root itself has no trailing slash to refuse, exactly as the floor reads it
    expect(ServeRoute.safeParse({ prefix: "/", targetPort: 49152 }).success).toBe(true);
    expect(ServeRoute.safeParse({ prefix: "/a//b", targetPort: 49152 }).success).toBe(true);
  });

  it("refuses a zero or out-of-range target port", () => {
    // the floor does `u16::try_from` and then refuses 0 — a route to port 0 is
    // a route to nothing
    expect(ServeRoute.safeParse({ prefix: "/a", targetPort: 0 }).success).toBe(false);
    expect(ServeRoute.safeParse({ prefix: "/a", targetPort: 65_536 }).success).toBe(false);
    expect(ServeRoute.safeParse({ prefix: "/a", targetPort: 1.5 }).success).toBe(false);
  });

  it("carries NOTHING else per route — no dir, no fallback, no per-route allow", () => {
    // the narrowness IS the EL7 argument: the worst a compromised fieldd can
    // publish here is another loopback port on a machine it already owns. The
    // tolerant-reader law keeps unknown keys rather than throwing, so what is
    // pinned is that they are not PART of the shape a reader may rely on.
    const parsed = ServeRoute.parse({
      prefix: "/a",
      targetPort: 49152,
      dir: "/etc",
      allow: ["*"],
    }) as Record<string, unknown>;
    expect(Object.keys(ServeRoute.shape)).toEqual(["prefix", "targetPort"]);
    expect(parsed["dir"], "kept, per P3 — but no reader is entitled to it").toBe("/etc");
  });

  it("leaves the other two targets exactly as they were", () => {
    expect(
      ServeConfig.safeParse({ name: "product", target: { kind: "port", port: 3000 } }).success,
    ).toBe(true);
    expect(ServeConfig.safeParse({ name: "a", target: { kind: "dir", path: "/x" } }).success).toBe(
      true,
    );
    expect(ServeConfig.safeParse({ name: "a", target: { kind: "nope" } }).success).toBe(false);
  });
});

describe("Item 192 (RV #6) — a stop names ONE census: the floor's sessions or fieldd's own runs", () => {
  it("refuses a stop that carries both: the floor's census already covers every PTY that holds an agent", () => {
    const both = SystemShutdownParams.safeParse({
      reason: "update",
      native: { stop: true, sessions: ["01JA7SESSIONAAAAAAAAAAAAAA"] },
      agents: { runs: ["01JA7RUNAAAAAAAAAAAAAAAAAA"] },
    });
    expect(both.success).toBe(false);
  });

  it("takes each alone, and a run list at census zero; a run id is never empty", () => {
    const plain = SystemShutdownParams.safeParse({ reason: "update", agents: { runs: [] } });
    expect(plain.success).toBe(true);
    const native = SystemShutdownParams.safeParse({ native: { stop: true, sessions: [] } });
    expect(native.success).toBe(true);
    expect(SystemShutdownParams.safeParse({ agents: { runs: [""] } }).success).toBe(false);
  });

  it("the census names each run by the id fieldd re-checks, with the agent's label the box lists", () => {
    const raw = JSON.parse(
      readFileSync(join(FIXTURES, "system-shutdown-census-result.valid.json"), "utf8"),
    );
    expect(SystemShutdownCensusResult.parse(raw).runs).toEqual([
      {
        runId: "01JA7RUNAAAAAAAAAAAAAAAAAA",
        sessionId: "01JA7SESSIONAAAAAAAAAAAAAA",
        title: "codex",
        cwd: "/Users/me/Projects/vibe-field",
        agent: "Codex",
      },
    ]);
    // a run without its agent's label is no row the box can name
    const unnamed = { runs: [{ runId: "01JA7RUNAAAAAAAAAAAAAAAAAA" }] };
    expect(SystemShutdownCensusResult.safeParse(unnamed).success).toBe(false);
  });
});

describe("CP-4a2b (13a's D11) — a step's answer cut short, journaled, reads back through the journal's own reader", () => {
  it("reads flow-journal-line.answer-cut as its known line: its fields whole, its text cut, and `cut` kept", () => {
    const file = join(FIXTURES, "flow-journal-line.answer-cut.json");
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    expect(flowJournalLineOf(raw)).toMatchObject({
      kind: "answer",
      seq: 3,
      call: 1,
      value: {
        text: "Reviewed the diff: no blocking findings, and the parser's",
        verdict: "clean",
        n: 2,
      },
      cut: true,
    });
  });
});

describe("P3 — tolerant reader", () => {
  it("passthrough preserves unknown fields end-to-end", () => {
    const raw = JSON.parse(readFileSync(join(FIXTURES, "hello.unknown-field.json"), "utf8"));
    const parsed = Hello.parse(raw);
    // unknown fields survive the parse (removal would be silent data loss at proxies)
    expect((parsed as Record<string, unknown>)["futureField"]).toEqual(raw.futureField);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(raw);
  });
});
