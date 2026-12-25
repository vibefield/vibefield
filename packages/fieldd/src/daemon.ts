import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  AGENT_SPEND,
  type AgentCatalogEntry,
  AgentCatalogParams,
  AgentInterruptParams,
  AgentKind,
  type AgentLastRunForgetResult,
  type AgentLastRunResult,
  AgentModelsParams,
  AgentPauseParams,
  AgentRecordedLanesParams,
  AgentResumeParams,
  AgentSpawnParams,
  AgentSpendParams,
  AgentSubscribeParams,
  AgentSwitchModelParams,
  AgentsExtensionsActParams,
  AgentsExtensionsAddParams,
  AgentsExtensionsAddSkillParams,
  AgentsExtensionsCatalogParams,
  AgentsExtensionsCheckParams,
  AgentsExtensionsListParams,
  AgentsExtensionsPlanParams,
  AgentsExtensionsPlanSkillParams,
  AgentsExtensionsPlanSourceParams,
  AgentsExtensionsSignInParams,
  AgentsExtensionsSubscribeParams,
  AgentsExtensionsTerminalParams,
  AgentsInstallsParams,
  AgentsProfileSetsCreateParams,
  AgentsProfileSetsDeleteParams,
  AgentsProfileSetsDiscardParams,
  AgentsProfileSetsListParams,
  AgentsProfileSetsRevealParams,
  AgentsProfileSetsUpdateParams,
  AgentsProfilesCreateParams,
  AgentsProfilesDeleteParams,
  AgentsProfilesListParams,
  AgentsProfilesLoginParams,
  AgentsProfilesVerifyParams,
  AgentsReleasesParams,
  AgentsRevealParams,
  AgentsSetActiveParams,
  AgentsUpdateParams,
  AgentsUpdateStopParams,
  AgentsUsageParams,
  APP_PREFERENCE_KEYS,
  APP_PREFERENCE_SET_EXPECTED,
  APP_PUBLISH,
  APP_WINDOW,
  AppPreferenceSetParams,
  ARTIFACT_LIMITS,
  type ArtifactIconDealPageRefusal,
  ArtifactIconDealParams,
  type ArtifactIconDealResult,
  ArtifactMarkParams,
  type ArtifactMarkResult,
  ArtifactMarkTargetParams,
  type ArtifactMarkTargetResult,
  ArtifactOpenParams,
  ArtifactOpenResult,
  ArtifactPublishParams,
  ArtifactPublishV2Params,
  ArtifactRefreshPreviewParams,
  ArtifactRevealParams,
  type ArtifactRevealResult,
  ArtifactUnpublishParams,
  ArtifactUpdateParams,
  ArtifactVersionDropOlderParams,
  ArtifactVersionDropParams,
  ArtifactVersionShowParams,
  ArtifactVersionsParams,
  type ArtifactView,
  appVersionOfBuildId,
  artifactDealtIconUrl,
  artifactRootUrlClaim,
  bulkIdOf,
  type CallerContext,
  CONTRACTS_VERSION,
  ComposeSparksCrewsSubscribeParams,
  ComposeSparksHatchParams,
  ComposeSparksHistoryClearParams,
  ComposeSparksHistoryParams,
  ComposeSparksListParams,
  ComposeSparksOpenParams,
  ComposeSparksSayParams,
  type ComposeSparksSayResult,
  createAgentCatalogReaders,
  DEALT_ICON,
  DEVICE_LIMITS,
  DEVICE_RESTART,
  DeviceGetParams,
  DeviceRenameParams,
  type DiagnosticsLastExitResult,
  DocCreateParams,
  DocDeleteParams,
  DocHoldersParams,
  type DocHoldersResult,
  type DocListResult,
  DocOpenParams,
  type DocOpenResult,
  DocRenameParams,
  DocSetSyncIntentParams,
  HISTORY_KEPT_MOMENT,
  IdempotencyKey,
  INDEX_MESH,
  INDEX_RECENT_DEFAULT_LIMIT,
  INDEX_STATUS_FEED,
  INDEX_TAILNET_LIMITS,
  INDEX_TIMELINE,
  IndexActivityParams,
  IndexAppsCatalogSubscribeParams,
  IndexAppsParams,
  type IndexAppsResult,
  IndexAppsSubscribeParams,
  IndexArtifactEntry,
  type IndexArtifactEntryRow,
  IndexArtifactsParams,
  IndexArtifactsResult,
  IndexBulksClearParams,
  IndexBulksParams,
  IndexCatalogSubscribeParams,
  IndexChangesSubscribeParams,
  IndexClearParams,
  IndexEnrollParams,
  IndexProjectDayParams,
  IndexProjectParams,
  IndexProjectsParams,
  IndexRecentParams,
  IndexRetireParams,
  IndexSearchParams,
  type IndexSearchResult,
  IndexSessionParams,
  IndexSessionSubscribeParams,
  IndexSessionsParams,
  type IndexStatus,
  IndexTimelineParams,
  isAgentResumeRun,
  isAlwaysInstalled,
  KvDeleteParams,
  KvGetParams,
  KvListParams,
  KvSetParams,
  LAYOUT,
  LegacyArtifactPublishParams,
  LOG_STREAMS,
  MADE_APP_LIMITS,
  MADE_APP_OPEN,
  MadeAppAvailability,
  METHODS,
  type MeshSyncPosture,
  MONITOR_AUDIENCE,
  madeAppPreviewUrl,
  NATIVE_SUPERVISION,
  NativeDoorInfoResult,
  type NativeHealth,
  type NativeLastExit,
  type NativeLinkHealth,
  type NativeLinkState,
  type NativeRestartReason,
  NeedsAnswerParams,
  NeedsItem,
  NeedsListParams,
  NeedsSubscribeParams,
  needsOutcomeOf,
  type PhoneEvidence,
  PluginsDisableParams,
  PluginsEnableParams,
  PluginsGetParams,
  PluginsGrantsSetParams,
  PluginsInstallCommitParams,
  PluginsInstallDiscardParams,
  PluginsInstallParams,
  PluginsInstallPrepareParams,
  type PluginsInstallPrepareResult,
  PluginsOpenRendererSessionParams,
  type PluginsOpenRendererSessionResult,
  PluginsPegboardSetParams,
  PluginsReloadParams,
  PluginsResolveModuleParams,
  PluginsUninstallParams,
  PORTS,
  PROJECT_DOORS,
  type Principal,
  ProcessStatParams,
  type ProcessSubEvent,
  type ProductInfo,
  ProjectFiguresDayParams,
  ProjectFiguresParams,
  ProjectGetParams,
  ProjectIntentParams,
  ProjectListParams,
  ProjectSessionsParams,
  ProjectSubscribeParams,
  PUBLIC_SHARE,
  RendererParticipantIdentity,
  type RestartScheduled,
  ROWS,
  SCOPES,
  type Scope,
  SETTINGS_DOC_SECTIONS,
  SETUP_STEPS,
  SettingsGetParams,
  SettingsResetParams,
  SettingsSetParams,
  SettingsSubscribeParams,
  SetupAnswerParams,
  SetupHideParams,
  SetupMomentParams,
  SetupTutorialParams,
  ShareParams,
  ShellDialogPickFolderParams,
  type ShellDialogPickFolderResult,
  ShellLinkUrl,
  type ShellOpenAppWindowParams,
  ShellOpenExternalParams,
  type ShellOpenExternalResult,
  SOCKETS,
  SparkSummary,
  START_WAIT,
  STORES,
  StorageCacheClearParams,
  type StorageCacheClearResult,
  StorageDetailParams,
  StorageUsageParams,
  type SystemHealthV1,
  SystemNativeRestartParams,
  type SystemNativeRestartResult,
  SystemShellAppsInstalledParams,
  type SystemShellAppsInstalledResult,
  type SystemShellAttachResult,
  SystemShellLeaveParams,
  type SystemShellLeaveResult,
  SystemShellUpdateChecksParams,
  type SystemShutdownCensusResult,
  SystemShutdownParams,
  TERMINAL_INVENTORY_REFUSALS,
  type TerminalConfigDocument,
  TerminalConfigExportRequest,
  type TerminalConfigExportResult,
  type TerminalConfigImportResult,
  TerminalConfigReadParams,
  type TerminalConfigRevealResult,
  TerminalConfigValidateParams,
  type TerminalConfigValidation,
  TerminalConfigWriteParams,
  type TerminalConfigWriteResult,
  type TerminalCreateOpenResponse,
  TerminalCreateParams,
  type TerminalListResult,
  TerminalReleaseParams,
  TerminalRenewAttachParams,
  type TerminalRosterResult,
  type TerminalRuntimeSessionsResult,
  TerminalSchemeSetParams,
  type TerminalSchemeSetResult,
  TerminalSessionParams,
  TerminalTakeGeometryParams,
  UserLinkBeginParams,
  UserLinkLogsParams,
  WorkspaceFileActionParams,
} from "@vibefield/contracts";
import type { AuditHealthV1 } from "@vibefield/contracts/diagnostics";
import type { LoggingHealthV1 } from "@vibefield/contracts/logging";
import type { WsCtor } from "@vibefield/fieldd-client";
import {
  createNodeLogging,
  createNoopLogger,
  createPrivateDir,
  durableRenameSync,
  type Logger,
  type NodeLogging,
  PluginLogRouter,
  pluginLogProvenance,
} from "@vibefield/logging";
import { projectPluginAuthority } from "@vibefield/plugin-runtime";
// the bare wire number (RO-4): the client entry is a DOM program, and fieldd
// needs only the version its supervisor holds a spawned rosettad to
import { PROTOCOL_VERSION as ROSETTA_PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { localCaptureReference } from "@vibefield/users";
import { AgentBriefings } from "./agent-briefing";
import {
  agentContext,
  type ContextSources,
  keepRecordedContext,
  recordedContext,
} from "./agent-context";
import {
  agentListFor,
  boardFloor,
  clipRecordedLanes,
  createFieldSubscription,
  folderNameOf,
  malformedBoardAsk,
  projectFieldRow,
  refuseBoardAsk,
  routedBoardAsk,
  wireRecordedLanes,
} from "./agent-field";
import {
  type AgentGatewayOptions,
  AgentGatewayService,
  type ShellIntegration,
} from "./agent-gateway";
import { DEFAULT_SEARCH_LIMIT, IndexService } from "./agent-index";
import { AgentInputQueues, RESTARTED } from "./agent-input-queue";
import { LastRunKeeper, modelBoardSource } from "./agent-last-run";
import { createModelSubscription, createRemoteSubscription } from "./agent-model-board";
import { type AgentMonitorService, createAgentMonitorService } from "./agent-monitor";
import { AgentRuntimeService, type AgentRuntimeServiceOptions } from "./agent-runtime";
import { type AgentScreens, createAgentScreens } from "./agent-screens";
import { clipSpend, createAgentSpend, peerSpend } from "./agent-spend";
import { type AccountUsagePollOptions, AccountUsageService } from "./agent-usage";
import { AgentWaker, hearsWords, isIdleRow } from "./agent-waker";
import { carryUnlinkedAppData } from "./app-data-carry";
import { createAppDataPlane, servedAppDataApps } from "./app-data-plane";
import {
  COMMUNITY_SWITCH_DRAWN,
  DEFAULT_APP_PREFERENCES,
  effectiveAppPreferences,
  resolveSyncIntent,
} from "./app-preferences";
import { AppsInstalled } from "./apps-installed";
import { InstalledAppsFollow } from "./apps-installed-follow";
import { ArtifactService, type ArtifactServiceHealth } from "./artifact-service";
import {
  type AuditMutation,
  type AuditMutationOutcome,
  AuditService,
  AuditUnavailableError,
  type AuditWriterTestHooks,
} from "./audit-service";
import { BoardPictures } from "./board-pictures";
import { BoardPicturesDoor } from "./board-pictures-door";
import {
  ensureNativeSocketDir,
  nativeAlive,
  nativeEndpoint,
  nativeMgmtEndpoint,
  noteSocketAliasParent,
  splitPathList,
} from "./boot-env";
import { keepCrashNote, takeCrashNote } from "./crash-note";
import type { FielddCustody } from "./custody-handoff";
import { CustodyMarks } from "./custody-marks";
import { runStopSteps, type StopStep, stopFailure } from "./daemon-stop";
import { DealtIconRefusal, DealtIconService } from "./dealt-icons/service";
import { openSwarmReplay } from "./debug/swarm-replay";
import { DeviceRemoval } from "./device-removal";
import {
  canonicalTailnetDnsName,
  DeviceService,
  localDeviceIdAt,
  type PhoneSeen,
  phoneAtHello,
} from "./device-service";
import { DiagnosticsService } from "./diagnostics-service";
import { DocLane } from "./doc-lane";
import { DocumentService } from "./doc-service";
import { DocSyncService, docHostPeers, isDocHostPeer, type LaneInfo } from "./doc-sync";
import { EgressRoutes, type EgressRoutesPort, FloorEgress, resolveEgressPath } from "./egress";
import { EgressCellRewriter } from "./egress-cell-rewriter";
import { EndpointService } from "./endpoint-service";
import { FederatedSubscriptionManager } from "./federated-subs";
import { hearFloorExits } from "./floor-exit";
import { platformOsWaits } from "./floor-os-waits";
import {
  FREEWAY_SERVE_ID,
  FreewayApprover,
  FreewayFloor,
  FreewayServeDriver,
  freewayDeclaration,
} from "./freeway";
import { grantedScopesOf } from "./granted-scopes";
import { admitHistoryWindow, ClearedSessions, wireHistory } from "./history-doors";
import { clipActivity, createActivityReader, monitorHistoryPort } from "./index-activity";
import { IndexApps, newestOf } from "./index-apps";
import { type AppProjectJoin, AppsMesh } from "./index-apps-mesh";
import { IndexCatalog } from "./index-catalog";
import { IndexTicketForwarding } from "./index-forward";
import { IndexMesh } from "./index-mesh";
import { IndexRecord, type IndexRecordEnv } from "./index-record";
import { RemnantSweep } from "./index-remnant";
import { INDEX_SERVE_ID, IndexServeDriver, IndexTicketMinter, indexPlaneLive } from "./index-serve";
import { IndexSetsLive } from "./index-sets-live";
import { IndexStatusFeed } from "./index-status-feed";
import { IndexTailService } from "./index-tail";
import { checkThreadsCaller, createThreadsPager } from "./index-threads";
import { InstallSetReconciler } from "./install-reconciler";
import { OutboundLaneIdAllocator } from "./lane-id";
import {
  carryLocalProjects,
  DocHoldersService,
  LibraryDocService,
  systemAccount,
  systemDocId,
} from "./library-doc";
import { LinkService, otherUserLinks } from "./link-service";
import {
  artifactIntentKey,
  MadeAppKeptIntents,
  madeAppKeptFull,
  madeAppKeptKey,
} from "./made-app-intents";
import {
  type MadeAppExporter,
  MadeAppService,
  type MadeAppServiceHealth,
  type MadeAppViewBuilder,
  prepareMadeAppRoots,
  rosettaMadeAppExporter,
} from "./made-app-service";
import { McpService } from "./mcp-service";
import {
  type BoardDelta,
  type BoardProjection,
  type LocalBoard,
  type LocalBoardSnapshot,
  MeshBoard,
} from "./mesh-board";
import { MESH_BUS_CARRIES_CONTENT } from "./mesh-bus";
import { MeshClient, meshNodeUp, type ServeSpec, type ServeState } from "./mesh-client";
import { MeshLaneLink } from "./mesh-lane";
import { MeshStream } from "./mesh-stream";
import { NativeLink, RpcCallError, reconnectDelayMs } from "./native-link";
import {
  type FloorCensus,
  type FloorOfRecord,
  type NativeSupervisionTimings,
  NativeSupervisor,
  UNKNOWN_FLOOR_CENSUS,
} from "./native-supervisor";
import { DeskObjects } from "./objects/desk-objects";
import { boardKnownIn, registerObjectDoors } from "./objects/doors";
import { type DeskKind, deskKinds } from "./objects/kinds";
import { SparkStarts } from "./objects/spark-starts";
import { createPluginStickerShelf } from "./objects/stickers";
import { ObjectsStore } from "./objects/store";
import { OwnVitals } from "./own-vitals";
import { PeerLink } from "./peer-link";
import { placeFolderOf } from "./place-folder";
import type { InstalledPluginArtifactSelection } from "./plugin-artifact-store";
import { PluginCatalogService } from "./plugin-catalog";
import { CommunityHold, communityGate } from "./plugin-community-hold";
import { CommunityStatementMark } from "./plugin-community-statement";
import {
  COMMUNITY_SWITCH_CLOSED,
  type PreparedRegistryInstall,
  RegistryInstallService,
} from "./plugin-install";
import { InstallCards } from "./plugin-install-cards";
import { verifyInstalledRevision } from "./plugin-installed-verify";
import { PluginModuleAuthority } from "./plugin-modules";
import { PluginRegistryService } from "./plugin-registry";
import { PluginRuntimeDiagnostics } from "./plugin-runtime-diagnostics";
import { PluginSettingsService, type SecretStore } from "./plugin-settings";
import { PluginKvStore } from "./plugin-storage";
import {
  UPDATE_ASKS_MORE,
  UPDATE_CARD_MOVED,
  type UpdateCardBasis,
  updateAsksFor,
  updateCardMoved,
} from "./plugin-update-asks";
import type { PluginUpdateDeadlines } from "./plugin-update-coordinator";
import { PluginUpdateManager } from "./plugin-update-manager";
import { PluginUpdateTransport } from "./plugin-update-transport";
import { PresenceRoomRouter } from "./presence-room";
import { PriceBook } from "./price-book";
import { MCP_STDIO_CHILDREN, ProcessService, spawnMcpStdio } from "./process-service";
import { ProductApi } from "./product-api";
import { ProfileDraftsStore } from "./profile-drafts";
import { createProjectIdentityStore } from "./project-identity";
import { atFloor, wholeValueDoor } from "./projection";
import { KeyJournal } from "./projects/key-journal";
import { PlaceScanner } from "./projects/place-scanner";
import {
  admitProjectReader,
  admitProjectWriter,
  ProjectDoors,
  parseProjectAsk,
  readsProjects,
} from "./projects/project-doors";
import { ProjectGroups } from "./projects/project-groups";
import { ProjectRecords, projectIntentWriter } from "./projects/project-records";
import { PublishService, publishedWithProject } from "./publish-service";
import { NO_EGRESS, type RemoteCellRewriter } from "./remote-cell-rewriter";
import {
  ROSETTAD_UNCONFIGURED,
  type RosettadHealth,
  RosettadSupervisor,
  type RosettadSupervisorOptions,
} from "./rosettad-supervisor";
import {
  type PluginServiceLogRecord,
  ServiceHost,
  type ServiceHostCensus,
  type ServiceLeaseObservation,
} from "./service-host";
import { ServiceRegistry } from "./service-registry";
import { SessionMarks } from "./session-marks";
import { SettingsDocService } from "./settings-doc";
import { SetupLedgerStore } from "./setup-ledger";
import { ShareService } from "./share-service";
import {
  appBundleOf,
  fileRelaunchLog,
  relaunchFromBundle,
  type SHELL_ABSENCE,
  ShellAbsence,
} from "./shell-absence";
import { ShellLease } from "./shell-lease";
import { SparkSpine, withSpine } from "./spark-spine";
import { SparkTranscriptRecorder, SparkTranscripts } from "./spark-transcripts";
import {
  logsAndReports,
  previews as previewsCache,
  storageCacheClear,
  temporaryFiles,
} from "./storage-cache-clear";
import { storageDetail } from "./storage-detail";
import { storageReports } from "./storage-usage";
import { profileHomes } from "./store-homes";
import { createSurfaceService } from "./surface-service";
import { oweSyncQuestion } from "./sync-question";
import { peerAnswerBytes, tailnetRowLimit } from "./tailnet-rows";
import { runtimeProfileBinding, TerminalBindingStore } from "./terminal-bindings";
import { isSelfTailnetPrincipal } from "./terminal-grants";
import { createTerminalLinkDoor } from "./terminal-links";
import { TerminalSchemeStore } from "./terminal-scheme";
import {
  cellEndpointsFrom,
  publishedTerminalRoutes,
  serveAllowGlob,
  TERMINAL_SERVE_ID,
  TerminalServeDriver,
} from "./terminal-serve";
import {
  type TerminalInventoryTimings,
  type TerminalProfileBinding,
  TerminalService,
  type TerminalServiceOptions,
} from "./terminal-service";
import { TokenService } from "./token-service";
import { composeProjects, ToolPlaneService } from "./tool-plane";
import { crewFactsOf, SparkCrews } from "./tool-plane/crews";
import { PagesStills } from "./tool-plane/rooms/pages/stills";
import { pagesRunsOf } from "./tool-plane/rooms/pages/verbs";
import { sparkSpawn } from "./tool-plane/rooms/talk/spawn";
import type { TalkDeps, TalkSession } from "./tool-plane/rooms/talk/verbs";
import { NeedsQueue, type NeedsRun } from "./tool-plane/rooms/you/queue";
import { NeedsStore } from "./tool-plane/rooms/you/store";
import { sessionName } from "./tool-plane/rooms/you/words";
import {
  admitSparkActor,
  admitSparkReader,
  type DesktopAsk,
  mergeAtHome,
  SayReceipts,
} from "./tool-plane/spark-doors";
import { SparkKeptStore } from "./tool-plane/spark-kept";
import { registerSparkPinDoors } from "./tool-plane/spark-pins";
import { SparkStore } from "./tool-plane/sparks";
import { sparkTranscriptForwardVia } from "./transcripts/forward";
import { type TranscriptHostLaunch, transcriptHostLaunchSpec } from "./transcripts/launch";
import { TRANSCRIPT_SERVE_ID, TranscriptServeDriver } from "./transcripts/serve";
import { TranscriptHostSupervisor, type TranscriptHostTimings } from "./transcripts/supervisor";
import { SparkTranscriptTickets } from "./transcripts/tickets";
import { userMe } from "./user-me";
import { routeAuthority } from "./vault/route-lease";
import { VitalsIncidents } from "./vitals-incidents";
import { VitalsProfiler } from "./vitals-profile";
import { type VitalsNamedProcess, VitalsService } from "./vitals-service";
import { mcpServerVitalsRows, pluginProcessVitalsRows, terminalVitalsRows } from "./vitals-sources";
import type { BrowseFacts } from "./workspace/browse-exports";
import type { FilesHostLaunch } from "./workspace/launch";
import { WorkspacePicker } from "./workspace/picker";
import { createWorkspaceService, type WorkspaceService } from "./workspace/service";
import type { FilesHostHealth, FilesHostTimings } from "./workspace/supervisor";
import { workspaceError } from "./workspace/tickets";

// fieldd bootstrap (design-02 §3.6, P0 slice): tokens → NativeLink (pair +
// health subscription) → ProductAPI listen → run files → ready. SUPERSEDED is
// fatal for this product plane: the API stops immediately (never a zombie
// serving cached truth). Bootstrap is transactional: any failure after pairing
// releases the native single-client slot before rejecting.
//
// Track A adds the shell bootstrap contract: after listen, fieldd writes
// <dataDir>/fieldd/run/shell.token (0600, all scopes — the shell is the trusted
// root that mints narrower per-window tokens via system.mintWindowToken) and
// product.json (port/pid/bootId discovery metadata for adopt-or-spawn, and the
// floor this fieldd is linked to, rewritten whenever that floor changes).
//
// OB custody (contracts custody.ts; custody-handoff.ts) — that paragraph is the `files` level, and it stands for every
// fieldd handed nothing. A fieldd its spawner handed custody (`SealedFielddConfig`) is `sealed`: it writes no
// shell.token and mints no shell bearer, its shell pairs by MAC at the door (shell-pairing.ts), and product.json says
// which level this is. Nothing reads the level back from a file: it is what this process was handed, or was not.

/** DS-5d — how long a stopping fieldd waits for the holders ledger's last
 * write before it goes on without it (M176 item 7): the supervisor's default
 * TERM grace, and the bound the egress drain beside it already keeps. */
export const DOC_HOLDERS_STOP_MS = 2_000;

export interface FielddConfig {
  storage?: ReturnType<typeof import("./vault/adapters").storageFor>;
  dataDir: string;
  /** AL-5 (AL-D8) — how this fieldd relaunches the app after an unplanned exit that left sessions; undefined = derived
   * from its own path (a packaged fieldd inside the .app), null = never. Tests inject a recorder. */
  shellRelaunch?: (() => Promise<boolean>) | null;
  /** AL-5 — the orphan bound's timings, scaled down by tests (`SHELL_ABSENCE` in shell-absence.ts) */
  shellAbsenceTimings?: Partial<Record<keyof typeof SHELL_ABSENCE, number>>;
  controlPort?: number; // default 0 = ephemeral (UA-D12; product.json records the actual)
  // default 0 = ephemeral; bin.ts supplies PORTS.FIELDD_WS_DATA for the real
  // launch. Kept ephemeral-by-default so parallel test daemons never collide on
  // a fixed port — the bound port always travels in doc.open's laneUrl anyway.
  dataPort?: number;
  allowedOrigins?: string[];
  /** Invoked after fatal teardown has closed process-owned evidence. The
   * standalone host may terminate the process from this callback. */
  onFatal?: (reason: string) => void;
  /** C5 test seam: the ws-ctor PeerLink dials peers with (tests inject a
   * sidecar-simulating wrapper — secret path + identity headers). */
  peerWebSocket?: WsCtor;
  /** TC-S2 test seam: the terminal cell-birth wait budget (production
   * defaults to the cell's genned hello deadline). */
  terminalBirthWaitMs?: number;
  /** Item 121 test seam: the route snapshot class placement reads
   * (`TerminalServiceOptions.classRoutes`; production: the snapshot itself). */
  terminalClassRoutes?: TerminalServiceOptions["classRoutes"];
  /** IL-D4 test seam: fieldd's own half of the inventory bound, over
   * `TERMINAL_INVENTORY` (a row runs a 10 s bound in a fraction of a second).
   * The tick bound it shares with the supervision is `nativeSupervisionTimings`'
   * `TICK_STALE_MS`. */
  terminalInventoryTimings?: Partial<Pick<TerminalInventoryTimings, "staleMs" | "sampleMs">>;
  /** DS-5d test seam: the bound on the holders ledger's last write at stop
   * (`DOC_HOLDERS_STOP_MS` by default). */
  docHoldersStopMs?: number;
  /** Item 486 test seam: the stop throws a test error at this step (`STOP_STEPS`). A code seam: no
   * environment variable reaches it. */
  stopFaultAt?: StopStep;
  /** Item 430 test seam: the bound on an unseen node's pass at the door
   * (`DEVICE_LIMITS.UNSEEN_NODE_PASS_MS` by default). */
  unseenNodePassMs?: number;
  /** DS-4 seam: how a terminal ticket forwarded from another desktop becomes
   * doors a window here dials (`TerminalServiceOptions.remoteCellRewriter`).
   * Absent = production's `EgressCellRewriter` (DS-1b, 2026-10-01): one egress
   * route per owner desktop to its cell serve, both doors re-homed onto its
   * loopback listener; it answers UNAVAILABLE `egress_unavailable` while the
   * floor's sidecar predates RFC 026. (Before DS-1b, absent was `NO_EGRESS`.) */
  terminalRemoteCellRewriter?: RemoteCellRewriter;
  /** AR-7d test seam: what a free shell this daemon births adds to its
   * environment (`TerminalServiceOptions.shellIntegration`). Production
   * answers from the gateway service (AR-7b) through `shellIntegrationRef`. */
  terminalShellIntegration?: (shell: string) => Record<string, string> | undefined;
  /** SB-2 test seam: how a shell born under an Agent Profile is bound
   * (`TerminalServiceOptions.profileBinding`). Production answers from the
   * agent runtime (`runtimeProfileBinding`, terminal-bindings.ts). */
  terminalProfileBinding?: (profileSet: string) => Promise<TerminalProfileBinding>;
  /** pid of a field-native the caller spawned: the supervisor's first floor of
   * record, which product.json names until a respawn or the floor's hello ack
   * names another (`NativeSupervisor.recordedFloorPid`) */
  nativePid?: number;
  /** TC-D1 — re-runs the caller's spawn (bin.ts's exact env composition) so
   * the supervisor can respawn a dead floor. Absent = adopted/external floor:
   * no respawn authority, and the supervisor says so instead of guessing. */
  nativeSpawner?: () => number | undefined;
  /** WG-D1 test seam: the floor supervision's timings, over NATIVE_SUPERVISION
   * (the kill matrix runs the wedge ladder's rows in seconds, not minutes). */
  nativeSupervisionTimings?: Partial<NativeSupervisionTimings>;
  /** AR-0 — the rosettad binary to supervise for this user's agent index
   * (FIELDD_ROSETTAD_BIN). Absent or empty = no index daemon; health says so. */
  rosettadBin?: string;
  /** AR-0 test seam: how the index daemon is spawned (the kill matrix's
   * scripted rosettad); production spawns `rosettadBin` directly. */
  rosettadSpawn?: RosettadSupervisorOptions["spawnProcess"];
  /** AR-1 test seam: the home rosettad's discovery scans (`--home`).
   * Production passes the OS user's own home, explicitly (topology R7). */
  rosettadHome?: string;
  /** 2026-12-22 test seam: where the published prices are read (default: `PRICE_BOOK_URL`). */
  priceBookUrl?: string;
  /** F1 (thinking-freeway.md v0.3 §4.3) — the owner's word on off-device terminals over the
   * freeway (`exposure.terminals`; today's `FIELD_NATIVE_TERMINAL_MESH`, moved into fieldd's
   * policy). ON unless this says `false`, per the bump's interim ruling; off, the host refuses the
   * terminal kinds `KIND_NOT_SERVED`. A code seam: no environment variable reaches it. */
  freewayTerminals?: boolean;
  /** SP-3 — publish rosettad's loopback listener on the tailnet as ONE serve
   * on `PORTS.INDEX_SERVE` (the route-per-process driver's second user,
   * index-serve.ts). OFF unless set, and nothing sets it: bin.ts passes no
   * value and no environment variable reaches it, because the pinned rosettad
   * verifies no credential (RO-1/RO-10 unmerged) — a serve here would put every
   * transcript one same-login node away. DS-7's pin move, which starts rosettad
   * with RO-1's bearer and RO-10's grant key, turns it on by a code edit. Tests
   * set it to witness the driver.
   * *AR-8b (2026-10-03): that edit is made. The direct plane — this serve and
   * `index.openTicket`'s mint — is ON unless this says `false`, and stands only
   * on a generation whose ready line says it enforces a bearer and verifies
   * grants (`indexPlaneLive`). Still no environment variable reaches it; `false`
   * is a code seam whose answer is `direct-plane-off`, never a silent blank.* */
  indexDirectPlane?: boolean;
  /** AR-8b test seam: the life of a minted index grant (production:
   * `INDEX_TICKET.TTL_MS`), so a row can watch one expire. */
  indexTicketTtlMs?: number;
  /** DS-7 test seam: the egress routes a forwarded index ticket rides to its
   * owner's index serve (`IndexTicketForwarding`). Absent = production's
   * `EgressRoutes`, the same port the terminal rewriter rides. */
  indexEgressRoutes?: EgressRoutesPort;
  /** DS-6 test seams: the history catalog's cadences (the epoch, the
   * re-snapshot and batch windows, the reconnect backoff, the journal and page
   * budgets) and the digest heartbeat its peer subscribers hear. Production
   * takes INDEX_MESH's and ROWS' numbers. */
  /** DS-6 test seams: the aggregator's cadences (the search fan-out budget,
   * the stale horizon, the persist interval, the replica's delta floor and
   * re-attach backoff, the change pings' floor). Production takes INDEX_MESH's
   * numbers. */
  indexMesh?: {
    searchTimeoutMs?: number;
    staleAfterMs?: number;
    persistIntervalMs?: number;
    replicaMinIntervalMs?: number;
    retryMinMs?: number;
    retryMaxMs?: number;
    changesMinIntervalMs?: number;
  };
  indexCatalog?: {
    epoch?: string;
    resnapshotMs?: number;
    batchMs?: number;
    reconnectMinMs?: number;
    reconnectMaxMs?: number;
    journalDepth?: number;
    pageBytes?: number;
    digestIntervalMs?: number;
  };
  /** MA-3e test seams: the `apps` table's walk and re-read (index-apps.ts). Production takes
   * INDEX_MESH.META_RESNAPSHOT_MS and MADE_APP_LIMITS. The replica of every peer's apps table
   * (`AppsMesh`) takes `indexMesh`'s cadences above, the history's own, and its peer door's
   * heartbeat is `indexCatalog.digestIntervalMs`, as the catalog door's is. */
  indexApps?: {
    resnapshotMs?: number;
    walkPage?: number;
    walkRestarts?: number;
    rowCap?: number;
    rereadPage?: number;
    rereadDelayMs?: number;
    rereadMinIntervalMs?: number;
  };
  /** MA-3e test seams: the made-app service (made-app-service.ts). `exporter` stands in for
   * rosetta's export (RO-32; the default calls it since MA-3f) and `view` for the files worker's
   * build; `openWaitMs` is the open's bounded wait for its listener's URL
   * (MADE_APP_LIMITS.OPEN_WAIT_MS). */
  madeApps?: {
    exporter?: MadeAppExporter;
    view?: MadeAppViewBuilder;
    openWaitMs?: number;
  };
  /** AR-2 — the VibeField ROOT above this user's root: the machine scope
   * (`LAYOUT.MACHINE_DIR`, AR-D15) hangs off it. Absent = no machine scope
   * (embedded and unit daemons): the distribution doors that would write it
   * refuse honestly. bin.ts derives it from the layout (`rootAboveUserRoot`). */
  vibefieldRoot?: string;
  /** AR-2 test seams: the PATH the agent install inventory searches, and the
   * fetch the release detectors use. Production: the process PATH, global fetch.
   * Setting the search path also isolates the home the inventory searches each
   * provider's install directories under (`agentInstallHome`, puppeteer 0.3.1). */
  agentSearchPath?: string;
  /** RV item 354 (F1) — a harness seam: the Homebrew prefixes the agent install inventory probes
   * (puppeteer's `distribution.brewPrefixes`). Absent = puppeteer's default, the machine's own
   * Homebrew; `[]` probes none. bin.ts reads FIELDD_AGENT_BREW_PREFIXES (boot-env
   * `agentBrewPrefixes`) for a development fieldd, never for a package. */
  agentBrewPrefixes?: readonly string[];
  /** PG-9 S4c — DEBUG: the recorded swarm this desktop's boards play in place of its agents
   * (`debug/swarm-replay.ts`); bin.ts reads FIELDD_DEBUG_SWARM_CORPUS and refuses it in a package. */
  debugSwarmCorpus?: string;
  agentFetch?: typeof fetch;
  /** AR-S1c — read the agents' installs in the background once boot has
   * committed (every agent's version command: seconds), so Settings → Agents
   * and the deck's launcher answer at once. bin.ts — the product — sets it;
   * an embedded or unit daemon does not, so it never runs a machine's agents
   * unasked. */
  agentInventoryWarm?: boolean;
  /** AR-3 test seam: compose providers beside (or instead of) puppeteer's
   * built-ins — a scripted adapter that spawns through the real host. */
  agentProviders?: AgentRuntimeServiceOptions["providers"];
  /** AC-3 test seam: the catalog (default: THE table) — a test composes rows
   * for its scripted provider beside the real ones */
  agentCatalog?: AgentRuntimeServiceOptions["catalog"];
  /** AR-4 test seam: resume-when-idle's thresholds (production: 30 s still,
   * asked every 5 s). */
  agentResumeWhenIdle?: AgentRuntimeServiceOptions["resumeWhenIdle"];
  /** ST test seam: how long a sent Stop waits to be heard (production: `AGENT_STOP.HEARD_WITHIN_MS`). */
  agentStopHeardWithinMs?: AgentRuntimeServiceOptions["stopHeardWithinMs"];
  /** OB custody test seam: how long until a started-for set the floor did not take is said again (production:
   * the runtime's `STARTED_FOR_RETRY_MS`). */
  agentStartedForRetryMs?: AgentRuntimeServiceOptions["startedForRetryMs"];
  /** Spark QA F12 test seam: a born run's wait before it takes input (production: `AGENT_START`). */
  agentStart?: AgentRuntimeServiceOptions["start"];
  /** AR-5d test/product seam: the account-usage polling cadence. Unset ⇒ each
   * adapter's own `refresh.pollIntervalMs` (the provider knows its quota). */
  agentUsage?: AccountUsagePollOptions;
  /** AR-7b — the agent gateway (agent-gateway.ts): a typed agent is a managed
   * agent. Production passes NOTHING here and the gateway is on; what is
   * here are the test seams, and the way a layout names the program its
   * launchers run. Nothing here reaches strictness: fieldd is a strict host
   * and has no word that says otherwise. */
  agentGateway?: {
    /** false = this daemon hosts no gateway at all (a unit daemon's choice) */
    enabled?: boolean;
    /** the bundled shim (default: `agent-shim.cjs` beside the daemon's bundle) */
    shimScript?: AgentGatewayOptions["shimScript"];
    /** the launcher's runtime, named by the caller (case 1 of the rule) */
    launcher?: AgentGatewayOptions["launcher"];
    /** how long a launcher in one of our panes waits for a fieldd that does
     * not answer (default: the kit's) */
    retryMs?: AgentGatewayOptions["retryMs"];
    /** the process table typed runs are placed, proven and ended against */
    processTable?: AgentGatewayOptions["processTable"];
    /** this process's facts for the launcher's runtime */
    runtimeFacts?: AgentGatewayOptions["runtimeFacts"];
    /** a typed run's pid watch: its cadence and its grace */
    watch?: AgentRuntimeServiceOptions["typedWatch"];
    /** TEST SEAM ONLY (Q17): the signal a typed run's end sends, recorded by a row instead of
     * sent. Absent, `endTypedRun` takes its own default, `process.kill`. No production path
     * sets it: bin.ts never names it */
    kill?: AgentRuntimeServiceOptions["typedKill"];
    /** the gateway's start waits here before its first write (A2's row: a
     * pane born before the integration exists) */
    hold?: AgentGatewayOptions["hold"];
  };
  /** The build identity recorded in product.json: the dev runner's in development, the staged identity's in a
   * packaged app (WP12 D10) — the supervisor adopts only its own build and replaces any other. */
  buildId?: string;
  /** UA-2 — the user this daemon serves (users.json userId). Recorded in
   * product.json and asserted in every hello ack; the supervisor probe refuses
   * a mismatch. Unset for embedded/unit daemons. */
  userId?: string;
  /** PLUG-P2 — plugin discovery roots (§9.1): dirs whose children are plugin
   * dirs. Unset ⇒ an empty registry (honest, never a scan of guessed paths). */
  pluginRoots?: { bundled?: string[]; devLinked?: string[] };
  /** WP8c / TD-2 — the app's trust anchor for bundled roots: the staged trust-root document and the root keys it
   * must be signed by, both handed over by the shell (FIELDD_TRUST_ROOT, FIELDD_TRUST_ROOT_KEYS). Set ⇒ every
   * bundled root is keyed (verified, fail closed); unset ⇒ the development walk by manifest. */
  bundledTrust?: { trustRootPath: string; rootKeys: string[] };
  /** Platform-resolved diagnostic root. Omit only for embedded/unit use where
   * the caller deliberately supplies no process-owned evidence sink. */
  logRoot?: string;
  /** P4 — override for the bundled daemon (bin.cjs cannot resolve the .mjs
   * harness via import.meta); dev/tests use the in-package source path. */
  serviceHarnessPath?: string;
  /** P5 test seam — secret-scope settings backend (default: darwin keychain). */
  secretStore?: SecretStore;
  /** P7 §5.3.1 — the registry index.json location (file:// or https://) and
   * the shipped maintainer verify key. Unset ⇒ installs refuse honestly. */
  registryUrl?: string;
  registryPublicKey?: string;
  /** Test seam for observing the service host boundary without opening a
   * plugin writer. Production resolves install provenance and persists. */
  pluginLog?: (record: PluginServiceLogRecord) => void;
  /** LOG-L6 fault seam. Never configured by the production composition root. */
  auditTestHooks?: AuditWriterTestHooks;
  /** Deterministic PRC-5f test seam. Production uses the contract-pinned
   * budgets; tests may shorten them without sleeping through wall-clock policy. */
  pluginUpdateDeadlines?: Partial<PluginUpdateDeadlines>;
  /** FS-1a — the files worker (workspace/service.ts; FS-D11 (b): always on,
   * started with this daemon and stopped with it). Absent = resolved from this
   * process: the `files-host.cjs` bundle and mille's engine beside fieldd's
   * bundle, or the packaged executable's `files-host` role — a source run has
   * neither and reads `unconfigured`, honestly. `false` = OFF: L6's test-only
   * knob for a daemon that does not exercise files (its doors answer
   * UNAVAILABLE `off`); bin.ts never sets it and no environment variable
   * reaches it, so it is never a user setting. A launch = a test's own worker. */
  filesHost?: false | FilesHostLaunch;
  /** FS-1a test seams: the worker's supervision timings; the browse
   * enumerator's facts, the roots subscription's re-read cadence, and the rule
   * that keeps the system's folders from being places (a test's temporary
   * folder on macOS lives under `/private`, which is never exported). */
  filesHostTimings?: Partial<FilesHostTimings>;
  /** TH-1 (TH0-Q5 (b)) — the transcript worker (transcripts/supervisor.ts): always on, started with this daemon and
   * stopped with it, by the files worker's rule. Absent = resolved from this process: `transcript-host.cjs` beside
   * fieldd's bundle, or the packaged executable's `transcript-host` role; a source run reads `unconfigured`,
   * honestly. `false` = OFF, a test-only knob that no environment variable reaches. A launch = a test's own worker. */
  transcriptHost?: false | TranscriptHostLaunch;
  /** TH-1 test seam: the transcript worker's supervision timings. */
  transcriptHostTimings?: Partial<TranscriptHostTimings>;
  workspace?: {
    browse?: () => BrowseFacts;
    rootsPollMs?: number;
  };
  /** OB custody — never set on THIS shape: a fieldd booted from it is handed nothing and runs at `files`. The seam
   * a spawner fills is `SealedFielddConfig.custody`. It is spelled here, as nothing, so that a sealed config is not
   * also a `FielddConfig`: `bootstrap` then answers a `files` caller a `FielddDaemon`, whose `shellToken` is a string,
   * and a sealed one a `SealedFielddDaemon`, which has none. */
  custody?: undefined;
}

/** OB custody — the config of a fieldd its spawner handed custody (`FielddCustody`, custody-handoff.ts): `bin.ts`
 * fills `custody` from the hand-off on its stdin, and a test fills it by hand to boot a sealed daemon in its own
 * process. Everything else is `FielddConfig`'s. */
export interface SealedFielddConfig extends Omit<FielddConfig, "custody"> {
  custody: FielddCustody;
}

export interface FielddHealth {
  fieldd: {
    state: "up";
    bootId: string;
    contractsVersion: string;
    startedAt: number;
    pid: number;
    /** TC-D6(a), fieldd half: Node cannot setrlimit itself, so fieldd MEASURES
     * and surfaces (field-native raises its own; the packaged app's launchd
     * plist is the spawner-side lever). null = unlimited or unreadable. */
    fdSoftLimit: number | null;
  };
  nativeConnected: boolean;
  /** TC-D2 — fieldd's EXTERNAL judgment of the floor: "crashed" (socket gone)
   * and "unresponsive" (alive, not answering the control path) are different
   * facts and the product says which one it means. WG-D1 — the contract's
   * block (`NativeLinkHealth`, `NativeSupervisor.health()`): the state and its
   * detail with their numbers — since when, the last reply's and tick's age,
   * fieldd's own loop lag, the sessions at risk, the requests timed out,
   * whether the person's restart is offered, and when the headless clause
   * would proceed. */
  nativeLink: NativeLinkHealth;
  /** the floor pid this fieldd can vouch for (spawned this boot or by the
   * supervisor since); null for adopted floors. The pid an adopted floor
   * stated in its hello is `nativeLink.pid`; product.json's `nativePid` names
   * the floor of record, either kind (`NativeSupervisor.recordedFloorPid`). */
  nativePid: number | null;
  /** GT-2d — the build label the paired field-native gave in its hello ack.
   * The native plane outlives fieldd and is ADOPTED, so the floor answering
   * this socket can be many builds older than the tree that started us; without
   * this, a stale floor is visible only as capabilities it honestly lacks.
   * `null` = it did not say, which means a daemon predating GT-2d — itself the
   * tell, and never a claim that the build is unknowable. */
  nativeBuild: string | null;
  /** WP12 L2b (`build-wp12-updater.md` §9 R3) — how the floor before this one ended, in its own word
   * (`HelloAck.lastExit`): `planned` = it was stopped for an update. `null` = it did not say. */
  nativeLastExit: NativeLastExit | null;
  /** WP12 L2b (§9 R3, the PM's correction 12:22Z) — a planned restart, announced here BEFORE the floor is asked to
   * stop: the local carrier (D36 keeps this stream on its device). `null` = none scheduled. */
  restartScheduled: RestartScheduled | null;
  native: NativeHealth | null;
  /** AR-0 — fieldd's EXTERNAL judgment of the agent-index daemon (rosettad):
   * unconfigured / starting / ready / restarting / failed / stopped and the
   * reason. The PROJECTION only: the loopback origin stays inside fieldd
   * (EL7 — rosettad is unauthenticated and this stream is scope-null). The
   * index doors (AR-1) answer UNAVAILABLE {service:"index", state} from the
   * same phase. *Corrected 2026-10-03 (AR-8b): rosettad is authenticated now
   * (a bearer per start, rosettad-supervisor.ts); the projection still carries
   * neither the origin nor any credential.* */
  rosettad: RosettadHealth;
  workspace: FilesHostHealth;
  docs: { state: string; docCount: number };
  plugins: { count: number; enabled: number; invalid: number };
  logging: LoggingHealthV1 | null;
  pluginLogging: LoggingHealthV1 | null;
  /** PRC-6c — counts-only live ownership. This projection contains no
   * reports, schemas, workers, ports, promises, disposers, or credentials. */
  pluginRuntime: {
    serviceHost: ServiceHostCensus | null;
    serviceRegistry: ReturnType<ServiceRegistry["state"]>;
    diagnostics: ReturnType<PluginRuntimeDiagnostics["state"]> | null;
  };
  audit: AuditHealthV1;
  /** AH-1 — private-intent durability and source-probe truth are not mesh
   * health, so they have a first-class projection of their own. */
  artifacts: ArtifactServiceHealth;
  /** MA-3e — the made apps, counts only: whether this desktop's `apps` table has spoken (its
   * first walk landed, DS-L8) and how many rows it holds, and the made-app service's serves
   * (records, open, retiring, storage). No title, no URL, no path. */
  apps: { ready: boolean; rows: number; serves: MadeAppServiceHealth };
  /** C3: the declared serves with their fused reconcile+runtime state. `url`
   * is authoritative per serve: product carries its private capability path;
   * artifacts carry Truffle's exact root URL. The Settings mesh section is
   * where the user reads it; never log it. */
  mesh: { serves: Array<{ name: string; status: string; url?: string; error?: string }> };
}

export interface FielddDaemon {
  bootId: string;
  controlPort: number;
  /** the bound :9411-class data lane port (0-config ⇒ ephemeral; tests read it here) */
  dataPort: number;
  tokens: TokenService;
  native: NativeLink;
  mesh: MeshClient;
  docs: DocumentService;
  devices: DeviceService;
  /** Item 406 — the system settings document (D29′): tests read the account's refused and known
   * phones here (`refusals`, `knownPhones`). MA-3h — the kept apps' home too: tests seed its kept
   * map. */
  settingsDoc: SettingsDocService;
  /** Item 482 (2026-11-16) — the plugin settings service (P5, `storage.settings.*`): tests read
   * how many listeners its `changed` event holds, so a refused subscription that left one behind
   * is seen. A read seam; nothing outside the daemon drives it through here. */
  readonly pluginSettings: PluginSettingsService;
  peers: PeerLink;
  /** DS-1 — the egress ROUTES port (E2): a loopback address that reaches a
   * door on a peer through this desktop's node, ref-counted per {peer, port}.
   * Built for the terminal rewriter (DS-4); `egress.ts` states its rules. */
  egressRoutes: EgressRoutes;
  /** C6-5/D35 — the federated subscription proxy (tests drive it directly;
   * the product path is a `device?` on any subscribe method). */
  federatedSubs: FederatedSubscriptionManager;
  /** DS-3 — the mesh board (`agent.subscribe {scope: "mesh"}`); tests read
   * how many hubs, and so how many sets of upstreams, are standing. */
  meshBoard: MeshBoard;
  /** PG-3b — the screens `agent.reportShown` reaches (`agent-screens.ts`);
   * tests read how many connection screens, readers and carried screens stand. */
  agentScreens: AgentScreens;
  /** PG-3b — the monitor backend beside the runtime, null until it is built; tests read its ledger (`seenAt`). */
  agentMonitor: () => AgentMonitorService | null;
  /** OB-4, item 550, 2026-11-18 — the desk's state in fieldd; tests read what its presence shows of a run the runtime
   * launched. */
  desk: DeskObjects;
  /** C6-6 — the artifact hub (registry over the mesh serve facade). */
  artifacts: ArtifactService;
  plugins: PluginRegistryService;
  services: ServiceRegistry;
  logging: NodeLogging | null;
  pluginLogging: NodeLogging | null;
  audit: AuditService;
  diagnostics: DiagnosticsService;
  /** the all-scopes token written to run/shell.token (tests read it here). A fieldd handed custody has none
   * (`SealedFielddDaemon`). */
  shellToken: string;
  /** OB custody (C5) — fieldd's view of every mark (custody-marks.ts): what the stores note and the shell's stream
   * says. At `files` it has no floor behind it. */
  custodyMarks: CustodyMarks;
  health(): FielddHealth;
  nativeHealth(): NativeHealth | null;
  /** TC-D1/TC-D2 — floor supervision (tests drive requestRestart directly;
   * the product path is system.native.restart). */
  nativeSupervisor: NativeSupervisor;
  /** AR-0 — the index daemon's supervisor; null when no binary was configured.
   * Tests drive start/stop/requestRestart directly. */
  rosettad: RosettadSupervisor | null;
  /** HR-V2 (vfs-3b, 2026-11-28) — this user's enrollment record (S15.5): what was brought in, which sign-in roots
   * History reads, what was cleared; its model and publish (index-record.ts). Tests read it. */
  indexRecord: IndexRecord;
  /** AR-1 — the service behind the index.* doors. AR-2's persona path enrolls through `index.enrollRuntime`. */
  index: IndexService;
  /** HR-V1 (vfm-3, 2026-11-28) — the marks record (S14): which agent sessions ran in VibeField and which a clear took
   * out. Tests read its folds. */
  marks: SessionMarks;
  /** DS-6 — this desktop's history catalog: rosetta's `/ws/meta` followed into
   * two rows tables (`projects`, `sessions`) the peers replicate. Tests read
   * its tables and drive `resnapshot` directly. */
  indexCatalog: IndexCatalog;
  /** DS-6 — the aggregator: every self peer's catalog replicated (persisted
   * under `mesh/catalog`), the merged doors and search by asking. */
  indexMesh: IndexMesh;
  /** MA-3e — this desktop's `apps` table: rosetta's library walked into rows the peers
   * replicate through `index.apps.catalog.subscribe`. Tests read its readiness and rows. */
  indexApps: IndexApps;
  /** MA-3e — every self peer's apps table replicated (under `mesh/apps`) and folded for
   * `index.apps.list`; tests read a peer's replica. */
  appsMesh: AppsMesh;
  /** MA-3e — the made-app service: the serves `artifact.open` puts up; tests read its health. */
  madeApps: MadeAppService;
  /** PJ-1/PJ-3 — the projects this desktop groups (the `project.*` doors'
   * source); tests regroup it directly rather than wait out the settle. */
  projects: ProjectGroups;
  /** PJ-2/PJ-6 — the person's acts on projects, written as records; a launch
   * reaches it through the agents' birth hook (tests watch what it is told). */
  projectRecords: ProjectRecords;
  /** SP-6 — the session tails (`index.session.subscribe`): one rosetta socket
   * per tailed session, shared by its subscribers; tests count them. */
  indexTail: IndexTailService;
  /** AR-2 — the agent runtime (puppeteer) and the service behind the
   * agents.* doors; tests read its runtime directly. */
  agents: AgentRuntimeService;
  /** AR-5d — the account-usage reading behind `agents.usage(.subscribe)`;
   * tests drive its refresh directly. */
  agentUsage: AccountUsageService;
  /** AR-7b — the agent gateway; null when this daemon hosts none. Its start
   * is not a boot gate: `start()` answers the same promise the boot began. */
  agentGateway: AgentGatewayService | null;
  /** NF-3 — the floor's terminal service (tests type into a pane through it). */
  terminals: TerminalService;
  /** FS-1a — the files service: the roots registry, the worker's supervisor
   * and the doors (tests kill the worker and watch its generation move). */
  workspace: WorkspaceService;
  /** TH-1 — the transcript worker's supervisor (tests wait for it, kill it and watch its generation move). */
  transcripts: { supervisor: TranscriptHostSupervisor };
  stop(): Promise<void>;
  /** WIN-D5 — the process owner (bin.ts) registers what "please stop" means
   * (its own graceful shutdown: stop() then exit). The `system.shutdown`
   * handler invokes it AFTER the response flushes; unregistered, the verb
   * answers honestly that nothing is listening. */
  onShutdownRequest(callback: () => void): void;
}

/** OB custody (C2) — a fieldd handed custody: no shell token exists, in a file or in memory. Its shell pairs
 * (shell-pairing.ts), so there is nothing here for a test, or anything else, to read. */
export type SealedFielddDaemon = Omit<FielddDaemon, "shellToken"> & { shellToken: undefined };

/** The daemon's own version, published in the device slice (package version). */
const FIELDD_VERSION = "0.1.0";

/** MA-3e (the 3e review) — the doors a self peer's DAEMON copies a table through (each handler admits `peer-fieldd`
 * alone): the history's catalog (SP-1) and the made apps' `apps` table (L1). Never carried for a client by the
 * subscription proxy (`setDeviceRouting`). */
const PEER_REPLICATION_DOORS: ReadonlySet<string> = new Set([
  "index.catalog.subscribe",
  "index.apps.catalog.subscribe",
]);

// RETIRED 2026-09-14 (TM-3, `thinking-terminal-mesh-cells.md` §7 / TM-D3):
// `MIRROR_WRITE_GRANT_ADMITTED_PRINCIPALS` and `mirrorWriteGrantRefusal`, FD-2's
// default-refuse allow-list for `terminal.mirrorWriteGrant`. It existed because
// the door handed out a DURABLE write key — a secret whose holder could type
// into this floor's sessions until a human deleted the file — so the question
// "who may hold it?" had to be answered by enumeration, and a kind nobody had
// thought about had to be refused rather than admitted.
//
// The question is gone, not merely answered elsewhere. The write right is a
// claim in the attach grant minted per ticket, and `rightsFor`
// (`terminal-grants.ts`) reads it off the PRINCIPAL: a window and a
// WhoIs-verified SELF peer are minted `input`, and everything else — a plugin,
// an unlinked tailnet peer, a guest, a peer-fieldd — is minted `["read"]`. A
// caller the allow-list would have refused now receives a grant that cannot
// type, which is the same refusal delivered as a capability rather than as an
// error, and it expires either way.
//
// One clause has NO counterpart and is not meant to: `agent-claim`, which
// refused a caller whose hello claimed `mcp-agent`. A ticket binds to the
// principal and never to a UI claim (`openTicket` below), so an agent's claim
// has never changed what a ticket grants — it only ever cost that caller the
// durable key. Nothing regresses: the ticket path's posture on a claiming
// caller is the one it already had before this slice.

// OB custody — two signatures over one boot. A config with `custody` boots `sealed` and answers a daemon with no
// shell token; every other config boots `files` and answers today's `FielddDaemon`. The `files` signature is the
// LAST one on purpose: `Parameters<typeof bootstrap>` reads the last, and every caller from before custody means it.
export function bootstrap(config: SealedFielddConfig): Promise<SealedFielddDaemon>;
export function bootstrap(config: FielddConfig): Promise<FielddDaemon>;
export async function bootstrap(
  config: FielddConfig | SealedFielddConfig,
): Promise<Omit<FielddDaemon, "shellToken"> & { shellToken: string | undefined }> {
  const bootId = `fieldd-${randomBytes(8).toString("hex")}`;
  const startedAt = Date.now();
  // OB custody — the level is what this process was handed, read once and never from the disk
  const custody = config.custody;
  const custodyLevel = custody === undefined ? "files" : "sealed";
  const vault = config.storage?.publications.vaultRoot;
  // what a log line and an audit record say in place of this computer's own paths
  const aliases = {
    home: homedir(),
    temp: tmpdir(),
    ...(config.logRoot !== undefined ? { logs: config.logRoot } : {}),
    data: config.dataDir,
    ...(vault !== undefined ? { vault } : {}),
  };
  const [logging, pluginLogging] =
    config.logRoot === undefined
      ? [null, null]
      : await Promise.all([
          createNodeLogging({
            logRoot: config.logRoot,
            stream: LOG_STREAMS.SYSTEM_FIELDD,
            service: "fieldd",
            role: "daemon",
            bootId,
            instanceId: bootId,
            component: "bootstrap",
            aliases,
          }),
          createNodeLogging({
            logRoot: config.logRoot,
            stream: LOG_STREAMS.PLUGINS_SERVICE,
            service: "fieldd",
            role: "worker",
            bootId,
            instanceId: bootId,
            component: "plugin.service",
            aliases,
          }),
        ]);
  const pluginLogRouter =
    pluginLogging === null ? null : new PluginLogRouter({ sink: pluginLogging });
  const logger = logging?.logger ?? createNoopLogger();
  let loggingClosePromise: Promise<void> | null = null;
  const closeLogging = (): Promise<void> => {
    loggingClosePromise ??= (async () => {
      pluginLogRouter?.close();
      await Promise.all([logging?.close(), pluginLogging?.close()]);
    })();
    return loggingClosePromise;
  };
  logger.info("fieldd.lifecycle.boot_started", "fieldd boot started");
  // VT-4a — nothing dies silently (`crash-note.ts`, `floor-exit.ts`). The previous fieldd's last error, if nobody
  // caught it, is said here once; this fieldd keeps a note the same way; and a floor this process starts has the
  // way it ended recorded, which nothing read before.
  const crashNotePath = join(config.dataDir, ...LAYOUT.FIELDD_CRASH_NOTE);
  const previousCrash = takeCrashNote(crashNotePath);
  if (previousCrash !== null) {
    logger.error(
      "fieldd.lifecycle.previous_crash",
      "The previous fieldd ended on an error nobody caught",
      undefined,
      {
        at: previousCrash.at,
        previousPid: previousCrash.pid,
        previousBootId: previousCrash.bootId,
        origin: previousCrash.origin,
        errorName: previousCrash.name,
        errorMessage: previousCrash.message,
        stack: previousCrash.stack,
      },
    );
  }
  // VT-4b — the incident keeper (`vitals-incidents.ts`): read from disk now, so the previous crash and a floor's
  // exit that come before the recorder are held for it; attached to the recorder once its switch is read.
  const vitalsIncidents = new VitalsIncidents({
    dir: join(config.dataDir, ...LAYOUT.VITALS_INCIDENTS_DIR),
    logger: logger.child({ component: "vitals.incidents" }),
  });
  vitalsIncidents.load();
  if (previousCrash !== null) vitalsIncidents.previousCrash(previousCrash);
  /** VT-4b — what follows fieldd's supervised children for incidents, undone with the death watches */
  const unfollowChildren: Array<() => void> = [];
  const forgetCrashNote = keepCrashNote(crashNotePath, bootId);
  const stopHearingFloor = hearFloorExits((exit) => {
    vitalsIncidents.floorExited(exit);
    const fields = { floorPid: exit.pid, code: exit.code, signal: exit.signal, at: exit.at };
    if (exit.code === 0) {
      logger.info(
        "fieldd.native_supervisor.floor_exited",
        "The native floor this fieldd started exited",
        fields,
      );
    } else {
      logger.warn(
        "fieldd.native_supervisor.floor_exited",
        "The native floor this fieldd started ended with a failure code or a signal",
        fields,
      );
    }
  });
  /** A fieldd that stopped keeps no crash note and hears no more floors. */
  const endDeathWatches = (): void => {
    forgetCrashNote();
    stopHearingFloor();
    for (const unfollow of unfollowChildren.splice(0)) unfollow();
    vitalsIncidents.stop();
  };
  // OB custody — each level says which it is, once per boot (and never what it was handed)
  logger.info(
    "fieldd.custody.level",
    custody === undefined
      ? "fieldd was handed no custody: its shell token and its pairing are files"
      : "fieldd was handed custody: it writes no shell token, and its shell pairs",
    { level: custodyLevel },
  );
  // Item 345 — the alias's parent, read once before anything dials: a bad value ends the boot (its logging closed
  // first), and a set one is said in one line.
  try {
    noteSocketAliasParent(logger);
  } catch (error) {
    await closeLogging();
    throw error;
  }
  const tokens = new TokenService();
  const audit = new AuditService({
    dataDir: config.dataDir,
    bootId,
    aliases,
    ...(config.auditTestHooks !== undefined ? { hooks: config.auditTestHooks } : {}),
  });
  await audit.start();
  let detachHealthSources: (() => void) | null = null;

  // OB custody (C3) — where the D8 pairing secret comes from, for both of this fieldd's links to the floor (mgmt
  // here, MeshData below). `files`: the file field-native keeps it in. `sealed`: what the spawner handed, and then
  // neither link looks for a file, reads one or waits on one.
  const floorPairing =
    custody === undefined
      ? { pairingFile: join(config.dataDir, ...LAYOUT.PAIRING_FILE) }
      : { pairingSecret: () => custody.pairing };
  const native = new NativeLink({
    // WIN-D1: path on unix, pipe name on win32 — one law, boot-env owns it
    socketPath: nativeMgmtEndpoint(config.dataDir),
    // Item 345: the socket alias's keeper before every dial (a root that fits touches nothing)
    beforeDial: () => ensureNativeSocketDir(config.dataDir, logger),
    ...floorPairing,
    bootId,
    ...(config.userId !== undefined ? { userId: config.userId } : {}),
    logger: logger.child({ component: "native_link" }),
  });
  // OB custody (C5; custody-marks.ts) — fieldd's view of every mark, made before the floor is dialled so that it
  // holds the higher of what the spawner remembered and what the floor says BEFORE any store reads it: the floor's
  // word is taken at each hello, the boot's own first (`connected` fires inside `native.connect()` below), and the
  // floor is then told what it holds less of. At `files` there is no hand-off and no floor behind the holder: a
  // store has one code path, and this fieldd asks nothing new of its floor.
  const custodyMarks = new CustodyMarks({
    ...(custody?.expect !== undefined ? { expect: custody.expect } : {}),
    ...(custody !== undefined ? { floor: native } : {}),
    logger: logger.child({ component: "custody.marks" }),
  });
  if (custody !== undefined) {
    native.on("connected", () => {
      void custodyMarks.heard(native.marks);
    });
  }
  // TC-D1/TC-D2 (terminal-custody TC-S1): fieldd owns floor respawn + wedge
  // detection. Constructed before connect() so no lifecycle event is missed.
  // WG-D1 — the wedge ladder's two late-bound witnesses: the census reads the
  // terminal service's cells, and presence the window tokens; both are built
  // further down this boot, so the supervisor reads them through these refs
  // (unknown, and nobody, until they exist).
  let floorCensus: ((forStop: boolean) => Promise<FloorCensus>) | null = null;
  let windowPresent: (() => boolean) | null = null;
  // signal 0 asks the kernel whether a pid runs and delivers nothing
  const pidAlive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0);
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  const supervisor = new NativeSupervisor({
    link: native,
    // Item 345: the probe dials too, so the keeper runs first. A refused home reads as not alive, said once in
    // the log; field-native's own boot then refuses in its own words.
    probeAlive: async () => {
      try {
        ensureNativeSocketDir(config.dataDir, logger);
      } catch (error) {
        logger.warn("fieldd.socket_alias.refused", "The socket home was refused before a probe", {
          refusal: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
      return await nativeAlive(nativeMgmtEndpoint(config.dataDir));
    },
    ...(config.nativeSpawner !== undefined ? { spawnNative: config.nativeSpawner } : {}),
    killNative: (pid, signal) => {
      // VT-4b — a floor this fieldd signals ends because it was asked to: not an incident
      vitalsIncidents.noteSignalled(pid);
      try {
        return process.kill(pid, signal);
      } catch {
        return false; // already gone — the ladder's job is done
      }
    },
    pidAlive, // the drain ladder's exit witness
    census: (forStop) => floorCensus?.(forStop) ?? Promise.resolve(UNKNOWN_FLOOR_CENSUS),
    // WG-E5 — the floor's OS waits where the platform says them (Linux procfs, WG-D3)
    osWaits: platformOsWaits(),
    personPresent: () => windowPresent?.() ?? false,
    ...(config.nativePid !== undefined ? { nativePid: config.nativePid } : {}),
    ...(config.nativeSupervisionTimings !== undefined
      ? { timings: { ...NATIVE_SUPERVISION, ...config.nativeSupervisionTimings } }
      : {}),
    logger: logger.child({ component: "native_supervisor" }),
  });
  // WG-D4 — the doors that ride the floor's mgmt path answer UNAVAILABLE
  // {service: "native", state: "unresponsive"} at once while it is held there
  native.setDoorGate(() => supervisor.doorRefusal());
  // AR-0 — one rosettad per user root, fieldd-lifetime (AR-D6 v1). Constructed
  // here so health can project it from the first snapshot; STARTED only once
  // boot has committed (a boot rollback must never leave an index daemon
  // behind). The db lives under the user root at LAYOUT.INDEX_DB.
  // HR-V1 (vfm-3, 2026-11-28; S14.1, S14.3) — THE MARKS RECORD: which agent sessions ran in VibeField, and which a
  // clear took out (session-marks.ts). Beside the enrollment record, in the index folder, fieldd's own: no clear moves
  // it. Read once now; the runtime's every statement that a run holds a session appends to it (`onSessionBound`,
  // below), and the session records seed it at every boot. Each appended mark is audited as the system actor.
  const marksDir = join(config.dataDir, ...LAYOUT.INDEX_DIR);
  ownerOnlyFolder(marksDir, logger);
  const marks = new SessionMarks({
    path: join(config.dataDir, ...LAYOUT.INDEX_MARKS_FILE),
    keyPath: join(config.dataDir, ...LAYOUT.INDEX_MARKS_KEY_FILE),
    logger: logger.child({ component: "index_marks" }),
    audit: (mutation, effect, describe) => audit.requiredSystem(mutation, effect, describe),
  });
  marks.load();
  // AR-1 — the enrollment record (AR-D17): loaded now, published before the daemon's first launch, rewritten by the
  // index.* doors. It exists whether or not a daemon is configured — it is this user's consent, not a cache.
  // HR-V2 (vfs-3b, 2026-11-28; S15.5) — a record of STORES: its model reads the marks above (which sessions ran here,
  // which a clear took out) and the catalog's own roots on the index daemon's home, and leaves out the sources of a
  // kind the running daemon refused this boot (`refusedKinds`, filled by the index service). A format-1 file is
  // migrated in memory and written as format 2 at its first publish; a lost one is seeded from rosetta's list of
  // stores before anything that names a bulk's generation is published (agent-index.ts, `prepareStart`).
  const refusedKinds = new Set<string>();
  const indexHome = config.rosettadHome ?? homedir();
  const sparkHomes = join(config.dataDir, ...LAYOUT.SPARK_HOMES_DIR);
  const recordCatalog = config.agentCatalog ?? AGENT_CATALOG;
  const indexRecord = new IndexRecord({
    path: join(config.dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE),
    marks,
    env: () => indexRecordEnv(recordCatalog, indexHome, sparkHomes, refusedKinds),
    logger: logger.child({ component: "index_enrollment" }),
  });
  // AO-2 — the Setup Assistant's ledger (design-03 §4.3's `setup.*`): which of
  // its steps this user answered and which they put off. Loaded now; written
  // only by the setup.* doors below.
  const setupLedger = new SetupLedgerStore({
    path: join(config.dataDir, ...LAYOUT.SETUP_LEDGER_FILE),
    logger: logger.child({ component: "setup_ledger" }),
  });
  // AO-5a (AO-D14) — the profiles Add a profile… made and no sign-in has kept:
  // noted at create, cleared at the first sign-in, swept at every start.
  const profileDrafts = new ProfileDraftsStore({
    path: join(config.dataDir, ...LAYOUT.AGENT_PROFILE_DRAFTS_FILE),
    logger: logger.child({ component: "profile_drafts" }),
  });
  // MA-3f — the export root and the served root, made before rosettad's spawn: `--export-root` must
  // name an existing directory. A folder that cannot be made costs the opens (`export-failed`, the
  // door's 503), never the history daemon.
  const madeRoots = config.storage?.history.roots ?? prepareMadeAppRoots(config.dataDir, logger);
  const rosettad =
    config.rosettadBin === undefined || config.rosettadBin === ""
      ? null
      : new RosettadSupervisor({
          bin: config.rosettadBin,
          exportRoot: madeRoots?.sourceRoot,
          dbPath: config.storage?.history.dbPath ?? join(config.dataDir, ...LAYOUT.INDEX_DB),
          ...(config.storage
            ? {
                scratchRoot: config.storage.history.scratchRoot,
                checkStorage: config.storage.history.checkStorage,
                reserveHistory: config.storage.history.reserveHistory,
                beforeWriter: config.storage.beforeWriter,
              }
            : {}),
          // fieldd's PRIVATE announce dir (EL7 — never rosetta's shared one);
          // also where the next fieldd finds an orphan of this one
          announceDir: join(config.dataDir, ...LAYOUT.INDEX_DAEMONS_DIR),
          expectedProtocolVersion: ROSETTA_PROTOCOL_VERSION,
          // the OS user's own home, explicitly (topology R7: never a persona root)
          home: config.rosettadHome ?? homedir(),
          enrollFile: indexRecord.path(),
          // AR-8b (RO-1, RO-10) — every generation behind a bearer, with a grant
          // key, both per start under this user's index directory (owner-only,
          // removed once the daemon is ready); the renderer's origins are the
          // ones this daemon's own door admits — one allow-list, one authority
          tokenFile: join(config.dataDir, ...LAYOUT.INDEX_TOKEN_FILE),
          grantKeyFile: join(config.dataDir, ...LAYOUT.INDEX_GRANT_KEY_FILE),
          allowOrigins: config.allowedOrigins ?? [],
          ...(config.rosettadSpawn !== undefined ? { spawnProcess: config.rosettadSpawn } : {}),
          logger: logger.child({ component: "rosettad_supervisor" }),
        });
  const index = new IndexService({
    supervisor: rosettad,
    record: indexRecord,
    refusedKinds,
    // HR-D31 — the setup moment `history-kept`, owed BEFORE the publish that first writes format 2 over a format-1
    // record that had brought nothing in (S15.5)
    historyKept: () => {
      setupLedger.owe(HISTORY_KEPT_MOMENT);
    },
    expectedProtocolVersion: ROSETTA_PROTOCOL_VERSION,
    // HD-1 — where an older build's clear may have left a folder of rosettad's files. HR-V2 (vfs-3b, 2026-11-28; S16
    // item 3): the folder mover and its keep list are retired with the record of stores; the sweep of what an older
    // clear left stays.
    files: { dir: join(config.dataDir, ...LAYOUT.INDEX_DIR) },
    unpriced: () => void prices.look(true),
    ...(config.agentCatalog !== undefined ? { catalog: config.agentCatalog } : {}),
    // where an agent's own root's `~` stands, to tell whether that root is there (2026-12-19)
    home: indexHome,
    logger: logger.child({ component: "index_service" }),
  });
  // HR-V2 (vfs-4, 2026-11-28; S15.6) — THE SETS, LIVE: every change of the marks (a session that ran here, a clear's
  // tombs) re-renders the record; a changed record is published and reloaded, a burst coalesced, one flight at a time
  // (index-sets-live.ts). The doors' changes (a bring-in, a profile's sign-in root) settle through the index service.
  const indexLive = new IndexSetsLive({
    refresh: () => index.refresh(),
    logger: logger.child({ component: "index_sets_live" }),
  });
  marks.onChange(() => indexLive.changed());
  // HR-V2 (vfs-4; S15.6, the split's remnant) — at every ready the remnant's guard (index-remnant.ts, vfs-4r) is
  // asked; it decides, from one answer of rosetta's list of stores, whether today's index left after the split goes.
  const remnantSweep = new RemnantSweep({
    client: index,
    audit: (mutation, effect, describe) => audit.requiredSystem(mutation, effect, describe),
    logger: logger.child({ component: "index_remnant" }),
  });
  rosettad?.on("transition", (state: { phase: string }) => {
    if (state.phase === "ready") void remnantSweep.atReady();
  });
  // SP-6 — one session's live tail over the door (index-tail.ts): rosetta's
  // session socket followed through rosetta's own client with the generation's
  // bearer, republished as rows at the registry's floor; one socket per
  // session however many subscribers. Re-aims itself at the daemon's next
  // generation (a restart resets every open tail).
  const indexTail = new IndexTailService({
    supervisor: rosettad,
    expectedProtocolVersion: ROSETTA_PROTOCOL_VERSION,
    logger: logger.child({ component: "index_tail" }),
  });
  // AR-8b — `index.openTicket`'s minter (index-serve.ts): the direct plane is
  // the owner's word (ON unless config says false) standing on a generation
  // that enforces access; the device id is read at each mint — the device
  // service is bound further down, before any door can be called.
  // DS-7 — and the mesh's live serve view, read at each mint once the mesh
  // client exists (below): another desktop's daemon is answered the tailnet
  // set of the index serve as it stands.
  let meshForTickets: MeshClient | null = null;
  let vaultRoutes: Awaited<ReturnType<typeof routeAuthority>> | undefined;
  const indexTickets = new IndexTicketMinter({
    enabled: config.indexDirectPlane !== false,
    supervisor: rosettad,
    deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
    serves: () => meshForTickets?.serves() ?? [],
    ...(config.indexTicketTtlMs !== undefined ? { ttlMs: config.indexTicketTtlMs } : {}),
  });
  // 2026-12-22 — what models cost, kept current between releases (price-book.ts)
  const prices = new PriceBook({
    supervisor: rosettad,
    index,
    url: config.priceBookUrl,
    logger,
  });
  // DS-6 — the history catalog's source (index-catalog.ts): rosetta's topology
  // stream followed into rows. Constructed beside the index service, STARTED
  // with the daemon it follows (after boot commits); the device id is read at
  // every stamp — the device service is bound further down.
  const indexCatalog = new IndexCatalog({
    supervisor: rosettad,
    expectedProtocolVersion: ROSETTA_PROTOCOL_VERSION,
    deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
    ...(config.agentCatalog !== undefined ? { catalog: config.agentCatalog } : {}),
    ...catalogCadences(config.indexCatalog),
    logger,
  });
  // MA-3e (`draft/thinking-mini-apps.md` v0.2 §4, RULED 2026-11-05; the build
  // plan's 3e as the lead's RULINGS amend it) — the made apps. This desktop's
  // `apps` table (index-apps.ts, 3a) is the catalog's SIBLING: it walks
  // rosetta's library through the index service's reader once the catalog's
  // first snapshot has landed, on its own cadence (C10), and stamps each row
  // with what the made-app service (3b, built with the serves further down)
  // captured. Started with the catalog, after boot commits.
  let madeAppsRef: MadeAppService | null = null;
  const indexApps = new IndexApps({
    catalog: indexCatalog,
    artifacts: (ask) => index.artifacts(ask),
    stamps: { of: (appId) => madeAppsRef?.of(appId) },
    previewsBase: () => madeAppsRef?.previewsBase(),
    ...(config.agentCatalog !== undefined ? { agentCatalog: config.agentCatalog } : {}),
    ...(config.indexApps ?? {}),
    logger,
  });
  // MA-3e — the made apps across desktops (index-apps-mesh.ts, 3d) need the
  // roster and the peer link, built further down; the doors read it through
  // this ref, as `requireMesh` below reads the history's.
  let appsMesh: AppsMesh | null = null;
  // AP-2 (2026-12-03) — the dealt icons, opened beside the apps mesh and disposed with it
  let dealtIconsRef: DealtIconService | null = null;
  // IN-3 (2026-12-04) — the installed copies' follower, built beside the artifact service and disposed with it
  let installedFollowRef: InstalledAppsFollow | null = null;
  const requireApps = (): AppsMesh => {
    if (appsMesh === null)
      throw new RpcCallError("UNAVAILABLE", "the made apps are not up yet", true, {
        service: MADE_APP_OPEN.SERVICE,
        state: "starting",
      });
    return appsMesh;
  };
  const requireMadeApps = (): MadeAppService => {
    if (madeAppsRef === null)
      throw new RpcCallError("UNAVAILABLE", "the made apps are not up yet", true, {
        service: MADE_APP_OPEN.SERVICE,
        state: "starting",
      });
    return madeAppsRef;
  };
  // TL (docket v9, T4/T5) — the record's sessions in a window (index-activity.ts):
  // `index.activity`'s reader and the monitor backend's history port —
  // rosettad's turns through its route, the catalog's bounds when the route
  // cannot answer; never a transcript page.
  const activity = createActivityReader({ catalog: indexCatalog, route: index });
  // DS-6 — the aggregator needs the roster and the peer link, which are built
  // further down; the doors registered before them read it through this ref
  // (every door is reachable only after the API listens, when it is bound).
  let indexMesh: IndexMesh | null = null;
  const requireMesh = (): IndexMesh => {
    if (indexMesh === null)
      throw new RpcCallError("UNAVAILABLE", "the history mesh is not up yet", true, {
        service: "index",
        state: "starting",
      });
    return indexMesh;
  };
  // AR-2 — the agent runtime (puppeteer's first import): one per fieldd, its
  // registry and managed roots under THIS user's root, its update transcripts
  // under the machine scope. Constructed here so the reconcile can subscribe
  // to the index daemon's readiness before the daemon ever starts; touches no
  // disk until a persona door is called (puppeteer's registry is lazy).
  // AR-3 — the host is the floor (agent-host.ts over TerminalService), which
  // is built later in this boot; the runtime holds the host object from
  // construction, so the service is late-bound to the terminals through a
  // getter and refuses typed until they exist. The device id likewise: the
  // device service is constructed after the api.
  let terminalsRef: TerminalService | null = null;
  // AR-7b — the gateway service is built once the floor is lent (below); the
  // runtime answers `invoke` from the launchers it holds, through this ref
  let gatewayRef: AgentGatewayService | null = null;
  // AR-7d — THE SEAM FOR AR-7b. What a free shell this daemon births adds to
  // its environment so the agent launchers lead its PATH: the spawn-through
  // kit's `shellIntegrationEnvironment` over the shim home, which the gateway
  // service (AR-7b, `agent-gateway.ts`) materializes. That service assigns
  // this ref once the shim home is written (and back to null when it stops:
  // `onShellIntegration`, where the service is built below); the terminal
  // service reads it through a getter at every birth. Until then — and in
  // every composition without it — a shell is born exactly as before.
  let shellIntegrationRef: ShellIntegration | null = null;
  let devicesForAgents: DeviceService | null = null;
  /** MV-3a (MV-D22) — the monitor backend beside the runtime; built once the
   * device roster exists. Null only in the window before that, and read by
   * the door's `model` projection and the stop paths. */
  let monitor: AgentMonitorService | null = null;
  /** LR (2026-10-15) — the board's one picture and what the last run left
   * (`agent-last-run.ts`); built with the monitor it pictures. */
  let lastRun: LastRunKeeper | null = null;
  // Show in Finder reaches Electron main through the shell provider, which
  // the api owns — built later in this boot, so bound through a ref too. GT-7:
  // Settings → Terminal's file actions (the terminal service) reach it here.
  let shellApi: ProductApi | null = null;
  // FS-1a — the files service (workspace/service.ts): the roots registry, the
  // worker's supervisor and the doors. Built here so every run that enters the
  // fold below adds its folder as a place; the worker STARTS once boot has
  // committed and stops with the daemon (FS-D11 (b)). The device id is read at
  // every answer — the device service is bound further down.
  const workspace = createWorkspaceService({
    dataDir: config.dataDir,
    deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
    filesHost: config.filesHost,
    bundleDir: typeof __dirname === "string" ? __dirname : undefined,
    timings: config.filesHostTimings,
    made: madeRoots,
    beforeWriter: config.storage?.beforeWriter,
    browse: config.workspace?.browse,
    rootsPollMs: config.workspace?.rootsPollMs,
    // R6 — each attachment's establish and end, beside its mint
    audit,
    logger,
  });
  // PJ-1 (L1–L3, L7) — the place scanner: the catalog's project rows enriched
  // with what the files worker reads of each root and its worktrees; a peer's
  // places (the replica, bound below) are the samples its hits look for.
  // Started with the files worker; idle while either has nothing to say.
  // PJ-2 §0 — a placeId hashes this user root's PERSISTED local id, which no
  // link or relink moves (the roster id does: device-service.ts), so the
  // anchors, links and splits a record keeps by placeId never orphan.
  const placeDeviceId = localDeviceIdAt(config.dataDir);
  const placeScanner = new PlaceScanner({
    catalog: indexCatalog,
    worker: workspace.supervisor,
    deviceId: () => placeDeviceId,
    taskRoots: () => createAgentCatalogReaders(config.agentCatalog ?? AGENT_CATALOG).taskRoots(),
    peerPlaces: () => indexMesh?.peerPlaces() ?? [],
    actedRoots: () => workspace.registry.roots(),
    logger,
  });
  // PJ-1 §4 (PJ-D20 (a)) — the projects: the grouping engine over this
  // desktop's places and every peer's (the replica, bound below), held for
  // PJ-3's doors; it follows this desktop's tables itself, and hears the
  // peers' and the person's acts through the hooks below.
  // PJ-2 (D4) — the library is mounted further down (and re-mounted on a
  // relink, mountSystemDocs): the person's records reach the grouping through
  // this ref, and the grouping follows each library mounted.
  let projectLibrary: LibraryDocService | null = null;
  /** false while a relink swaps the library: an act then is refused, not lost */
  let projectsWritable = false;
  const projectGroups = new ProjectGroups({
    deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
    local: indexCatalog,
    peers: () => indexMesh?.peerRows() ?? [],
    acted: () => placeScanner.acted(),
    // PJ-3 (D9) — the key memory: a key that regrouped answers `movedTo`,
    // across a restart
    journal: new KeyJournal({ file: join(config.dataDir, ...LAYOUT.PROJECT_KEYS_FILE), logger }),
    intents: () => projectLibrary?.projectIntents() ?? null,
    logger,
  });
  const offActed = workspace.registry.onChange(() => projectGroups.regroupSoon());
  // PJ-2 (D7) — the person's acts on projects, written as records in the
  // library: PJ-3's `project.intent` door writes through it, and a launch or
  // a resume the person made records its place (D6, `onPlace` below).
  const projectRecords = new ProjectRecords({
    library: () => (projectsWritable ? projectLibrary : null),
    groups: projectGroups,
    placeOf: (cwd) => placeScanner.placeOf(cwd),
    logger,
  });
  const projectIntents = projectIntentWriter(projectRecords);
  // Where the person's own stores live: the storage vault, or the profile of a fieldd that runs without one.
  const homes = config.storage ?? profileHomes(config.dataDir);
  const sparkStore = new SparkStore({
    home: homes.sparks,
    keyPath: join(config.dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    logger: logger.child({ component: "compose.sparks" }),
  });
  // item 159 (TH0-Q11 (b)) — fieldd's own folder for each spark, and its kept record in it, under the folder's one key
  const sparkKept = new SparkKeptStore({
    home: homes.sparks,
    keyPath: join(config.dataDir, ...LAYOUT.SPARK_FILES_KEY_FILE),
    logger: logger.child({ component: "compose.spark_kept" }),
  });
  // TH-1 (TH0-Q1 = O1) — each spark's transcript, one file per run in that same folder under its key, and the recorder
  // that writes it from the spark's own runs and from fieldd's own facts (spark-transcripts.ts)
  const sparkTranscripts = new SparkTranscripts({
    home: homes.sparks,
    keyPath: join(config.dataDir, ...LAYOUT.SPARK_FILES_KEY_FILE),
    logger: logger.child({ component: "compose.transcripts" }),
  });
  const transcriptRecorder = new SparkTranscriptRecorder(
    sparkTranscripts,
    logger.child({ component: "compose.transcripts" }),
    (runtimeRunId) => agents.sparkOf(runtimeRunId),
  );
  // TH-1 (TH0-Q5 (b)) — the worker that serves a window the spark's transcript on a loopback socket of its own (EL2),
  // mille-free, its key handed on its pipe; it starts once boot has committed and stops with the daemon, as the files
  // worker does. Each line written nudges it by ids; the door mints its tickets
  const transcriptHost = new TranscriptHostSupervisor({
    launch: transcriptHostLaunchSpec(
      config.transcriptHost,
      typeof __dirname === "string" ? __dirname : undefined,
    ),
    dir: homes.sparks.files,
    key: () => sparkTranscripts.secret(),
    allowedOrigins: config.allowedOrigins ?? [],
    ...(config.transcriptHostTimings !== undefined
      ? { timings: config.transcriptHostTimings }
      : {}),
    logger: logger.child({ component: "transcript_host" }),
  });
  sparkTranscripts.onAppend((spark, run) => transcriptHost.appended(spark, run));
  transcriptRecorder.previews((frame) => transcriptHost.preview(frame)); // HR-V5b (vct-8, S18) — a reply as it streams
  // SP-7a (D2) — a phone's road reads the roster, the mesh's live serves and this device's id, which the boot builds
  // below (`transcriptRoad`, assigned beside the worker's routed serve). Until it is, no phone is minted: there is no
  // serve to name, and a forward naming any device reads as a desktop's.
  let transcriptRoad: {
    deviceId: () => string;
    serves: () => readonly ServeState[];
    isDesktop: (deviceId: string) => boolean;
  } | null = null;
  const transcriptTickets = new SparkTranscriptTickets({
    store: sparkTranscripts,
    supervisor: transcriptHost,
    hasSpark: (id) => sparkStore.get(id) !== undefined,
    deviceId: () => transcriptRoad?.deviceId() ?? "",
    serves: () => transcriptRoad?.serves() ?? [],
    isDesktop: (device) => transcriptRoad?.isDesktop(device) ?? true,
  });
  const briefings: AgentBriefings = new AgentBriefings({
    spark: (id) => sparkStore.get(id),
    // CP-5a — the spark claim is the catalog's, read before the facts (the hatch and every spark birth)
    catalog: createAgentCatalogReaders(config.agentCatalog ?? AGENT_CATALOG),
    capabilities: (provider) => agents.runtime.providers().find((p) => p.id === provider)?.briefing,
    door: async () => NativeDoorInfoResult.parse(await native.request("native.door.info", {})),
  });
  const agents: AgentRuntimeService = new AgentRuntimeService({
    userRoot: config.dataDir,
    vibefieldRoot: config.vibefieldRoot ?? null,
    index,
    supervisor: rosettad,
    ...(config.agentStart !== undefined ? { start: config.agentStart } : {}),
    sparkBriefing: (spark, provider) => briefings.prepare(spark, provider),
    runBriefing: (provider) => briefings.forRun(provider),
    helperRoots: {
      set: (rootId, pid) => native.request("native.door.roots.set", { rootId, pid }),
      clear: (rootId) => native.request("native.door.roots.clear", { rootId }),
    },
    // OB custody (rule 6) — THE LEVEL, for the runtime: what THIS process was booted with. A
    // fieldd handed custody gives the runtime the floor's started-for table (the link), so its launches are said to
    // the floor; a fieldd handed nothing gives it none, and the verb is never called. Never a file, an env var, or
    // the floor's word.
    ...(custody !== undefined ? { startedFor: native } : {}),
    ...(config.agentStartedForRetryMs !== undefined
      ? { startedForRetryMs: config.agentStartedForRetryMs }
      : {}),
    terminals: () => terminalsRef,
    deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
    onProfileSignedIn: async (profileId): Promise<void> => {
      await agentUsage.signedIn(profileId);
    },
    profileDrafts,
    revealPath: () => {
      const shell = shellApi;
      if (shell === null || !shell.revealPathAvailable()) return null;
      return async (path) => {
        await shell.revealPath({ path });
      };
    },
    ...(config.agentProviders !== undefined ? { providers: config.agentProviders } : {}),
    ...(config.agentCatalog !== undefined ? { catalog: config.agentCatalog } : {}),
    ...(config.agentSearchPath !== undefined
      ? {
          searchPath: config.agentSearchPath,
          installHome: agentInstallHome(config.agentSearchPath, config.dataDir),
        }
      : {}),
    ...(config.agentBrewPrefixes !== undefined ? { brewPrefixes: config.agentBrewPrefixes } : {}),
    ...(config.agentFetch !== undefined ? { fetchFn: config.agentFetch } : {}),
    ...(config.agentResumeWhenIdle !== undefined
      ? { resumeWhenIdle: config.agentResumeWhenIdle }
      : {}),
    ...(config.agentStopHeardWithinMs !== undefined
      ? { stopHeardWithinMs: config.agentStopHeardWithinMs }
      : {}),
    // AR-4 — the daemon's own acts on a session (the re-attach at boot, a
    // resume-when-idle) are ledgered as the system actor
    audit: (mutation, effect, describe) => audit.requiredSystem(mutation, effect, describe),
    // AR-S4d — a profile's server values sit beside the plugins' secrets, in the keychain
    ...(config.secretStore !== undefined ? { secretStore: config.secretStore } : {}),
    // AR-7 — `invoke` is answered from the launchers that stand; a typed run
    // is proven and watched against the same seams the gateway places it by
    launchers: () => gatewayRef?.launchers() ?? null,
    // FS-1a (L2) — every run's folder is a place of the files service; PJ-2
    // (D6) — and a run started there (not one the daemon re-attached at
    // boot) is an act in its place
    // — PJ-6 — and a launch from VibeField's own controls brings its recipe
    // — PJ-7 — and a launch by place, the place it named
    onPlace: (cwd, at, how) => {
      workspace.registry.touchPlace(cwd, at);
      if (how?.system !== true)
        projectRecords.actedIn(cwd, Date.parse(at), how?.recipe, how?.place);
    },
    // PJ-7 (Q1 (a)) — a launch by place reads this desktop's own place facts
    place: (ref) => projectGroups.ownPlace(ref),
    ...(config.agentGateway?.processTable !== undefined
      ? { processTable: config.agentGateway.processTable }
      : {}),
    ...(config.agentGateway?.watch !== undefined ? { typedWatch: config.agentGateway.watch } : {}),
    ...(config.agentGateway?.kill !== undefined ? { typedKill: config.agentGateway.kill } : {}),
    logger: logger.child({ component: "agent_runtime" }),
  });
  // HR-V2 (vfs-6, 2026-11-28; S17) — THE THREAD'S SPINE: each spark run's file names the sessions rosetta holds of
  // it (`session` lines, rosetta's id), at each move, in move order (spark-spine.ts). rosetta's id comes from a
  // reload's `selected[]`, the sparks store's listing, or the catalog; what is not listed yet waits, and at the next
  // boot the marks ask again. The sparks store's sessions under a spark's folder that nothing names are attached at
  // every ready and whenever that store's listing moves.
  const sparksBulk = bulkIdOf({ of: "sparks" });
  const catalogKinds = createAgentCatalogReaders(recordCatalog);
  const sparkSpine = new SparkSpine({
    recorder: transcriptRecorder,
    transcripts: sparkTranscripts,
    kindOf: (agent) => catalogKinds.kindFor(agent),
    catalogRows: () => indexCatalog.sessions.rows(),
    sparksSessions: async () => {
      const store = indexRecord.bulks().find((bulk) => bulk.id === sparksBulk)?.store;
      return store === undefined ? null : await index.storeSessions(store);
    },
    sparks: () => sparkStore.list().map((spark) => ({ id: spark.id, folder: spark.folder })),
    marks: () => marks.live(),
    logger: logger.child({ component: "compose.spine" }),
  });
  index.onSelected((rows) => sparkSpine.selected(rows));
  // the catalog's rows name what waits at each of their changes; the sparks store is read again only when a session
  // joined or left the lists, never for a row's own activity
  let catalogSessions = indexCatalog.sessions.size;
  indexCatalog.on("changed", (change: { tables: readonly string[] }) => {
    if (!change.tables.includes("sessions")) return;
    sparkSpine.drain();
    if (indexCatalog.sessions.size === catalogSessions) return;
    catalogSessions = indexCatalog.sessions.size;
    sparkSpine.listingChanged();
  });
  rosettad?.on("transition", (state: { phase: string }) => {
    if (state.phase === "ready") sparkSpine.listingChanged();
  });
  // TH-1 — the transcript hears a spark's own runs from their entry, a re-attach's included (before the inventory that
  // re-attaches them), and lets each go at its end, once the input queue has said what became of its words (below)
  agents.onRunEntered(({ spark, ...entered }) => {
    // D6 — a spark's OWN run alone, read by its own-session `spark`, never by `origin`
    if (spark === undefined) return;
    transcriptRecorder.entered({ ...entered, spark });
    // HR-V2 (vfs-6) — its file now holds its first line: a move that waited for it is written
    sparkSpine.drain();
  });
  // HR-V1 (vfm-3, 2026-11-28; S14.2, S14.3) — every statement that a run holds an agent session is a mark (the store
  // appends one only for a session it does not hold live, and none that a standing tomb outranks); then the seed: one
  // mark for each verified session record whose bound id has no line yet, at EVERY boot, so a mark a crash lost before
  // its sync, or one a set-aside dropped, is made again (S14.1 item 7). Both before the first publish of the record.
  // HR-V2 (vfs-6) — the same statement is the spine's move, after its mark; then every live mark of a spark's own
  // run is a move again (`restore`), what is written already passed over.
  agents.onSessionBound((bound) => {
    marks.note(bound);
    sparkSpine.bound(bound);
  });
  marks.seed(agents.markableRecords());
  sparkSpine.restore();
  // L4 — a project's colour: the monitor deals it, the spend reader reads it
  const projectIdentity = createProjectIdentityStore({
    file: join(config.dataDir, ...LAYOUT.PROJECT_IDENTITY_FILE),
    logger: logger.child({ component: "agent.monitor.identity" }),
  });
  // 2026-12-22 — what each running agent's sessions used, from rosetta's one count (agent-spend.ts). Without a rosettad
  // nothing counts but the runs themselves.
  const spend =
    rosettad === null
      ? null
      : createAgentSpend({
          fold: agents,
          onSessionBound: (listener) => agents.onSessionBound(listener),
          ledger: agents.ledger,
          raiseClock: (runtimeRunId, ranMs) => agents.raiseClock(runtimeRunId, ranMs),
          catalog: indexCatalog,
          index,
          agents: agents.catalog,
          rowOf: (runtimeRunId) => monitor?.rowForRun(runtimeRunId),
          identity: projectIdentity,
          logger,
        });
  // and what the record says of an agent's window, for the agents that don't say it themselves (agent-context.ts)
  const recordOf: ContextSources["record"] =
    spend === null
      ? undefined
      : (run) => recordedContext(run, { agents: agents.catalog, spend, index });
  if (spend !== null && recordOf !== undefined)
    keepRecordedContext({ agents, spend, record: recordOf });
  // PG-9 S4c — DEBUG: a recorded synthetic swarm plays this desktop's boards and monitor in place of
  // the runtime's fold and bus; the runtime above stands, unread by them (debug/swarm-replay.ts)
  const swarm =
    config.debugSwarmCorpus === undefined
      ? null
      : openSwarmReplay({
          path: config.debugSwarmCorpus,
          deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
          logger: logger.child({ component: "debug.swarm" }),
        });
  const boardFold = swarm ?? agents;
  // AR-5d — account usage beside the runtime that owns the adapters: one
  // reading per provider and per persona, polled on the adapter's cadence.
  // Constructed here (not started) so a provider push and a persona change
  // are already listened for; `start()` is after `fieldd.lifecycle.ready`,
  // because a quota is never a boot gate.
  const agentUsage = new AccountUsageService({
    // AC-3 — the catalog's word applied: only providers whose row offers usage
    runtime: agents.usageRuntime(),
    ...(config.agentUsage !== undefined ? { poll: config.agentUsage } : {}),
    logger: logger.child({ component: "agent_usage" }),
  });
  // TC-D6(a), fieldd half — measure-and-surface (Node has no setrlimit).
  const fdSoftLimit = readFdSoftLimit();
  if (fdSoftLimit !== null && fdSoftLimit < 1024) {
    logger.warn(
      "fieldd.boot.fd_soft_limit_low",
      "The fd soft limit is low for a daemon (launchd's 256 default?); raise it at the spawner",
      { fdSoftLimit },
    );
  }
  let diagnostics: DiagnosticsService | null = null;
  let vitals: VitalsService | null = null;
  let pluginUpdatesForCleanup: PluginUpdateManager | null = null;
  let laneLinkForCleanup: MeshLaneLink | null = null;
  /** Set once supersession has ALREADY been reported through `onFatal`, so the
   * boot rollback can report the window only it can see without calling the
   * spawner's fatal hook twice. */
  let supersessionReported = false;

  // everything past pairing is transactional — never leak the client slot
  try {
    const floorPid = config.nativePid;
    await native.connect(
      floorPid === undefined
        ? undefined
        : { running: () => pidAlive(floorPid), waitMs: START_WAIT.FLOOR_MS },
    );
    logger.info("fieldd.native_link.connected", "The native management link connected");
    const diagnosticsService = new DiagnosticsService({
      native,
      logging,
      pluginLogging,
      ...(config.logRoot !== undefined ? { logRoot: config.logRoot } : {}),
      logger: logger.child({ component: "diagnostics" }),
    });
    diagnostics = diagnosticsService;
    await diagnosticsService.start();
    if (config.storage) {
      const storage = config.storage;
      vaultRoutes = await routeAuthority(
        () => {
          storage.publications.check();
          storage.history.checkStorage();
        },
        (token) => meshForTickets?.authorizesVaultLease(token) ?? false,
      );
    }
    const mesh = new MeshClient(native, config.storage?.publications.check, vaultRoutes?.issue);
    if (config.storage) await mesh.prepareVaultRoutes();
    meshForTickets = mesh; // DS-7 — the index minter's serve view
    // WG-D4 — while the floor was held unresponsive its doors were refused, a
    // reconcile's among them: when it answers again, what they would have
    // placed is placed now
    let floorHeld = false;
    supervisor.on("transition", (state: NativeLinkState) => {
      if (state === "up" && floorHeld) void mesh.reconcile();
      floorHeld = state === "unresponsive";
    });
    // UA-3 — the link lifecycle (spec §7.1/§7.2): capture the S1 self-whois
    // login once the node is Running; the stored login is UA-4's trust
    // comparison value. link.json lives under this user's root.
    const linkLogger = logger.child({ component: "link" });
    const links = new LinkService({
      dataDir: config.dataDir,
      native,
      logger: linkLogger,
      // UA-P-0b (D8) — one local user per tailscale account. Read at CAPTURE,
      // not cached at boot: another user may link or unlink while this daemon
      // is resident (UA-D3 — background pairs keep running), and the answer
      // that matters is the one true at the moment a login enters this tree.
      otherUserLinks: () => otherUserLinks(config.dataDir, linkLogger),
      // TS-6 (TS-D13) — a new link keeps the fields made before it on this Mac
      // and owes the sync question, before link.json is written. `docs` is
      // declared below with no await between; a capture lands only after the
      // floor answers, so the binding is live by then.
      beforeLinked: () =>
        oweSyncQuestion({
          ledger: setupLedger,
          docs,
          logger: logger.child({ component: "sync-question" }),
        }),
    });
    links.start();
    // UA-P-0j — the first dial already happened above, so this hears only the
    // re-dials: a floor respawned under this daemon (a crash, a wedge restart)
    // boots holding no posture, and the link service is the one that asks.
    native.on("connected", () => links.floorReconnected());
    // C6-3g: sync is constructed after docs but has to be reachable from its
    // commit hook, so the hook reads a binding that is filled in below. It is
    // optional the whole way down — with the mesh off (the default) `docSync`
    // stays null and every commit takes the same path it always did.
    // *Corrected 2026-11-07 (item 206's boot half, F8): the mesh being off does not leave `docSync` null. The floor's
    // bridge binds with the mesh on or off, so doc sync starts; `docSync` is null after a START the floor answered no.*
    let docSync: DocSyncService | null = null;
    let toolPlane: ToolPlaneService | null = null;
    // CP-3 — the needs-you queue, bound with the tool plane below; its one timer (the re-attach's settle) stops with it
    let needsQueue: NeedsQueue | null = null;
    let presenceRooms: PresenceRoomRouter | null = null;
    // DS-5 (DS-D6) — the holders slice, bound once DeviceService exists below.
    let docHolders: DocHoldersService | null = null;
    // DS-5d — both stop ladders below wait for the ledger's last write (the
    // owner may remove its data root only after it, M162), but BOUNDED (M176):
    // the write is small and best-effort, so a filesystem that never answers
    // costs that write and never the shutdown, and says so.
    const settleDocHolders = async (): Promise<void> => {
      const holders = docHolders;
      if (holders === null) return;
      const budgetMs = config.docHoldersStopMs ?? DOC_HOLDERS_STOP_MS;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const outcome = await Promise.race([
        holders.stop().then(
          () => "settled" as const,
          () => "settled" as const,
        ),
        new Promise<"expired">((resolve) => {
          timer = setTimeout(() => resolve("expired"), budgetMs);
        }),
      ]);
      clearTimeout(timer);
      if (outcome === "expired") {
        logger.warn(
          "fieldd.docs.holders_stop_timeout",
          "The holders ledger did not settle in time; shutdown continues without it",
          { budgetMs },
        );
      }
    };
    // UA-D7 — the user's posture, CACHED because the three sync gates ask
    // synchronously (a commit hook cannot await a settings-document read) and
    // because the settings doc is constructed further down. It starts at the
    // product default, so the window before the first read behaves exactly as
    // fieldd always has; `refreshSyncPosture` below primes it and keeps it
    // current on every settings change.
    let syncPosture: MeshSyncPosture = DEFAULT_APP_PREFERENCES.syncPosture;
    const docs = new DocumentService({
      home: homes.boards,
      logger: logger.child({ component: "docs.service" }),
      // DS-5c (DS-D7) — the home a `local` canvas is given here, and what tells
      // one living elsewhere apart; the roster binds further down (lazy read).
      selfDevice: () => devicesForAgents?.currentDeviceId(),
      onCommit: (commit) => {
        docSync?.onCommit(commit);
        docHolders?.schedule();
      },
    });
    const laneLink = new MeshLaneLink({
      // WIN-D1, same law as the mgmt dial above: field-native binds this lane
      // as a named pipe on win32, so a joined LAYOUT path could only ENOENT —
      // and it would do so inside connect()'s best-effort catch, taking mesh
      // doc sync down silently rather than loudly. (`socketPath` is the option's
      // pre-pipe name, shared with NativeLink; it carries an ENDPOINT.)
      socketPath: nativeEndpoint(config.dataDir, SOCKETS.MESHDATA),
      // Item 345: the keeper before every dial
      beforeDial: () => ensureNativeSocketDir(config.dataDir, logger),
      ...floorPairing,
      bootId,
      logger: logger.child({ component: "mesh.lane" }),
      // CP-1b, item 206 — the link dials itself again after a drop or a failed redial, on fieldd's one back-off
      redial: true,
    });
    laneLinkForCleanup = laneLink;
    const laneIds = new OutboundLaneIdAllocator();
    const laneControl = {
      open: async (req: {
        laneId: number;
        class: "reliable" | "lossy";
        peer: string;
        protocol: "doc-sync" | "presence";
        docId?: string;
      }): Promise<void> => {
        await native.request("native.mesh.lane.open", req);
      },
      close: async (laneId: number): Promise<void> => {
        await native.request("native.mesh.lane.close", { laneId });
      },
      subscribe: async (
        onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
      ): Promise<{ lanes: LaneInfo[] }> => {
        const { snapshot } = await native.subscribe("native.mesh.lane.subscribe", {}, onEvent);
        return (snapshot as { lanes: LaneInfo[] } | undefined) ?? { lanes: [] };
      },
    };
    // UA-P-0f (D5) — "documents sync only among VibeField DESKTOPS that share
    // the same tailscale login identity." This closure is the ONE peer source
    // both doc-sync and presence fan out over, so narrowing it here narrows
    // both, and there is no second list for a caller to reach past it.
    //
    // It reads DeviceService's self-peer set (UA-P-0e), which is built from the
    // tailnet's own WhoIs rather than from anything a peer published. The
    // roster keys by the durable ULID and lanes key by the tailscale node id —
    // the two never collide (T1 §6) — so `selfSyncPeers` hands back the DIAL
    // keyspace and the liveness fold below stays in it too. It reads that set
    // rather than intersecting a SECOND read of the floor's peer list, so there
    // is exactly one place the account boundary is applied.
    //
    // A phone is in this set and has no doc-sync listener: nothing on the phone
    // binds `PORTS.DOC_SYNC_QUIC`. A dial toward one therefore fails at the
    // transport, which `#openLane` already treats as ordinary — logged at info,
    // the peer marked unreachable for that doc, no queue, no retry storm. D5's
    // "a phone never receives a document" holds by the phone having no door,
    // and the failure is quiet by the path that reaches it already being the
    // mesh-down path.
    //
    // CORRECTED 2026-09-30 (DS-5, DS-D7): quiet was not harmless — every commit
    // re-dialed the phone and folded the doc to `peer-offline` (DS §1.2). The
    // closure now keeps only self peers whose roster row says `docHost`; a
    // phone publishes no device slice and leaves it (`docHostPeers`).
    const meshPeers = async (): Promise<Array<{ id: string; online: boolean }>> => {
      const roster = devicesForAgents;
      if (roster === null) return [];
      return docHostPeers(roster.list(), roster.selfSyncPeers());
    };
    // PLUG-P2 — the plugin registry (§9): manifest-only discovery, pre-listen
    // so the first snapshot is warm. No module code loads here (§19.1).
    // P7 — the installed root is fieldd-OWNED: absent on first boot is the
    // normal empty state, so create it rather than report it as a problem
    const installedRoot = join(config.dataDir, ...LAYOUT.PLUGINS_INSTALLED_DIR);
    mkdirSync(installedRoot, { recursive: true });
    // Item 279 (S2) — the installed root is read only once a signed plugin list is configured (a
    // registry verify key). Until then it is withheld from the registry, so nothing put there
    // loads or is reported, and boot leaves the folder as it finds it.
    const listKey = config.registryPublicKey;
    const listKeyed = listKey !== undefined;
    if (!listKeyed) {
      logger.info("fieldd.plugin_registry.installed_withheld", "installed plugins not loaded", {
        reason: "registry_unconfigured",
      });
    }
    const plugins = new PluginRegistryService({
      dataDir: config.dataDir,
      roots: {
        bundled: config.pluginRoots?.bundled ?? [],
        devLinked: config.pluginRoots?.devLinked ?? [],
        ...(listKeyed ? { installed: [installedRoot] } : {}),
      },
      ...(config.bundledTrust !== undefined ? { bundledTrust: config.bundledTrust } : {}),
      // Item 279's S3 (2026-11-19): under the same one condition, each installed revision is held at every load to
      // what its install verified, with the list key (plugin-installed-verify.ts)
      ...(listKey !== undefined
        ? {
            installedTrust: {
              verify: (id: string, selected: InstalledPluginArtifactSelection) =>
                verifyInstalledRevision(installedRoot, id, selected, listKey),
            },
          }
        : {}),
      // MK-O3 (O3-C, 2026-11-12): every plugin from the plugin list is held until the community gate is set below
      communityHold: true,
      // item 457: the records file's writer says a torn copy kept aside and a fall-back to its last good copy
      logger: logger.child({ component: "plugin.registry" }),
    });
    await plugins.refresh();
    // P8b (ESP §8.4): the module authority reads the registry and mints opaque
    // plugin-local tokens. Registry generation orders rebuild observations;
    // each plugin's serving identity decides whether its URLs carry or die.
    const pluginModules = new PluginModuleAuthority({ plugins });
    // OB-D16 (2026-11-25) — the object stickers Godview's panes wear, each read from its plugin's installed bundle and
    // held to `check`'s problems; refused art is said here and left out
    const pluginStickerShelf = createPluginStickerShelf({
      snapshot: () => plugins.snapshot().plugins,
      rootPath: (id) => plugins.rootPath(id),
      onChanged: (listener) => plugins.on("changed", listener),
      refused: (refusal) =>
        logger.warn("fieldd.plugins.sticker_refused", "A plugin's sticker art was not served", {
          plugin: refusal.plugin,
          kind: refusal.kind,
          art: refusal.art,
          reasons: refusal.reasons.join("; "),
        }),
    });

    // C6-3g — cross-device doc sync. BEST EFFORT, and that is the honest shape:
    // the mesh is off by default, so the byte socket usually is not there at
    // all. A failure here must never fail boot — fieldd's local plane works
    // exactly the same without it, which is the whole point of the two-plane
    // split. The next daemon start retries; nothing degrades silently because
    // `lane.open` already answers UNAVAILABLE with the mesh unit's real state.
    // *Corrected 2026-11-06 (item 206's boot half): the next start no longer
    // waits for a daemon restart — the lane link dials on the back-off, and these
    // start once it has said HELLO_OK and mgmt is up (below).*
    // *Corrected 2026-11-07 (item 206's boot half, F8): "the byte socket usually is not there" was false. The floor's
    // bridge binds it with the mesh on or off, so a healthy floor answers the first dial.*
    docSync = new DocSyncService({
      docs,
      control: laneControl,
      bytes: laneLink,
      allocateLaneId: laneIds.allocate,
      // A peer that does not SAY offline gets the attempt (tolerant reader); a
      // failed open records the truth either way.
      peers: meshPeers,
      // UA-P-0f (D5) — the INBOUND half. `peers` above is already the self-peer
      // set, but a lane that ARRIVES never consults it, so the gate is asked
      // here per lane.
      //
      // Both closures read `devicesForAgents`, which is bound further down —
      // after this service starts. That window refuses (`?? false`) rather than
      // admits, which is the correct direction and costs a peer that dials in
      // the first beats of a boot one retry: doc-sync re-opens a lane on the
      // next commit or the next peer-returns re-greet, and a lane is cheap and
      // mortal by design (D5).
      isSelfPeer: (peer) => devicesForAgents?.isSelfPeer(peer) ?? false,
      // DS-5c (D3; UA-P-D5) — and the inbound half of the DOC peer set: the
      // account gate admits a phone, the roster row's `docHost` does not. Same
      // dial keyspace (`tailscaleId`), same predicate as `meshPeers` above, and
      // the same boot window: refused until the roster is bound.
      isDocHost: (peer) => {
        const roster = devicesForAgents;
        return roster !== null && isDocHostPeer(roster.list(), peer);
      },
      // UA-D7 — the one place per-doc intent and user posture are folded
      // together; the service itself never learns that a posture exists.
      resolveIntent: (docId) => resolveSyncIntent(docs.syncIntentOf(docId), syncPosture),
      logger: logger.child({ component: "doc.sync" }),
    });
    presenceRooms = new PresenceRoomRouter({
      control: laneControl,
      bytes: laneLink,
      peers: meshPeers,
      // UA-P-0f — the INBOUND half: a lane arrives without consulting `peers`
      isSelfPeer: (peer) => devicesForAgents?.isSelfPeer(peer) ?? false,
      allocateLaneId: laneIds.allocate,
      logger: logger.child({ component: "presence.room" }),
    });
    // Item 206's boot half (`meshdata-boot-redial` (a), James 2026-11-06 22:56Z; the plan's D-b1 (A), VF-PM 23:20Z) —
    // both services are built above as before and STARTED once the link has said HELLO_OK and mgmt is up: at once when
    // the boot's dial succeeds, or later, on whichever plane comes second. It can be mgmt: a respawned floor binds
    // MeshData inside `start_all` and mgmt after it (`field-native/src/lib.rs`), and their start subscribes over mgmt;
    // only their bytes ride the link.
    // With both planes up, a START is terminal for the boot only when the floor answered no: a refusal that is not
    // retryable, or a throw that is not an RPC's (VF-PM's G2 ruling, 2026-11-07). Anything else waits and runs again: a
    // plane gone, the door refusing while the floor is held unresponsive, a full mesh queue, a request past its
    // deadline. Each service's `start()` leaves it startable; `stop()` could not, since it lets go of the liveness the
    // boot attached. A plane's return runs it again: the link's next `connected`, the supervisor's next `up`. With both
    // up neither need come, because the heartbeat is not behind the mesh queue (H1, ruled (a)), so a retryable failure
    // runs it again on fieldd's one back-off: one ask per 10 s at most, only after a failure. After a shutdown that
    // timer stops at the gate.
    const sync = docSync;
    const rooms = presenceRooms;
    const planesUp = (): boolean => laneLink.connected && native.connected;
    let lanesStarting = false;
    let startFailures = 0;
    // whether the start waits for something to run it again; when it does, it re-arms
    const startWaits = (error?: unknown): boolean => {
      if (planesUp() && !(error instanceof RpcCallError && error.retryable)) return false;
      lanesStarting = false;
      logger.info(
        "fieldd.mesh_lane.start_waits",
        "Doc sync and presence have not started; their start runs again",
        error === undefined ? {} : { error: String(error) },
      );
      if (planesUp())
        setTimeout(() => void startLanes(), reconnectDelayMs(startFailures++)).unref();
      return true;
    };
    const startLanes = async (): Promise<void> => {
      if (lanesStarting || !planesUp()) return;
      lanesStarting = true;
      try {
        await sync.start();
      } catch (error) {
        if (startWaits(error)) return;
        docSync = null;
        presenceRooms = null;
        sync.stop();
        laneLink.close();
        logger.info(
          "fieldd.doc_sync.unavailable",
          "Cross-device document sync is not available on this boot",
          { error: String(error) },
        );
        return;
      }
      // a shutdown or a plane going here: nothing is live yet, and presence does not start on a plane that has gone
      if (startWaits()) return;
      logger.info("fieldd.doc_sync.started", "Cross-device document sync is live");
      try {
        await rooms.start();
      } catch (error) {
        if (startWaits(error)) return;
        presenceRooms = null;
        logger.info(
          "fieldd.presence.unavailable",
          "Document-room presence is not available on this boot",
          { error: String(error) },
        );
        return;
      }
      if (startWaits()) return;
      logger.info("fieldd.presence.started", "Document-room presence routing is live");
    };
    try {
      await laneLink.connect();
    } catch (error) {
      // D-b2 (A): a floor that does not answer the first dial is dialed on the back-off for as long as it stays that
      // way — one failed connect every 10 s at most, its warn said once per run (item 206's policy). A healthy floor
      // binds MeshData with the mesh on or off, so this is a dropped accept, a failed bind or a dying floor.
      logger.info(
        "fieldd.mesh_lane.boot_dial_failed",
        "The MeshData lane link did not connect at boot; it is dialed again on the back-off",
        { error: String(error) },
      );
      laneLink.dialLater();
    }
    laneLink.on("connected", () => void startLanes());
    await startLanes();
    // CP-1b — the lane link redials. It was dialed once per boot, so after a floor restart (NativeLink's "connected")
    // or a dropped socket every lane's bytes went nowhere until fieldd restarted: doc sync's, and now the compose
    // plane's doors, whose bridges redial a restarted floor on their own (CP-1a). Item 206 — the link owns its redial
    // (`redial: true` above: a drop or a failed redial dials again on fieldd's one back-off, 500 ms doubling to 10 s),
    // so a dropped accept costs it one step and never the link; the floor coming back dials it at once. A link this
    // boot closed (doc sync's boot failure above, a shutdown) stays closed.
    // *Corrected 2026-11-06 (item 206's boot half; James ruled `meshdata-boot-redial` (a) at 22:56Z): a failed boot
    // DIAL no longer closes the link — it is dialed again on the back-off, and doc sync and presence start once it has
    // said HELLO_OK and mgmt is up. "Stays closed" now holds for a shutdown and for a START the floor answered no.*
    native.on("connected", () => laneLink.dialNow());
    // mgmt's half of the gate: `up` is mgmt paired and answering. It is said inside that "connected", or, for a floor
    // held unresponsive, on its two clean pongs
    supervisor.on("transition", (state: NativeLinkState) => {
      if (state === "up") void startLanes();
    });
    // MK-2c (2026-11-11, G1, S4): a community plugin installs only once this build draws the switch (MK-4) and the
    // person's switch is on; until then, never, whatever the stored switch says (D4). MK-O3 (O3-C, 2026-11-12): and
    // runs only then, so the installer's gate and the registry's read this one closure. Read at each ask, after the
    // settings doc below exists. MK-O3D (2026-11-14): with the switch drawn, it is the person's switch, read
    // `=== true`: the contract types `communityPlugins` optional, though `effectiveAppPreferences` always sets it.
    const communityAllowed = async (): Promise<boolean> =>
      COMMUNITY_SWITCH_DRAWN &&
      effectiveAppPreferences(await settingsDoc.appValues()).communityPlugins === true;
    // P7 §5.3.1 — fetch/verify/install (user-initiated only; no phone-home)
    const installer = new RegistryInstallService({
      dataDir: config.dataDir,
      plugins,
      removeData: (pluginId): Promise<void> => kvStore.remove(pluginId),
      ...(config.registryUrl !== undefined ? { registryUrl: config.registryUrl } : {}),
      ...(config.registryPublicKey !== undefined
        ? { registryPublicKey: config.registryPublicKey }
        : {}),
      communityAllowed,
      // MK-2c (the floor): an install's or an updates check's index is held to the held list's `generatedAt`
      indexFloor: (): Promise<number | null> => catalog.heldGeneratedAt(),
      // MK-O3 (O3-B, 2026-11-12; James's pick, 03:42:10Z): an install holds the list it verified, here and on every
      // desktop the install reaches through the shared set, as if the person had checked for plugins there
      holdVerifiedIndex: (signed): Promise<boolean> => catalog.holdVerified(signed),
      logger: logger.child({ component: "plugin.install" }),
    });
    // Item 279 (S2) — with the installed root withheld, boot leaves it as it finds it.
    if (listKeyed) await installer.recover();
    // MK-2b (2026-11-11, MK-D5) — the plugin list the Plugins popup reads: held under <dataDir>, re-verified
    // on every read, read afresh only on the person's act (plugins.catalog.refresh)
    const catalog = new PluginCatalogService({
      dataDir: config.dataDir,
      installer,
      plugins,
      logger,
    });
    const emitPluginLog =
      config.pluginLog ??
      ((record: PluginServiceLogRecord): void => {
        const install = plugins.get(record.pluginId);
        if (install === undefined || pluginLogRouter === null) return;
        const provenance = pluginLogProvenance(install, "service");
        if (provenance === null) return;
        pluginLogRouter.accept(provenance, {
          level: record.level,
          message: record.message,
          ...(record.fields !== undefined ? { fields: record.fields } : {}),
          ...(record.event !== undefined ? { event: record.event } : {}),
        });
      });
    // P4 — the dynamic-method router (§14): grants resolve through the plugin
    // registry; providers arrive from the service host (worker port) below.
    const services = new ServiceRegistry({
      grantedCapabilities: (pluginId) => plugins.get(pluginId)?.grantedCapabilities,
      logger: logger.child({ component: "plugin.service.router" }),
    });
    // assigned after listen (workers dial the bound port); handlers guard null
    let serviceHost: ServiceHost | null = null;
    // Assigned with the update manager below. Health may be emitted during
    // bootstrap, so pre-composition is represented as null rather than a
    // fabricated empty owner.
    let runtimeDiagnostics: PluginRuntimeDiagnostics | null = null;
    // P7 §16.6 — assigned at the bootstrap tail (needs serviceHost for
    // restarts); handlers guard null and publish local truth into the doc
    let reconciler: InstallSetReconciler | null = null;
    // P7/D29′ — the system settings doc: fieldd's first live Loro doc (user-
    // scope settings + spine preferences + the §16.6 install-set; provenance-
    // stamped, undoable, install-set outside the undo stack).
    const settingsDoc = new SettingsDocService({
      dataDir: config.dataDir,
      logger: logger.child({ component: "plugin.settings.doc" }),
    });
    // UA-D7 — keep the cached posture honest. A read failure LEAVES the last
    // known value rather than reverting to the default: silently starting to
    // sync docs a user asked to keep home is the one outcome this must not have.
    const refreshSyncPosture = async (): Promise<void> => {
      try {
        syncPosture = effectiveAppPreferences(await settingsDoc.appValues()).syncPosture;
      } catch (error) {
        logger.warn(
          "fieldd.doc_sync.posture_unreadable",
          "The mesh sync posture could not be read; the last known value stands",
          { error: String(error) },
        );
      }
    };
    settingsDoc.on("changed", (event: { section: string }) => {
      if (event.section === "app") void refreshSyncPosture();
    });
    await refreshSyncPosture();
    // MK-O3 (O3-C, 2026-11-12; James's pick "Stop"): community plugins off means none of their code runs. The
    // registry's first refresh, above, had no gate, so it held every plugin from the plugin list. The gate reads the
    // switch and the held plugin list once per refresh. The second refresh runs now, long before anything can ask for a
    // plugin's code: the API listens far below.
    plugins.setCommunityGate(
      communityGate({
        allowed: communityAllowed,
        listedAs: () => catalog.listedAsLookup(),
        logger,
      }),
    );
    await plugins.refresh();
    // MA-3h — Keep, the short path (James, 2026-11-13): the person's kept apps, a
    // root map of the settings document keyed by the fold key's sha256, read
    // HERE, before the fold and the made-app service are built, so neither
    // decides a fold or an idle close before this boot knows who keeps what.
    const keptApps = await MadeAppKeptIntents.open(settingsDoc, {
      logger: logger.child({ component: "made_apps.kept" }),
    });
    // AT-D2 (a) (IN-3, 2026-12-04) — the apps installed as Mac apps, per desktop, beside Keep in the same document:
    // what the follower below tells this desktop's shell about (an app alone since AP-7b).
    const appsInstalled = await AppsInstalled.open(settingsDoc, {
      deviceId: () => devicesForAgents?.currentDeviceId() ?? null,
      logger: logger.child({ component: "apps.installed" }),
    });
    // DS-5 (DS-D6, DS-D18) — the SETTINGS document and the LIBRARY join the
    // Loro-level host as SYSTEM documents, under well-known ids derived from
    // the ACCOUNT (the linked login, else this user root), so every desktop of
    // one account names the same documents and no two accounts do. They sync
    // among the account's desktops by law, never by intent. A relink is a new
    // account: both are re-mounted under the new ids, and the library for the
    // new account is seeded from this device's canvases (UA-D7: what the link
    // carries is the posture's call). The settings document is ONE file per
    // user root, so a relink carries its content to the new account's
    // desktops; the library is one file per account.
    // DS-5b 2026-10-01: the bias is built; settings cross.
    // PB-3 (2026-12-03) — the app data plane (app-data-plane.ts): one synced document per app, mounted with the
    // account's system documents below, and the door every published app's `/.vibefield/v1` reaches, listening
    // before the serves are declared (a published app's route names its port: `appData.door.routeFor(artifactId)`).
    // Which apps it serves is PB-1's registry's to answer (`ServedApps`); until it does, none.
    // A link event can race a serve declaration. Bind the owner before
    // issuing credentials and recheck the live principal on every renewal.
    const enrollPublisher = () => {
      const login = links.status().link?.login;
      if (!login || !config.storage) return;
      try {
        if (config.storage.publications.enrollNewPublisher(config.dataDir, login)) return;
      } catch {
        /* Enrollment failures never grant a route. */
      }
      logger.warn(
        "fieldd.vault.publisher_unverified",
        "Managed publishing awaits local owner review",
        {},
      );
    };
    const publisherLinked = () => {
      const login = links.status().link?.login;
      if (!login) return false;
      try {
        return !config.storage || config.storage.publications.isPublisher(login);
      } catch {
        return false;
      }
    };
    enrollPublisher();
    let artifactsRef: ArtifactService | null = null;
    const appData = createAppDataPlane({
      ...(config.storage ? { storage: config.storage.appData } : {}),
      dataDir: config.dataDir,
      register: (docId, name, doc, owner) => docs.registerSystemDoc(docId, name, doc, owner),
      replicate: (docIds) => docSync?.replicate(docIds, { regreet: true }),
      apps: servedAppDataApps({
        // PB-3's wiring — the apps this Mac serves are its published apps (PB-1's registry): the version on show's
        // folder (whose vibefield.app.json the service reads for `uses` and `rules`) and the app's port for life (absent
        // before its first serve: then no page's origin is its own). The public door carries no data route in this
        // build (PB-D6 (a): a visitor gets just the app), so no public origin is named.
        served: {
          app: (artifactId) => {
            if (config.storage && !publisherLinked()) return undefined;
            const app = publishRef?.servedApp(artifactId);
            if (app === undefined) return undefined;
            const listenPort = artifactsRef?.keptIntent(artifactId)?.listenPort;
            return listenPort === undefined ? app : { ...app, listenPort };
          },
        },
        selfDnsName: () => {
          const url = mesh.serves().find((serve) => serve.name === "product")?.url;
          try {
            return url === undefined ? undefined : new URL(url).hostname;
          } catch {
            return undefined;
          }
        },
        logger,
      }),
      person: {
        linkedLogin: () => links.status().link?.login ?? null,
        face: () => {
          try {
            const me = userMe({ userId: config.userId, root: config.vibefieldRoot, logger });
            return { ...(me.name !== undefined ? { name: me.name } : {}), face: me.face.emoji };
          } catch {
            return {};
          }
        },
        isRefusedNode: (nodeId) => devicesRef?.isRefusedNode(nodeId) ?? false,
      },
      logger,
    });
    let systemDocs: {
      account: string;
      library: LibraryDocService;
      unregister: Array<() => void>;
    } | null = null;
    const linkedAccount = () => systemAccount(links.status().link?.login ?? null, config.userId);
    let requestedAccount: string | null = linkedAccount();
    const mountSystemLibrary = async (account: string): Promise<void> => {
      if (systemDocs?.account === account) return;
      if (systemDocs !== null) {
        projectsWritable = false; // PJ-2 — no act lands on the library leaving
        const previous = systemDocs;
        systemDocs = null;
        for (const off of previous.unregister) off();
        await previous.library.dispose();
        if (requestedAccount !== account) return;
      }
      const library = new LibraryDocService({
        home: homes.boards,
        docId: systemDocId("library", account),
        logger: logger.child({ component: "docs.library" }),
      });
      await library.ready();
      if (requestedAccount !== account) {
        await library.dispose();
        return;
      }
      // PJ-2 (D5) — a link keeps the records this desktop made unlinked; a
      // carry that fails costs the carry, never the boot (the local library
      // stays as it was, and the next mount carries again)
      try {
        const carried = await carryLocalProjects({
          home: homes.boards,
          userId: config.userId,
          account,
          into: library,
          logger: logger.child({ component: "docs.library" }),
        });
        if (carried > 0)
          logger.info("fieldd.projects.records_carried", "Project records carried into the link", {
            records: carried,
          });
      } catch (error) {
        logger.warn("fieldd.projects.records_not_carried", "Project records were not carried", {
          error: error instanceof Error ? error.message.slice(0, 200) : String(error),
        });
      }
      // Registered only once loaded: its P7 install-set migrates in `ready()`,
      // and no whole entry may cross before it has (`settings-doc.ts`).
      await settingsDoc.ready();
      if (requestedAccount !== account) {
        await library.dispose();
        return;
      }
      projectLibrary = library;
      projectGroups.followLibrary(library);
      projectsWritable = true;
      systemDocs = {
        account,
        library,
        unregister: [
          docs.registerSystemDoc(
            systemDocId("settings", account),
            "Settings",
            settingsDoc.hostDoc(),
            settingsDoc.hostOwner(),
          ),
          docs.registerSystemDoc(library.docId, "Library", library.doc, library.hostOwner()),
        ],
      };
      await docs.attachLibrary(library, (entry) =>
        resolveSyncIntent(entry.syncIntent, syncPosture),
      );
    };
    const mountSystemDocs = async (account: string): Promise<void> => {
      if (requestedAccount !== account) return;
      await mountSystemLibrary(account);
      if (requestedAccount !== account) return;
      // The app records this person kept before the link come with them into the login's, once (app-data-carry.ts,
      // 2026-12-19), with neither account's mounted. A carry that fails costs the carry, never the boot: the next mount
      // carries again. Only with a vault, where each account's records have a folder of their own. Without one both
      // accounts' documents share one folder, the unlinked account's always beside the login's, and the carry's rule
      // moves nothing there. (Corrected 2026-12-19: it ran without a vault too, said to hold the same rule there.)
      const unlinked = systemAccount(null, config.userId);
      const storage = config.storage;
      if (storage && account !== unlinked)
        try {
          await appData.store.unmount();
          const from = storage.heldAppData(unlinked);
          const to = { account, root: storage.appData(account).root };
          const carried = from
            ? await carryUnlinkedAppData({ account: unlinked, root: from }, to)
            : 0;
          if (carried > 0)
            logger.info("fieldd.app_data.records_carried", "App records carried into the link", {
              documents: carried,
            });
        } catch (error) {
          logger.warn("fieldd.app_data.records_not_carried", "App records were not carried", {
            error: error instanceof Error ? error.message.slice(0, 200) : String(error),
          });
        }
      if (requestedAccount !== account) return;
      // PB-3 — the account's app data: its index and every app document it lists. A failure costs the apps' data
      // calls (they answer `starting`), never the boot.
      await appData.store.mount(account).catch((error: unknown) =>
        logger.warn("fieldd.app_data.mount_failed", "The apps' data was not mounted", {
          error: String(error),
        }),
      );
      // DS-5 (DS-D7) — the system documents toward every awake desktop now.
      if (requestedAccount === account) docSync?.replicate(docs.systemDocIds(), { regreet: true });
    };
    // Stop the old app grants immediately, including during a slow library
    // load. Serialize remounts so a delayed login cannot replace a newer one.
    let mounting = mountSystemDocs(requestedAccount);
    const onAccountChanged = () => {
      const account = linkedAccount();
      if (requestedAccount === account) return;
      requestedAccount = account;
      appData.store.revoke();
      if (config.storage) {
        mesh.invalidateVaultLeases();
        appData.door.rotateAll();
        enrollPublisher();
        void artifactsRef
          ?.refreshAppRoutes()
          .catch(() =>
            logger.warn(
              "fieldd.vault.routes_pending",
              "App routes will be retried on reconciliation",
              {},
            ),
          );
      } else appData.service.revokeStreams();
      mounting = mounting
        .then(() => mountSystemDocs(account))
        .catch((error) =>
          logger.warn("fieldd.docs.system_remount_failed", "System documents were not re-mounted", {
            error: String(error),
          }),
        );
    };
    links.on("changed", onAccountChanged);
    await mounting;
    // P5 — settings + KV storage (§16.2/§16.3); user scope rides the doc
    const settings = new PluginSettingsService({
      dataDir: config.dataDir,
      plugins,
      settingsDoc,
      logger: logger.child({ component: "plugin.settings" }),
      ...(config.secretStore !== undefined ? { secretStore: config.secretStore } : {}),
    });
    const kvStore = new PluginKvStore(homes.plugins, logger.child({ component: "plugin.storage" }));
    // P6 — §17.1 supervised children: fieldd owns the group, the env strip,
    // and the ladder; cwd stays inside the plugin's own directories. A vault's
    // folder is never one of them (2026-12-16): a process standing in it would
    // keep the drive from being unplugged.
    const processes = new ProcessService({
      logger: logger.child({ component: "plugin.process" }),
      allowedCwdRoots: (pluginId) => {
        const roots = [join(config.dataDir, "plugins", pluginId)];
        const install = plugins.rootPath(pluginId);
        if (install !== undefined) roots.push(install);
        return roots;
      },
    });
    // P6 — §17.3 endpoint adoption: mandatory health, dead = visible.
    const endpoints = new EndpointService({
      logger: logger.child({ component: "plugin.endpoints" }),
    });
    // P6 — §17.4 MCP: contribute projects DECLARED methods (schemas from the
    // daemon-internal declaration map — sanitized snapshots never carry them);
    // consume runs client sessions. Stdio children get the same env law as
    // every plugin-adjacent child (EL7), spawned daemon-side with pipes.
    const mcp = new McpService({
      logger: logger.child({ component: "plugin.mcp" }),
      registry: {
        get: (pluginId) => {
          const record = plugins.get(pluginId);
          if (record === undefined) return undefined;
          const contributes = plugins.declaredContributes(pluginId);
          const declaredMethods = new Map<
            string,
            { kind: string; input: object; output?: object }
          >();
          for (const svc of contributes?.services ?? [])
            for (const mth of svc.methods)
              declaredMethods.set(`${svc.namespace}.${mth.name}`, {
                kind: mth.kind,
                input: mth.input,
                ...(mth.kind !== "subscription" ? { output: mth.output } : {}),
              });
          const tools = contributes?.mcp?.tools;
          return {
            enabled: record.enabled,
            grantedCapabilities: record.grantedCapabilities,
            ...(tools !== undefined ? { mcp: { tools } } : {}),
            declaredMethods,
          };
        },
        list: () => plugins.list().map((r) => r.id),
      },
      callDynamic: (method, params) => services.callProjected(method, params),
      providerUp: (ns) => services.providerUp(ns),
      // The spawn seam is process-service's own MCP door, not a closure here:
      // as a closure it applied the child-env law (EL7) but skipped §17.1's
      // executable policy, so the two doors into one subsystem disagreed about
      // what a config may name. Composition roots wire; policy lives with it.
      spawn: spawnMcpStdio,
    });
    // C3 — the serve route secret (thinking-c3 §1): the provenance proof
    // shared by exactly two parties, this process and the sidecar's route
    // config. 192-bit; base64url is path-safe. Never logged, never in
    // serve.list responses (the Rust side redacts); rotation = restart.
    //
    // UA-P-0d (D7) — AND NEVER IN A URL ANYBODY ELSE HOLDS. It used to be
    // appended here, so the "capability URL" a phone dialled carried the secret
    // — into `field.devices.v1`, which truffle's `FileBackend` then wrote to
    // disk in a directory that was not 0700. A same-uid process that read that
    // file and forged the injected headers had the self grant.
    //
    // The secret is the sidecar's TARGET path now (`build_serve_config`), so
    // the sidecar adds it on forward and a caller dials the bare root. fieldd's
    // door is untouched: the backend sees `/t/<secret>` exactly as before.
    // What a peer holds is a LOCATOR — where the door is — and never a key.
    const servePathSecret = randomBytes(24).toString("base64url");
    const capabilityUrl = (base: string | undefined): string | undefined =>
      base === undefined ? undefined : base.replace(/\/+$/, "");
    // -- health aggregation: native deltas + link liveness, one stream out --
    let latestHealth: NativeHealth | null = null;
    // PB-1 — the published apps (publish-service.ts), built with the artifact service in the boot below; the tool
    // plane's artifacts room is built before it and asks through this ref, answering `starting` until then
    let publishRef: PublishService | null = null;
    // PB-2 — the shares (share-service.ts), built beside it; the made apps' rows read their public mark through it
    let sharesRef: ShareService | null = null;
    const sharedRowListeners = new Set<() => void>();
    const requirePublish = (): PublishService => {
      if (publishRef === null)
        throw new RpcCallError("UNAVAILABLE", "publishing is starting", true, {
          service: APP_PUBLISH.SERVICE,
          state: APP_PUBLISH.STATE_NOT_STARTED,
        });
      return publishRef;
    };
    let detachArtifactHealth: (() => void) | null = null;
    const healthListeners = new Set<(h: FielddHealth) => void>();
    // WP12 L2b — set by the consented stop below, the moment before the floor is asked to go
    let restartScheduled: RestartScheduled | null = null;
    // Item 600 (2026-11-19): a product client reads this answer as contracts' SystemHealthV1, so the
    // literal is held to it as well as to FielddHealth: both, because the contract alone would widen the
    // literal states FielddHealth names ("up", "ready") to string.
    const health = (): FielddHealth =>
      ({
        fieldd: {
          state: "up",
          bootId,
          contractsVersion: CONTRACTS_VERSION,
          startedAt,
          pid: process.pid,
          fdSoftLimit,
        },
        nativeConnected: native.connected,
        nativeLink: supervisor.health(),
        nativePid: supervisor.currentPid ?? null,
        nativeBuild: native.nativeBuild ?? null,
        nativeLastExit: native.lastExit ?? null,
        restartScheduled,
        native: latestHealth,
        rosettad: rosettad?.health() ?? ROSETTAD_UNCONFIGURED, // the projection, never state()
        workspace: workspace.supervisor.health(),
        docs: docs.health(),
        plugins: plugins.health(),
        logging: logging?.health() ?? null,
        pluginLogging: pluginLogging?.health() ?? null,
        pluginRuntime: {
          serviceHost: serviceHost?.census() ?? null,
          serviceRegistry: services.state(),
          diagnostics: runtimeDiagnostics?.state() ?? null,
        },
        audit: audit.health(),
        artifacts: artifactsRef?.health() ?? {
          count: 0,
          storage: "ready",
          sources: { ready: 0, unavailable: 0, pending: 0 },
          retiring: 0,
        },
        apps: {
          ready: indexApps.ready,
          rows: indexApps.table.size,
          serves: madeAppsRef?.health() ?? { apps: 0, open: 0, retiring: 0, storage: "ready" },
        },
        mesh: {
          // serves() is the FUSED view (reconcile ∘ runtime — mesh-client C3)
          serves: mesh.serves().map((s) => {
            // The provenance secret belongs only to the product serve. Artifact
            // URLs are exact Truffle results with a root route.
            const url = s.name === "product" ? capabilityUrl(s.url) : s.url;
            return {
              name: s.name,
              status: s.status,
              ...(url !== undefined ? { url } : {}),
              ...(s.error !== undefined ? { error: s.error } : {}),
            };
          }),
        },
      }) satisfies FielddHealth & SystemHealthV1;
    const emitHealth = () => {
      const h = health();
      for (const fn of healthListeners) fn(h);
    };
    audit.on("health", emitHealth);

    const { snapshot } = await native.subscribe(
      "native.lifecycle.health.subscribe",
      {},
      (payload) => {
        latestHealth = payload as NativeHealth; // deltas + reconnect re-snapshots (P5)
        // the mesh node's own word reaches the mesh facade, which re-places the
        // desired serves on a turn to up and says so ("node-up")
        mesh.noteNodeState(meshNodeUp(latestHealth));
        // TS-1 (P2) — and the link reads the node at once when its unit moves,
        // so a sign-in finished in the browser lands within a beat, not 15 s
        links.noteFloorHealth(latestHealth.units);
        emitHealth();
      },
    );
    latestHealth = snapshot as NativeHealth;
    mesh.noteNodeState(meshNodeUp(latestHealth));
    links.noteFloorHealth(latestHealth.units);
    // link down/up flips stream immediately (each backoff attempt re-emits; cheap and honest)
    native.on("reconnecting", emitHealth);
    native.on("connected", emitHealth);
    supervisor.on("transition", emitHealth);
    rosettad?.on("transition", emitHealth);
    workspace.supervisor.on("transition", emitHealth);
    detachHealthSources = () => {
      audit.off("health", emitHealth);
      native.off("reconnecting", emitHealth);
      native.off("connected", emitHealth);
      supervisor.off("transition", emitHealth);
      rosettad?.off("transition", emitHealth);
      workspace.supervisor.off("transition", emitHealth);
      mesh.off("reconciled", emitHealth);
      mesh.off("serves-changed", emitHealth);
      plugins.off("changed", emitHealth);
      detachArtifactHealth?.();
      detachArtifactHealth = null;
    };

    // TM-2 (TM-D2, F-H2) — THE ONE READING of "is this device carrying its
    // terminal doors onto the tailnet RIGHT NOW", answered as the live serve
    // itself or `undefined`. The ticket mint and `DeviceCapabilities.terminalMesh`
    // ask the same question, so they ask it here.
    //
    // Three conditions, every one of them about what is SERVING rather than
    // what this daemon asked for:
    //   · the serve is `active` in the fused view. ERRATA (F-L6c, 2026-09-14):
    //     the note that stood here called that "the node reporting the proxy
    //     running, not this daemon's own reconcile verdict", and that is not
    //     what the code does — `MeshClient.fuse` falls back to the reconcile
    //     record whenever the runtime stream has said nothing about this serve,
    //     and a successful `serve.add` writes `active` directly. So `active`
    //     means "the node took it and has not since reported it stopped or
    //     failed", which is weaker than a live liveness proof and is the
    //     strongest thing available without one.
    //   · it carries at least one route — the sidecar was handed a cell.
    //   · the url composes — `remoteCellEndpointsFor` refuses anything that is
    //     not a dialable http(s) origin instead of inventing one.
    //
    // WHY THE CAPABILITY MOVED HERE: it used to answer with
    // `native.terminalMeshPublished()`, the floor's own boolean off the hello.
    // That is only the FIRST of the driver's three gates (a captured login and
    // a routable cell are the other two), so a desktop whose floor publishes
    // and whose login is not captured yet — the whole pre-capture window, or a
    // corrupt `link.json` — advertised "another device can attach here" while
    // ZERO routes were on the tailnet. `devices.ts` promises that field is "the
    // fact a REMOTE reader needs", and a card drawn on it was tappable and dead.
    // SP-3 — the reading itself is the route driver's (`publishedTerminalRoutes`
    // in terminal-serve.ts, over route-serve.ts's `publishedServe`).
    const publishedTerminalServe = () => publishedTerminalRoutes(mesh.serves());

    // -- Terminal floor (NF-3, native-floor spec §6): the observed inventory +
    // the D6 ticket seam. Tolerant of a floor-less native (no endpoints on the
    // hello → honest UNAVAILABLE at the ticket methods) and of the mock mgmt
    // server (its generic subscribe snapshot parses as no inventory).
    //
    // NF-6: ensureStarted never throws and never fatals the boot. The old
    // try/catch here had BOTH failure modes the review named: a refused
    // subscribe killed the whole daemon, and a transient link drop was
    // swallowed with the failed subscribe DELETED from NativeLink's replay map
    // — a daemon booting through that window had a dead inventory forever
    // (list = [], every openTicket NOT_FOUND). Re-arming on every "connected"
    // keeps trying until it takes; once armed, NativeLink's own replay owns it.
    // DS-1b — the production rewriter is built beside the egress routes it
    // rides (below PeerLink); this service is built long before them, so it
    // holds a delegate that reads the rewriter once it exists (NO_EGRESS's
    // honest refusal until then). A test seam's rewriter outranks both.
    let egressCellRewriter: EgressCellRewriter | undefined;
    const terminals = new TerminalService({
      releasesFile: join(config.dataDir, ...LAYOUT.TERMINAL_RELEASES_FILE),
      link: native,
      logger: logger.child({ component: "terminal.service" }),
      // Item 345: the keeper before every dial of a local cell's sockets
      beforeDial: () => ensureNativeSocketDir(config.dataDir, logger),
      ...(config.terminalBirthWaitMs !== undefined
        ? { birthWaitMs: config.terminalBirthWaitMs }
        : {}),
      ...(config.terminalClassRoutes !== undefined
        ? { classRoutes: config.terminalClassRoutes }
        : {}),
      remoteCellRewriter: config.terminalRemoteCellRewriter ?? {
        rewrite: (deviceId, endpoints) =>
          (egressCellRewriter ?? NO_EGRESS).rewrite(deviceId, endpoints),
      },
      // TM-2 (TM-D2) — the doors a TAILNET self peer is told to dial, read off
      // the LIVE terminal serve (`publishedTerminalServe` above) plus one
      // condition only this caller has: THIS cell's route is in the published
      // set. A ticket minted in the window between a cell's birth and its route
      // landing would name a path the sidecar answers 404 for, and a 404 is not
      // a state any client can act on. Anything missing is `doors_not_published`.
      // SP-3 — the route driver builds the set (`cellEndpointsFrom`).
      remoteEndpoints: (cellBootId) => cellEndpointsFrom(mesh.serves(), cellBootId),
      // GT-7 — Import file… / Export… / Reveal: the api's internal shell
      // doors, read at call time (the api is built after this service).
      shell: () => shellApi,
      // AR-7d — read at every birth: the test seam, else the gateway's answer
      // (`shellIntegrationRef` above; null until AR-7b's service sets it).
      shellIntegration: (shell) =>
        (config.terminalShellIntegration ?? shellIntegrationRef)?.(shell),
      // SB-2 (AR-7g) — a shell born under an Agent Profile: the set, its
      // sign-ins and puppeteer's binding over them, from the agent runtime
      // this daemon composed (the test seam, else the runtime's own answer)
      profileBinding: config.terminalProfileBinding ?? runtimeProfileBinding(agents.runtime),
      // SB-2 — which shells were born bound, on disk under this user's root:
      // the floor outlives fieldd, and so must the record of what it holds
      bindings: new TerminalBindingStore({
        file: join(config.dataDir, ...LAYOUT.TERMINAL_BINDINGS_FILE),
        logger: logger.child({ component: "terminal.bindings" }),
      }),
      // TL-4a — the scheme every local session is told, on disk under this
      // user's root: a session born with the app closed is told it too
      scheme: new TerminalSchemeStore({
        file: join(config.dataDir, ...LAYOUT.TERMINAL_SCHEME_FILE),
        logger: logger.child({ component: "terminal.scheme" }),
      }),
      // item 42 — the roster each attach grant's holder face is named from
      // (`holderFaceFor`), read at the mint: the DeviceService is bound further
      // down, and a mint before it carries no face rather than a guessed one
      holderFaces: () => devicesForAgents,
      // IL-D4 — fieldd's own half of the inventory's age reads the floor's
      // supervision: the stream reaches fieldd only while the link is "up" and
      // the floor ticks; and a stale door names WG-D4's held floor first
      supervision: supervisor,
      inventoryTimings: {
        ...(config.nativeSupervisionTimings?.TICK_STALE_MS !== undefined
          ? { tickStaleMs: config.nativeSupervisionTimings.TICK_STALE_MS }
          : {}),
        ...config.terminalInventoryTimings,
      },
    });
    native.on("connected", () => void terminals.ensureStarted());
    await terminals.ensureStarted();
    // WG-E6 — the wedge ladder's census reads the cells through this service
    floorCensus = (forStop) => terminals.floorCensus(forStop);
    // AR-3 — lend the floor to the agent runtime, and feed the fold: the
    // floor's exit facts become puppeteer's `handleProcessExit` (or verify a
    // login pane's persona), every inventory joins the rows to their cells
    // and backstops an exit the cell's connection never reported.
    terminalsRef = terminals;
    terminals.onSessionExited((event) => void agents.handleTerminalExit(event));
    terminals.onInventory((rows) => agents.handleInventory(rows));
    // AR-4 — the FIRST inventory is the re-attach, and ensureStarted may have
    // applied it before the listener above existed: feed what the floor
    // already said, so a boot onto a quiet floor re-attaches now and not at
    // the floor's next change.
    if (terminals.observation() !== undefined) agents.handleInventory(terminals.list());
    // AR-7b — the agent gateway, over the floor just lent: a typed agent is a
    // managed agent. Its start probes the launcher's runtime, reads the
    // process table and may read an agent's install, so it is begun here and
    // never awaited by the boot; its FIRST write is the shell integration,
    // ahead of all three (A2), so a pane born a moment from now is born
    // integrated and not bare for life. A start that fails leaves fieldd
    // whole and the launchers as they were.
    const gateway =
      config.agentGateway?.enabled === false
        ? null
        : new AgentGatewayService({
            userRoot: config.dataDir,
            runtime: agents.runtime,
            catalog: createAgentCatalogReaders(config.agentCatalog ?? AGENT_CATALOG),
            terminals: () => terminalsRef,
            fold: agents,
            runBriefing: (provider) => briefings.forRun(provider),
            // the install the runtime itself launches, read for the agents
            // that are given a launcher and no other
            executables: (providers, signal) =>
              agents.distribution.launchExecutables(providers, signal),
            // AR-7d — the seam: the service's answer once its home is
            // written, and nothing (a shell born as before) once it stops
            onShellIntegration: (integration) => {
              shellIntegrationRef = integration;
            },
            ...(config.agentGateway?.shimScript !== undefined
              ? { shimScript: config.agentGateway.shimScript }
              : {}),
            ...(config.agentGateway?.launcher !== undefined
              ? { launcher: config.agentGateway.launcher }
              : {}),
            ...(config.agentGateway?.retryMs !== undefined
              ? { retryMs: config.agentGateway.retryMs }
              : {}),
            // item 537 (2026-11-18, EL7) — the gateway reads the process table, and a pid's start, the runtime's
            // way: `ps` under the agents' allow-list snapshot, never this process's own environment (a test's
            // table, when one is given, stands in for the table: `agents.processTable` defers to it)
            processTable: agents.processTable,
            processStartedAt: agents.processStartedAt,
            ...(config.agentGateway?.runtimeFacts !== undefined
              ? { runtimeFacts: config.agentGateway.runtimeFacts }
              : {}),
            ...(config.agentGateway?.hold !== undefined ? { hold: config.agentGateway.hold } : {}),
            audit: (mutation, effect, describe) => audit.requiredSystem(mutation, effect, describe),
            logger: logger.child({ component: "agent_gateway" }),
          });
    gatewayRef = gateway;
    const startGateway = (): void => {
      gateway
        ?.start()
        .catch((error: unknown) =>
          logger.error(
            "fieldd.agents.gateway_start_failed",
            "The agent gateway did not start; a typed agent is not managed until it does",
            error,
          ),
        );
    };
    startGateway();
    const refreshGateway = (): void => {
      gateway?.refresh().catch((error: unknown) =>
        logger.warn("fieldd.agents.gateway_refresh_failed", "The launchers were not refreshed", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    };

    // T1 §1 — the tailnet door's node-id correlation. DeviceService is built
    // AFTER ProductApi, so this is a let-ref, not a closure over the const:
    // a hello racing the bootstrap window resolves to undefined (claim
    // fallback), never a TDZ crash (the C6-6 supersession lesson).
    let devicesRef: DeviceService | null = null;
    // Item 406 (Q-PM2) — a node that speaks to this desktop as a phone (its product hello says
    // "ios", or fieldd mints its freeway approval, which only a phone's hello carries) is
    // remembered in the account's known phones: its row's positive fact, and its row after a
    // restart. Never awaited by the door that heard it; a write that fails is a line, and the
    // phone's next hello tries again. Declared before the api, so a hello racing the boot finds it.
    const rememberPhone = (seen: PhoneSeen, via: PhoneEvidence): void => {
      const roster = devicesRef;
      if (roster === null) return;
      // the review's folds (5) — never a device ever seen as a desktop, its slice away or not: a
      // forwarded approval names the device its peer says, and a slice-less desktop passes the
      // approver's own test
      if (roster.seenAsDesktop(seen.deviceId)) return;
      const name = roster.get(seen.deviceId)?.name;
      // DV-2 (2026-12-01) — a phone's product hello reached THIS desktop: it is the phone's home
      // (its stable id, WO-4), which the Devices map tethers it to; a freeway approval says none
      const home = via === "product" ? roster.localDeviceId() : undefined;
      const remembered = settingsDoc.rememberPhone(
        seen.deviceId,
        { tailscaleId: seen.tailscaleId, via, name, ...(home !== undefined ? { home } : {}) },
        roster.currentDeviceId(),
      );
      void remembered.catch((error: unknown) =>
        logger.warn("fieldd.devices.phone_not_remembered", "A phone was not remembered", {
          deviceId: seen.deviceId,
          error: String(error),
        }),
      );
    };
    // WIN-D5 — what "please stop" means is the process owner's to define
    // (bin.ts: graceful stop then exit); late-bound because stop() closes over
    // resources constructed after the api below.
    let shutdownRequested: (() => void) | null = null;
    // AL-7 — the shell lease reads its holders' closes; late-bound because it counts the floor's sessions, and the
    // terminal service is constructed after the api.
    let shellLeaseRef: ShellLease | null = null;
    // PG-3b — a peer connection's carried screens go with it; late-bound because
    // the screens are built with the monitor's doors, after the api.
    let agentScreensRef: AgentScreens | null = null;
    let shellAbsenceRef: ShellAbsence | null = null;
    const api = new ProductApi({
      // UA-D12 — ephemeral default; the fixed registry number is legacy
      // documentation, and product.json is the only discovery
      port: config.controlPort ?? 0,
      tokens,
      ...(config.allowedOrigins ? { allowedOrigins: config.allowedOrigins } : {}),
      tailnetPathSecret: servePathSecret,
      correlateNodeId: (nodeId) => devicesRef?.deviceIdByNodeId(nodeId),
      // D1 (2026-10-01) — the peer KIND needs that device's roster row to be a
      // desktop (`docHost`) as well; before the roster exists, nothing is one
      isDocHost: (deviceId) => devicesRef?.isDocHost(deviceId) ?? false,
      logger: logger.child({ component: "product.api" }),
      ...(config.userId !== undefined ? { userId: config.userId } : {}),
      // UA-4 — the door's comparison value (UA-D13): read fresh per hello, so
      // a capture landing mid-uptime activates the law without a restart
      getLinkedLogin: () => links.status().link?.login ?? null,
      onConnectionClosed: (connectionId) => {
        shellLeaseRef?.closed(connectionId);
        agentScreensRef?.connectionClosed(connectionId);
      },
      // Item 406 (Q-PM2) — a phone's product hello is its positive fact (`phoneAtHello`)
      onHello: (ctx) => {
        const seen = devicesRef === null ? null : phoneAtHello(ctx, devicesRef);
        if (seen !== null) rememberPhone(seen, "product");
      },
      // Item 406 (S3; Q-PM5, Q-PM6) — the account's refusals as the roster last read them: a
      // removed phone's node is answered the word at its hello, a headerless same-login hello is
      // refused while any stands, and a peer's forward for a removed phone is refused. Until the
      // roster's first pass has read them, nothing was refused. *Corrected 2026-11-14 (item 430, the
      // errata rule): since item 406's F3 they are read before the door listens, and since item 429
      // the door's route stands only after that pass.* Item 430: while one stands, a node no pass of
      // this daemon has seen waits for one (`confirmNode`); before the roster exists, it is unseen.
      isRefusedNode: (nodeId) => devicesRef?.isRefusedNode(nodeId) ?? false,
      refusalsStand: () => devicesRef?.hasRefusals() ?? false,
      isRefusedDevice: (deviceId) => devicesRef?.isRefused(deviceId) ?? false,
      confirmNode: async (nodeId) => (await devicesRef?.confirmNode(nodeId)) ?? "unseen",
      // OB custody (C2) — sealed: the shell pairs under the secret it handed, for this boot and this port, and is
      // granted what the bearer's grant was. A paired connection's principal carries an id of the token id space
      // with no bearer behind it (`TokenService.holdId`).
      ...(custody !== undefined
        ? {
            shellPairing: {
              secretHex: custody.shell,
              bootId,
              scopes: [...SCOPES],
              holdId: () => tokens.holdId(),
              releaseId: (tokenId: string) => tokens.releaseId(tokenId),
            },
          }
        : {}),
    });
    diagnosticsService.register(api);
    // VT-1 — the vitals recorder (`vitals-service.ts`): the floor measures, and these are the processes fieldd can
    // name because it started them or was told their pid. Each answers from memory. A terminal's process is named
    // by its role, or by the agent fieldd launched in it (VT-2c), never by its title: a title can hold a folder or a
    // command, which never reaches a row (VT-D4).
    const one = (
      pid: number | null | undefined,
      role: VitalsNamedProcess["role"],
    ): VitalsNamedProcess[] =>
      typeof pid === "number" && pid > 0 ? [{ pid, group: "fieldd", role }] : [];
    // VT-3 — what fieldd says of itself (`own-vitals.ts`): its loop's busy share, its collections' pauses and its
    // slowest request, folded when the recorder makes a sample. No timer of its own.
    const ownVitals = new OwnVitals();
    api.observeRequests((method, ms) => ownVitals.noteRequest(method, ms));
    const vitalsService = new VitalsService({
      native,
      logger: logger.child({ component: "vitals" }),
      own: ownVitals,
      sources: [
        () => one(process.pid, "fieldd"),
        () => one(rosettad?.health().pid, "rosettad"),
        () => one(workspace.supervisor.health().pid, "files-host"),
        () => one(transcriptHost.health().pid, "transcripts-host"),
        // VT-2c — the plugins' supervised children, by their plugin's title, and the MCP servers fieldd started
        () =>
          pluginProcessVitalsRows(processes.stat(null), (pluginId) => plugins.get(pluginId)?.title),
        () => mcpServerVitalsRows(MCP_STDIO_CHILDREN.pids()),
        // VT-2c — a terminal fieldd launched an agent in says the agent, by the catalog's label (`vitals-sources.ts`)
        () =>
          terminals.observation() === undefined
            ? []
            : terminalVitalsRows(
                terminals.list(),
                () => agents.list().sessions,
                (agentId) =>
                  (config.agentCatalog ?? AGENT_CATALOG).find((entry) => entry.id === agentId)
                    ?.label,
              ),
      ],
    });
    vitals = vitalsService;
    vitalsService.register(api);
    // VT-5 — a CPU profile of fieldd taken from inside it, armed by hand in the Vitals window (`vitals-profile.ts`)
    const vitalsProfiler = new VitalsProfiler({
      dir: join(config.dataDir, ...LAYOUT.VITALS_CAPTURES_DIR),
      logger: logger.child({ component: "vitals" }),
    });
    vitalsProfiler.register(api);
    // VT-4b — incidents ride the recorder's doors, and fieldd's own children are followed for theirs
    vitalsService.useIncidents(vitalsIncidents);
    vitalsIncidents.register(api);
    if (rosettad) unfollowChildren.push(vitalsIncidents.followChild(rosettad, "rosettad"));
    unfollowChildren.push(vitalsIncidents.followChild(workspace.supervisor, "files-host"));
    unfollowChildren.push(vitalsIncidents.followChild(transcriptHost, "transcripts-host"));
    // VT-2b (VT-D2) — the recorder's switch is an app preference (Settings → Diagnostics, "Record vitals"). It is
    // read before the first attach, so a recorder the person turned off never reads the floor's backlog, and again
    // at every change: a change made here, one merged from another of the person's desktops, and an undo of either
    // (which the settings doc says under its own section name).
    const followVitalsSwitch = async (): Promise<void> => {
      try {
        vitalsService.setRecording(
          effectiveAppPreferences(await settingsDoc.appValues()).recordVitals,
        );
      } catch (error) {
        logger.warn(
          "fieldd.vitals.switch_unreadable",
          "The vitals recorder's switch could not be read; the recorder stays as it is",
          { error },
        );
      }
    };
    settingsDoc.on("changed", (event: { section: string }) => {
      if (event.section === "app" || event.section === "settings") void followVitalsSwitch();
    });
    await followVitalsSwitch();
    // VT-4b — after the switch is read, so a recorder turned off keeps no incident held since the boot began
    vitalsIncidents.attach(vitalsService);
    await vitalsService.start();
    shellApi = api;
    api.register("audit.append", (ctx, params) => audit.appendFromCaller(ctx, params));

    api.register("shell.dialog.pickFolder", async (ctx, params) => {
      const parsed = ShellDialogPickFolderParams.safeParse(params);
      if (!parsed.success || parsed.data.purpose !== "artifact.publish") {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { purpose: artifact.publish }; Files uses workspace.pickFolder",
          false,
        );
      }
      return await audit.required(
        ctx,
        {
          action: "shell.dialog.pick_folder",
          target: { kind: "shell-operation", id: "artifact-folder-picker" },
        },
        async (): Promise<ShellDialogPickFolderResult> =>
          (await api.callShellProvider(
            ctx,
            "shell.dialog.pickFolder",
            parsed.data,
          )) as ShellDialogPickFolderResult,
        (result) => ({ outcome: result.canceled ? "cancelled" : "succeeded" }),
      );
    });
    api.register("shell.openExternal", async (ctx, params) => {
      const parsed = ShellOpenExternalParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected a bounded credential-free HTTPS URL",
          false,
        );
      }
      return await audit.required(
        ctx,
        {
          action: "shell.open.external",
          target: { kind: "shell-operation", id: "system-browser" },
        },
        async (): Promise<ShellOpenExternalResult> =>
          (await api.callShellProvider(
            ctx,
            "shell.openExternal",
            parsed.data,
          )) as ShellOpenExternalResult,
        () => ({ outcome: "succeeded" }),
      );
    });
    // GT-8a (GT-D22) — a terminal link, ⌘-clicked in the deck. Registered
    // beside openExternal because it reaches the same provider, but gated by
    // its own scope (`terminal.link`, the window's alone — never the
    // plugin-eligible `shell.open`): terminal-links.ts is the policy (a web
    // link to the default browser through the internal `shell.openLink`, a file
    // link only ever SHOWN through `shell.revealPath`, anything else refused
    // before main is asked), and main the mechanism.
    const openTerminalLink = createTerminalLinkDoor({ shell: api, audit });
    api.register("terminal.link.open", (ctx, params) => openTerminalLink(ctx, params));

    // DT-1b — the live-surface policy door. Registered beside the other
    // shell-dispatching methods because it is one: the service decides whether
    // a surface may exist (the kind→scope matrix on top of the row's
    // `surface.attach`, the local-window binding, idempotent replay, the audit
    // pair) and Electron main mints it. Until DT-1c lands the main-side
    // authority the doors answer UNAVAILABLE, and so does this.
    // EY-2 (the made path, 2026-11-19): an open adopts a made pane only when the pages room placed it; the tool plane
    // is built later, so the room is asked through it at each open
    const surfaces = createSurfaceService({
      api,
      audit,
      logger,
      made: {
        placed: (surfaceId) => toolPlane?.pagesPlaced(surfaceId) ?? false,
        // a run's pane after its run (2026-11-24): until the tool plane is built, no run's page is said closed
        serves: (run) => toolPlane?.pagesServes(run) ?? true,
      },
    });
    api.register("surface.sources", (ctx, params) => surfaces.sources(ctx, params));
    api.register("surface.open", (ctx, params) => surfaces.open(ctx, params));
    api.register("surface.close", (ctx, params) => surfaces.close(ctx, params));
    // PT-S2 (R11) — the attach's device list (a phone's "Attach" binds from it)
    api.register("surface.simulator.devices", (ctx, params) =>
      surfaces.simulatorDevices(ctx, params),
    );

    api.register("system.health", () => health());
    // WIN-D5 — the stop verb. The response flushes first (setImmediate), then
    // the process owner's registered shutdown runs — the same graceful path the
    // unix signal handlers take, now reachable on every platform. Unregistered
    // (a library embedding without a process owner) the verb says so honestly.
    //
    // WP12 L2b (`build-wp12-updater.md` §9 R2; design-00 EL1's 2026-10-15 note) — `native` is the consented exception
    // to the two-planes law: an update that touches field-native stops the floor too, and since AL-2 (2026-10-27,
    // EL1's errata) so does a person's quit or the OS's logout (`reason`). The census is re-verified HERE, at the
    // point of effect, with the terminal service closed to births: only an exact match between the live set and the
    // set the person consented to end (`[]` at census zero), with no birth in flight, stops the floor; anything else
    // refuses and reopens births. The floor then stops itself through `NativeSupervisor.stopFloor` (prepareRestart →
    // shutdown → the socket closing; the ladder only for a floor this fieldd spawned), and fieldd follows. Without
    // `native`, unchanged: fieldd alone, the floor lives on.
    let nativeStopping: NativeRestartReason | null = null;
    // Item 192 (RV #6) — fieldd's own consented stop (`agents`, below), under the same one-stop-at-a-time rule
    let plainStopping: NativeRestartReason | null = null;
    const oneStopAtATime = (): void => {
      const underway = nativeStopping ?? plainStopping;
      if (underway !== null)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `a stop (${underway}) is already underway`,
          false,
        );
    };
    // DS — the restart announcement's one writer (`DeviceService.announceRestart`), bounded by
    // `DEVICE_RESTART.PUBLISH_BOUND_MS`; the stop goes on either way, and the outcome is logged. Never retracted in this
    // process: from an update's stop on every branch exits, and the next boot's slice carries none.
    const announceRestart = async (restart: RestartScheduled): Promise<void> => {
      const announced = (await devicesRef?.announceRestart(restart)) ?? false;
      if (announced) {
        logger.info(
          "fieldd.lifecycle.restart_announced",
          "The restart is announced on this device's slice before the stop",
          { planes: restart.planes.length },
        );
      } else {
        logger.warn(
          "fieldd.lifecycle.restart_unannounced",
          "The restart announcement did not reach the mesh in time; other devices may read this desktop asleep",
          { boundMs: DEVICE_RESTART.PUBLISH_BOUND_MS },
        );
      }
    };
    const stopNativeConsented = async (
      asked: NonNullable<SystemShutdownParams["native"]>,
      reason: NativeRestartReason,
    ): Promise<"closed" | "forced" | "lingering"> => {
      oneStopAtATime();
      const census = terminals.closeToBirthsForStop();
      if (census === undefined) {
        terminals.reopenToBirths();
        throw new RpcCallError(
          "UNAVAILABLE",
          "the terminal inventory has not been observed, so the floor's sessions cannot be counted",
          true,
          {
            service: TERMINAL_INVENTORY_REFUSALS.SERVICE,
            state: TERMINAL_INVENTORY_REFUSALS.STATE_UNOBSERVED,
          },
        );
      }
      // IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — a stop never
      // weighs a consent against an old list: while any cell's inventory is
      // older than its bound the census may miss a session a stale cell holds,
      // or name one that has gone, so the stop is refused retryably and births
      // reopen, as for an unobserved floor (WG-D4's {native, unresponsive}
      // while the floor is held). The way out of a cell that stays stale is the
      // person's consented restart, whose census reads the cells themselves.
      const stale = terminals.floorStaleRefusal("system.shutdown");
      if (stale !== undefined) {
        terminals.reopenToBirths();
        logger.info(
          "fieldd.lifecycle.native_stop_refused",
          "A consented stop was refused: the terminal inventory is older than its bound",
          { reason, staleCells: terminals.staleCells().length },
        );
        throw stale;
      }
      const consented = new Set(asked.sessions);
      const exact =
        census.births === 0 &&
        census.live.length === consented.size &&
        census.live.every((sessionId) => consented.has(sessionId));
      if (!exact) {
        terminals.reopenToBirths();
        logger.info(
          "fieldd.lifecycle.native_stop_refused",
          "A consented stop was refused: the live sessions are not the consented set",
          { reason, live: census.live.length, consented: consented.size, births: census.births },
        );
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          census.births > 0
            ? "a session is being born that the consent does not name; ask again"
            : "the live sessions differ from the set consented to end; ask again",
          false,
          { live: census.live, births: census.births },
        );
      }
      // An idle shutdown can precede offline vault maintenance. Recheck
      // the empty agent census with launches closed in the same turn as
      // the terminal census. A refused stop must reopen both gates.
      if (reason === "idle") {
        agents.closeLaunchesForStop();
        try {
          const runs = agents.plainStopCensus();
          if (!runs.settled) throw stillReattaching();
          if (runs.births > 0 || runs.runs.length > 0)
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              "An agent run started before the idle stop. Finish it and try again.",
              true,
              { live: runs.runs.map((run) => run.runtimeRunId), births: runs.births },
            );
        } catch (error) {
          agents.reopenLaunches();
          terminals.reopenToBirths();
          throw error;
        }
      }
      nativeStopping = reason;
      terminals.endsAsked(census.live);
      // a RESTART is announced (the phone and the peers read `restarting`); a quit or a logout is no restart
      let scheduled: RestartScheduled | null = null;
      if (reason === "update") {
        scheduled = {
          reason,
          planes: ["shell", "fieldd", "field-native"],
          at: Date.now(),
        };
        restartScheduled = scheduled;
      }
      logger.info(
        "fieldd.lifecycle.native_stop_consented",
        "Stopping the floor: the live sessions are exactly the consented set",
        { reason, sessions: census.live.length },
      );
      emitHealth();
      // DS — the SAME announcement on this device's own slice (`DeviceSlice.restart`), so a peer and the phone read
      // `restarting` once the node drops, not `asleep`. Before the floor is asked to stop: the floor carries the node,
      // and once it goes nothing here can publish. Bounded, so a wedged mesh never holds the consented stop.
      if (scheduled !== null) await announceRestart(scheduled);
      return await supervisor.stopFloor({
        reason,
        ...(asked.toVersion !== undefined ? { toVersion: asked.toVersion } : {}),
      });
    };
    // Item 192 (RV #6, gap3-1) — `agents` is the consent of fieldd's OWN stop, the one a release that leaves
    // field-native alone needs: the floor's terminal sessions live on, and every live run whose agent does not
    // re-attach ends with this process (its helper is in this tree; the adapter cannot release). Re-verified HERE, at
    // the point of effect, as the floor's stop is: the launches closed, then fieldd's own census (`plainStopCensus`)
    // against the runs the person consented to end (`[]` at census zero). An unsettled re-attach, any difference or a
    // birth in flight refuses, in the floor's stop's own shape, and reopens the launches; an exact match goes on into
    // the plain stop with the launches kept closed.
    const stillReattaching = (): RpcCallError =>
      new RpcCallError(
        "UNAVAILABLE",
        "this fieldd is still re-attaching its agent runs, so the ones its stop ends cannot be counted yet",
        true,
        { service: "agents", state: "reattaching" },
      );
    const stopPlainConsented = (
      asked: NonNullable<SystemShutdownParams["agents"]>,
      reason: NativeRestartReason,
    ): void => {
      oneStopAtATime();
      agents.closeLaunchesForStop();
      const census = agents.plainStopCensus();
      if (!census.settled) {
        agents.reopenLaunches();
        throw stillReattaching();
      }
      const live = census.runs.map((run) => run.runtimeRunId);
      const consented = new Set(asked.runs);
      const exact =
        census.births === 0 &&
        live.length === consented.size &&
        live.every((runtimeRunId) => consented.has(runtimeRunId));
      if (!exact) {
        agents.reopenLaunches();
        logger.info(
          "fieldd.lifecycle.plain_stop_refused",
          "A consented stop was refused: the agent runs it ends are not the consented set",
          { reason, live: live.length, consented: consented.size, births: census.births },
        );
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          census.births > 0
            ? "an agent run is being born that the consent does not name; ask again"
            : "the agent runs this stop ends differ from the set consented to end; ask again",
          false,
          { live, births: census.births },
        );
      }
      plainStopping = reason;
      logger.info(
        "fieldd.lifecycle.plain_stop_consented",
        "Stopping fieldd alone: the agent runs it ends are exactly the consented set",
        { reason, runs: live.length },
      );
    };
    // AL-5 (`thinking-app-lifecycle.md` §8.2) — the orphan bound: while no shell holds the lease, an empty pair ends
    // itself after the idle span (the consented stop with nothing to end, then the process owner's exit), and an
    // unplanned exit that left sessions relaunches the app into the menu bar, capped.
    const derivedBundle = appBundleOf(process.execPath, process.platform);
    const shellAbsence = new ShellAbsence({
      liveSessions: () => terminals.liveCount(),
      stopForIdle: async () => {
        await stopNativeConsented({ stop: true, sessions: [] }, "idle");
        shutdownRequested?.();
      },
      relaunchShell:
        config.shellRelaunch !== undefined
          ? config.shellRelaunch
          : derivedBundle === null
            ? null
            : relaunchFromBundle(derivedBundle),
      // AL-11 — the cap's count outlives this fieldd
      relaunchLog: fileRelaunchLog(join(config.dataDir, ...LAYOUT.SHELL_RELAUNCHES)),
      logger: logger.child({ component: "shell.absence" }),
      ...(config.shellAbsenceTimings !== undefined ? { timings: config.shellAbsenceTimings } : {}),
    });
    shellAbsenceRef = shellAbsence;
    // AL-7 (`thinking-app-lifecycle.md` §8.1) — the shell lease. Only the local shell (`shell-main`, the shell token)
    // claims it or leaves it; a probe's hello never claims it, so a probe's close is no shell leaving.
    const shellLease = new ShellLease({
      dataDir: config.dataDir,
      liveSessions: () => terminals.liveCount(),
      logger: logger.child({ component: "shell.lease" }),
      onVacant: (record) => shellAbsence.vacant(record),
      onHeld: () => shellAbsence.held(),
    });
    shellLeaseRef = shellLease;
    // AL-8a (`thinking-app-lifecycle.md` §8.3.1) — a fieldd that crashed before this one, in the floor's word on this
    // process's first hello: handed to the next shell's attach once, beside the shell's own record.
    const noteManagerExit = (): void => {
      const lastManager = native.lastManager;
      if (lastManager === undefined) return;
      native.lastManager = undefined; // said once
      if (!lastManager.planned) {
        shellLease.noteManagerExit({ at: lastManager.at, sessions: lastManager.sessions });
      }
    };
    native.on("connected", noteManagerExit);
    noteManagerExit();
    const leaseConnection = (ctx: {
      transport: string;
      principal: { kind: string };
      connection?: { id: string };
    }): string => {
      if (ctx.transport !== "ws-loopback" || ctx.principal.kind !== "shell-main") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "the shell lease is the local shell's alone",
          false,
        );
      }
      if (ctx.connection === undefined) {
        throw new RpcCallError("PRECONDITION_FAILED", "no connection to hold the lease", false);
      }
      return ctx.connection.id;
    };
    // AT-D2 (a) (IN-3, 2026-12-04) — the shell's installed apps, its whole set for this desktop: the lease's gate
    api.register("system.shell.appsInstalled", async (ctx, params) => {
      leaseConnection(ctx);
      const parsed = SystemShellAppsInstalledParams.safeParse(params ?? {});
      if (!parsed.success) {
        // AP-7b: a set that names a page (never installed as an app) is refused whole
        throw new RpcCallError("PRECONDITION_FAILED", "expected { targets: app targets }", false);
      }
      const result: SystemShellAppsInstalledResult = await appsInstalled.set(parsed.data, "shell");
      return result;
    });
    // 2026-12-22 — the switch in Settings → Updates, which fieldd's own fetch of the prices follows: the lease's gate
    api.register("system.shell.updateChecks", (ctx, params) => {
      leaseConnection(ctx);
      const parsed = SystemShellUpdateChecksParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { automatic: boolean }", false);
      void prices.follow(parsed.data.automatic);
      return {};
    });
    api.register("system.shell.attach", async (ctx) => {
      const lastExit = await shellLease.attach(leaseConnection(ctx));
      const result: SystemShellAttachResult = {
        lastExit,
        lastManagerExit: await shellLease.takeManagerExit(),
      };
      return result;
    });
    // AL-12 — Settings → Diagnostics' "Last exit": the kept record, read-only (`diagnostics.read`, local)
    api.register("diagnostics.lastExit", async () => {
      const result: DiagnosticsLastExitResult = { shell: await shellLease.lastExit() };
      return result;
    });
    api.register("system.shell.leave", (ctx, params) => {
      const connectionId = leaseConnection(ctx);
      const parsed = SystemShellLeaveParams.safeParse(params ?? {});
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { why: quit|restart|user-switch|update }",
          false,
        );
      }
      const result: SystemShellLeaveResult = {
        noted: shellLease.leave(connectionId, parsed.data.why),
      };
      return result;
    });
    api.register("system.shutdown", async (_ctx, params) => {
      if (!shutdownRequested) return { stopping: false, detail: "no shutdown owner registered" };
      const parsed = SystemShutdownParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { reason?: update|quit|logout, native?: { stop: true, sessions: string[], toVersion? } } or { reason?, agents: { runs: string[] } }, never both",
          false,
        );
      const reason = parsed.data.reason ?? "update";
      const nativeStop =
        parsed.data.native === undefined
          ? undefined
          : await stopNativeConsented(parsed.data.native, reason);
      // Item 192 (RV #6) — fieldd's own consented stop; with neither, the plain stop asks no one (the supervisor's
      // replacement of a stale build, the dev runner)
      if (parsed.data.native === undefined && parsed.data.agents !== undefined)
        stopPlainConsented(parsed.data.agents, reason);
      logger.info("fieldd.lifecycle.shutdown_requested", "system.shutdown received", {
        reason,
        native: nativeStop ?? null,
      });
      // AL-7 — a shell that drops from here on is fieldd stopping, not a shell leaving. AL-12 — a stop a shell asked for
      // is its exit, kept for Diagnostics' "Last exit": one that ended the floor, or the update's B3 that leaves it. The
      // supervisor's replacement of a stale fieldd names no reason, and is no shell's exit.
      if (parsed.data.native !== undefined && nativeStop !== undefined) {
        shellLease.stoppedBy(reason, parsed.data.native.sessions.length);
      } else if (parsed.data.native === undefined && parsed.data.reason === "update") {
        shellLease.leftForUpdate();
        // DS — the update's stop that leaves the floor (B3): fieldd and the shell restart, the floor and its node
        // live on. Announced before the answer, since the shell stops fieldd the moment it hears it. The supervisor's
        // replacement of a stale build names no reason and announces nothing.
        await announceRestart({ reason: "update", planes: ["shell", "fieldd"], at: Date.now() });
      } else {
        shellLease.seal();
      }
      const callback = shutdownRequested;
      setImmediate(() => callback());
      return { stopping: true, ...(nativeStop === undefined ? {} : { native: nativeStop }) };
    });
    // Item 192 (RV #6, gap3-1) — the census of fieldd's own stop, for the local shell alone (the lease's check): the
    // runs `system.shutdown {agents}` will compare, each joined with its pane's title and cwd from the floor's rows so
    // the person can recognise it. Until the boot's re-attach has settled it refuses, retryably: a run fieldd may
    // still hold is never read as none.
    api.register("system.shutdown.census", (ctx) => {
      leaseConnection(ctx);
      const census = agents.plainStopCensus();
      if (!census.settled) {
        throw stillReattaching();
      }
      const observed = terminals.observation() !== undefined;
      const result: SystemShutdownCensusResult = {
        runs: census.runs.map((run) => {
          const pane = observed ? terminals.get(run.terminalSessionId) : undefined;
          return {
            runId: run.runtimeRunId,
            sessionId: run.terminalSessionId,
            ...(pane?.title !== undefined ? { title: pane.title } : {}),
            ...(pane?.cwd !== undefined ? { cwd: pane.cwd } : {}),
            agent: run.agent,
          };
        }),
      };
      return result;
    });
    // TC-D1 and WG-D5 — the person's restart of the floor, under `agents.manage`
    // (the window holds it; local only; never plugin-eligible). On a floor that
    // is down it is the escalation after the respawn intensity trips to "gone":
    // nothing is ended, the windows reset and one respawn cycle runs. On a live
    // floor it ends every session there, so it is taken only for a floor held
    // unresponsive past the bound (or "gone"; PRECONDITION_FAILED {state}
    // otherwise) and carries the person's consent: `sessions` must be exactly
    // what the census reads from the cells with births closed, or it refuses
    // PRECONDITION_FAILED {live}, and only where this fieldd can act ("no kill
    // authority over this floor — restart it outside VibeField" otherwise).
    // `NativeSupervisor.requestRestart` decides.
    api.register("system.native.restart", async (_ctx, params) => {
      const parsed = SystemNativeRestartParams.safeParse(params ?? {});
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { sessions: string[] } — the sessions this restart ends ([] when it ends none)",
          false,
        );
      }
      logger.info("fieldd.native_supervisor.manual_restart", "system.native.restart received", {
        sessions: parsed.data.sessions.length,
      });
      await supervisor.requestRestart({ sessions: parsed.data.sessions });
      const result: SystemNativeRestartResult = {
        state: supervisor.state,
        detail: supervisor.stateDetail,
      };
      return result;
    });
    // AR-0 — the index daemon's escalation affordance, the same shape: after
    // rosettad's restart intensity trips to the permanent honest "failed", a
    // human overrides on purpose (or bounces a live daemon after a rebuild).
    // Answers the health PROJECTION — never the origin.
    api.register("system.index.restart", async () => {
      logger.info("fieldd.rosettad.manual_restart", "system.index.restart received");
      if (rosettad === null) return { rosettad: ROSETTAD_UNCONFIGURED };
      await rosettad.requestRestart();
      return { rosettad: rosettad.health() };
    });
    // AR-1 — the index doors (thinking-ar-data-topology.md §4 flows). Reads
    // fold the daemon's answers with the record; every answer is a projection
    // (no origin, no enrolled root's path). Mutations rewrite THIS user's
    // record, are audited (consent is an act of the person at this device),
    // and bounce the daemon when the record changed.
    // AO-4 — History's room reads its first reading here. The per-project
    // fold, keyed by THIS desktop's grouping as the join column is (PJ-4),
    // rides only to this desktop's own windows: the room is theirs, and
    // rosetta keeps the fold for the daemon's life, so the phone (which keeps
    // no room) is not sent it on every read.
    const ownWindow = (ctx: CallerContext): boolean =>
      ctx.principal.kind === "local-token" || ctx.principal.kind === "shell-main";
    // IM-1 — and what the index keeps on this machine and the memory it holds,
    // for History's import sign: this desktop's own windows too, and never on
    // the pushed feed below, where memory would move every frame
    api.register("index.status", (ctx) =>
      index.status(
        ownWindow(ctx) ? { projects: (rows) => projectDoors.backfills(rows), footprint: true } : {},
      ),
    );
    // AO-4b — the same status pushed, for the desk's History cell and Setting
    // up: ONE poller while anyone listens (`IndexStatusFeed`), reading as this
    // desktop's windows are answered, and at once when the daemon's phase
    // moves; another caller's frames leave the per-project fold out, as
    // `index.status` does. Whole values at the feed's floor (`wholeValueDoor`):
    // a frame equal to what this reader holds is not sent.
    const indexStatusFeed = new IndexStatusFeed({
      read: () => index.status({ projects: (rows) => projectDoors.backfills(rows) }),
      logger,
    });
    rosettad?.on("transition", () => indexStatusFeed.poke());
    api.registerSubscription("index.status.subscribe", async (ctx, _params, emit) => {
      const lease = await indexStatusFeed.open();
      const view = (status: IndexStatus): IndexStatus => {
        if (ownWindow(ctx)) return status;
        const { projects: _fold, ...rest } = status;
        return rest;
      };
      const door = wholeValueDoor(
        { read: () => view(lease.current()), onChange: lease.onChange },
        emit,
        {
          minIntervalMs: INDEX_STATUS_FEED.IMPORT_TICK_MS,
          onError: streamFrameFailed("index.status.subscribe"),
        },
      );
      return {
        snapshot: door.snapshot,
        dispose: () => {
          door.dispose();
          lease.close();
        },
      };
    });
    // beside the roll call's rows, what History holds in all (2026-12-19), left out while the index cannot say,
    // and each row's `held` with it
    api.register("index.discoveries", async () => await index.discoveriesAnswer());
    // AR-5e — the find sheet's two reads (thinking-ar-views-port.md §6.3).
    // Projections like the two above: no origin, no enrolled root's path. A
    // daemon that cannot answer a search says so in the answer's state rather
    // than claiming the history holds no matches.
    // DS-6 — two questions on `index.sessions`: the LOOKUP by native id (as
    // ever), and with no ids the LISTING — a keyset page of this desktop's
    // catalog (`scope: "local"`, the default) or of the merged replica of every
    // self desktop (`scope: "mesh"`, DS-D10's one row per native session).
    // `index.search {scope: "mesh"}` ASKS every awake self desktop (DS-D8). A
    // peer daemon's call is always answered from THIS desktop's own index — a
    // mesh question never fans out twice.
    // SP-D13 (a), 2026-10-03 — the phone may search and list its own history,
    // BOUNDED: for a `tailnet` caller each history door below asks its service
    // for at most INDEX_TAILNET_LIMITS.MAX_ROWS rows (`tailnetRowLimit`, the
    // door's own default when nothing is asked), so neither rosettad nor the
    // catalog's pager is asked for more, and the answer stays honest about the
    // cut — `clipped` on a search, a `cursor` on a listing. The clamp is the
    // DOOR's, never the service's: IndexService and IndexMesh know no
    // principal. A window keeps every door's limits, and so does a self peer
    // DAEMON (`peer-fieldd`), deliberately: it asks on behalf of a window on
    // another desktop and carries that window's limits.
    api.register("index.sessions", async (ctx, params) => {
      const parsed = IndexSessionsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { nativeSessionIds: string[] (1..256) } or { scope?: "local" | "mesh", family?, devices?, projectId?, cursor?, limit? }',
          false,
        );
      // the LOOKUP names its rows (at most 256 ids, the schema's ceiling): a
      // question about named runs, not a page, so the SP-D13 bound is the
      // listing's
      if (parsed.data.nativeSessionIds !== undefined)
        return await index.sessions(parsed.data.nativeSessionIds);
      const page = requireMesh().sessions({
        ...parsed.data,
        scope: ctx.principal.kind === "peer-fieldd" ? "local" : parsed.data.scope,
        limit: tailnetRowLimit(ctx.principal, parsed.data.limit, INDEX_MESH.PAGE_DEFAULT_LIMIT),
      });
      // PJ-4 (A-D4) — the join column: each row's PJ project, from THIS
      // desktop's grouping at this moment, for a caller the projects answer
      // (a window, the phone) and never a peer daemon (DS-L4)
      if (!readsProjects(ctx)) return page;
      // …and, for the same callers, whether the agent still holds each session
      // this desktop holds (2026-12-19): this desktop's own answer by session
      // id, never a replicated column, so a row another desktop also holds
      // says what is true HERE
      const self = devicesForAgents?.currentDeviceId();
      return {
        ...page,
        rows: await index.withAgentSessions(
          projectDoors.keyed(page.rows),
          (row) => self !== undefined && row.devices?.includes(self) === true,
        ),
      };
    });
    api.register("index.search", async (ctx, params) => {
      const parsed = IndexSearchParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { q, nativeSessionIds?, afterMs?, limit?, prefix?, kind?, scope?: "local" | "mesh", devices? }',
          false,
        );
      // SP-D13 — one bounded question for every arm: the local search asks
      // rosettad for that many, and a mesh ask forwards it to each desktop and
      // cuts the merge at it (index-mesh.ts)
      const question = {
        ...parsed.data,
        limit: tailnetRowLimit(ctx.principal, parsed.data.limit, DEFAULT_SEARCH_LIMIT),
      };
      // PJ-4 — each hit carries its root's project key, for a caller the
      // projects answer (the Peek's "Every project"); never a peer daemon
      const keyHits = (answer: IndexSearchResult): IndexSearchResult =>
        readsProjects(ctx) ? { ...answer, hits: projectDoors.keyed(answer.hits) } : answer;
      if (question.scope === "mesh" && ctx.principal.kind !== "peer-fieldd")
        return keyHits(await requireMesh().search(question));
      if (ctx.principal.kind !== "peer-fieldd") return keyHits(await index.search(question));
      // a peer's ask is ANSWERED: an index that is not up is the honest
      // `answered: false`, which the asking desktop's `sources` reads as
      // `building` (as index-mesh's `#askPeer` reads UNAVAILABLE {service:
      // "index"}). *Corrected 2026-10-01 (the DS landing review, S3):* this
      // said a refusal would make the asker's PeerLink "drop the shared link"
      // — false since DS-2's `isRemoteAnswer` (peer-link.ts) passes every
      // coded reply through. The answer stays because it is honest, not
      // because a refusal would cut anything.
      try {
        return await index.search(question);
      } catch (error) {
        if (!(error instanceof RpcCallError) || error.kind !== "UNAVAILABLE") throw error;
        return {
          answered: false,
          state: { readiness: "unknown", detail: "this desktop's index is not up" },
          hits: [],
          clipped: false,
        };
      }
    });
    api.register("index.projects", (ctx, params) => {
      const parsed = IndexProjectsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { scope?: "local" | "mesh", family?, devices?, cursor?, limit? (1..500) }',
          false,
        );
      return requireMesh().projects({
        ...parsed.data,
        scope: ctx.principal.kind === "peer-fieldd" ? "local" : parsed.data.scope,
        limit: tailnetRowLimit(ctx.principal, parsed.data.limit, INDEX_MESH.PAGE_DEFAULT_LIMIT),
      });
    });
    /** SP-1 — a whole-value stream's frame that did not land (`wholeValueDoor`),
     * logged rather than thrown into its source's listener. */
    const streamFrameFailed =
      (method: string) =>
      (error: unknown): void =>
        logger.warn("fieldd.stream_frame_failed", "A stream subscriber's frame failed", {
          method,
          error: error instanceof Error ? error.message : String(error),
        });
    // DS-6 — a visible History page's invalidation pings (rows always empty,
    // the revision moves when the scope's catalog or a desktop's standing does)
    // SP-1 — the pings' floor is a FLOOR (methods.ts declares it): a faster ask
    // is served at it, a slower one is honoured. The configured seam stands.
    const changesFloorMs =
      config.indexMesh?.changesMinIntervalMs ?? INDEX_MESH.CHANGES_MIN_INTERVAL_MS;
    api.registerSubscription("index.changes.subscribe", (_ctx, params, emit) => {
      const parsed = IndexChangesSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { scope?: "local" | "mesh", since?: {epoch, revision}, minIntervalMs? }',
          false,
        );
      const pings = requireMesh().changes(
        { ...parsed.data, minIntervalMs: atFloor(parsed.data.minIntervalMs, changesFloorMs) },
        emit,
      );
      return { snapshot: pings.open, dispose: pings.dispose, start: pings.start };
    });
    // AR-8 (build-hf.md L1) — this desktop's DELEGATED threads, the catalog's
    // local-only table: a window's door alone (index-threads.ts — every other
    // principal is refused before a row is read). The History room hangs each
    // thread under its parent; nothing that leaves the desktop reads them.
    const threadsPage = createThreadsPager(indexCatalog);
    api.register("index.threads", (ctx, params) => {
      checkThreadsCaller(ctx);
      const page = threadsPage(params);
      // PJ-4 (A-D4) — each thread carries its ROOT's project key
      return {
        ...page,
        rows: projectDoors.keyedThreads(page.rows, (id) => indexCatalog.sessions.get(id)),
      };
    });
    // QL (QL-D9) — the empty pane launcher's list: a folder's past sessions
    // (its rosetta project) or every project's. A projection like the two
    // above; a daemon that is not ready refuses UNAVAILABLE as they do.
    api.register("index.recent", async (ctx, params) => {
      const parsed = IndexRecentParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { cwd? (an absolute folder), scope: "here" | "all", limit? (1..500) }',
          false,
        );
      // SP-D13 — bounded for a tailnet caller like the doors above (a peer
      // daemon never gets here: the door's D36 wall refuses it a `local` door)
      const recent = await index.recent({
        ...parsed.data,
        limit: tailnetRowLimit(ctx.principal, parsed.data.limit, INDEX_RECENT_DEFAULT_LIMIT),
      });
      // PJ-4 — each row carries its project's key (the join column), and
      // whether its agent still holds it (the door is `local`: every row is
      // this desktop's)
      const rows = await index.withAgentSessions(recent.rows);
      return { ...recent, rows: readsProjects(ctx) ? projectDoors.keyed(rows) : rows };
    });
    // AR-8b (thinking-ar-history-room.md §3) — the History room's reads:
    // one session's header row, a project's panels folded into one answer, one
    // day of a project's hours. `federate` (a foreign `device` forwards whole;
    // a peer daemon's ask is answered from THIS desktop's index) and, like the
    // doors above, SP-D13-bounded for a tailnet caller where an answer is a
    // per-session list — `index.project`'s contribution rows, cut at the bound
    // with `clipped`; the other figures are bounded by the window asked.
    api.register("index.session", async (ctx, params) => {
      const parsed = IndexSessionParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { sessionId: string, device?: string }",
          false,
        );
      // HR-V4 (vh-6, 2026-11-28; S16, the third settle's row) — a session a standing tomb names answers NOT_FOUND with
      // details `{reason: "cleared"}`; any other NOT_FOUND carries none
      const answer = await clearedSessions.answer(parsed.data.sessionId, () =>
        index.session(parsed.data.sessionId),
      );
      // whether its agent still holds it, as the lists say it; never to a peer
      // daemon, whose own desktop answers for itself
      if (ctx.principal.kind === "peer-fieldd") return answer;
      const [session] = await index.withAgentSessions([answer.session]);
      return session === undefined ? answer : { ...answer, session };
    });
    api.register("index.project", async (ctx, params) => {
      const parsed = IndexProjectParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { projectId: string, sinceMs?: ms ≥ 0, offsetMinutes?: −840…840, device?: string, sessionIds?: 1–100 ids }",
          false,
        );
      return await index.project({
        projectId: parsed.data.projectId,
        sinceMs: parsed.data.sinceMs,
        offsetMinutes: parsed.data.offsetMinutes,
        maxContributionRows: tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER),
        maxAnswerBytes: peerAnswerBytes(ctx.principal),
        // item 398: a merging daemon's ask by id, handed down
        sessionIds: parsed.data.sessionIds,
      });
    });
    api.register("index.projectDay", async (_ctx, params) => {
      const parsed = IndexProjectDayParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { projectId: string, day: YYYY-MM-DD, offsetMinutes?: −840…840, device?: string }",
          false,
        );
      return await index.projectDay(parsed.data);
    });
    // TL (docket v9, RULED 2026-10-09: T4, T5, B-D4) — the record's sessions
    // and turns in a window of at most a day, for Godview's timeline and,
    // later, the phone. `federate`: a foreign `device` forwards whole (an
    // asleep peer is the forwarder's refusal, never an empty day) and a peer's
    // ask is answered from THIS desktop's record. SP-D13-bounded for a tailnet
    // caller, newest sessions first, `clipped` saying so. Never a transcript
    // read: rosettad's turns or the catalog's bounds (index-activity.ts).
    api.register("index.activity", async (ctx, params) => {
      const parsed = IndexActivityParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { sinceMs, untilMs (after sinceMs, at most a day later), sessions? (1..256 ids), silenceMs? (60 000..3 600 000 ms), device? }",
          false,
        );
      const { sinceMs, untilMs, sessions, silenceMs } = parsed.data;
      const answer = await activity.read({
        sinceMs,
        untilMs,
        ...(sessions !== undefined ? { sessions } : {}),
        ...(silenceMs !== undefined ? { silenceMs } : {}),
      });
      return clipActivity(
        answer,
        tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER),
      );
    });
    // SP-6 (thinking-sync-planes.md §5.4 "until RO-1"; SP-D5 (a)) — one
    // session's transcript over the door until the ticket: the page door and
    // the live tail. SP-D13-bounded for a tailnet caller like the doors above:
    // a phone's page is cut at INDEX_TAILNET_LIMITS.MAX_ROWS and says
    // `clipped`; its tail's snapshot frames carry the newest MAX_ROWS rows
    // (the rows before them are the page door's); a window keeps rosetta's
    // own page and snapshot whole. The tail's floor is the registry's
    // (`atFloor`: a slower ask is honoured, a faster one served at the floor).
    api.register("index.timeline", async (ctx, params) => {
      const parsed = IndexTimelineParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `expected { sessionId: string, cursor?: string, limit?: 1..${INDEX_TIMELINE.PAGE_MAX_LIMIT} }`,
          false,
        );
      const asked = parsed.data.limit ?? INDEX_TIMELINE.PAGE_DEFAULT_LIMIT;
      const limit =
        tailnetRowLimit(ctx.principal, parsed.data.limit, INDEX_TIMELINE.PAGE_DEFAULT_LIMIT) ??
        asked;
      return await clearedSessions.answer(parsed.data.sessionId, () =>
        index.timeline({
          sessionId: parsed.data.sessionId,
          cursor: parsed.data.cursor,
          limit,
          boundedBelow: limit < asked,
        }),
      );
    });
    api.registerSubscription("index.session.subscribe", async (ctx, params, emit) => {
      const parsed = IndexSessionSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { sessionId: string, since?: {epoch, revision}, minIntervalMs? }",
          false,
        );
      // the header first: a session the index does not hold is NOT_FOUND
      // here, in fieldd's own words — rosetta's socket would greet, send an
      // internal error and close, and its client would retry that for ever
      await clearedSessions.answer(parsed.data.sessionId, () =>
        index.session(parsed.data.sessionId),
      );
      const opened = await indexTail.subscribe(
        parsed.data.sessionId,
        {
          minIntervalMs: atFloor(
            parsed.data.minIntervalMs,
            INDEX_MESH.SESSION_TAIL_MIN_INTERVAL_MS,
          ),
          rowBound:
            tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER) ??
            Number.MAX_SAFE_INTEGER,
          since: parsed.data.since,
        },
        emit,
      );
      return { snapshot: opened.open, dispose: opened.dispose, start: opened.start };
    });
    // PJ-3 — the projects' doors (projects/project-doors.ts; PJ-D15 (a);
    // build-pj23.md D8–D10; P1/P2 (a) 2026-10-08): what `projectGroups`
    // groups over every self desktop's places, served from this desktop's
    // merged view. In the order a caller hears its refusals: WHO (a peer
    // daemon, a guest, a plugin, an MCP agent are refused FORBIDDEN_SCOPE —
    // DS-L4 for the peer, whatever its derived preset holds; the act is a
    // desktop window's, P2), WHAT (a path anywhere in the ask is
    // `path-in-request`, P1; then the params), WHICH (a moved key follows the
    // key memory on a read and is refused `key-moved` on an act), WHETHER
    // (UNAVAILABLE {service: "projects"} before this boot's first grouping, and
    // from the act while a relink swaps the library). PJ-2: the act writes the
    // person's record through ProjectRecords (projectIntentWriter maps its
    // refusals to the doors' own). A tailnet caller's pages
    // are cut at INDEX_TAILNET_LIMITS.MAX_ROWS (`tailnetRowLimit`), and its
    // answers carry what D10 and P1 let them.
    const projectDoors = new ProjectDoors({
      groups: projectGroups,
      deviceId: () => devicesForAgents?.currentDeviceId() ?? "local",
      localSessions: () => indexCatalog.sessions.rows(),
      peerSessions: () => indexMesh?.peerRows() ?? [],
      sources: () => indexMesh?.sourcesFor("projects") ?? [],
      records: () => projectIntents,
      // PJ-4 (H2) — a project's merged figures: this desktop's parts from its
      // own index, a peer's through its `federate` door by search's rules
      // (asleep and incompatible desktops are not asked; a silent one times out)
      figures: {
        local: {
          project: (ask) => index.project(ask),
          projectDay: (ask) => index.projectDay(ask),
        },
        peer: (device, method, params) =>
          indexMesh !== null
            ? indexMesh.ask(device, method, params)
            : Promise.resolve({
                answered: false as const,
                source: {
                  device,
                  state: "timeout" as const,
                  tookMs: 0,
                  detail: "this desktop has no mesh to ask it through",
                },
              }),
      },
    });
    // CP-1b, the tool plane since MT-0 (tool-plane/) — the `vibefield` door. An agent's MCP calls arrive through the
    // floor's door (native.door.subscribe; the bytes on the meshdata lane link) and are answered with the rows its
    // audience holds, each held to its Agent Profiles and audited before it acts: a spark (known by its record, CP-1c,
    // just below) every served row, a plain run the `agent` rows; any other caller is served no tools and leaves its
    // door's one audit line.
    // CP-1c (tool-plane/sparks.ts) — the sparks: their signed records in the sparks' home, each one's folder under
    // LAYOUT.SPARK_HOMES_DIR, and the window's three doors. CP-1d's route A is prepared at every runtime birth,
    // including run-id, native-id and idle resumes; no launch configuration is written into the spark's folder.
    // HR-V4 (vh-6, 2026-11-28; S15.7, S16) — HISTORY'S BULKS, WIRED (history-doors.ts `wireHistory`): the two reads and
    // the three clears of Settings → History and Settings → Sparks over the record's model, rosetta's store routes on
    // the index service, the roll call, the sparks, the marks, and the runs live now (`LiveRunsPort` over the runtime:
    // each run's current session placed by `placeOf`, the Sparks clear's stop over `endRun`, and whether this boot's
    // re-attach has settled); the sparks' service with History's two guards; the Sparks clear, its own half
    // registered before any finish; a profile's delete asking History (S16 item 5); and I8 at every ready of the
    // index daemon, after a lost record's seed. `readingOf` is not wired: no figure fieldd holds says a store's
    // streamed bytes, so `readBytes` reads null, unsaid.
    const historyHomes = indexRecordEnv(recordCatalog, indexHome, sparkHomes, refusedKinds).homes;
    // the boot's services that follow the index daemon's transitions number more than ten, History's finish among them
    rosettad?.setMaxListeners(20);
    const history = wireHistory({
      record: indexRecord,
      ...(config.storage && {
        managed: {
          checkStorage: config.storage.history.checkStorage,
          enrollment: () => indexRecord.bytes(),
        },
      }),
      apply: () => index.apply(),
      client: index,
      census: async () => (await index.discoveries()).discoveries,
      homes: historyHomes,
      ...(config.agentCatalog !== undefined
        ? { catalog: createAgentCatalogReaders(config.agentCatalog) }
        : {}),
      marks,
      runtime: {
        rows: () => agents.list().sessions,
        isLive: (runtimeRunId) => agents.isLive(runtimeRunId),
        endRun: (runtimeRunId) => agents.endRun(runtimeRunId),
        settled: () => agents.reattachSettled(),
      },
      sparkStore,
      sparksHome: homes.sparks,
      sparkTranscripts,
      sparkService: {
        homes: join(config.dataDir, ...LAYOUT.SPARK_HOMES_DIR),
        requireSupport: (provider) => briefings.requireSupported(provider),
        profileSets: async () => (await agents.profiles.sets()).sets,
        runs: () => agents.list().sessions,
        spawn: async (launch, spark, principal) => {
          const result = await agents.spawn(
            {
              provider: launch.provider,
              cwd: launch.cwd,
              profileSet: launch.profileSet,
              title: launch.title,
              ...(launch.modelSelection !== undefined
                ? { modelSelection: launch.modelSelection }
                : {}),
            },
            principal,
            undefined,
            { origin: { by: "you" }, spark },
          );
          return { runtimeRunId: result.session.runtimeRunId };
        },
        atWork: (runtimeRunId) => agents.heldAtWork(runtimeRunId),
        resume: async (named, principal, spark) => {
          // CP-5c (2026-12-22) — the session may have gone on in another run than the one the spark's record names:
          // fieldd's own resume at idle, or a Resume through another door, waited for while it is under way. That run
          // is the spark's, as it lives; or the one to resume
          const runtimeRunId = await agents.continuing(named);
          const live = spark !== undefined ? sparkSessionOf(spark) : undefined;
          if (live !== undefined) return { runtimeRunId: live };
          try {
            // OB custody (rule 6; the resume rule's case 1) — the spark the wake is waking, handed
            // on as the launch call's own argument. A caller that names none resumes exactly as before
            const asked = spark !== undefined ? { spark } : undefined;
            const resumed = await agents.resume({ runtimeRunId }, principal, undefined, asked);
            return { runtimeRunId: resumed.session.runtimeRunId };
          } catch (error) {
            // a session that cannot be resumed (gone, never resumable) is started again in the spark's folder; never
            // one that may be asked again, and never beside a run of it that lives (CP-5c)
            const row = runRow(runtimeRunId);
            if (
              error instanceof RpcCallError &&
              (error.kind === "PRECONDITION_FAILED" || error.kind === "NOT_FOUND") &&
              !error.retryable &&
              (row === undefined || row.continuation?.exited !== undefined) &&
              !String((error.details as { reason?: string } | undefined)?.reason ?? "").startsWith(
                "spark-",
              )
            )
              return undefined;
            throw error;
          }
        },
      },
      profiles: agents.profiles,
      daemon: rosettad,
      seeded: () => index.seeded(),
      now: () => new Date(),
      logger,
    });
    const historyBulks = history.bulks;
    const sparks = history.sparks;
    const sparkHistory = history.sparkHistory;
    // a cleared session's NOT_FOUND says so (S16, the third settle's row): rosetta's id read back through the
    // local catalog to the agent and its own id, against the standing tombs (history-doors.ts)
    const clearedSessions = new ClearedSessions({
      sessions: indexCatalog.sessions,
      tombs: () => marks.tombs(),
    });
    // CP-2 (`draft/compose-plane/cp2-talk-room.md`, ruled 2026-10-31) — every session's one input queue (CP-L5), kept
    // under LAYOUT.AGENT_INPUTS_DIR across a restart (CP2-D3), signed under LAYOUT.AGENT_INPUTS_KEY_FILE since CP-3 so
    // a file an agent wrote is never delivered (LEANS P3), and the waker that tells a spark what its runs did (CP-D4,
    // CP2-D6). A spark's words land marked as its own and sent on the person's behalf (CP2-D1), at the session's idle.
    const runRow = (runtimeRunId: string) =>
      agents.list().sessions.find((row) => row.runtimeRunId === runtimeRunId);
    const sparkSessionOf = (sparkId: string): string | undefined =>
      agents.list().sessions.find((row) => row.spark === sparkId && agents.isLive(row.runtimeRunId))
        ?.runtimeRunId;
    /** An agent's label in the catalog (R23b: a lookup, never a compare). */
    const agentLabelOf = (provider: string | undefined): string | undefined =>
      (config.agentCatalog ?? AGENT_CATALOG).find((entry) => entry.id === provider)?.label;
    /** How a run is named in a wake, an item and a notice (CO-1b, CO-Q4 (b)): its title, else its row's label (the
     * catalog's, AC-D4) in its folder, the one @ and the board name (folderNameOf its observed cwd), else that label,
     * else its id; one line, cut at NEEDS_NAME_MAX (critique 8: the one place a run's name is bounded, words.ts's
     * sessionName). */
    const nameOfRow = (row: ReturnType<typeof runRow>, runtimeRunId: string): string =>
      sessionName({
        title: row?.title,
        label: row?.label,
        folder: folderNameOf(row?.monitor?.environment?.cwd),
        id: runtimeRunId,
      });
    /** CP-5c (2026-12-22): a run that has left the fold is named by its record, and one whose record is gone too has no
     * name. What became of words on their way to it can be told after its end, and said its id. */
    const runLabel = (runtimeRunId: string): string => {
      const row = runRow(runtimeRunId);
      if (row !== undefined) return nameOfRow(row, runtimeRunId);
      const was = agents.recordedAs(runtimeRunId);
      return sessionName({
        title: was?.title,
        label: agentLabelOf(was?.provider) ?? "an agent",
        folder: folderNameOf(was?.cwd),
        id: runtimeRunId,
      });
    };
    const inputs = new AgentInputQueues({
      dir: join(config.dataDir, ...LAYOUT.AGENT_INPUTS_DIR),
      keyPath: join(config.dataDir, ...LAYOUT.AGENT_INPUTS_KEY_FILE),
      deliver: (runtimeRunId, text) => {
        // TH-1 — the turn this paste starts is its input's, never a prompt typed in the pane
        transcriptRecorder.expectPrompt(runtimeRunId, text);
        return agents.submit(runtimeRunId, text);
      },
      // Spark QA F12 (2026-11-25) — and the run takes input: a new run's first row already reads idle
      isIdle: (runtimeRunId) =>
        hearsWords(agents.monitorOf(runtimeRunId)) && agents.takesInput(runtimeRunId),
      onOutcome: (runtimeRunId, input, outcome, reason) => {
        // IOS-12a — the person's own words: their receipt (`compose.sparks.say` answers it again by request id)
        sayReceipts.heard(input, outcome);
        // TH-1 — and in the spark's transcript: your words' outcome, the facts a wake told it
        transcriptRecorder.heard(runtimeRunId, input, outcome, reason);
        // item 158, CO-Q9 (b): what became of a line that carried answers' facts is the needs queue's to hear
        if (input.items !== undefined) needs.onFactOutcome(runtimeRunId, input.items, outcome);
        if (input.from.kind !== "spark") {
          // the waker's own facts in a line no session took are not told again (§8 Q5 (a); item 152 owns its keeping)
          if (input.from.kind === "fieldd" && (outcome === "dropped" || outcome === "uncertain"))
            logger.info(
              "fieldd.inputs.wake_unheard",
              "A wake's line was not heard; it is not told again",
              {
                runtimeRunId,
                outcome,
                ...(reason ? { reason } : {}),
              },
            );
          return;
        }
        // CP2-D2: an uncertain delivery is never sent again, and its sender is told; a restart that broke into it is
        // said as such (item 158, TH-Q32 (a)). CP-5c (2026-12-22): so is a session's end that came before its words
        if (outcome === "uncertain") {
          if (reason === RESTARTED) waker.restarted(input.from.spark, runtimeRunId);
          else waker.uncertain(input.from.spark, runtimeRunId);
        } else if (outcome === "dropped") waker.undelivered(input.from.spark, runtimeRunId);
        if (outcome === "waiting") return;
        // CP-L6: what became of a spark's words, written down as the spark's
        const spark = input.from.spark;
        void audit
          .required(
            {
              principal: {
                kind: "mcp-agent",
                sessionId: sparkSessionOf(spark) ?? `spark:${spark}`,
                scopes: [],
              },
              transport: "mcp",
              receivedAt: Date.now(),
            },
            {
              action: "tools.agent_send.delivery",
              target: { kind: "run", id: runtimeRunId },
              attrs: { spark, outcome, onBehalf: "you", ...(reason ? { reason } : {}) },
            },
            () => undefined,
            () => ({ outcome: outcome === "delivered" ? "succeeded" : "failed" }),
          )
          .catch((err: unknown) =>
            logger.warn(
              "fieldd.inputs.audit_failed",
              "A delivery's audit line could not be written",
              {
                reason: (err as Error).message,
              },
            ),
          );
      },
      logger: logger.child({ component: "inputs" }),
    });
    // IOS-12a (PC-D3 A) — the says this desktop queued, by request id: a retried say reads its receipt
    const sayReceipts = new SayReceipts(inputs);
    const waker = new AgentWaker({
      queues: inputs,
      spawnerOf: (runtimeRunId) => {
        const origin = runRow(runtimeRunId)?.origin;
        return origin?.by === "spark" ? origin.spark : undefined;
      },
      // CP-5c (2026-12-22) — nor one whose end was asked for: what it is told waits for the spark's next session
      sparkSession: (spark) => {
        const session = sparkSessionOf(spark);
        return session !== undefined && agents.ending(session) ? undefined : session;
      },
      label: runLabel,
      // SP-1e4 (S4) — a turn the person paused wakes as paused by the user, never as finished
      pausedTurn: (runtimeRunId) => agents.pausedTurn(runtimeRunId),
      ending: (runtimeRunId) => agents.ending(runtimeRunId),
      logger: logger.child({ component: "waker" }),
    });
    // SP-1e2 — each spark's crews: minted by the talk room, kept in the spark's kept record (tool-plane/crews.ts), and
    // served to Chat on compose.sparks.crews.subscribe, with how many tasks wait for each member on the board
    const crews = new SparkCrews({
      store: sparkKept,
      logger: logger.child({ component: "compose.crews" }),
      // SP-1e2's renderer half (SR-Q1 (a); item 180): a crew's act line, in the spark's run it was made in
      act: (spark, sparkRun, crew, text) =>
        transcriptRecorder.act(spark, sparkRun, "crew", text, { crew }),
    });
    const crewWaiting = (runtimeRunId: string): number | undefined =>
      agents.isLive(runtimeRunId) ? inputs.pending(runtimeRunId).length : undefined;
    // item 550, 2026-11-18 — which spark this fieldd started each run for, as the spawn below remembers it and never a
    // record: the printed star on the run's mark on the desk. Not launch memory (`bornFor`): nothing is granted by it,
    // the floor is never told it, and a restart forgets it.
    const sparkStarts = new SparkStarts();
    // the one spawn a spark's agents start by (tool-plane/rooms/talk/spawn.ts), on the runtime
    const talkSpawn = sparkSpawn({
      spawn: async (launch, origin) =>
        // the spark's own door principal: a run's ticket rights follow it (read only), never the person's
        (await agents.spawn(launch, { kind: "mcp-agent" }, undefined, { origin })).session,
      starts: sparkStarts,
      crews,
    });
    // TU-1 (Q3) — the one placement rule's persona map, from the monitor's latest Agent Profiles frame (the one
    // Godview's rows are placed by), read at each use; null until the monitor holds a frame, so a persona's run filed
    // under none is in no profile for those first moments. The talk room, the Allow, the compose room and the door read
    // it.
    const personaSets = () => monitor?.personaSets() ?? null;
    // CP-3 (`draft/compose-plane/cp3-the-person.md`, ruled 2026-10-31; tool-plane/rooms/you/) — the needs-you queue:
    // a spark's questions, its held sends and spawns (signed records under LAYOUT.NEEDS_DIR, kept across a restart),
    // and every run's own ask, read from its blockers. An answer is told to its spark through its input queue, and
    // resumes a sleeping spark through compose.sparks.open's own wake, so a window's open meanwhile is that same wake
    // (CP3-D7 A; SparkService.open joins it per spark).
    /** A run the fold holds, managed or re-attaching, as the needs queue reads it; the input queue's settle reconcile
     * reads "no longer holds" by the same test (item 158). */
    const needsRun = (runtimeRunId: string): NeedsRun | undefined => {
      const row = runRow(runtimeRunId);
      // an exited row is a dead pane the deck still shows: no run to send to
      if (row === undefined || row.continuation?.exited === true) return undefined;
      return {
        runtimeRunId,
        label: runLabel(runtimeRunId),
        spark: row.spark,
        startedBy: row.origin?.by === "spark" ? row.origin.spark : undefined,
        profileSet: row.profileSet,
        profileId: row.profileId,
        live: agents.isLive(runtimeRunId),
      };
    };
    const needs = new NeedsQueue({
      store: new NeedsStore({
        dir: join(config.dataDir, ...LAYOUT.NEEDS_DIR),
        keyPath: join(config.dataDir, ...LAYOUT.NEEDS_KEY_FILE),
        logger: logger.child({ component: "needs" }),
      }),
      inputs,
      run: needsRun,
      personaSets,
      sparkSession: sparkSessionOf,
      spark: (id) => sparks.get(id),
      open: (id, principal) => sparks.open(id, principal),
      spawn: talkSpawn,
      agentLabel: agentLabelOf,
      appendAct: (spark, runtimeRunId, act) =>
        transcriptRecorder.act(spark, runtimeRunId, act.what, act.text),
      logger: logger.child({ component: "needs" }),
    });
    needsQueue = needs;
    agents.onRunMonitor((runtimeRunId, mirror) => {
      waker.onMonitor(runtimeRunId, mirror);
      needs.onRunMonitor(runtimeRunId, mirror);
      // a spark whose own session is live again takes the wakes held for it, and the answers owed to it
      const row = runRow(runtimeRunId);
      const sparkOf = row?.spark;
      if (sparkOf !== undefined) {
        waker.onSparkLive(sparkOf, runtimeRunId);
        needs.onSparkLive(sparkOf, runtimeRunId);
        // SP-1e2 (SPE-Q29 (a)) — the spark's own run: its first idle with no talk call in flight closes its crew
        crews.sparkRow(sparkOf, runtimeRunId, isIdleRow(mirror));
      }
      // SP-1e2 — a crew member's row: its model and effort as first named, a resumed member followed (SPE-Q30 (a))
      const origin = row?.origin;
      if (
        row !== undefined &&
        origin?.by === "spark" &&
        origin.spark !== undefined &&
        origin.crew !== undefined
      ) {
        const folder = folderNameOf(mirror?.environment?.cwd);
        crews.seen({
          spark: origin.spark,
          crew: origin.crew,
          runtimeRunId,
          agent: row.kind,
          ...(folder !== undefined ? { folder } : {}),
          ...crewFactsOf(mirror),
          ...(row.sessionId !== undefined ? { conversation: row.sessionId } : {}),
        });
      }
      void inputs.poke(runtimeRunId);
    });
    agents.onRunEnded((runtimeRunId) => {
      // SP-1e2 — named as fieldd names the run now, before the waker and the queues forget it (CO-Q4 (b))
      crews.ended(runtimeRunId, runLabel(runtimeRunId));
      needs.onRunEnded(runtimeRunId);
      // CP-5c (2026-12-22) — a held run its replacement ended: the words that waited for it go on with its conversation
      if (agents.replacing(runtimeRunId))
        agents
          .continuing(runtimeRunId)
          .then((next) =>
            next === runtimeRunId ? inputs.forget(runtimeRunId) : inputs.follow(runtimeRunId, next),
          )
          .catch((error: unknown) =>
            logger.warn("fieldd.inputs.follow_failed", "A held run's waiting words were not kept", {
              runtimeRunId,
              error: error instanceof Error ? error.message : String(error),
            }),
          );
      else inputs.forget(runtimeRunId);
      // after the queue, whose untaken words tell their spark of the end as well: one end is one wake (CP-5c)
      waker.onEnded(runtimeRunId);
      // TH-1 — last, so the thread says what became of the words that waited for the run (CP-5c: it went first, and
      // "not delivered" was never written)
      transcriptRecorder.forget(runtimeRunId);
    });
    // TU-1 (Q1) — a spark has worked once one of its own sessions has: its record keeps the first time told
    agents.onSparkTurned((spark, at) => sparks.turned(spark, at));
    // item 159 — each spark's kept record, read once before any run re-attaches; one that does not verify, or names
    // another spark, is set aside here. No section is this item's: each slice that keeps one per spark reads it here.
    // Item 172: none of these boot reads throws. A store fieldd cannot read (a same-uid file where its folder is, a
    // folder it may not open, a disk that does not answer) says so, refuses until fieldd restarts, and fieldd boots on
    const keptSparks = sparkKept.restore();
    if (keptSparks > 0)
      logger.info("fieldd.spark_kept.restored", "Kept spark records read", { kept: keptSparks });
    const kept = inputs.restore();
    if (kept > 0)
      logger.info("fieldd.inputs.restored", "Kept inputs wait for their sessions", { kept });
    // read only: no run has re-attached yet, so what ended while fieldd was down is judged once that has settled
    const keptNeeds = needs.restore();
    if (keptNeeds > 0)
      logger.info("fieldd.needs.restored", "Kept needs-you records wait for the person", {
        kept: keptNeeds,
      });
    // item 158 (CO-Q9 (b)): an answer telling at a run whose kept queue no longer carries its line is owed again; a
    // stamped head still carries its items, and is said at its run's first monitor row (`inputs.poke`, above)
    needs.reconcileTelling((runtimeRunId, item) =>
      inputs.pending(runtimeRunId).some((input) => input.items?.includes(item) === true),
    );
    // once the re-attach has settled, on the one poll: the needs queue's reconcile, then each joiner in the order it
    // joined (item 159, X5). The input queue's (D3): queues for runs the fold no longer holds are forgotten, a stamped
    // head said uncertain and the rest dropped. CP-5c (2026-12-22): and once no held run is being replaced, whose words
    // go to the run that continues it
    needs.reconcileWhenSettled(() => agents.reattachSettled() && agents.replacementsSettled());
    needs.joinSettle("inputs", () =>
      inputs.reconcile((runtimeRunId) => needsRun(runtimeRunId) !== undefined),
    );
    // SP-1e2 — then the crews': a member whose run the fold no longer holds ended while fieldd was down, or did not
    // come back, and is Ended now (SPE-Q14 (a)); a live one runs on
    needs.joinSettle("crews", () =>
      crews.reconcile((runtimeRunId) => needsRun(runtimeRunId) !== undefined),
    );
    const talkSession = (row: ReturnType<typeof runRow>): TalkSession | undefined =>
      row === undefined
        ? undefined
        : {
            runtimeRunId: row.runtimeRunId,
            profileSet: row.profileSet,
            profileId: row.profileId,
            origin: row.origin,
            spark: row.spark,
            live: agents.isLive(row.runtimeRunId),
          };
    const talk: TalkDeps = {
      session: (runtimeRunId) => talkSession(runRow(runtimeRunId)),
      sessions: () =>
        agents
          .list()
          .sessions.map((row) => talkSession(row))
          .filter((s): s is TalkSession => s !== undefined),
      personaSets,
      spawn: talkSpawn,
      enqueue: (runtimeRunId, text, from) =>
        inputs.enqueue(runtimeRunId, text, { kind: "spark", spark: from.spark, name: from.name }),
      interrupt: (runtimeRunId) => agents.interrupt({ runtimeRunId }),
      end: (runtimeRunId) => agents.endRun(runtimeRunId),
      watch: (spark, runtimeRunId, on) => waker.watch(spark, runtimeRunId, on),
      holds: needs,
      crews,
    };
    // OB-3, OB-4 — the desk's room: the registry and grants (signed records under LAYOUT.OBJECTS_DIR, kept across a
    // restart), the intent table the window answers, presence and the agents' undo. Its doors are registered below,
    // beside the needs-you queue's; the window's token is what they hold to.
    //
    // OB custody (C4, C5, rule 6) — THREE things the grants rest on are bound HERE and
    // nowhere else. The rows through this daemon, with nothing handed in at any of the three, are
    // custody-boot.test.ts's "the desk's store as the real daemon binds it" and agent-session.test.ts's "the desk
    // hands an object to a run the runtime launched".
    //  · THE KEY. Handed custody, the store signs under the spawner's `records`, which is on no disk, and never
    //    reads or makes LAYOUT.OBJECTS_KEY_FILE. Handed nothing (`files`), the key is that file's, as it was.
    //  · THE MARKS: `custodyMarks`, so the grants' count is remembered past this fieldd (by the floor and the shell
    //    when custody was handed; by nobody at `files`, where the holder has no floor behind it). It holds what
    //    the survivors remembered BEFORE the store's boot read just below: the spawner's `expect` since it was
    //    made, and the floor's word since the hello inside `native.connect()`.
    //  · WHO A RUN IS: `agents.bornFor`, the runtime's launch memory: what THIS process launched or adopted, or
    //    vouches for again at its re-attach. Never a record read back. The retired `sparkOf` read the run's row and
    //    the spark store, each signed under a key file an agent can read. The runtime fills it for a resume's
    //    successor before it names that successor to `onRunReplaced` below.
    let pluginKinds: readonly DeskKind[] | undefined;
    plugins.on("changed", () => {
      pluginKinds = undefined;
    });
    /** PJ-L7 — a project's ink by its key, from the grouping this desktop answers with (made once per grouping): the
     * apps' project join and the desk's marks read the one table. */
    let projectInks: { of: object; byKey: Map<string, number> } | null = null;
    const projectInkOf = (projectKey: string): number | undefined => {
      const grouping = projectGroups.current();
      if (grouping === null) return undefined;
      if (projectInks?.of !== grouping)
        projectInks = {
          of: grouping,
          byKey: new Map(grouping.result.projects.map((project) => [project.key, project.ink])),
        };
      return projectInks.byKey.get(projectKey);
    };
    // item 550, 2026-11-18 — what the desk shows of a run is read again whenever it may have moved, for every run on
    // the board at once: one read of the fold serves them all (the one a publish just made, else one made for
    // that read), and outside such a read each run's row is read as `runRow` reads it
    let deskScope: { rows: ReturnType<typeof agents.list> | undefined } | null = null;
    const deskRow = (runtimeRunId: string) => {
      let rows = deskScope?.rows;
      if (rows === undefined) {
        rows = agents.list();
        if (deskScope !== null) deskScope.rows = rows;
      }
      return rows.sessions.find((row) => row.runtimeRunId === runtimeRunId);
    };
    const refreshDesk = (rows?: ReturnType<typeof agents.list>): void => {
      deskScope = { rows };
      try {
        deskObjects.presence.refresh();
      } finally {
        deskScope = null;
      }
    };
    // item 550, 2026-11-18 — a run's project as this desktop deals it: Godview's colour sequence and the folder's name
    // from the monitor's row (none before the monitor is made, below), PJ's ink from the grouping by the run's observed
    // folder
    const deskProjectOf = (runtimeRunId: string) => {
      const dealt = monitor?.rowForRun(runtimeRunId)?.project;
      const name = dealt?.name === "" ? undefined : dealt?.name;
      const seq = dealt?.seq;
      const key = projectDoors.keyOf(
        devices.currentDeviceId(),
        deskRow(runtimeRunId)?.monitor?.environment?.cwd,
      );
      const ink = key === undefined ? undefined : projectInkOf(key);
      if (name === undefined && seq === undefined && ink === undefined) return undefined;
      return {
        ...(name !== undefined ? { name } : {}),
        ...(seq !== undefined ? { seq } : {}),
        ...(ink !== undefined ? { ink } : {}),
      };
    };
    const deskObjects = new DeskObjects({
      store: new ObjectsStore({
        dir: join(config.dataDir, ...LAYOUT.OBJECTS_DIR),
        keyPath: join(config.dataDir, ...LAYOUT.OBJECTS_KEY_FILE),
        grantsPath: join(config.dataDir, ...LAYOUT.OBJECTS_GRANTS_FILE),
        ...(custody !== undefined ? { key: Buffer.from(custody.records, "hex") } : {}),
        marks: custodyMarks,
        logger: logger.child({ component: "objects" }),
      }),
      runState: (runtimeRunId) => {
        const row = runRow(runtimeRunId);
        if (row === undefined) return "unknown";
        return row.continuation?.exited === true ? "ended" : "live";
      },
      label: (runtimeRunId) => nameOfRow(deskRow(runtimeRunId), runtimeRunId),
      // a row's provider id is its `kind` (item 550, 2026-11-18: this read `provider`, which no row has, so every run
      // said "agent")
      agentOf: (runtimeRunId) => deskRow(runtimeRunId)?.kind ?? "agent",
      projectOf: deskProjectOf,
      startedByOf: (runtimeRunId) => sparkStarts.of(runtimeRunId),
      bornFor: (runtimeRunId) => agents.bornFor(runtimeRunId),
      sparkName: (id) => sparks.get(id)?.name,
      kinds: () => {
        pluginKinds ??= deskKinds(plugins.snapshot().plugins, (id) => plugins.rootPath(id));
        return pluginKinds;
      },
    });
    deskObjects.boot();
    // a run's end told to main (2026-11-24) — the runs a previous fieldd held pages for, read before the settle ends
    // its plain grants: this fieldd serves none of their pages, and main may still hold their runs, routes and sessions
    const pagesRunsAtBoot = pagesRunsOf(deskObjects);
    agents.onRunEnded((runtimeRunId) => deskObjects.runEnded(runtimeRunId));
    agents.onRunReplaced((old, next) => {
      // the spark that started a run started its successor: handed on before the desk shows the successor
      sparkStarts.replaced(old, next);
      deskObjects.runReplaced(old, next);
    });
    // item 550, 2026-11-18 — a run's title and folder move with the fold, Godview's deal with the monitor (its hook is
    // where the monitor is made, below) and PJ's ink with the grouping
    agents.subscribe((rows) => refreshDesk(rows));
    projectGroups.onChange(() => refreshDesk());
    // what ended while fieldd was down holds nothing now, judged once the re-attach has settled
    needs.joinSettle("objects", () => deskObjects.reconcile());
    // HR-V4 (vh-6, 2026-11-28; S15.3 I8) — a clear left committed and unfinished is finished once this boot's
    // re-attach has settled (a Sparks clear waits for it: its own half must see a spark talking now); the boot's first
    // publish was preceded by one, and every ready of the index daemon runs one (history-doors.ts `wireHistory`)
    needs.joinSettle("history-clears", () => void history.finishWhenSettled());
    // EY-2 (2b, 2026-11-19) — the pages room's stills: a private folder per run under LAYOUT.PAGES_STILLS_DIR. A folder
    // goes when its run's record is forgotten, or once its newest still is older than PAGES_STILLS_MAX_AGE_MS (swept now
    // and daily), each removal inside one audit line: the folder's hash, its count and bytes, never a path
    const pagesStills = new PagesStills({
      root: join(config.dataDir, ...LAYOUT.PAGES_STILLS_DIR),
      ...(process.getuid !== undefined ? { uid: process.getuid() } : {}),
      audited: (removal, remove) =>
        audit.requiredSystem(
          {
            action: "pages.stills.remove",
            target: { kind: "pages-stills", id: removal.folder },
            attrs: { why: removal.why, files: removal.files, bytes: removal.bytes },
          },
          remove,
        ),
    });
    agents.onRecordForgotten((runtimeRunId) => {
      void pagesStills.forget(runtimeRunId).catch((err: unknown) =>
        logger.warn("fieldd.pages.stills_forget_failed", "A forgotten run's stills stayed", {
          reason: (err as Error).message,
        }),
      );
    });
    const pagesStillsSweeps = pagesStills.startSweeps();
    toolPlane = new ToolPlaneService({
      native,
      lanes: laneLink,
      runForTerminal: (terminalSessionId) => agents.runForTerminal(terminalSessionId),
      runForRoot: (rootId) => agents.runForRoot(rootId),
      personaSets,
      spark: (id) => sparks.get(id),
      verbs: {
        profileSets: async () => (await agents.profiles.sets()).sets,
        personaSets,
        agentLabel: agentLabelOf,
        models: (provider, profileSet) => agents.models({ provider, profileSet }),
        runs: () => agents.list().sessions,
        runFacts: (runtimeRunId) => {
          const row = monitor?.rowForRun(runtimeRunId);
          if (!row) return undefined;
          return {
            ...(row.cost?.usd !== undefined ? { usd: row.cost.usd } : {}),
            ...(row.effort?.value ? { effort: row.effort.value } : {}),
          };
        },
        projects: () =>
          composeProjects(
            projectDoors.list(
              {},
              { paths: true, tailnet: false },
              PROJECT_DOORS.PAGE_DEFAULT_LIMIT,
            ),
          ),
        indexSessionFor: async (nativeSessionId) =>
          (await index.sessionByNativeId(nativeSessionId))?.id,
        indexPhase: async () => (await index.status()).phase,
        // HR-V4 (vh-6) — a session History holds no words of is said by the marks: ran here, cleared, or neither
        markOf: (agent, nativeSessionId) =>
          marks.isMarked(agent, nativeSessionId)
            ? "ran-here"
            : marks.tombs().some((tomb) => tomb.agent === agent && tomb.session === nativeSessionId)
              ? "cleared"
              : "unmarked",
        indexSessionProfile: async (sessionId) => ({
          profileId: (await index.session(sessionId)).session.profileId,
        }),
        timeline: (sessionId, cursor, limit) =>
          index.timeline({ sessionId, cursor, limit, boundedBelow: true }),
        search: (q, runtime, limit, afterMs) =>
          index.search({ q, runtime, limit, ...(afterMs !== undefined ? { afterMs } : {}) }),
      },
      talk,
      desk: { objects: deskObjects },
      simulator: {
        control: (params, signal) => api.simulatorControl(params, signal),
        stills: pagesStills,
      },
      pages: {
        objects: deskObjects,
        control: (params) => api.surfacesControl(params),
        stills: pagesStills,
        logger: logger.child({ component: "pages" }),
        // the room's own acts, audited (2026-11-24) — the room's own acts on a run's browser (a run's end told to main,
        // a resume's rebind), each in one system line: the run and a count, never a page or an address
        audited: (act, send) =>
          audit.requiredSystem(
            { action: act.action, target: { kind: "run", id: act.run }, attrs: act.attrs },
            send,
          ),
      },
      you: {
        queue: needs,
        label: runLabel,
        appendAct: (spark, runtimeRunId, act) =>
          transcriptRecorder.act(spark, runtimeRunId, act.what, act.text),
      },
      // PB-1 — the artifacts room: this desktop's published apps, through the ref (built later in the boot)
      artifacts: {
        publish: {
          list: (caller) => requirePublish().list(caller),
          preview: (folder) => requirePublish().preview(folder),
          publish: (params) => requirePublish().publish(params),
          publishPage: (params) => requirePublish().publishPage(params),
          unpublish: (artifactId, caller) => requirePublish().unpublish(artifactId, caller),
        },
        // PB-1 (2026-12-04; AP-D5 (a), AP-D7 (a)) — the publishing run's session as History names it: the run's
        // native session, History's canonical row for it, and its root as the catalog's threads say it now (absent:
        // its own root), as the made fold's rows name a page's. History not ready, or not having read the session
        // yet, names none.
        // PB-8b (2026-12-04; AP-D4 (a)) — the publishing run's agent, as its row names it (puppeteer's provider id),
        // recorded on what it publishes for the maker's seal
        providerOf: (runtimeRunId) =>
          agents.list().sessions.find((row) => row.runtimeRunId === runtimeRunId)?.kind,
        sessionOf: async (runtimeRunId) => {
          const run = agents.list().sessions.find((row) => row.runtimeRunId === runtimeRunId);
          if (run === undefined) return undefined;
          const sessionId = (await index.sessionByNativeId(run.sessionId))?.id;
          if (sessionId === undefined) return undefined;
          const root = indexCatalog.threads.get(sessionId)?.rootSessionId;
          return {
            sessionId,
            ...(root !== undefined && root !== sessionId ? { rootSessionId: root } : {}),
          };
        },
      },
      onServed: (caller) => transcriptRecorder.served(caller.runtimeRunId),
      audit,
      version: FIELDD_VERSION,
      logger: logger.child({ component: "compose" }),
    });
    {
      const door = toolPlane;
      native.on("connected", () => void door.ensureStarted());
      void door.ensureStarted();
      // EY-2 — a run's browser session ends with it, and so does what its doors hold (CP-5c); a resume's own pages
      // follow it (after the desk's grants have)
      agents.onRunEnded((runtimeRunId) => door.runEnded(runtimeRunId));
      agents.onRunReplaced((old, next) => door.pagesRunReplaced(old, next));
      // a run's end told to main (2026-11-24) — once the re-attach has settled (after the objects' own reconcile), main
      // hears the end of each run a previous fieldd held pages for; a run's end main did not hear is told again when a
      // shell registers
      needs.joinSettle("pages", () => door.pagesEndedBefore(pagesRunsAtBoot));
      api.onShellRegistered(() => door.pagesShellRegistered());
    }
    const projectPage = (ctx: { principal: Principal }, asked: number | undefined): number =>
      tailnetRowLimit(ctx.principal, asked, PROJECT_DOORS.PAGE_DEFAULT_LIMIT) ??
      PROJECT_DOORS.PAGE_DEFAULT_LIMIT;
    api.register("project.list", (ctx, params) => {
      const view = admitProjectReader(ctx, "project.list");
      const ask = parseProjectAsk(
        ProjectListParams,
        params,
        "expected { cursor?, limit? (1..500), devices?, q? }",
      );
      return projectDoors.list(ask, view, projectPage(ctx, ask.limit));
    });
    api.register("project.get", (ctx, params) => {
      const view = admitProjectReader(ctx, "project.get");
      const ask = parseProjectAsk(
        ProjectGetParams,
        params,
        "expected { key } or { anchor: root:<sha> | remote:<key> | place:<placeId> }",
      );
      return projectDoors.get(ask, view);
    });
    api.register("project.sessions", (ctx, params) => {
      const view = admitProjectReader(ctx, "project.sessions");
      const ask = parseProjectAsk(
        ProjectSessionsParams,
        params,
        "expected { key, places?: {device, placeId}[], devices?, agents?, cursor?, limit? (1..500) }",
      );
      return projectDoors.sessions(ask, view, projectPage(ctx, ask.limit));
    });
    // PJ-4 (H2 (a)) — a project's merged figures: every (desktop, rosetta
    // project) its sessions are filed under, summed, with each desktop's
    // standing and what is partial (projects/project-figures.ts). The reads'
    // gate (D8: never a peer daemon) and P1's; a tailnet caller's contribution
    // rows are cut at its bound with `clipped`.
    api.register("project.figures", async (ctx, params) => {
      admitProjectReader(ctx, "project.figures");
      const ask = parseProjectAsk(
        ProjectFiguresParams,
        params,
        "expected { key, sinceMs?: ms ≥ 0, offsetMinutes?: −840…840, sessions?: 1–100 { device, sessionId } }",
      );
      return await projectDoors.figures(
        ask,
        tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER),
      );
    });
    api.register("project.figuresDay", async (ctx, params) => {
      admitProjectReader(ctx, "project.figuresDay");
      const ask = parseProjectAsk(
        ProjectFiguresDayParams,
        params,
        "expected { key, day: YYYY-MM-DD, offsetMinutes?: −840…840 }",
      );
      return await projectDoors.figuresDay(ask);
    });
    api.registerSubscription("project.subscribe", (ctx, params, emit) => {
      admitProjectReader(ctx, "project.subscribe");
      const ask = parseProjectAsk(
        ProjectSubscribeParams,
        params,
        "expected { since?: {epoch, revision}, minIntervalMs? }",
      );
      const pings = projectDoors.subscribe(ask, emit);
      return { snapshot: pings.open, dispose: pings.dispose, start: pings.start };
    });
    api.register("project.intent", async (ctx, params) => {
      admitProjectWriter(ctx, "project.intent");
      const ask = parseProjectAsk(
        ProjectIntentParams,
        params,
        "expected { key, op: rename {name} | pin {pinned} | hide {hidden} | link {place} | split {place} | dismiss {with} }",
      );
      return await projectDoors.intent(ask);
    });
    // SP-3 — the direct plane's door (methods.ts; index-serve.ts). AR-8b: it
    // mints for a window on this desktop — every refusal said first, then the
    // mint inside its audited attempt (a ticket is a grant: D6's rule, the
    // terminal mint's precedent), the record naming the session, what the
    // grant may do (RO-13: `files` for the desktop window) and when it
    // expires, never the grant.
    // FS-1a — the files service's door tier (workspace/doors.ts): bounded rows
    // from the files worker, gated by PRINCIPAL (FS-D6 (a)) — a plugin, an MCP
    // agent and a guest are refused whatever they hold — cut at the tailnet's
    // page for a phone (L4), honest UNAVAILABLE {service: "workspace"} while
    // the worker cannot answer. `federate`: a foreign `device` forwards whole.
    const workspacePicker = new WorkspacePicker({
      registry: workspace.registry,
      audit,
      choose: (ctx) =>
        api.callShellProvider(ctx, "shell.dialog.pickFolder", { purpose: "workspace.export" }),
      isCurrent: (ctx) =>
        ctx.principal.kind === "local-token" && windowTokenIds.has(ctx.principal.tokenId),
    });
    api.register("workspace.pickFolder", (ctx, params) => workspacePicker.pick(ctx, params));
    api.register("workspace.roots", (ctx, params) => workspace.doors.roots(ctx, params));
    api.register("workspace.list", (ctx, params) => workspace.doors.list(ctx, params));
    api.register("workspace.search", (ctx, params) => workspace.doors.search(ctx, params));
    api.register("workspace.gitFacts", (ctx, params) => workspace.doors.gitFacts(ctx, params));
    api.register("workspace.worktreeSizes", (ctx, params) =>
      workspace.doors.worktreeSizes(ctx, params),
    );
    api.registerSubscription("workspace.subscribe", (ctx, params, emit) =>
      workspace.doors.subscribe(ctx, params, emit),
    );
    api.register("workspace.closeTicket", (ctx, params) => workspace.tickets.close(ctx, params));
    api.register("workspace.openTicket", async (ctx, params) => {
      const ask = workspace.tickets.check(ctx, params);
      return audit.required(
        ctx,
        {
          action: "workspace.ticket.mint",
          target: { kind: "workspace-root", id: ask.root.rootId },
          // R6 — the session's own rows (establish, end) carry the same id
          sessionId: ask.attachId,
        },
        () => workspace.tickets.mint(ask, () => windowTokenIds.has(ask.clientId)),
        (ticket) => ({
          outcome: "succeeded",
          attrs: { expiresAt: ticket.expiresAt, access: ticket.access },
        }),
        (ticket) => workspace.tickets.closeForClient(ask.clientId, ticket.ticket).then(() => {}),
      );
    });
    api.register("workspace.fileAction", async (ctx, params) => {
      const parsed = WorkspaceFileActionParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {rootId, path, action}", false);
      const ask = workspace.tickets.check(ctx, parsed.data);
      try {
        const path = await workspace.supervisor.request("resolve", {
          rootPath: ask.root.path,
          segments: ask.segments,
          file: true,
        });
        if (parsed.data.action === "revealInFileManager") {
          if (!api.revealPathAvailable())
            throw new RpcCallError("UNAVAILABLE", "The desktop shell is not answering", true);
          await api.revealPath({ path });
        }
        return { path };
      } catch (error) {
        return workspaceError(error);
      }
    });
    api.register("index.openTicket", async (ctx, params) => {
      const ask = indexTickets.check(ctx, params);
      return await audit.required(
        ctx,
        { action: "index.ticket.mint", target: { kind: "index-session", id: ask.auditId } },
        () => indexTickets.mint(ctx, ask),
        (ticket) => ({
          outcome: "succeeded",
          attrs: { expiresAt: ticket.expiresAt, scope: [...ask.scope] },
        }),
      );
    });
    // DS-6 — the history catalog, as rows (DS-L3): the PEER replication door.
    // A self peer's daemon lists once and watches from its cursor; nothing else
    // is admitted — a window or the phone pages the merged replica through the
    // doors instead (DS-L4), and the rows are `index.search` content. Before
    // this boot's first snapshot the tables do not speak for the index, so the
    // door says so rather than answering an empty table a peer would REPLACE
    // its copy with.
    api.registerSubscription("index.catalog.subscribe", (ctx, params, emit) => {
      if (ctx.principal.kind !== "peer-fieldd") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "index.catalog.subscribe is the peer replication door; windows page index.sessions and index.projects",
          false,
          { method: "index.catalog.subscribe" },
        );
      }
      const parsed = IndexCatalogSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { table: "projects" | "sessions", since?: {epoch, revision}, minIntervalMs? }',
          false,
        );
      // The honest state (SP-L8): UNAVAILABLE {service, state}, retryable —
      // the replica asks again on its backoff, and its link stands.
      // *Corrected 2026-10-01 (the DS landing review, S3):* this door answered
      // PRECONDITION_FAILED on the premise that a peer's PeerLink reads a
      // remote UNAVAILABLE as a dead transport and drops the shared link. The
      // premise was stale before the door landed — DS-2's `isRemoteAnswer`
      // (peer-link.ts) passes any CODED reply through, UNAVAILABLE included,
      // and drops nothing — and the swap did harm: FielddClient replayed its
      // subscriptions inside hello's try, where PRECONDITION_FAILED is
      // TERMINAL, so a desktop restarting with this catalog not yet read
      // failed its peer's whole client — every subscription on the link
      // dropped — again on each re-dial until the catalog was ready. The
      // hazard was the replay, and it is isolated now (fieldd-client: a
      // refused replay ends one subscription; PeerLink hands it to its owner).
      if (!indexCatalog.ready)
        throw new RpcCallError(
          "UNAVAILABLE",
          "the history catalog has not read the index yet",
          true,
          { service: "index", state: indexCatalog.phase },
        );
      const pump = indexCatalog.pump(parsed.data.table, {
        since: parsed.data.since,
        // SP-1 — ROWS' floor is a FLOOR at this door (methods.ts declares it)
        minIntervalMs: atFloor(parsed.data.minIntervalMs, ROWS.MIN_INTERVAL_MS),
        ...(config.indexCatalog?.digestIntervalMs !== undefined
          ? { digestIntervalMs: config.indexCatalog.digestIntervalMs }
          : {}),
        emit,
      });
      return { snapshot: pump.open, dispose: () => pump.dispose(), start: () => pump.start() };
    });
    // MA-3e — the made apps' four `index.*` doors (methods.ts' MA-1a rows): the
    // fold a window or the phone pages, its pings, the `apps` table's own peer
    // replication door, and one desktop's library. All four ride `index.search`
    // (the history's content). The principal gate is each handler's own: a
    // plugin, an agent's MCP session and a guest are refused whatever scope
    // they hold, and a self peer's DAEMON is admitted only where it carries a
    // window's routed call (`index.apps.list`, `index.artifacts`, `artifact.open`)
    // or copies the table (`index.apps.catalog.subscribe`, its door alone).
    // The answering desktop sees only that carrier, so a ROUTED call is held
    // to the gate at the home, before it is carried (the forward hooks, with
    // `carrier` false), and the peer doors are never carried at all (the
    // subscription forwarder, `setDeviceRouting`).
    const admitApps = (ctx: CallerContext, method: string, carrier: boolean): void => {
      const kind = ctx.principal.kind;
      if (kind === "local-token" || kind === "shell-main" || kind === "tailnet") return;
      if (carrier && kind === "peer-fieldd") return;
      throw new RpcCallError(
        "FORBIDDEN_SCOPE",
        carrier
          ? `${method} answers a desktop window, the phone, or a self peer's daemon carrying their call`
          : `${method} answers a desktop window or the phone`,
        false,
        { method },
      );
    };
    // An app's project, joined at THIS door (PJ-4, the plan's L2): its ROOT
    // session's cwd on the app's own desktop (this desktop's catalog, or the
    // peer's replicated sessions) through this desktop's grouping, never a
    // row's word; and that project's ink, the fallback icon's colour (MA-D10
    // (b)). A peer's cwds are indexed once per move of the history's replica
    // (`peerSessionCwds`, dropped on IndexMesh's `change` where AppsMesh is
    // built) and the inks once per grouping, so a page of 500 rows joins each
    // in constant time rather than scanning every peer's sessions per row.
    let peerSessionCwds: Map<string, Map<string, string | undefined>> | null = null;
    const indexPeerSessionCwds = (): Map<string, Map<string, string | undefined>> => {
      const indexed = new Map<string, Map<string, string | undefined>>();
      for (const peer of indexMesh?.peerRows() ?? [])
        indexed.set(peer.device, new Map(peer.sessions.map((row) => [row.sessionId, row.cwd])));
      return indexed;
    };
    const appProjectOf = (device: string, rootSessionId: string): AppProjectJoin | undefined => {
      let cwd: string | undefined;
      if (device === devices.currentDeviceId()) {
        cwd = indexCatalog.sessions.get(rootSessionId)?.cwd;
      } else {
        peerSessionCwds ??= indexPeerSessionCwds();
        cwd = peerSessionCwds.get(device)?.get(rootSessionId);
      }
      const [joined] = projectDoors.keyed([{ device, cwd }]);
      if (joined?.projectKey === undefined) return undefined;
      const ink = projectInkOf(joined.projectKey);
      return {
        projectKey: joined.projectKey,
        ...(joined.place !== undefined ? { place: joined.place } : {}),
        ...(ink !== undefined ? { ink } : {}),
      };
    };
    api.register("index.apps.list", (ctx, params): IndexAppsResult => {
      admitApps(ctx, "index.apps.list", true);
      const parsed = IndexAppsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { scope?: "local" | "mesh", devices?, projectKey?, q?, kept?, includeHidden?, cursor?, limit? (1..500) }',
          false,
        );
      // the fold's own rules (index-apps-mesh.ts): a peer daemon is answered
      // this desktop's apps with no project column, a tailnet page is cut at
      // INDEX_TAILNET_LIMITS.MAX_ROWS and says `clipped`, and a local page
      // before this desktop's first walk landed is `library-reading` (DS-L8)
      return requireApps().list(parsed.data, ctx);
    });
    // A ROUTED page is answered by its desktop to this daemon (`peer-fieldd`,
    // whose ask passes unbounded, `tailnetRowLimit`), so the home holds the
    // caller to its own gates before it carries anything: a window or the phone
    // only, and the phone's ask at most INDEX_TAILNET_LIMITS.MAX_ROWS. A hook
    // refuses or carries, never edits the ask (ProductApi's ForwardHook), so a
    // larger ask is refused in words rather than cut where its cursor cannot
    // follow.
    api.wrapForward("index.apps.list", async (ctx, _device, params, carry) => {
      admitApps(ctx, "index.apps.list", false);
      const limit = (params as { limit?: unknown } | null | undefined)?.limit;
      if (
        ctx.principal.kind === "tailnet" &&
        typeof limit === "number" &&
        limit > INDEX_TAILNET_LIMITS.MAX_ROWS
      )
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `a page of another desktop's apps is at most ${INDEX_TAILNET_LIMITS.MAX_ROWS} rows for the phone`,
          false,
          { method: "index.apps.list", limit: INDEX_TAILNET_LIMITS.MAX_ROWS },
        );
      return await carry();
    });
    // The shelf's PINGS (L3), `index.changes.subscribe`'s pattern and floor.
    // A peer daemon never follows another's fold (DS-L4): it copies the table.
    api.registerSubscription("index.apps.subscribe", (ctx, params, emit) => {
      admitApps(ctx, "index.apps.subscribe", false);
      const parsed = IndexAppsSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { scope?: "local" | "mesh", since?: {epoch, revision}, minIntervalMs? }',
          false,
        );
      const pings = requireApps().changes(
        { ...parsed.data, minIntervalMs: atFloor(parsed.data.minIntervalMs, changesFloorMs) },
        emit,
      );
      return { snapshot: pings.open, dispose: pings.dispose, start: pings.start };
    });
    // The `apps` table's PEER replication door (L1), `index.catalog.subscribe`'s
    // pattern: a self peer's daemon copies the table and follows its cursor,
    // and nothing else is admitted (a window or the phone pages the fold).
    // Before this boot's first walk landed the table does not speak for the
    // library (DS-L8), so a peer is told so, retryable, and never sent an
    // empty table it would replace its copy with. Every frame declares the
    // owner's standing (index-apps.ts' `pump`).
    api.registerSubscription("index.apps.catalog.subscribe", (ctx, params, emit) => {
      if (ctx.principal.kind !== "peer-fieldd") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "index.apps.catalog.subscribe is the peer replication door; windows and the phone page index.apps.list",
          false,
          { method: "index.apps.catalog.subscribe" },
        );
      }
      const parsed = IndexAppsCatalogSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { since?: {epoch, revision}, minIntervalMs? }",
          false,
        );
      if (!indexApps.ready)
        throw new RpcCallError(
          "UNAVAILABLE",
          "this desktop's apps have not been read from its library yet",
          true,
          { service: MADE_APP_OPEN.SERVICE, state: MADE_APP_OPEN.STATE_READING },
        );
      const pump = indexApps.pump({
        since: parsed.data.since,
        // ROWS' floor is a FLOOR at this door (methods.ts declares it)
        minIntervalMs: atFloor(parsed.data.minIntervalMs, ROWS.MIN_INTERVAL_MS),
        ...(config.indexCatalog?.digestIntervalMs !== undefined
          ? { digestIntervalMs: config.indexCatalog.digestIntervalMs }
          : {}),
        emit,
      });
      return { snapshot: pump.open, dispose: () => pump.dispose(), start: () => pump.start() };
    });
    // One desktop's LIBRARY as rosetta pages it (L5): the History room's
    // `artifacts` port and the phone's Versions. `federate`: a `device` carries
    // the call to that desktop (ProductApi), which answers from its own library
    // (the only one this door reads), and the home joins the project column on
    // the way back (the forward hook below). Every entry is a PROJECTION
    // (`madeEntryOf`), so rosetta's publication path, its recovered-from path
    // and its asset's daemon-relative URL reach no caller (MA §4.2, EL2). A
    // tailnet page is at most INDEX_TAILNET_LIMITS.MAX_ROWS, and rosettad is
    // asked for no more. A PJ project narrows THIS desktop's library, by the
    // rule the fold's column reads: an entry stays only when its ROOT session's
    // cwd joins that project (`keyOf`). rosetta's own `project` filter (an
    // entry's root session's rosetta project) is sent only when it cannot drop
    // an entry that rule keeps: when every session here that joins the project
    // files under ONE rosetta project. A session rosetta files under none (its
    // unassigned bucket), or a project over several, is read unfiltered and
    // narrowed here, in rosetta's pages until the page is full or
    // MADE_APP_LIMITS.WALK_RESTARTS pages are read (L5's bound; each ask is the
    // rows still wanted, so the cursor answered is rosetta's own, at a page's
    // end, and nothing is skipped). A short page says so by its cursor.
    const madeEntrySaid = new Set<string>();
    /** An entry this build cannot answer is left out and said once per member (its name, never its value: EL7);
     * `routed`: a page another desktop answered, read at the home. */
    const sayUnreadableEntry = (
      issue: { readonly path: ReadonlyArray<PropertyKey> } | undefined,
      routed: boolean,
    ): void => {
      const member =
        issue === undefined || issue.path.length === 0 ? "?" : issue.path.map(String).join(".");
      const said = `${routed ? "routed" : "own"}\u0000${member}`;
      if (madeEntrySaid.has(said)) return;
      madeEntrySaid.add(said);
      logger.warn(
        "fieldd.index_artifacts.unreadable_entry",
        routed
          ? "Another desktop's library page holds an entry this build cannot answer; it is left out"
          : "The library holds a page this build cannot answer; it is left out",
        { member, routed },
      );
    };
    const madeAgents = createAgentCatalogReaders(config.agentCatalog ?? AGENT_CATALOG);
    /** At most ARTIFACT_LIMITS.TITLE_CHARS UTF-16 units, never half a surrogate pair (H7, as the row's). */
    const clipMadeTitle = (text: string): string => {
      if (text.length <= ARTIFACT_LIMITS.TITLE_CHARS) return text;
      const cut = text.slice(0, ARTIFACT_LIMITS.TITLE_CHARS);
      const last = cut.charCodeAt(cut.length - 1);
      return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
    };
    /** One presentation as `index.artifacts` answers it, built member by member from what the mirror
     * declares (never a spread of rosetta's entry); one this build cannot read is left out and said
     * once per member (its name, never its value: EL7). */
    const madeEntryOf = (
      entry: IndexArtifactEntryRow,
      device: string,
      projectKey: string | undefined,
    ): IndexArtifactEntry | undefined => {
      const at = entry.publication;
      const kind = AgentKind.safeParse(entry.agent).success ? entry.agent : undefined;
      const provider = kind === undefined ? undefined : madeAgents.idForKind(kind);
      const asset = entry.asset ?? undefined;
      const parsed = IndexArtifactEntry.safeParse({
        device,
        presentationId: at.id,
        appId: at.artifact_id,
        sessionId: at.session_id,
        timelineId: at.timeline_id,
        title: clipMadeTitle(at.title.trim() === "" ? at.filename : at.title),
        filename: at.filename,
        ...(typeof at.url === "string" ? { hostedUrl: at.url } : {}),
        ...(typeof at.native_id === "string" && at.native_id !== ""
          ? { nativeId: at.native_id }
          : {}),
        ...(typeof at.version === "string" && at.version !== "" ? { version: at.version } : {}),
        ...(typeof at.description === "string" && at.description !== ""
          ? { description: at.description }
          : {}),
        ...(typeof at.dropped_files === "number" ? { droppedFiles: at.dropped_files } : {}),
        ...(typeof at.published_at === "number" ? { publishedAt: at.published_at } : {}),
        ...(typeof entry.captured_at === "number" ? { capturedAt: entry.captured_at } : {}),
        availability: entry.availability,
        recovered: typeof entry.recovered_from === "string" && entry.recovered_from !== "",
        ...(asset !== undefined
          ? { mediaType: asset.media_type, byteLen: asset.byte_len, digest: asset.digest }
          : {}),
        ...(kind !== undefined ? { kind } : {}),
        ...(provider !== undefined ? { provider } : {}),
        ...(typeof entry.session_title === "string" ? { sessionTitle: entry.session_title } : {}),
        ...(typeof entry.project_id === "string" && entry.project_id !== ""
          ? { projectId: entry.project_id }
          : {}),
        ...(typeof entry.project_name === "string" ? { projectName: entry.project_name } : {}),
        ...(projectKey !== undefined ? { projectKey } : {}),
        versions: entry.presentations,
      });
      if (parsed.success) return parsed.data;
      sayUnreadableEntry(parsed.error.issues[0], false);
      return undefined;
    };
    /** The rosetta project the library door may filter by for `key`, or why it may not: `none` when no session here
     * joins the project (this desktop's library holds none of its apps), `unfiltered` when a session that joins it
     * files under no rosetta project or under another one than the rest (rosetta's filter would drop its apps). */
    const libraryFilterOf = (key: string): { project: string } | "none" | "unfiltered" => {
      const self = devices.currentDeviceId();
      const keyOfCwd = new Map<string, string | undefined>();
      const filed = new Set<string | undefined>();
      for (const session of indexCatalog.sessions.rows()) {
        const cwd = session.cwd ?? "";
        if (!keyOfCwd.has(cwd)) keyOfCwd.set(cwd, projectDoors.keyOf(self, cwd));
        if (keyOfCwd.get(cwd) === key) filed.add(session.projectId);
      }
      const [only] = filed;
      if (filed.size === 0) return "none";
      return filed.size === 1 && only !== undefined ? { project: only } : "unfiltered";
    };
    api.register("index.artifacts", async (ctx, params): Promise<IndexArtifactsResult> => {
      admitApps(ctx, "index.artifacts", true);
      const parsed = IndexArtifactsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { device?, q?, kind?, projectKey?, appId?, cursor?, limit? (1..100) }",
          false,
        );
      const ask = parsed.data;
      // PJ-4 — the project column is joined, and a project narrows, only for a
      // caller the projects answer (never a peer daemon, DS-L4): one naming a
      // project is refused with that word, never answered a blank
      const joins = readsProjects(ctx);
      if (ask.projectKey !== undefined && !joins)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          ctx.principal.kind === "peer-fieldd"
            ? "a project narrows only the library of the desktop a window or the phone asks; a peer daemon groups its own (DS-L4)"
            : "the projects do not answer this caller, so no project narrows its library",
          false,
          { principal: ctx.principal.kind },
        );
      const self = devices.currentDeviceId();
      const limit =
        tailnetRowLimit(ctx.principal, ask.limit, INDEX_MESH.PAGE_DEFAULT_LIMIT) ??
        INDEX_MESH.PAGE_DEFAULT_LIMIT;
      // a moved key reads the project it moved into, and one no project holds
      // is NOT_FOUND (before this boot's first grouping, UNAVAILABLE), as every
      // project read answers it
      const key =
        ask.projectKey === undefined ? undefined : projectDoors.figuresPlan(ask.projectKey).key;
      const filter = key === undefined ? undefined : libraryFilterOf(key);
      if (filter === "none")
        return { entries: [], canonicalReady: indexApps.libraryReady === true };
      const entries: IndexArtifactEntry[] = [];
      let cursor = ask.cursor;
      let canonicalReady = false;
      for (let pages = 1; ; pages += 1) {
        const page = await index.artifacts({
          ...(ask.q !== undefined ? { q: ask.q } : {}),
          ...(ask.kind !== undefined ? { agent: ask.kind } : {}),
          ...(typeof filter === "object" ? { project: filter.project } : {}),
          ...(ask.appId !== undefined ? { artifactId: ask.appId } : {}),
          ...(cursor !== undefined ? { cursor } : {}),
          limit: limit - entries.length,
        });
        canonicalReady = page.canonical_ready;
        for (const entry of page.entries) {
          const sessionId = entry.publication.session_id;
          const root = indexCatalog.threads.get(sessionId)?.rootSessionId ?? sessionId;
          const projectKey = joins
            ? projectDoors.keyOf(self, indexCatalog.sessions.get(root)?.cwd)
            : undefined;
          if (key !== undefined && projectKey !== key) continue;
          const made = madeEntryOf(entry, self, projectKey);
          if (made !== undefined) entries.push(made);
        }
        const next = page.next_cursor;
        cursor = typeof next === "string" && next !== "" ? next : undefined;
        // only a narrowed page reads on: an unnarrowed one is rosetta's page as it came
        if (
          key === undefined ||
          cursor === undefined ||
          entries.length >= limit ||
          pages >= MADE_APP_LIMITS.WALK_RESTARTS
        )
          break;
      }
      return {
        entries,
        ...(cursor !== undefined ? { nextCursor: cursor } : {}),
        canonicalReady,
      };
    });
    // A routed library page. The home holds the caller to the door's gate
    // (its desktop sees only this daemon), and a project narrows only the
    // library of the desktop it is asked of: the answering desktop cannot read
    // this desktop's grouping (DS-L4) and a hook never edits what it carries,
    // so a routed `projectKey` is refused here before anything is carried; the
    // page instead carries this desktop's join on each entry. The page comes
    // back with no project column (its desktop answered a peer daemon), and
    // the home joins it from the peer's replicated sessions, as the fold's
    // column is joined, trusting no key the page carried. Each entry is read
    // as this build reads one, and one it cannot read is left out, never
    // handed on unread; a page it cannot read at all is UNAVAILABLE
    // `malformed`, as the index says of its own. An entry from a delegated
    // session (a peer's threads never replicate) goes without a key.
    api.wrapForward("index.artifacts", async (ctx, device, params, carry) => {
      admitApps(ctx, "index.artifacts", false);
      if ((params as { projectKey?: unknown } | null | undefined)?.projectKey !== undefined)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "a project narrows only the library of the desktop it is asked of: ask another desktop's without one, and each entry carries the project this desktop joins",
          false,
          { method: "index.artifacts" },
        );
      const carried = (await carry()) as { entries?: unknown } | null | undefined;
      const shell = IndexArtifactsResult.safeParse({ ...(carried ?? {}), entries: [] });
      if (!shell.success || !Array.isArray(carried?.entries))
        throw new RpcCallError(
          "UNAVAILABLE",
          "another desktop answered a library page this build cannot read",
          true,
          { service: "index", state: "malformed" },
        );
      const entries: IndexArtifactEntry[] = [];
      for (const raw of carried.entries) {
        const read = IndexArtifactEntry.safeParse(raw);
        if (!read.success) {
          sayUnreadableEntry(read.error.issues[0], true);
          continue;
        }
        const { projectKey: _untrusted, ...entry } = read.data;
        const projectKey = appProjectOf(device, entry.sessionId)?.projectKey;
        entries.push(projectKey !== undefined ? { ...entry, projectKey } : entry);
      }
      return { ...shell.data, entries } satisfies IndexArtifactsResult;
    });
    api.register("index.enroll", async (ctx, params) => {
      const parsed = IndexEnrollParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { kinds: string[] }", false);
      const kinds = [...new Set(parsed.data.kinds)].sort();
      return await audit.required(
        ctx,
        {
          action: "index.enroll",
          target: { kind: "index", id: "enrollment" },
          attrs: { kinds, kindCount: kinds.length },
        },
        () => index.enroll(kinds),
        (result) => ({ attrs: { changed: result.changed, phase: result.status.phase } }),
      );
    });
    api.register("index.retire", async (ctx, params) => {
      const parsed = IndexRetireParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { runtimeId }", false);
      return await audit.required(
        ctx,
        {
          action: "index.retire",
          target: { kind: "index-runtime", id: parsed.data.runtimeId },
        },
        () => index.retire(parsed.data.runtimeId),
        (result) => ({ attrs: { changed: result.changed, phase: result.status.phase } }),
      );
    });
    // HD-1 — everything History read on this Mac goes. HR-V4 (vh-6, 2026-11-28; S16 item 3 as amended): "clear all"
    // over the record of stores (`HistoryBulks.clearAll`): every bulk but the sparks', the split's remnant, every store
    // rosetta lists retired that no bulk names, and every bring-in ends. A desktop window's act alone, audited as the
    // consent acts beside it are: it withdraws consent too. The retired folder mover is never called.
    api.register("index.clear", async (ctx, params) => {
      admitHistoryWindow(ctx, "index.clear");
      const parsed = IndexClearParams.safeParse(params ?? {});
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return await audit.required(
        ctx,
        { action: "index.clear", target: { kind: "index", id: "data" } },
        async () => {
          const cleared = await historyBulks.clearAll(parsed.data.clearToken);
          return { status: await index.status(), cleared };
        },
        (result) => ({
          attrs: {
            phase: result.status.phase,
            sessions: result.cleared.sessions,
            ...(result.cleared.bytes !== null ? { bytes: result.cleared.bytes } : {}),
          },
        }),
      );
    });
    // HR-V3, HR-V4 (vh-6, 2026-11-28; S16 items 1, 2, 7, 8) — History's bulks: the read Settings → History draws from
    // and the clear of ONE bulk; Settings → Sparks' read and the Sparks bulk's one clear. `index.manage`, local; each a
    // desktop window's alone (`admitHistoryWindow`: a plugin, an agent's MCP session, a phone, a guest and a peer
    // are refused whatever scope they hold, EL7). Every clear is audited; the reads change nothing.
    api.register("index.bulks", async (ctx, params) => {
      admitHistoryWindow(ctx, "index.bulks");
      if (!IndexBulksParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return await historyBulks.list(config.storage?.space);
    });
    api.register("index.bulks.clear", async (ctx, params) => {
      admitHistoryWindow(ctx, "index.bulks.clear");
      const parsed = IndexBulksClearParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { bulk }", false);
      const { bulk } = parsed.data;
      return await audit.required(
        ctx,
        { action: "index.bulks.clear", target: { kind: "index-bulk", id: bulk } },
        async () => {
          const cleared = await historyBulks.clear(bulk, parsed.data.clearToken);
          return { cleared, status: await index.status() };
        },
        (result) => ({
          attrs: {
            sessions: result.cleared.sessions,
            ...(result.cleared.bytes !== null ? { bytes: result.cleared.bytes } : {}),
          },
        }),
      );
    });
    api.register("compose.sparks.history", async (ctx, params) => {
      admitHistoryWindow(ctx, "compose.sparks.history");
      if (!ComposeSparksHistoryParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return await historyBulks.sparks();
    });
    api.register("compose.sparks.history.clear", async (ctx, params) => {
      admitHistoryWindow(ctx, "compose.sparks.history.clear");
      const parsed = ComposeSparksHistoryClearParams.safeParse(params ?? {});
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return await audit.required(
        ctx,
        { action: "compose.sparks.history.clear", target: { kind: "index-bulk", id: "sparks" } },
        () => sparkHistory.clear(parsed.data.clearToken),
        (result) => ({
          attrs: {
            conversations: result.cleared.conversations,
            sparks: result.sparks,
            stopped: result.stopped,
          },
        }),
      );
    });
    // AR-2 — the agent runtime doors (thinking-ar-data-topology.md §4;
    // agent-runtime.ts). Personas ride agent.spawn (a persona is what one
    // spawns as); distribution rides the local-only agents.manage. Every
    // mutation is audited; the persona path enrolls through the index service
    // and a persona's root never leaves fieldd.
    api.register("agents.profiles.list", async (_ctx, params) => {
      const parsed = AgentsProfilesListParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider? }", false);
      return await agents.profiles.personas(parsed.data.provider);
    });
    api.register("agents.profiles.create", async (ctx, params) => {
      const parsed = AgentsProfilesCreateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, provider }", false);
      return await audit.required(
        ctx,
        {
          // the id is minted inside the effect; the outcome record names it
          action: "agents.profiles.create",
          target: { kind: "agent-persona", id: "pending" },
          attrs: { provider: parsed.data.provider, set: parsed.data.set },
        },
        () => agents.profiles.createPersona(parsed.data),
        (result) => ({
          outcome: "succeeded",
          attrs: {
            profileId: result.persona.profileId,
            indexed: result.persona.runtimeId !== undefined,
          },
        }),
      );
    });
    api.register("agents.profiles.delete", async (ctx, params) => {
      const parsed = AgentsProfilesDeleteParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { profileId }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.profiles.delete",
          target: { kind: "agent-persona", id: parsed.data.profileId },
        },
        // AR-D25 — sign out: retired now, finished when its sessions end
        () => agents.profiles.signOut(parsed.data.profileId),
        (result) => ({
          attrs: {
            deleted: result.deleted,
            ...(result.waiting !== undefined ? { waiting: result.waiting } : {}),
          },
        }),
      );
    });
    api.register("agents.profiles.verify", async (ctx, params) => {
      const parsed = AgentsProfilesVerifyParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { profileId }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.profiles.verify",
          target: { kind: "agent-persona", id: parsed.data.profileId },
        },
        () => agents.profiles.verifyPersona(parsed.data.profileId),
        (result) => ({
          attrs: {
            ...(result.persona.identity !== undefined
              ? { loggedIn: result.persona.identity.loggedIn }
              : {}),
            ...(result.failure !== undefined ? { failure: result.failure.status } : {}),
          },
        }),
      );
    });
    // AR-S2 — Agent Profiles (agent-profiles.ts): puppeteer's profile sets,
    // each one folder under this user. The list and its subscription are
    // reads; create, update and delete are audited; Show in Finder changes
    // nothing. A delete stops the profile's sessions first.
    api.register("agents.profileSets.list", async (ctx, params) => {
      const parsed = AgentsProfileSetsListParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { refresh? }", false);
      // a refresh is an ask: every sign-in is read again, and the frames that
      // follow carry them (the answer says `reading`). DV-2 (2026-12-01): only
      // this desktop's own windows and its own phone ask it, as the usage door
      // reads (UM-D33); a peer daemon, now let in to read (`federate`), is
      // answered what is held and reads nothing again
      if (parsed.data.refresh === true && (ownWindow(ctx) || isSelfTailnetPrincipal(ctx.principal)))
        void agents.profiles.readIdentities();
      return await agents.profiles.sets();
    });
    api.registerSubscription("agents.profileSets.subscribe", async (_ctx, _params, emit) => {
      // The snapshot first: a frame emitted before the reply names a
      // subscription the client does not know yet, and would be dropped; and a
      // read that throws leaves no subscriber behind. What changed while it was
      // read arrives as the next frame.
      // SP-1 — the frames are PUSHED whole (the sets' own 16 ms publisher), so
      // the newest one stands and the stream floor coalesces them
      // (`wholeValueDoor`); a frame equal to what this reader holds is not sent.
      let latest = await agents.profiles.sets();
      const door = wholeValueDoor(
        {
          read: () => latest,
          onChange: (listener) =>
            agents.profiles.subscribe((frame) => {
              latest = frame;
              listener();
            }),
        },
        emit,
        { onError: streamFrameFailed("agents.profileSets.subscribe") },
      );
      agents.profiles.publish();
      return door;
    });
    api.register("agents.profileSets.create", async (ctx, params) => {
      const parsed = AgentsProfileSetsCreateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { label, glyph?, default? }",
          false,
        );
      return await audit.required(
        ctx,
        {
          // the id is made from the name inside the effect; the outcome names it
          action: "agents.profile_sets.create",
          target: { kind: "agent-profile", id: "pending" },
          attrs: { ...(parsed.data.default === true ? { default: true } : {}) },
        },
        () => agents.profiles.createSet(parsed.data),
        (result) => ({ outcome: "succeeded", attrs: { set: result.set.id } }),
      );
    });
    api.register("agents.profileSets.update", async (ctx, params) => {
      const parsed = AgentsProfileSetsUpdateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { set, label?, glyph?, default?: true }",
          false,
        );
      return await audit.required(
        ctx,
        {
          action: "agents.profile_sets.update",
          target: { kind: "agent-profile", id: parsed.data.set },
          attrs: {
            ...(parsed.data.label !== undefined ? { renamed: true } : {}),
            ...(parsed.data.glyph !== undefined ? { glyph: parsed.data.glyph } : {}),
            ...(parsed.data.default === true ? { default: true } : {}),
          },
        },
        () => agents.profiles.updateSet(parsed.data),
      );
    });
    api.register("agents.profileSets.delete", async (ctx, params) => {
      const parsed = AgentsProfileSetsDeleteParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, history? }", false);
      // HR-V4 (vh-6, 2026-11-28; S16 item 5) — `history: "clear"` clears the profile's bulk with it, a desktop
      // window's act alone (EL7); absent is `keep`, as a window before HR-V4 asks
      const history = parsed.data.history ?? "keep";
      if (history === "clear") admitHistoryWindow(ctx, "agents.profileSets.delete");
      return await audit.required(
        ctx,
        {
          action: "agents.profile_sets.delete",
          target: { kind: "agent-profile", id: parsed.data.set },
          attrs: { history },
        },
        () => agents.profiles.deleteSet(parsed.data.set, history),
        (result) => ({
          attrs: {
            deleted: result.deleted,
            stopped: result.stopped,
            ...(result.history !== undefined ? { historyState: result.history.state } : {}),
          },
        }),
      );
    });
    api.register("agents.profileSets.discard", async (ctx, params) => {
      const parsed = AgentsProfileSetsDiscardParams.safeParse(params);
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected { set }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.profile_sets.discard",
          target: { kind: "agent-profile", id: parsed.data.set },
        },
        () => agents.profiles.discardSet(parsed.data.set),
        (result) => ({ attrs: { discarded: result.discarded, stopped: result.stopped } }),
      );
    });
    api.register("agents.profileSets.reveal", async (_ctx, params) => {
      const parsed = AgentsProfileSetsRevealParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, provider? }", false);
      return await agents.profiles.reveal(parsed.data);
    });
    // AR-S4b — Extensions (agent-extensions.ts): one Agent Profile's lens,
    // what each of its agents holds, read from the agents' own stores. Reads
    // only; a read runs when asked (`refresh`, or the first time) and its
    // frame reaches the profile's subscribers.
    api.register("agents.extensions.list", async (_ctx, params) => {
      const parsed = AgentsExtensionsListParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, refresh? }", false);
      return await agents.extensions.list(parsed.data.set, parsed.data.refresh === true);
    });
    api.registerSubscription("agents.extensions.subscribe", async (_ctx, params, emit) => {
      const parsed = AgentsExtensionsSubscribeParams.safeParse(params);
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected { set }", false);
      // The last read, or the profile's agents while the first runs; the
      // finished read follows as a frame.
      return await agents.extensions.subscribe(parsed.data.set, (frame) => emit(frame));
    });
    // AR-S4c — an act (RFC 006 C2): the agent's own command or protocol
    // changes one thing it holds, so it is audited like an update; its output
    // rides the profile's frames and the answer is the receipt puppeteer
    // read back, never the output.
    api.register("agents.extensions.act", async (ctx, params) => {
      const parsed = AgentsExtensionsActParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { set, provider, kind, id, act }",
          false,
        );
      // AR-S4e2 — a source a person typed (a folder, an address) is not recorded
      const item = parsed.data.source !== undefined ? "source" : parsed.data.id;
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.act",
          target: {
            kind: "agent-extension",
            id: `${parsed.data.provider}:${parsed.data.kind}:${item}`.slice(0, 256),
          },
          attrs: { set: parsed.data.set, act: parsed.data.act },
        },
        () => agents.extensions.act(parsed.data),
        (result) => ({
          attrs: {
            status: result.receipt.status,
            ...(result.receipt.exitCode !== undefined ? { exitCode: result.receipt.exitCode } : {}),
          },
        }),
      );
    });
    // AR-S4c — a remote server's sign-in: the agent's own login in a pane on
    // the page, as a persona's is (`agents.profiles.login`), so it is audited
    // like one; the receipt follows on the subscription when the pane ends.
    api.register("agents.extensions.signIn", async (ctx, params) => {
      const parsed = AgentsExtensionsSignInParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, provider, id }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.sign_in",
          target: {
            kind: "agent-extension",
            id: `${parsed.data.provider}:mcp-server:${parsed.data.id}`.slice(0, 256),
          },
          attrs: { set: parsed.data.set },
        },
        () => agents.extensions.signIn(parsed.data, ctx.principal),
        (result) => ({ outcome: "succeeded", attrs: { sessionId: result.terminal.sessionId } }),
      );
    });
    // AR-S4d — Add server: the definition kept once for the profile and each
    // value it reads (the keychain), then each agent's own add in turn. Audited
    // like an act; the ledger names the values it kept by count, never by value.
    api.register("agents.extensions.add", async (ctx, params) => {
      const parsed = AgentsExtensionsAddParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { set, name, definition, values?, agents }",
          false,
        );
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.add",
          target: {
            kind: "agent-extension",
            id: `${parsed.data.set}:mcp-server:${parsed.data.name}`.slice(0, 256),
          },
          attrs: {
            set: parsed.data.set,
            agents: parsed.data.agents.join(",").slice(0, 256),
            values: Object.keys(parsed.data.values ?? {}).length,
          },
        },
        () => agents.extensions.add(parsed.data),
        (result) => ({
          attrs: {
            changed: result.receipts.filter((entry) => entry.receipt.status === "changed").length,
          },
        }),
      );
    });
    // AR-S4d — what an Add would run on each agent, before anything is kept: a read
    api.register("agents.extensions.plan", async (_ctx, params) => {
      const parsed = AgentsExtensionsPlanParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, name, definition }", false);
      return await agents.extensions.plan(parsed.data);
    });
    // AR-S4d2 — Add skill: a folder copied into the profile's skills folder, then
    // each agent given a link to it (audited; the folder a person named is not recorded)
    api.register("agents.extensions.addSkill", async (ctx, params) => {
      const parsed = AgentsExtensionsAddSkillParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, from, agents }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.add_skill",
          target: { kind: "agent-extension", id: `${parsed.data.set}:skill`.slice(0, 256) },
          attrs: {
            set: parsed.data.set,
            agents: parsed.data.agents.join(",").slice(0, 256),
          },
        },
        () => agents.extensions.addSkill(parsed.data),
        (result) => ({
          attrs: {
            skill: result.name.slice(0, 128),
            changed: result.receipts.filter((entry) => entry.receipt.status === "changed").length,
          },
        }),
      );
    });
    // AR-S4d2 — the folder read and each agent's line, before anything is copied: a read
    api.register("agents.extensions.planSkill", async (_ctx, params) => {
      const parsed = AgentsExtensionsPlanSkillParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, from }", false);
      return await agents.extensions.planSkill(parsed.data);
    });
    // AR-S4e2 — what one agent could install, from the catalogs it already fetched: a read
    api.register("agents.extensions.catalog", async (_ctx, params) => {
      const parsed = AgentsExtensionsCatalogParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, provider }", false);
      return await agents.extensions.catalog(parsed.data);
    });
    // AR-S4e2 — "Check for updates": the agent's own fetch of each catalog, audited like an act
    api.register("agents.extensions.check", async (ctx, params) => {
      const parsed = AgentsExtensionsCheckParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { set, provider }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.check",
          target: {
            kind: "agent-extension",
            id: `${parsed.data.provider}:marketplace:catalogs`.slice(0, 256),
          },
          attrs: { set: parsed.data.set },
        },
        () => agents.extensions.check(parsed.data),
        (result) => ({ attrs: { status: result.receipt.status, updates: result.updates } }),
      );
    });
    // AR-S4e2 — what a typed source would run, before anything runs: a read
    api.register("agents.extensions.planSource", async (_ctx, params) => {
      const parsed = AgentsExtensionsPlanSourceParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { set, provider, kind, source }",
          false,
        );
      return await agents.extensions.planSource(parsed.data);
    });
    // AR-S4e2 — an act the person answers in a pane (an install that asks first),
    // as a sign-in is: it takes `agent.spawn`, audited; a typed source is not recorded
    api.register("agents.extensions.terminal", async (ctx, params) => {
      const parsed = AgentsExtensionsTerminalParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { set, provider, kind, id, act }",
          false,
        );
      const item = parsed.data.source !== undefined ? "source" : parsed.data.id;
      return await audit.required(
        ctx,
        {
          action: "agents.extensions.terminal",
          target: {
            kind: "agent-extension",
            id: `${parsed.data.provider}:${parsed.data.kind}:${item}`.slice(0, 256),
          },
          attrs: { set: parsed.data.set, act: parsed.data.act },
        },
        () => agents.extensions.terminal(parsed.data, ctx.principal),
        (result) => ({ outcome: "succeeded", attrs: { sessionId: result.terminal.sessionId } }),
      );
    });
    api.register("agents.installs", async (_ctx, params) => {
      const parsed = AgentsInstallsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider?, refresh? }", false);
      return await agents.distribution.installs(parsed.data.provider, {
        refresh: parsed.data.refresh === true,
      });
    });
    api.register("agents.releases", async (_ctx, params) => {
      const parsed = AgentsReleasesParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { provider?, network?, cached? }",
          false,
        );
      return await agents.distribution.releases(parsed.data);
    });
    api.register("agents.update", async (ctx, params) => {
      const parsed = AgentsUpdateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.update",
          target: { kind: "agent-provider", id: parsed.data.provider },
        },
        async () => {
          try {
            return await agents.distribution.update(parsed.data.provider);
          } finally {
            // AR-7b — an update can move, replace or remove the executable a
            // launcher names (the install inventory publishes no change of
            // its own): the launchers are written again, whatever the receipt
            refreshGateway();
          }
        },
        (result) => ({
          attrs: {
            status: result.receipt.status,
            ...(result.receipt.exitCode !== undefined ? { exitCode: result.receipt.exitCode } : {}),
          },
        }),
      );
    });
    api.register("agents.setActive", async (ctx, params) => {
      const parsed = AgentsSetActiveParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider, executable }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.set_active",
          target: { kind: "agent-provider", id: parsed.data.provider },
          attrs: { executable: parsed.data.executable },
        },
        async () => {
          try {
            return await agents.distribution.setActive(parsed.data);
          } finally {
            refreshGateway(); // AR-7b — it read the device again
          }
        },
        (result) => ({ attrs: { changed: result.changed } }),
      );
    });
    // The Agents settings section: an update's own output while it runs
    // (whole snapshots at the tick — display text, the receipt is the
    // outcome), and Show in Finder for a path fieldd's inventory holds. Both
    // are reads; neither is audited (a reveal changes nothing).
    api.registerSubscription("agents.operations.subscribe", (_ctx, _params, emit) => {
      const dispose = agents.distribution.subscribeOperations((snapshot) => emit(snapshot));
      return { snapshot: agents.distribution.operationsSnapshot(), dispose };
    });
    api.register("agents.reveal", async (_ctx, params) => {
      const parsed = AgentsRevealParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider, executable }", false);
      return await agents.distribution.reveal(parsed.data);
    });
    // Stop ends the updater's whole process tree — a mutation, so audited;
    // the update's own call then answers its receipt, marked stopped.
    api.register("agents.update.stop", async (ctx, params) => {
      const parsed = AgentsUpdateStopParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { provider }", false);
      return await audit.required(
        ctx,
        {
          action: "agents.update.stop",
          target: { kind: "agent-provider", id: parsed.data.provider },
        },
        async () => agents.distribution.stop(parsed.data.provider),
        (result) => ({ attrs: { stopped: result.stopped } }),
      );
    });
    // AR-3 — managed sessions (agent-runtime.ts, the fold). A spawn and a
    // resume are audited like a terminal birth (attempt-before-effect; the
    // run id and the terminal id ride the outcome); the login pane like a
    // persona mutation. The reads are the fold, unaudited like terminal.list.
    //
    // Item 464 (2026-11-16) — the ONE rule for a birth's `succeeds`, at the
    // three doors that birth (`agent.spawn`, `agent.resume`, `terminal.create`):
    // the claim kept, or undefined (dropped with one line; the birth goes on as
    // without it, never an error). The grant is the CALL's, as the product door
    // resolved it for its own scope check (`grantedScopesOf`: a tailnet
    // principal's preset is no field of the principal). Kept, the birth carries
    // it (`withSuccession`) and its ledger attempt names it.
    const keptSuccession = (ctx: CallerContext, claim: string | undefined): string | undefined =>
      terminals.admitSuccession(claim, grantedScopesOf(ctx.principal));
    api.register("agent.providers", async () => await agents.providers());
    // AC-3 — the catalog (thinking-ar-agent-catalog.md §5.1): the visible rows
    // for the caller's surface; `declined` rows never leave fieldd.
    api.register("agent.catalog", (_ctx, params) => {
      const parsed = AgentCatalogParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { surface? }", false);
      return agents.visibleCatalog(parsed.data.surface);
    });
    // PJ-6 — the agent's own model picker for one Agent Profile (agent-models.ts):
    // a read, unaudited like agent.providers
    api.register("agent.models", async (_ctx, params) => {
      const parsed = AgentModelsParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { provider, profileSet?, cwd?, refresh? }",
          false,
        );
      return await agents.models(parsed.data);
    });
    api.register("agent.spawn", async (ctx, params) => {
      const parsed = AgentSpawnParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { provider, cwd? | place?, profileId?, profileSet?, title?, modelSelection? } — a place or a cwd, never both",
          false,
        );
      // PJ-6 — the ledger says a launch asked for a model and that it was
      // applied, never which: the ids are the agent's own words (AR-L1)
      const selected = parsed.data.modelSelection !== undefined;
      const succeeds = keptSuccession(ctx, parsed.data.succeeds);
      return await audit.required(
        ctx,
        {
          action: "agent.session.spawn",
          target: { kind: "agent-session", id: "pending" },
          attrs: {
            provider: parsed.data.provider,
            ...(parsed.data.cwd !== undefined ? { cwd: parsed.data.cwd } : {}),
            // PJ-7 — a launch by place is ledgered by its ref, never a path
            ...(parsed.data.place !== undefined
              ? { place: { device: parsed.data.place.device, placeId: parsed.data.place.placeId } }
              : {}),
            ...(parsed.data.profileId !== undefined ? { profileId: parsed.data.profileId } : {}),
            ...(parsed.data.profileSet !== undefined ? { profileSet: parsed.data.profileSet } : {}),
            ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
            ...(selected ? { modelSelection: true } : {}),
            ...(succeeds !== undefined ? { succeeds } : {}),
          },
        },
        () =>
          terminals.withCreation(parsed.data.creationId, () =>
            terminals.withSuccession(succeeds, () =>
              agents.spawn(parsed.data, ctx.principal, ctx.onBehalfOf),
            ),
          ),
        (result) => ({
          outcome: "succeeded",
          attrs: {
            runtimeRunId: result.session.runtimeRunId,
            sessionId: result.terminal.sessionId,
            ...(selected ? { modelSelection: "applied" } : {}),
          },
        }),
      );
    });
    api.register("agent.resume", async (ctx, params) => {
      const parsed = AgentResumeParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { runtimeRunId, cwd? } or { provider, nativeSessionId, cwd?, profileId? | profileSet?, title? }",
          false,
        );
      const resume = parsed.data;
      // QL-D10 — the native form names a conversation, not a run of ours: the
      // entry's target is pending like a spawn's, and the conversation rides
      // its attributes
      const run = isAgentResumeRun(resume);
      const target = run
        ? { kind: "agent-session", id: resume.runtimeRunId }
        : { kind: "agent-session", id: "pending" };
      const attrs = run
        ? {}
        : {
            provider: resume.provider,
            nativeSessionId: resume.nativeSessionId,
            ...(resume.profileId !== undefined ? { profileId: resume.profileId } : {}),
            ...(resume.profileSet !== undefined ? { profileSet: resume.profileSet } : {}),
          };
      const succeeds = keptSuccession(ctx, resume.succeeds);
      return await audit.required(
        ctx,
        {
          action: "agent.session.resume",
          target,
          attrs: {
            ...attrs,
            ...(resume.cwd !== undefined ? { cwd: resume.cwd } : {}),
            ...(succeeds !== undefined ? { succeeds } : {}),
          },
        },
        () =>
          terminals.withCreation(parsed.data.creationId, () =>
            terminals.withSuccession(succeeds, () =>
              agents.resume(resume, ctx.principal, ctx.onBehalfOf),
            ),
          ),
        (result) => ({
          outcome: "succeeded",
          attrs: {
            runtimeRunId: result.session.runtimeRunId,
            sessionId: result.terminal.sessionId,
            // AR-4b — a resume of a PENDING run replaced its live PTY: the
            // caller's entry says so (the daemon's own idle resume is the one
            // ledgered as the system actor)
            ...(result.session.terminal?.replaced !== undefined
              ? { how: "manual", replaced: result.session.terminal.replaced }
              : {}),
            // PJ-6 — the session's launch model applied again, or the agent's
            // own (its resume cannot take one); never which model
            ...(result.modelSelection !== undefined
              ? { modelSelection: result.modelSelection.state }
              : {}),
          },
        }),
      );
    });
    // AR-6-0 (MF-1 §10.2) — the stop verb, audited like the other two acts on a
    // run (attempt before effect; the run id on the target). The floor's own
    // answer decides the outcome: `succeeded` when it took the interrupt,
    // `denied` with its word when it would not. A refusal here is NOT an error
    // — a run that is mid-conflict with a person's typing is a state, and the
    // caller is told so rather than thrown at.
    api.register("agent.interrupt", async (ctx, params) => {
      const parsed = AgentInterruptParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { runtimeRunId }", false);
      return await audit.required(
        ctx,
        {
          action: "agent.session.interrupt",
          target: { kind: "agent-session", id: parsed.data.runtimeRunId },
          attrs: { runtimeRunId: parsed.data.runtimeRunId },
        },
        () => agents.interrupt(parsed.data),
        (result) =>
          result.accepted
            ? { outcome: "succeeded", attrs: { accepted: true } }
            : {
                outcome: "denied",
                reasonCode: "REFUSED",
                // the floor's own word, never a sentence composed here
                attrs: { accepted: false, reason: result.reason },
              },
      );
    });
    api.register("agent.pause", async (ctx, params) => {
      const parsed = AgentPauseParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { runtimeRunId }", false);
      return await audit.required(
        ctx,
        {
          action: "agent.session.interrupt",
          target: { kind: "agent-session", id: parsed.data.runtimeRunId },
          attrs: { runtimeRunId: parsed.data.runtimeRunId, mode: "pause" },
        },
        () => agents.pause(parsed.data),
        (result) =>
          result.accepted
            ? { outcome: "succeeded", attrs: { accepted: true } }
            : {
                outcome: "denied",
                reasonCode: "REFUSED",
                // the floor's own word, never a sentence composed here
                attrs: { accepted: false, reason: result.reason },
              },
      );
    });
    // PF-3 — one change to a running run's model or one of its controls. Audited as the stop is: the attempt before
    // the effect, the run on the target, and which part was asked for, never the value. A refusal is not an error:
    // an agent that is working, or one whose adapter names no switch, is a state, and the caller is told so.
    api.register("agent.switchModel", async (ctx, params) => {
      // A plugin's `agent.control` was consented in the words "Pause or stop what your agents are doing"
      // (plugin-words.ts). Changing an agent's model is not in them, so no plugin reaches this door until the
      // words a person is shown say so.
      if (ctx.principal.kind === "plugin")
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "agent.switchModel is not offered to plugins",
          false,
        );
      const parsed = AgentSwitchModelParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { runtimeRunId, change: { kind: 'model', modelId } | { kind: 'control', controlId, value } }",
          false,
        );
      return await audit.required(
        ctx,
        {
          action: "agent.session.switch_model",
          target: { kind: "agent-session", id: parsed.data.runtimeRunId },
          attrs: { runtimeRunId: parsed.data.runtimeRunId, change: parsed.data.change.kind },
        },
        () => agents.switchModel(parsed.data),
        (result) =>
          result.status === "sent"
            ? { outcome: "succeeded", attrs: { status: "sent" } }
            : {
                outcome: "denied",
                reasonCode: "REFUSED",
                // puppeteer's own word, never a sentence composed here
                attrs: { status: "rejected", reason: result.reason },
              },
      );
    });
    // 2026-12-22 — what stands in a running agent's context window, in words
    api.register("agent.context", (ctx, params) =>
      agentContext(ctx.principal, params, {
        agents,
        ...(recordOf !== undefined ? { record: recordOf } : {}),
        listed: (run) => toolPlane?.listedTo(run) ?? [],
        logger,
      }),
    );
    // item 60 — the fold's rows whole for a window, their free texts bounded for
    // a caller across the tailnet (`agentListFor`)
    api.register("agent.list", (ctx) => agentListFor(ctx.principal.kind, agents.list()));
    // DS-3 (DS-L3) — every field and desk subscription is its own revision
    // CHAIN, and its epoch says which: this boot plus the chain's ordinal. Two
    // subscriptions in one boot never share an epoch, so no reader can mistake
    // a revision of one chain for a revision of another.
    let boardChains = 0;
    const nextBoardEpoch = (): string => `${bootId}.${++boardChains}`;
    // PG-1d (F-M4's residual) — every live field and remote board of this device
    // (its desk boards until PG-2) is re-presented when the doors' gate flips:
    // ONE snapshot at the board's current revision (its reader's own unless a
    // change waiting out the floor is folded in), its rows shaped by the gate as
    // it reads now. The flip is read off the gate itself, never off one event: a
    // re-pair to the same floor reopens it at `connected` (its hello's
    // `terminal-endpoints` fires while the link is still down), and a link lost
    // with nothing held closes it with no `terminal-endpoints` at all
    // (`native-link.ts`).
    const gatedBoards = new Set<{ represent(): void }>();
    let presentedGate = native.terminalMeshPublished();
    const representOnGateFlip = (): void => {
      const gate = native.terminalMeshPublished();
      if (gate === presentedGate) return;
      presentedGate = gate;
      for (const board of gatedBoards) board.represent();
    };
    for (const event of ["terminal-endpoints", "connected", "reconnecting", "closed", "superseded"])
      native.on(event, representOnGateFlip);
    /** A board the doors' gate shapes (the field, the remote cut), stamped with
     * its chain and held in `gatedBoards` while it lives. */
    const gated = (
      board: { snapshot: LocalBoardSnapshot; represent(): void; dispose(): void },
      epoch: string,
    ): LocalBoard => {
      gatedBoards.add(board);
      return {
        snapshot: { ...board.snapshot, epoch },
        dispose: () => {
          gatedBoards.delete(board);
          board.dispose();
        },
      };
    };
    /** One board of THIS device at a projection and a floor: a snapshot on its
     * own chain, then its frames through `emit`: its deltas, and (PG-1d) a
     * snapshot when it is re-presented or repaired. */
    const openLocalBoard = (
      projection: BoardProjection,
      minIntervalMs: number,
      emit: (frame: BoardDelta | LocalBoardSnapshot, kind?: "delta" | "snapshot") => void,
      heartbeatMs?: number,
    ): LocalBoard => {
      const epoch = nextBoardEpoch();
      // MV-3a (MV-D18) — the `model` board: this desktop's own windows' cut of
      // the backend's model (`agent-model-board.ts`), at the fold's tick, urgent
      // changes ahead of it (L12). The backend is built once the roster exists;
      // a window that asks before that is told to ask again.
      if (projection === "model") {
        const service = monitor;
        if (service === null)
          throw new RpcCallError("UNAVAILABLE", "the monitor backend is not ready yet", true, {
            service: "agent-monitor",
            state: "starting",
          });
        const board = createModelSubscription({
          fold: boardFold,
          monitor: service,
          emit,
          epoch,
          minIntervalMs,
          ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
          onError: (error) =>
            logger.warn("fieldd.agents.model_frame_failed", "A model subscriber's frame failed", {
              error: error instanceof Error ? error.message : String(error),
            }),
        });
        return { snapshot: { ...board.snapshot, epoch }, dispose: board.dispose };
      }
      // PG-2 (PG-L1) — the `remote` board: the backend's model cut for every
      // other screen (`agent-model-board.ts`), at the caller's floor
      // (`boardFloor`: a peer window's, or the phone's 1 s), urgent changes at
      // the remote edge. Its rows carry the model's attach promise, a bare
      // terminal's join included, so the doors' gate shapes every frame.
      if (projection === "remote") {
        const service = monitor;
        if (service === null)
          throw new RpcCallError("UNAVAILABLE", "the monitor backend is not ready yet", true, {
            service: "agent-monitor",
            state: "starting",
          });
        const board = createRemoteSubscription({
          fold: boardFold,
          monitor: service,
          emit,
          epoch,
          minIntervalMs,
          ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
          terminalPublished: () => native.terminalMeshPublished(),
          onError: (error) =>
            logger.warn("fieldd.agents.remote_frame_failed", "A remote subscriber's frame failed", {
              error: error instanceof Error ? error.message : String(error),
            }),
        });
        return gated(board, epoch);
      }
      const board = createFieldSubscription({
        list: () => boardFold.list(),
        subscribe: (fn) => boardFold.subscribe(fn),
        emit,
        epoch,
        project: projectFieldRow,
        minIntervalMs,
        ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
        // TM-2 (F-M4) — the gate on every attach promise a row makes: the
        // `terminal` join (and on the remote cut the model's
        // `monitorRow.attachable`/`.writable`, PG-1a). The store publisher it
        // once matched retired at DS-D14; a promise of a tap the owner refuses
        // is the false positive MF-1l exists to prevent.
        terminalPublished: () => native.terminalMeshPublished(),
        onError: (error) =>
          logger.warn("fieldd.agents.field_frame_failed", "A field subscriber's frame failed", {
            error: error instanceof Error ? error.message : String(error),
          }),
      });
      return gated(board, epoch);
    };
    /** DS-3 — the mesh board; built once PeerLink and the federated manager
     * exist (below). Null only in the window before that. */
    let meshBoard: MeshBoard | null = null;
    /** MV-3a (L5, M20) — the screens, one per product connection that holds a
     * board showing the model; PG-3b (PG-D6 (a)) — a `remote` board is one too,
     * a `{remote, mesh}` board makes its connection a READER whose reports this
     * desktop carries to the rows' owners, and a peer's carried report is a
     * screen of its own here, keyed by `onBehalfOf` under that peer's
     * connection (DS-L7 as amended 2026-11-01). Q05: forgetting a screen keeps
     * the unread marks. Q06: only this desktop's own window acknowledges
     * (`ownWindow`); a phone, a plugin and a carried screen acknowledge nothing.
     * The rules are `agent-screens.ts`'s. */
    const screens = createAgentScreens({
      monitor: () => monitor,
      acknowledges: ownWindow,
      carry: (ctx, device, params) => api.forwardFor(ctx, device, "agent.reportShown", params),
      logger: logger.child({ component: "agent.screens" }),
    });
    agentScreensRef = screens;
    // MF-1 (§5, §10.2) — one door, four projections. Absent params or
    // `projection: "full"` is the subscription the desktop has always had,
    // unchanged: whole `AgentListResult` frames at the fold's own 16 ms tick,
    // which the renderer reads as whole `rows` arrays. `projection: "field"`
    // answers the content-free board — a snapshot, then deltas at this
    // subscriber's own trailing-edge floor — which is what an older phone on the
    // tailnet reads. MV-3a: `projection: "model"` is this desktop's windows'
    // board. PG-2: `projection: "remote"` is the model's cut for every other
    // screen (a peer's windows at 100 ms, the phone at 1 s with a 250 ms urgent
    // edge; it replaced DS-3's `desk`), and `scope: "mesh"` answers every self
    // desktop's board through this one door (`mesh-board.ts`, DS-D4).
    api.registerSubscription("agent.subscribe", (ctx, params, emit) => {
      const parsed = AgentSubscribeParams.safeParse(params ?? {});
      if (!parsed.success) throw malformedBoardAsk();
      // S2 (the landing review, 2026-10-01) — who may ask which board lives in
      // ONE function, because the subscription forwarder below asks it too, of
      // the caller a routed ask is for (`agent-field.ts` `refuseBoardAsk`): the
      // full fold stays on its device, the desk is for desktops (SP-L4), the
      // mesh is this desktop's clients' (DS-L4), and an unhonourable cadence
      // option is refused (MF-1h).
      const refusal = refuseBoardAsk(ctx.principal.kind, parsed.data);
      if (refusal !== null) throw refusal;
      const { heartbeatMs } = parsed.data;
      const projection = parsed.data.projection ?? "full";
      const scope = parsed.data.scope ?? "local";
      if (projection === "full") {
        const dispose = agents.subscribe((rows) => emit(rows));
        return { snapshot: agents.list(), dispose };
      }
      // design-06 §8: "the board's cadence floors" — a caller may ask SLOWER,
      // never faster, on any board. The field's was a default and not a floor
      // until 2026-10-01 (the landing review): a 16 ms ask was honoured, and
      // every distinct ask stood up its own mesh hub. MV-3a (L12) — the model
      // board's floor is the fold's own tick. PG-2 (PG-D8) — the remote board's
      // is the caller's kind's: the phone's 1 s, every other screen's 100 ms.
      const floor = boardFloor(ctx.principal.kind, parsed.data);
      // MV-3a (L5, M20) — a window's model board IS its screen: what it reports
      // shown clears unread marks, and the screen is forgotten with the board.
      // PG-3b — a remote board is a screen as well, and `{remote, mesh}` a reader.
      const screen = screens.openBoard(ctx, { projection, scope });
      try {
        if (scope === "mesh") {
          if (meshBoard === null)
            throw new RpcCallError("UNAVAILABLE", "the mesh board is not ready yet", true, {
              service: "mesh-board",
              state: "starting",
            });
          // `.snapshot` carries the whole mesh (the open, the client's own
          // replay after a reconnect, and the door's resync of a phone behind
          // its cap, PG-1c); `.delta` carries every per-device frame — a
          // device's delta, a device's reset, a device's state. PG-9 — the
          // open answers each device by the reader's cursor where it named one
          // (`since`, the mesh's alone: `refuseBoardAsk` refuses it elsewhere).
          const install = meshBoard.subscribe(projection, floor, emit, parsed.data.since);
          return {
            ...install,
            dispose: () => {
              install.dispose();
              screen?.();
            },
          };
        }
        // `.delta` carries the board's deltas; `.snapshot` (PG-1d) its
        // re-present on a gate flip (or a repair), at its current revision
        const board = openLocalBoard(
          projection,
          floor,
          (frame, kind) => emit(frame, kind),
          heartbeatMs,
        );
        return {
          snapshot: board.snapshot,
          dispose: () => {
            board.dispose();
            screen?.();
          },
        };
      } catch (error) {
        screen?.();
        throw error;
      }
    });
    // MV-3a (L5) — `agent.reportShown {ids}`: which rows the window shows in
    // its active pane, by model id, forwarded to the backend for its unread
    // marks. The screen is the connection's board — refused without one.
    // PG-3b — routed by `device`: the home carries it only for a reader of its
    // mesh board, in order per owner (the hook runs after the door's gates and
    // before the carry); the owner serves a carried one as that reader's screen.
    api.register("agent.reportShown", (ctx, params) => screens.report(ctx, params));
    api.wrapForward("agent.reportShown", (ctx, device, params, carry) =>
      screens.forward(ctx, device, params, carry),
    );
    // LR (2026-10-15) — what this desktop's last run left, and the answer that
    // lets it go. This desktop's windows' alone, as the `model` board it
    // pictures is: a peer and a phone are refused as that board refuses them.
    const refuseLastRun = (kind: string): void => {
      if (kind === "peer-fieldd" || kind === "tailnet")
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "what the last run left is this desktop's windows'",
          false,
          { service: "agent-last-run" },
        );
    };
    api.register("agent.lastRun", (ctx) => {
      refuseLastRun(ctx.principal.kind);
      if (swarm !== null) return { state: "none" } satisfies AgentLastRunResult; // PG-9 S4c: no picture
      if (lastRun === null)
        throw new RpcCallError("UNAVAILABLE", "the agent monitor is starting", true, {
          service: "agent-last-run",
          state: "starting",
        });
      const result: AgentLastRunResult = lastRun.read();
      return result;
    });
    api.register("agent.lastRunForget", (ctx) => {
      refuseLastRun(ctx.principal.kind);
      const result: AgentLastRunForgetResult = lastRun?.forget() ?? { forgotten: false };
      return result;
    });
    // TL (docket v9, RULED 2026-10-09; B-D6 (a)) — `agent.recordedLanes`: the
    // lanes' past as the backend beside the runtime derives it from the record,
    // asked by a window only while a mounted view asks (PF6). Read through to
    // rosettad at each ask (the backend's history port) and held nowhere — not
    // the removed `agent.history`. Only this desktop's own callers read the
    // colour sequences (M16), as only they read the model's rows: the cut is
    // `MONITOR_AUDIENCE`'s by the caller's kind. Item 100: it was every kind
    // but a peer daemon's, so a phone read this desktop's deal. SP-D13-bounded
    // for a tailnet caller by `index.activity`'s rule (item 105): the newest
    // MAX_ROWS ended lanes by their end, `clipped` saying so; a window and a
    // peer daemon read the whole day.
    api.register("agent.recordedLanes", async (ctx, params) => {
      const parsed = AgentRecordedLanesParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { sinceMs, untilMs (after sinceMs, at most a day later), device? }",
          false,
        );
      if (monitor === null)
        throw new RpcCallError("UNAVAILABLE", "the agent monitor is starting", true, {
          service: "agent.monitor",
          state: "starting",
        });
      const past = await monitor.readPast({
        sinceMs: parsed.data.sinceMs,
        untilMs: parsed.data.untilMs,
      });
      // no record source here (no rosettad configured): nothing to lend, said
      // so the window draws today's floor and asks no more (v2 item 9)
      if (past === undefined)
        throw new RpcCallError("NOT_FOUND", "this desktop keeps no record of past runs", false, {
          service: "agent.monitor",
          state: "no-record",
        });
      return clipRecordedLanes(
        wireRecordedLanes(past, MONITOR_AUDIENCE[ctx.principal.kind]),
        tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER),
      );
    });
    // 2026-12-22 — `agent.spend`: what sessions used and what it costs, over any
    // window (agent-spend.ts). A running agent's figure is on the board already;
    // a session that no agent holds is the record's, so it takes `index.search`
    // too. Another screen reads no colour sequence and bounded titles, a phone at
    // most INDEX_TAILNET_LIMITS.MAX_ROWS sessions, and a peer desktop what its
    // link carries, `truncated` saying so.
    api.register("agent.spend", async (ctx, params) => {
      const parsed = AgentSpendParams.safeParse({ untilMs: Date.now(), ...(params ?? {}) });
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `expected { runtimeRunId?, sinceMs, untilMs? (after sinceMs), stepMs? (≥ ${AGENT_SPEND.MIN_STEP_MS}; without runtimeRunId at most ${AGENT_SPEND.MAX_STEPS} steps), device? }`,
          false,
        );
      if (spend === null)
        throw new RpcCallError("NOT_FOUND", "this desktop keeps no record of past runs", false, {
          service: "agent.spend",
          state: "no-record",
        });
      const answer = await spend.read(
        parsed.data,
        grantedScopesOf(ctx.principal).includes("index.search"),
      );
      return clipSpend(
        MONITOR_AUDIENCE[ctx.principal.kind] === "window" ? answer : peerSpend(answer),
        tailnetRowLimit(ctx.principal, undefined, Number.MAX_SAFE_INTEGER),
        peerAnswerBytes(ctx.principal),
      );
    });
    // AR-5d — the usage column's feed (agent-usage.ts). Both doors answer the
    // PROJECTION and nothing else: percentages, labels, the provider's own
    // sentence for a refusal (EL7). Before the first reading lands the answer
    // is an honest empty batch, never a wait and never a throw.
    // UM-D8 (A), 2026-11-06 — the phone reads its home's batch and runs no poll
    // of its own. Only this desktop's own windows (`ownWindow`) run the poll;
    // every other caller's subscription watches (below). The rule is the house
    // allow-list, so a caller of a kind not named there spends nothing (EL7
    // fails closed). The one reading such a caller can still cause is the one
    // any read kicks while nothing is cached yet (`snapshot`).
    // UM-D33 (UM-6, 2026-11-24, which revisits UM-D8; DECISIONS UM, the phone's
    // own refresh): `refresh: true` is a reading for the owner's
    // own windows AND the owner's own phone (a self tailnet principal), the
    // person's ↻ or pull on the Agent Profiles page — never a timer (UM-L4
    // stands: the kit asks it only on a person's act). It takes the monitor's
    // backoff like a window's (`refresh` never bypasses it). Every other
    // caller's — a peer daemon's, a node with no self mark, a plugin's — is
    // still answered from the cache, as a door clamps a tailnet ask rather
    // than refusing it: the batch's stamps say how old it is.
    api.register("agents.usage", (ctx, params) => {
      const parsed = AgentsUsageParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { refresh?, profileIds? }", false);
      const reads = ownWindow(ctx) || isSelfTailnetPrincipal(ctx.principal);
      if (parsed.data.refresh !== true || !reads) return agentUsage.snapshot();
      // A refresh of an account's meters reads the account again too: its plan
      // is the card the meters sit on, and it changes without a sign-in. The
      // read is not waited for; its frames come by the profiles feed.
      void agents.profiles.readIdentities(
        parsed.data.profileIds !== undefined ? { profileIds: parsed.data.profileIds } : {},
      );
      return agentUsage.refresh({
        force: true,
        ...(parsed.data.profileIds !== undefined ? { profileIds: parsed.data.profileIds } : {}),
      });
    });
    // Whole batches at the stream floor for every subscriber (`wholeValueDoor`).
    // The service's own subscription comes FIRST, so a window's poll is running
    // before the open reads the batch: a cold read with no poll running kicks a
    // reading of its own (`snapshot`), which would race the poll's first. Any
    // other caller's (a phone's) is a passive watcher (`watch`), which never
    // begins the poll.
    api.registerSubscription("agents.usage.subscribe", (ctx, _params, emit) => {
      let moved = (): void => undefined;
      const notice = (): void => moved();
      const leave = ownWindow(ctx) ? agentUsage.subscribe(notice) : agentUsage.watch(notice);
      return wholeValueDoor(
        {
          read: () => agentUsage.snapshot(),
          onChange: (listener) => {
            moved = listener;
            return leave;
          },
        },
        emit,
        { onError: streamFrameFailed("agents.usage.subscribe") },
      );
    });
    api.register("agents.profiles.login", async (ctx, params) => {
      const parsed = AgentsProfilesLoginParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { profileId, cwd?, route? }",
          false,
        );
      return await audit.required(
        ctx,
        {
          action: "agents.profiles.login",
          target: { kind: "agent-persona", id: parsed.data.profileId },
          attrs: {
            ...(parsed.data.cwd !== undefined ? { cwd: parsed.data.cwd } : {}),
            ...(parsed.data.route !== undefined ? { route: parsed.data.route } : {}),
          },
        },
        () => agents.login(parsed.data, ctx.principal),
        (result) => ({ outcome: "succeeded", attrs: { sessionId: result.terminal.sessionId } }),
      );
    });
    api.register("system.capabilities", () => ({
      methods: METHODS.filter((m) => m.surface === "product").map((m) => m.method),
    }));
    // D36 (2026-10-01; DS wave 2's finding 02:15 (3), closed in wave 3) — the
    // health stream is THIS desktop's whole judgment of its own planes (the
    // floor, rosettad's phase, the doc host, plugins, logging): `local` by
    // locality, yet `scope: null` let every hello'd principal open it, the phone
    // included — the door's D36 wall refuses a `local` method to a PEER DAEMON
    // only. So the handler admits the principals that ARE this device — a local
    // window or shell (`local-token`, `shell-main`) and a plugin — and nothing
    // that crossed the tailnet: `tailnet`, `tailnet-guest`, `peer-fieldd` read
    // FORBIDDEN_SCOPE (the guest choke and the D36 wall already refuse the last
    // two at the door; this is the only wall for the phone). WHO the caller is,
    // never what it was granted: a window holding no scope still reads it.
    // SP-1's census (contracts registry.test.ts) names this gate.
    api.registerSubscription("system.health.subscribe", (ctx, _params, emit) => {
      const kind = ctx.principal.kind;
      if (kind !== "local-token" && kind !== "shell-main" && kind !== "plugin")
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "system.health.subscribe is local to its device (D36): this desktop's health streams to its own windows, shell and plugins",
          false,
          { method: "system.health.subscribe" },
        );
      const fn = (h: FielddHealth) => emit(h);
      healthListeners.add(fn);
      return { snapshot: health(), dispose: () => healthListeners.delete(fn) };
    });
    const windowTokenIds = new Set<string>();
    const windowTokenParticipants = new Map<
      string,
      ReturnType<typeof RendererParticipantIdentity.parse>
    >();
    // WG-D1 — a person is here to ask while a window holds a live token: the
    // headless clause waits on nobody else, and the person's restart is
    // offered only where one could press it
    windowPresent = () => windowTokenIds.size > 0;
    const requireShellWindowTokenAuthority = (ctx: {
      transport: string;
      principal: { kind: string };
    }): void => {
      if (ctx.transport !== "ws-loopback" || ctx.principal.kind !== "shell-main") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "window-token lifecycle methods are available only to the local shell",
          false,
        );
      }
    };
    const revokeWindowToken = async (
      ctx: Parameters<Parameters<typeof api.register>[1]>[0],
      tokenId: string,
      reason: "generation-ended" | "render-process-gone" | "shell-restarted",
    ): Promise<{ revoked: boolean; droppedConnections: number }> => {
      if (!windowTokenIds.has(tokenId)) {
        return { revoked: false, droppedConnections: 0 };
      }
      const participant = windowTokenParticipants.get(tokenId);
      let lifecycleTask: Promise<number> | undefined;
      const effect = async () => {
        windowTokenIds.delete(tokenId);
        windowTokenParticipants.delete(tokenId);
        const revoked = tokens.revoke(tokenId);
        boardPictures.revoke(tokenId);
        await workspace.tickets.revokeClient(tokenId);
        await transcriptTickets.revokeClient(tokenId); // TH-1 — its transcript sockets close too
        const droppedConnections = api.dropTokenConnections(tokenId);
        if (participant !== undefined && pluginUpdatesForCleanup !== null) {
          lifecycleTask ??=
            reason === "render-process-gone"
              ? pluginUpdatesForCleanup.crashRendererEverywhere(participant)
              : pluginUpdatesForCleanup.retireRendererEverywhere(participant);
          await lifecycleTask;
        }
        return { revoked, droppedConnections };
      };
      try {
        return await audit.required(
          ctx,
          {
            action: "token.window.revoke",
            target: { kind: "token", id: tokenId },
            attrs: { reason },
          },
          effect,
          (result) => ({
            outcome: result.revoked ? "succeeded" : "cancelled",
            ...(result.revoked ? {} : { reasonCode: "TOKEN_ALREADY_REVOKED" }),
            attrs: { reason, droppedConnections: result.droppedConnections },
          }),
        );
      } catch (error) {
        // Revocation is safety-preserving. Evidence failure is still surfaced
        // to the shell, but may never leave a bearer live.
        await effect();
        throw error;
      }
    };
    api.register("system.mintWindowToken", async (ctx, params) => {
      requireShellWindowTokenAuthority(ctx);
      const p = params as
        | { scopes?: unknown; label?: unknown; rendererParticipant?: unknown }
        | undefined;
      const scopes = p?.scopes;
      const label = p?.label;
      const rendererParticipant = RendererParticipantIdentity.safeParse(p?.rendererParticipant);
      if (
        !Array.isArray(scopes) ||
        !scopes.every((s) => typeof s === "string") ||
        typeof label !== "string" ||
        !rendererParticipant.success
      )
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { scopes: string[], label: string, rendererParticipant }",
        );
      if (scopes.some((s) => !(SCOPES as readonly string[]).includes(s)))
        throw new RpcCallError("PRECONDITION_FAILED", "unknown scope requested");
      // no privilege escalation: minted ⊆ caller's own grant
      const callerScopes = (ctx.principal as { scopes?: string[] }).scopes ?? [];
      const outside = scopes.filter((s) => !callerScopes.includes(s));
      if (outside.length > 0)
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          `cannot mint beyond own grant: ${outside.join(",")}`,
          false,
          {
            outside,
          },
        );
      const tokenId = tokens.reserveTokenId();
      const grant = await audit.required(
        ctx,
        {
          action: "token.window.mint",
          target: { kind: "token", id: tokenId },
          attrs: {
            scopes: scopes as string[],
            scopeCount: scopes.length,
            participantId: rendererParticipant.data.participantId,
            incarnation: rendererParticipant.data.incarnation,
          },
        },
        () =>
          tokens.mint(scopes as Scope[], label, {
            tokenId,
            rendererParticipant: rendererParticipant.data,
          }),
        (minted) => ({
          attrs: {
            grantId: minted.tokenId,
            scopeCount: minted.scopes.length,
          },
        }),
        (minted) => {
          tokens.revoke(minted.tokenId);
        },
      );
      windowTokenIds.add(grant.tokenId);
      windowTokenParticipants.set(grant.tokenId, rendererParticipant.data);
      return {
        token: grant.token,
        tokenId: grant.tokenId,
        scopes: grant.scopes,
        rendererParticipant: grant.rendererParticipant,
      };
    });
    api.register("system.revokeWindowToken", async (ctx, params) => {
      requireShellWindowTokenAuthority(ctx);
      const p = params as { tokenId?: unknown; cause?: unknown } | undefined;
      const tokenId = p?.tokenId;
      if (typeof tokenId !== "string" || !/^tk_[0-9a-f]{12}$/.test(tokenId)) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { tokenId: window token id }",
          false,
        );
      }
      const cause = p?.cause ?? "generation-ended";
      if (cause !== "generation-ended" && cause !== "render-process-gone") {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "window token revocation cause is invalid",
          false,
        );
      }
      return await revokeWindowToken(ctx, tokenId, cause);
    });
    api.register("system.revokeStaleWindowTokens", async (ctx) => {
      requireShellWindowTokenAuthority(ctx);
      let revoked = 0;
      let droppedConnections = 0;
      let firstError: unknown;
      for (const tokenId of [...windowTokenIds]) {
        try {
          const result = await revokeWindowToken(ctx, tokenId, "shell-restarted");
          if (result.revoked) revoked += 1;
          droppedConnections += result.droppedConnections;
        } catch (error) {
          firstError ??= error;
        }
      }
      if (firstError !== undefined) throw firstError;
      return { revoked, droppedConnections };
    });
    // OB custody (C5) — the marks' stream (contracts custody.ts `CustodyMarksFrame`): fieldd's view of every mark,
    // whole at the open and whole again at every rise, so the shell can hand the highest it heard to the next
    // fieldd it spawns. Gated exactly as `system.mintWindowToken` is: the local shell alone, whatever scopes a
    // window's token carries. Served at both levels (at `files` the view starts empty and dies with this fieldd).
    api.registerSubscription("system.custody.marks.subscribe", (ctx, _params, emit) => {
      requireShellWindowTokenAuthority(ctx);
      // a rise between this answer and its reply would be a frame ahead of its subId: it is held, and said whole
      // once the reply is out (`start`)
      let open = false;
      let roseBeforeOpen = false;
      const leave = custodyMarks.onChange((frame) => {
        if (open) emit(frame);
        else roseBeforeOpen = true;
      });
      return {
        snapshot: custodyMarks.frame(),
        dispose: leave,
        start: () => {
          open = true;
          if (roseBeforeOpen) emit(custodyMarks.frame());
        },
      };
    });

    // DS-9 (2026-12-03, AT-D1 (b)) — the page proxy: E3, the node's loopback HTTP CONNECT proxy, handed to the local
    // shell so it can set it on an app's own partition (contracts `SystemShellPageProxyResult`, `PAGE_PROXY`). Read from
    // the floor at each ask: a node restart mints a new address and credential, and main asks again when the old one
    // stops answering. The local shell alone, over loopback, whatever scopes a window's token carries. The credential is
    // a daemon secret (EL7): it is answered to main and never logged here. A floor with no node, or one that cannot
    // carry egress, answers UNAVAILABLE `mesh-down` / `egress-unsupported`, and that answer is said through unchanged.
    api.register("system.shell.pageProxy", async (ctx) => {
      if (ctx.transport !== "ws-loopback" || ctx.principal.kind !== "shell-main") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "the page proxy is handed to the local shell alone",
          false,
        );
      }
      return await mesh.egressHttpProxy();
    });

    // -- doc lane (the :9411-class binary data plane) + doc.* handlers --
    const docLane = new DocLane({
      dataPort: config.dataPort ?? 0,
      docs,
      ...(presenceRooms === null ? {} : { rooms: presenceRooms }),
      logger: logger.child({ component: "docs.lane" }),
    });
    const dataPort = await docLane.listen();
    // 2026-12-16 — the door to the pictures boards hold (board-pictures-door.ts), from where the boards themselves live.
    // One that does not open here is tried again when a window asks, so it costs the pictures and never the boot.
    const boardPictures = new BoardPicturesDoor({
      pictures: new BoardPictures(homes.boards, logger.child({ component: "board_pictures" })),
      allowedOrigins: config.allowedOrigins ?? [],
      hasWindow: (tokenId) => windowTokenIds.has(tokenId),
      logger,
    });
    await boardPictures
      .start()
      .catch((error: unknown) =>
        logger.error(
          "fieldd.board_pictures.door_unbound",
          "The picture door did not open at the boot",
          error,
        ),
      );

    const requireLocalDocumentCaller = (ctx: { transport: string }): void => {
      if (ctx.transport !== "ws-loopback") {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "document persistence methods are available only over loopback",
          false,
        );
      }
    };

    api.register("doc.create", async (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocCreateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { name: string }", false);
      const entry = await docs.create(parsed.data.name);
      emitHealth(); // docCount moved — reflect it on the aggregated stream
      return entry;
    });
    api.register("doc.list", (ctx) => {
      requireLocalDocumentCaller(ctx);
      // DS-5 (DS-D7) — `elsewhere`: library canvases held only on another
      // desktop (a `local` canvas lives on its own), listed, not openable here.
      const elsewhere = docs.elsewhere();
      const result: DocListResult = {
        docs: docs.list(),
        ...(elsewhere.length > 0 ? { elsewhere } : {}),
      };
      return result;
    });
    // DK-9 (DK-5 input (2)) — who holds a board LIVE now: the other desktops whose presence lane reaches
    // its room here. The renderer waits a pack the board lacks while any does (desk-capabilities.ts).
    api.register("doc.holders", (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocHoldersParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { docId: uuid }", false);
      const result: DocHoldersResult = {
        docId: parsed.data.docId,
        live: presenceRooms?.liveElsewhere(parsed.data.docId) ?? [],
      };
      return result;
    });
    api.register("doc.open", (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocOpenParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { docId: uuid }", false);
      const grant = docs.open(parsed.data.docId);
      const result: DocOpenResult = {
        docId: grant.docId,
        laneUrl: `ws://127.0.0.1:${dataPort}`,
        ticket: grant.ticket,
        hasDoc: grant.hasDoc,
      };
      return result;
    });
    api.register("doc.pictures.openTicket", (ctx) => boardPictures.openTicket(ctx));
    api.register("doc.rename", async (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocRenameParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { docId: uuid, name: string }",
          false,
        );
      // label-only edit — docCount is unchanged, so no emitHealth here
      return docs.rename(parsed.data.docId, parsed.data.name);
    });
    // DS-5 (DS-D6) — a tombstone in the library: the canvas leaves every
    // desktop's list and its lanes stop; its bytes stay on disk.
    api.register("doc.delete", async (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocDeleteParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { docId: uuid }", false);
      const entry = await docs.delete(parsed.data.docId);
      emitHealth(); // docCount moved
      return entry;
    });
    // UA-D7 — "may this doc leave the device?". The registry write is the whole
    // mutation: the three sync gates read the resolver on every decision, so
    // the next commit, the next lane, and the next status fold all see the new
    // answer without anything being told about it.
    api.register("doc.setSyncIntent", async (ctx, params) => {
      requireLocalDocumentCaller(ctx);
      const parsed = DocSetSyncIntentParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { docId: uuid, intent: sync|local }",
          false,
        );
      // posture, not content — docCount and updatedAt both stand
      const entry = await docs.setSyncIntent(parsed.data.docId, parsed.data.intent);
      // DS-5 (DS-D7) — a canvas told to travel replicates now.
      if (parsed.data.intent === "sync") {
        docSync?.replicate([parsed.data.docId], { regreet: true });
      }
      return entry;
    });
    // C6-4 — per-doc sync standing. Registered even with sync unavailable
    // (mesh off, the default): the empty list is the honest snapshot then, and
    // the renderer reads it as "sync does not apply" rather than an error.
    // *Corrected 2026-11-07 (item 206's boot half, F8): the mesh being off does not make sync unavailable. Doc sync
    // starts either way, and its list is simply empty; unavailable is an unhealthy floor's boot.*
    api.registerSubscription("doc.sync.subscribe", (ctx, _params, emit) => {
      requireLocalDocumentCaller(ctx);
      if (docSync === null) return { snapshot: [], dispose: () => {} };
      const sync = docSync;
      const off = sync.onStatusChanged((statuses) => emit(statuses));
      return { snapshot: sync.statuses(), dispose: off };
    });

    // -- DeviceService (C4, design-04 D31): the device directory --
    // (also the tailnet door's node-id correlator via devicesRef, assigned below)
    // AU-3a (AU-D13 A) — the app version this desktop says on its slice, from
    // the build id its launcher gave (`FIELDD_BUILD_ID`, the staged identity's
    // `<appVersion>+<commit7>`). A dev runner's id names none, so dev says none.
    const appVersion = appVersionOfBuildId(config.buildId);
    const devices = new DeviceService({
      dataDir: config.dataDir,
      mesh,
      bootId,
      fielddVersion: FIELDD_VERSION,
      contractsVersion: CONTRACTS_VERSION,
      ...(appVersion !== undefined ? { appVersion } : {}),
      ...(config.unseenNodePassMs !== undefined
        ? { unseenNodePassMs: config.unseenNodePassMs }
        : {}),
      // NF-3: honest capability — true iff the pairing hello delivered the
      // floor's endpoints (D31; re-synced on the terminal-endpoints event).
      terminalHost: () => native.terminalEndpoints !== undefined,
      // TM-2 (MF-1l), corrected by F-H2 — the REMOTE half: can another device
      // attach here? The same live reading the ticket mint answers with, so
      // the capability and the mint can never disagree. (It was the floor's
      // `terminalMesh` boolean alone, which is true while a pre-capture daemon
      // publishes nothing at all.)
      terminalMesh: () => publishedTerminalServe() !== undefined,
      // UA-P-0e (D2) — the account the roster is scoped to, and the port a
      // peer's door coordinate is derived with. `linkedLogin` is declared
      // further down (the serve machinery owns it); this closure defers to it.
      linkedLogin: () => links.status().link?.login ?? null,
      productServePort: PORTS.FIELDD_PRODUCT_SERVE,
      // UA-P-4 — a slice the peer registry does not vouch for is dropped, and
      // the drop has to be visible: this is the roster quietly disagreeing with
      // the tailnet, which is exactly the class nobody notices without a line.
      logger,
      // The daemon owns the serve secret + the fused serve state, so IT
      // composes the endpoint: url only while the product serve is active.
      productEndpoint: () => {
        const s = mesh.serves().find((x) => x.name === "product");
        const url = s?.status === "active" ? capabilityUrl(s.url) : undefined;
        return { serve: "product", ...(url !== undefined ? { url } : {}) };
      },
      // Item 406 — the account's refused and known phones, which every registry pass reads; the
      // document is loaded by now (mountSystemDocs awaited its `ready()` above)
      devicesDoc: settingsDoc,
    });
    devicesForAgents = devices;
    devicesRef = devices; // arms the tailnet door's node-id correlation (T1 §1)
    // Item 406 — the refusals or the known phones moved (a write here, or another desktop's
    // merged, which `hostOwner().merged` announces): the roster passes again, so a refused phone
    // leaves its rows and every self-peer reader, and the freeway's declaration follows the
    // roster's change. Without this a second desktop never forgets a phone Removed elsewhere.
    settingsDoc.on("changed", (event: { section: string }) => {
      if (
        event.section === SETTINGS_DOC_SECTIONS.DEVICES_REFUSED ||
        event.section === SETTINGS_DOC_SECTIONS.DEVICES_PHONES
      )
        void devices.sync();
    });
    // item 190 — the swarm replay stamps each frame as it plays, within 2 s of boot; a mesh identity a
    // slow floor gives later reaches the frame it holds when the roster moves (debug/swarm-replay.ts)
    if (swarm !== null) devices.on("changed", () => swarm.restamp());
    // MV-3a (MV-D22, MV-D18) — the monitor backend, hosted beside the runtime
    // (`agent-monitor.ts`): puppeteer's push bus and all-runs snapshot in, the
    // daemon's own facts beside them — the fold's rows, the floor's PTYs with
    // the profile each was born under, this device, the Agent Profiles — and
    // one model out, which the board cuts per audience. Project colours are
    // dealt from the identity file (L4), so a restart reshuffles nothing.
    monitor = createAgentMonitorService({
      runtime: swarm?.runtime ?? agents.runtime,
      fold: boardFold,
      terminals: {
        creationIdOf: (id) => terminals.creationIdOf(id),
        list: () => (terminals.observation() !== undefined ? terminals.list() : undefined),
        onInventory: (listener) => terminals.onInventory(listener),
        profileSetOf: (sessionId) => terminals.profileSetOf(sessionId),
        // item 464 — the lineage the remote cut says, and its news
        succeedsOf: (sessionId) => terminals.succeedsOf(sessionId),
        onSuccession: (listener) => terminals.onSuccession(listener),
      },
      devices: {
        current: () => {
          const id = devices.currentDeviceId();
          const row = devices.get(id);
          return {
            id,
            ...(row?.name !== undefined ? { name: row.name } : {}),
            ...(row?.platform !== undefined ? { platform: row.platform } : {}),
          };
        },
        onChanged: (listener) => {
          devices.on("changed", listener);
          return () => {
            devices.off("changed", listener);
          };
        },
      },
      profiles: {
        sets: () => agents.profiles.sets(),
        subscribe: (emit) => agents.profiles.subscribe(emit),
      },
      catalog: agents.catalog,
      identity: projectIdentity,
      spend: spend ?? undefined,
      // TL — the record, read at each ask and held nowhere (index-activity.ts),
      // beside this runtime's own run records: only those runs are lanes (v2).
      // A desktop with no rosettad keeps no record: no port, so its windows are
      // lent no past at all and draw today's floor (v2 item 9).
      ...(rosettad !== null
        ? { history: monitorHistoryPort(activity, agents.catalog, () => agents.recordedRuns()) }
        : {}),
      logger,
    });
    // item 550, 2026-11-18 — Godview's deal (a project's colour sequence, its folder's name) moves with the monitor's
    // model
    monitor.subscribe(() => refreshDesk());
    // LR (James, 2026-10-15) — the board's picture, kept beside the backend it
    // pictures: read before this boot writes anything, then taken as the board
    // moves while the floor is up. What the last run left is held until a
    // window answers restore or start clean.
    lastRun = new LastRunKeeper({
      lastPath: join(config.dataDir, ...LAYOUT.AGENT_LAST_BOARD_FILE),
      leftPath: join(config.dataDir, ...LAYOUT.AGENT_LEFT_BOARD_FILE),
      board: modelBoardSource({
        fold: { list: () => agents.list(), subscribe: (fn) => agents.subscribe(fn) },
        monitor,
      }),
      floorUp: () => native.connected,
      settled: () => agents.reattachSettled(),
      // IL-D5 (a) — an inventory older than its bound is read as an unobserved
      // one: a stale cell may hold a session it has not listed yet, and
      // `goneOf` would offer that live run as left
      liveSessions: () =>
        terminals.observation() !== undefined && terminals.staleCells().length === 0
          ? new Set(terminals.list().map((row) => row.sessionId))
          : undefined,
      liveRuns: () => new Set(agents.list().sessions.map((row) => row.runtimeRunId)),
      continuable: (runtimeRunId) => agents.continuable(runtimeRunId),
      logger: logger.child({ component: "agent.last-run" }),
    });
    // PG-9 S4c — a replayed swarm keeps no picture (it would land in AGENT_LAST_BOARD_FILE): the
    // keeper is never started, and let go, so no stop takes one either (agent.lastRun says none)
    if (swarm === null) lastRun.start();
    else lastRun = null;
    // D1 (2026-10-01) — a peer that dialled before the roster could vouch for
    // it was admitted as `tailnet`; once the roster shows its node as a
    // desktop, its connection closes for a fresh hello (ProductApi)
    devices.on("changed", () => api.reconsiderPeerClaims());

    // -- MF-1 (§10.2, D4's hybrid): the agent field's store carrier — RETIRED --
    // DS-D14 (RULED `retire` 2026-09-30; built 2026-10-01, DS wave 3): this
    // daemon no longer publishes `field.agents.v1`. The store carrier existed so
    // a phone joining the tailnet could read every desktop's board with no
    // fieldd in its path; the mesh board (DS-3, `agent.subscribe {scope:
    // "mesh"}`, `mesh-board.ts`) answers every self desktop's board through ONE
    // door, the desktop's Godview reads it, and the phone homes to one desktop
    // and reads the same door (DS-8, DS-D13). The field's one carrier is
    // `agent.subscribe` over the product door, which compares the caller's
    // WhoIs login to the stored link before it answers. `STORES.AGENT_FIELD`
    // stays in the registry, marked retired: the floor's slice cap names it
    // (`field-native` `mgmt/mesh.rs`), and an older desktop may still publish
    // one. `test/agent-field-daemon.test.ts` pins that nothing is written here.
    // NF-3: the terminalHost capability follows the hello — republish when the
    // floor appears or a new native boot rotates the endpoints.
    native.on("terminal-endpoints", () => void devices.sync());
    // C6-4 — doc sync folds roster liveness per doc-peer: offline flips
    // reachability promptly (the transport keep-alive beats the lane's own
    // minutes-late death, F-C6-22), and a RETURNING peer re-greets every doc
    // that was waiting on it. The rows MUST arrive keyed by tailscaleId —
    // doc-sync's peer keyspace is the dial key (PeerInfo.id), and feeding the
    // roster ULID here is the T1 §6 bug that left the whole fold inert. A
    // device the registry has not correlated contributes no row (absent, not
    // a guessed key), which doc-sync treats as no-signal.
    docSync?.attachLiveness({
      list: () =>
        devices
          .list()
          .flatMap((d) =>
            !d.self && d.tailscaleId !== undefined ? [{ id: d.tailscaleId, online: d.online }] : [],
          ),
      on: (cb) => {
        devices.on("changed", cb);
        return () => devices.off("changed", cb);
      },
    });
    // DS-5 (DS-D6) — the holders slice, `field.docs.v1`, device-owned: what this
    // desktop holds (with the host's version — the compaction watermark's input,
    // DS §5.3) and, from the other slices, where a canvas held only elsewhere
    // lives. `fresh` is the sync fold's own word: nothing known un-synced.
    const holders = new DocHoldersService({
      mesh,
      deviceId: () => devices.currentDeviceId(),
      holdings: () =>
        docs.holdings((docId) => {
          const standing = docSync?.statuses().find((s) => s.docId === docId);
          return standing === undefined || standing.state === "in-step";
        }),
      logger: logger.child({ component: "docs.holders" }),
      // DS-5d — the ledger outlives each slice (a slice leaves with its
      // publisher): the compaction watermark waits for a desktop until
      // DS-D17's horizon, across this daemon's restarts.
      ledgerPath: join(config.dataDir, ...LAYOUT.REGISTRIES_DIR, `${STORES.DOCS}.holders.json`),
    });
    docHolders = holders;
    docs.setHomes((docId) => holders.homesOf(docId));
    // DS-5d — the watermark's holders; and the slice republishes whenever what
    // this desktop acknowledges moves without a commit (a window's floor).
    docs.setAcknowledgements((docId) => holders.acknowledgements(docId));
    docs.onHoldingsChanged(() => holders.schedule());
    docs.onCatalogChanged((change) => {
      holders.schedule();
      // DS-5 (DS-D7) — a canvas another desktop made is fetched on adoption,
      // not on its next commit there.
      if (change.adopted.length > 0) docSync?.replicate(change.adopted, { regreet: true });
    });
    if (MESH_BUS_CARRIES_CONTENT) {
      // "not live YET": a refused first ask is logged here. Since NR (item 262), the holders' stream asks again itself
      // on any refusal it re-arms on: the node gate, once the node is up or the link connects; a TIMEOUT or a full queue,
      // on its pace. So a boot whose node is late hears the store with no restart. A refusal that is not retryable
      // stops the stream (`fieldd.docs.holders_stream_stopped`).
      void holders.start().catch((error) =>
        logger.info("fieldd.docs.holders_unavailable", "The holders slice is not live yet", {
          error: String(error),
        }),
      );
    }
    api.register("device.list", () => ({ devices: devices.list() }));
    // IOS-8f — this desktop's person, read from its own user row at each ask (`user-me.ts`)
    api.register("user.me", () =>
      userMe({ userId: config.userId, root: config.vibefieldRoot, logger }),
    );
    api.register("device.get", (_ctx, params) => {
      const parsed = DeviceGetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { deviceId: string }", false);
      const info = devices.get(parsed.data.deviceId);
      if (!info)
        throw new RpcCallError("NOT_FOUND", `no such device: ${parsed.data.deviceId}`, false);
      return info;
    });
    // SP-1 — whole lists (`DeviceInfo[]`), the newest standing, at the stream
    // floor (`wholeValueDoor`): the wire Godview, the mesh section and the kit
    // read is unchanged; a roster that churns moves a reader once per window.
    api.registerSubscription("device.subscribe", (_ctx, _params, emit) =>
      wholeValueDoor(
        {
          read: () => devices.list(),
          onChange: (listener) => {
            devices.on("changed", listener);
            return () => devices.off("changed", listener);
          },
        },
        emit,
        { onError: streamFrameFailed("device.subscribe") },
      ),
    );

    // -- Terminal floor (NF-3, native-floor spec §6): list/get read the
    // observed inventory; openTicket/create/terminate are audited (attempt
    // before effect). Scope terminal.attach across the board (NF-D5 v1 —
    // the terminal.manage split is the named upgrade).
    const requireSessionId = (params: unknown): string => {
      const parsed = TerminalSessionParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { sessionId: string }", false);
      return parsed.data.sessionId;
    };
    // IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — the row a door
    // that needs a LISTED session acts on. A session the inventory does not
    // list, while any cell's inventory is older than the bound, is not known
    // yet rather than gone: it may live in that cell, listed by an answer
    // fieldd has not seen, and an agent record names no cell to rule one out.
    // Such a door refuses it retryably (`staleRefusal`: every stale cell, or
    // WG-D4's held floor) where it would say "no such terminal". A listed
    // session is answered as before, stale cell or not: a ticket's cell refuses
    // a session it no longer holds.
    const requireListed = (sessionId: string, operation: string) => {
      const info = terminals.get(sessionId);
      if (info !== undefined) return info;
      throw (
        terminals.staleRefusal(sessionId, operation) ??
        new RpcCallError("NOT_FOUND", `no such terminal: ${sessionId}`, false)
      );
    };
    // GT-5b: `list` REFUSES (UNAVAILABLE `unobserved`) until the first observed
    // snapshot applies rather than answering an empty floor it has not looked
    // at, and carries the observation it IS answering from — see the service.
    // IL-D4/IL-D5 (a): that observation says how old the rows may be — the
    // floor's bound, and the cells older than it — and every row stays.
    api.register("terminal.list", (): TerminalListResult => {
      const rows = terminals.list();
      const observation = terminals.observation();
      return { terminals: rows, ...(observation !== undefined ? { observation } : {}) };
    });
    // TP-S3/G23 — exact Ghosttea summaries for the routed runtime. This is not
    // a UI roster and not the mgmt observation: the decimal engine handle is a
    // transport identity and is why the separate read exists.
    api.register(
      "terminal.sessions",
      async (): Promise<TerminalRuntimeSessionsResult> => await terminals.runtimeSessions(),
    );
    api.register("terminal.get", (_ctx, params) =>
      requireListed(requireSessionId(params), "terminal.get"),
    );
    // D6: every mint is an audited grant, even while the credential inside is
    // the shared native service token (per-client tokens are the named
    // ghosttea upgrade).
    //
    // DS-4 — routable (`federate`): a window on another desktop reaches this
    // handler through ITS daemon, so `ctx.principal` is that daemon
    // (`peer-fieldd`, a self peer), minted the self set and the tailnet doors
    // (`doorsFor`), and the audit row names the calling node. The window behind
    // it joins the row with `onBehalfOf` (DS-2, lane ds-b).
    // D2 (the landing review, 2026-10-01) — and the mint reads it now: a peer
    // daemon whose call names no one behind it is minted `["read"]`, the self
    // set only for a call that is FOR someone (`rightsFor`; design-06 §6). The
    // same `ctx.onBehalfOf` rides every mint below: renewAttach, create, and
    // the agent births.
    api.register("terminal.openTicket", async (ctx, params) => {
      const sessionId = requireSessionId(params);
      requireListed(sessionId, "terminal.openTicket");
      return await audit.required(
        ctx,
        { action: "terminal.ticket.mint", target: { kind: "terminal", id: sessionId } },
        // TC-S3: the session's OWN cell, via the inventory's `cell` tag — a
        // ticket minted from any other cell would be a credential for a socket
        // that has never heard of this session. TP-S1: the TPv3 route + grants
        // ride beside the legacy trio when the cell carries a grant key; the
        // caller's principal is what the grants are bound to (never UI claims).
        () => terminals.openTicket(ctx.principal, sessionId, ctx.onBehalfOf),
        () => ({ outcome: "succeeded" }),
      );
    });
    // TP-S1 — renew a session's attach grant: a CAS on the generation the
    // caller holds, idempotent by requestId. Audited like a mint — it IS one.
    api.register("terminal.renewAttach", async (ctx, params) => {
      const parsed = TerminalRenewAttachParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "malformed terminal.renewAttach params",
          false,
        );
      requireListed(parsed.data.sessionId, "terminal.renewAttach");
      return await audit.required(
        ctx,
        {
          action: "terminal.attach.renew",
          target: { kind: "terminal", id: parsed.data.sessionId },
          attrs: {
            expectGeneration: parsed.data.expectGeneration,
            requestId: parsed.data.requestId,
          },
        },
        () => terminals.renewAttach(ctx.principal, parsed.data, ctx.onBehalfOf),
        () => ({ outcome: "succeeded" }),
      );
    });
    // TP-D4 — the UI's roster: ids, class, health, title and NO placement
    // (terminal.list stays the transport-facing inventory). Refuses before the
    // first observation exactly like list.
    api.register("terminal.roster", (): TerminalRosterResult => terminals.roster());
    // GT-D10's `terminal.connectTicket` RETIRED at TP-S3e with the bridge it
    // fed: the routed transport is per SESSION (openTicket/create); there is
    // no sessionless credential to mint.
    // GT-1: create ALSO mints. openTicket gates on the observed inventory,
    // which is a mgmt round trip behind the spawn — so create-then-ticket
    // raced a session that certainly existed (GT-0's measured 62-117ms window).
    // create knows its own session, so the mint here waits on nothing. It is
    // still a privilege grant and still gets its own attempt-before-effect
    // record, nested inside the create it belongs to: two audited actions,
    // one call, no silent credential.
    api.register("terminal.create", async (ctx, params) => {
      const parsed = TerminalCreateParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "malformed terminal.create params", false);
      // GT-5b: the mint is SEQUENCED AFTER the create's own outcome, not nested
      // inside its effect. Nested, a mint that threw (the floor died between
      // the spawn and the mint; the audit ledger degraded) made the outer
      // record say `session.create → failed` for a PTY that exists — a lie in
      // the one log whose whole job is to be the record of what happened, and
      // it named no session, so the birth was unrecoverable from the log.
      //
      // `audit.required`'s `rollbackOnOutcomeFailure` does NOT cover this, the
      // review's suggested fix notwithstanding: it fires only when the OUTCOME
      // APPEND fails on a successful effect (`audit-service.ts:360-372`), never
      // when the effect itself throws. Ordering is the fix that fits.
      //
      // The session is NOT terminated when the mint fails. It exists, the log
      // now names it, `terminal.list` shows it and `openTicket` can mint for it
      // later — killing a live PTY because a credential grant hiccuped destroys
      // the user's work to tidy our bookkeeping.
      //
      // Item 464 — the door's own scope is terminal.attach, so a claim here
      // can be dropped only as `unknown-session` or `taken` (keptSuccession).
      const succeeds = keptSuccession(ctx, parsed.data.succeeds);
      const created = await audit.required(
        ctx,
        {
          // the session id does not exist until the effect runs; the outcome
          // record carries it (attempt-before-effect, honest both ways).
          // `title` has no upstream spawn option — the audit attr IS where
          // "accepted, recorded, unapplied" becomes true (NF-6).
          action: "terminal.session.create",
          target: { kind: "terminal", id: "pending" },
          attrs: {
            ...(parsed.data.shell !== undefined ? { shell: parsed.data.shell } : {}),
            ...(parsed.data.cwd !== undefined ? { cwd: parsed.data.cwd } : {}),
            // Item 587 (2026-11-19) — a birth by place is ledgered by its ref,
            // never a path (agent.spawn's PJ-7 form)
            ...(parsed.data.place !== undefined
              ? { place: { device: parsed.data.place.device, placeId: parsed.data.place.placeId } }
              : {}),
            ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
            // TC-D6(c) — accepted + recorded; enforcement pends the upstream
            // scrollback option (terminal-service.ts says why, honestly).
            ...(parsed.data.workloadClass !== undefined
              ? { workloadClass: parsed.data.workloadClass }
              : {}),
            // SB-2 — the Agent Profile asked for: the set's id, never a variable
            ...(parsed.data.profileSet !== undefined ? { profileSet: parsed.data.profileSet } : {}),
            ...(succeeds !== undefined ? { succeeds } : {}),
          },
        },
        async () => {
          // SB-2 (EL7) — A BOUND BIRTH NEEDS SPAWN RIGHTS. A shell born under
          // a profile runs every agent it starts on that profile's accounts,
          // so the caller must hold `agent.spawn` as well as the door's own
          // `terminal.attach` (the renderer holds both). Inside the effect, so a
          // refused bound birth is a RECORDED attempt with a failed outcome, and
          // nothing reached the floor. Item 587 (2026-11-19): read through the
          // call's GRANT (`grantedScopesOf`, item 464's helper), which answers
          // SB-2's deferral: a tailnet principal carries no `scopes` on the
          // object, its grant is the hello's preset. So the self phone, which
          // may already agent.spawn under a profile here, may open a shell
          // under one; a guest holds nothing. A peer desktop never reaches
          // this door: terminal.create is local (D36), refused at the product
          // door, so a shell is born only on the desktop that is asked.
          if (parsed.data.profileSet !== undefined) {
            if (!grantedScopesOf(ctx.principal).includes("agent.spawn"))
              throw new RpcCallError(
                "FORBIDDEN_SCOPE",
                "opening a terminal under a profile requires agent.spawn",
                false,
                { required: "agent.spawn" },
              );
          }
          // Item 587 (2026-11-19) — A BIRTH BY PLACE, by agent.spawn's one rule
          // (place-folder.ts): this desktop's own place, a folder here now, or
          // refused `not-here`, `unknown-place` or `missing-cwd` before the floor
          // is asked. The floor gets the folder as `cwd`, never the ref. A shell
          // at a place does NOT report to the place shelf (`onPlace`): the shelf
          // means an agent was launched there, and the phone's WHERE reads it.
          const { place, ...create } = parsed.data;
          const at =
            place === undefined
              ? undefined
              : placeFolderOf((ref) => projectGroups.ownPlace(ref), place);
          return await terminals.withSuccession(succeeds, () =>
            terminals.create(at === undefined ? create : { ...create, cwd: at.path }),
          );
        },
        // no `ticketMinted` here any more: nothing has been minted yet, and an
        // attr claiming otherwise was true only because the nesting made it so.
        // AR-7d — `integrated`: whether the shell was born with the shell
        // integration's variables. SB-2 — `bound`: whether it was born under
        // an Agent Profile (the native set included). Facts of the birth, so
        // they ride the outcome; the variables themselves are never recorded.
        (result) => ({
          outcome: "succeeded",
          attrs: {
            sessionId: result.sessionId,
            integrated: result.integrated,
            bound: result.bound,
          },
        }),
      );
      const opened = await audit.required(
        ctx,
        { action: "terminal.ticket.mint", target: { kind: "terminal", id: created.sessionId } },
        // TC-S3: from the cell the session actually LANDED on, which create
        // reports — a workloadClass:"agent" birth lands on the agent cell, and
        // the inventory that would otherwise say so is a mgmt round trip behind
        // (GT-1's window, the reason this mint exists at all).
        // TP-S1: the legacy `ticket` beside the spread route + grants, bound
        // to the caller's principal.
        () => terminals.createOpenResult(ctx.principal, created, ctx.onBehalfOf),
        () => ({ outcome: "succeeded" }),
      );
      return opened satisfies TerminalCreateOpenResponse;
    });
    // DS-4 — the take for a host that cannot speak a cell's control leg (the
    // phone's kit, DS-4b): declared, answered honestly, never served yet.
    api.register("terminal.takeGeometry", (_ctx, params) => {
      const parsed = TerminalTakeGeometryParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { sessionId: string }", false);
      return terminals.takeGeometry(parsed.data.sessionId);
    });
    api.register("terminal.release", async (ctx, params) => {
      const parsed = TerminalReleaseParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {sessionId, condition}", false);
      return audit.required(
        ctx,
        {
          action: "terminal.session.release",
          target: { kind: "terminal", id: parsed.data.sessionId },
          attrs: { condition: parsed.data.condition },
        },
        () => terminals.release(parsed.data),
        () => ({ outcome: "succeeded", attrs: { queued: true } }),
      );
    });
    api.register("terminal.terminate", async (ctx, params) => {
      const sessionId = requireSessionId(params);
      // audit.required records outcome "failed" when the effect throws, so the
      // NF-6 UNAVAILABLE paths (dead floor mid-terminate) land honestly — the
      // old success-only record was half the finding.
      return await audit.required(
        ctx,
        {
          action: "terminal.session.terminate",
          target: { kind: "terminal", id: sessionId },
        },
        () => terminals.terminate(sessionId),
        (result) => ({ outcome: "succeeded", attrs: { terminated: result.terminated } }),
      );
    });

    // GT-3 rider — the `config.ghostty` surface (scope settings.manage, the
    // trusted desktop shell). Reading is a read; WRITING changes how every
    // terminal on this device is configured, including sessions this caller
    // never opened, so it is an audited act like create and terminate. The
    // attrs record the shape of the edit (bytes, the revision it replaced) and
    // never its CONTENTS — a config file can hold a shell path or a font name,
    // and the audit log is not the place to copy a user's file into.
    api.register("terminal.config.read", async (_ctx, params): Promise<TerminalConfigDocument> => {
      // connectTicket's reasoning (GT-5b): the declared shape is parsed.
      if (!TerminalConfigReadParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected an object or no params", false);
      return await terminals.readConfig();
    });
    api.register("terminal.config.write", async (ctx, params) => {
      const parsed = TerminalConfigWriteParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { text: string, revision: string }",
          false,
        );
      return await audit.required(
        ctx,
        {
          action: "terminal.config.write",
          target: { kind: "terminal", id: "config" },
          // BYTES, measured (GT-5b). `.length` counts UTF-16 code units, so an
          // attr named `bytes` under-reported every non-ASCII config — an emoji
          // in a comment counted 2 for 4 — and the file is written as UTF-8.
          attrs: {
            bytes: Buffer.byteLength(parsed.data.text, "utf8"),
            replaces: parsed.data.revision,
          },
        },
        async (): Promise<TerminalConfigWriteResult> =>
          await terminals.writeConfig(parsed.data.text, parsed.data.revision),
        (result) => ({
          outcome: "succeeded",
          // The effect landed either way; `ok` says whether the LOADER accepted
          // what landed, which is a different question and worth recording as
          // its own fact rather than collapsing into the outcome.
          attrs: {
            accepted: result.ok,
            effectiveChanged: result.effectiveChanged,
            diagnostics: result.diagnostics.length,
          },
        }),
      );
    });
    // TL-4a — the terminal scheme (scope settings.manage, the trusted desktop
    // window alone). Setting it changes what the programs in every local
    // session are told about their terminal, sessions this caller never opened
    // among them, so it is an audited act like the config write. The attrs
    // record the ground and how many palette slots were named; the outcome
    // records whether anything changed and how the cells answered. Item 529
    // (2026-11-18): each state is counted under its own name. `unavailable`
    // means what it has meant in every record so far, a cell that did not
    // answer; a cell one of whose live sessions refused is `refused`.
    api.register("terminal.scheme.set", async (ctx, params) => {
      const parsed = TerminalSchemeSetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { scheme: { foreground, background, cursor: #rrggbb, palette: [{ index, color }] } }",
          false,
        );
      const { scheme } = parsed.data;
      return await audit.required(
        ctx,
        {
          action: "terminal.scheme.set",
          target: { kind: "terminal", id: "scheme" },
          attrs: { background: scheme.background.toLowerCase(), palette: scheme.palette.length },
        },
        async (): Promise<TerminalSchemeSetResult> => await terminals.setScheme(scheme),
        (result) => ({
          outcome: "succeeded",
          attrs: {
            changed: result.changed,
            told: result.cells.filter((cell) => cell.state === "told").length,
            unavailable: result.cells.filter((cell) => cell.state === "unavailable").length,
            refused: result.cells.filter((cell) => cell.state === "refused").length,
          },
        }),
      );
    });
    // GT-7 — the dry run, the file actions. validate and import write nothing
    // anywhere (a dry run; a draft handed back to the editor), so like read
    // they are not audited acts. export WRITES a file where the user's save
    // dialog says: audited like write, by size and never by contents or path.
    // reveal only shows the file manager.
    api.register(
      "terminal.config.validate",
      async (_ctx, params): Promise<TerminalConfigValidation> => {
        const parsed = TerminalConfigValidateParams.safeParse(params);
        if (!parsed.success)
          throw new RpcCallError("PRECONDITION_FAILED", "expected { text: string }", false);
        return await terminals.validateConfig(parsed.data.text);
      },
    );
    api.register(
      "terminal.config.import",
      async (_ctx, params): Promise<TerminalConfigImportResult> => {
        // read's shape: the caller names nothing — the user picks the file
        if (!TerminalConfigReadParams.safeParse(params ?? {}).success)
          throw new RpcCallError("PRECONDITION_FAILED", "expected an object or no params", false);
        return await terminals.importConfig();
      },
    );
    api.register("terminal.config.export", async (ctx, params) => {
      const parsed = TerminalConfigExportRequest.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { text: string }", false);
      return await audit.required(
        ctx,
        {
          action: "terminal.config.export",
          target: { kind: "terminal", id: "config" },
          attrs: { bytes: Buffer.byteLength(parsed.data.text, "utf8") },
        },
        async (): Promise<TerminalConfigExportResult> =>
          await terminals.exportConfig(parsed.data.text),
        (result) =>
          result.status === "cancelled"
            ? { outcome: "cancelled" }
            : { outcome: "succeeded", attrs: { bytes: result.bytes } },
      );
    });
    api.register(
      "terminal.config.reveal",
      async (_ctx, params): Promise<TerminalConfigRevealResult> => {
        // the path is the floor's own document's — the caller hands none
        if (!TerminalConfigReadParams.safeParse(params ?? {}).success)
          throw new RpcCallError("PRECONDITION_FAILED", "expected an object or no params", false);
        return await terminals.revealConfig();
      },
    );

    // -- PluginRegistry (PLUG-P2, plugin spec §21.3/§22.1) --
    api.register("plugins.list", () => plugins.snapshot());
    api.register("plugins.get", (_ctx, params) => {
      const parsed = PluginsGetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id: pluginId }", false);
      const record = plugins.get(parsed.data.id);
      if (!record) throw new RpcCallError("NOT_FOUND", `no such plugin: ${parsed.data.id}`, false);
      return record;
    });
    api.registerSubscription("plugins.subscribe", (_ctx, _params, emit) => {
      const fn = (snap: unknown) => emit(snap);
      plugins.on("changed", fn);
      return { snapshot: plugins.snapshot(), dispose: () => plugins.off("changed", fn) };
    });
    api.register("plugins.enable", async (ctx, params) => {
      const parsed = PluginsEnableParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id: pluginId }", false);
      return await audit.required(
        ctx,
        {
          action: "plugin.enable",
          target: { kind: "plugin", id: parsed.data.id },
        },
        async () => {
          const move = async () => {
            const record = await plugins.enable(parsed.data.id);
            // §18.3 — an explicit re-enable clears quarantine and restarts fresh
            void serviceHost?.restartFresh(parsed.data.id).catch((e) => {
              logger
                .child({ component: "plugin.service.host" })
                .error(
                  "fieldd.plugin_service.enable_restart_failed",
                  "Enabled plugin service failed to restart",
                  e,
                  { pluginId: parsed.data.id },
                );
            });
            return { record, value: record };
          };
          // §16.6, item 440 — the act holds the plugin's lane until its publication settles
          const lane = reconciler;
          if (lane === null) return (await move()).value;
          return await lane.localAct(parsed.data.id, "enable", move);
        },
        (record) => ({
          attrs: {
            enabled: record.enabled,
            source: record.source,
            manifestHash: record.manifestHash,
          },
        }),
      );
    });
    api.register("plugins.disable", async (ctx, params) => {
      const parsed = PluginsDisableParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id: pluginId }", false);
      const result = await audit.required(
        ctx,
        {
          action: "plugin.disable",
          target: { kind: "plugin", id: parsed.data.id },
        },
        async () => {
          const move = async () => {
            const record = await plugins.disable(parsed.data.id);
            await serviceHost?.stop(parsed.data.id); // §16.5 — deactivates providers, data untouched
            // §15.4 — revocation is LIVE: leases die at the mint table, live
            // plugin-principal connections sever; data stays (§16.5). P6 — the
            // plugin's supervised children die with it (§17.1).
            const revoked = tokens.revokeByPlugin(parsed.data.id);
            api.dropPluginConnections(parsed.data.id);
            await processes.killPlugin(parsed.data.id);
            endpoints.withdrawPlugin(parsed.data.id);
            mcp.withdrawPlugin(parsed.data.id);
            const after = plugins.get(parsed.data.id) ?? record;
            return { record: after, value: { record: after, revoked } };
          };
          // §16.6, item 440 — the act holds the plugin's lane from before its registry move until its
          // publication settles: a walk raised in the handler's gap never enables the plugin again
          const lane = reconciler;
          if (lane === null) return (await move()).value;
          return await lane.localAct(parsed.data.id, "disable", move);
        },
        ({ record, revoked }) => ({
          attrs: {
            enabled: record.enabled,
            source: record.source,
            revokedGrantCount: revoked.count,
            revokedGrantIds: revoked.tokenIds,
          },
        }),
      );
      return result.record;
    });
    api.register("plugins.reload", async (ctx, params) => {
      const parsed = PluginsReloadParams.safeParse(params ?? {});
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected { id? }", false);
      // no id — the legacy whole-registry rescan (dev convenience)
      if (parsed.data.id === undefined) {
        return await audit.required(
          ctx,
          {
            action: "plugin.registry.reload",
            target: { kind: "plugin-registry", id: "all" },
          },
          async () => {
            await plugins.refresh();
            return plugins.snapshot();
          },
          (snapshot) => ({ attrs: { generation: snapshot.generation } }),
        );
      }
      // §18.5 — the dev-linked reload sequence. Step order is the law:
      // validate WITHOUT disturbing the live version; only then deactivate,
      // recycle principals (no stale token survives a fresh module — §18.3),
      // swap the registry generation atomically, and reactivate.
      const id = parsed.data.id;
      const result = await audit.required(
        ctx,
        {
          action: "plugin.reload",
          target: { kind: "plugin", id },
        },
        async () => {
          const candidate = await plugins.validateReload(id);
          await serviceHost?.stop(id);
          const revoked = tokens.revokeByPlugin(id);
          api.dropPluginConnections(id);
          await processes.killPlugin(id);
          endpoints.withdrawPlugin(id);
          mcp.withdrawPlugin(id); // fresh module ⇒ fresh declarations re-project
          const record = plugins.applyReload(id, candidate);
          if (record.enabled) void serviceHost?.restartFresh(id).catch(() => undefined);
          return { record: plugins.get(id) ?? record, revoked };
        },
        ({ record, revoked }) => ({
          attrs: {
            version: record.version,
            source: record.source,
            manifestHash: record.manifestHash,
            revokedGrantCount: revoked.count,
            revokedGrantIds: revoked.tokenIds,
          },
        }),
      );
      return result.record;
    });
    // P3b — the renderer principal lease (§11.2): the scope gate above is
    // necessary, never sufficient. Only a LOCAL renderer/shell principal may
    // open plugin sessions — clientKind is a hello CLAIM, so it can only
    // RESTRICT here (an agent claiming "renderer" still needs plugins.read,
    // which agent tokens never carry).
    const LEASE_TTL_MS = 10 * 60_000;
    const updateRetirements = new Map<string, ReturnType<TokenService["revokeByPlugin"]>>();
    const updateManager = new PluginUpdateManager({
      plugins,
      modules: pluginModules,
      serviceHost: () => serviceHost,
      retireOldAuthority: async (pluginId, updateId) => {
        const revoked = tokens.revokeByPlugin(pluginId);
        api.dropPluginConnections(pluginId);
        await processes.killPlugin(pluginId);
        endpoints.withdrawPlugin(pluginId);
        mcp.withdrawPlugin(pluginId);
        updateRetirements.set(updateId, revoked);
      },
      mintSourceLease: async ({ updateId, purpose, identity, record }) => {
        const scopes = projectPluginAuthority(
          "renderer",
          record.grantedCapabilities,
        ).capabilities.filter((capability): capability is Scope =>
          (SCOPES as readonly string[]).includes(capability),
        );
        const tokenId = tokens.reserveTokenId();
        const grant = await audit.requiredSystem(
          {
            action: "token.plugin_update_source.mint",
            target: { kind: "token", id: tokenId, parentId: record.id },
            attrs: {
              pluginId: record.id,
              updateId,
              purpose,
              participantId: identity.participantId,
              incarnation: identity.incarnation,
              manifestHash: record.manifestHash,
              grantGeneration: record.grantGeneration,
              scopeCount: scopes.length,
              ttlMs: LEASE_TTL_MS,
            },
          },
          () =>
            tokens.mint(scopes, `plugin:${record.id}:update:${purpose}`, {
              ttlMs: LEASE_TTL_MS,
              pluginId: record.id,
              tokenId,
            }),
          (minted) => ({
            attrs: {
              pluginId: record.id,
              updateId,
              purpose,
              grantId: minted.tokenId,
              scopeCount: minted.scopes.length,
              expiresAt: minted.expiresAt ?? Date.now() + LEASE_TTL_MS,
            },
          }),
          (minted) => {
            tokens.revoke(minted.tokenId);
          },
        );
        return {
          tokenId: grant.tokenId,
          token: grant.token,
          pluginId: record.id,
          expiresAt: grant.expiresAt ?? Date.now() + LEASE_TTL_MS,
        };
      },
      revokeSourceLease: async ({ tokenId, pluginId, updateId, purpose, reason }) => {
        const effect = async () => {
          const revoked = tokens.revoke(tokenId);
          const droppedConnections = api.dropTokenConnections(tokenId);
          if (reason === "candidate-failed") {
            await processes.killPlugin(pluginId);
            endpoints.withdrawPlugin(pluginId);
            mcp.withdrawPlugin(pluginId);
          }
          return { revoked, droppedConnections };
        };
        try {
          await audit.requiredSystem(
            {
              action: "token.plugin_update_source.revoke",
              target: { kind: "token", id: tokenId, parentId: pluginId },
              attrs: { pluginId, updateId, purpose, reason },
            },
            effect,
            (result) => ({
              outcome: result.revoked ? "succeeded" : "cancelled",
              ...(result.revoked ? {} : { reasonCode: "TOKEN_ALREADY_REVOKED" }),
              attrs: {
                pluginId,
                updateId,
                purpose,
                reason,
                droppedConnections: result.droppedConnections,
              },
            }),
          );
        } catch (error) {
          // The audit writer may fail, but token and authenticated-connection revocation are
          // unconditional safety effects. Candidate cleanup is idempotent as well.
          await effect();
          throw error;
        }
      },
      requestRendererReplacement: async ({ pluginId, updateId, phase, identity }) => {
        const result = await audit.requiredSystem(
          {
            action: "plugin.update.renderer_replacement_requested",
            target: {
              kind: "renderer",
              id: identity.participantId,
              parentId: pluginId,
            },
            attrs: {
              pluginId,
              updateId,
              phase,
              incarnation: identity.incarnation,
            },
          },
          async () =>
            await api.requestRendererReplacement({
              rendererParticipant: identity,
              reason: "plugin-update-deadline",
            }),
          (requested) => ({
            outcome: requested.requested ? "succeeded" : "cancelled",
            ...(requested.requested ? {} : { reasonCode: "RENDERER_GENERATION_NOT_FOUND" }),
            attrs: { pluginId, updateId, phase },
          }),
        );
        if (!result.requested) {
          throw new RpcCallError(
            "UNAVAILABLE",
            `${identity.participantId}: Electron does not own the requested renderer generation`,
            true,
          );
        }
      },
      ...(config.pluginUpdateDeadlines === undefined
        ? {}
        : { deadlines: config.pluginUpdateDeadlines }),
    });
    pluginUpdatesForCleanup = updateManager;
    runtimeDiagnostics = new PluginRuntimeDiagnostics({
      plugins,
      serviceDiagnostic: (pluginId) => serviceHost?.diagnostic(pluginId) ?? null,
      existingCoordinatorFor: (pluginId) => updateManager.existingCoordinatorFor(pluginId),
    });
    runtimeDiagnostics.register(api);
    updateManager.subscribeDiagnostics(() => runtimeDiagnostics.notifyHostChanged());
    updateManager.subscribeRendererRetirements((pluginId, identity) =>
      runtimeDiagnostics.retireRenderer(pluginId, identity),
    );
    new PluginUpdateTransport({
      coordinatorFor: (pluginId) => updateManager.coordinatorFor(pluginId),
      acquireSource: async (request) => await updateManager.acquireSource(request),
      releaseSource: async (request) => await updateManager.releaseSource(request),
      retireRenderer: async (pluginId, identity) =>
        await updateManager.retireRenderer(pluginId, identity),
    }).register(api);
    // P8b (ESP §8.4) — approved module URLs. The safe projection carries no
    // filesystem path, so it rides the same principals as the registry snapshot
    // the renderer already holds.
    api.register("plugins.modules", async () => await pluginModules.modules());
    // MK-S2 (2026-12-16) — the packs' pictures: a URL per file, no path and no byte, so it rides the same principals
    api.register("plugins.pictures", async () => await pluginModules.pictures());
    // OB-D16 — the stickers, as text: no path rides the answer, so it goes with the registry snapshot's principals
    api.register("plugins.stickers", async () => pluginStickerShelf.read());
    // MK-D9 (built 2026-12-16) — an object taken off the pegboard, or hung again, on every desktop of the account: the
    // install-set's section, written outside undo and audited as a person's act. It changes no plugin and no object on a
    // desk. An object no discovered pack declares is refused; the answer is the snapshot that says the move.
    api.register("plugins.pegboard.set", async (ctx, params) => {
      const parsed = PluginsPegboardSetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { object, on }", false);
      const { object, on } = parsed.data;
      if (!plugins.list().some((row) => row.contributions.objects.some((o) => o.type === object)))
        throw new RpcCallError("NOT_FOUND", `no plugin declares the object ${object}`, false);
      return await audit.required(
        ctx,
        {
          action: "plugin.pegboard.set",
          target: { kind: "install-set", id: object },
          attrs: { on },
        },
        async () => {
          plugins.setOffPegboard(await settingsDoc.setOnPegboard(object, on, "pegboard"));
          return plugins.snapshot();
        },
        (snapshot) => ({ attrs: { on, offPegboard: snapshot.offPegboard?.length ?? 0 } }),
      );
    });
    // …and its privileged twin. `plugins.serve` is a scope the renderer never
    // holds, and the shell-main gate is on top of it: this is the one method
    // that returns a path, so scope is necessary and not sufficient (§11.2's
    // rule, applied where it matters most).
    api.register("plugins.resolveModule", async (ctx, params) => {
      const parsed = PluginsResolveModuleParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { token }", false);
      if (ctx.transport !== "ws-loopback" || ctx.principal.kind !== "shell-main")
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "module bytes resolve only for the local shell principal (ESP §8.4)",
          false,
        );
      const resolution = await pluginModules.resolve(parsed.data.token);
      // A token whose plugin-local serving identity died is indistinguishable
      // from one that never existed: the caller learns only "not authorized".
      if (resolution === undefined)
        throw new RpcCallError("NOT_FOUND", "no such module token", false);
      return resolution;
    });
    api.register("plugins.openRendererSession", async (ctx, params) => {
      const parsed = PluginsOpenRendererSessionParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { pluginId, manifestHash?, grantGeneration? }",
          false,
        );
      if (
        ctx.transport !== "ws-loopback" ||
        !(
          ctx.principal.kind === "shell-main" ||
          (ctx.principal.kind === "local-token" && ctx.clientKind === "renderer")
        )
      )
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "renderer sessions open only for local renderer/shell principals (§11.2)",
          false,
        );
      const currentRecord = () => {
        const record = plugins.get(parsed.data.pluginId);
        if (!record)
          throw new RpcCallError("NOT_FOUND", `no such plugin: ${parsed.data.pluginId}`, false);
        if (record.state === "invalid")
          throw new RpcCallError("PRECONDITION_FAILED", `${record.id} failed validation`, false, {
            pluginKind: "PLUGIN_INVALID",
          });
        if (record.state === "incompatible")
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            `${record.id} is incompatible with this device`,
            false,
            { pluginKind: "PLUGIN_INCOMPATIBLE" },
          );
        if (!record.enabled)
          throw new RpcCallError("PRECONDITION_FAILED", `${record.id} is disabled`, false, {
            pluginKind: "PLUGIN_DISABLED",
          });
        if (
          parsed.data.manifestHash !== undefined &&
          parsed.data.manifestHash !== record.manifestHash
        )
          throw new RpcCallError("CONFLICT", `manifest hash mismatch for ${record.id}`, false, {
            pluginKind: "PLUGIN_ARTIFACT_MISMATCH",
          });
        if (
          parsed.data.grantGeneration !== undefined &&
          parsed.data.grantGeneration !== record.grantGeneration
        )
          throw new RpcCallError("CONFLICT", `grant generation mismatch for ${record.id}`, false, {
            pluginKind: "PLUGIN_GRANT_GENERATION_MISMATCH",
            expected: parsed.data.grantGeneration,
            actual: record.grantGeneration,
          });
        return record;
      };
      const record = currentRecord();
      // P4: the lease is a PLUGIN-BOUND grant — hello with it derives the
      // {kind:"plugin"} principal, so custom-capability gates bind (D20).
      const tokenId = tokens.reserveTokenId();
      const minted = await audit.required(
        ctx,
        {
          action: "token.plugin_renderer.mint",
          target: { kind: "token", id: tokenId, parentId: record.id },
          attrs: {
            pluginId: record.id,
            manifestHash: record.manifestHash,
            grantGeneration: record.grantGeneration,
            ttlMs: LEASE_TTL_MS,
          },
        },
        () => {
          // The mandatory audit attempt above is asynchronous. Recheck the caller's observation
          // at the exact mint edge so a grant/artifact move during that write cannot mint from a
          // record the caller did not ask for.
          const observed = currentRecord();
          const scopes = projectPluginAuthority(
            "renderer",
            observed.grantedCapabilities,
          ).capabilities.filter((capability): capability is Scope =>
            (SCOPES as readonly string[]).includes(capability),
          );
          return {
            grant: tokens.mint(scopes, `plugin:${observed.id}`, {
              ttlMs: LEASE_TTL_MS,
              pluginId: observed.id,
              tokenId,
            }),
            observed,
          };
        },
        ({ grant, observed }) => ({
          attrs: {
            grantId: grant.tokenId,
            pluginId: observed.id,
            grantGeneration: observed.grantGeneration,
            scopeCount: grant.scopes.length,
            expiresAt: grant.expiresAt ?? Date.now() + LEASE_TTL_MS,
          },
        }),
        ({ grant }) => {
          tokens.revoke(grant.tokenId);
        },
      );
      const result: PluginsOpenRendererSessionResult = {
        token: minted.grant.token,
        scopes: minted.grant.scopes,
        pluginId: minted.observed.id,
        grantGeneration: minted.observed.grantGeneration,
        expiresAt: minted.grant.expiresAt ?? Date.now() + LEASE_TTL_MS,
      };
      return result;
    });
    plugins.on("changed", emitHealth); // plugin counts fold into the aggregated stream

    // -- settings + KV storage (PLUG-P5, §16.2/§16.3): scope:null methods with
    // a HANDLER-ENFORCED caller matrix — plugin principals need storage.self
    // and are always self-scoped; the pane path needs plugins.manage + an
    // explicit pluginId; kv.* is plugin-only. --
    const settingsCaller = (
      ctx: { principal: { kind: string; id?: string; scopes?: string[] } },
      requested: string | undefined,
    ): { pluginId: string; ownerPlugin: boolean } => {
      const principal = ctx.principal as
        | { kind: "plugin"; id: string; scopes: string[] }
        | { kind: "local-token"; tokenId: string; scopes: string[] }
        | { kind: string };
      if (principal.kind === "plugin") {
        const own = principal as { id: string; scopes: string[] };
        if (!own.scopes.includes("storage.self"))
          throw new RpcCallError("FORBIDDEN_SCOPE", "requires storage.self", false);
        if (requested !== undefined && requested !== own.id)
          throw new RpcCallError("FORBIDDEN_SCOPE", "plugin settings are self-scoped", false);
        const record = plugins.get(own.id);
        if (record === undefined || !record.enabled)
          throw new RpcCallError("PRECONDITION_FAILED", `${own.id} is disabled`, false, {
            pluginKind: "PLUGIN_DISABLED",
          });
        return { pluginId: own.id, ownerPlugin: true };
      }
      if (principal.kind === "local-token" || principal.kind === "shell-main") {
        const scopes = (principal as { scopes: string[] }).scopes;
        if (!scopes.includes("plugins.manage"))
          throw new RpcCallError("FORBIDDEN_SCOPE", "requires plugins.manage", false);
        if (requested === undefined)
          throw new RpcCallError("PRECONDITION_FAILED", "pluginId required", false);
        return { pluginId: requested, ownerPlugin: false };
      }
      throw new RpcCallError("FORBIDDEN_SCOPE", "settings are local surfaces", false);
    };
    const kvCaller = (ctx: { principal: { kind: string; id?: string; scopes?: string[] } }) => {
      if (ctx.principal.kind !== "plugin")
        throw new RpcCallError("FORBIDDEN_SCOPE", "kv storage is plugin-only", false);
      const principal = ctx.principal as { id: string; scopes: string[] };
      if (!principal.scopes.includes("storage.self"))
        throw new RpcCallError("FORBIDDEN_SCOPE", "requires storage.self", false);
      const record = plugins.get(principal.id);
      if (record === undefined || !record.enabled)
        throw new RpcCallError("PRECONDITION_FAILED", `${principal.id} is disabled`, false, {
          pluginKind: "PLUGIN_DISABLED",
        });
      return principal.id;
    };
    api.register("storage.settings.get", async (ctx, params) => {
      const parsed = SettingsGetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { pluginId?, key }", false);
      const caller = settingsCaller(ctx, parsed.data.pluginId);
      return settings.get(caller.pluginId, parsed.data.key, { ownerPlugin: caller.ownerPlugin });
    });
    api.register("storage.settings.set", async (ctx, params) => {
      const parsed = SettingsSetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { pluginId?, key, value }", false);
      const caller = settingsCaller(ctx, parsed.data.pluginId);
      // D29′ — provenance rides every write ("who turned this knob")
      await settings.set(
        caller.pluginId,
        parsed.data.key,
        parsed.data.value,
        caller.ownerPlugin ? `plugin:${caller.pluginId}` : "pane",
      );
      return { ok: true };
    });
    api.register("storage.settings.reset", async (ctx, params) => {
      const parsed = SettingsResetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { pluginId?, key }", false);
      const caller = settingsCaller(ctx, parsed.data.pluginId);
      await settings.reset(
        caller.pluginId,
        parsed.data.key,
        caller.ownerPlugin ? `plugin:${caller.pluginId}` : "pane",
      );
      return { ok: true };
    });
    // -- distribution (PLUG-P7, §5.3.1/§22.1): install/uninstall recycle every
    // principal exactly like reload — a new module version never inherits a
    // stale token (§18.3), and an uninstalled plugin's runtime dies whole. --
    const teardownPluginWithResult = async (id: string) => {
      await serviceHost?.stop(id);
      const revoked = tokens.revokeByPlugin(id);
      api.dropPluginConnections(id);
      await processes.killPlugin(id);
      endpoints.withdrawPlugin(id);
      mcp.withdrawPlugin(id);
      return revoked;
    };
    const teardownPlugin = async (id: string): Promise<void> => {
      await teardownPluginWithResult(id);
    };
    // MK-O3 (O3-C, 2026-11-12): the hold on code already running. Whatever refreshes the registry, a plugin newly held
    // is torn down as plugins.disable's is, and one let go that the person wants on starts fresh. It refreshes when the
    // answer to "may community plugins run" moves, here or on another desktop, and after a plugin list read afresh;
    // its first call, now, catches a move that arrived since the second refresh. It writes no record and publishes
    // nothing to your other desktops.
    const communityHold = new CommunityHold({
      plugins,
      allowed: communityAllowed,
      teardown: teardownPlugin,
      restart: (id) => void serviceHost?.restartFresh(id).catch(() => undefined),
      // MK-O3D (C40, 2026-11-14): a move to allowed walks the install set once more, so an
      // entry parked while community plugins were off installs then
      opened: () => void reconciler?.reconcile(),
      logger,
    });
    settingsDoc.on("changed", (event: { section: string }) => {
      if (event.section === "app") void communityHold.switchMoved();
    });
    void communityHold.switchMoved();
    // MK-UC (2026-11-14; James's pick, 2026-11-12 06:08:01Z: "Yes: show the card when an update asks for more") —
    // an update's commit, one road for plugins.install's one press and an update card's commit. Disabled plugins
    // have no runtime authority to coordinate, so one that is off (or held) commits plainly, as an install does, and
    // a failed commit throws its download away; every enabled replacement widens the pointer gap only inside the
    // exact participant barrier (moved here whole from plugins.install, as it was).
    const commitUpdateMove = async (prepared: PreparedRegistryInstall) => {
      const existing = plugins.get(prepared.id);
      if (existing === undefined || !existing.enabled) {
        try {
          await installer.commit(prepared);
        } catch (error) {
          await installer.discard(prepared).catch(() => false);
          throw error;
        }
        const record = plugins.get(prepared.id);
        if (record?.enabled === true && record.service !== "none")
          void serviceHost?.restartFresh(prepared.id).catch(() => undefined);
        return {
          record,
          value: { record: record ?? { id: prepared.id }, revoked: { count: 0, tokenIds: [] } },
        };
      }
      let started: ReturnType<PluginUpdateManager["beginRegistryUpdate"]>;
      try {
        started = updateManager.beginRegistryUpdate({
          runtime: prepared.runtime,
          commitArtifact: async (commitEpoch) => {
            await installer.commit(prepared, commitEpoch);
          },
          discardArtifact: async () => {
            await installer.discard(prepared);
          },
        });
      } catch (error) {
        await installer.discard(prepared).catch(() => false);
        throw error;
      }
      let outcome: Awaited<typeof started.completion>;
      try {
        outcome = await started.completion;
      } catch (error) {
        updateRetirements.delete(started.updateId);
        throw error;
      }
      const revoked = updateRetirements.get(started.updateId) ?? {
        count: 0,
        tokenIds: [],
      };
      updateRetirements.delete(started.updateId);
      if (outcome.outcome !== "committed") {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `${prepared.id}: candidate failed; retained old recovered`,
          true,
          { pluginKind: "PLUGIN_ACTIVATION_FAILED", updateId: started.updateId },
        );
      }
      const record = plugins.get(prepared.id);
      return { record, value: { record: record ?? { id: prepared.id }, revoked } };
    };
    // §16.6, item 440 — an update is a lane act: its road (`existing.enabled`) is read inside the plugin's lane, and
    // the lane is held until its publication settles, so it commits in this desktop's acts' order. The price: a
    // walk of this plugin waits for the whole update, the barrier's restart included
    const commitUpdate = async (prepared: PreparedRegistryInstall) => {
      const lane = reconciler;
      if (lane === null) return (await commitUpdateMove(prepared)).value;
      return await lane.localAct(prepared.id, "install", () => commitUpdateMove(prepared));
    };
    // MK-UC (the review's fix, 2026-11-14): an update card's Update, which can come fifteen minutes after its
    // download. The candidate's row was read from this desktop's records at prepare, and the barrier mints the
    // candidate's leases from it, starts its service by it, and holds the live row to it once the pointer moves
    // (`plugin-update-manager.ts`, `plugin-modules.ts` promote). So it is read again here, from the same verified
    // folder, with the signed entry's display copies prepare carried, and the records as they stand now. A card
    // whose plugin changed (`updateCardMoved`: another version taken, its manifest not the pinned one, or the
    // update now able to do something the card didn't name) changes nothing: its download is thrown away, and the
    // door says so in §9's words. A power turned off, or the plugin turned off or on, is in the row read now.
    const commitUpdateCard = async (prepared: PreparedRegistryInstall, card: UpdateCardBasis) => {
      const shown = prepared.runtime.record.registry;
      let runtime: PreparedRegistryInstall["runtime"];
      try {
        runtime = await plugins.inspectRegistryCandidate({
          pluginId: prepared.id,
          root: prepared.artifact.root,
          artifactSha256: prepared.artifact.artifactSha256,
          signed: {
            ...(shown?.rung !== undefined ? { rung: shown.rung } : {}),
            ...(shown?.publisherName !== undefined ? { publisherName: shown.publisherName } : {}),
          },
        });
      } catch (error) {
        await installer.discard(prepared).catch(() => false);
        throw error;
      }
      const live = plugins.get(prepared.id);
      const moved = updateCardMoved(card, live, runtime.record, prepared.pinnedManifestHash);
      if (moved !== null) {
        await installer.discard(prepared).catch(() => false);
        logger.info(
          "fieldd.plugin_install.update_card_moved",
          "An update card's plugin changed before its Update; nothing changed",
          { pluginId: prepared.id, moved },
        );
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "This plugin changed before you pressed Update. Press Update again.",
          false,
          { reasonCode: UPDATE_CARD_MOVED },
        );
      }
      return await commitUpdate({ ...prepared, runtime });
    };
    // MK-O3D (N26; MK-2c left it "for MK-4"): an install door the community switch refuses audits its outcome as
    // `denied`, with the switch's own reason code, as the switch's setter audits a refused ON (MK-2a); any other
    // failure is `failed` by its kind, as before. The refusal leaves the effect as a value, so the outcome row can say
    // it, and is thrown once that row is written: the caller meets the same refusal. An update whose commit the switch
    // refuses inside the update coordinator is the coordinator's own failure, and says `failed` as before.
    class CommunityRefused {
      constructor(readonly error: RpcCallError) {}
    }
    const requiredInstall = async <T>(
      ctx: CallerContext,
      mutation: AuditMutation,
      effect: () => Promise<T>,
      describe: (value: T) => AuditMutationOutcome,
    ): Promise<T> => {
      const done = await audit.required<T | CommunityRefused>(
        ctx,
        mutation,
        async () => {
          try {
            return await effect();
          } catch (error) {
            const reason = (error as { details?: { reasonCode?: unknown } } | null)?.details;
            if (!(error instanceof RpcCallError) || reason?.reasonCode !== COMMUNITY_SWITCH_CLOSED)
              throw error;
            return new CommunityRefused(error);
          }
        },
        (value) =>
          value instanceof CommunityRefused
            ? { outcome: "denied", reasonCode: COMMUNITY_SWITCH_CLOSED }
            : describe(value),
      );
      if (done instanceof CommunityRefused) throw done.error;
      return done;
    };
    api.register("plugins.install", async (ctx, params) => {
      const parsed = PluginsInstallParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id, version? }", false);
      const upgrading = parsed.data.id !== undefined && plugins.get(parsed.data.id) !== undefined;
      const targetId = parsed.data.id ?? "sideload-request";
      const result = await requiredInstall(
        ctx,
        {
          action: upgrading ? "plugin.update" : "plugin.install",
          target: { kind: "plugin", id: targetId },
          attrs: {
            requestedVersion: parsed.data.version ?? "latest",
            source: parsed.data.artifactPath === undefined ? "registry" : "sideload",
          },
        },
        async () => {
          const existing = parsed.data.id === undefined ? undefined : plugins.get(parsed.data.id);
          // First installs have no runtime authority to coordinate, and keep the compatibility wrapper
          if (existing === undefined) {
            const { id } = await installer.install(parsed.data);
            const record = plugins.get(id);
            if (record?.enabled === true && record.service !== "none")
              void serviceHost?.restartFresh(id).catch(() => undefined);
            if (record !== undefined) void reconciler?.publish(record, "install");
            return { record: record ?? { id }, revoked: { count: 0, tokenIds: [] } };
          }

          const prepared = await installer.prepare(parsed.data);
          // MK-UC: an update that can do more than the version you have asks first, on its card
          // (plugins.install.prepare with `update`), so this one press takes only an update that asks for nothing
          // new. Its download is thrown away and nothing moves. The log says how many powers, never which. A slot
          // the store reused was there before this press (a card's own download among them), so it is left as found.
          const asksFor = updateAsksFor(
            plugins.get(prepared.id) ?? existing,
            prepared.runtime.record,
          );
          if (asksFor.length > 0) {
            if (!prepared.artifact.reused) await installer.discard(prepared).catch(() => false);
            logger.info(
              "fieldd.plugin_install.update_asks_more",
              "An update that asks for more was refused at the one press",
              { pluginId: prepared.id, asksForCount: asksFor.length },
            );
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              "This update can do more than the version you have. Update it from Plugins.",
              false,
              { reasonCode: UPDATE_ASKS_MORE },
            );
          }
          return await commitUpdate(prepared);
        },
        ({ record, revoked }) => {
          const installed = record as {
            id: string;
            version?: string;
            source?: string;
            manifestHash?: string;
            registry?: { artifactSha256?: string; publisher?: string };
          };
          return {
            attrs: {
              version: installed.version ?? "unknown",
              source: installed.source ?? "registry",
              manifestHash: installed.manifestHash ?? "unknown",
              artifactSha256: installed.registry?.artifactSha256 ?? "unknown",
              publisher: installed.registry?.publisher ?? "unknown",
              revokedGrantCount: revoked.count,
              revokedGrantIds: revoked.tokenIds,
            },
          };
        },
      );
      return result.record;
    });
    // MK-O2 (2026-11-12) — the install card's doors (DESIGN.md §8 "Every install asks first"). prepare downloads,
    // verifies and stages a plugin this desktop does not have, holds it for its card, and answers its row; commit
    // installs what the card showed; discard throws it away. Each is audited with ids, fields and reason codes
    // alone. An update keeps plugins.install's one press, and an install arriving from another desktop shows no
    // card (the reconciler calls the installer itself). commit and discard take their card only inside the effect,
    // once the attempt row is written: an audit that fails before any effect leaves the card waiting.
    // *Corrected 2026-11-14 (MK-UC; James's pick, 2026-11-12 06:08:01Z: "Yes: show the card when an update asks for
    // more"):* an update keeps the one press only when it asks for nothing new. prepare with `update` downloads a
    // newer version of a plugin this desktop has, holds it for its card the same way, and answers what it asks for;
    // an update card's commit is held to what the card was read against and then takes `commitUpdate`'s road
    // (`commitUpdateCard`), and its audit rows say plugin.update.
    const installCards = new InstallCards((prepared) => installer.discard(prepared));
    api.register("plugins.install.prepare", async (ctx, params) => {
      const parsed = PluginsInstallPrepareParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id, version?, update? }", false);
      const { id, version } = parsed.data;
      const update = parsed.data.update === true;
      return await requiredInstall(
        ctx,
        {
          action: update ? "plugin.update.prepare" : "plugin.install.prepare",
          target: { kind: "plugin", id },
          attrs: { requestedVersion: version ?? "latest", source: "registry" },
        },
        async (): Promise<PluginsInstallPrepareResult> => {
          const installed = plugins.get(id);
          if (!update && installed !== undefined)
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              "This plugin is already installed.",
              false,
            );
          // MK-UC: an update's card is for a plugin this desktop has
          if (update && installed === undefined)
            throw new RpcCallError("PRECONDITION_FAILED", "This plugin isn't installed.", false);
          const prepared = await installer.prepare({
            id,
            ...(version !== undefined ? { version } : {}),
          });
          const record = prepared.runtime.record;
          // MK-UC: read against the row as it stands once the download is staged, so a power turned off meanwhile
          // stays off
          const now = plugins.get(id) ?? installed;
          const asks =
            update && now !== undefined
              ? { from: now.version, asksFor: updateAsksFor(now, record) }
              : undefined;
          // MK-UC (the review's fix, 2026-11-14): an update's card keeps what it was read against, the version
          // you have and the powers it names, for its Update to hold the plugin to (`commitUpdateCard`)
          const basis: UpdateCardBasis | undefined =
            asks !== undefined && now !== undefined
              ? {
                  installRevision: now.installRevision,
                  manifestHash: now.manifestHash,
                  asksFor: asks.asksFor,
                }
              : undefined;
          const candidate = await installCards.hold(
            prepared,
            basis !== undefined ? { update: basis } : {},
          );
          return { candidate, record, ...(asks !== undefined ? { update: asks } : {}) };
        },
        (answer) => ({
          attrs: {
            candidate: answer.candidate,
            version: answer.record.version,
            manifestHash: answer.record.manifestHash,
            artifactSha256: answer.record.registry?.artifactSha256 ?? "unknown",
            // MK-UC: what an update asks for is recorded by count, never as a list
            ...(answer.update !== undefined
              ? { from: answer.update.from, asksForCount: answer.update.asksFor.length }
              : {}),
          },
        }),
      );
    });
    api.register("plugins.install.commit", async (ctx, params) => {
      const parsed = PluginsInstallCommitParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { candidate }", false);
      const { candidate } = parsed.data;
      const waiting = installCards.peek(candidate);
      // MK-UC: an update's card commits on the update's road, audited as plugins.install's update is, and is
      // held to what it was read against first (`commitUpdateCard`)
      const card = installCards.updateBasis(candidate);
      const update = card !== undefined;
      const result = await requiredInstall(
        ctx,
        {
          action: update ? "plugin.update" : "plugin.install",
          target: { kind: "plugin", id: waiting?.id ?? "unknown-candidate" },
          attrs: { candidate, source: "registry", card: true },
        },
        async () => {
          const prepared = installCards.take(candidate);
          if (prepared === undefined)
            throw new RpcCallError(
              "NOT_FOUND",
              "This install took too long. Press Install again.",
              false,
            );
          if (card !== undefined) return await commitUpdateCard(prepared, card);
          const move = async () => {
            try {
              await installer.commit(prepared);
            } catch (error) {
              await installer.discard(prepared).catch(() => false);
              throw error;
            }
            const record = plugins.get(prepared.id);
            if (record?.enabled === true && record.service !== "none")
              void serviceHost?.restartFresh(prepared.id).catch(() => undefined);
            return {
              record,
              value: { record: record ?? { id: prepared.id }, revoked: { count: 0, tokenIds: [] } },
            };
          };
          // §16.6, item 440 — a lane act, held until its publication settles
          const lane = reconciler;
          if (lane === null) return (await move()).value;
          return await lane.localAct(prepared.id, "install", move);
        },
        ({ record, revoked }) => {
          const installed = record as {
            version?: string;
            manifestHash?: string;
            registry?: { artifactSha256?: string; publisher?: string };
          };
          return {
            attrs: {
              version: installed.version ?? "unknown",
              manifestHash: installed.manifestHash ?? "unknown",
              artifactSha256: installed.registry?.artifactSha256 ?? "unknown",
              publisher: installed.registry?.publisher ?? "unknown",
              // MK-UC: an update's commit names the grants it revoked, as plugins.install's update does
              ...(update
                ? { revokedGrantCount: revoked.count, revokedGrantIds: revoked.tokenIds }
                : {}),
            },
          };
        },
      );
      return result.record;
    });
    api.register("plugins.install.discard", async (ctx, params) => {
      const parsed = PluginsInstallDiscardParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { candidate }", false);
      const { candidate } = parsed.data;
      const waiting = installCards.peek(candidate);
      // MK-UC: an update card's Cancel leaves the version you have: the store never removes the folder its
      // pointer selects (`plugin-artifact-store.ts`, `discard`)
      const update = installCards.isUpdate(candidate);
      return await audit.required(
        ctx,
        {
          action: update ? "plugin.update.cancel" : "plugin.install.cancel",
          target: { kind: "plugin", id: waiting?.id ?? "unknown-candidate" },
          attrs: { candidate },
        },
        async () => {
          const prepared = installCards.take(candidate);
          if (prepared !== undefined) await installer.discard(prepared).catch(() => false);
          return { discarded: prepared !== undefined };
        },
        ({ discarded }) => ({ attrs: { discarded } }),
      );
    });
    api.register("plugins.uninstall", async (ctx, params) => {
      const parsed = PluginsUninstallParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { id, removeData? }", false);
      const before = plugins.get(parsed.data.id);
      await audit.required(
        ctx,
        {
          action: "plugin.uninstall",
          target: { kind: "plugin", id: parsed.data.id },
          attrs: {
            removeData: parsed.data.removeData === true,
            source: before?.source ?? "unknown",
            manifestHash: before?.manifestHash ?? "unknown",
            artifactSha256: before?.registry?.artifactSha256 ?? "unknown",
          },
        },
        async () => {
          // PK-6 (2026-12-16): a first desk is made from it, so nothing removes it; refused before anything is torn down
          if (isAlwaysInstalled(parsed.data.id))
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              `${before?.title ?? parsed.data.id} is always installed: it cannot be removed`,
              false,
            );
          // Item 333 (2026-11-19): nothing of it is here, but the install set still names it from the plugin list (an
          // entry parked here): the person's Remove… takes it off every desktop, and nothing here is torn down
          if (
            before === undefined &&
            reconciler !== null &&
            (await reconciler.forgetParked(parsed.data.id, "uninstall"))
          )
            return { count: 0, tokenIds: [] };
          const move = async () => {
            const revoked = await teardownPluginWithResult(parsed.data.id);
            await installer.uninstall(parsed.data.id, parsed.data.removeData === true);
            runtimeDiagnostics.retirePlugin(parsed.data.id);
            return revoked;
          };
          // §16.6 — everywhere; item 441 — the act holds the plugin's lane until its removal settles
          const lane = reconciler;
          if (lane === null) return await move();
          return await lane.uninstallAct(parsed.data.id, "uninstall", move);
        },
        (revoked) => ({
          attrs: {
            removeData: parsed.data.removeData === true,
            revokedGrantCount: revoked.count,
            revokedGrantIds: revoked.tokenIds,
          },
        }),
      );
      return { ok: true };
    });
    api.register("plugins.updates.check", () => installer.updatesCheck());
    // MK-2b (2026-11-11, MK-D5): get answers at once from the held list and never reads; refresh is the read,
    // audited with the state it ended in and how many plugins it lists (never a URL or a key)
    api.register("plugins.catalog.get", () => catalog.get());
    api.register("plugins.catalog.refresh", (ctx) =>
      audit.required(
        ctx,
        { action: "plugin.catalog.refresh", target: { kind: "plugin-registry", id: "catalog" } },
        async () => {
          const read = await catalog.refresh();
          // MK-O3 (O3-C): a list read afresh can move a plugin between community and VibeField's own
          if (read.state === "ready") void communityHold.refresh();
          return read;
        },
        (read) => ({ attrs: { state: read.state, count: read.plugins.length } }),
      ),
    );

    // D29′ — the undo surface. A USER affordance: pane-only in v1 (plugin
    // principals refused honestly; per-section stacks are a later
    // refinement). The doc enforces law 2 — install-set/grants never move.
    api.register("storage.settings.undo", (ctx, _params) => {
      manageCaller(ctx);
      return settings.undoUser();
    });
    api.register("storage.settings.redo", (ctx, _params) => {
      manageCaller(ctx);
      return settings.redoUser();
    });
    api.registerSubscription("storage.settings.subscribe", async (ctx, params, emit) => {
      const parsed = SettingsSubscribeParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { pluginId? }", false);
      const caller = settingsCaller(ctx, parsed.data.pluginId);
      const fn = (snap: { pluginId: string }) => {
        if (snap.pluginId === caller.pluginId) emit(snap);
      };
      settings.on("changed", fn);
      // Item 482 (2026-11-16) — the listener goes on before the snapshot's read, so a change
      // between the two is never lost. A snapshot that throws (NOT_FOUND for a plugin the
      // service does not know) takes it off again: the door installs nothing for a refused ask,
      // so a listener left here stayed on the service for as long as the daemon ran.
      const snapshot = await settings.snapshot(caller.pluginId).catch((error: unknown) => {
        settings.off("changed", fn);
        throw error;
      });
      return {
        snapshot,
        dispose: () => settings.off("changed", fn),
      };
    });
    // D29′ app-section preferences — and every settings.manage door since
    // (the link, the setup ledger). The method registry supplies the
    // settings.manage capability gate; this additional caller-kind check is
    // restrict-only, keeping a copied token from turning a plugin worker or
    // debug client into a desktop settings principal.
    const requireDesktopCaller = (ctx: {
      principal: { kind: string };
      clientKind?: string;
    }): void => {
      if (
        !(
          ctx.principal.kind === "shell-main" ||
          (ctx.principal.kind === "local-token" && ctx.clientKind === "renderer")
        )
      ) {
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          "this door requires a trusted desktop caller (the shell or a window)",
          false,
        );
      }
    };
    const storageReport = storageReports(config.dataDir, config.storage);
    api.register("storage.capacity", (ctx, params) => {
      requireDesktopCaller(ctx);
      if (!StorageUsageParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return storageReport.capacity();
    });
    api.register("storage.usage", (ctx, params) => {
      requireDesktopCaller(ctx);
      if (!StorageUsageParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected {}", false);
      return storageReport.usage();
    });
    // What one part of that report lists under its tiles, asked when its page opens.
    const readStorageDetail = storageDetail(config.dataDir, {
      agents: () => agents.profiles.folders(),
      ...(config.storage ? { homes: config.storage } : {}),
      // The boards a window may open here, as `doc.list` answers them.
      boards: () =>
        docs
          .list()
          .filter((board) => board.system !== true)
          .map((board) => board.docId),
      // What each published app and page keeps is the publishing service's to say: null until it is up.
      apps: async () => (await publishRef?.usage()) ?? null,
      // An app's saved data is listed for the apps this desktop publishes; a page keeps none.
      appData: async () => {
        const apps = publishRef?.list({ by: "person", profiles: [] });
        if (!apps) return null;
        return appData.store.sizes(apps.filter((app) => app.kind !== "page").map((app) => app.id));
      },
    });
    api.register("storage.detail", (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = StorageDetailParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { part }", false);
      return readStorageDetail(parsed.data.part);
    });
    // Clear cache, fieldd's half: each kind is its owner's to clear, and an owner removes only what it can show is
    // idle. The browser's cache is the shell's. The record of the act is best effort: a clear is how a full drive
    // gets room again, so a ledger that cannot take a line never refuses it, and nothing of the person's goes.
    /** A page an open share serves is held by that share, whatever its own serve says. */
    const sharedPage = (appId: string): boolean =>
      (sharesRef?.board().shares ?? []).some(
        (share) => share.target.kind === "page" && share.target.appId === appId,
      );
    const clearStorageCache = storageCacheClear(
      {
        previews: previewsCache({
          made: async () => madeAppsRef?.clearPreviews(),
          pictures: () =>
            (artifactsRef?.statuses() ?? []).filter((row) => row.previewRevision !== undefined)
              .length,
          stills: join(config.dataDir, ...LAYOUT.PAGES_STILLS_DIR),
        }),
        "captured-pages": async () => madeAppsRef?.clearIdle(sharedPage),
        temporary: temporaryFiles({
          aside: () => sparkHistory.clearAside(),
          ...(config.storage
            ? {
                check: config.storage.checkOwners,
                inUse: [config.storage.boards.arriving, config.storage.history.scratchRoot],
              }
            : {}),
        }),
        diagnostics: logsAndReports({
          keepers: [() => vitalsIncidents.clear(), () => vitalsProfiler.clear()],
          // What the shell wrote under `crash/` is the shell's to clear: it stays, and is said to have stayed.
          left: [join(config.dataDir, ...LAYOUT.CRASH_DIR)],
        }),
      },
      () => storageReport.cleared(),
    );
    api.register("storage.cache.clear", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = StorageCacheClearParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { kinds }", false);
      const { kinds } = parsed.data;
      let done: StorageCacheClearResult | undefined;
      const clear = async () => {
        done = await clearStorageCache(kinds);
        return done;
      };
      try {
        return await audit.required(
          ctx,
          { action: "storage.cache.clear", target: { kind: "storage-cache", id: kinds.join("+") } },
          clear,
          (result) => ({
            attrs: Object.fromEntries(result.cleared.map((row) => [row.kind, row.state])),
          }),
        );
      } catch (error) {
        if (!(error instanceof AuditUnavailableError)) throw error;
        return done ?? (await clear());
      }
    });
    // UA-3 — the user's tailscale link (spec §7.1): trusted-desktop posture,
    // identical to the app-preference rows below. Unlink is identity
    // retirement — audited attempt-before-effect, and there is no rollback:
    // a retired node key cannot be un-retired, only relinked fresh.
    api.register("user.link.get", (ctx) => {
      requireDesktopCaller(ctx);
      return links.status();
    });
    api.registerSubscription("user.link.subscribe", (ctx, _params, emit) => {
      requireDesktopCaller(ctx);
      const fn = (status: unknown) => emit(status);
      links.on("changed", fn);
      return { snapshot: links.status(), dispose: () => links.off("changed", fn) };
    });
    // UA-P-0a (D1) — the LINK ACT. Audited beside unlink because it is the
    // same kind of event from the other side: this is the moment a desktop
    // stops being a default local account and asks for a tailnet identity, and
    // every mesh surface it will ever open descends from it.
    //
    // TS-1 (P7) — an auth key may ride the ask, for a machine with no browser.
    // It goes to the floor on the one `native.mesh.start` and nowhere else: the
    // audit records how the link was asked for, never the key.
    api.register("user.link.begin", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = UserLinkBeginParams.safeParse(params ?? {});
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "user.link.begin takes {authKey?, sendLogs?}: an auth key is a non-empty string",
          false,
        );
      }
      const authKey = parsed.data.authKey;
      // TS-D16 — a capture begun again with "Send logs on this network"
      const sendLogs = parsed.data.sendLogs === true;
      return audit.requiredSystem(
        {
          action: "user.link.begin",
          target: { kind: "mesh", id: "tailnet-link" },
        },
        () =>
          links.begin({
            ...(authKey !== undefined ? { authKey } : {}),
            ...(sendLogs ? { sendLogs } : {}),
          }),
        (result) => ({
          attrs: {
            linkState: result.linkState,
            signIn: authKey !== undefined ? "auth_key" : "browser",
            sendLogs,
          },
        }),
      );
    });
    // TS-1 — the capture's way out, and the signed-out link's way back. Audited
    // beside begin, as the same family of act.
    api.register("user.link.cancel", async (ctx) => {
      requireDesktopCaller(ctx);
      return audit.requiredSystem(
        {
          action: "user.link.cancel",
          target: { kind: "mesh", id: "tailnet-link" },
        },
        () => links.cancel(),
        (result) => ({ attrs: { linkState: result.linkState } }),
      );
    });
    api.register("user.link.renew", async (ctx) => {
      requireDesktopCaller(ctx);
      return audit.requiredSystem(
        {
          action: "user.link.renew",
          target: { kind: "mesh", id: "tailnet-link" },
        },
        () => links.renew(),
        (result) => ({ attrs: { linkState: result.linkState } }),
      );
    });
    // TS-D14 — the device is signed out of its tailnet before the identity is
    // archived; the audit says whether Tailscale took the sign-out.
    api.register("user.link.unlink", async (ctx) => {
      requireDesktopCaller(ctx);
      return audit.requiredSystem(
        {
          action: "user.link.unlink",
          target: { kind: "mesh", id: "tailnet-link" },
        },
        () => links.unlink(),
        (result) => ({ attrs: { retired: result.retired, signedOut: result.signedOut === true } }),
      );
    });
    // TS-D16 (ruled A) — "Send logs on this network" for the standing link, on
    // or off. Audited: it changes what this desktop tells Tailscale, whose
    // default here is nothing (TS-D15).
    api.register("user.link.logs", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = UserLinkLogsParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "user.link.logs takes {send: boolean}",
          false,
        );
      }
      const { send } = parsed.data;
      return audit.requiredSystem(
        {
          action: "user.link.logs",
          target: { kind: "mesh", id: "tailnet-link" },
        },
        () => links.logs(send),
        (result) => ({ attrs: { send, linkState: result.linkState } }),
      );
    });
    // TS-3b (P9, TS-D17 A) — the person's own name for THIS device, or null
    // for the computer's. A longer name is refused with its count, never
    // clipped; the audit says whether it was a reset, never the name itself
    // (a name is a person's words).
    api.register("device.rename", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = DeviceRenameParams.safeParse(params);
      if (!parsed.success) {
        const raw = (params as { name?: unknown } | null | undefined)?.name;
        const length = typeof raw === "string" ? raw.trim().length : null;
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          length === 0
            ? "a device name can't be empty"
            : length !== null && length > DEVICE_LIMITS.NAME_CHARS
              ? `a device name is at most ${DEVICE_LIMITS.NAME_CHARS} characters (this one is ${length})`
              : "expected { name: string (1–128 characters) | null }",
          false,
        );
      }
      const name = parsed.data.name;
      return audit.requiredSystem(
        { action: "device.rename", target: { kind: "device", id: "self" } },
        () => devices.rename(name),
        () => ({ attrs: { reset: name === null } }),
      );
    });
    const appPreferencesSnapshot = async () =>
      effectiveAppPreferences(await settingsDoc.appValues());
    api.register("storage.appPreferences.get", async (ctx, _params) => {
      requireDesktopCaller(ctx);
      return appPreferencesSnapshot();
    });
    api.register("storage.appPreferences.set", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = AppPreferenceSetParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError("PRECONDITION_FAILED", APP_PREFERENCE_SET_EXPECTED, false);
      }
      if (parsed.data.key === APP_PREFERENCE_KEYS.COMMUNITY_PLUGINS) {
        // MK-2a (D4, VF-PM 2026-11-11 08:48:07Z, 09:09:35Z): until the slice that draws the switch
        // (MK-4) opens it, this door refuses an ON, so no ON comes through it before the guard
        // exists. An OFF is the safe direction and passes: an ON that reached the doc another
        // way (a sync, a write of the file) can still be turned off here. Every ask is audited,
        // its refusal included (S2): the key, the value asked and the caller's kind; the actor
        // is the ledger's own (a token's id, never the token).
        // MK-2c (2026-11-11): the refusal reads the one guard the install gate reads too
        const refusedOn = parsed.data.value === true && !COMMUNITY_SWITCH_DRAWN;
        await audit.required(
          ctx,
          {
            action: "plugin.community.set",
            target: { kind: "app-preference", id: parsed.data.key },
            attrs: {
              preference: parsed.data.key,
              value: parsed.data.value,
              principalKind: ctx.principal.kind,
              clientKind: ctx.clientKind ?? "unstated",
            },
          },
          async () => {
            if (refusedOn) return;
            await settingsDoc.setAppValue(
              parsed.data.key,
              parsed.data.value,
              ctx.clientKind === "shell-main" ? "shell" : "pane",
            );
          },
          () => (refusedOn ? { outcome: "denied", reasonCode: "COMMUNITY_SWITCH_CLOSED" } : {}),
        );
        if (refusedOn) {
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            "community plugins can't be turned on in this build",
            false,
          );
        }
        return { ok: true };
      }
      await settingsDoc.setAppValue(
        parsed.data.key,
        parsed.data.value,
        ctx.clientKind === "shell-main" ? "shell" : "pane",
      );
      return { ok: true };
    });
    api.registerSubscription("storage.appPreferences.subscribe", async (ctx, _params, emit) => {
      requireDesktopCaller(ctx);
      let disposed = false;
      const onChanged = (event: { section: string; pluginId?: string }) => {
        if (
          event.section === "app" ||
          (event.section === "settings" && event.pluginId === undefined)
        ) {
          void appPreferencesSnapshot().then(
            (snapshot) => {
              if (!disposed) emit(snapshot);
            },
            (error) =>
              logger.error(
                "fieldd.app_preferences.snapshot_failed",
                "The app preference stream could not refresh its snapshot",
                error,
              ),
          );
        }
      };
      settingsDoc.on("changed", onChanged);
      // Item 482 (2026-11-16) — as `storage.settings.subscribe`: on before the read, so no
      // change between them is lost, and off again (with no refresh to emit) if the read throws.
      const snapshot = await appPreferencesSnapshot().catch((error: unknown) => {
        disposed = true;
        settingsDoc.off("changed", onChanged);
        throw error;
      });
      return {
        snapshot,
        dispose: () => {
          disposed = true;
          settingsDoc.off("changed", onChanged);
        },
      };
    });
    // MK-O3D (2026-11-14; James's MK-O1 pick B) — the community statement's mark: whether THIS desktop has shown it
    // (`plugin-community-statement.ts`), a file of fieldd's own that never syncs and never enters the settings doc.
    // The switch's trusted-desktop posture; marking is audited, as every ask of the switch is. Nothing here reads the
    // mark to decide anything: the switch is the fence.
    const communityStatement = new CommunityStatementMark(config.dataDir);
    api.register("plugins.community.statement.get", async (ctx) => {
      requireDesktopCaller(ctx);
      return { shownHere: await communityStatement.shownHere() };
    });
    api.register("plugins.community.statement.shown", async (ctx) => {
      requireDesktopCaller(ctx);
      await audit.required(
        ctx,
        {
          action: "plugin.community.statement",
          target: { kind: "device", id: "self" },
          attrs: { principalKind: ctx.principal.kind, clientKind: ctx.clientKind ?? "unstated" },
        },
        () => communityStatement.markShown(),
      );
      return { shownHere: true };
    });
    // AO-2 — the Setup Assistant's ledger. The same trusted-desktop posture as
    // the preferences above: the wizard writes its answers here, and Settings'
    // "Finish setting up" reads what was put off. Not audited: an answer is a
    // person's place in a setup, never a grant.
    api.register("setup.get", (ctx) => {
      requireDesktopCaller(ctx);
      return setupLedger.snapshot();
    });
    api.registerSubscription("setup.subscribe", (ctx, _params, emit) => {
      requireDesktopCaller(ctx);
      const off = setupLedger.onChange((ledger) => emit(ledger));
      return { snapshot: setupLedger.snapshot(), dispose: off };
    });
    api.register("setup.answer", (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = SetupAnswerParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `expected { step: ${SETUP_STEPS.join("|")}, state: answered|later, imported?: true with storage answered }`,
          false,
        );
      }
      setupLedger.answer(parsed.data.step, parsed.data.state, parsed.data.imported === true);
      return setupLedger.snapshot();
    });
    // CP-1c — the sparks' doors (compose.ts), audited. *Corrected 2026-11-04 (IOS-12a; PC-D7 A, PC-L2): they were
    // `agents.manage`, local, the window's alone (`requireDesktopCaller`). They are `sparks.use`, the person's from any of
    // their screens, every read and act through the phone's home: `admitSparkReader` / `admitSparkActor`
    // (spark-doors.ts) admit the window, the shell and a self phone; a peer daemon only for its own rows on a read
    // (DS-L4) or as the carrier of a forwarded act (DS-L7). A forward never reaches these handlers on the home:
    // ProductApi carries a call whose `device` names another desktop there, and strips this desktop's own.*
    // The home's merges (a list's `mesh` scope, the phone's) ask each self peer through the index mesh, by search's
    // rules. The Mac's Chat lists `local`, as it always has.
    const homeAsk: DesktopAsk = {
      get self() {
        return devicesForAgents?.currentDeviceId() ?? "local";
      },
      peers: () => indexMesh?.peerDevices() ?? [],
      ask: (device, method, params) =>
        indexMesh !== null
          ? indexMesh.ask(device, method, params)
          : Promise.resolve({
              answered: false as const,
              source: { device, state: "timeout" },
            }),
    };
    /** A peer's rows, each read on its own (the tolerant reader); undefined: its answer holds no such list. */
    const peerRows =
      <Row>(member: string, parse: (value: unknown) => { success: boolean; data?: Row }) =>
      (value: unknown): (Row | undefined)[] | undefined => {
        const list =
          typeof value === "object" && value !== null
            ? (value as Record<string, unknown>)[member]
            : undefined;
        if (!Array.isArray(list)) return undefined;
        return list.map((row) => {
          const read = parse(row);
          return read.success ? read.data : undefined;
        });
      };
    api.register("compose.sparks.list", async (ctx, params) => {
      const reader = admitSparkReader(ctx, "compose.sparks.list");
      const parsed = ComposeSparksListParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { scope?: local|mesh }", false);
      const own = sparks.list();
      // `local` (the Mac's Chat, as it has always listed) and every peer daemon: this desktop's own
      if (reader === "own" || parsed.data.scope !== "mesh")
        return { sparks: own.map((spark) => ({ ...spark, device: homeAsk.self })) };
      const merged = await mergeAtHome({
        own,
        method: "compose.sparks.list",
        ask: homeAsk,
        rows: peerRows("sparks", (row) => SparkSummary.safeParse(row)),
      });
      return { sparks: merged.rows, desktops: merged.desktops };
    });
    // Hatch stays `local` (PC-D8 A): a spark is made on the desktop the call reaches, the phone's home; the registry's
    // locality gate refuses a peer daemon before this runs.
    api.register("compose.sparks.hatch", async (ctx, params) => {
      admitSparkActor(ctx, "compose.sparks.hatch");
      const parsed = ComposeSparksHatchParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { name, face: { seed }, agent, modelSelection?, profiles, thinksUnder }, thinking under one of its profiles",
          false,
        );
      const ask = parsed.data;
      return await audit.required(
        ctx,
        {
          action: "compose.spark.hatch",
          target: { kind: "spark", id: "pending" },
          attrs: {
            agent: ask.agent,
            profiles: ask.profiles.join(","),
            thinksUnder: ask.thinksUnder,
          },
        },
        async () => ({
          spark: { ...(await sparks.hatch(ask, ctx.principal)), device: homeAsk.self },
        }),
        (result) => ({ outcome: "succeeded", attrs: { spark: result.spark.id } }),
      );
    });
    api.register("compose.sparks.open", async (ctx, params) => {
      admitSparkActor(ctx, "compose.sparks.open");
      const parsed = ComposeSparksOpenParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { spark, device? }", false);
      const id = parsed.data.spark;
      return await audit.required(
        ctx,
        { action: "compose.spark.open", target: { kind: "spark", id } },
        async () => ({
          spark: { ...(await sparks.open(id, ctx.principal)), device: homeAsk.self },
        }),
        () => ({ outcome: "succeeded" }),
      );
    });
    // IOS-12a (PC-D3 A) — your words to a spark: into its session's input queue as yours and unmarked, the spark woken
    // first when it sleeps, the answer the send's receipt. The same request id again reads that receipt (a retry
    // over a dropped leg queues nothing twice); one in flight is joined. The words are never audited, only their
    // length.
    const saysInFlight = new Map<string, Promise<ComposeSparksSayResult>>();
    api.register("compose.sparks.say", async (ctx, params) => {
      admitSparkActor(ctx, "compose.sparks.say");
      const parsed = ComposeSparksSayParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { spark, text, requestId, device? }: text of 1 to 32,000 characters and a request id of 8 to 64 letters, digits, _ or -",
          false,
        );
      const { spark, text, requestId } = parsed.data;
      const inFlight = saysInFlight.get(requestId);
      if (inFlight !== undefined) return await inFlight;
      const kept = sayReceipts.receipt(spark, requestId);
      if (kept !== undefined)
        return {
          spark,
          requestId,
          queued: true,
          state: kept.state,
          ...(kept.position !== undefined ? { position: kept.position } : {}),
        } satisfies ComposeSparksSayResult;
      const say = audit
        .required(
          ctx,
          {
            action: "compose.spark.say",
            target: { kind: "spark", id: spark },
            attrs: { requestId, chars: text.length },
          },
          async (): Promise<ComposeSparksSayResult> => {
            const before = sparks.list().find((one) => one.id === spark)?.session;
            const awake = await sparks.open(spark, ctx.principal);
            const runtimeRunId = awake.session?.runtimeRunId;
            // CP-5c — a run a restart left held reads live, and was continued in a new one for these words
            const asleep = before?.live !== true || before.runtimeRunId !== runtimeRunId;
            if (runtimeRunId === undefined)
              throw new RpcCallError(
                "UNAVAILABLE",
                "the spark has no session to take your words yet",
                true,
                { service: "compose", state: "no-session" },
              );
            const { id, position } = inputs.enqueue(runtimeRunId, text, { kind: "you" }, requestId);
            sayReceipts.queued(requestId, spark, id);
            // TH-1 — your words in the spark's transcript, with their receipt and chips, before any paste of them
            transcriptRecorder.said(spark, runtimeRunId, {
              text,
              input: id,
              requestId,
              state: asleep ? "waking" : "queued",
              chips: parsed.data.chips,
            });
            return {
              spark,
              requestId,
              queued: true,
              state: asleep ? "waking" : "queued",
              position,
            };
          },
          (result) => ({ outcome: "succeeded", attrs: { state: result.state } }),
        )
        .finally(() => saysInFlight.delete(requestId));
      saysInFlight.set(requestId, say);
      return await say;
    });
    // TH-1 (TH-Q30 (a′), VF-PM's X2) — a ticket for the spark's transcript, read on the transcript worker's socket and
    // never over this RPC (EL2); a renderer window of this desktop alone (transcripts/tickets.ts). A read: unaudited,
    // as compose.sparks.list is
    // HR-V2 (vfs-6, S17 item 2) — and it says this desktop writes the thread's spine
    api.register("compose.sparks.transcript.openTicket", async (ctx, params) =>
      withSpine(await transcriptTickets.open(ctx, params)),
    );
    // CP-3 — the needs-you queue's doors (compose.ts), beside the sparks'. *Corrected 2026-11-04 (IOS-12a; PC-D4 A,
    // PC-D7 A): they were `agents.manage`, local, the window's alone. They are `sparks.use`, admitted as the spark doors
    // are: the home's needs.list merges every self desktop's queue; needs.subscribe is ONE desktop's queue (this one;
    // the home forwards a subscription whose `device` names another), whole lists at the stream floor; an answer is
    // made where its item is.* The list and its subscription are unaudited reads, as compose.sparks.list is; an answer
    // is audited.
    api.register("needs.list", async (ctx, params) => {
      const reader = admitSparkReader(ctx, "needs.list");
      const parsed = NeedsListParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { scope?: local|mesh }", false);
      // item 172: a queue fieldd could not read at boot refuses, never answers an empty list
      needs.readable();
      const own = needs.list();
      if (reader === "own" || parsed.data.scope !== "mesh")
        return { items: own.map((item) => ({ ...item, device: homeAsk.self })) };
      const merged = await mergeAtHome({
        own,
        method: "needs.list",
        ask: homeAsk,
        rows: peerRows("items", (row) => NeedsItem.safeParse(row)),
      });
      // the open items, oldest asked first, whichever desktop holds them
      const items = merged.rows.sort((a, b) => a.asked.localeCompare(b.asked));
      return { items, desktops: merged.desktops };
    });
    api.registerSubscription("needs.subscribe", (ctx, params, emit) => {
      admitSparkReader(ctx, "needs.subscribe");
      if (!NeedsSubscribeParams.safeParse(params ?? {}).success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { device? }", false);
      needs.readable();
      const door = wholeValueDoor(
        {
          read: () => ({ items: needs.list().map((item) => ({ ...item, device: homeAsk.self })) }),
          onChange: (listener) => needs.onChange(() => listener()),
        },
        emit,
        { onError: streamFrameFailed("needs.subscribe") },
      );
      return { snapshot: door.snapshot, dispose: door.dispose };
    });
    // SP-1e2 (SPE-Q27 (a), SPE-Q40; X2-crews) — one spark's crews, for Chat's crew card: `sparks.use`, admitted as the
    // needs-you doors are, the home forwarding a subscription whose `device` names another desktop; whole lists at the
    // stream floor, re-read at each change of the spark's crews or of a member's row. An unaudited read.
    api.registerSubscription("compose.sparks.crews.subscribe", (ctx, params, emit) => {
      admitSparkReader(ctx, "compose.sparks.crews.subscribe");
      const parsed = ComposeSparksCrewsSubscribeParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { spark, device? }", false);
      const { spark } = parsed.data;
      if (sparks.get(spark) === undefined)
        throw new RpcCallError("NOT_FOUND", "no such spark", false);
      const door = wholeValueDoor(
        {
          read: () => crews.frame(spark, crewWaiting),
          onChange: (listener) =>
            crews.onChange((changed) => {
              if (changed === spark) listener();
            }),
        },
        emit,
        { onError: streamFrameFailed("compose.sparks.crews.subscribe") },
      );
      return { snapshot: door.snapshot, dispose: door.dispose };
    });
    // SA-4 (2026-12-24) — a spark's pin, and this desktop's sparks as their records change (tool-plane/spark-pins.ts)
    registerSparkPinDoors(api, {
      sparks,
      onChange: (listener) => sparkStore.onChange(listener),
      audit,
      self: () => homeAsk.self,
      onFrameFailed: streamFrameFailed("compose.sparks.subscribe"),
    });
    registerObjectDoors(api, {
      objects: deskObjects,
      audit,
      isWindowToken: (tokenId) => windowTokenIds.has(tokenId),
      boardKnown: boardKnownIn(docs),
      // WO-3 (2026-11-27): the stable id a where-made object's home names, never the roster's (it moves at a relink).
      // WO mend A (2026-11-28, A4): only one the data folder keeps; otherwise the doors say UNAVAILABLE
      device: () => devices.durableLocalDeviceId(),
      logger: logger.child({ component: "objects" }),
    });
    api.register("needs.answer", async (ctx, params) => {
      admitSparkActor(ctx, "needs.answer");
      const parsed = NeedsAnswerParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { item, choice, device? }, the choice an act's place among the item's choices",
          false,
        );
      const { item, choice } = parsed.data;
      needs.readable();
      const answered = await audit.required(
        ctx,
        // the act by its place, never the words (CP-L6): an item's words are an agent's
        { action: "needs.answer", target: { kind: "needs-item", id: item }, attrs: { choice } },
        () => needs.answer(item, choice, ctx.principal),
        (r) => ({
          outcome: needsOutcomeOf(r.item.answer) === "failed" ? "failed" : "succeeded",
          attrs: {
            kind: r.item.kind,
            outcome: r.item.answer?.outcome ?? "done",
            told: r.item.answer?.told ?? false,
            // critique 20a: an answer that resumed or started a sleeping spark says which run it woke
            ...(r.woke !== undefined ? { woke: r.woke } : {}),
          },
        }),
      );
      return { item: { ...answered.item, device: homeAsk.self } };
    });
    // notify's carrier (CP3-D5 A): an event, never kept, so the snapshot is empty by design
    api.registerSubscription("needs.notices.subscribe", (ctx, _params, emit) => {
      requireDesktopCaller(ctx);
      const off = needs.onNotice((notice) => emit({ notices: [notice] }));
      return { snapshot: { notices: [] }, dispose: off };
    });
    api.register("setup.moment", (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = SetupMomentParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { moment: <name> or <name>:<key>, state: retired|asked }",
          false,
        );
      }
      setupLedger.moment(parsed.data.moment, parsed.data.state);
      return setupLedger.snapshot();
    });
    api.register("setup.tutorial", (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = SetupTutorialParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { chapter, state: offered|declined|started|finished, step and steps with started alone }",
          false,
        );
      }
      const { chapter, state, step, steps } = parsed.data;
      setupLedger.tutorial(chapter, state, step, steps);
      return setupLedger.snapshot();
    });
    api.register("setup.hide", (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = SetupHideParams.safeParse(params);
      if (!parsed.success) {
        throw new RpcCallError("PRECONDITION_FAILED", "expected { hidden: boolean }", false);
      }
      setupLedger.hide(parsed.data.hidden);
      return setupLedger.snapshot();
    });
    api.register("storage.kv.get", async (ctx, params) => {
      const parsed = KvGetParams.safeParse(params);
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected { key }", false);
      return { value: await kvStore.get(kvCaller(ctx), parsed.data.key) };
    });
    api.register("storage.kv.set", async (ctx, params) => {
      const parsed = KvSetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { key, value }", false);
      await kvStore.set(kvCaller(ctx), parsed.data.key, parsed.data.value);
      return { ok: true };
    });
    api.register("storage.kv.delete", async (ctx, params) => {
      const parsed = KvDeleteParams.safeParse(params);
      if (!parsed.success) throw new RpcCallError("PRECONDITION_FAILED", "expected { key }", false);
      await kvStore.delete(kvCaller(ctx), parsed.data.key);
      return { ok: true };
    });
    api.register("storage.kv.list", async (ctx, params) => {
      const parsed = KvListParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { prefix? }", false);
      return { keys: await kvStore.list(kvCaller(ctx), parsed.data.prefix) };
    });

    // -- supervised processes (PLUG-P6, §17.1/§22.4): spawn/signal are plugin
    // surfaces gated on the process.spawn lease scope; stat/subscribe add a
    // plugins.manage read view (owner=null sees every plugin) for doctor/UX. --
    const pluginCaller = (
      ctx: { principal: { kind: string; id?: string; scopes?: string[] } },
      capability: Scope,
    ): string => {
      if (ctx.principal.kind !== "plugin")
        throw new RpcCallError("FORBIDDEN_SCOPE", `${capability} is a plugin surface`, false);
      const principal = ctx.principal as { id: string; scopes: string[] };
      if (!principal.scopes.includes(capability))
        throw new RpcCallError("FORBIDDEN_SCOPE", `requires ${capability}`, false, {
          pluginKind: "PLUGIN_CAPABILITY_DENIED",
        });
      const record = plugins.get(principal.id);
      if (record === undefined || !record.enabled)
        throw new RpcCallError("PRECONDITION_FAILED", `${principal.id} is disabled`, false, {
          pluginKind: "PLUGIN_DISABLED",
        });
      return principal.id;
    };
    const processViewer = (ctx: {
      principal: { kind: string; id?: string; scopes?: string[] };
    }): string | null => {
      if (ctx.principal.kind === "plugin") return pluginCaller(ctx, "process.spawn");
      const scopes = (ctx.principal as { scopes?: string[] }).scopes ?? [];
      if (
        (ctx.principal.kind === "local-token" || ctx.principal.kind === "shell-main") &&
        scopes.includes("plugins.manage")
      )
        return null;
      throw new RpcCallError("FORBIDDEN_SCOPE", "process views are owner or plugins.manage", false);
    };
    api.register("process.spawn", (ctx, params) => {
      const pluginId = pluginCaller(ctx, "process.spawn");
      return { proc: processes.spawnFor(pluginId, params) };
    });
    api.register("process.signal", (ctx, params) => {
      return { proc: processes.signal(processViewer(ctx), params) };
    });
    api.register("process.stat", (ctx, params) => {
      const parsed = ProcessStatParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { procId? }", false);
      return { processes: processes.stat(processViewer(ctx), parsed.data.procId) };
    });
    api.registerSubscription("process.subscribe", (ctx, _params, emit) => {
      const owner = processViewer(ctx);
      const fn = (ev: ProcessSubEvent): void => {
        if (ev.kind === "delta" && owner !== null && ev.proc.pluginId !== owner) return;
        emit(ev);
      };
      processes.on("changed", fn);
      return {
        snapshot: processes.snapshotFor(owner),
        dispose: () => {
          processes.off("changed", fn);
        },
      };
    });

    // -- endpoint adoption (PLUG-P6, §17.3) + MCP (§17.4/§22.4) --
    const manageCaller = (ctx: { principal: { kind: string; scopes?: string[] } }): void => {
      const scopes = (ctx.principal as { scopes?: string[] }).scopes ?? [];
      if (
        (ctx.principal.kind !== "local-token" && ctx.principal.kind !== "shell-main") ||
        !scopes.includes("plugins.manage")
      )
        throw new RpcCallError("FORBIDDEN_SCOPE", "requires a local plugins.manage caller", false);
    };
    api.register("services.registerEndpoint", (ctx, params) =>
      endpoints.register(pluginCaller(ctx, "services.provide"), params),
    );
    api.register("services.unregisterEndpoint", (ctx, params) =>
      endpoints.unregister(pluginCaller(ctx, "services.provide"), params),
    );
    api.register("services.health", () => endpoints.snapshot());
    api.register("mcp.servers.add", (ctx, params) => {
      manageCaller(ctx); // §17.4 — user policy surface, never an agent's
      return mcp.serversAdd(params);
    });
    api.register("mcp.servers.remove", (ctx, params) => {
      manageCaller(ctx);
      mcp.serversRemove(params);
      return { ok: true };
    });
    api.register("mcp.servers.list", () => mcp.serversList());
    api.register("mcp.tools.list", () => mcp.toolsList());
    api.register("mcp.tools.call", (_ctx, params) => mcp.toolsCall(params));
    api.register("mcp.contribute.set", (ctx, params) => {
      mcp.contributeSet(pluginCaller(ctx, "mcp.contribute"), params);
      return { ok: true };
    });
    // provider liveness drives tool availability; registry changes drive
    // projection, endpoint withdrawal (a worker that left "active" took its
    // registrations with it — re-activation re-registers), and declared-server
    // presence for enabled plugins.
    services.on("changed", () => mcp.refreshContributed());
    plugins.on("changed", () => {
      for (const record of plugins.list()) {
        const workerGone =
          !record.enabled || (record.service !== "none" && record.service !== "active");
        if (workerGone) endpoints.withdrawPlugin(record.id);
        if (!record.enabled) {
          mcp.withdrawPlugin(record.id);
          continue;
        }
        const declared = plugins.declaredContributes(record.id)?.mcp?.servers ?? [];
        const live = new Set(mcp.serversList().servers.map((s) => s.serverKey));
        for (const server of declared) {
          if (live.has(`${record.id}/${server.id}`)) continue;
          // resolveSetting bridge is sync; plugin settings are async — until a
          // first-party plugin declares an MCP server, an unset reference
          // fails the START honestly (visible state), never a silent guess.
          mcp.addDeclaredServer(record.id, server, () => undefined);
        }
      }
      mcp.refreshContributed();
    });

    // -- per-capability grants (PLUG-P6, §15.2/§15.4): one device-local
    // decision, then the LIVE cascade — old leases die at the mint table and
    // plugin connections sever. The service controller replaces only when its
    // projected authority changes; observation-only movement rotates its lease. --
    api.register("plugins.grants.set", async (ctx, params) => {
      const parsed = PluginsGrantsSetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { id, capability, granted }",
          false,
        );
      const { id, capability, granted } = parsed.data;
      const result = await audit.required(
        ctx,
        {
          action: granted ? "capability.grant" : "capability.revoke",
          target: { kind: "capability", id: capability, parentId: id },
          attrs: { pluginId: id, granted },
        },
        async () => {
          // The grant race (2026-11-15): the act runs in the plugin's lane, from before its registry move until
          // its publication settles, so no reconciler walk applies an older decision over it (`grantAct`)
          const move = async () => {
            const previous = plugins.get(id);
            const { record, changed } = await plugins.setGrant(id, capability, granted);
            let revoked = { count: 0, tokenIds: [] as string[] };
            if (changed) {
              revoked = tokens.revokeByPlugin(id);
              api.dropPluginConnections(id);
              const priorServiceAuthority =
                previous === undefined
                  ? undefined
                  : projectPluginAuthority("service", previous.grantedCapabilities).fingerprint;
              const nextServiceAuthority = projectPluginAuthority(
                "service",
                record.grantedCapabilities,
              ).fingerprint;
              const serviceAuthorityChanged = priorServiceAuthority !== nextServiceAuthority;
              const serviceReconcile = serviceHost?.start(id).catch((error) => {
                logger
                  .child({ component: "plugin.service.host" })
                  .error(
                    "fieldd.plugin_service.grant_reconcile_failed",
                    "Plugin service could not converge after a grant change",
                    error,
                    { pluginId: id, grantGeneration: record.grantGeneration },
                  );
              });
              if (serviceAuthorityChanged) {
                await processes.killPlugin(id);
                endpoints.withdrawPlugin(id); // §15.4 — service-owned endpoints withdraw
              }
              mcp.refreshContributed();
              await serviceReconcile;
              logger
                .child({ component: "plugin.grants" })
                .info("fieldd.plugin_grants.changed", "Plugin grant changed; principals recycled", {
                  pluginId: id,
                  capability,
                  granted,
                  grantGeneration: record.grantGeneration,
                });
            }
            const latest = plugins.get(id) ?? record;
            return { record: latest, changed, value: { record: latest, changed, revoked } };
          };
          const lane = reconciler;
          if (lane === null) return (await move()).value; // before the reconciler exists: nothing publishes yet
          // §16.6 — decisions sync: THIS decision, never the record's whole
          // grant state (DS-5b, PA-32); `grantAct` publishes it
          return await lane.grantAct(id, capability, granted, move);
        },
        ({ record, changed, revoked }) => ({
          attrs: {
            pluginId: id,
            capability,
            granted,
            changed,
            grantGeneration: record.grantGeneration,
            revokedGrantCount: revoked.count,
            revokedGrantIds: revoked.tokenIds,
          },
        }),
      );
      return result.record;
    });

    // -- dynamic services (PLUG-P4, §14/§22.2) --
    api.setDynamicRouter(services);
    api.register("services.list", () => services.snapshot());
    // SP-1 — whole snapshots, the newest standing, at the stream floor
    api.registerSubscription("services.subscribe", (_ctx, _params, emit) =>
      wholeValueDoor(
        {
          read: () => services.snapshot(),
          onChange: (listener) => {
            services.on("changed", listener);
            return () => services.off("changed", listener);
          },
        },
        emit,
        { onError: streamFrameFailed("services.subscribe") },
      ),
    );
    // §16.5 / PRC-2 — durable disable enters the SAME synchronous host-owned route drain as
    // reload/revocation/shutdown. The command path then joins it for worker teardown.
    plugins.on("changed", () => {
      for (const record of plugins.list()) if (!record.enabled) serviceHost?.beginDrain(record.id);
    });

    // -- PeerLink (C5, design-04 D32): the device?-routing substrate --
    // DS-1b (D4 + D5) — the floor's egress answer, asked once per FLOOR BOOT
    // (`NativeHealth.bootId` off the health stream above, which re-snapshots on
    // every mgmt reconnect) and failing closed on anything but "unsupported".
    // The dial and the routes read the same cache.
    const floorEgress = new FloorEgress({
      floor: mesh,
      bootId: () => {
        const bootId = (latestHealth as { bootId?: unknown } | null)?.bootId;
        return typeof bootId === "string" && bootId !== "" ? bootId : undefined;
      },
      logger: logger.child({ component: "mesh.egress" }),
    });
    const peers = new PeerLink({
      ownDeviceId: () => devices.currentDeviceId(),
      // UA-P-0e — endpoint truth is the roster's DERIVED locator (it was the
      // peer's published slice). Same call, and now it can only ever answer for
      // a peer the tailnet says shares this account.
      endpointFor: (deviceId) => devices.get(deviceId)?.productEndpoint?.url,
      ...(config.peerWebSocket !== undefined ? { webSocket: config.peerWebSocket } : {}),
      // DS-1 — every dial asks how to reach the tailnet: the node's own SOCKS5
      // when it has egress; the OS network only when the floor cannot carry
      // egress at all; otherwise the dial fails closed (DS-1b)
      egress: () => resolveEgressPath(floorEgress),
      logger: logger.child({ component: "peer.link" }),
    });
    // DS-1 — the egress ROUTES port (E2), for the terminal rewriter (DS-4).
    // Idle until something ensures a route; its roster listener goes with
    // `devices.dispose()`, and a route it placed outlives fieldd the way a
    // serve does — the next fieldd's identical route id re-answers it.
    const egressRoutes = new EgressRoutes({
      facade: floorEgress,
      roster: {
        hostFor: (deviceId) => devices.get(deviceId)?.tailnetDnsName,
        onChange: (listener) => {
          devices.on("changed", listener);
          return () => devices.off("changed", listener);
        },
      },
      logger: logger.child({ component: "mesh.egress" }),
    });
    // DS-1b — the production rewriter over that port: a window's forwarded
    // ticket rides ONE route per owner desktop to its cell serve, both doors
    // re-homed onto the route's loopback listener (egress-cell-rewriter.ts)
    if (config.terminalRemoteCellRewriter === undefined) {
      egressCellRewriter = new EgressCellRewriter({
        routes: egressRoutes,
        logger: logger.child({ component: "terminal.egress" }),
      });
    }
    // DS-7 — a window's ticket for another desktop's transcript: carried only
    // for a window or the shell, and the owner's tailnet set re-homed onto ONE
    // route per owner desktop to its index serve (index-forward.ts)
    const indexForwarding = new IndexTicketForwarding({
      routes: config.indexEgressRoutes ?? egressRoutes,
      logger: logger.child({ component: "index.egress" }),
    });
    // C6-5/D35 — the subscription half: one ref-counted upstream per
    // {device, method, params}, re-snapshot on recovery; quiet during an
    // outage (the roster carries liveness, the topic stream never lies).
    const federatedSubs = new FederatedSubscriptionManager({
      link: peers,
      logger: logger.child({ component: "federated.subs" }),
    });
    api.setDeviceRouting(
      () => devices.currentDeviceId(),
      // DS-L7/DS-D15 — the envelope (who the call is for, and a mutation's
      // idempotency key) rides beside the params; this closure used to drop
      // the calling context, so the owner recorded two devices as one.
      // DS-4 — a forwarded terminal mint is carried only for a self principal,
      // and a forwarded ticket's doors are adopted for the caller on the way back
      // (`TerminalService.forwardVia`); every other forward passes through.
      // DS-7 — the index ticket's the same way, around it (`IndexTicketForwarding`).
      // SP-7a (D3) — and a phone's transcript ticket, carried for the phone alone and its answer untouched
      // (`transcripts/forward.ts`).
      sparkTranscriptForwardVia(
        indexForwarding.forwardVia(
          terminals.forwardVia((device, method, params, _ctx, envelope) =>
            peers.request(device, method, params, envelope),
          ),
        ),
      ),
      // S2 (the landing review, 2026-10-01) — a routed board ask is judged for
      // the CALLER here, before it is carried: the owner sees this daemon's
      // `peer-fieldd` principal, never the phone behind it, so a phone asking
      // `desk` of another desktop through its home would otherwise be served
      // the content SP-L4 withholds. A routed `field` from the phone, and a
      // window's routed board, are carried as before. PG-2 (PG-D8) — a routed
      // `remote` carries the floor its CALLER is served at, which the owner
      // would otherwise read as a peer window's (`routedBoardAsk`).
      // MA-3e (the 3e review) — a PEER REPLICATION door is never carried for
      // a client: its handler admits a `peer-fieldd` principal and no other,
      // and a routed call would arrive at it as this daemon's, so a window or
      // the phone naming a `device` would be handed that desktop's raw table
      // (unbounded, the owner's own words unchecked). A daemon copies a table
      // over PeerLink itself (IndexMesh, AppsMesh), never through this proxy.
      (device, method, params, ctx, emit) => {
        if (PEER_REPLICATION_DOORS.has(method))
          throw new RpcCallError(
            "FORBIDDEN_SCOPE",
            `${method} is a peer daemon's replication door; it is never carried for a client`,
            false,
            { method },
          );
        return federatedSubs.attach(
          device,
          method,
          method === "agent.subscribe" ? routedBoardAsk(ctx.principal.kind, params) : params,
          emit,
        );
      },
    );
    devices.attachPeerLink(peers); // C5/D32 — fold link state into the roster
    // PG-3b (the 3b review [13]) — a re-dialled link to an owner is a new
    // connection there, which forgot the screens it carried for this desktop's
    // readers: each reader's last report to it is carried again
    peers.on("link-ready", (event: { deviceId: string }) => screens.linkReady(event.deviceId));
    // DS-2 (DS-D15) — the receipt of one of THIS daemon's keyed forwards, so a
    // UI can show applied / refused / outcome-unknown; the retry is the same
    // call carrying the same key (forward-receipts.ts), never this door.
    api.register("forward.receipt", (_ctx, params) => {
      const key = IdempotencyKey.safeParse(
        (params as { idempotencyKey?: unknown } | null | undefined)?.idempotencyKey,
      );
      if (!key.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { idempotencyKey }", false);
      const receipt = peers.receipts.get(key.data);
      if (receipt === undefined)
        throw new RpcCallError("NOT_FOUND", "no forward with that key is journaled here", false, {
          idempotencyKey: key.data,
        });
      return receipt;
    });

    // DS-3 (DS-D4) — the mesh board: every self desktop's agents through this
    // one door, multiplexed per device over the federated manager above, each
    // desktop's chain relayed as its owner numbered it (`mesh-board.ts`).
    const board = new MeshBoard({
      selfDevice: () => devices.currentDeviceId(),
      roster: devices,
      links: peers,
      upstreams: federatedSubs,
      openLocal: (projection, minIntervalMs, emit) =>
        openLocalBoard(projection, minIntervalMs, emit),
      logger,
      // PG-3b (the fold check [2]) — an owner's upstream back on the same link
      // (a hub's resync, a wake) closed and re-opened its remote board there,
      // so the screens this desktop's readers had carried are carried again
      onUpstreamReady: (device) => screens.linkReady(device),
    });
    meshBoard = board;
    // DS-6 — history across desktops: every self peer's catalog replicated,
    // the merged doors, search by asking. Started once boot commits.
    indexMesh = new IndexMesh({
      local: indexCatalog,
      roster: devices,
      link: peers,
      searchLocal: (question) => index.search(question),
      dir: join(config.dataDir, ...LAYOUT.MESH_CATALOG_DIR),
      ...(config.indexMesh ?? {}),
      logger,
    });
    // PJ-1 — a peer's project rows moved: its places' samples may have, and
    // the projects regroup over its places and sessions
    indexMesh.on("change", (event: { scope: string; table?: string; device?: string }) => {
      // PJ-3 — a visible projects page re-asks on any catalog's move (its
      // sessions, its standing), as the History page's pings do
      projectDoors.catalogChanged(event.device, event.table);
      if (event.scope !== "mesh") return;
      if (event.table === "projects") placeScanner.peersChanged();
      projectGroups.regroupSoon();
    });
    // MA-3e — the made apps across desktops (index-apps-mesh.ts, 3d): every
    // self peer's `apps` table replicated through its own door, persisted
    // under `mesh/apps`, and folded for `index.apps.list` and its pings. It
    // takes the history's cadences (`config.indexMesh`, search's aside). An
    // app's project is joined at THIS door from its ROOT session's cwd on the
    // app's own desktop — this desktop's catalog, or the peer's replicated
    // sessions — through this desktop's grouping (PJ-4), never from a row, and
    // its ink is that project's (the fallback icon, MA-D10 (b)): `appProjectOf`,
    // beside the doors. Its change pings are its own: an app's move regroups no
    // project (fieldd Q13).
    // `exportReady` (MA-3f): this desktop exports while its two made folders exist. A peer is taken
    // to: one on an older build answers its open `export-unbuilt`, in words, rather than greying the
    // app on every other desktop.
    const { searchTimeoutMs: _searchOnly, ...historyCadences } = config.indexMesh ?? {};
    // a peer's replicated sessions moved: the join's index of their cwds is
    // rebuilt at the next join, never per row
    indexMesh.on("change", (event: { scope: string }) => {
      if (event.scope === "mesh") peerSessionCwds = null;
    });
    // AP-2 (2026-12-03; the lead's ruling 1, 2026-12-04) — the dealt icons: every APP this desktop's artifact service
    // holds is dealt once into the settings document, and its picture is drawn by the shell and served under the
    // app's own listener. Its lists are read lazily (the artifact service is built below); a move of it, of the deals
    // or of the shell asks it again. *Amended 2026-12-04 (the person's ruling of that day; AP-7a):* apps alone. No
    // page is dealt (`artifact.icon.deal` refuses one), and a publish deals its app at once through `dealApp`.
    const dealtIcons = await DealtIconService.open({
      settings: settingsDoc,
      dataDir: config.dataDir,
      device: () => devices.currentDeviceId(),
      // PB-8 — a published PAGE is never dealt (the person's ruling 1b): only apps are this desktop's subjects
      apps: () =>
        (artifactsRef?.statuses() ?? [])
          .filter((status) => status.status !== "removing" && status.published?.kind !== "page")
          .map((status) => ({
            target: { kind: "app" as const, artifactId: status.artifactId },
            project: undefined,
            at: status.publishedAt,
          })),
      others: () => {
        const self = devices.currentDeviceId();
        const remoteApps = (artifactsRef?.artifacts() ?? [])
          .filter((view) => view.originDeviceId !== self && view.published?.kind !== "page")
          .map((view) => ({
            target: { kind: "app" as const, artifactId: view.artifactId },
            project: undefined,
            at: view.publishedAt,
          }));
        return remoteApps;
      },
      // AP-7a, PB-8 (2026-12-04) — the maker's glyph is an app's: the icon word its own publish named, kept on its
      // record (`PublishedAppRecord.iconWord`), when §13 holds a glyph of that name; a page wears none
      iconWordOf: (artifactId) => publishRef?.iconWordOf(artifactId),
      draw: (params) => api.drawDealtIcon(params),
      drawAvailable: () => api.dealtIconDrawAvailable(),
      logger: logger.child({ component: "dealt_icons" }),
    });
    dealtIconsRef = dealtIcons;
    api.onShellRegistered(() => dealtIcons.shellRegistered());
    appsMesh = new AppsMesh({
      local: indexApps,
      roster: devices,
      link: peers,
      exportReady: (device) => device !== devices.currentDeviceId() || madeRoots !== undefined,
      dir: join(config.dataDir, ...LAYOUT.MESH_APPS_DIR),
      joinProject: appProjectOf,
      intents: keptApps,
      // PB-2 (AP-D9 (a)) — a page this desktop shares says so on its own row
      shared: {
        of: (device, appId) =>
          device === devices.currentDeviceId() &&
          (sharesRef?.isShared({ kind: "page", appId }) ?? false),
        onChanged: (listener) => {
          sharedRowListeners.add(listener);
          return () => sharedRowListeners.delete(listener);
        },
      },
      ...historyCadences,
      logger,
    });

    // AH-1 — the artifact serving foundation. Constructed HERE (before the supersession
    // closure below references it — a superseding takeover can fire before
    // bootstrap's tail runs); its serves are declared later via start(), once
    // the control port is bound. The bridge reads controlPort lazily, and the
    // product serve's secret never enters the service.
    // UA-4 — the serve-allow belt (UA-D13): the product serve carries
    // allow:[login] so the sidecar's verified-login glob refuses guests before
    // the upgrade ever reaches fieldd (the door's comparison stays the
    // suspenders). Login is read live at declare time; a capture or unlink
    // mid-uptime re-issues the LAST declared set with the product spec
    // rebuilt — setServes replaces the whole desired set, so the remembered
    // artifact specs ride along intact (mesh-client C3). Artifact serves keep
    // their own per-artifact allow semantics — those are the deliberate guest
    // surfaces (spec §7.3).
    const serveLog = logger.child({ component: "mesh.serves" });
    const linkedLogin = (): string | null => links.status().link?.login ?? null;
    // UA-P-0a (D1) — THE PRODUCT SERVE IS NOT DECLARED WITHOUT AN ACCOUNT.
    // `null` here means the serve is absent from the desired set entirely, not
    // present with an empty allow: an unlinked desktop is offline and a
    // capturing one has no account to scope a door to yet. (What it did before:
    // declared the serve with NO allow, which the sidecar reads as "anyone the
    // tailnet verified" — an open door under a UI that said "not linked". The
    // cells serve already refused this shape; the product serve does now too.)
    // Item 429 — THE DOOR'S PORT, set only once the roster's first pass has ended (below, after
    // `devices.sync()`). Until then the product serve is NOT declared, whatever declares: the pass is
    // what carries a refused phone's NEW node into the refusals (`appends`), and the door sees only
    // the node, so a door up before it admitted that phone. It also never carries `port: undefined`
    // (ServeConfig refused that spec and left a serve error). Its one reader is `productServeSpec`,
    // through its one caller `desiredServes()`, whose every caller hands the set to `setServes`.
    let doorPort: number | undefined;
    const productServeSpec = (): ServeSpec | null => {
      const login = linkedLogin();
      if (login === null) return null;
      if (doorPort === undefined) return null;
      return {
        name: "product",
        target: { kind: "port", port: doorPort },
        // UA-P-0e (D2) — the TAILNET listener is the registry's fixed port, not
        // whatever ephemeral number the loopback control plane bound. With
        // nothing content-bearing on the bus there is no published slice to
        // learn a port from, so a peer DERIVES the coordinate — and a
        // derivation needs a number that is the same on every device. The two
        // planes are separate now: loopback stays ephemeral (UA-D12).
        listenPort: PORTS.FIELDD_PRODUCT_SERVE,
        tls: false,
        pathSecret: servePathSecret,
        // the sidecar matches with Go path.Match, lowercased both sides — a
        // login is a LITERAL here, so its glob metacharacters are escaped
        allow: [serveAllowGlob(login)],
      };
    };
    let lastArtifactServeSpecs: ServeSpec[] | null = null;
    // MA-3e — the made apps' serves, held for the same reason as AH's
    let lastMadeServeSpecs: ServeSpec[] | null = null;
    // PB-2 — the public door, as the share service last declared it (share-service.ts): null while no share stands
    let lastPublicDoorSpec: ServeSpec | null = null;
    let lastServeAllowLogin: string | null = null;
    // TM-2 — the terminal-cell listener's spec, owned by the driver below and
    // held here because `setServes` replaces the DESIRED SET wholesale: every
    // declaration has to carry the whole set or it withdraws the rest.
    let lastTerminalServeSpec: ServeSpec | null = null;
    // SP-3 — rosettad's serve, held for the same reason (index-serve.ts); null
    // forever while `indexDirectPlane` is off, because nothing declares it
    let lastIndexServeSpec: ServeSpec | null = null;
    // F1 — the freeway host's serve, held for the same reason (freeway.ts)
    let lastFreewayServeSpec: ServeSpec | null = null;
    // SP-7a — the transcript worker's routed serve, held for the same reason (transcripts/serve.ts)
    let lastTranscriptServeSpec: ServeSpec | null = null;
    const desiredServes = (): ServeSpec[] => {
      const product = productServeSpec();
      return [
        ...(product === null ? [] : [product]),
        ...(lastTerminalServeSpec === null ? [] : [lastTerminalServeSpec]),
        ...(lastIndexServeSpec === null ? [] : [lastIndexServeSpec]),
        ...(lastFreewayServeSpec === null ? [] : [lastFreewayServeSpec]),
        ...(lastTranscriptServeSpec === null ? [] : [lastTranscriptServeSpec]),
        ...(lastArtifactServeSpecs ?? []),
        // MA-3e — the made apps' serves and their one previews serve, as the
        // made-app service last declared them (made-app-service.ts)
        ...(lastMadeServeSpecs ?? []),
        // PB-2 — the one public door, with its whole route table (changed in place between declarations)
        ...(lastPublicDoorSpec === null ? [] : [lastPublicDoorSpec]),
      ];
    };
    links.on("changed", () => {
      const login = linkedLogin();
      if (login === lastServeAllowLogin) return;
      // Item 429 — a login before the door is declared has nothing to gate yet: the door's own
      // declare after the first pass places the serve under the login it reads then, and records
      // it. An unlink still withdraws at once (below).
      if (login !== null && doorPort === undefined) return;
      lastServeAllowLogin = login;
      // UA-P-0a — a link transition now includes null in BOTH directions, so
      // this runs before the artifact service has declared anything: a capture
      // completing must declare the product serve, and an unlink must withdraw
      // it, neither of which can wait on an unrelated subsystem's first pass.
      // (It used to return early while `lastArtifactServeSpecs` was null,
      // which was safe only because the allow was cosmetic then.)
      void (async () => {
        // the sidecar has no upsert (same-id add = PROXY_EXISTS) and the
        // reconcile SKIPS live serveIds — re-gating a live serve is
        // remove-then-add, or the old gate keeps running while the reported
        // state adopts the new spec (the mesh-client skip is recorded C3
        // debt; the brief serve blink here is once per link transition)
        await mesh.removeServe("product").catch(() => {});
        await mesh.setServes(desiredServes());
      })().catch((error: unknown) => {
        // mesh down/degraded: the next declare re-runs the reconcile; the
        // door's comparison still refuses guests meanwhile
        serveLog.debug("fieldd.serve.allow_refresh_deferred", "product allow refresh deferred", {
          error: String(error),
        });
      });
    });
    // TM-2 (TM-D2) — one serve route per live cell, driven off the floor's
    // route snapshot and its `terminalMesh` word. The driver is pure policy;
    // this closure is the only I/O, and it is remove-then-add for the reason
    // the product serve's own comment above states.
    const terminalServe = new TerminalServeDriver({
      routes: () => native.terminalRoutes,
      published: () => native.terminalMeshPublished(),
      linkedLogin,
      declare: async (spec) => {
        // F-M5 — A FAILED REMOVAL IS NOT A FRESH START. The old proxy is still
        // live on the listener, and `MeshClient`'s reconcile SKIPS a serveId
        // the node already lists: swapping the remembered spec here would have
        // it recorded `active` over a proxy serving the PREVIOUS routes, so
        // `mesh.serves()` would advertise routes the sidecar is not serving and
        // `remoteEndpoints` would mint tickets for paths it answers 404 for.
        // So the desired set keeps naming what is really up, and the driver is
        // told the declaration did not land, which is what re-arms its retry.
        try {
          await mesh.removeServe(TERMINAL_SERVE_ID);
        } catch (error) {
          // At warn (2026-10-17): this is the step a fresh pair start failed
          // at while the mesh node was still coming up, and at debug it left
          // nothing to read.
          serveLog.warn(
            "fieldd.terminal_serve.remove_deferred",
            "The terminal listener could not be taken down; the previous routes stay declared",
            { error: String(error) },
          );
          return false;
        }
        lastTerminalServeSpec = spec;
        const states = await mesh.setServes(desiredServes());
        // A withdrawal has nothing to place: the removal above IS the landing.
        if (spec === null) return true;
        const placed = states.find((state) => (state.serveId ?? state.name) === TERMINAL_SERVE_ID);
        return placed?.status === "active";
      },
      serves: () => mesh.serves(),
      logger: logger.child({ component: "terminal.serve" }),
    });
    native.on("terminal-endpoints", () => void terminalServe.refresh());
    links.on("changed", () => void terminalServe.refresh());
    // 2026-10-17 — the mesh node coming UP is a reading this driver depends on:
    // a declaration the down node refused is declared again then, or the doors
    // stayed unpublished until fieldd restarted (a fresh pair start, twice).
    mesh.on("node-up", () => void terminalServe.refresh());
    // the hello may already have landed before this driver existed — the
    // route snapshot is STATE, so reading it once here is the same answer the
    // event would have carried, and a second read is free (idempotent by
    // signature).
    void terminalServe.refresh();
    // SP-3 — rosettad's serve on `PORTS.INDEX_SERVE`, the route driver's second
    // user, driven off the supervisor's transitions (a restart is a new loopback
    // port) and the link. BEHIND `indexDirectPlane`, OFF: with the flag off no
    // driver exists and this daemon makes no index serve call at all; the
    // pinned rosettad verifies no credential (index-serve.ts says why that
    // decides it). The declaration is the terminal's remove-then-add, for the
    // same truffle reason and with the same F-M5 answer.
    // *AR-8b (2026-10-03): ON unless config says false — and only for a
    // configured daemon (no daemon, no driver: a boot without one stays
    // byte-for-byte what it was). `enabled` reads the generation, so the serve
    // stands only on one whose ready line enforces a bearer and grants.*
    const indexServe =
      config.indexDirectPlane !== false && rosettad !== null
        ? new IndexServeDriver({
            enabled: () => indexPlaneLive(rosettad.state()),
            origin: () => rosettad.state().origin,
            linkedLogin,
            declare: async (spec) => {
              try {
                await mesh.removeServe(INDEX_SERVE_ID);
              } catch (error) {
                serveLog.warn(
                  "fieldd.index_serve.remove_deferred",
                  "The index listener could not be taken down; the previous target stays declared",
                  { error: String(error) },
                );
                return false;
              }
              lastIndexServeSpec = spec;
              const states = await mesh.setServes(desiredServes());
              if (spec === null) return true;
              const placed = states.find(
                (state) => (state.serveId ?? state.name) === INDEX_SERVE_ID,
              );
              return placed?.status === "active";
            },
            serves: () => mesh.serves(),
            logger: logger.child({ component: "index.serve" }),
          })
        : null;
    if (indexServe !== null) {
      rosettad?.on("transition", () => void indexServe.refresh());
      links.on("changed", () => void indexServe.refresh());
      // the terminal's own reason, the same mechanism
      mesh.on("node-up", () => void indexServe.refresh());
      void indexServe.refresh();
    }
    // SP-7a (D1 (B); transcripts/serve.ts) — THE TRANSCRIPT WORKER'S ROUTED SERVE: its own tailnet listener onto the
    // ready generation's loopback port, re-aimed at each generation and withdrawn while none is ready, so a phone's
    // node dials the worker directly (EL2) with a ticket its first frame redeems (DS-L6). Always declared for a linked
    // desktop; a window never needs it.
    const transcriptServe = new TranscriptServeDriver({
      port: () => transcriptHost.health().port ?? undefined,
      linkedLogin,
      declare: async (spec) => {
        try {
          await mesh.removeServe(TRANSCRIPT_SERVE_ID);
        } catch (error) {
          serveLog.warn(
            "fieldd.transcripts.serve.remove_deferred",
            "The transcript listener could not be taken down; the previous target stays declared",
            { error: String(error) },
          );
          return false;
        }
        lastTranscriptServeSpec = spec;
        const states = await mesh.setServes(desiredServes());
        if (spec === null) return true;
        const placed = states.find(
          (state) => (state.serveId ?? state.name) === TRANSCRIPT_SERVE_ID,
        );
        return placed?.status === "active";
      },
      serves: () => mesh.serves(),
      logger: logger.child({ component: "transcripts.serve" }),
    });
    transcriptHost.on("transition", () => void transcriptServe.refresh());
    links.on("changed", () => void transcriptServe.refresh());
    mesh.on("node-up", () => void transcriptServe.refresh());
    void transcriptServe.refresh();
    // SP-7a (D2) — the phone's road, for the ticket door above: this device, the live serves, and the roster's word
    // on whether a forward names a desktop (F1b's test: the self row, or a row hosting documents)
    transcriptRoad = {
      deviceId: () => devices.currentDeviceId(),
      serves: () => mesh.serves(),
      isDesktop: (device) => devices.get(device)?.self === true || devices.isDocHost(device),
    };
    // F1 (thinking-freeway.md v0.3 §3, §4.3) — THE FREEWAY: fieldd's one declaration to the floor
    // (who the host admits and with which hello, and the owner's word on off-device terminals),
    // the floor's state back, and the serve that puts the host on the tailnet. The declaration is
    // re-sent at every connect (a new floor boot forgets it) and on every roster change (this
    // desktop's id moves when the mesh identity lands; a desktop's slice turns a "phone" row into
    // a desktop one, FW-DF-1).
    // FW-L3 — fieldd is the only audit writer: a row for each join and leave the host reports, in
    // the floor's order, and one saying how many rows the floor could not hold (or read) while
    // fieldd was away — the audit says what it lost, never pretends. The floor lets a row go only
    // once it is written here (FreewayFloor's joins law).
    const freewayFloor = new FreewayFloor({
      native,
      declaration: () => freewayDeclaration(devices, config.freewayTerminals !== false),
      audit: {
        join: async (floorBootId, row) => {
          await audit.requiredSystem(
            {
              action: row.kind === "joined" ? "freeway.session.join" : "freeway.session.leave",
              target: { kind: "terminal", id: row.sessionId },
            },
            () => row,
            () => ({
              outcome: "succeeded",
              attrs: {
                clientId: row.clientId,
                rights: [...row.rights],
                at: row.at,
                cursor: row.cursor,
                floorBootId,
              },
            }),
          );
        },
        lost: async (floorBootId, lost) => {
          await audit.requiredSystem(
            { action: "freeway.joins.lost", target: { kind: "freeway", id: floorBootId } },
            () => lost,
            () => ({
              outcome: "failed",
              reasonCode: lost.dropped > 0 ? "BACKLOG_FULL" : "MALFORMED",
              attrs: { ...lost },
            }),
          );
        },
      },
      logger: logger.child({ component: "freeway" }),
    });
    const freewayServe = new FreewayServeDriver({
      state: () => freewayFloor.state(),
      linkedLogin,
      declare: async (spec) => {
        if (spec === null) {
          // the terminal's F-M5 answer for a withdrawal: a removal that failed did not land
          try {
            await mesh.removeServe(FREEWAY_SERVE_ID);
          } catch (error) {
            serveLog.warn(
              "fieldd.freeway_serve.remove_deferred",
              "The freeway listener could not be taken down; it stays declared",
              { error: String(error) },
            );
            return false;
          }
          lastFreewayServeSpec = null;
          await mesh.setServes(desiredServes());
          return true;
        }
        // NO remove-then-add (FW-L10): MeshClient adopts the serve the node lists when it is this
        // spec, and replaces it when it is not, so a restarted fieldd leaves every link standing.
        lastFreewayServeSpec = spec;
        const states = await mesh.setServes(desiredServes());
        const placed = states.find((state) => (state.serveId ?? state.name) === FREEWAY_SERVE_ID);
        return placed?.status === "active";
      },
      serves: () => mesh.serves(),
      logger: logger.child({ component: "freeway.serve" }),
    });
    // FW-D1 — the phone's approval: fieldd's one mint for a link (the host mints every grant after
    // it), audited like a ticket. The roster decides who is a phone; the floor's state holds the key.
    // F1b — forwarded by the phone's home for a link to this desktop, it is minted here, under the
    // linked login, for the phone this roster knows.
    const freewayApprover = new FreewayApprover({
      state: () => freewayFloor.state(),
      roster: devices,
      linkedLogin,
    });
    api.register("freeway.approve", async (ctx, params) => {
      const ask = freewayApprover.check(ctx, params);
      const approved = await audit.required(
        ctx,
        { action: "freeway.approval.mint", target: { kind: "device", id: ask.deviceId } },
        () => freewayApprover.mint(ask),
        (approval) => ({
          outcome: "succeeded",
          attrs: { expiresAt: approval.expiresAt, rights: [...ask.rights] },
        }),
      );
      // Item 406 (Q-PM2) — only a phone's freeway hello carries an approval (FW-D6), so the node
      // one is minted for is positively a phone, forwarded by its home (F1b) or asked directly
      rememberPhone({ deviceId: ask.deviceId, tailscaleId: ask.tailscaleId }, "freeway");
      return approved;
    });
    // Unlink, sign-out, another account: every phone link the old login's approvals opened closes,
    // and the host walls every keyring it holds, so the cells floor the grants already out (§6).
    let freewayLogin = linkedLogin();
    links.on("changed", () => {
      const was = freewayLogin;
      freewayLogin = linkedLogin();
      if (was !== null && freewayLogin !== was) void freewayFloor.revokeAll();
    });
    freewayFloor.on("state", () => void freewayServe.refresh());
    links.on("changed", () => void freewayServe.refresh());
    mesh.on("node-up", () => void freewayServe.refresh());
    devices.on("changed", () => void freewayFloor.declare());
    native.on("connected", () => void freewayFloor.connected());
    void freewayFloor.connected();
    // Item 406, S3 (track WI's Desktop slice; WI-W5b A; VF-PM's rulings of 2026-11-14 04:49Z) —
    // REMOVE FOR A PHONE (`device-removal.ts`). Here, after the freeway it revokes through: the act
    // writes the refusal into the account's settings document through its ONE writer (S2), and
    // every desktop of the account sweeps what the phone holds there as the merged list reaches it
    // (revokeWindowToken's order: the audit, its transcripts, its product sockets, its freeway
    // client). What stays open is DESIGN.md §9's to name: a terminal on a product-door grant until
    // the grant ends (S4), an open History session (Q-PM3), made apps and stores until the console.
    const deviceRemoval = new DeviceRemoval({
      roster: devices,
      doc: settingsDoc,
      audit,
      revokeTranscripts: (clientId) => transcriptTickets.revokeClient(clientId),
      dropConnections: (nodeIds) => api.dropNodeConnections(nodeIds),
      revokeFreeway: (minted) => freewayFloor.revokeClient(minted),
      linkedLogin,
      logger: logger.child({ component: "devices.removal" }),
    });
    // TS-3b's rename is the template (a desktop caller, a parsed ask, an audited act). The write is
    // THE writer's, called here and from the roster's pass alone (settings-doc.test.ts pins both);
    // `requireDesktopCaller` is restrict-only, so a copied window token passes it (EL7: the harm
    // is denial, the audit names the caller, and no method lifts a refusal).
    api.register("device.remove", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const ask = await deviceRemoval.ask(params);
      if (ask === null) return { removed: false, closed: 0 };
      return await deviceRemoval.remove(ctx, ask, () =>
        settingsDoc.refuseDevice(
          "remove",
          ask.deviceId,
          ask.tailscaleIds,
          devices.currentDeviceId(),
        ),
      );
    });
    // what stood before this boot is never swept as a merge (no audit row at every boot): it is the
    // boot sweep's, once the roster has passed (below, after the door listens; S3's fold). Every
    // refusal after it, written here or merged from another desktop, is swept once
    void deviceRemoval.seed();
    settingsDoc.on("changed", (event: { section: string }) => {
      if (event.section === SETTINGS_DOC_SECTIONS.DEVICES_REFUSED) void deviceRemoval.sweep();
    });
    const artifacts = new ArtifactService({
      ...(config.storage
        ? {
            managedReleases: config.storage.publications,
            rotateAppRoute: (id: string) => appData.door.rotate(id),
          }
        : {}),
      dataDir: config.dataDir,
      // PB-3's wiring — a published app that declares data carries the app door's PRIVATE route on its serve (never
      // the public door's: PB-D6 (a)). The door listens before `artifacts.start()`, so the first declare names it.
      appRoute: (artifactId) => appData.door.routeFor(artifactId, "private"),
      // UA-P-0c (D6) — the account an artifact's audience defaults to. The same
      // reader the product serve's allow and the door's comparison use, so all
      // three can only ever agree about who this desktop belongs to.
      linkedLogin,
      bridge: {
        declare: async (specs) => {
          lastArtifactServeSpecs = specs;
          lastServeAllowLogin = linkedLogin();
          await mesh.setServes(desiredServes());
        },
        remove: async (serveId) => await mesh.removeServe(serveId),
        states: () => mesh.serves(),
        observed: async () => await mesh.observedServes(),
        on: (cb) => {
          mesh.on("serves-changed", cb);
          return () => mesh.off("serves-changed", cb);
        },
      },
      // UA-P-0e (D2) — the bridge stays WIRED and the service decides what it
      // uses: its `subscribe`/`publish` legs are the bus and are off, while the
      // same bridge's device correlation and local refresh are what make this
      // desktop's OWN artifacts listable at all. (Dropping the bridge here was
      // the first shape and it was wrong — `artifacts()` returns nothing
      // without one, so turning off the public catalog hid the user's own work.)
      catalog: {
        bootId,
        currentDeviceId: () => devices.currentDeviceId(),
        devices: () => devices.list(),
        subscribe: async (cb, opts) => await mesh.subscribeStoreManaged(STORES.ARTIFACTS, cb, opts),
        publish: async (slice) => {
          await mesh.setSlice(STORES.ARTIFACTS, slice);
        },
        onMeshWake: (cb) => {
          // On a first transition from meshless local identity, the catalog
          // must not publish until DeviceService has adopted the real store
          // owner. Its sync queue is the ordering barrier.
          const wake = () => void devices.sync().then(cb, cb);
          mesh.on("reconciled", wake);
          return () => mesh.off("reconciled", wake);
        },
        onDevicesChanged: (cb) => {
          devices.on("changed", cb);
          return () => devices.off("changed", cb);
        },
      },
      logger: logger.child({ component: "artifacts" }),
      capturePreviewAvailable: () => api.artifactPreviewCaptureAvailable(),
      capturePreview: async (params) =>
        await audit.requiredSystem(
          {
            action: "artifact.preview.capture",
            target: { kind: "artifact", id: params.artifactId },
          },
          async () => await api.captureArtifactPreview(params),
          () => ({ outcome: "succeeded" }),
        ),
      // MA-3e — ONE reservation set (the plan's L7): AH never allocates a port a
      // made app holds for life, closed ones included, nor the previews serve's
      otherReservedPorts: () => madeAppsRef?.reservedPorts() ?? new Set<number>(),
      // AP-2 — each own app's dealt icon rides its catalog entry
      icons: dealtIcons,
    });
    artifactsRef = artifacts;
    // PB-1 — the published apps: the files worker keeps each version (EL2), the artifact service serves the one on
    // show. Started after the artifact service, so its first pass reads the serves AH already holds.
    // Built shut when a vault's record of them cannot be read: publishing refuses, and fieldd starts all the same.
    const publish = PublishService.open({
      ...(config.storage ? { storage: config.storage.publications } : {}),
      dataDir: config.dataDir,
      files: {
        keep: (args) => workspace.supervisor.request("keepVersion", args),
        collect: (args) => workspace.supervisor.request("collectReleases", args),
      },
      artifacts,
      linked: publisherLinked,
      // PB-8, AP-7a (2026-12-04) — an app is dealt at its publish: the deal's own function for it
      dealApp: (artifactId) => {
        const icons = dealtIconsRef;
        return icons === null
          ? Promise.reject(new Error("the dealt icons are not open"))
          : icons.dealApp(artifactId);
      },
      logger,
    });
    publishRef = publish;
    // A vault with the shared store, when the files worker first answers (it starts after boot has committed, and no
    // start waits on it): the serves `publish.start()` had to defer are put up, each version checked through the
    // worker, and then what removals before this start left in the store (a crash before their collection) is freed.
    if (config.storage?.publications.repository) {
      const atFirstReady = (health: FilesHostHealth): void => {
        if (health.phase !== "ready") return;
        workspace.supervisor.off("transition", atFirstReady);
        void publish.resume();
        void publish.collect();
      };
      workspace.supervisor.on("transition", atFirstReady);
    }
    if (config.storage)
      mesh.setVaultPolicy(
        (spec) =>
          (spec.target.kind !== "public" ||
            !!sharesRef?.permitsPublicRoutes(spec.publicRoutes ?? [])) &&
          publish.allowsVaultRoute(spec, madeAppsRef),
      );
    // PB-2 — the shares and the one public door (share-service.ts): a person's press from a window or the phone, never an
    // agent's. The records live in the published apps' file; the door rides the daemon's desired serves and changes its
    // routes in place.
    const publicDoorHost = (): string | undefined => {
      for (const name of [PUBLIC_SHARE.SERVE_NAME, "product"]) {
        const url = mesh.serves().find((serve) => serve.name === name)?.url;
        if (url === undefined) continue;
        try {
          const host = canonicalTailnetDnsName(new URL(url).hostname);
          if (host !== undefined) return host;
        } catch {
          // not a URL: the next name says it
        }
      }
      return undefined;
    };
    const shares = new ShareService({
      store: publish,
      targets: {
        app: (artifactId) => publish.served(artifactId),
        hasApp: (artifactId) => publish.has(artifactId),
        // PB-8 — a page this desktop published shares its kept folder as an app's does; a URL page holds no file
        page: (appId) => {
          const own = publish.pageOf(appId);
          if (own === undefined) return madeAppsRef?.sharedView(appId);
          return own.link ? undefined : publish.served(own.artifactId);
        },
        markApp: (artifactId, shared) => artifacts.setPublic(artifactId, shared),
        rowOfPage: (appId) => {
          const own = publish.pageOf(appId);
          return own === undefined || own.link ? undefined : own.artifactId;
        },
      },
      door: {
        declare: async (spec) => {
          lastPublicDoorSpec = spec;
          await mesh.setServes(desiredServes());
        },
        remove: async () => {
          await mesh.removeServe(PUBLIC_SHARE.SERVE_ID);
        },
        update: async (routes) => {
          if (lastPublicDoorSpec !== null)
            lastPublicDoorSpec = { ...lastPublicDoorSpec, publicRoutes: routes };
          await mesh.updatePublicRoutes(PUBLIC_SHARE.SERVE_ID, routes);
        },
        state: () =>
          mesh.serves().find((serve) => (serve.serveId ?? serve.name) === PUBLIC_SHARE.SERVE_ID),
        present: async () =>
          (await mesh.observedServes()).some((serve) => serve.serveId === PUBLIC_SHARE.SERVE_ID),
        funnel: () => mesh.funnelStatus(),
        host: publicDoorHost,
        watchFunnel: (onChange) => {
          const stream = new MeshStream({
            label: "native.mesh.funnel.subscribe",
            subscribe: (onEvent, opts) => mesh.subscribeFunnel(onEvent, opts),
            wake: mesh,
            onEvent: () => onChange(),
            onSnapshot: (_snapshot, again) => {
              if (again) onChange();
            },
            logger,
          });
          void stream.start().catch(() => undefined);
          return () => stream.stop();
        },
        onServes: (onChange) => {
          mesh.on("serves-changed", onChange);
          return () => mesh.off("serves-changed", onChange);
        },
      },
      linked: publisherLinked,
      deviceId: () => devices.currentDeviceId(),
      logger,
    });
    sharesRef = shares;
    shares.onBoard(() => {
      for (const listener of sharedRowListeners) listener();
    });
    // a version shown, published or dropped moves its share's folder; an unpublished app takes its share with it
    publish.onChanged(() => void shares.sync());
    // AP-2 — an app published, removed or come up: deal what is owed and draw what is missing
    artifacts.onChanged(() => dealtIcons.reconsider());
    // IN-3 (2026-12-04) — an installed copy follows the thing it stands for: for each thing THIS desktop installed
    // (`apps.installed`), its shell is told its title once a shell registers and whenever it moves, and told it is
    // gone only when this desktop removes one of its own apps (an unpublish). A row that vanishes (a desktop asleep or
    // unreachable, a list not loaded, a fresh start, a row unread) says nothing, and a page is never gone.
    const installedFollow = new InstalledAppsFollow({
      installed: appsInstalled,
      device: () => devicesForAgents?.currentDeviceId() ?? null,
      // apps alone (AP-7b): a page is never installed as an app
      rows: () =>
        artifacts.artifacts().map((view) => ({
          target: { kind: "app" as const, artifactId: view.artifactId },
          title: view.title,
        })),
      tell: (method, params) => api.tellInstalledApp(method, params),
      tellable: () => api.installedAppsTellable(),
      logger: logger.child({ component: "apps.installed.follow" }),
    });
    installedFollowRef = installedFollow;
    artifacts.onRemoved((artifactId) => installedFollow.removed({ kind: "app", artifactId }));
    artifacts.onCatalogChanged(() => installedFollow.reconsider());
    api.onShellRegistered(() => installedFollow.shellRegistered());

    // MA-3e — the made-app service (made-app-service.ts, 3b): a made app is
    // served only when a person opens it, at its own origin for life, beside
    // the one previews serve. Its serves ride the daemon's one desired set
    // through a bridge of AH's shape. Built inside the boot below, once
    // `devices.sync()` has adopted the mesh identity, because the service
    // takes this desktop's device id as a value (its previews port's domain,
    // the desktop each refusal names, a row-less app's fold key) — and before
    // `artifacts.start()`, so AH's first reconcile already reads its ports.
    //  - the export (MA-3f): rosetta's door, RO-32 by digest. Its 404 is the
    //    page not kept, in words; any other refusal is logged by status and
    //    the service words it `export-failed`. `config.madeApps.exporter` and
    //    `.view` are the test seams.
    //  - its own MagicDNS name: the host the floor reported for this desktop's
    //    product serve, which exists exactly while the desktop is linked (and a
    //    made serve needs a link). A listener's URL is answered only on it.
    //  - AH's reservations: `artifacts.reservedPorts()`, its committed intents
    //    and a port it has picked and not committed (MA-3f).
    const rosettaExporter = rosettaMadeAppExporter(index, logger);
    const madeView: MadeAppViewBuilder = {
      build: (args) => workspace.supervisor.request("buildMadeView", args),
    };
    const buildMadeApps = (): MadeAppService => {
      const service = new MadeAppService({
        dataDir: config.dataDir,
        ...(config.storage && { historyStorage: config.storage.history }),
        deviceId: devices.currentDeviceId(),
        intents: keptApps,
        bridge: {
          declare: async (specs) => {
            lastMadeServeSpecs = specs;
            await mesh.setServes(desiredServes());
          },
          remove: async (serveId) => await mesh.removeServe(serveId),
          states: () => mesh.serves(),
          observed: async () => await mesh.observedServes(),
          on: (cb) => {
            mesh.on("serves-changed", cb);
            return () => mesh.off("serves-changed", cb);
          },
        },
        rows: {
          get: (appId) => indexApps.table.get(appId),
          // made-app-service's `MadeAppRows.speaks` doc: the first walk landed
          // AND rosetta's library has finished its first reading
          speaks: () => indexApps.ready && indexApps.libraryReady === true,
          // item 588: the newest rows, newest first, for the capture at publish (the table's order never moves)
          newest: (limit) => newestOf(indexApps.table, limit),
          presentation: async (appId, presentationId) => {
            let cursor: string | undefined;
            do {
              const page = await index.artifacts({
                artifactId: appId,
                limit: MADE_APP_LIMITS.WALK_PAGE,
                ...(cursor !== undefined ? { cursor } : {}),
              });
              const entry = page.entries.find((e) => e.publication.id === presentationId);
              if (entry !== undefined) {
                return {
                  presentationId,
                  sessionId: entry.publication.session_id,
                  ...(entry.asset?.digest !== undefined ? { digest: entry.asset.digest } : {}),
                  availability: MadeAppAvailability.parse(entry.availability),
                };
              }
              cursor = page.next_cursor ?? undefined;
            } while (cursor !== undefined);
            return undefined;
          },
        },
        exporter: config.madeApps?.exporter ?? rosettaExporter,
        view: config.madeApps?.view ?? madeView,
        linkedLogin,
        selfDnsName: () => {
          const url = mesh.serves().find((serve) => serve.name === "product")?.url;
          if (url === undefined) return undefined;
          try {
            return canonicalTailnetDnsName(new URL(url).hostname);
          } catch {
            return undefined;
          }
        },
        otherReservedPorts: () => artifacts.reservedPorts(),
        otherLiveObjects: () => artifacts.health().count,
        capturePreviewAvailable: () => api.artifactPreviewCaptureAvailable(),
        capturePreview: async (params) =>
          await audit.requiredSystem(
            {
              action: "artifact.preview.capture",
              target: { kind: "made-app", id: params.artifactId },
            },
            async () => await api.captureArtifactPreview(params),
            () => ({ outcome: "succeeded" }),
          ),
        ...(config.madeApps?.openWaitMs !== undefined
          ? { openWaitMs: config.madeApps.openWaitMs }
          : {}),
        logger,
      });
      // a capture stamps the app's own row again (3a), as one frame
      service.on("previews-changed", (appIds) => indexApps.restampIntents(appIds));
      return service;
    };
    // the table first speaks, or a row or the standing moved: an app's fold key
    // (so its intent) is read from its row, so keep, hide and the idle close are
    // applied again (made-app-service's `reconsider`, load-bearing for L8)
    indexApps.on("changed", () => void madeAppsRef?.reconsider());
    // item 588: a shell that can draw registers: a capture owed while none could is drawn now
    api.onShellRegistered(() => void madeAppsRef?.reconsider());
    // a link, an unlink, another account: every made serve is re-gated
    links.on("changed", () => void madeAppsRef?.relink());
    // the previews serve's URL may have moved: every peer subscriber hears the
    // standing at once (index-apps.ts' `standingChanged`)
    mesh.on("serves-changed", () => indexApps.standingChanged());

    // SUPERSEDED = another fieldd owns the native plane now; this one is done.
    // The flag also closes the small gap where takeover happens before this
    // listener is attached or while ProductApi is still binding its port.
    let fatalReason: string | null = null;
    const stopForSupersession = () => {
      if (fatalReason) return;
      fatalReason = "superseded: another fieldd took over this device's native plane";
      supersessionReported = true;
      vaultRoutes?.close();
      logger.fatal(
        "fieldd.lifecycle.superseded",
        "fieldd was superseded by another native-plane owner",
      );
      // Refuse new work immediately, then preserve teardown audit ordering:
      // service leases revoke before the audit writer and logger close.
      supervisor.stop(); // the new owner supervises the plane now, not us
      api.close();
      docLane.close();
      const picturesClosed = boardPictures.close();
      void appData.close(); // PB-3 — the app door, with its live streams
      const reason = fatalReason;
      placeScanner.dispose(); // PJ-1 — no scan asks a worker that is leaving
      void projectRecords.dispose();
      projectGroups.dispose();
      offActed();
      void (async () => {
        await Promise.allSettled([
          updateManager.dispose(),
          serviceHost?.stopAll() ?? Promise.resolve(),
          processes.stopAll(),
          Promise.resolve(agentUsage.stop()), // AR-5d — stop asking before the runtime goes
          // AR-7b — the gateway closes and withdraws ITS rendezvous (never the
          // successor's) before the runs are released
          (gateway?.stop() ?? Promise.resolve())
            .catch(() => undefined)
            .then(() => {
              lastRun?.dispose(); // LR — the last picture, taken while the board still stands
              monitor?.dispose(); // MV-3a — off the runtime's bus before the runs go
              spend?.dispose();
              return agents.dispose();
            }),
          // the successor spawns its own rosettad over the SAME db — ours must
          // be gone first, and stop() resolves only after the real exit
          rosettad?.stop() ?? Promise.resolve(),
          workspace.stop(), // FS-1a — the files worker leaves with the daemon
          transcriptHost.stop(), // TH-1 — and the transcript worker
          picturesClosed, // 2026-12-16 — a picture being written is whole or taken back
        ]);
        await settleDocHolders(); // DS-5d — the holders ledger's last write, bounded (M176)
        indexTail.dispose(); // SP-6 — the session sockets close with the daemon they follow
        indexLive.dispose(); // HR-V2 (vfs-4) — no publish after the daemon it reloads
        sparkSpine.dispose(); // HR-V2 (vfs-6) — and no line after the listing it reads
        prices.dispose();
        indexCatalog.dispose();
        indexApps.dispose(); // MA-3e — no library read outlives the catalog it follows
        runtimeDiagnostics.dispose();
        detachHealthSources?.();
        links.stop();
        await presenceRooms?.stop();
        toolPlane?.stop();
        needsQueue?.stop();
        docSync?.stop();
        laneLink.close();
        await docs.dispose();
        shares.dispose(); // PB-2 — the door stays up for the successor, which adopts it
        const artifactDrain = artifacts.dispose();
        // MA-3e — the made serves stay up for the successor, which adopts them
        const madeAppsDrain = madeAppsRef?.dispose();
        board.dispose(); // DS-3 — its hubs' upstreams close before the manager goes
        indexMesh?.dispose(); // DS-6 — the replicas are written before the links go
        appsMesh?.dispose(); // MA-3e — and the made apps' replicas, the same way
        dealtIconsRef?.dispose(); // AP-2 — and the dealt icons beside them
        installedFollowRef?.dispose(); // IN-3
        federatedSubs.dispose(); // before peers: a dying link must not trigger recovery
        peers.dispose();
        indexServe?.dispose(); // SP-3 — stop re-aiming rosettad's serve before the mesh goes
        transcriptServe.dispose(); // SP-7a — and the transcript worker's
        freewayServe.dispose(); // F1 — the floor keeps the serve: FW-L10
        freewayFloor.dispose();
        // DS-1b — a superseded daemon KEEPS its egress routes: the floor answers
        // only the successor now, which re-answers each route by its id
        egressCellRewriter?.dispose({ keepFloorRoutes: true });
        indexForwarding.dispose({ keepFloorRoutes: true }); // DS-7 — the same rule
        terminalServe.dispose(); // TM-2 — stop reconciling routes before the mesh goes
        devices.dispose();
        terminals.dispose();
        services.dispose();
        settings.dispose();
        plugins.dispose();
        await kvStore.drain();
        diagnosticsService.dispose();
        vitalsService.dispose();
        vitalsProfiler.dispose();
        endDeathWatches();
        native.close();
        await artifactDrain;
        await madeAppsDrain;
        await audit.close().catch(() => undefined);
        await closeLogging();
      })().finally(() => config.onFatal?.(reason));
    };
    native.on("superseded", stopForSupersession);
    if (native.superseded) stopForSupersession();

    let controlPort: number;
    try {
      if (fatalReason) throw new Error(fatalReason);
      // Item 406, S3's fold (VF-PM 06:18Z, (5a)) — the door's refusal predicate is filled from the
      // settings document BEFORE the door listens. The roster's first registry pass comes after the
      // listen (below), and until it the door read no refusal: a removed phone's hello in that
      // instant was admitted, and a same-uid process can make that instant by restarting fieldd.
      // The read never throws (a failure keeps the empty reading and says so).
      await devices.loadRefusals();
      controlPort = await api.listen();
      if (fatalReason || native.superseded || native.closed)
        throw new Error(fatalReason ?? "native link closed during Product API startup");
      // Bind is intentionally included in the same rollback scope as the
      // post-bind service initialization. A migration/storage failure may not
      // leave a zombie ProductAPI listener behind.
      await devices.sync();
      // Item 429 — the door's OWN declare, the first that carries its port, once the roster's first
      // pass has ended: every refusal it adds (a refused phone's new node) stands before any hello
      // can arrive on the tailnet. It waits on the floor's answers and no other subsystem; a floor
      // that never answers keeps the door shut.
      doorPort = controlPort;
      lastServeAllowLogin = linkedLogin();
      void mesh.setServes(desiredServes()).catch((error: unknown) => {
        // mesh down/degraded: the next declare re-runs the reconcile, as the links path's says
        serveLog.debug("fieldd.serve.door_declare_deferred", "the door's serve deferred", {
          error: String(error),
        });
      });
      // S3's fold, (5b) — the roster has passed: what stood at boot is swept now, by node id and
      // exact freeway client (field-native outlived the last fieldd, and may hold its keyrings).
      // No audit row; one diagnostics line per refusal that closed something. Never rejects.
      void deviceRemoval.sweepSeeded();
      // PB-3 — the app door listens before the serves are declared, so a published app's carries its route. A door
      // that cannot listen costs the apps' data calls, never the boot.
      await appData.door
        .start()
        .catch((error: unknown) =>
          logger.error("fieldd.app_data.door_unbound", "The app door could not listen", error),
        );
      // MA-3e — built now that the device id is the mesh's (see `buildMadeApps`),
      // and before AH's start, whose first reconcile reads its reservations
      madeAppsRef = buildMadeApps();
      await artifacts.start();
      await madeAppsRef.start();
      // PB-1 — re-point any published app whose serve is not on its version (a crash between the record and the serve)
      await publish.start();
      // PB-2 — the door adopted (it outlives this process on the floor) or reopened with the kept shares' table. Not
      // awaited: its first pass asks the floor (the serve list, the Funnel status), and the boot waits on no mesh ask
      void shares.start();
      madeAppsRef.on("previews-changed", () => void shares.sync());
      if (fatalReason || native.superseded || native.closed)
        throw new Error(fatalReason ?? "native link closed during service initialization");
    } catch (e) {
      detachHealthSources?.();
      api.close();
      docLane.close(); // release the lane port before the outer rollback runs
      await boardPictures.close();
      await updateManager.dispose();
      runtimeDiagnostics.dispose();
      await presenceRooms?.stop();
      toolPlane?.stop();
      needsQueue?.stop();
      docSync?.stop();
      laneLink.close();
      await docs.dispose();
      shares.dispose(); // PB-2
      const artifactDrain = artifacts.dispose();
      const madeAppsDrain = madeAppsRef?.dispose(); // MA-3e
      void appData.close(); // PB-3
      board.dispose();
      indexTail.dispose();
      placeScanner.dispose();
      void projectRecords.dispose();
      projectGroups.dispose();
      offActed();
      prices.dispose();
      indexCatalog.dispose();
      indexApps.dispose(); // MA-3e
      indexMesh?.dispose();
      appsMesh?.dispose(); // MA-3e
      dealtIconsRef?.dispose(); // AP-2
      installedFollowRef?.dispose(); // IN-3
      federatedSubs.dispose();
      peers.dispose();
      indexServe?.dispose(); // SP-3 — stop re-aiming rosettad's serve before the mesh goes
      transcriptServe.dispose(); // SP-7a — and the transcript worker's
      freewayServe.dispose(); // F1 — the floor keeps the serve: FW-L10
      freewayFloor.dispose();
      egressCellRewriter?.dispose(); // DS-1b — the last release takes each route off the floor
      indexForwarding.dispose(); // DS-7 — and each index route
      void egressRoutes.dispose();
      terminalServe.dispose(); // TM-2 — stop reconciling routes before the mesh goes
      devices.dispose();
      terminals.dispose();
      services.dispose();
      settings.dispose();
      plugins.dispose();
      diagnosticsService.dispose();
      vitalsService.dispose();
      vitalsProfiler.dispose();
      endDeathWatches();
      native.close();
      await artifactDrain;
      await madeAppsDrain;
      throw e;
    }

    // C3 — the first real serve (design-00 §4.1 / foundations §2.9): fieldd's
    // own product API over the tailnet, plain-HTTP-in-WireGuard, gated by the
    // secret route the ProductApi's tailnet door verifies. AH-1 — the serve
    // SET is now composed: ArtifactService (constructed above, before the
    // supersession closure could ever reach it) owns the artifact serves, the
    // daemon prepends the product serve, and one declarative set replays on
    // every native (re)connect. Initialization is awaited so a one-time C6
    // migration is durable before the product methods become callable; mesh
    // disabled still resolves promptly into honest `starting` states.
    // AH-2 binds every public slice to the durable mesh device id. Resolve and
    // publish DeviceService first; mesh-down still resolves into its stable
    // local fallback and a later reconnect moves/re-publishes the self slice.
    detachArtifactHealth = artifacts.onChanged(() => emitHealth());
    api.register("artifact.publish", async (ctx, params) => {
      const parsed = ArtifactPublishParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected artifactId/title/source (or the one-window legacy name/target shape)",
          false,
          { issue: parsed.error.issues[0]?.message },
        );
      const v2 = ArtifactPublishV2Params.safeParse(parsed.data);
      const legacy = v2.success ? null : LegacyArtifactPublishParams.parse(parsed.data);
      const targetId = v2.success ? v2.data.artifactId : legacy!.name;
      const kind = v2.success ? v2.data.source.kind : legacy!.target.kind;
      return await audit.required(
        ctx,
        {
          action: "artifact.publish",
          target: { kind: "artifact", id: targetId },
          attrs: { kind },
        },
        () => artifacts.publish(parsed.data),
        (status) => ({
          outcome: "succeeded",
          attrs: { artifactId: status.artifactId, status: status.status },
        }),
      );
    });
    api.register("artifact.update", async (ctx, params) => {
      const parsed = ArtifactUpdateParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "malformed artifact.update params", false, {
          issue: parsed.error.issues[0]?.message,
        });
      return await audit.required(
        ctx,
        { action: "artifact.update", target: { kind: "artifact", id: parsed.data.artifactId } },
        () => artifacts.update(parsed.data),
        (status) => ({ outcome: "succeeded", attrs: { status: status.status } }),
      );
    });
    api.register("artifact.unpublish", async (ctx, params) => {
      const parsed = ArtifactUnpublishParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { artifactId } (or one-window legacy { name })",
          false,
        );
      const targetId =
        typeof parsed.data.artifactId === "string"
          ? parsed.data.artifactId
          : String(parsed.data.name);
      return await audit.required(
        ctx,
        { action: "artifact.unpublish", target: { kind: "artifact", id: targetId } },
        async () => {
          const result = await artifacts.unpublish(parsed.data);
          // PB-1 — a published app unpublished from a window takes its record and kept versions with it
          if (result.removed && publish.has(targetId)) await publish.forget(targetId);
          return result;
        },
        (result) => ({
          outcome: result.removed ? "succeeded" : "cancelled",
          ...(!result.removed ? { reasonCode: "ARTIFACT_NOT_FOUND" } : {}),
        }),
      );
    });
    api.register("artifact.refreshPreview", async (ctx, params) => {
      const parsed = ArtifactRefreshPreviewParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactId: ULID }", false);
      // Item 517: a person's Refresh preview is audited at its door with the
      // person who asked, as publish, update and unpublish are. The capture it
      // causes stays fieldd's own act (`artifact.preview.capture`, the system's).
      return await audit.required(
        ctx,
        {
          action: "artifact.preview.refresh",
          target: { kind: "artifact", id: parsed.data.artifactId },
        },
        () => artifacts.refreshPreview(parsed.data.artifactId),
        (result) => ({
          outcome: result.captured ? "succeeded" : "cancelled",
          ...(!result.captured ? { reasonCode: "PREVIEW_NOT_CAPTURED" } : {}),
        }),
      );
    });
    // PB-1 (track PB; PB-D2 (a)) — a published app's versions. The list is the window's and the phone's read
    // (`apps.use`, federate: a `device` carries it to the app's desktop, which answers it); making a version current
    // and dropping one are the window's acts on this desktop (`artifact.publish`, local), each audited with the
    // version, never a path.
    api.register("artifact.versions", (ctx, params) => {
      admitApps(ctx, "artifact.versions", true);
      const parsed = ArtifactVersionsParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactId, device? }", false);
      return publish.versions(parsed.data.artifactId);
    });
    api.register("artifact.version.show", async (ctx, params) => {
      const parsed = ArtifactVersionShowParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactId, version }", false);
      return await audit.required(
        ctx,
        {
          action: "artifact.version.show",
          target: { kind: "artifact", id: parsed.data.artifactId },
          attrs: { version: parsed.data.version },
        },
        () => publish.show(parsed.data.artifactId, parsed.data.version),
        (status) => ({ outcome: "succeeded", attrs: { status: status.status } }),
      );
    });
    api.register("artifact.version.drop", async (ctx, params) => {
      const parsed = ArtifactVersionDropParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactId, version }", false);
      return await audit.required(
        ctx,
        {
          action: "artifact.version.drop",
          target: { kind: "artifact", id: parsed.data.artifactId },
          attrs: { version: parsed.data.version },
        },
        () => publish.drop(parsed.data.artifactId, parsed.data.version),
        (result) => ({
          outcome: result.dropped ? "succeeded" : "cancelled",
          ...(!result.dropped ? { reasonCode: "VERSION_NOT_FOUND" } : {}),
        }),
      );
    });
    // 2026-12-19 — Settings → Storage's act on one app or page: its versions published more than
    // APP_PUBLISH.OLD_VERSION_DAYS days ago go in one step, never the one on show and never the newest. A desktop
    // caller's alone (`settings.manage`); audited with how many went, never a path.
    api.register("artifact.version.dropOlder", async (ctx, params) => {
      requireDesktopCaller(ctx);
      const parsed = ArtifactVersionDropOlderParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactId }", false);
      return await audit.required(
        ctx,
        {
          action: "artifact.version.drop_older",
          target: { kind: "artifact", id: parsed.data.artifactId },
        },
        () => publish.dropOlder(parsed.data.artifactId),
        (result) => ({
          outcome: result.dropped > 0 ? "succeeded" : "cancelled",
          ...(result.dropped === 0 ? { reasonCode: "NO_OLD_VERSION" } : {}),
          attrs: { dropped: result.dropped },
        }),
      );
    });
    // PB-2 (PB-D8 (a)) — Share: the person's press from a window, or the phone asking its home, which carries the call
    // whole to the app's desktop (`federate`: a `device` routes it). Every open and close is audited by its target,
    // never its key. The board is this desktop's door and shares, whole.
    const parseShare = (method: string, params: unknown) => {
      // the shares are kept in the published apps' record: while it cannot be read, no share's state is known
      publish.assertReadable();
      const parsed = ShareParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `${method}: expected { target: { kind: "app", artifactId } | { kind: "page", appId }, device? }`,
          false,
        );
      return parsed.data.target;
    };
    const shareAuditTarget = (target: ShareParams["target"]) =>
      target.kind === "app"
        ? { kind: "artifact", id: target.artifactId }
        : { kind: "made-app", id: target.appId };
    api.register("artifact.share.open", async (ctx, params) => {
      admitApps(ctx, "artifact.share.open", true);
      const target = parseShare("artifact.share.open", params);
      return await shares.openAudited(target, (effect, rollback) =>
        audit.required(
          ctx,
          { action: "artifact.share.open", target: shareAuditTarget(target) },
          effect,
          (view) => ({ outcome: "succeeded", attrs: { state: view.state } }),
          rollback,
        ),
      );
    });
    api.register("artifact.share.close", async (ctx, params) => {
      admitApps(ctx, "artifact.share.close", true);
      const target = parseShare("artifact.share.close", params);
      return await shares.closeAudited(target, (effect) =>
        audit.required(
          ctx,
          { action: "artifact.share.close", target: shareAuditTarget(target) },
          effect,
          () => ({ outcome: "succeeded" }),
        ),
      );
    });
    api.register("artifact.share.state", (ctx, params) => {
      admitApps(ctx, "artifact.share.state", true);
      return shares.view(parseShare("artifact.share.state", params));
    });
    api.registerSubscription("artifact.share.subscribe", (ctx, _params, emit) => {
      admitApps(ctx, "artifact.share.subscribe", false);
      return wholeValueDoor(
        { read: () => shares.board(), onChange: (listener) => shares.onBoard(() => listener()) },
        emit,
        { onError: streamFrameFailed("artifact.share.subscribe") },
      );
    });
    // AP-3 (2026-12-04; the lead's ruling 1, R4): an app's star and last open are joined at THIS door from the
    // settings document, as `IndexApp`'s are at the fold's door; a row's own (a replicated claim) is never read.
    // PB-1 (2026-12-04; AP-D5 (a)): a published app's project is joined here too, from the root of the session that
    // last published it on the app's own desktop (`appProjectOf`, the fold's join), never a row's word. An app no
    // agent session published, or published before its row named one, joins none: it stands on No project.
    const artifactsWithIntents = (): ArtifactView[] =>
      artifacts.artifacts().map((view) => {
        const { kept: _kept, openedAt: _openedAt, published, ...row } = view;
        const intent = keptApps.ofArtifact(view.artifactId);
        return {
          ...row,
          ...(published !== undefined
            ? { published: publishedWithProject(published, view.originDeviceId, appProjectOf) }
            : {}),
          ...(intent?.kept === true ? { kept: true as const } : {}),
          ...(intent?.openedAt !== undefined ? { openedAt: intent.openedAt } : {}),
        };
      });
    api.register("artifact.list", () => ({ artifacts: artifactsWithIntents() }));
    // SP-1 — whole lists (`ArtifactView[]`), the newest standing, at the
    // stream floor: the wire the kit and Live read is unchanged. AP-3: a move
    // of the person's stars or opens sends the list again.
    api.registerSubscription("artifact.subscribe", (_ctx, _params, emit) =>
      wholeValueDoor(
        {
          read: artifactsWithIntents,
          onChange: (listener) => {
            const catalog = artifacts.onCatalogChanged(() => listener());
            const intents = keptApps.onChanged(() => listener());
            return () => {
              catalog();
              intents();
            };
          },
        },
        emit,
        { onError: streamFrameFailed("artifact.subscribe") },
      ),
    );
    // MA-3e — open a MADE app, and keep one (methods.ts' MA-1a rows;
    // `apps.use`). `artifact.open` is `federate`: a `device` carries it WHOLE to
    // the app's desktop, which answers from its own rule and audits the act;
    // the forward hook below is the home's say over what came back.
    // `artifact.mark` is `local`: the person's intent, the home's (slice 3h).
    //  - REVEAL (the lead's ruling on L4, C1 and C2): the window never holds
    //    `shell.open`, so it asks `reveal` and the ANSWERING HOME opens the
    //    validated URL through its own shell's `shell.openLink`, as
    //    `terminal.link.open` does (internal: main sees fieldd, never the
    //    window). Only a desktop window on this machine may ask it (a local
    //    token or the shell, over loopback); the phone opens the URL itself, so
    //    its `reveal` is refused before anything opens. The origin ignores a
    //    routed `reveal` (its caller is the carrier, and the hook cannot strip
    //    what it carries). The home audits `artifact.made.reveal`, never the
    //    URL, and a reveal the shell refused fails the call with the shell's
    //    word (the serve stays up; a retry finds it).
    //  - The open is audited where it is ANSWERED (`artifact.made.open`, its
    //    attempt before its effect): on the origin, as the window or the phone
    //    behind the carrier (`onBehalfOf`, recorded, never authority: DS-L7).
    //  - THE LOCAL ROAD (MA-D16, 2026-11-24): a desktop with no linked login
    //    has no serve to carry an app, so its own window's `reveal` is answered
    //    by a FILE: the service builds the app's local view (its head carries
    //    the page's policy, MA-L7) and this desktop's shell hands that file to
    //    the browser through `shell.openMadeApp`, told the app and its page's
    //    digest and never a path. The answer is `local`, with no URL: nothing
    //    listens. Both acts are audited as the served road's are
    //    (`artifact.made.open` with its state, then `artifact.made.reveal`). An
    //    open with no `reveal` is still refused `not-linked` by the service:
    //    there is no one to open it for. A login that links between this check
    //    and the service's turn costs nothing: the file opens, and the next
    //    open serves.
    const revealsFor = (ctx: CallerContext): boolean =>
      (ctx.principal.kind === "local-token" || ctx.principal.kind === "shell-main") &&
      ctx.transport === "ws-loopback";
    const refuseReveal = (ctx: CallerContext, asked: boolean): void => {
      if (!asked || revealsFor(ctx) || ctx.principal.kind === "peer-fieldd") return;
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "reveal is a desktop window's ask of its own desktop; the phone opens the URL itself",
        false,
        { method: "artifact.open" },
      );
    };
    // A window is handed the URL standard's own spelling of the validated
    // root URL, as `terminal.link.open` hands it (`ShellLinkUrl`: the shell
    // judges exactly that string). A listener reports `https://host:port` and
    // the standard writes `https://host:port/`: only the root's slash differs,
    // never the host or the port, so it is the same URL and nothing is
    // rewritten (C16). The answer keeps the listener's own spelling.
    // *IN-2 (2026-12-03): it was the browser that was handed it (`openServed`, `shell.openLink`).*
    // IN-2 (2026-12-03; AW-D2 (a), AT-D1 (b)) — every open of an app on this Mac is a window of its own: where the
    // validated root URL went to the browser, main opens (or brings forward) the app's window with it, on the app's
    // own partition and through the page proxy (DS-9). The URL is the same string the browser was handed. The
    // window's facts are read here, where they live: the app's fold as this desktop's own window reads it (its name,
    // its maker, its project's ink, Keep as the star, AW-D7 (a)) and its desktop's name. An app no copy holds yet
    // wears its id's facts alone.
    const windowUrl = (url: string): string => {
      const href = ShellLinkUrl.safeParse(new URL(url).href);
      if (!href.success)
        throw new RpcCallError(
          "INTERNAL",
          "the served URL has no spelling a window can be handed",
          false,
        );
      return href.data;
    };
    const desktopWords = (device: string): string =>
      devices.get(device)?.name ?? (device === devices.currentDeviceId() ? "This Mac" : device);
    const windowCatalog = createAgentCatalogReaders(config.agentCatalog ?? AGENT_CATALOG);
    const madeWindow = (device: string, appId: string, url: string): ShellOpenAppWindowParams => {
      const row = appsMesh?.windowRow(device, appId);
      const maker =
        row === undefined
          ? undefined
          : row.provider !== undefined
            ? windowCatalog.entry(row.provider)?.label
            : row.kind !== undefined
              ? (() => {
                  const id = windowCatalog.idForKind(row.kind);
                  return id === undefined ? undefined : windowCatalog.entry(id)?.label;
                })()
              : undefined;
      const day = row?.publishedAt ?? row?.capturedAt;
      const previewsBase = appsMesh
        ?.sources("mesh")
        .find((each) => each.device === device)?.previewsBase;
      const preview =
        row?.preview !== undefined && previewsBase !== undefined
          ? madeAppPreviewUrl(previewsBase, row.preview)
          : undefined;
      return {
        target: { kind: "page", appId },
        device,
        url: windowUrl(url),
        title: (row?.title ?? appId.slice(0, 12)).slice(0, APP_WINDOW.TITLE_CHARS),
        desktop: desktopWords(device).slice(0, APP_WINDOW.WORDS_CHARS),
        ...(maker !== undefined ? { maker: maker.slice(0, APP_WINDOW.WORDS_CHARS) } : {}),
        ...(day !== undefined && Number.isFinite(day) && day >= 0 ? { day: Math.floor(day) } : {}),
        ...(row?.ink !== undefined ? { ink: row.ink } : {}),
        // IN-2 wiring (2026-12-04): the star by target (`artifact.mark {target, kept}`), and the page's preview, the
        // address its card's picture is fetched from (the shelf's own source: the desktop's previews base)
        ...(row !== undefined ? { favorite: { on: row.kept === true } } : {}),
        ...(preview !== undefined ? { preview } : {}),
      };
    };
    const revealMade = async (
      ctx: CallerContext,
      app: { appId: string; device: string },
      url: string,
    ): Promise<void> => {
      await audit.required(
        ctx,
        { action: "artifact.made.reveal", target: { kind: "made-app", id: app.appId } },
        async () => {
          await api.openAppWindow(madeWindow(app.device, app.appId, url));
        },
        () => ({ outcome: "succeeded" }),
      );
    };
    // A3 (2026-12-03; AP-D8 (a), Recent is what you opened last, on any
    // device): the HOME records the person's open once it answers, under the
    // app's fold key, in the settings document every desktop shares
    // (`madeApps.opened`). An open that reached this desktop from a peer is
    // the home's to record, never the origin's, so it is recorded once. The
    // write never holds the answer back, and a failed one is logged, never
    // the open's failure.
    // AP-3 (2026-12-04; the lead's ruling 1, R4): an APP's open, recorded as a page's is, under the app's own key
    const recordArtifactOpened = (ctx: CallerContext, artifactId: string): void => {
      if (ctx.principal.kind === "peer-fieldd") return;
      void keptApps
        .openedArtifact(artifactId, ctx.clientKind === "shell-main" ? "shell" : "apps")
        .catch((error: unknown) =>
          logger.warn("fieldd.artifacts.opened_write_failed", "An app's open was not recorded", {
            error: error instanceof Error ? error.name : String(error),
          }),
        );
    };
    // AP-3 — `artifact.mark` by target: an app's star, or a page's by its appId (found in the fold, then marked as the
    // first form marks it), and an open a door made itself (`opened`). The audit's target is the key's sha256, as the
    // first form's is, under the same action.
    const markTarget = async (
      ctx: CallerContext,
      params: unknown,
    ): Promise<ArtifactMarkTargetResult> => {
      const parsed = ArtifactMarkTargetParams.safeParse(params);
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { target: { kind: "app", artifactId } | { kind: "page", appId, device? }, kept?: boolean, opened?: true }',
          false,
        );
      const { target, kept, opened } = parsed.data;
      const by = ctx.clientKind === "shell-main" ? "shell" : "apps";
      // PB-8 (2026-12-04) — a PUBLISHED page (a row of the artifact catalog, `published.pageId`): its star and last open
      // are its artifact's, as an app's are; a History page's are its fold key's, below
      const artifactId =
        target.kind === "app"
          ? target.artifactId
          : artifacts.artifacts().find((view) => view.published?.pageId === target.appId)
              ?.artifactId;
      if (artifactId !== undefined) {
        if (kept !== undefined && keptApps.fullArtifact(artifactId, kept)) throw madeAppKeptFull();
        if (opened === true) await keptApps.openedArtifact(artifactId, by);
        if (kept === undefined) {
          const intent = keptApps.ofArtifact(artifactId);
          return {
            target,
            kept: intent?.kept === true,
            ...(intent?.openedAt !== undefined ? { openedAt: intent.openedAt } : {}),
          };
        }
        const answer = await audit.required(
          ctx,
          {
            action: "artifact.made.mark",
            target: { kind: "artifact", id: artifactIntentKey(artifactId) },
            attrs: { kept },
          },
          () => keptApps.markArtifact(artifactId, kept, by),
          () => ({ outcome: "succeeded", attrs: { kept } }),
        );
        return { target, ...answer };
      }
      if (target.kind === "app") throw new RpcCallError("NOT_FOUND", "no such app", false);
      const foldKey = appsMesh?.foldKeyOfPage(target.appId, target.device);
      if (foldKey === undefined)
        throw new RpcCallError("NOT_FOUND", "no page with that id is in the fold", false);
      if (kept !== undefined && keptApps.full(foldKey, kept)) throw madeAppKeptFull();
      if (opened === true) await keptApps.opened(foldKey, by);
      if (kept !== undefined)
        await audit.required(
          ctx,
          {
            action: "artifact.made.mark",
            target: { kind: "made-app", id: madeAppKeptKey(foldKey) },
            attrs: { kept },
          },
          () => keptApps.mark(foldKey, kept, by),
          () => ({ outcome: "succeeded", attrs: { kept } }),
        );
      const intent = keptApps.of(foldKey);
      return {
        target,
        kept: intent?.kept === true,
        ...(intent?.openedAt !== undefined ? { openedAt: intent.openedAt } : {}),
      };
    };
    const recordOpened = (ctx: CallerContext, device: string, appId: string): void => {
      if (ctx.principal.kind === "peer-fieldd") return;
      const foldKey = appsMesh?.foldKeyOf(device, appId);
      if (foldKey === undefined) return;
      void keptApps
        .opened(foldKey, ctx.clientKind === "shell-main" ? "shell" : "apps")
        .catch((error: unknown) =>
          logger.warn("fieldd.made_apps.opened_write_failed", "An app's open was not recorded", {
            error: error instanceof Error ? error.name : String(error),
          }),
        );
    };
    api.register("artifact.open", async (ctx, params): Promise<ArtifactOpenResult> => {
      admitApps(ctx, "artifact.open", true);
      const parsed = ArtifactOpenParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "expected { appId, device?, presentationId?, reveal?: true }",
          false,
        );
      const { appId, presentationId, reveal } = parsed.data;
      refuseReveal(ctx, reveal === true);
      const service = requireMadeApps();
      const asked = { appId, ...(presentationId !== undefined ? { presentationId } : {}) };
      if (reveal === true && revealsFor(ctx) && linkedLogin() === null) {
        const local = await audit.required(
          ctx,
          { action: "artifact.made.open", target: { kind: "made-app", id: appId } },
          () => service.openLocal(asked),
          () => ({ outcome: "succeeded", attrs: { state: "local" } }),
        );
        await audit.required(
          ctx,
          { action: "artifact.made.reveal", target: { kind: "made-app", id: appId } },
          async () => {
            const view = { appId: local.appId, digest: local.digest };
            const history = config.storage?.history;
            if (!history) return api.openMadeApp(view);
            let captureProof: string;
            try {
              history.checkStorage();
              const reference = await localCaptureReference(
                config.dataDir,
                local.appId,
                local.digest,
              );
              history.checkStorage();
              if (reference.root !== history.roots.servedRoot || reference.pid !== process.pid)
                throw new Error("Wrong capture owner");
              captureProof = reference.proof;
            } catch {
              throw new RpcCallError("UNAVAILABLE", "Local capture unavailable", false);
            }
            return api.openMadeApp({ ...view, captureProof });
          },
          () => ({ outcome: "succeeded" }),
        );
        recordOpened(ctx, devices.currentDeviceId(), appId);
        return { state: "local", reach: local.reach };
      }
      const answer = await audit.required(
        ctx,
        { action: "artifact.made.open", target: { kind: "made-app", id: appId } },
        () => service.open(asked),
        (opened) => ({ outcome: "succeeded", attrs: { state: opened.state } }),
      );
      // this desktop answered its own window: the home is the origin, and the
      // URL is the one its own listener reported (made-app-service validates it)
      if (reveal === true && revealsFor(ctx) && answer.url !== undefined)
        await revealMade(ctx, { appId, device: devices.currentDeviceId() }, answer.url);
      recordOpened(ctx, devices.currentDeviceId(), appId);
      return answer;
    });
    // FL-2a — open a LIVE app (DESIGN.md §8 "Artifacts"). The panel is the window's since FL-2 and
    // the window never holds `shell.open` (above), so it names a row of this desktop's catalog and
    // this desktop opens that row's URL through its shell: no caller's URL reaches the browser. A
    // refusal opens nothing and audits nothing, and the record never holds the URL.
    api.register("artifact.reveal", async (ctx, params): Promise<ArtifactRevealResult> => {
      admitApps(ctx, "artifact.reveal", false);
      const parsed = ArtifactRevealParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError("PRECONDITION_FAILED", "expected { artifactKey }", false);
      if (!revealsFor(ctx))
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "reveal is a desktop window's ask of its own desktop; the phone opens the URL itself",
          false,
          { method: "artifact.reveal" },
        );
      const row = artifacts
        .artifacts()
        .find((artifact) => artifact.artifactKey === parsed.data.artifactKey);
      if (row === undefined)
        throw new RpcCallError("NOT_FOUND", "that app no longer exists", false);
      const { artifactId, url } = row;
      // PB-8 (2026-12-04) — a URL page is a site VibeField does not serve: it opens in the person's browser, never in
      // an app window (the lead's default), audited as an app's open is
      if (row.kind === "link") {
        const link = row.link === undefined ? undefined : ShellLinkUrl.safeParse(row.link);
        if (link === undefined || !link.success)
          throw new RpcCallError("PRECONDITION_FAILED", "that page has no link to open", false);
        const opened = await audit.required(
          ctx,
          { action: "artifact.live.reveal", target: { kind: "artifact", id: artifactId } },
          async (): Promise<ArtifactRevealResult> => {
            await api.openLink({ url: link.data });
            return { opened: true };
          },
          () => ({ outcome: "succeeded" }),
        );
        recordArtifactOpened(ctx, artifactId);
        return opened;
      }
      if (url === undefined)
        throw new RpcCallError("PRECONDITION_FAILED", "that app has no URL to open", false);
      // PB-8 — a published page's window names it a page (no Install, no icon)
      const pageId = row.published?.kind === "page" ? row.published.pageId : undefined;
      const revealed = await audit.required(
        ctx,
        { action: "artifact.live.reveal", target: { kind: "artifact", id: artifactId } },
        async (): Promise<ArtifactRevealResult> => {
          // IN-2 (2026-12-03) — an app opens in a window of its own too. IN-2 wiring (2026-12-04): with its star
          // (the mark door by target), its dealt picture's address and, for a published app, that it has versions
          const icon =
            pageId === undefined
              ? artifactDealtIconUrl({ ...row, url }, APP_WINDOW.PICTURE_PX)
              : undefined;
          await api.openAppWindow({
            target:
              pageId === undefined ? { kind: "app", artifactId } : { kind: "page", appId: pageId },
            device: row.originDeviceId,
            url: windowUrl(url),
            title: row.title.slice(0, APP_WINDOW.TITLE_CHARS),
            desktop: (row.originDeviceName || desktopWords(row.originDeviceId)).slice(
              0,
              APP_WINDOW.WORDS_CHARS,
            ),
            day: row.publishedAt,
            favorite: { on: keptApps.ofArtifact(artifactId)?.kept === true },
            ...(icon !== undefined ? { icon } : {}),
            ...(row.published !== undefined
              ? {
                  published: {
                    version: row.published.version,
                    versions: row.published.versions,
                  },
                }
              : {}),
          });
          return { opened: true };
        },
        () => ({ outcome: "succeeded" }),
      );
      // AP-3 (ruling 1, R4): an app's open is the person's, recorded at the home as a page's is
      recordArtifactOpened(ctx, artifactId);
      return revealed;
    });
    // AP-2 (2026-12-04; the lead's ruling 1, R3) — deal this thing now and answer its face: the one door a page is
    // dealt by (the installer's, when a page is installed as a Mac app), and an app not dealt yet. The desktop the
    // caller is connected to writes the person's settings document (`local`). A thing it cannot name is NOT_FOUND,
    // so nothing fills the deals with things that do not exist. Not audited: a deal is the dealer's draw over the
    // deck, never the person's intent, and it opens and serves nothing. *Amended 2026-12-04 (the person's ruling of
    // that day: a page gets no icon; AP-7a):* an APP only. A page target is refused in its own word
    // (`ArtifactIconDealPageRefusal`, PRECONDITION_FAILED, never retryable) before anything is read or written.
    api.register("artifact.icon.deal", async (ctx, params): Promise<ArtifactIconDealResult> => {
      admitApps(ctx, "artifact.icon.deal", false);
      const parsed = ArtifactIconDealParams.safeParse(params ?? {});
      if (!parsed.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          'expected { target: { kind: "app", artifactId } }',
          false,
        );
      const pageRefused = (): RpcCallError => {
        const refusal: ArtifactIconDealPageRefusal = {
          service: MADE_APP_OPEN.SERVICE,
          reason: DEALT_ICON.REASON_PAGE,
        };
        return new RpcCallError("PRECONDITION_FAILED", "a page wears no icon", false, refusal);
      };
      if (parsed.data.target.kind === "page") throw pageRefused();
      const icons = dealtIconsRef;
      if (icons === null)
        throw new RpcCallError("UNAVAILABLE", "the dealt icons are not up yet", true, {
          service: MADE_APP_OPEN.SERVICE,
          state: "starting",
        });
      try {
        return { icon: await icons.dealNow(parsed.data.target) };
      } catch (error) {
        if (!(error instanceof DealtIconRefusal)) throw error;
        if (error.reason === "page") throw pageRefused();
        if (error.reason === "unknown")
          throw new RpcCallError("NOT_FOUND", "this desktop knows no such app", false);
        if (error.reason === "full")
          throw new RpcCallError(
            "RESOURCE_EXHAUSTED",
            `at most ${MADE_APP_LIMITS.INTENTS} things can be dealt an icon`,
            false,
            { limit: MADE_APP_LIMITS.INTENTS },
          );
        throw new RpcCallError("UNAVAILABLE", "icons cannot be dealt on this build", false, {
          service: MADE_APP_OPEN.SERVICE,
          state: DEALT_ICON.STATE_DECK_UNREADABLE,
        });
      }
    });
    // MA-3h — Keep at the home (the short path, James 2026-11-13): the person's
    // intent, written to this desktop's settings document and carried to every
    // desktop of the account as settings are (DS-5b). *Corrected 2026-11-13: it
    // answered MADE_APP_OPEN.STATE_INTENT_UNBUILT until 3h.*
    //  - The audit's target is the fold key's sha256, never the key: a hosted
    //    fold key is a URL, up to 2,055 characters, past an audit id's 256, and
    //    a record never holds a URL.
    //  - ONE action, `artifact.made.mark` (api.html's), its attrs {kept} on both
    //    records.
    //  - A keep past MADE_APP_LIMITS.INTENTS is refused before the audit, and
    //    writes nothing; a refusal with no effect writes no audit record.
    //  - `hidden` is retired (Hide dropped 2026-11-13): accepted beside `kept`,
    //    and ignored.
    api.register(
      "artifact.mark",
      async (ctx, params): Promise<ArtifactMarkResult | ArtifactMarkTargetResult> => {
        admitApps(ctx, "artifact.mark", false);
        // AP-3 (2026-12-04; the lead's ruling 1, R4): the second form, by target
        if (typeof params === "object" && params !== null && "target" in params)
          return await markTarget(ctx, params);
        const parsed = ArtifactMarkParams.safeParse(params ?? {});
        if (!parsed.success)
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            "expected { foldKey, kept: boolean }",
            false,
          );
        const foldKey = parsed.data.foldKey;
        const kept = parsed.data.kept === true;
        if (keptApps.full(foldKey, kept)) throw madeAppKeptFull();
        return await audit.required(
          ctx,
          {
            action: "artifact.made.mark",
            target: { kind: "made-app", id: madeAppKeptKey(foldKey) },
            attrs: { kept },
          },
          () => keptApps.mark(foldKey, kept, ctx.clientKind === "shell-main" ? "shell" : "apps"),
          () => ({ outcome: "succeeded", attrs: { kept } }),
        );
      },
    );
    // The home's say over a routed open (C16, "validate or strip"): the
    // origin's URL reaches the window only when it passes AH §6's root rule
    // (`artifactRootUrlClaim`) AND its host is the origin's MagicDNS name as
    // THIS desktop's roster authenticates it (`projectCatalogEntry`'s rule).
    // Otherwise the URL is stripped, never rewritten onto another host, and
    // the rest of the answer stands. Only a validated URL is revealed. The
    // caller is held to the door's gate here, before anything is carried (its
    // desktop sees only this daemon).
    api.wrapForward("artifact.open", async (ctx, device, params, carry) => {
      admitApps(ctx, "artifact.open", false);
      const asked = ArtifactOpenParams.safeParse(params ?? {});
      const reveal = asked.success && asked.data.reveal === true;
      refuseReveal(ctx, reveal);
      const carried = await carry();
      const read = ArtifactOpenResult.safeParse(carried);
      // an answer this build cannot read promises nothing is up (the contract's `starting`)
      if (!read.success) return { state: "starting" } satisfies ArtifactOpenResult;
      // the reader already reads a URL that fails AH §6's root rule as none
      // (`ArtifactOpenResult.url`), so the strip's reason reads what came
      const sent = (carried as { url?: unknown } | null | undefined)?.url;
      const { url, ...rest } = read.data;
      const claim = url === undefined ? null : artifactRootUrlClaim(url);
      const host = canonicalTailnetDnsName(devices.get(device)?.tailnetDnsName);
      const bound = claim !== null && host !== undefined && claim.hostname === host;
      if (sent !== undefined && !bound)
        logger.info(
          "fieldd.made_apps.forwarded_url_stripped",
          "A routed open's URL does not name its desktop as this roster knows it; it is stripped",
          { reason: claim === null ? "not-a-root-url" : host === undefined ? "no-name" : "host" },
        );
      const answer: ArtifactOpenResult = bound && url !== undefined ? { ...rest, url } : rest;
      if (reveal && asked.success && revealsFor(ctx) && answer.url !== undefined)
        await revealMade(ctx, { appId: asked.data.appId, device }, answer.url);
      if (asked.success) recordOpened(ctx, device, asked.data.appId);
      return answer;
    });
    mesh.on("reconciled", emitHealth);
    mesh.on("serves-changed", emitHealth);

    // -- ServiceHost (PLUG-P4, §14.2/§18): workers for service entries --
    serviceHost = new ServiceHost({
      registry: services,
      plugins,
      tokens,
      controlPort: () => controlPort,
      // item 603 (2026-11-19) — the persisted local id, which no link, unlink or relink moves: the roster's id moves
      // when the mesh identity arrives, and a service keyed by it refused itself as superseded mid-activation
      deviceId: () => devices.localDeviceId(),
      ...(config.serviceHarnessPath !== undefined
        ? { harnessPath: config.serviceHarnessPath }
        : {}),
      mintServiceLease: async (
        pluginId: string,
        _scopes: Scope[],
        observation: ServiceLeaseObservation,
      ) => {
        const currentScopes = (): Scope[] => {
          const record =
            observation.updateId === undefined
              ? plugins.get(pluginId)
              : updateManager.serviceCandidateRecord(pluginId, observation.updateId);
          const authority =
            record === undefined
              ? undefined
              : projectPluginAuthority("service", record.grantedCapabilities);
          if (
            record === undefined ||
            !record.enabled ||
            record.installRevision !== observation.installRevision ||
            record.manifestHash !== observation.manifestHash ||
            record.grantGeneration !== observation.grantGeneration ||
            authority?.fingerprint !== observation.authorityFingerprint
          )
            throw new RpcCallError(
              "CONFLICT",
              `service lease observation superseded for ${pluginId}`,
              false,
              { pluginKind: "PLUGIN_GRANT_GENERATION_MISMATCH" },
            );
          return authority.capabilities.filter((capability): capability is Scope =>
            (SCOPES as readonly string[]).includes(capability),
          );
        };
        const scopes = currentScopes();
        const tokenId = tokens.reserveTokenId();
        return await audit.requiredSystem(
          {
            action: "token.plugin_service.mint",
            target: { kind: "token", id: tokenId, parentId: pluginId },
            attrs: { pluginId, scopeCount: scopes.length },
          },
          () =>
            tokens.mint(currentScopes(), `plugin:${pluginId}:service`, {
              pluginId,
              tokenId,
            }),
          (grant) => ({
            attrs: {
              pluginId,
              grantId: grant.tokenId,
              scopeCount: grant.scopes.length,
            },
          }),
          (grant) => {
            tokens.revoke(grant.tokenId);
          },
        );
      },
      revokeServiceLease: async (pluginId, tokenId, reason) => {
        try {
          await audit.requiredSystem(
            {
              action: "token.plugin_service.revoke",
              target: { kind: "token", id: tokenId, parentId: pluginId },
              attrs: { pluginId, reason },
            },
            () => tokens.revoke(tokenId),
            (revoked) => ({
              outcome: revoked ? "succeeded" : "cancelled",
              ...(revoked ? {} : { reasonCode: "TOKEN_ALREADY_REVOKED" }),
              attrs: { pluginId, revoked, reason },
            }),
          );
        } catch (error) {
          // Revocation is safety-preserving: audit failure may never keep a
          // service credential live. The writer health still reports the gap.
          tokens.revoke(tokenId);
          throw error;
        }
      },
      logger: logger.child({ component: "plugin.service.host" }),
      pluginLog: emitPluginLog,
      onDiagnosticsChanged: () => runtimeDiagnostics.notifyHostChanged(),
    });
    // fire-and-forget: activation states surface honestly through the registry
    void serviceHost.startEligible();
    // P7 §16.6 — converge toward the doc's desired set (idempotent; a failed
    // entry parks honestly and retries on the next movement)
    reconciler = new InstallSetReconciler({
      settingsDoc,
      plugins,
      installer,
      teardown: teardownPlugin,
      restart: (id) => void serviceHost?.restartFresh(id).catch(() => undefined),
      audit,
      // MK-2d (2026-11-11, R3): a removal from another desktop retires the plugin as the uninstall door does
      retire: (id) => runtimeDiagnostics.retirePlugin(id),
      logger: logger.child({ component: "plugin.install.reconciler" }),
      // item 333: a parked entry is said once per list the catalog holds
      listAt: () => catalog.heldGeneratedAt(),
    });
    reconciler.attach();
    void reconciler.reconcile();

    // -- run files (shell bootstrap contract) --
    // WIN-D4/EL7 — this directory holds the crown jewel: `shell.token` grants
    // FULL daemon adoption, and the `0o600` two dozen lines below is a NO-OP on
    // Windows (Node maps `mode` to the read-only attribute; NTFS has no
    // permission bits), so on that platform the credential's whole privacy is
    // whatever the parent happened to inherit — under %TEMP% or %LOCALAPPDATA%,
    // SYSTEM and Administrators at minimum. `createPrivateDir` is the Windows
    // expression of the same intent: inherited ACEs dropped, this account alone
    // granted, and the (OI)(CI) inheritance carries it to every file created
    // afterwards — so the token is born private with NO window between its
    // creation and its restriction. On POSIX it is mkdir(0o700) plus a
    // umask-proof chmod, which also tightens what the bare mkdir here used to
    // leave at the umask's mercy.
    const runDir = join(config.dataDir, ...LAYOUT.FIELDD_RUN_DIR);
    await createPrivateDir(runDir);
    // OB custody (C2) — the shell's bearer is the `files` level's alone. A fieldd handed custody mints none: its
    // shell pairs at the door, and a bearer that does not exist cannot be read from this directory or replayed.
    const mintShellToken = async () => {
      const shellTokenId = tokens.reserveTokenId();
      return await audit.requiredSystem(
        {
          action: "token.shell.mint",
          target: { kind: "token", id: shellTokenId },
          attrs: { scopeCount: SCOPES.length },
        },
        () =>
          tokens.mint([...SCOPES], "shell", {
            tokenId: shellTokenId,
            shellMain: true,
          }),
        (grant) => ({
          attrs: {
            grantId: grant.tokenId,
            scopeCount: grant.scopes.length,
          },
        }),
        (grant) => {
          tokens.revoke(grant.tokenId);
        },
      );
    };
    const shellGrant = custody === undefined ? await mintShellToken() : null;
    const tokenPath = join(config.dataDir, ...LAYOUT.SHELL_TOKEN);
    const productPath = join(config.dataDir, ...LAYOUT.PRODUCT_JSON);
    if (shellGrant !== null) {
      // POSIX keeps its own true statement of the same law; on win32 both lines
      // are inert and the private run dir above is what is actually holding.
      writeFileSync(tokenPath, shellGrant.token, { mode: 0o600 });
      chmodSync(tokenPath, 0o600); // umask-proof
    } else if (!native.superseded) {
      // OB custody (C2) — a token file found here was written by a fieldd that ran this root at `files` and is gone
      // (this boot holds the floor's one client slot). Its bearer died with that process; the file goes, so that
      // nothing reads this root as a `files` fieldd's. Never once another fieldd has superseded this one: the run
      // files are the successor's then.
      rmSync(tokenPath, { force: true });
    }
    // No per-FILE ACL edit on top: `restrictToCurrentUser` grants
    // `<account>:(OI)(CI)F`, which are CONTAINER inheritance flags. Applied to a
    // file, icacls reports success and leaves an EMPTY DACL — measured on
    // win32: the owner then gets EPERM on read, rewrite AND delete, i.e. it
    // bricks the credential it was meant to protect (and would break both the
    // shell's adoption read and this daemon's own cleanup on stop). The
    // directory grant is the mechanism that works; the helper needs a
    // non-container form before any file may call it.
    // product.json rides the same inherited ACL and asks for nothing more: it
    // is the discovery contract, not a secret — port, pid, bootId — and the
    // control port answers nothing without a scoped bearer token anyway (EL7).
    // Its temp file is born in the same directory, so it inherits the same.
    //
    // ONE writer, for the boot's write and every rewrite after it. From the
    // boot's write on, the file existing is the adoption contract; its
    // `nativePid` is the supervisor's floor of record, rewritten whenever that
    // floor changes (a respawn, a hello stating another pid) and only then.
    // Never once stop has begun (stop removes the file), and never once another
    // fieldd has superseded this one (the file is the successor's then).
    let productNativePid: number | null = null;
    let productClosed = false;
    const writeProductRecord = (nativePid: number | null): void => {
      // the successor's file, the boot's write included: a takeover can land
      // while the boot awaits above, after its last supersession check
      if (native.superseded) return;
      const record = {
        port: controlPort,
        pid: process.pid,
        bootId,
        contractsVersion: CONTRACTS_VERSION,
        startedAt,
        nativePid,
        buildId: config.buildId ?? null,
        userId: config.userId ?? null,
        // OB custody — discovery only, as the rest of the record is: a reader proves the level by the pairing
        custody: custodyLevel,
      } satisfies ProductInfo; // the shell/supervisor adoption contract (shell.ts)
      // atomic: a reader finds the record before or after, never a torn one
      const tmp = `${productPath}.${process.pid}.tmp`;
      try {
        writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
        durableRenameSync(tmp, productPath);
      } catch (error) {
        try {
          rmSync(tmp, { force: true });
        } catch {
          // the write's own error is the one to report
        }
        throw error;
      }
      productNativePid = nativePid;
    };
    writeProductRecord(supervisor.recordedFloorPid);
    const onFloorOfRecord = ({ pid }: FloorOfRecord): void => {
      if (productClosed || native.superseded || pid === productNativePid) return;
      try {
        writeProductRecord(pid);
        logger.info(
          "fieldd.lifecycle.product_rewritten",
          "product.json names the floor this fieldd is linked to now",
          { nativePid: pid },
        );
      } catch (error) {
        // never fatal: the record still names the floor it named before
        logger.error(
          "fieldd.lifecycle.product_rewrite_failed",
          "product.json could not be rewritten for the floor this fieldd is linked to",
          error,
          { nativePid: pid },
        );
      }
    };
    supervisor.on("floor-of-record", onFloorOfRecord);

    logger.info("fieldd.lifecycle.ready", "fieldd is ready", { controlPort, dataPort });
    // AR-5d — boot has committed: account usage may be read from here. The
    // POLL itself is demand-driven (it runs while `agents.usage.subscribe` has
    // a subscriber *(since UM-D8, 2026-11-06: a window's subscription runs it;
    // a phone's only watches, `AccountUsageService.watch`)*) because a reading
    // spends an authenticated call on the person's own quota — see the note on
    // `AccountUsageService.start`. A provider that cannot be read degrades its
    // own row (an honest state with the adapter's sentence), never the daemon.
    agentUsage.start();
    // AR-S1c — boot has committed: the agents' installs are read now, in the
    // background (every agent's version command, seconds), so Settings →
    // Agents and the deck's launcher answer at once. Never a boot gate; the
    // product's daemon only (see `agentInventoryWarm`).
    if (config.agentInventoryWarm === true) {
      agents.distribution.warm();
      // AR-S2 — and the sign-ins (each installed agent's own status command), so
      // Settings → Agent Profiles opens on who is signed in; from here on each
      // reading is taken again as it ages, so a plan that changed is read
      agents.profiles.startIdentities();
    }
    // AR-0 — boot has committed: the index daemon starts now, in the
    // background. Readiness is a health transition, never a boot gate: a
    // missing or broken rosettad degrades the index, not the daemon.
    if (rosettad !== null) {
      // AR-1 — the record is on disk before the daemon can read it: `--enroll`
      // names it, and a missing file is a refused start. A publish failure is
      // logged and the launch still happens — the daemon's own refusal then
      // names the cause in the health detail, honestly. HR-V2 (vfs-3b,
      // 2026-11-28): a lost record writes the start record instead, and is
      // seeded at the daemon's ready (agent-index.ts, `prepareStart`).
      // HR-V4 (vh-6, 2026-11-28; S15.3 I8) — a clear a fieldd left committed and unfinished is finished first, so the
      // boot's first publish carries it (a Sparks clear waits for a ready after the runs settle: history-bulks.ts)
      await history.finishAtBoot();
      index.prepareStart();
    }
    indexCatalog.start(); // DS-6 — follows the daemon's transitions from its first
    indexApps.start(); // MA-3e — its first walk waits for the catalog's first snapshot
    indexMesh?.start(); // DS-6 — the replicas load, then follow the roster
    appsMesh?.start(); // MA-3e — the made apps' replicas, the same way
    void rosettad?.start();
    // HD-1 — a clear a previous fieldd moved aside and did not finish removing: in the background, out of the
    // daemon's sight either way
    void index.removeClearedLeftovers();
    // FS-1a — boot has committed: the files worker starts with the daemon
    // (FS-D11 (b), always on; readiness is a transition, never a boot gate),
    // and the places this user's runs already recorded are seeded once.
    workspace.start();
    transcriptHost.start(); // TH-1 — the transcript worker likewise: always on, never a boot gate
    placeScanner.start(); // PJ-1 — scans once the catalog and the worker are both ready
    projectGroups.start(); // PJ-1 §4 — regroups as the places and sessions move
    try {
      workspace.registry.seedPlaces(agents.recordedPlaces());
    } catch (error) {
      logger.warn(
        "fieldd.workspace.seed_failed",
        "Places could not be seeded from the session records",
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
    // The vault's routes come off the floor, or the floor has exited (2026-12-16). A consented quit, an update and the
    // idle stop end the floor before this stop runs, and a crash ends it unasked: it then answers nothing, and a floor
    // that is gone serves nothing. This used to fail the stop, so the vault's writer record stood (bin.ts clears it only
    // after a stop that finished) and every later start was refused until the computer restarted. `suspendVaultRoutes`
    // revokes here first (no lease accepted, no vault route desired), whatever the floor answers. The evidence is the
    // floor's exit (`NativeSupervisor.floorExited`), never the failed request: a floor still running, one that lingers
    // past its stop included, fails the step as before. A mesh sidecar that a crashed floor left behind cannot be asked
    // either, and answers no new request on these routes: each wants a proof from the authority the step has closed
    // (vault/route-lease.ts).
    const withdrawVaultRoutes = async (): Promise<void> => {
      try {
        await mesh.suspendVaultRoutes();
      } catch (error) {
        if (!(await supervisor.floorExited())) throw error;
        logger.info(
          "fieldd.vault.routes_ended",
          "The floor that served the vault's routes has exited; there is nothing to withdraw",
        );
      }
    };
    let stopPromise: Promise<void> | null = null;
    const stop = (): Promise<void> => {
      stopPromise ??= (async () => {
        logger.info("fieldd.lifecycle.stopping", "fieldd is stopping");
        try {
          let artifactDrain: unknown;
          let madeAppsDrain: unknown;
          // Item 486 — design-02's Shutdown order, each step in its own try (`runStopSteps`): a
          // step that fails is logged by its name and the next one runs, so one failed step no
          // longer skips the rest of the teardown; the stop rejects at its END, with the first
          // failure.
          const steps: Array<readonly [StopStep, () => unknown]> = [
            [
              "vault-routes",
              async () => {
                if (!vaultRoutes) return;
                // Stop issuing proofs and close the data API before draining
                // writers. A disconnected native plane cannot renew its leases.
                vaultRoutes.close();
                await Promise.all([
                  appData.door.close(),
                  native.superseded ? Promise.resolve() : withdrawVaultRoutes(),
                ]);
              },
            ],
            // AL-5 — a stopping pair watches for nothing
            ["shell-absence", () => shellAbsenceRef?.dispose()],
            // AL-7 — the sockets this stop closes are no shell leaving, and a record already
            // owed is on disk first
            [
              "shell-lease",
              async () => {
                shellLeaseRef?.seal();
                await shellLeaseRef?.flush();
              },
            ],
            // the record is this stop's to remove below, never to rewrite again
            [
              "product-record",
              () => {
                productClosed = true;
              },
            ],
            // stop watching FIRST: a teardown is not a wedge
            [
              "supervisor",
              () => {
                supervisor.off("floor-of-record", onFloorOfRecord);
                supervisor.stop();
              },
            ],
            ["plugin-updates", () => updateManager.dispose()],
            // §18.6 — service deactivation before the API falls
            ["plugin-services", () => serviceHost?.stopAll()],
            ["runtime-diagnostics", () => runtimeDiagnostics.dispose()],
            // §17.1 — children die no later than fieldd shutdown
            ["processes", () => processes.stopAll()],
            // AR-5d — the polling ends before the runtime it asks
            ["agent-usage", () => agentUsage.stop()],
            // AR-7b — no launch is taken from here on: the gateway closes and its
            // rendezvous is withdrawn, and the list of our shells STAYS (a
            // launcher in a pane waits for the fieldd that comes next)
            ["gateway", () => gateway?.stop()],
            // LR — the last picture, taken while the board still stands
            ["last-run", () => lastRun?.dispose()],
            // MV-3a — the backend leaves the runtime's bus before the runs are released
            ["monitor", () => monitor?.dispose()],
            ["agent-spend", () => spend?.dispose()],
            // AR-2/AR-4 — the runs RELEASED (their PTYs outlive us) before the index
            ["agents", () => agents.dispose()],
            // SP-6 — every session socket closes before its daemon stops
            ["index-tail", () => indexTail.dispose()],
            // AC-D8 — stop reacting to the daemon's transitions; HR-V2 (vfs-4) — and to the marks
            [
              "index",
              () => {
                indexLive.dispose();
                sparkSpine.dispose(); // HR-V2 (vfs-6) — the spine reads the same listing
                prices.dispose(); // 2026-12-22 — and no price file for a daemon that is stopping
                index.dispose();
              },
            ],
            // DS-6 — the stream closes before its daemon stops
            ["index-catalog", () => indexCatalog.dispose()],
            // MA-3e — and no library read outlives it
            ["index-apps", () => indexApps.dispose()],
            // AR-0 — the index daemon is fieldd-lifetime (AR-D6 v1)
            ["rosettad", () => rosettad?.stop()],
            // PJ-1 — no scan asks a worker that is stopping
            ["place-scanner", () => placeScanner.dispose()],
            // PJ-2 — an act already running lands before the library closes
            ["project-records", () => projectRecords.dispose()],
            ["project-groups", () => projectGroups.dispose()],
            ["acted", () => offActed()],
            // FS-1a — the files worker stops with the daemon (FS-D11 (b))
            ["workspace", () => workspace.stop()],
            // TH-1 — and the transcript worker
            ["transcript-host", () => transcriptHost.stop()],
            ["health-sources", () => detachHealthSources?.()],
            ["endpoints", () => endpoints.dispose()],
            ["mcp", () => mcp.dispose()],
            // D29′ — the doc's writes are already durable
            ["settings-doc", () => settingsDoc.dispose()],
            // DS-5d — the slice closes, its ledger settled or bounded
            ["doc-holders", () => settleDocHolders()],
            [
              "system-doc-routes",
              async () => {
                links.off("changed", onAccountChanged);
                requestedAccount = null;
                appData.store.revoke();
                appData.service.revokeStreams();
                await mounting;
                for (const off of systemDocs?.unregister ?? []) off();
              },
            ],
            // DS-5 — every library write is durable
            ["system-docs", () => systemDocs?.library.dispose()],
            // PB-3 — the app door closes (its live streams with it), then every app document's write is durable
            ["app-data", () => appData.close()],
            ["api", () => api.close()],
            ["doc-lane", () => docLane.close()],
            // a picture being written is whole or taken back before the vault is let go
            ["board-pictures", () => boardPictures.close()],
            ["presence-rooms", () => presenceRooms?.stop()],
            ["tool-plane", () => toolPlane?.stop()],
            ["pages-stills", () => pagesStillsSweeps.stop()],
            ["needs-queue", () => needsQueue?.stop()],
            // OB custody (C5) — the desk's store is released: its one timer (a take-back the disk would not
            // take is written again on it) stops here, once every door that can change a grant has closed (the
            // window's with the API, the desk room's with the tool plane) and the settle with the queue. A
            // stopped fieldd's store writes nothing more. What a lost take-back left is already safe on disk:
            // its file removed, its mark raised.
            ["desk-objects", () => deskObjects.close()],
            ["doc-sync", () => docSync?.stop()],
            ["lane-link", () => laneLink.close()],
            ["docs", () => docs.dispose()],
            [
              "artifacts",
              () => {
                // PB-2 — the shares first: the public door stays up (field-native outlives fieldd), its successor adopts it
                shares.dispose();
                artifactDrain = artifacts.dispose();
              },
            ],
            // MA-3e — every made serve stays up (field-native outlives fieldd)
            [
              "made-apps",
              () => {
                madeAppsDrain = madeAppsRef?.dispose();
              },
            ],
            // DS-3 — its hubs' upstreams close before the manager goes
            ["board", () => board.dispose()],
            // DS-6 — the replicas are written before the links go
            ["index-mesh", () => indexMesh?.dispose()],
            // MA-3e — and the made apps' replicas, the same way
            [
              "apps-mesh",
              () => {
                appsMesh?.dispose();
                dealtIconsRef?.dispose(); // AP-2
                installedFollowRef?.dispose(); // IN-3
              },
            ],
            // before peers: a dying link must not trigger recovery
            ["federated-subs", () => federatedSubs.dispose()],
            ["peers", () => peers.dispose()],
            // SP-3 — stop re-aiming rosettad's serve before the mesh goes
            ["index-serve", () => indexServe?.dispose()],
            // SP-7a — and the transcript worker's
            ["transcript-serve", () => transcriptServe.dispose()],
            // F1 — the floor keeps the serve: FW-L10
            ["freeway-serve", () => freewayServe.dispose()],
            ["freeway-floor", () => freewayFloor.dispose()],
            // DS-1b — the egress routes this daemon placed come off the floor
            // while the mgmt link still stands: the rewriter gives back its
            // references (the last release removes each route), and the port
            // waits, bounded, for the floor to answer the removals
            ["egress-rewriter", () => egressCellRewriter?.dispose()],
            // DS-7 — the index routes, the same way
            ["index-forwarding", () => indexForwarding.dispose()],
            [
              "egress-routes",
              async () => {
                await Promise.race([
                  egressRoutes.dispose(),
                  new Promise<void>((resolve) => setTimeout(resolve, 2_000).unref()),
                ]);
              },
            ],
            // TM-2 — stop reconciling routes before the mesh goes
            ["terminal-serve", () => terminalServe.dispose()],
            ["devices", () => devices.dispose()],
            // The fatal and rollback ladders always dropped the terminal control
            // client; this one did not, so a cleanly stopping fieldd left its
            // socket to the floor open and made the floor read a clean shutdown
            // as an abrupt disconnect (found by GT-1's fake-floor test, which
            // hung waiting for the connection fieldd never closed).
            ["terminals", () => terminals.dispose()],
            ["services", () => services.dispose()],
            ["settings", () => settings.dispose()],
            [
              "plugins",
              async () => {
                plugins.dispose();
                await kvStore.drain(); // the API is closed: nothing new is saved after this
              },
            ],
            ["diagnostics", () => diagnosticsService.dispose()],
            [
              "vitals",
              () => {
                vitalsService.dispose();
                vitalsProfiler.dispose();
                // VT-4a — a fieldd that stopped keeps no crash note and hears no more floors
                endDeathWatches();
              },
            ],
            // AL-8a — the floor records this stop planned, never as a crash
            ["native-detach", () => native.detach()],
            ["native-close", () => native.close()],
            ["artifacts-drain", () => artifactDrain],
            ["made-apps-drain", () => madeAppsDrain],
            // a superseding fieldd rewrites these for the same dataDir — never
            // delete what is no longer ours. Item 486: both go on every stop, the
            // secret first, each its own step.
            [
              "token-file",
              () => {
                if (!native.superseded) rmSync(tokenPath, { force: true });
              },
            ],
            [
              "product-file",
              () => {
                if (!native.superseded) rmSync(productPath, { force: true });
              },
            ],
          ];
          const failures = await runStopSteps(steps, logger, config.stopFaultAt);
          // Item 486 — the record a shell's stop kept (its quit, logout or update) says this stop
          // did not finish, by the first failed step's name; a stop no shell asked for kept none,
          // and the record stays as it was (AL-12). Written and flushed before the audit and the
          // log close.
          const firstFailed = failures[0]?.step;
          const lastSteps: Array<readonly [StopStep, () => unknown]> = [
            [
              "last-exit",
              async () => {
                if (firstFailed !== undefined) shellLeaseRef?.markIncomplete(firstFailed);
                await shellLeaseRef?.flush();
              },
            ],
            ["audit", () => audit.close()],
          ];
          failures.push(...(await runStopSteps(lastSteps, logger, config.stopFaultAt)));
          if (failures.length === 0) {
            logger.info("fieldd.lifecycle.stopped", "fieldd stopped");
            return;
          }
          const error = stopFailure(failures);
          logger.error("fieldd.lifecycle.stop_failed", "fieldd resource shutdown failed", error);
          throw error;
        } finally {
          await closeLogging();
        }
      })();
      return stopPromise;
    };

    return {
      bootId,
      controlPort,
      dataPort,
      tokens,
      native,
      mesh,
      docs,
      devices,
      settingsDoc,
      pluginSettings: settings,
      peers,
      egressRoutes,
      federatedSubs,
      meshBoard: board,
      agentScreens: screens,
      agentMonitor: () => monitor,
      desk: deskObjects,
      artifacts,
      plugins,
      services,
      logging,
      pluginLogging,
      audit,
      diagnostics: diagnosticsService,
      // OB custody (C2) — a sealed fieldd minted none
      shellToken: shellGrant?.token,
      custodyMarks,
      health,
      nativeHealth: () => latestHealth,
      nativeSupervisor: supervisor,
      rosettad,
      indexRecord,
      index,
      marks,
      indexCatalog,
      indexTail,
      indexMesh: indexMesh as IndexMesh,
      indexApps,
      appsMesh: appsMesh as AppsMesh,
      madeApps: madeAppsRef as MadeAppService,
      projects: projectGroups,
      projectRecords,
      agents,
      agentUsage,
      agentGateway: gateway,
      terminals,
      workspace,
      transcripts: { supervisor: transcriptHost },
      stop,
      onShutdownRequest(callback) {
        shutdownRequested = callback;
      },
    };
  } catch (e) {
    vaultRoutes?.close();
    if (vaultRoutes && !native.superseded)
      await meshForTickets?.suspendVaultRoutes().catch(() => {});
    detachHealthSources?.();
    diagnostics?.dispose();
    vitals?.dispose();
    endDeathWatches();
    await pluginUpdatesForCleanup?.dispose();
    native.close(); // rollback: release the mgmt client slot
    laneLinkForCleanup?.close(); // item 206's boot half — nor a link dialing on its back-off
    // AR-0 — no index daemon outlives a failed boot. It is started only after
    // `fieldd.lifecycle.ready`, so this never has a child to stop today; the
    // guard is stated so a later start-before-ready cannot leave an orphan.
    agentUsage.stop(); // AR-5d — a failed boot leaves no poller and no listener
    await gatewayRef?.stop().catch(() => undefined); // AR-7b — nor a listener of the gateway's
    lastRun?.dispose(); // LR — nor the picture's listeners
    monitor?.dispose(); // MV-3a — nor the backend's listeners on the runtime's bus
    spend?.dispose();
    await agents.dispose();
    await rosettad?.stop();
    placeScanner.dispose(); // PJ-1 — likewise never started before ready
    void projectRecords.dispose();
    projectGroups.dispose();
    offActed();
    await workspace.stop(); // FS-1a — started only after ready; the guard is stated
    await transcriptHost.stop(); // TH-1 — likewise
    // The earliest supersession window, which the `stopForSupersession` listener
    // is not yet in scope to see: a takeover that lands while the services are
    // still being built kills the mgmt socket under whatever request is in
    // flight, so the boot fails with that request's transport error — "not
    // connected", a closed link — for the ONE state the spawner must not treat
    // as a crash to retry. Named here, with the same reason string and the same
    // onFatal contract the listener uses, and only when nothing has reported it
    // already (that path calls the hook from its own teardown).
    const supersededDuringBoot = native.superseded && !supersessionReported;
    logger.fatal("fieldd.lifecycle.bootstrap_failed", "fieldd bootstrap failed", e);
    await Promise.allSettled([audit.close(), closeLogging()]);
    if (supersededDuringBoot) {
      const reason = "superseded: another fieldd took over this device's native plane";
      config.onFatal?.(reason);
      throw new Error(reason, { cause: e });
    }
    throw e;
  }
}

/** AO-7 — the home puppeteer searches each provider's install directories under
 * (`distribution.home`, 0.3.1) when a harness isolates the search path: the
 * path's first directory, the stub's own in every harness, so the machine
 * owner's `~/.local/bin` and the like are never read. An empty list falls to the
 * user root, which here is fieldd's data directory, never $HOME. Production
 * passes no search path, so its inventory reads the person's own home.
 *
 * Errata (2026-11-12, RV item 354): "never read" held for the install
 * directories under a home, not for the inventory. puppeteer also probes the
 * Homebrew prefixes (`/opt/homebrew`, `/usr/local`, its `DEFAULT_BREW_PREFIXES`),
 * which lie under no home, whatever the search path; so a harness that isolates
 * the search path still has its fieldd read the machine owner's Homebrew. A
 * harness names its own with FIELDD_AGENT_BREW_PREFIXES (boot-env
 * `agentBrewPrefixes`; "" probes none), which reaches `distribution.brewPrefixes`
 * as `FielddConfig.agentBrewPrefixes` (F1's second half, over puppeteer 0.4.2).
 * A fieldd whose harness names none, and every packaged one, probes both. */
function agentInstallHome(searchPath: string, userRoot: string): string {
  return splitPathList(searchPath)[0] ?? userRoot;
}

/** HR-V1 (vfm-3, 2026-11-28; S14.1's "0600 in a 0700 folder") — the index folder, where the marks record and its key
 * live, made owner-only at boot: a folder that already stood with a mode that grants group or others anything (made
 * by an older build, or by hand, with the default mode) is tightened, since the store makes the folder 0700 only when
 * it makes it. Not on Windows, whose modes say nothing of this. Never fatal: a folder that cannot be read or changed is
 * logged, and the store then keeps its file as it would anywhere. */
function ownerOnlyFolder(dir: string, logger: Logger): void {
  if (process.platform === "win32") return;
  try {
    const mode = statSync(dir).mode & 0o777;
    if ((mode & 0o077) === 0) return;
    chmodSync(dir, 0o700);
    logger.info("fieldd.index.folder_tightened", "The index folder was made owner-only", {
      was: mode.toString(8),
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    logger.warn(
      "fieldd.index.folder_untightened",
      "The index folder could not be made owner-only",
      {
        error: error instanceof Error ? error.message : String(error),
      },
    );
  }
}

/** HR-V2 (vfs-3b, 2026-11-28; S15.2, S15.3) — what the record's render reads beside its own facts: each catalog kind's
 * own root on the index daemon's home (the row's `layoutRoot`, `~` expanded), the catalog's agent → kind column, the
 * sparks' homes folder as spelled and as its real path, and the kinds the running daemon refused this boot. */
function indexRecordEnv(
  catalog: readonly AgentCatalogEntry[],
  home: string,
  homes: string,
  refusedKinds: ReadonlySet<string>,
): IndexRecordEnv {
  const ownRoots = new Map<string, string>();
  for (const row of catalog) {
    const kind = row.seams.rosetta?.kind;
    if (kind === undefined || row.layoutRoot === null) continue;
    const layout = row.layoutRoot;
    ownRoots.set(
      kind,
      layout === "~" ? home : layout.startsWith("~/") ? join(home, layout.slice(2)) : layout,
    );
  }
  let real = homes;
  try {
    real = realpathSync(homes);
  } catch {
    // not made yet: the spelling alone, until a spark's home is
  }
  return {
    ownRoots,
    kindOf: (agent) => catalog.find((row) => row.id === agent)?.seams.rosetta?.kind,
    homes: real === homes ? [homes] : [homes, real],
    refusedKinds,
  };
}

/** TC-D6(a) — Node's diagnostic report is the only stdlib window onto rlimits.
 * "unlimited" (or an unreadable report) answers null: no pressure claim. */
function readFdSoftLimit(): number | null {
  try {
    const report = process.report?.getReport() as unknown as
      | { userLimits?: { open_files?: { soft?: number | string } } }
      | undefined;
    const soft = report?.userLimits?.open_files?.soft;
    return typeof soft === "number" ? soft : null;
  } catch {
    return null;
  }
}

/** DS-6 — the follower's own cadences out of the config seam (the digest
 * heartbeat is the door's, handed to each subscriber's pump instead). */
function catalogCadences(
  seam: FielddConfig["indexCatalog"],
): Omit<NonNullable<FielddConfig["indexCatalog"]>, "digestIntervalMs"> {
  if (seam === undefined) return {};
  const { digestIntervalMs: _heartbeat, ...cadences } = seam;
  return cadences;
}
