import {
  DOC_LANE_ACCEPTS,
  type DocOpenResult,
  decodeJsonPayload,
  decodeLaneFrame,
  decodePresenceFrom,
  encodeJsonFrame,
  encodeLaneFrame,
  LANE_FRAME,
  LaneErr,
  LaneHelloOk,
  LanePutOk,
  MESHDATA_LOSSY_MAX_LOGICAL_BYTES,
} from "@vibefield/contracts";
import { FielddRpcError } from "./client";

// The :9411 doc-lane client (B3, design-01 §4 / D27): a ticketed binary WS the
// renderer dials DIRECTLY — main relays nothing, and doc bytes never touch the
// JSON-RPC control plane (EL2). Isomorphic like FielddClient: global WebSocket
// (browser / Node ≥22).
//
// Ops are strictly serialized — the lane protocol is one request/response pair
// at a time per socket, so a single next-frame waiter is the whole correlation
// model. RECONNECT LAW (thinking-b3-docservice §5): the renderer holds truth
// while it lives — re-attach after a drop is PUT-only (lastPut re-syncs the
// daemon); GET happens once, at the initial attach. An op timeout closes the
// socket outright so a stale reply can never pair with the next op's waiter.
//
// DS-5 (§1.2 defect 2) — LIVE UPDATES. HELLO declares `accepts: ["push"]`
// (and `resume` on a re-attach), and fieldd answers with DOC_PUSH frames: Loro
// updates a peer desktop's edits merged into the host, each exported from what
// fieldd can PROVE this window holds. They go to `onPush` listeners and NEVER
// to the reply waiter — an unasked-for frame there would fail an in-flight
// save. With no listener yet, only the LATEST push is kept: each one covers
// every earlier one, because fieldd exports from proof, not from what it sent.

/** Structural binary-capable WebSocket (browser + Node undici both satisfy it). */
export interface LaneWsLike {
  binaryType: string;
  send(data: Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open" | "message" | "close" | "error", fn: (ev: unknown) => void): void;
  readyState: number;
}
export type LaneWsCtor = new (url: string) => LaneWsLike;

export type DocLaneStatus = "idle" | "connecting" | "attached" | "reconnecting" | "closed";

export interface DocLaneClientOptions {
  /** Mints a fresh ticket via `doc.open` on the control plane (tickets are one-shot). */
  openLane: () => Promise<DocOpenResult>;
  webSocket?: LaneWsCtor;
  maxBackoffMs?: number;
  /** Per-op reply deadline; on expiry the socket is closed and the op rejects. */
  opTimeoutMs?: number;
  now?: () => number;
}

export interface DocPutMeta {
  engineSchema: number | null;
  savedAt: number;
}

export interface DocSaveReceipt {
  revisionId: string;
  byteLength: number;
}

export interface DocInitialSnapshot {
  initialBytes: Uint8Array | null;
  initialUpdates: Uint8Array[];
}

interface PendingPut extends DocPutMeta {
  revisionId: string;
  kind: "checkpoint" | "update";
  baseRevisionId?: string;
}

interface FrameWaiter {
  resolve: (frame: { kind: number; payload: Uint8Array }) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class DocLaneClient {
  status: DocLaneStatus = "idle";
  lastError: FielddRpcError | null = null;
  /** Wall-clock ms of the last acknowledged PUT (SystemSection reads this). */
  lastPutAt: number | null = null;

  private ws: LaneWsLike | null = null;
  private waiter: FrameWaiter | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private lastPut: { bytes: Uint8Array; meta: PendingPut } | null = null;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private statusListeners = new Set<() => void>();
  private presenceListeners = new Set<(payload: Uint8Array, from?: string) => void>();
  /** DS-5 — live-update listeners, and the latest push no listener took yet. */
  private pushListeners = new Set<(update: Uint8Array) => void>();
  private unheardPush: Uint8Array | null = null;
  private closedByUser = false;
  private attachedOnce = false;
  private recoveryEnabled = false;
  private dialingWs: LaneWsLike | null = null;
  private chainError: Error | null = null;
  private initialUpdateCount = 0;
  private lastRevisionId: string | null = null;

  // no TS parameter property: the worker harness imports this file under
  // Node's strip-only type erasure, which cannot rewrite ctor sugar (P5)
  private readonly opts: DocLaneClientOptions;

  constructor(opts: DocLaneClientOptions) {
    this.opts = opts;
  }

  onStatusChange(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  /** Subscribe to unsolicited room snapshots. The listener survives transient
   * reconnects; its returned inverse is identity-bound to this subscription.
   * WO mend B (2026-11-28): `from` is the room's word for who sent it (the
   * peer whose lane carried it, `LANE_FRAME.PRESENCE_FROM`), absent from a
   * fieldd that does not say it. */
  onPresence(fn: (payload: Uint8Array, from?: string) => void): () => void {
    this.presenceListeners.add(fn);
    return () => this.presenceListeners.delete(fn);
  }

  /** DS-5 — subscribe to live updates a peer desktop's edits merged into this
   * document. Hand each to the open session's `applyRemote`; a push held while
   * nobody listened is delivered at once. Survives reconnects like presence. */
  onPush(fn: (update: Uint8Array) => void): () => void {
    this.pushListeners.add(fn);
    const held = this.unheardPush;
    if (held !== null) {
      this.unheardPush = null;
      this.deliverPush(held);
    }
    return () => this.pushListeners.delete(fn);
  }

  private deliverPush(update: Uint8Array): void {
    for (const listener of [...this.pushListeners]) {
      try {
        listener(update);
      } catch {
        // One renderer observer cannot steal a persistence reply or tear down
        // the document lane; the session reports its own quarantine.
      }
    }
  }

  /** Publish one opaque ICE presence snapshot into the authenticated doc room. */
  sendPresence(payload: Uint8Array): void {
    if (payload.byteLength > MESHDATA_LOSSY_MAX_LOGICAL_BYTES) {
      throw new FielddRpcError(
        "PRECONDITION_FAILED",
        `presence snapshot exceeds ${MESHDATA_LOSSY_MAX_LOGICAL_BYTES} bytes`,
        false,
      );
    }
    this.requireAttached();
    this.send(encodeLaneFrame(LANE_FRAME.PRESENCE_PUBLISH, 0, payload));
  }

  /** Dial + HELLO. Resolves once the daemon acknowledged the lane. */
  attach(): Promise<{ hasDoc: boolean }> {
    return this.enqueue(async () => {
      const result = await this.doAttach();
      this.recoveryEnabled = true;
      return result;
    });
  }

  /** Transactional initial acquisition: no reconnect ownership exists until
   * HELLO and the optional initial GET both succeed. Any failure is terminal. */
  attachSnapshot(signal?: AbortSignal): Promise<DocInitialSnapshot> {
    return this.enqueue(async () => {
      const abort = (): void => this.close();
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort, { once: true });
      try {
        const { hasDoc } = await this.doAttach();
        const snapshot = hasDoc
          ? await this.doGetSnapshot()
          : { initialBytes: null, initialUpdates: [] };
        this.recoveryEnabled = true;
        return snapshot;
      } catch (err) {
        this.close();
        throw err;
      } finally {
        signal?.removeEventListener("abort", abort);
      }
    });
  }

  /** Fetch the at-rest envelope, or null when the daemon has none yet. */
  get(): Promise<Uint8Array | null> {
    return this.enqueue(() => this.doGet());
  }

  getSnapshot(): Promise<DocInitialSnapshot> {
    return this.enqueue(() => this.doGetSnapshot());
  }

  /** Persist one envelope (PUT_META + PUT → PUT_OK). Retained for re-sync after drops. */
  put(bytes: Uint8Array, meta: DocPutMeta): Promise<DocSaveReceipt> {
    const pending: PendingPut = {
      ...meta,
      revisionId: globalThis.crypto.randomUUID(),
      kind: "checkpoint",
    };
    this.lastPut = { bytes, meta: pending }; // before the attempt — a failed put still re-syncs later
    return this.enqueue(() => this.doPut(bytes, pending));
  }

  /** Append one opaque Loro update to the current durable revision. */
  putUpdate(bytes: Uint8Array, meta: DocPutMeta): Promise<DocSaveReceipt> {
    const revisionId = globalThis.crypto.randomUUID();
    return this.enqueue(() => {
      const baseRevisionId = this.lastRevisionId;
      if (baseRevisionId === null) {
        throw new FielddRpcError("PRECONDITION_FAILED", "update has no durable checkpoint", false);
      }
      const pending: PendingPut = {
        ...meta,
        revisionId,
        kind: "update",
        baseRevisionId,
      };
      this.lastPut = { bytes, meta: pending };
      return this.doPut(bytes, pending);
    });
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    const dialing = this.dialingWs;
    this.dialingWs = null;
    dialing?.close();
    this.failWaiter(new FielddRpcError("UNAVAILABLE", "doc lane closed"));
    this.presenceListeners.clear();
    this.setStatus("closed");
  }

  /** Retire the lane: settle every queued op (a doc switch's final flush PUT
   * included), THEN close — so retiring can never truncate the last save. */
  async drain(): Promise<void> {
    await this.chain;
    const error = this.chainError;
    this.close();
    if (error !== null) throw error;
  }

  // ---- internals ----

  /** Ops are FIFO and never overlap; a failed op never poisons the chain. */
  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.chain.then(op);
    this.chain = run.then(
      () => {
        this.chainError = null;
      },
      (err: unknown) => {
        this.chainError = err instanceof Error ? err : new Error(String(err));
      },
    );
    return run;
  }

  private async doAttach(): Promise<{ hasDoc: boolean }> {
    if (this.closedByUser) throw new FielddRpcError("UNAVAILABLE", "doc lane closed");
    if (this.ws && this.status === "attached")
      throw new FielddRpcError("CONFLICT", "already attached");
    this.setStatus(this.attachedOnce ? "reconnecting" : "connecting");
    const open = await this.opts.openLane(); // fresh one-shot ticket every dial
    if (this.closedByUser) throw new FielddRpcError("UNAVAILABLE", "doc lane closed");
    const ws = await this.dial(open.laneUrl);
    if (this.closedByUser) {
      ws.close();
      throw new FielddRpcError("UNAVAILABLE", "doc lane closed");
    }
    this.dialingWs = null;
    this.ws = ws;
    this.send(
      encodeJsonFrame(LANE_FRAME.HELLO, 0, {
        ticket: open.ticket,
        accepts: [DOC_LANE_ACCEPTS.PUSH, DOC_LANE_ACCEPTS.PRESENCE_FROM],
        // the same window coming back: fieldd keeps what it proved we hold
        ...(this.attachedOnce ? { resume: true } : {}),
      }),
    );
    const reply = await this.nextFrame();
    if (reply.kind === LANE_FRAME.ERR) throw this.toError(reply.payload);
    if (reply.kind !== LANE_FRAME.HELLO_OK) throw this.protocolError(reply.kind);
    const ok = LaneHelloOk.parse(decodeJsonPayload(reply.payload));
    this.initialUpdateCount = ok.meta?.journalEntries ?? 0;
    this.lastRevisionId = ok.meta?.revisionId ?? null;
    this.attempts = 0;
    this.attachedOnce = true;
    this.setStatus("attached");
    return { hasDoc: ok.hasDoc };
  }

  private async doGet(): Promise<Uint8Array | null> {
    const snapshot = await this.doGetSnapshot();
    if (snapshot.initialUpdates.length > 0) {
      throw new FielddRpcError(
        "PRECONDITION_FAILED",
        "document has journal updates; use getSnapshot()",
        false,
      );
    }
    return snapshot.initialBytes;
  }

  private async doGetSnapshot(): Promise<DocInitialSnapshot> {
    this.requireAttached();
    this.send(encodeLaneFrame(LANE_FRAME.GET, 0, new Uint8Array()));
    const reply = await this.nextFrame();
    if (reply.kind === LANE_FRAME.DOC) {
      const initialUpdates: Uint8Array[] = [];
      for (let i = 0; i < this.initialUpdateCount; i += 1) {
        const update = await this.nextFrame();
        if (update.kind === LANE_FRAME.ERR) throw this.toError(update.payload);
        if (update.kind !== LANE_FRAME.DOC_UPDATE) throw this.protocolError(update.kind);
        initialUpdates.push(update.payload);
      }
      return { initialBytes: reply.payload, initialUpdates };
    }
    if (reply.kind === LANE_FRAME.ERR) {
      const err = this.toError(reply.payload);
      if (err.kind === "NOT_FOUND") return { initialBytes: null, initialUpdates: [] };
      throw err;
    }
    throw this.protocolError(reply.kind);
  }

  private async doPut(bytes: Uint8Array, meta: PendingPut): Promise<DocSaveReceipt> {
    this.requireAttached();
    this.send(
      encodeJsonFrame(LANE_FRAME.PUT_META, 0, {
        revisionId: meta.revisionId,
        kind: meta.kind,
        ...(meta.baseRevisionId !== undefined ? { baseRevisionId: meta.baseRevisionId } : {}),
        engineSchema: meta.engineSchema,
        savedAt: meta.savedAt,
        byteLength: bytes.byteLength,
      }),
    );
    this.send(encodeLaneFrame(LANE_FRAME.PUT, 0, bytes));
    const reply = await this.nextFrame();
    if (reply.kind === LANE_FRAME.ERR) {
      const refused = this.toError(reply.payload);
      // Refused for good (2026-12-16): said again at each re-attach it would be refused each time, and one over the lane's
      // ceiling ends the socket too, so the lane would dial and send it for ever.
      if (refused.kind === "PRECONDITION_FAILED" && this.lastPut?.meta === meta)
        this.lastPut = null;
      throw refused;
    }
    if (reply.kind !== LANE_FRAME.PUT_OK) throw this.protocolError(reply.kind);
    const ok = LanePutOk.parse(decodeJsonPayload(reply.payload));
    if (ok.revisionId !== meta.revisionId || ok.byteLength !== bytes.byteLength) {
      this.ws?.close();
      throw new FielddRpcError("INTERNAL", "doc lane acknowledged the wrong revision", true);
    }
    this.lastRevisionId = ok.revisionId;
    this.lastPutAt = (this.opts.now ?? Date.now)();
    return { revisionId: ok.revisionId, byteLength: ok.byteLength };
  }

  private dial(url: string): Promise<LaneWsLike> {
    const WS = this.opts.webSocket ?? (globalThis as { WebSocket?: LaneWsCtor }).WebSocket;
    if (!WS) throw new FielddRpcError("UNAVAILABLE", "no WebSocket implementation in this host");
    const ws = new WS(url);
    this.dialingWs = ws;
    ws.binaryType = "arraybuffer";
    ws.addEventListener("message", (ev) => {
      if (this.ws === ws) this.onFrame((ev as { data: unknown }).data);
    });
    ws.addEventListener("close", () => this.onClose(ws));
    return new Promise((resolve, reject) => {
      let settled = false;
      ws.addEventListener("open", () => {
        if (settled) return;
        settled = true;
        resolve(ws);
      });
      ws.addEventListener("error", () => {
        if (!settled) {
          settled = true;
          this.dialingWs = null;
          reject(new FielddRpcError("UNAVAILABLE", "doc lane dial failed", true));
        }
      });
      ws.addEventListener("close", () => {
        if (!settled) {
          settled = true;
          this.dialingWs = null;
          reject(new FielddRpcError("UNAVAILABLE", "doc lane closed before open", true));
        }
      });
    });
  }

  private onFrame(data: unknown): void {
    if (typeof data === "string") return; // lane frames are binary-only; ignore strays
    const bytes =
      data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as ArrayBufferLike);
    let frame: { kind: number; payload: Uint8Array };
    try {
      frame = decodeLaneFrame(bytes);
    } catch {
      return; // tolerant reader: structural garbage never fatal to the client
    }
    if (frame.kind === LANE_FRAME.DOC_PUSH) {
      const update = frame.payload.slice();
      if (this.pushListeners.size === 0) this.unheardPush = update;
      else this.deliverPush(update);
      return;
    }
    if (frame.kind === LANE_FRAME.PRESENCE_PUSH || frame.kind === LANE_FRAME.PRESENCE_FROM) {
      let payload = frame.payload.slice();
      let from: string | undefined;
      if (frame.kind === LANE_FRAME.PRESENCE_FROM) {
        // WO mend B (2026-11-28): with the room's word for its sender; a frame that does not read is no snapshot
        const read = decodePresenceFrom(payload);
        if (read === null) return;
        payload = read.snapshot.slice();
        from = read.peer;
      }
      for (const listener of [...this.presenceListeners]) {
        try {
          listener(payload, from);
        } catch {
          // Presence is an optional coeffect: one renderer observer cannot
          // steal a persistence reply or tear down the document lane.
        }
      }
      return;
    }
    const w = this.waiter;
    if (w) {
      this.waiter = null;
      clearTimeout(w.timer);
      w.resolve(frame);
    }
    // frames with no waiter (server-pushed, future kinds) are ignored by design
  }

  private nextFrame(): Promise<{ kind: number; payload: Uint8Array }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        this.ws?.close(); // a late reply must never pair with the NEXT op's waiter
        reject(new FielddRpcError("TIMEOUT", "doc lane reply timed out", true));
      }, this.opts.opTimeoutMs ?? 15_000);
      this.waiter = { resolve, reject, timer };
    });
  }

  private onClose(ws: LaneWsLike): void {
    if (ws !== this.ws) return; // stale socket
    this.ws = null;
    this.failWaiter(new FielddRpcError("UNAVAILABLE", "doc lane dropped", true));
    if (this.closedByUser || !this.recoveryEnabled) return;
    this.scheduleReattach();
  }

  /** Backoff re-attach; on success the last envelope is re-PUT (daemon re-syncs). */
  private scheduleReattach(): void {
    if (this.closedByUser || this.reconnectTimer) return;
    const delay = Math.min(500 * 2 ** this.attempts, this.opts.maxBackoffMs ?? 10_000);
    this.attempts += 1;
    this.setStatus("reconnecting");
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.enqueue(async () => {
        if (this.closedByUser || this.ws) return;
        await this.doAttach();
        const last = this.lastPut;
        if (last && this.lastRevisionId !== last.meta.revisionId) {
          await this.doPut(last.bytes, last.meta);
        }
      }).catch((e) => {
        this.lastError =
          e instanceof FielddRpcError ? e : new FielddRpcError("INTERNAL", String(e));
        // The lane is back and the daemon refused that one save (a full disk): it stays attached, and the caller's
        // next save is the retry. Scheduling another attach over the open socket would only mark it reconnecting,
        // and an open socket is never dialed again, so no save would ever leave this window.
        if (this.status === "attached") return;
        this.scheduleReattach();
      });
    }, delay);
  }

  private requireAttached(): void {
    if (!this.ws || this.status !== "attached")
      throw new FielddRpcError("UNAVAILABLE", "doc lane not attached", true);
  }

  private send(frame: Uint8Array): void {
    const ws = this.ws;
    if (!ws) throw new FielddRpcError("UNAVAILABLE", "doc lane not attached", true);
    ws.send(frame);
  }

  private toError(payload: Uint8Array): FielddRpcError {
    const parsed = LaneErr.safeParse(decodeJsonPayload(payload));
    if (!parsed.success) return new FielddRpcError("INTERNAL", "malformed lane error");
    return new FielddRpcError(parsed.data.kind, parsed.data.message);
  }

  private protocolError(kind: number): FielddRpcError {
    this.ws?.close(); // desynced — force a clean re-attach
    return new FielddRpcError("INTERNAL", `unexpected lane frame kind ${kind}`, true);
  }

  private failWaiter(e: FielddRpcError): void {
    const w = this.waiter;
    if (!w) return;
    this.waiter = null;
    clearTimeout(w.timer);
    w.reject(e);
  }

  private setStatus(s: DocLaneStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const fn of this.statusListeners) fn();
  }
}
