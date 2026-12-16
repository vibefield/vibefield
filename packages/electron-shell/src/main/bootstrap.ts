import {
  RendererParticipantIdentity,
  type RendererParticipantIdentity as RendererParticipantIdentityValue,
  type WindowConnection,
  type WindowTerminalBootstrap,
} from "@vibefield/contracts";
import type { FielddHandle } from "@vibefield/fieldd-supervisor";
import type { WebContents } from "electron";
import type { FielddEnsure } from "./fieldd-handle-coordinator";

// The bootstrap mint, PURE (ESR §6.2–6.3): the sender policy plus the
// once-per-generation cache the contract table promises ("once per webContents
// generation, retry only after failure"). Until the 2026-07-23 review, every
// invoke minted a fresh token — StrictMode's dev double-invoke minted two per
// boot, and every stale token stayed valid until daemon restart (EL7 surface
// growth). The cache keys on the webContents id; a main-frame cross-document
// navigation or destruction ends the generation; a failed mint clears so the
// renderer's retry is honest.

/** The slice of WebContents the generation cache listens to — tests fake it
 * structurally (the pattern of window-policy's fakes). */
interface SenderLike {
  readonly id: number;
  isDestroyed(): boolean;
  forcefullyCrashRenderer(): void;
  reload(): void;
  once(event: "destroyed", listener: () => void): unknown;
  on(
    event: "did-start-navigation",
    listener: (event: unknown, url: string, isInPlace: boolean, isMainFrame: boolean) => void,
  ): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
}

export interface WindowRendererBoundary {
  /** Requests termination of only the exact still-current renderer generation.
   * True means Electron accepted the request, not that process death occurred. */
  requestReplacement(identity: RendererParticipantIdentityValue): boolean;
  /** DT-1c: resolves an exact CURRENT identity (participant AND incarnation) to
   * its live sender. Null for stale incarnations, retired generations, and
   * destroyed senders — a stale renderer document can never bind new authority. */
  resolveCurrent(identity: RendererParticipantIdentityValue): { webContentsId: number } | null;
  /** Requests every current document generation after fieldd's boot authority
   * changes, each once its page has saved (`deps.saved`). The later process-gone
   * events remain the positive death facts. */
  requestAllReplacements(): { requested: number; unavailable: number };
  /** Counts-only ownership census for Doctor/physical soak. Reading it never
   * waits a mint/revocation or retains a renderer generation. */
  state(): WindowRendererBoundaryState;
}

export interface WindowRendererBoundaryState {
  readonly generations: number;
  readonly hookedSenders: number;
  readonly windowIdentities: number;
  readonly documentIdentities: number;
  readonly retirements: number;
  readonly replacementsRequested: number;
  readonly staleBootReapers: number;
}

export interface WindowBootstrapHandler extends WindowRendererBoundary {
  (event: { sender: WebContents }): Promise<WindowConnection>;
}

export function createBootstrapHandler(deps: {
  owns: (sender: WebContents) => boolean;
  /** Item 212 (RV #29) — the mint asks as a person (a window booting is a person looking: it starts the field
   * service again out of a crash loop); a revocation's retry asks as no one. */
  ensure: FielddEnsure;
  /** Stable for one Electron main process. Renderer code never selects it. */
  desktopBootId: string;
  /** Main-owned transport choice and shell policy for this renderer boot. */
  terminal?: WindowTerminalBootstrap;
  /** 2026-12-16 — resolves when a page fieldd's restart outlived may be replaced: its board is saved (close.ts). Absent:
   * at once. */
  saved?: (page: WebContents) => Promise<void>;
  onRevokeError?: (error: unknown, details: { senderId: number; tokenId: string }) => void;
  onReplacementError?: (error: unknown, details: { senderId: number }) => void;
}): WindowBootstrapHandler {
  interface MintedGeneration {
    connection: WindowConnection;
    tokenId: string;
    handle: FielddHandle;
  }
  interface Generation {
    result: Promise<MintedGeneration>;
    connection: Promise<WindowConnection>;
    readonly identity: RendererParticipantIdentityValue;
    readonly sender: WebContents;
    replacementRequested: boolean;
    retired: boolean;
    /** Its fieldd is gone, and main waits for its board to be saved. The connection it asks for then is the new fieldd's,
     * for its boards alone: nothing else of the old document's may reach the new authority. */
    outlived: "unconnected" | "connected" | null;
  }

  const generations = new Map<number, Generation>();
  const hooked = new Set<number>();
  const windowIdentities = new Map<number, string>();
  const documentIdentities = new Map<number, RendererParticipantIdentityValue>();
  const retirements = new Map<number, Promise<void>>();
  let windowSequence = 0;
  let documentSequence = 0;
  let reaper: { bootId: string; promise: Promise<void> } | null = null;

  const identityFor = (senderId: number): RendererParticipantIdentityValue => {
    const cached = documentIdentities.get(senderId);
    if (cached !== undefined) return cached;
    let participantId = windowIdentities.get(senderId);
    if (participantId === undefined) {
      participantId = `renderer:${deps.desktopBootId}:window-${++windowSequence}`;
      windowIdentities.set(senderId, participantId);
    }
    const identity = RendererParticipantIdentity.parse({
      participantId,
      incarnation: `${participantId}:document-${++documentSequence}`,
    });
    documentIdentities.set(senderId, identity);
    return identity;
  };

  const revokeWindowToken = async (
    handle: FielddHandle,
    tokenId: string,
    cause: "generation-ended" | "render-process-gone",
  ): Promise<void> => {
    const params = cause === "generation-ended" ? { tokenId } : { tokenId, cause };
    try {
      await handle.client.request("system.revokeWindowToken", params);
      return;
    } catch {
      // A navigation cannot wait for transport recovery, but revocation can.
      // Retry through ensure() so a transient dropped response does not leave
      // the old renderer grant alive until the shell is restarted. If ensure
      // adopts a new daemon boot, the old daemon (and its in-memory grant) is
      // already gone.
      const current = await deps.ensure();
      if (current.info.bootId !== handle.info.bootId) return;
      await current.client.request("system.revokeWindowToken", params);
    }
  };

  const reapStaleForBoot = async (handle: FielddHandle): Promise<void> => {
    if (reaper?.bootId === handle.info.bootId) return await reaper.promise;
    const promise = handle.client
      .request("system.revokeStaleWindowTokens", {})
      .then(() => undefined);
    const attempt = { bootId: handle.info.bootId, promise };
    reaper = attempt;
    try {
      await promise;
    } catch (error) {
      // A failed safety sweep must be retryable; do not mint behind it.
      if (reaper === attempt) reaper = null;
      throw error;
    }
  };

  const retire = (
    senderId: number,
    cause: "generation-ended" | "render-process-gone",
  ): Promise<void> | null => {
    const generation = generations.get(senderId);
    if (generation === undefined || generation.retired) return null;
    generation.retired = true;
    if (generations.get(senderId) === generation) generations.delete(senderId);
    const prior = retirements.get(senderId) ?? Promise.resolve();
    const retirement = prior
      .catch(() => undefined)
      .then(async () => {
        const minted = await generation.result.catch(() => null);
        if (minted === null) return;
        await revokeWindowToken(minted.handle, minted.tokenId, cause);
      });
    retirements.set(senderId, retirement);
    void retirement
      .catch((error: unknown) => {
        // Revocation failures are visible, while renderer teardown remains
        // non-blocking. fieldd itself revokes even when its audit sink fails.
        void generation.result.then(
          ({ tokenId }) => deps.onRevokeError?.(error, { senderId, tokenId }),
          () => undefined,
        );
      })
      .finally(() => {
        if (retirements.get(senderId) === retirement) retirements.delete(senderId);
      });
    return retirement;
  };

  const handle = ((event: { sender: WebContents }) => {
    const sender = event.sender;
    if (!deps.owns(sender)) {
      return Promise.reject(new Error("window bootstrap refused: unregistered sender"));
    }
    const cached = generations.get(sender.id);
    if (cached?.outlived === "unconnected") {
      cached.outlived = "connected";
      // Main asks such a page again and again, so its ask is nobody's: a fieldd that does not stay up is started for a
      // person (bootstrap of a new document, the status line's act), never once more for each ask.
      const incidental = () => deps.ensure();
      const result = mint(incidental, reapStaleForBoot, sender.id, cached.identity, undefined, [
        "doc.read",
        "doc.write",
      ]);
      cached.result = result;
      cached.connection = result.then((minted) => minted.connection);
      cached.connection.catch(() => {
        if (cached.result === result) cached.outlived = "unconnected"; // the page asks again
      });
    }
    if (cached) return cached.connection;

    if (!hooked.has(sender.id)) {
      hooked.add(sender.id);
      const s = sender as unknown as SenderLike;
      s.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
        // a new main-frame document is a NEW generation — the old page's token
        // dies with its JS; revoke it before the next invoke mints fresh
        if (isMainFrame && !isInPlace) {
          retire(sender.id, "generation-ended");
          documentIdentities.delete(sender.id);
        }
      });
      s.on("render-process-gone", () => {
        // This event is the positive boundary fact. Its exact token generation
        // is still present here, so fieldd never accepts renderer-supplied
        // participant identity as death evidence.
        const generation = generations.get(sender.id);
        const retirement = retire(sender.id, "render-process-gone");
        documentIdentities.delete(sender.id);
        if (generation?.replacementRequested === true && retirement !== null) {
          // A new renderer document must not mint until fieldd positively
          // retired the old incarnation. Reload is the replacement half;
          // provider success by itself remains non-authoritative.
          const reload = (): void => {
            if (!s.isDestroyed()) s.reload();
          };
          // A document its fieldd's restart outlived held boards alone, and nobody asks for this window again: with the
          // next fieldd gone too it stayed blank until the app was restarted. Reloaded, it says what is wrong and waits.
          void retirement.then(reload, () => {
            if (generation.outlived !== null) reload();
          });
        }
      });
      s.once("destroyed", () => {
        retire(sender.id, "generation-ended");
        hooked.delete(sender.id);
        documentIdentities.delete(sender.id);
        windowIdentities.delete(sender.id);
      });
    }

    const identity = identityFor(sender.id);
    const generation = {
      identity,
      sender,
      replacementRequested: false,
      outlived: null,
    } as Generation;
    generation.retired = false;
    const predecessor = retirements.get(sender.id);
    generation.result = (async () => {
      await predecessor?.catch(() => undefined);
      return await mint(deps.ensure, reapStaleForBoot, sender.id, identity, deps.terminal);
    })().catch((error: unknown) => {
      // failure ends the cached attempt — retry re-mints for real
      if (generations.get(sender.id) === generation) generations.delete(sender.id);
      throw error;
    });
    generation.connection = generation.result.then((result) => result.connection);
    generations.set(sender.id, generation);
    return generation.connection;
  }) as WindowBootstrapHandler;
  const requestGenerationReplacement = (generation: Generation): boolean => {
    if (generation.retired || generation.replacementRequested) return false;
    const sender = generation.sender as unknown as SenderLike;
    if (sender.isDestroyed()) return false;
    generation.replacementRequested = true;
    try {
      sender.forcefullyCrashRenderer();
      return true;
    } catch (error) {
      generation.replacementRequested = false;
      deps.onReplacementError?.(error, { senderId: sender.id });
      return false;
    }
  };
  handle.requestReplacement = (identity): boolean => {
    const parsed = RendererParticipantIdentity.parse(identity);
    for (const generation of generations.values()) {
      if (
        generation.identity.participantId === parsed.participantId &&
        generation.identity.incarnation === parsed.incarnation
      ) {
        return requestGenerationReplacement(generation);
      }
    }
    return false;
  };
  handle.resolveCurrent = (identity) => {
    const parsed = RendererParticipantIdentity.parse(identity);
    for (const generation of generations.values()) {
      if (
        generation.identity.participantId !== parsed.participantId ||
        generation.identity.incarnation !== parsed.incarnation ||
        generation.retired
      ) {
        continue;
      }
      const sender = generation.sender as unknown as SenderLike;
      if (sender.isDestroyed()) return null;
      return { webContentsId: sender.id };
    }
    return null;
  };
  handle.requestAllReplacements = () => {
    let requested = 0;
    let unavailable = 0;
    for (const generation of [...generations.values()]) {
      if (generation.retired || generation.replacementRequested) continue;
      if (deps.saved !== undefined) {
        const asked = generation.outlived !== null;
        generation.outlived = "unconnected";
        if (asked) continue; // fieldd restarted once more while the page was saving: the same wait goes on
        requested += 1;
        void deps.saved(generation.sender).then(() => requestGenerationReplacement(generation));
      } else if (requestGenerationReplacement(generation)) requested += 1;
      else unavailable += 1;
    }
    return Object.freeze({ requested, unavailable });
  };
  handle.state = () => {
    let replacementsRequested = 0;
    for (const generation of generations.values()) {
      if (generation.replacementRequested) replacementsRequested += 1;
    }
    return Object.freeze({
      generations: generations.size,
      hookedSenders: hooked.size,
      windowIdentities: windowIdentities.size,
      documentIdentities: documentIdentities.size,
      retirements: retirements.size,
      replacementsRequested,
      staleBootReapers: reaper === null ? 0 : 1,
    });
  };
  return handle;
}

async function mint(
  ensure: FielddEnsure,
  reapStaleForBoot: (handle: FielddHandle) => Promise<void>,
  senderId: number,
  rendererParticipant: RendererParticipantIdentityValue,
  terminal: WindowTerminalBootstrap | undefined,
  /** Not the window's whole set below: these alone. */
  only?: readonly string[],
): Promise<{ connection: WindowConnection; tokenId: string; handle: FielddHandle }> {
  const handle = await ensure({ person: true });
  // A production fieldd outlives Electron. Reap grants left by a previous
  // shell crash once per daemon boot, before issuing this shell's first grant.
  await reapStaleForBoot(handle);
  const minted = (await handle.client.request("system.mintWindowToken", {
    // B3: the renderer owns the board doc — doc.* is scope-gated (EL7), and
    // the doc lane itself is entered through doc.open's one-shot ticket.
    // C4: workspace.read lets the Settings mesh section read the device roster.
    // P2: plugins.read feeds the registry snapshot; plugins.manage backs the
    // Settings plugin toggles (both local-only scopes — never in the tailnet preset).
    // LOG-L5: the host-owned Settings diagnostics surface reads records and
    // manages time-bounded leases. Plugin-bound tokens never receive either.
    // GT-1: the deck redeems its own tickets — terminal.attach covers
    // attach+create+terminate in the v1 posture (GT-D6), and only spine code
    // holds a window token. The terminal.manage split is the named upgrade
    // before any plugin reaches a terminal.
    // DT-3e: surface.* rides the window token because fieldd binds a surface
    // to the caller's renderer identity and a plugin lease can never carry
    // one ("ambiguous bindings"); the pool door in field-app is the spine
    // code that mediates plugin access, gating per-plugin grants before any
    // mint reaches this token.
    // AR-3: the Godview monitor is spine code and the deck spawns agents into
    // its own panes — agent.spawn (births, personas, the login pane),
    // agent.observe (the fold), agent.control (reserved for AR-6's approvals
    // and prompts, minted now so the scope set is the slice's, not a drip).
    // The Agents settings section (2026-09-22) is spine code too, so the
    // window now holds agents.manage — the machine-scope distribution record,
    // native.admin posture, local-only, in no plugin eligibility table: the
    // installs, the release checks a person asks for, the vendor's own
    // updater and its output, Show in Finder.
    // AR-5e: index.read is the find sheet's status foot; AR-5b split the
    // sheet's CONTENT reads onto index.search (the sessions the live runs
    // join to, and the search itself) and the usage column's readings onto
    // agent.usage — both local-only and plugin-ineligible, held by the
    // window because the monitor is spine code. *Corrected 2026-11-06: neither
    // is local-only now. SP-D13 put index.search in the phone's preset
    // (2026-10-03), and UM-D8 (A) put agent.usage there: the phone reads its
    // home's usage batch, and only a window's subscription runs the poll
    // (fieldd's door). Both stay plugin-ineligible; the window's set is
    // unchanged.* index.manage (consent — the
    // roll call's checkboxes) stayed out until a surface asked for consent; one
    // does now (track AO, AO-3): the History pane — in the Setup Assistant, in
    // History's consent slot, in Finish setting up and on Settings → History —
    // brings past sessions in with `index.enroll`. Local-only, in no plugin
    // eligibility table, and only spine code holds this token.
    // GT-8a: terminal.link — the deck's terminal links ride
    // `terminal.link.open` (an http(s) link to the browser, a file shown in
    // Finder, nothing else; GT-D22), and the deck is spine code on this token.
    // The door has its own scope, held by this token alone: `shell.open` is
    // plugin-eligible, and a plugin must not reach a door that opens links and
    // reveals paths without a click. So the window does NOT hold shell.open.
    // PJ-3: project.read — the `project.*` reads (History's project page,
    // Godview's project chip), the person's own: never plugin-eligible. The
    // acts (`project.intent`) ride settings.manage, already held (P2).
    // IOS-12a (PC-D7 A): sparks.use — Chat's spark doors and the needs-you
    // queue (`compose.sparks.*`, `needs.list`/`.subscribe`/`.answer`) moved
    // off agents.manage so the phone can hold them; the window keeps every
    // door it had. agents.manage stays for the distribution record and
    // `needs.notices.subscribe`. Never plugin-eligible.
    // MA-4a (the lead's ruling on L4, C1): apps.use — the made apps' open and
    // mark (`artifact.open`, `artifact.mark`), the window's and the phone's,
    // never plugin-eligible. The window's open asks `reveal: true`, so the
    // answering home opens the URL it validated through its shell's
    // `shell.openLink`, as `terminal.link.open` does (C2): the window still
    // does NOT hold shell.open.
    // FL-2 (James, 2026-11-09): Live apps are the window's own, so the panel's two scopes move here
    // from the plugin that held them in this same renderer: artifact.publish (Publish…, Rename,
    // Remove, Refresh preview) and shell.dialog (Folder's native picker, the scope's only method).
    // Neither is in a tailnet preset. Opening a Live app is `artifact.reveal`, on apps.use: the
    // window still does NOT hold shell.open.
    scopes: only ?? [
      "doc.read",
      "doc.write",
      "workspace.read",
      "plugins.read",
      "plugins.manage",
      "diagnostics.read",
      "diagnostics.manage",
      "settings.manage",
      "terminal.attach",
      "surface.attach",
      "surface.browser",
      "surface.capture",
      // item 569: the device-bound Simulator's door, and the attach's device list
      "surface.simulator",
      "agent.spawn",
      "agent.observe",
      "agent.control",
      "index.read",
      "index.search",
      "index.manage",
      "agent.usage",
      "agents.manage",
      "terminal.link",
      "project.read",
      "sparks.use",
      "apps.use",
      "artifact.publish",
      "shell.dialog",
      // OB-3a — the desk's door: only a window token holds it, and fieldd holds each row to one
      "objects.window",
      // VT-3c (track VT, 2026-11-24; VT-D10 A) — the window says its own long frames to fieldd
      // (`vitals.own.report`). fieldd takes those two figures alone from a window token and never the roster, which
      // stays main's; `vitals.read` stays out: the Vitals window reads through main.
      "vitals.report",
    ],
    label: `window-${senderId}`,
    rendererParticipant,
  })) as { token: string; tokenId: string; rendererParticipant?: unknown };
  let acceptedIdentity: RendererParticipantIdentityValue;
  try {
    acceptedIdentity = RendererParticipantIdentity.parse(minted.rendererParticipant);
    if (
      acceptedIdentity.participantId !== rendererParticipant.participantId ||
      acceptedIdentity.incarnation !== rendererParticipant.incarnation
    ) {
      throw new Error("fieldd returned a different renderer participant identity");
    }
  } catch (error) {
    // Never disclose a bearer whose server-side participant binding is absent
    // or different. A failed best-effort revoke is caught by the next mandatory
    // stale-window sweep, and this token never reaches renderer code.
    await handle.client
      .request("system.revokeWindowToken", { tokenId: minted.tokenId })
      .catch(() => undefined);
    throw error;
  }
  return {
    connection: {
      port: handle.info.port,
      token: minted.token,
      rendererParticipant: acceptedIdentity,
      ...(terminal === undefined ? {} : { terminal }),
    },
    tokenId: minted.tokenId,
    handle,
  };
}
