import {
  type PluginManifestV1,
  PluginModulesResult,
  type PluginModuleUrls,
  type PluginRecord,
  PluginRegistrySnapshot,
} from "@vibefield/contracts";
import { refusedForRoom } from "@vibefield/fieldd-client";
import type { RendererPluginModule } from "@vibefield/plugin-sdk";
import type { AnyObjectBinding } from "@vibefield/plugin-sdk/desk";
import { getRendererLogger, type RendererLogger } from "../logging";
import { objectBindingsFrom } from "./build-widget";
import { type PluginClientBackend, setPluginClientBackend } from "./plugin-client";
import { getPluginRegistrySnapshot } from "./plugin-registry-store";
import { RendererPluginController, RendererWindowController } from "./renderer-controller";
import type { ActivatedRenderer } from "./renderer-harness";
import { asRendererModule, importRendererModule } from "./renderer-module-loader";
import { RendererUpdateChannel } from "./renderer-update-channel";
import { RendererRuntimeDiagnosticsReporter } from "./runtime-diagnostics-reporter";
import {
  clearUnstartedPlugin,
  getUnstartedPlugins,
  nameUnstartedPlugin,
} from "./unstarted-plugins";

export { ensureStyleLink } from "./plugin-style";
export { createRendererModuleLoader } from "./renderer-module-loader";

// THE STAGED RENDERER LOADER (plugin spec §11.6/§10.4/§19.2, P8b-3) — the
// consumer half of the pipeline P8b-1 and P8b-2 built.
//
// fieldd decides what may load and answers `plugins.modules` with approved,
// path-free URLs on `vibefield-plugin://<token>`; Electron main serves the bytes
// for a token fieldd authorized; this module imports them. The renderer never
// sees a filesystem path, never names a plugin to load, and cannot widen the
// set — it asks the authority and consumes the answer.
//
// IT RUNS BEHIND THE SPLASH, AND IT IS ON A CLOCK. buildRegistry is synchronous
// (one ICE engine generation, built in a memo), so every module must be imported
// and activated BEFORE the first one runs. That puts this work on the boot path,
// where design-03 §4.3's law applies: a daemon-side service never gates the
// reveal. So the whole ask is bounded — an unreachable or silent fieldd yields
// an EMPTY prepared set inside the budget and the field opens anyway, honestly
// short of plugins rather than never.

/** How long the whole ask gets — one budget for the two reads, not one each.
 *
 * fieldd is a local daemon the boot machine has ALREADY waited for (the
 * connection is established before this runs), so this is not a "is the daemon
 * up" timeout; it is the guarantee that a daemon which is up but not answering
 * cannot hold the splash. Loopback RPC round trips here are single-digit
 * milliseconds, so 3s is roughly two orders of magnitude of headroom and still
 * a delay a person would forgive once. */
export const STAGED_MODULES_BUDGET_MS = 3_000;

/** One plugin that fieldd approved, whose module was imported and activated. */
export interface PreparedStagedPlugin {
  /** the sanitized registry record — the renderer's registration authority */
  readonly record: PluginRecord;
  /** the approved module row this activation belongs to (§11.4 identity) */
  readonly module: PluginModuleUrls;
  readonly activation: ActivatedRenderer;
  /** DK-2 — the record's object rows' code halves, read off the imported module's
   * namespace by export name at import (spec §12.8). Fixed for the artifact this
   * engine generation was built from; an update's kinds arrive with the next
   * generation (DK-9 verifies that remount). */
  readonly objectBindings?: ReadonlyMap<string, AnyObjectBinding>;
  /** Exact plugin/window lifecycle controller for this imported artifact. */
  readonly controller?: RendererPluginController;
}

/** What the boot phase hands buildRegistry. `bundled` is the DEV-ONLY fallback
 * (P8-D2) and is empty in every production build. */
export interface PreparedRendererPlugins {
  /** fieldd's registry generation these rows were minted under, or -1 when the
   * staged path produced nothing (no daemon, no answer, no approved modules). */
  readonly generation: number;
  readonly staged: readonly PreparedStagedPlugin[];
  readonly bundled: readonly BundledRendererPlugin[];
  /** Present for a staged production set; attached to registry observations after mount and closed
   * at the window's prepare-close barrier. */
  readonly runtime?: RendererWindowController;
}

/** A dev-bundled pair, kept structural so field-engine owns the imports. */
export interface BundledRendererPlugin {
  readonly manifest: PluginManifestV1;
  readonly mod: RendererPluginModule;
  /** DK-2 — the manifest's object rows' code halves (spec §12.8), when it declares any. */
  readonly objectBindings?: ReadonlyMap<string, AnyObjectBinding>;
  /** Prepared by the app boot path when a dev fallback needs window-owned behavior intent. */
  readonly activation?: ActivatedRenderer;
}

export const EMPTY_PREPARED: PreparedRendererPlugins = {
  generation: -1,
  staged: [],
  bundled: [],
};

export interface StagedLoaderDeps {
  /** One-shot RPC against the window's own fieldd connection. */
  request(method: string, params?: unknown): Promise<unknown>;
  /** Authenticated update subscription on the same exact window connection. */
  subscribe?(
    method: string,
    params: unknown,
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
  ): Promise<{ readonly snapshot: unknown; readonly unsubscribe: () => void }>;
  /** Makes ctx.client usable during activate, before FieldView effects mount. */
  pluginClientBackend?: PluginClientBackend;
  /** The registry snapshot, if the renderer already holds one. At BOOT it does
   * not — `usePluginRegistryFeed` mounts inside FieldView, which is downstream
   * of this call — so the default returns null and the loader reads
   * `plugins.list` itself. Injected so a test can supply either world. */
  snapshot?(): PluginRegistrySnapshot | null;
  /** The import seam. Defaults to a real dynamic import; tests replace it so
   * they never need a live protocol handler behind a URL. */
  importModule?(url: string): Promise<unknown>;
  /** Where stylesheet links land. Defaults to the live document. */
  document?: Document;
  /** Exact renderer instance identity. V1 has one honest window named `field`. */
  windowId?: string;
  budgetMs?: number;
}

/** THE ASK, bounded. Resolves with whatever was ready in time — never rejects,
 * because the caller is the boot path and there is no failure here that should
 * be allowed to become a hung splash. */
export async function prepareRendererPlugins(
  deps: StagedLoaderDeps,
): Promise<PreparedRendererPlugins> {
  if (deps.pluginClientBackend !== undefined) setPluginClientBackend(deps.pluginClientBackend);
  const log = getRendererLogger().child({ component: "plugin.host" });
  const budgetMs = deps.budgetMs ?? STAGED_MODULES_BUDGET_MS;
  const approved = await withBudget(readApproved(deps), budgetMs);
  if (approved === "overdue") {
    log.warn(
      "renderer.plugins.staged_budget_exceeded",
      "The plugin authority did not answer in time; the field opened without staged plugins",
      { budgetMs },
    );
    return EMPTY_PREPARED;
  }
  if (approved === null) return EMPTY_PREPARED;
  const { generation, modules, records } = approved;
  if (modules.length === 0) return { generation, staged: [], bundled: [] };
  const runtimeDiagnostics =
    deps.subscribe === undefined || deps.pluginClientBackend === undefined
      ? undefined
      : new RendererRuntimeDiagnosticsReporter({ request: deps.request, logger: log });
  const runtime = new RendererWindowController(deps.windowId, runtimeDiagnostics);

  // Item 476: a lane that cannot open, whatever the error, leaves its plugin UNSTAGED and names
  // it in the window's own set (unstarted-plugins.ts), so its rows say it isn't working. Never
  // staged as a failed activation: that would define its types in this realm, where only a
  // replaced renderer could bring it back. Every name is written before this returns, so the
  // first registry snapshot is planned with it and makes no move for the plugin
  // (window-kinds.ts; item 490).
  const channels = new Map<string, RendererUpdateChannel>();
  if (deps.subscribe !== undefined && deps.pluginClientBackend !== undefined) {
    await Promise.all(
      modules.map(async (module) => {
        try {
          const channel = await RendererUpdateChannel.open(module.pluginId, {
            request: deps.request,
            subscribe: deps.subscribe!,
            backend: deps.pluginClientBackend!,
            ...(deps.importModule === undefined ? {} : { importModule: deps.importModule }),
            logger: log.child({ pluginId: module.pluginId }),
          });
          channels.set(module.pluginId, channel);
          runtime.addUpdateChannel(channel);
        } catch (error) {
          sayLaneFailed(log, module.pluginId, error);
          nameUnstartedPlugin(module.pluginId, { reason: "lane", room: refusedForRoom(error) });
        }
      }),
    );
  }

  // Imports run in parallel and one plugin's failure is its own (§11.4): a
  // module that will not load leaves the others staged rather than emptying the
  // set. The activation the harness returns for a failure is a `failed` row,
  // which is what buildRegistry needs to draw honest failed faces.
  const staged = await Promise.all(
    modules.map(async (module) => {
      const channel = channels.get(module.pluginId);
      if (
        deps.subscribe !== undefined &&
        deps.pluginClientBackend !== undefined &&
        channel === undefined
      )
        return null;
      let selectedModule = module;
      let selectedRecords = records;
      if (channel !== undefined) {
        const authorized = await channel.artifact();
        if (!moduleMatchesArtifact(selectedModule, authorized)) {
          const refreshed = await readApproved(deps, true);
          const replacement = refreshed?.modules.find((entry) =>
            moduleMatchesArtifact(entry, authorized),
          );
          if (refreshed === null || replacement === undefined) {
            await channel.close().catch(() => undefined);
            return null;
          }
          selectedModule = replacement;
          selectedRecords = refreshed.records;
        }
      }
      return await stageOne(selectedModule, selectedRecords, deps, log, runtime, channel);
    }),
  );
  return {
    generation,
    staged: staged.filter((entry): entry is PreparedStagedPlugin => entry !== null),
    bundled: [],
    runtime,
  };
}

/**
 * DK-9 — A PLUGIN ENABLED MID-SESSION whose kinds this realm never defined: staged by the boot's own
 * path, one plugin at a time — fieldd's approval read FRESH (an enable mints its module's URL), its
 * update lane opened, its module imported and activated on the window's runtime — so the next document
 * generation's registry compiles its kinds (window-kinds.ts). A plugin fieldd has not approved, or
 * whose module will not load, is simply not staged: its objects keep the missing face.
 * Item 476: one whose update lane cannot open is not staged either, and is named in the window's
 * own set (unstarted-plugins.ts) as the boot names it. The retry of a lane refused for room comes
 * through here too (window-kinds.ts), so a plugin this stages live leaves that set.
 */
export async function stageAdditionalPlugins(
  pluginIds: readonly string[],
  deps: StagedLoaderDeps,
  runtime: RendererWindowController,
): Promise<PreparedStagedPlugin[]> {
  const log = getRendererLogger().child({ component: "plugin.host" });
  const approved = await withBudget(
    readApproved(deps, true),
    deps.budgetMs ?? STAGED_MODULES_BUDGET_MS,
  );
  if (approved === "overdue" || approved === null) {
    log.warn(
      "renderer.plugins.enable_unstaged",
      "The plugin authority did not answer: a plugin enabled mid-session was not staged",
      { plugins: [...pluginIds] },
    );
    return [];
  }
  const out: PreparedStagedPlugin[] = [];
  for (const pluginId of pluginIds) {
    const module = approved.modules.find((entry) => entry.pluginId === pluginId);
    if (module === undefined) {
      log.warn(
        "renderer.plugins.enable_unapproved",
        "A plugin enabled mid-session has no approved module yet",
        { pluginId },
      );
      continue;
    }
    let channel: RendererUpdateChannel | undefined;
    if (deps.subscribe !== undefined && deps.pluginClientBackend !== undefined) {
      try {
        channel = await RendererUpdateChannel.open(pluginId, {
          request: deps.request,
          subscribe: deps.subscribe,
          backend: deps.pluginClientBackend,
          ...(deps.importModule === undefined ? {} : { importModule: deps.importModule }),
          logger: log.child({ pluginId }),
        });
        runtime.addUpdateChannel(channel);
      } catch (error) {
        sayLaneFailed(log, pluginId, error);
        // Item 476: a lane that opened and then could not join the runtime (a closing window
        // has closed it) is closed by its own close(), never left held for a plugin that is
        // not staged.
        await channel?.close().catch(() => undefined);
        nameUnstartedPlugin(pluginId, { reason: "lane", room: refusedForRoom(error) });
        continue;
      }
    }
    const staged = await stageOne(module, approved.records, deps, log, runtime, channel);
    if (staged !== null) {
      out.push(staged);
    } else if (channel !== undefined && getUnstartedPlugins().get(pluginId)?.reason === "lane") {
      // Item 476: its lane opened this time and it still was not staged (stageOne closed the
      // lane). Asked again on the timer it would open and close a lane at every step, which
      // fieldd counts as a renderer come and gone, so it is named as a lane no asking cures.
      nameUnstartedPlugin(pluginId, { reason: "lane", room: false });
    }
  }
  return out;
}

/**
 * Item 476: say that a plugin's update lane would not open, BEFORE the plugin is named for it. At
 * error, but for one case: a refusal for room of a plugin the window's set already names for a
 * lane refused for room. The window's retry asks such a plugin again every 30 s for as long as a
 * holder stays, so a refusal that repeats is said once at error and at debug after. A lane that
 * opens, or a failure of another kind, ends the run: the next refusal for room is at error again.
 */
function sayLaneFailed(log: RendererLogger, pluginId: string, error: unknown): void {
  const named = getUnstartedPlugins().get(pluginId);
  if (refusedForRoom(error) && named?.reason === "lane" && named.room) {
    log.debug(
      "renderer.plugins.update_subscribe_failed",
      "A plugin's update lane was refused for room again and the plugin stays skipped",
      { pluginId },
    );
    return;
  }
  log.error(
    "renderer.plugins.update_subscribe_failed",
    "A plugin could not establish its update lane and was skipped",
    error,
    { pluginId },
  );
}

interface ApprovedSet {
  readonly generation: number;
  readonly modules: readonly PluginModuleUrls[];
  readonly records: ReadonlyMap<string, PluginRecord>;
}

/** Both reads, in parallel, tolerantly parsed. Returns null when the authority
 * could not be read at all — indistinguishable, on purpose, from "it approved
 * nothing": both mean this renderer stages no plugins right now. */
async function readApproved(
  deps: StagedLoaderDeps,
  forceSnapshot = false,
): Promise<ApprovedSet | null> {
  const held = forceSnapshot ? null : (deps.snapshot ?? getPluginRegistrySnapshot)();
  try {
    const [rawModules, rawSnapshot] = await Promise.all([
      deps.request("plugins.modules"),
      held !== null ? Promise.resolve(null) : deps.request("plugins.list"),
    ]);
    const parsedModules = PluginModulesResult.safeParse(rawModules);
    if (!parsedModules.success) return null;
    const snapshot =
      held ?? (rawSnapshot === null ? null : PluginRegistrySnapshot.safeParse(rawSnapshot).data);
    const records = new Map<string, PluginRecord>();
    for (const record of snapshot?.plugins ?? []) records.set(record.id, record);
    return {
      generation: parsedModules.data.generation,
      modules: parsedModules.data.modules,
      records,
    };
  } catch {
    // A daemon that refused, dropped, or never answered is the same answer as
    // an empty approval list, and the field opens either way.
    return null;
  }
}

async function stageOne(
  module: PluginModuleUrls,
  records: ReadonlyMap<string, PluginRecord>,
  deps: StagedLoaderDeps,
  log: RendererLogger,
  runtime: RendererWindowController,
  updateChannel?: RendererUpdateChannel,
): Promise<PreparedStagedPlugin | null> {
  const record = records.get(module.pluginId);
  if (record === undefined) {
    // The two reads disagree — a plugin was approved that the snapshot does not
    // describe. Its declarations ARE its registration (§12.2), so there is
    // nothing to register it as; skipped loudly rather than half-loaded.
    log.warn(
      "renderer.plugins.staged_record_missing",
      "An approved plugin module has no registry record and was skipped",
      { pluginId: module.pluginId },
    );
    await updateChannel?.close().catch(() => undefined);
    return null;
  }
  const importModule = deps.importModule ?? importRendererModule;
  let imported: unknown;
  try {
    imported = await importModule(module.moduleUrl);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    log.error(
      "renderer.plugins.staged_import_failed",
      "A staged plugin module could not be imported",
      error,
      { pluginId: module.pluginId },
    );
    await updateChannel?.close().catch(() => undefined);
    nameUnstartedPlugin(module.pluginId, { reason: "import" });
    return {
      record,
      module,
      activation: { state: "failed", behaviors: new Map(), error: detail },
    };
  }
  const mod = asRendererModule(imported);
  if (mod === null) {
    log.error(
      "renderer.plugins.staged_module_shape",
      "A staged plugin module exports no activate (§10.1)",
      undefined,
      { pluginId: module.pluginId },
    );
    await updateChannel?.close().catch(() => undefined);
    // what was imported is no renderer module: the import's failure, as the set reads it
    nameUnstartedPlugin(module.pluginId, { reason: "import" });
    return {
      record,
      module,
      activation: {
        state: "failed",
        behaviors: new Map(),
        error: "the module exports no activate (§10.1)",
      },
    };
  }
  const objectBindings = objectBindingsFrom(imported, record.contributions.objects ?? []);
  const doc = deps.document ?? (typeof document === "undefined" ? undefined : document);
  const controller = new RendererPluginController(record, module, mod, runtime.windowId, {
    ...(doc === undefined ? {} : { style: { document: doc } }),
    logger: log.child({ pluginId: record.id }),
    onDiagnosticsChanged: (diagnostic) => runtime.publishDiagnostic(record.id, diagnostic),
  });
  runtime.add(controller);
  try {
    const settled = await controller.reconcile(record);
    const activation =
      settled ??
      ({
        state: "failed",
        behaviors: new Map(),
        error: "renderer target is unavailable",
      } as const);
    updateChannel?.attach(runtime);
    // Item 476: staged and live, it leaves the window's set (the retry's success ends here). On,
    // with a target here, and not live, it is named. With no target in this window (it is off, it
    // has no renderer face, or its record has moved past this module, which is the planner's to
    // answer) nothing of this window failed, and it is not named.
    if (record.enabled && settled !== null && settled.state !== "active") {
      nameUnstartedPlugin(record.id, { reason: "activation" });
    } else {
      clearUnstartedPlugin(record.id);
    }
    return { record, module, activation, controller, objectBindings };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    log.error(
      "renderer.plugins.staged_activation_failed",
      "A staged plugin module could not be activated",
      error,
      { pluginId: module.pluginId },
    );
    updateChannel?.attach(runtime);
    nameUnstartedPlugin(record.id, { reason: "activation" });
    return {
      record,
      module,
      activation: { state: "failed", behaviors: new Map(), error: detail },
      controller,
      objectBindings,
    };
  }
}

function moduleMatchesArtifact(
  module: PluginModuleUrls,
  artifact: { pluginId: string; installRevision: string; manifestHash: string },
): boolean {
  return (
    module.pluginId === artifact.pluginId &&
    module.installRevision === artifact.installRevision &&
    module.manifestHash === artifact.manifestHash
  );
}

/** Resolve with the work's answer, or the string "overdue" once the budget is
 * spent. The work is NOT cancelled — there is nothing to cancel an in-flight
 * RPC with — it is simply no longer waited on. */
async function withBudget<T>(work: Promise<T>, budgetMs: number): Promise<T | "overdue"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T | "overdue">([
      work,
      new Promise<"overdue">((resolve) => {
        timer = setTimeout(() => resolve("overdue"), budgetMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
