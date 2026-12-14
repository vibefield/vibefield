import { randomBytes } from "node:crypto";
import {
  ARTIFACT_PREVIEW_LIMITS,
  type CallerContext,
  DEALT_ICON,
  SHELL_APPS_TOLD_DEADLINE_MS,
  SHELL_PROVIDER_METHODS,
  ShellAppsGoneParams,
  ShellAppsRetitledParams,
  ShellAppsToldResult,
  type ShellClientProviderMethod,
  ShellDialogPickFileParams,
  ShellDialogPickFileResult,
  ShellDialogPickFolderParams,
  ShellDialogPickFolderResult,
  ShellDialogSaveFileParams,
  ShellDialogSaveFileResult,
  ShellIconsDrawParams,
  ShellIconsDrawResult,
  type ShellInternalProviderMethod,
  ShellOpenAppWindowParams,
  ShellOpenAppWindowResult,
  ShellOpenExternalParams,
  ShellOpenExternalResult,
  ShellOpenLinkParams,
  ShellOpenLinkResult,
  ShellOpenMadeAppParams,
  ShellOpenMadeAppResult,
  type ShellProviderCallParams,
  type ShellProviderMethod,
  ShellProviderRegisterParams,
  type ShellProviderRegisterResult,
  ShellProviderResolveParams,
  type ShellProviderResolveResult,
  ShellRendererRequestReplacementParams,
  ShellRendererRequestReplacementResult,
  ShellRevealPathParams,
  ShellRevealPathResult,
  ShellSimulatorControlParams,
  ShellSimulatorControlResult,
  ShellSurfacesControlParams,
  ShellSurfacesControlResult,
  ShellSurfacesEnumerateParams,
  ShellSurfacesEnumerateResult,
  ShellSurfacesMintParams,
  ShellSurfacesMintResult,
  ShellSurfacesReleaseParams,
  ShellSurfacesReleaseResult,
  ShellSurfacesSimulatorDevicesParams,
  ShellSurfacesSimulatorDevicesResult,
  ShellWebContentsCaptureArtifactPreviewParams,
  ShellWebContentsCaptureArtifactPreviewResult,
  SURFACE_AUTHORITY_LIMITS,
} from "@vibefield/contracts";
import { RpcCallError } from "./native-link";

const OPEN_EXTERNAL_DEADLINE_MS = 5_000;
const REVEAL_PATH_DEADLINE_MS = 5_000;
const RENDERER_REPLACEMENT_REQUEST_DEADLINE_MS = 2_000;

export interface ShellProviderTransport {
  /** Connection-owned identity. It is never caller data. */
  readonly identity: object;
  notify(method: "shell.provider.call" | "shell.provider.cancel", params: unknown): boolean;
}

interface MethodContract {
  input: Schema;
  output: Schema;
  deadlineMs: number | null;
}

interface Schema {
  safeParse(
    value: unknown,
  ): { success: true; data: unknown } | { success: false; error: { issues: readonly unknown[] } };
}

const METHOD_CONTRACTS: Record<ShellProviderMethod, MethodContract> = {
  "shell.dialog.pickFolder": {
    input: ShellDialogPickFolderParams,
    output: ShellDialogPickFolderResult,
    // A visible native picker lives for the caller/window lifetime, not a
    // theater timeout. deadlineAt remains a bounded wire integer.
    deadlineMs: null,
  },
  "shell.openExternal": {
    input: ShellOpenExternalParams,
    output: ShellOpenExternalResult,
    deadlineMs: OPEN_EXTERNAL_DEADLINE_MS,
  },
  "shell.webcontents.captureArtifactPreview": {
    input: ShellWebContentsCaptureArtifactPreviewParams,
    output: ShellWebContentsCaptureArtifactPreviewResult,
    deadlineMs: ARTIFACT_PREVIEW_LIMITS.DEADLINE_MS,
  },
  "shell.renderer.requestReplacement": {
    input: ShellRendererRequestReplacementParams,
    output: ShellRendererRequestReplacementResult,
    // The independent coordinator death-evidence grace remains the outer
    // bound. This request must resolve early enough for Electron's subsequent
    // process-gone event to cross back before that grace expires.
    deadlineMs: RENDERER_REPLACEMENT_REQUEST_DEADLINE_MS,
  },
  // DT-1 — the live-surface authority doors (internal; SurfaceService only).
  "shell.surfaces.enumerate": {
    input: ShellSurfacesEnumerateParams,
    output: ShellSurfacesEnumerateResult,
    deadlineMs: SURFACE_AUTHORITY_LIMITS.ENUMERATE_DEADLINE_MS,
  },
  "shell.surfaces.mint": {
    input: ShellSurfacesMintParams,
    output: ShellSurfacesMintResult,
    // Mint returns before any OS permission prompt resolves: producer creation
    // is lazy, and a denied Screen Recording consent surfaces later as the
    // runtime's own permission-denied state, never as a mint timeout.
    deadlineMs: SURFACE_AUTHORITY_LIMITS.MINT_DEADLINE_MS,
  },
  "shell.surfaces.release": {
    input: ShellSurfacesReleaseParams,
    output: ShellSurfacesReleaseResult,
    deadlineMs: SURFACE_AUTHORITY_LIMITS.RELEASE_DEADLINE_MS,
  },
  // Internal to the simulator room. The renderer cannot request a native gesture.
  "shell.surfaces.simulatorControl": {
    input: ShellSimulatorControlParams,
    output: ShellSimulatorControlResult,
    deadlineMs: SURFACE_AUTHORITY_LIMITS.CONTROL_DEADLINE_MS,
  },
  // PT-S2 (R11) — the attach's device list: one simctl read in main, its rows REDACTED there and re-checked here (a
  // UDID on a row fails this output schema).
  "shell.surfaces.simulatorDevices": {
    input: ShellSurfacesSimulatorDevicesParams,
    output: ShellSurfacesSimulatorDevicesResult,
    deadlineMs: SURFACE_AUTHORITY_LIMITS.SIMULATOR_DEVICES_DEADLINE_MS,
  },
  // EY-0 — an agent's call on a page (internal; only the pages room dispatches it, from EY-2). Main answers
  // UNAVAILABLE until EY-1 builds its broker.
  "shell.surfaces.control": {
    input: ShellSurfacesControlParams,
    output: ShellSurfacesControlResult,
    deadlineMs: SURFACE_AUTHORITY_LIMITS.CONTROL_DEADLINE_MS,
  },
  // The Agents settings section's Show in Finder (internal; the agent
  // distribution service dispatches it for a path its own inventory holds, and
  // GT-7's terminal service for the overlay path the floor reports).
  "shell.revealPath": {
    input: ShellRevealPathParams,
    output: ShellRevealPathResult,
    deadlineMs: REVEAL_PATH_DEADLINE_MS,
  },
  // GT-7 — Settings → Terminal's Import file… and Export… (internal; the
  // terminal service dispatches them and does the file IO itself). A visible
  // native dialog lives for the window's lifetime, as the folder picker does.
  "shell.dialog.pickFile": {
    input: ShellDialogPickFileParams,
    output: ShellDialogPickFileResult,
    deadlineMs: null,
  },
  "shell.dialog.saveFile": {
    input: ShellDialogSaveFileParams,
    output: ShellDialogSaveFileResult,
    deadlineMs: null,
  },
  // GT-8a — a terminal link's web half (internal; the `terminal.link.open`
  // door dispatches it after its own policy). The same OS hand-off as
  // openExternal, so the same deadline.
  "shell.openLink": {
    input: ShellOpenLinkParams,
    output: ShellOpenLinkResult,
    deadlineMs: OPEN_EXTERNAL_DEADLINE_MS,
  },
  // MA-D16 (2026-11-24) — a made app's local view, as a file in the default
  // browser (internal; `artifact.open`'s local road dispatches it for a view
  // its own files worker just wrote). The ask names the app and its page's
  // digest, never a path: main derives the file. The same OS hand-off as
  // openLink, so the same deadline.
  "shell.openMadeApp": {
    input: ShellOpenMadeAppParams,
    output: ShellOpenMadeAppResult,
    deadlineMs: OPEN_EXTERNAL_DEADLINE_MS,
  },
  // AP-2 (2026-12-03) — one dealt icon drawn in main's hidden window (internal; only the
  // dealt-icon service dispatches it). Every size of one set is one call.
  "shell.icons.draw": {
    input: ShellIconsDrawParams,
    output: ShellIconsDrawResult,
    deadlineMs: DEALT_ICON.DRAW_DEADLINE_MS,
  },
  // IN-2 (2026-12-03) — an app in a window of its own (internal; `artifact.open`'s reveal and `artifact.reveal`
  // dispatch it for a URL they validated). Main answers once the window is made or brought forward, before its page
  // has loaded, so the same deadline as the OS hand-off it replaces.
  "shell.openAppWindow": {
    input: ShellOpenAppWindowParams,
    output: ShellOpenAppWindowResult,
    deadlineMs: OPEN_EXTERNAL_DEADLINE_MS,
  },
  // IN-3 (2026-12-04) — an installed copy follows the thing it stands for (internal; only the installed-apps
  // follower dispatches them, for a thing this desktop installed). A removal checks the copy before it trashes it.
  "shell.apps.retitled": {
    input: ShellAppsRetitledParams,
    output: ShellAppsToldResult,
    deadlineMs: SHELL_APPS_TOLD_DEADLINE_MS,
  },
  "shell.apps.gone": {
    input: ShellAppsGoneParams,
    output: ShellAppsToldResult,
    deadlineMs: SHELL_APPS_TOLD_DEADLINE_MS,
  },
};

interface Provider {
  transport: ShellProviderTransport;
  methods: ReadonlySet<ShellProviderMethod>;
}

interface PendingCall {
  provider: Provider;
  method: ShellProviderMethod;
  output: Schema;
  resolve(value: unknown): void;
  reject(error: RpcCallError): void;
  timer: ReturnType<typeof setTimeout> | null;
  callerSignal: AbortSignal | undefined;
  onCallerAbort: (() => void) | null;
}

function assertShellPrincipal(ctx: CallerContext): void {
  if (ctx.transport !== "ws-loopback" || ctx.principal.kind !== "shell-main") {
    throw new RpcCallError(
      "FORBIDDEN_SCOPE",
      "shell provider lifecycle is available only to authenticated Electron main",
      false,
    );
  }
}

function safeCaller(ctx: CallerContext): ShellProviderCallParams["caller"] {
  return {
    kind: ctx.principal.kind,
    ...(ctx.principal.kind === "plugin" ? { pluginId: ctx.principal.id } : {}),
    ...(ctx.clientKind !== undefined ? { clientKind: ctx.clientKind } : {}),
  };
}

/** One static provider on the authenticated shell connection. The broker owns
 * liveness, deadlines, caller cancellation, and output validation; Electron
 * main owns only the bounded OS operation. */
export class ShellProviderBroker {
  private provider: Provider | null = null;
  private readonly pending = new Map<string, PendingCall>();
  /** Item 517 — the last of fieldd's preview captures, or null while none is in flight. */
  private captureTail: Promise<void> | null = null;
  /** Item 588 — told when a provider newly registers. */
  private readonly registeredListeners = new Set<() => void>();

  /** In-process capability fact only; this never exposes provider identity or
   * grants a caller access to the internal capture method. */
  provides(method: ShellProviderMethod): boolean {
    return this.provider?.methods.has(method) === true;
  }

  /** Item 588 (2026-11-19): told once each time a provider newly registers (a repeat on the same transport is not
   * new), so a capture owed while no shell could draw is drawn when one can. Answers its own stop. */
  onRegistered(listener: () => void): () => void {
    this.registeredListeners.add(listener);
    return () => {
      this.registeredListeners.delete(listener);
    };
  }

  register(
    ctx: CallerContext,
    transport: ShellProviderTransport,
    raw: unknown,
  ): ShellProviderRegisterResult {
    assertShellPrincipal(ctx);
    const parsed = ShellProviderRegisterParams.safeParse(raw);
    if (!parsed.success) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "expected the exact enabled shell provider method set",
        false,
      );
    }
    const proposed = new Set(parsed.data.methods);
    if (
      proposed.size !== SHELL_PROVIDER_METHODS.length ||
      !SHELL_PROVIDER_METHODS.every((method) => proposed.has(method))
    ) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "shell provider registration must match the enabled static method set",
        false,
      );
    }
    const current = this.provider;
    if (current !== null && current.transport.identity !== transport.identity) {
      throw new RpcCallError("CONFLICT", "a shell provider is already connected", true);
    }
    // Registration is idempotent on one live transport. Keeping the same
    // Provider object is load-bearing: pending calls retain it for atomic
    // provider-loss rejection.
    if (current !== null) return { registered: [...SHELL_PROVIDER_METHODS] };
    this.provider = { transport, methods: proposed };
    // item 588: a listener's fault never refuses the shell, nor silences the others
    for (const listener of [...this.registeredListeners]) {
      try {
        listener();
      } catch {
        // the listener's own failure is its own
      }
    }
    return { registered: [...SHELL_PROVIDER_METHODS] };
  }

  resolve(
    ctx: CallerContext,
    transport: ShellProviderTransport,
    raw: unknown,
  ): ShellProviderResolveResult {
    assertShellPrincipal(ctx);
    const parsed = ShellProviderResolveParams.safeParse(raw);
    if (!parsed.success) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "expected a bounded shell provider outcome",
        false,
      );
    }
    const call = this.pending.get(parsed.data.callId);
    if (call === undefined || call.provider.transport.identity !== transport.identity) {
      return { accepted: false };
    }
    this.detach(parsed.data.callId, call);
    if (parsed.data.outcome.error !== undefined) {
      const error = parsed.data.outcome.error;
      // EY-1: what main says of a service's state (a pages UNAVAILABLE's) reaches the room that asked
      call.reject(new RpcCallError(error.kind, error.message, error.retryable, error.details));
      return { accepted: true };
    }
    const output = call.output.safeParse(parsed.data.outcome.result);
    if (!output.success) {
      call.reject(
        new RpcCallError(
          "INTERNAL",
          `shell provider returned an invalid result for ${call.method}`,
          false,
        ),
      );
      return { accepted: true };
    }
    call.resolve(output.data);
    return { accepted: true };
  }

  async call(
    ctx: CallerContext,
    method: ShellClientProviderMethod,
    raw: unknown,
  ): Promise<unknown> {
    if (ctx.transport !== "ws-loopback") {
      throw new RpcCallError(
        "FORBIDDEN_SCOPE",
        "desktop shell operations are available only to local callers",
        false,
      );
    }
    return await this.dispatch(ctx, method, raw);
  }

  /** AH-4's capture door is deliberately not a ProductAPI method. Only
   * fieldd's ArtifactService adapter can enter here, and the provider sees an
   * explicit fieldd caller rather than inheriting a renderer's authority.
   *
   * Item 517: Electron's provider holds one capture at a time and refuses a
   * second while one runs. Two of fieldd's services capture (live artifacts and
   * made apps), each in its own queue, and this door is where they meet, so it
   * holds them to one at a time: neither is refused because the other is in
   * flight. A queued capture is dispatched when the one before it settles, and
   * its deadline starts then. */
  callInternal(
    method: ShellInternalProviderMethod,
    raw: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const ctx: CallerContext = {
      principal: { kind: "local-token", tokenId: "artifact-service", scopes: [] },
      transport: "inproc-port",
      receivedAt: Date.now(),
      ...(signal ? { signal } : {}),
      clientKind: "fieldd",
    };
    if (method !== "shell.webcontents.captureArtifactPreview") {
      return this.dispatch(ctx, method, raw);
    }
    const previous = this.captureTail;
    const run =
      previous === null
        ? this.dispatch(ctx, method, raw)
        : previous.then(() => this.dispatch(ctx, method, raw));
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.captureTail = settled;
    void settled.then(() => {
      if (this.captureTail === settled) this.captureTail = null;
    });
    return run;
  }

  private async dispatch(
    ctx: CallerContext,
    method: ShellProviderMethod,
    raw: unknown,
  ): Promise<unknown> {
    const contract = METHOD_CONTRACTS[method];
    const input = contract.input.safeParse(raw);
    if (!input.success) {
      throw new RpcCallError("PRECONDITION_FAILED", `malformed ${method} params`, false);
    }
    const provider = this.provider;
    if (provider === null || !provider.methods.has(method)) {
      throw new RpcCallError("UNAVAILABLE", "desktop shell provider is unavailable", true, {
        service: "shell",
        state: "unavailable",
      });
    }
    if (ctx.signal?.aborted) {
      throw new RpcCallError("UNAVAILABLE", "caller disconnected before shell dispatch", true, {
        service: "shell",
        state: "caller-gone",
      });
    }
    const callId = `shell-${randomBytes(18).toString("base64url")}`;
    const deadlineAt =
      contract.deadlineMs === null
        ? Number.MAX_SAFE_INTEGER
        : Math.min(Number.MAX_SAFE_INTEGER, Date.now() + contract.deadlineMs);

    return await new Promise<unknown>((resolve, reject) => {
      const call: PendingCall = {
        provider,
        method,
        output: contract.output,
        resolve,
        reject,
        timer: null,
        callerSignal: ctx.signal,
        onCallerAbort: null,
      };
      const cancel = (error: RpcCallError) => {
        if (this.pending.get(callId) !== call) return;
        this.detach(callId, call);
        if (!provider.transport.notify("shell.provider.cancel", { callId })) {
          this.withdraw(provider.transport);
        }
        reject(error);
      };
      if (contract.deadlineMs !== null) {
        call.timer = setTimeout(
          () =>
            cancel(
              new RpcCallError("TIMEOUT", `${method} timed out`, true, {
                service: "shell",
                state: "timeout",
              }),
            ),
          contract.deadlineMs,
        );
      }
      if (ctx.signal !== undefined) {
        call.onCallerAbort = () =>
          cancel(
            new RpcCallError("UNAVAILABLE", "shell caller disconnected", true, {
              service: "shell",
              state: "caller-gone",
            }),
          );
        ctx.signal.addEventListener("abort", call.onCallerAbort, { once: true });
      }
      this.pending.set(callId, call);
      const notification: ShellProviderCallParams = {
        callId,
        method,
        params: input.data,
        caller: safeCaller(ctx),
        deadlineAt,
      };
      if (!provider.transport.notify("shell.provider.call", notification)) {
        this.withdraw(provider.transport);
      }
    });
  }

  withdraw(transport: ShellProviderTransport): void {
    if (this.provider?.transport.identity !== transport.identity) return;
    const provider = this.provider;
    this.provider = null;
    for (const [callId, call] of [...this.pending]) {
      if (call.provider !== provider) continue;
      this.detach(callId, call);
      call.reject(
        new RpcCallError("UNAVAILABLE", "desktop shell provider disconnected", true, {
          service: "shell",
          state: "provider-lost",
        }),
      );
    }
  }

  dispose(): void {
    const provider = this.provider;
    if (provider !== null) this.withdraw(provider.transport);
  }

  private detach(callId: string, call: PendingCall): void {
    if (this.pending.get(callId) !== call) return;
    this.pending.delete(callId);
    if (call.timer !== null) clearTimeout(call.timer);
    if (call.callerSignal !== undefined && call.onCallerAbort !== null) {
      call.callerSignal.removeEventListener("abort", call.onCallerAbort);
    }
  }
}
