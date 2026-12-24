import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  INDEX_APPS_SESSION_IDS_MAX,
  INDEX_CATALOG_TABLES,
  INDEX_REPLICATED_TABLES,
  IndexAppsCatalogSubscribeParams,
  IndexAppsParams,
  IndexArtifactsParams,
  IndexCatalogSubscribeParams,
  IndexOpenTicketParams,
} from "../src/agent-index";
import {
  ARTIFACT_LIMITS,
  ArtifactMarkParams,
  ArtifactOpenParams,
  ArtifactRevealParams,
} from "../src/artifacts";
import { DEVICE_LIMITS } from "../src/devices";
import { SUN_PATH_MAX_BYTES, socketPathBytes, worstUnixEndpoint } from "../src/endpoints";
import { RpcNotification } from "../src/envelope";
import { ErrorData, UnavailableDetails } from "../src/errors";
import { KEYED_FORWARD_METHODS } from "../src/forwarding";
import {
  defineMethod,
  LOCALITIES,
  METHODS,
  PRODUCT_NOTIFICATIONS,
  reachableFromTailnet,
  SURFACES,
  SystemTick,
} from "../src/methods";
import { computeEffectiveGrants, PLUGIN_CAPABILITY_ELIGIBILITY } from "../src/plugins";
import {
  AGENT_FIELD,
  AGENT_PLACEABLE_LIVE,
  DESKTOP_APP_ID,
  DESKTOP_TRAY_GUID,
  ENV_KEEP_NAMES,
  ENV_PREFIXES,
  HOST_SESSION_ENV_NAMES,
  HOST_SESSION_ENV_PREFIXES,
  HOST_SINGLETON_EXTERNALS,
  HOST_SINGLETON_MODULE_SPECIFIERS,
  INDEX_MESH,
  INDEX_STATUS_FEED,
  LIVE_PAGE_SCOPES,
  LOG_STREAMS,
  MESH_CONTROL_LIMITS,
  PEER_FIELDD_SCOPES,
  PORTS,
  PRODUCT_API_LIMITS,
  PROJECT_DOORS,
  RECORD_STORES,
  ROWS,
  SCOPES,
  SOCKETS,
  STORES,
  TAILNET_GUEST_SCOPES,
  TAILNET_SCOPES,
  USER_ME,
} from "../src/registries";
import {
  resolveSubscriptionAdmission,
  SUBSCRIPTION_ADMISSION,
} from "../src/subscription-admission";
import {
  TerminalOpenTicketParams,
  TerminalSessionsParams,
  TerminalTakeGeometryParams,
  TerminalTerminateParams,
} from "../src/terminal";
import { TerminalRenewAttachParams } from "../src/terminal-pipeline";

describe("item 589 — the names fieldd hands back after VibeField's prefixes strip them", () => {
  it("is the smoke's run mark alone", () => {
    expect([...ENV_KEEP_NAMES]).toEqual(["VF_SMOKE_RUN"]);
  });

  it("strips VF_ with VibeField's other prefixes, so every kept name is one they strip", () => {
    expect([...ENV_PREFIXES]).toEqual(["FIELD_", "FIELDD_", "VIBEFIELD_", "VF_"]);
    for (const name of ENV_KEEP_NAMES)
      expect(
        ENV_PREFIXES.some((prefix) => name.startsWith(prefix)),
        name,
      ).toBe(true);
  });
});

describe("item 657 — a launching Claude Code session's names, stripped from what a child inherits", () => {
  it("is CLAUDECODE and CLAUDE_CODE_ by prefix, and the session's two names outside them by exact name", () => {
    expect([...HOST_SESSION_ENV_PREFIXES]).toEqual(["CLAUDECODE", "CLAUDE_CODE_"]);
    expect([...HOST_SESSION_ENV_NAMES]).toEqual(["CLAUDE_PID", "CLAUDE_EFFORT"]);
  });

  it("is not the whole CLAUDE_ class: a person's own setting lies under none of them", () => {
    const own = "CLAUDE_CONFIG_DIR";
    expect(HOST_SESSION_ENV_PREFIXES.some((prefix) => own.startsWith(prefix))).toBe(false);
    expect(HOST_SESSION_ENV_NAMES.some((name) => own.startsWith(name))).toBe(false);
  });

  it("names no entry empty, and none under VibeField's own prefixes (the two lists carry two meanings)", () => {
    for (const entry of [...HOST_SESSION_ENV_PREFIXES, ...HOST_SESSION_ENV_NAMES]) {
      expect(entry.length, entry).toBeGreaterThan(0);
      expect(
        ENV_PREFIXES.some((prefix) => entry.startsWith(prefix)),
        entry,
      ).toBe(false);
    }
  });
});

describe("PRODUCT_API_LIMITS — the door's inbound cap is a registry number (DS wave 3 landing)", () => {
  it("names the 4 MiB inbound cap the door enforces, beside the outbound pair in MESH_CONTROL_LIMITS", () => {
    expect(PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES).toBe(4 * 1024 * 1024);
    expect(PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES).toBeLessThan(
      MESH_CONTROL_LIMITS.PRODUCT_FRAME_BYTES,
    );
  });

  it("holds a phone's queue at one number, short of the shed (PG-1c, PG-D11)", () => {
    // James's ruling moves this one number and this one row
    expect(PRODUCT_API_LIMITS.TAILNET_QUEUED_BYTES).toBe(256 * 1024);
    expect(PRODUCT_API_LIMITS.TAILNET_QUEUED_BYTES).toBeLessThan(
      MESH_CONTROL_LIMITS.PRODUCT_QUEUED_BYTES,
    );
    // it holds deltas, never a snapshot, so a snapshot page always fits under the shed
    expect(ROWS.SNAPSHOT_PAGE_BYTES).toBeLessThanOrEqual(MESH_CONTROL_LIMITS.PRODUCT_QUEUED_BYTES);
  });
});

describe("method registry lint (design-01 §9.2 + D36)", () => {
  it("every method is fully declared", () => {
    for (const m of METHODS) {
      expect(SURFACES).toContain(m.surface);
      expect(LOCALITIES, `${m.method} missing locality`).toContain(m.locality);
      if (m.scope !== null) expect(SCOPES).toContain(m.scope);
      expect(m.method).toMatch(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/);
      expect(typeof m.idempotent).toBe("boolean");
    }
  });
  it("method names are unique", () => {
    const names = METHODS.map((m) => m.method);
    expect(new Set(names).size).toBe(names.length);
  });

  it("keeps the renderer update participant lane local and identity-gated by handlers", () => {
    expect(
      METHODS.filter((method) => method.method.startsWith("plugins.update.")).map((method) => ({
        method: method.method,
        scope: method.scope,
        locality: method.locality,
        subscription: method.subscription ?? false,
      })),
    ).toEqual([
      {
        method: "plugins.update.subscribe",
        scope: "plugins.read",
        locality: "local",
        subscription: true,
      },
      {
        method: "plugins.update.ack",
        scope: "plugins.read",
        locality: "local",
        subscription: false,
      },
      {
        method: "plugins.update.source",
        scope: "plugins.read",
        locality: "local",
        subscription: false,
      },
      {
        method: "plugins.update.source.release",
        scope: "plugins.read",
        locality: "local",
        subscription: false,
      },
      {
        method: "plugins.update.leave",
        scope: "plugins.read",
        locality: "local",
        subscription: false,
      },
    ]);
  });

  it("pins the product API's subscription holders per key, the admission table's default", () => {
    // Item 476 (2026-11-16) — this row pinned the per-connection budget of 32
    // (`SUBSCRIPTIONS_PER_CONNECTION`), retired with its errata at its source.
    // A number the DOOR enforces (product-api.ts refuses an ask past its key's
    // holders with RESOURCE_EXHAUSTED), so it moves here deliberately or not at
    // all: raising it raises what one key can make this daemon do on every
    // tick, and lowering it can refuse a client that opens one feed from
    // several places. Each row's own holders and bounds are pinned beside the
    // table (`subscription-admission.test.ts`).
    expect(PRODUCT_API_LIMITS.SUBSCRIPTION_HOLDERS_PER_KEY).toBe(8);
    expect(Number.isSafeInteger(PRODUCT_API_LIMITS.SUBSCRIPTION_HOLDERS_PER_KEY)).toBe(true);
    expect(PRODUCT_API_LIMITS.SUBSCRIPTION_HOLDERS_PER_KEY).toBeGreaterThan(
      // the most holders of one key any client read from source holds:
      // user.link.subscribe, 6, in a window older than item 467 (item 476)
      6,
    );
    expect("SUBSCRIPTIONS_PER_CONNECTION" in PRODUCT_API_LIMITS).toBe(false);
    // the table the door reads stands, and a row that declares no holders of
    // its own is admitted up to this number
    expect(Object.keys(SUBSCRIPTION_ADMISSION).length).toBeGreaterThan(0);
    expect(resolveSubscriptionAdmission("system.health.subscribe", {}, {}).limit).toBe(
      PRODUCT_API_LIMITS.SUBSCRIPTION_HOLDERS_PER_KEY,
    );
  });

  it("every socket fits for ANY home: the worst unix endpoint is ≤ 103 bytes at every root length (item 345)", () => {
    // Was: socket names ≤ 14 chars, "with three-digit-fuid headroom" on "the tightest real prefix" — falsified
    // 2026-11-12 (item 345): the cells bind `termframe.<N>.sock`, N grows with the floor, and a long home has no
    // tightest prefix. The law now bounds the PATH, whatever the home (PLAN-345-r2).
    for (let length = 1; length <= 255; length += 1) {
      const root = `/${"a".repeat(length - 1)}`;
      for (const uid of [501, 4_294_967_295]) {
        const worst = worstUnixEndpoint(uid, root);
        const message = `${length}-byte root, uid ${uid}: ${worst}`;
        expect(socketPathBytes(worst), message).toBeLessThanOrEqual(SUN_PATH_MAX_BYTES);
      }
    }
    for (const name of Object.values(SOCKETS)) {
      expect(name.endsWith(".sock"), `${name} must end .sock`).toBe(true);
    }
  });

  it("workspace.*: the reads are idempotent; an act with an effect a repeat repeats is not (R6)", () => {
    const flags = Object.fromEntries(
      METHODS.filter((m) => m.method.startsWith("workspace.")).map((m) => [m.method, m.idempotent]),
    );
    expect(flags).toEqual({
      // a fresh dialog, a fresh grant, a second Finder window
      "workspace.pickFolder": false,
      "workspace.openTicket": false,
      "workspace.fileAction": false,
      // closing twice answers `closed: false` the second time, nothing more
      "workspace.closeTicket": true,
      "workspace.roots": true,
      "workspace.list": true,
      "workspace.search": true,
      "workspace.gitFacts": true,
      // HD-3: asking again answers the same figures and queues the same walks
      "workspace.worktreeSizes": true,
      "workspace.subscribe": true,
    });
    // `local`: never forwarded, so the flag binds no receipt key
    expect(KEYED_FORWARD_METHODS.has("workspace.fileAction")).toBe(false);
  });

  it("guestOk methods are idempotent, non-mutating, and exactly the v1 set (UA-4 / UA-D14)", () => {
    const guestOk = METHODS.filter((m) => m.guestOk === true);
    // spec §7.3 v1 law: system.hello only. Widening is a deliberate edit
    // against this pin, never drift.
    expect(guestOk.map((m) => m.method)).toEqual(["system.hello"]);
    for (const m of guestOk) {
      expect(m.idempotent, `${m.method}: guestOk ⇒ idempotent`).toBe(true);
      expect(
        m.scope === null || /\.(read|observe)$/.test(m.scope),
        `${m.method}: guestOk ⇒ non-mutating scope (got ${m.scope})`,
      ).toBe(true);
    }
  });

  // DS-2 (2026-09-30, DS-D1 — thinking-desktop-sync-plane.md §6.1; design-04
  // §7's census): agent and index reads/acts left `local`. Two walls must not
  // move with them, and a new row is held to them here rather than by review.
  it("DS-2: a guest reaches nothing that leaves its device — every guestOk row is local", () => {
    for (const m of METHODS.filter((m) => m.guestOk === true))
      expect(m.locality, `${m.method}: guestOk ⇒ local`).toBe("local");
  });

  it("DS-2: tokens, native, plugins, diagnostics and audit stay local on the product surface", () => {
    const localForever = new Set([
      "tokens.mint",
      "native.admin",
      "plugins.read",
      "plugins.manage",
      "plugins.serve",
      "diagnostics.read",
      "diagnostics.manage",
      "audit.append",
      "vitals.read",
      "vitals.report",
    ]);
    for (const m of METHODS.filter((m) => m.surface === "product")) {
      if (m.scope !== null && localForever.has(m.scope))
        expect(m.locality, `${m.method} (${m.scope})`).toBe("local");
      // the receipt door reads THIS daemon's journal of its own forwards
      if (m.method.startsWith("forward.")) expect(m.locality, m.method).toBe("local");
    }
  });
});

// SP-1 (SP-L4 — `thinking-sync-planes.md` §3, §6; design-06 §2.2) — every
// subscription a phone or a peer daemon can open says what its frames are and
// how often they can come. A bare `true` is where a door that pours whole
// boards at a radio hides, so the lint refuses it wherever the tailnet reaches.
describe("SP-1 — the subscription descriptor (SP-L4)", () => {
  const product = METHODS.filter((m) => m.surface === "product");
  const subscriptions = product.filter((m) => m.subscription !== undefined);

  it("refuses a bare `true` on every subscription reachable from the tailnet", () => {
    const bare = subscriptions
      .filter((m) => reachableFromTailnet(m) && m.subscription === true)
      .map((m) => m.method);
    expect(
      bare,
      "declare `subscription: {shape, cadenceFloorMs}` (methods.ts SUBSCRIPTION_SHAPES) on each",
    ).toEqual([]);
  });

  it("reads reachability from both presets and from the two localities that cross devices", () => {
    // a scope the phone holds, one only a peer daemon holds, a locality that
    // federates — and `local` alone never decides it (the wall refuses a
    // `local` method to a peer daemon, never to a phone)
    const row = (scope: (typeof SCOPES)[number] | null, locality: (typeof LOCALITIES)[number]) =>
      reachableFromTailnet({
        surface: "product",
        method: "x.probe",
        scope,
        idempotent: true,
        locality,
      });
    expect(row("workspace.read", "local")).toBe(true);
    // SP-D13 (a), 2026-10-03: `index.search` was the scope only a peer daemon
    // held; the phone holds it now, so the two presets are equal and no scope
    // is the peer's alone. `reachableFromTailnet` keeps reading both presets —
    // the peer's is still DERIVED (DS-D8) and could grow a scope of its own.
    expect(TAILNET_SCOPES).toContain("index.search");
    expect(PEER_FIELDD_SCOPES).toContain("index.search");
    expect(row("index.search", "local")).toBe(true);
    // PJ-3 (PJ-D15 (a)) — `project.read` joins the phone's preset, and so the
    // peer's by derivation: the scope admits a peer daemon at the registry,
    // and every `project.*` HANDLER refuses it (DS-L4), which the registry
    // cannot see (fieldd's project-doors tests dial it as the peer). The
    // acts are `settings.manage`'s, `sync`: no tailnet caller reaches them.
    expect(TAILNET_SCOPES).toContain("project.read");
    expect(PEER_FIELDD_SCOPES).toContain("project.read");
    expect(row("project.read", "federate")).toBe(true);
    expect(reachableFromTailnet(METHODS.find((m) => m.method === "project.intent")!)).toBe(false);
    expect(row("settings.manage", "stream")).toBe(true);
    expect(row("settings.manage", "federate")).toBe(true);
    expect(row("settings.manage", "sync")).toBe(false);
    expect(row(null, "local")).toBe(false);
    expect(
      reachableFromTailnet({
        surface: "mgmt",
        method: "native.probe",
        scope: null,
        idempotent: true,
        locality: "stream",
      }),
    ).toBe(false);
  });

  it("names every tailnet-reachable subscription and what its frames are", () => {
    // A widening is a deliberate edit against this pin. Each floor is a
    // registry number the door ENFORCES (a caller may ask slower, never
    // faster) — fieldd's projection.ts and the handlers in daemon.ts.
    const reachable = Object.fromEntries(
      subscriptions.filter(reachableFromTailnet).map((m) => [m.method, m.subscription]),
    );
    const stream = { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS };
    expect(reachable).toEqual({
      "artifact.subscribe": stream,
      // PB-2 (2026-12-03) — a desktop's public door and its shares, whole values, as Live's catalog is
      "artifact.share.subscribe": stream,
      "device.subscribe": stream,
      "services.subscribe": stream,
      "agents.profileSets.subscribe": stream,
      // UM-D8 (A) — the phone reads its home's usage: whole batches, a window's too
      "agents.usage.subscribe": stream,
      "index.catalog.subscribe": { shape: "rows", cadenceFloorMs: ROWS.MIN_INTERVAL_MS },
      // IOS-12a (PC-D4 A) — one desktop's needs-you queue, whole lists through the home
      "needs.subscribe": stream,
      // SP-1e2 (X2-crews) — one spark's crews, whole lists through the home, as the queue is
      "compose.sparks.crews.subscribe": stream,
      // SA-1 (2026-12-24) — one desktop's sparks as their records change, whole lists through the home, as the queue is
      "compose.sparks.subscribe": stream,
      "index.changes.subscribe": {
        shape: "rows",
        cadenceFloorMs: INDEX_MESH.CHANGES_MIN_INTERVAL_MS,
      },
      // MA-1a (L1, L3) — the shelf's pings at the History page's pace, and the
      // `apps` table's own peer door at ROWS' floor (its handler admits a peer
      // daemon alone, as the catalog door's does)
      "index.apps.subscribe": {
        shape: "rows",
        cadenceFloorMs: INDEX_MESH.CHANGES_MIN_INTERVAL_MS,
      },
      "index.apps.catalog.subscribe": { shape: "rows", cadenceFloorMs: ROWS.MIN_INTERVAL_MS },
      // SP-6 — one session's live tail, a reader's pace: a second, not the
      // room's 16 ms (the rows before the tail are index.timeline's pages)
      "index.session.subscribe": {
        shape: "rows",
        cadenceFloorMs: INDEX_MESH.SESSION_TAIL_MIN_INTERVAL_MS,
      },
      // AO-4b — the first reading, whole, at the feed's import tick (a second;
      // the phone may open it and reads it without the per-project fold)
      "index.status.subscribe": {
        shape: "stream",
        cadenceFloorMs: INDEX_STATUS_FEED.IMPORT_TICK_MS,
      },
      // FS-1a (L3) — the files service's roots, as rows at the stream floor
      "workspace.subscribe": {
        shape: "rows",
        cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS,
      },
      // PJ-3 — the projects page's pings (empty rows; the key moves ride
      // them as `regrouped`), at the History page's pace
      "project.subscribe": {
        shape: "rows",
        cadenceFloorMs: PROJECT_DOORS.CHANGES_MIN_INTERVAL_MS,
      },
      "agent.subscribe": {
        // the bare ask is the full fold at its own tick — served to a phone
        // that asks it (refuseBoardAsk refuses it to a peer daemon only)
        shape: "stream",
        cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
        variants: {
          '{projection: "field"}': {
            shape: "snapshot-delta",
            cadenceFloorMs: AGENT_FIELD.MIN_INTERVAL_MS,
          },
          '{projection: "remote"}': {
            shape: "snapshot-delta",
            cadenceFloorMs: AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
          },
          '{scope: "mesh", projection: "field"}': {
            shape: "rows",
            cadenceFloorMs: AGENT_FIELD.MIN_INTERVAL_MS,
          },
          '{scope: "mesh", projection: "remote"}': {
            shape: "rows",
            cadenceFloorMs: AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
          },
          // MV-3a (MV-D18, L12) — this desktop's own windows' board, at the
          // fold's tick; peers ride beside it as remote cuts at the remote floor
          '{projection: "model"}': {
            shape: "snapshot-delta",
            cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
          },
          '{scope: "mesh", projection: "model"}': {
            shape: "rows",
            cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
          },
        },
      },
    });
    // the board's floors, as design-06 §8 rules them (PG-D8 (a) for the remote cut's)
    expect(AGENT_FIELD.MIN_INTERVAL_MS).toBe(250);
    expect(AGENT_FIELD.REMOTE_MIN_INTERVAL_MS).toBe(100);
    expect(AGENT_FIELD.REMOTE_PHONE_MIN_INTERVAL_MS).toBe(1_000);
    expect(AGENT_FIELD.REMOTE_URGENT_MS).toBe(250);
    expect(PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS).toBe(250);
  });

  it("PG-9a — a mesh hub lingers a minute after its last reader: past an app switch, far past a gap repair", () => {
    // PG-L4.4's "~60 s"; the reason is the registry's note beside the constant
    expect(AGENT_FIELD.MESH_HUB_LINGER_MS).toBe(60_000);
    // the PG-9a review [0]: past a handful, the oldest lingering hub closes at once
    expect(AGENT_FIELD.MESH_LINGERING_HUBS_MAX).toBe(4);
  });

  it("PG-9 — a lingering hub answers a cursor from what it remembers: 1,024 removals a device, 64 cursors an ask", () => {
    // VF-PM's P1 (b): a removal past the bound is forgotten, so a cursor older than the oldest kept removal is
    // answered a snapshot, never a wrong delta (the registry's note beside the constants)
    expect(AGENT_FIELD.MESH_RESUME_TOMBSTONES).toBe(1_024);
    expect(AGENT_FIELD.MESH_RESUME_DEVICES_MAX).toBe(64);
  });

  it("keeps a census of the scope-null product subscriptions, whose reach is their handler's", () => {
    // `scope: null` passes every hello'd principal through the registry's
    // gate — a phone included — and only a handler can narrow it, which the
    // registry cannot see. So each one is NAMED here with the GATE that decides
    // its reach, and a new one fails this pin until somebody says what its gate
    // is. fieldd's scope-null-gates.test.ts dials each one as the phone and
    // proves the refusal at the real door.
    const census: Record<string, string> = {
      // D36 (2026-10-01, DS wave 3 — the finding SP-1 recorded here: "NO handler
      // gate: a phone can open it"). The stream is this desktop's whole
      // judgment of its own planes, so its handler admits this device's own
      // principals only — a window, the shell, a plugin — and a tailnet,
      // tailnet-guest or peer-fieldd principal reads FORBIDDEN_SCOPE. Its
      // `true` stands: no tailnet principal can open it, so SP-1's rule above
      // has nothing to say to it.
      "system.health.subscribe": "this device's principals: local-token, shell-main, plugin",
      // `settingsCaller` (daemon.ts) — a phone is refused
      "storage.settings.subscribe":
        "a plugin with storage.self, or a local window with plugins.manage",
      // `processViewer` (daemon.ts) — the same posture
      "process.subscribe": "a plugin, or a local window with plugins.manage",
    };
    expect(
      subscriptions.filter((m) => m.scope === null).map((m) => [m.method, m.locality]),
    ).toEqual(Object.keys(census).map((method) => [method, "local"]));
  });

  it("defineMethod refuses a descriptor it cannot honour", () => {
    const base = {
      surface: "product" as const,
      method: "x.stream",
      scope: null,
      idempotent: true,
      locality: "local" as const,
    };
    expect(() =>
      defineMethod({ ...base, subscription: { shape: "rows", cadenceFloorMs: 100 } }),
    ).not.toThrow();
    expect(() =>
      defineMethod({ ...base, subscription: { shape: "blob" as never, cadenceFloorMs: 100 } }),
    ).toThrow(/unknown subscription shape on x\.stream/);
    expect(() =>
      defineMethod({ ...base, subscription: { shape: "stream", cadenceFloorMs: 0 } }),
    ).toThrow(/subscription floor on x\.stream/);
    expect(() =>
      defineMethod({
        ...base,
        subscription: {
          shape: "stream",
          cadenceFloorMs: 250,
          variants: { "{fast: true}": { shape: "stream", cadenceFloorMs: 2.5 } },
        },
      }),
    ).toThrow(/subscription floor on x\.stream \(\{fast: true\}\)/);
  });
});

// SP-1 / SP-L7 (`thinking-sync-planes.md` §1.9 item 1) — the door's keepalive.
// truffle's sidecar reaps a served WebSocket silent for ten minutes and an idle
// board sends nothing, so the door ticks on every hello'd connection.
describe("SP-1 — system.tick, the door's keepalive (SP-L7)", () => {
  it("is a NOTIFICATION: named beside the methods, never a method a client could call", () => {
    expect(PRODUCT_NOTIFICATIONS).toEqual({ TICK: "system.tick" });
    const methods = new Set(METHODS.map((m) => m.method));
    // a subscription's own frames are `<base>.delta` / `<base>.snapshot`
    const frames = new Set(
      METHODS.filter((m) => m.subscription !== undefined).flatMap((m) => {
        const base = m.method.replace(/\.subscribe$/, "");
        return [`${base}.delta`, `${base}.snapshot`];
      }),
    );
    for (const name of Object.values(PRODUCT_NOTIFICATIONS)) {
      expect(name).toMatch(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/);
      expect(methods.has(name), `${name} is a METHODS row`).toBe(false);
      expect(frames.has(name), `${name} is a subscription frame`).toBe(false);
    }
  });

  it("ticks well under the sidecar's ten-minute reap, and so does a reader's dead-door deadline", () => {
    expect(PRODUCT_API_LIMITS.TICK_INTERVAL_MS).toBe(120_000);
    // a reader calls a door silent for 2.5 × the interval dead (w2-phone, SP-2)
    expect(PRODUCT_API_LIMITS.TICK_INTERVAL_MS * 2.5).toBeLessThan(10 * 60_000);
  });

  it("parses the golden frame every side reads (EL9): no id, the tick's params", () => {
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
    const raw = JSON.parse(readFileSync(join(fixtures, "system-tick.valid.json"), "utf8"));
    const frame = RpcNotification.parse(raw);
    expect(frame.method).toBe(PRODUCT_NOTIFICATIONS.TICK);
    expect("id" in frame).toBe(false);
    expect(SystemTick.parse(frame.params)).toEqual({
      at: 1759312800000,
      intervalMs: PRODUCT_API_LIMITS.TICK_INTERVAL_MS,
    });
    // tolerant of what a later door adds; strict about what a reader times by
    expect(SystemTick.safeParse({ at: 1, intervalMs: 50, door: "next" }).success).toBe(true);
    expect(SystemTick.safeParse({ at: "now", intervalMs: 50 }).success).toBe(false);
    expect(SystemTick.safeParse({ at: 1, intervalMs: 0 }).success).toBe(false);
  });
});

describe("port registry", () => {
  it("no port is assigned twice", () => {
    const values = Object.values(PORTS);
    expect(new Set(values).size).toBe(values.length);
  });

  it("SP-3 — rosettad's serve has its own listener beside the cells' and the door's", () => {
    // design-06 §8 reserved the name for DS-7; SP-3 assigns the number so the
    // ticket template's second instance has a listener to name. Fixed, like
    // its two neighbours: a peer DERIVES the coordinate, it never learns it.
    expect(PORTS.INDEX_SERVE).toBe(9424);
    expect([PORTS.TERMINAL_CELLS_SERVE, PORTS.FIELDD_PRODUCT_SERVE, PORTS.INDEX_SERVE]).toEqual([
      9422, 9423, 9424,
    ]);
  });
});

describe("mesh control limits", () => {
  it("keeps public-store readers on the generated cross-plane budgets", () => {
    expect(ARTIFACT_LIMITS.SLICE_BYTES).toBe(MESH_CONTROL_LIMITS.ARTIFACT_SLICE_BYTES);
    expect(DEVICE_LIMITS.SLICE_BYTES).toBe(MESH_CONTROL_LIMITS.DEVICE_SLICE_BYTES);
    expect(DEVICE_LIMITS.REMOTE_ORIGINS).toBe(MESH_CONTROL_LIMITS.REMOTE_ORIGINS);
    expect(MESH_CONTROL_LIMITS.MGMT_QUEUED_BYTES).toBeGreaterThan(
      MESH_CONTROL_LIMITS.MGMT_FRAME_BYTES,
    );
  });

  it("does not classify a state-advancing preview refresh as replay-safe", () => {
    expect(METHODS.find((method) => method.method === "artifact.refreshPreview")).toMatchObject({
      idempotent: false,
      locality: "local",
    });
  });
});

describe("installed desktop identity", () => {
  it("pins the frozen application and status-item identities", () => {
    expect(DESKTOP_APP_ID).toBe("com.jamesyong.vibefield");
    expect(DESKTOP_TRAY_GUID).toBe("c524c40e-05b6-4d89-bbb9-82ba4e97ea91");
  });
});

describe("host singleton registries (PA-29 / plugin spec §11.6)", () => {
  it("pins the externals list byte-exactly", () => {
    // Every entry is a bundler external at pack time AND an import-map key at
    // load time, so adding or renaming one moves both halves of PA-29 at once.
    // The pin is here to make that a deliberate edit against a failing test.
    // DK-1 (ICE 0.14.0): three.js and its React bindings out, the desk's entries in.
    expect(HOST_SINGLETON_EXTERNALS).toEqual([
      "react",
      "react-dom",
      "react/jsx-runtime",
      "@vibecook/ice/desk",
      "@vibecook/ice/desk/engine",
      "@vibecook/ice/desk/objects",
      "@vibecook/ice/desk/kit",
      "@vibefield/plugin-sdk",
      "@vibecook/ice",
      "loro-crdt",
    ]);
  });

  it("binds at least every external, and every extra is a subpath of one", () => {
    for (const external of HOST_SINGLETON_EXTERNALS) {
      expect(HOST_SINGLETON_MODULE_SPECIFIERS, `${external} must be bindable`).toContain(external);
    }
    // The subpath arm is why the two lists differ at all: the bundler
    // externalizes by prefix, so an artifact emits `@vibefield/plugin-sdk/ui`
    // while the root list only names `@vibefield/plugin-sdk`. What it must NOT
    // grow is a specifier rooted outside PA-29 — that would be the host
    // offering a module no singleton rule covers.
    const extras = HOST_SINGLETON_MODULE_SPECIFIERS.filter(
      (spec) => !(HOST_SINGLETON_EXTERNALS as readonly string[]).includes(spec),
    );
    expect(extras).toEqual([
      "@vibefield/plugin-sdk/ui",
      "@vibefield/plugin-sdk/ui-dom",
      "@vibefield/plugin-sdk/canvas",
      "@vibefield/plugin-sdk/behavior",
      "@vibefield/plugin-sdk/desk",
    ]);
    for (const extra of extras) {
      expect(
        HOST_SINGLETON_EXTERNALS.some((root) => extra.startsWith(`${root}/`)),
        `${extra} is not a subpath of any host singleton`,
      ).toBe(true);
    }
  });

  it("names each module once — an import map key cannot be declared twice", () => {
    expect(new Set(HOST_SINGLETON_MODULE_SPECIFIERS).size).toBe(
      HOST_SINGLETON_MODULE_SPECIFIERS.length,
    );
  });
});

describe("logging registries (LOG-43/LOG-44)", () => {
  it("declares unique, fixed category/basename pairs", () => {
    const streams = Object.values(LOG_STREAMS);
    expect(new Set(streams).size).toBe(streams.length);
    for (const stream of streams) {
      expect(stream).toMatch(/^(?:system|plugins)\/[a-z][a-z-]*$/);
    }
  });

  it("keeps diagnostics and audit scopes local-only", () => {
    for (const scope of [
      "diagnostics.read",
      "diagnostics.manage",
      "audit.append",
      "settings.manage",
      "vitals.read",
      "vitals.report",
    ] as const) {
      expect(SCOPES).toContain(scope);
      expect(TAILNET_SCOPES).not.toContain(scope);
    }
  });

  it("keeps project.read out of every plugin's reach (PJ-3, PJ-D15 (a))", () => {
    // the person's own devices read the projects — the window's token and the
    // phone's preset — and a plugin never: absent from the eligibility table,
    // so no source and no entry kind is ever granted it (AR-5b's precedent)
    expect(SCOPES).toContain("project.read");
    expect(TAILNET_SCOPES).toContain("project.read");
    expect(PLUGIN_CAPABILITY_ELIGIBILITY).not.toHaveProperty(["project.read"]);
    for (const source of ["bundled", "dev-linked", "registry", "sideload"] as const) {
      const grants = computeEffectiveGrants({
        requested: ["project.read", "index.read"],
        hasRenderer: true,
        hasService: true,
        source,
      });
      expect(grants.granted, source).toEqual(["index.read"]);
      expect(grants.denied, source).toEqual([{ capability: "project.read", reason: "entry-kind" }]);
    }
  });

  it("names a live face's powers by its source: the attach and one power each, a plugin's to ask, never the phone's (item 581)", () => {
    // ONE list for the window's live gate and fieldd's desk door: the two never disagree on what makes a live page
    expect(Object.keys(LIVE_PAGE_SCOPES).sort()).toEqual([
      "browser",
      "ios-simulator",
      "window-capture",
    ]);
    for (const [source, pair] of Object.entries(LIVE_PAGE_SCOPES)) {
      expect(pair, source).toHaveLength(2);
      expect(pair[0], source).toBe("surface.attach");
      for (const scope of pair) {
        expect(SCOPES, source).toContain(scope);
        expect(PLUGIN_CAPABILITY_ELIGIBILITY[scope]?.renderer, `${source}: ${scope}`).toBe(true);
        expect(TAILNET_SCOPES, source).not.toContain(scope);
      }
    }
  });

  it("lets an agent place, of the kinds that ask a live face's pair, the iOS Simulator alone (item 581, overturned 2026-11-24)", () => {
    // every pair says which kinds it lets an agent place: a new pair cannot slip past the door unsaid
    expect(Object.keys(AGENT_PLACEABLE_LIVE).sort()).toEqual(Object.keys(LIVE_PAGE_SCOPES).sort());
    // the browser pane is the pages room's to open (browser_open, the run's own profile), never canvas_place's
    expect(AGENT_PLACEABLE_LIVE.browser).toEqual([]);
    // the bundled iOS Simulator, bound only to a device of its own
    expect(AGENT_PLACEABLE_LIVE["ios-simulator"]).toEqual(["vibefield.simulator"]);
    // another app's window stays the person's to add
    expect(AGENT_PLACEABLE_LIVE["window-capture"]).toEqual([]);
  });

  it("declares the exact trusted app-preference surface", () => {
    const methods = METHODS.filter((method) => method.method.startsWith("storage.appPreferences."));
    expect(methods.map((method) => method.method)).toEqual([
      "storage.appPreferences.get",
      "storage.appPreferences.set",
      "storage.appPreferences.subscribe",
    ]);
    for (const method of methods) {
      expect(method.scope).toBe("settings.manage");
      expect(method.locality).toBe("sync");
    }
  });

  it("declares the exact AH-3 static shell provider surface", () => {
    const methods = METHODS.filter((method) => method.method.startsWith("shell."));
    expect(methods.map((method) => method.method)).toEqual([
      "shell.provider.register",
      "shell.provider.resolve",
      "shell.dialog.pickFolder",
      "shell.openExternal",
    ]);
    expect(methods.map(({ scope }) => scope)).toEqual([null, null, "shell.dialog", "shell.open"]);
    expect(methods.every(({ locality }) => locality === "local")).toBe(true);
  });
});

describe("MF-1 — the field's two new doors and its store (§10.1)", () => {
  it("declares agent.interrupt as a control act on the run's own device", () => {
    expect(METHODS.find((method) => method.method === "agent.interrupt")).toEqual({
      surface: "product",
      method: "agent.interrupt",
      // the AR-3 trio's steering scope: not the fold's read, not a birth
      scope: "agent.control",
      // a second interrupt is a second act, never a replay of the first
      idempotent: false,
      // DS-2 (2026-09-30): executed only on the device that owns the run,
      // reached by routing — it was `local`, which refused the routing
      locality: "federate",
    });
    // and it is reachable from the phone: agent.control is in the tailnet preset
    expect(TAILNET_SCOPES).toContain("agent.control");
  });

  // TM-3 (2026-09-14, TM-D3) — the inverse of the row this replaces. The
  // registry used to declare `terminal.mirrorWriteGrant` on `terminal.attach`,
  // the door that handed a self peer the floor's DURABLE write secret, and
  // `native.terminal.mirrorWriteCapability`, the mgmt hop that carried it off
  // the floor. Both are deleted: the right to type is a claim in the per-client
  // expiring attach grant the ticket already mints. A registry is the one place
  // a retired door can quietly come back — a row costs a caller nothing to add
  // and nothing in the tree would notice — so the absence is asserted, not
  // assumed. `terminal.attach` stays in the tailnet preset: the phone still
  // attaches, and it is the GRANT in its ticket that says whether it may type.
  it("names no mirror-write door on any surface", () => {
    expect(METHODS.map((method) => method.method).filter((m) => /[Mm]irrorWrite/.test(m))).toEqual(
      [],
    );
    expect(TAILNET_SCOPES).toContain("terminal.attach");
  });

  it("names the field store and bounds its slice like every other public store", () => {
    expect(STORES.AGENT_FIELD).toBe("field.agents.v1");
    expect(MESH_CONTROL_LIMITS.AGENT_FIELD_SLICE_BYTES).toBe(64 * 1024);
  });

  it("keeps the field's cadences trailing-edge and its expiry survivable", () => {
    expect(AGENT_FIELD.MIN_INTERVAL_MS).toBe(250);
    expect(AGENT_FIELD.STORE_MIN_INTERVAL_MS).toBe(250);
    // two lost heartbeats must not blank a live desktop's field on a reader
    expect(AGENT_FIELD.STORE_EXPIRY_MS).toBeGreaterThanOrEqual(AGENT_FIELD.STORE_HEARTBEAT_MS * 3);
  });
});

// DS-4 (design-06 §6; design-04 §7's 2026-09-30 note) — a terminal on another
// desktop: the control doors a window's daemon forwards to the owner are
// `federate`, everything else on the terminal surface stays this device's.
// DS-4e (2026-10-01, the lead's ruling (B)) — and the READ a window mounts a
// remote pane from: `terminal.sessions`, the owner's exact engine summaries
// (the decimal `handle` the routed runtime mounts by exists nowhere else).
describe("DS-4 — the terminal doors routable to the owner", () => {
  it("routes openTicket, renewAttach, terminate, release and the sessions read to the owner", () => {
    const localities = Object.fromEntries(
      METHODS.filter(
        (m) =>
          m.surface === "product" &&
          m.method.startsWith("terminal.") &&
          !m.method.startsWith("terminal.config."),
      ).map((m) => [m.method, m.locality]),
    );
    expect(localities).toEqual({
      "terminal.list": "local",
      "terminal.sessions": "federate",
      "terminal.get": "local",
      "terminal.openTicket": "federate",
      "terminal.create": "local",
      "terminal.renewAttach": "federate",
      "terminal.roster": "local",
      "terminal.terminate": "federate",
      "terminal.release": "federate",
      "terminal.takeGeometry": "local",
      "terminal.link.open": "local",
      "terminal.scheme.set": "local",
    });
  });

  it("declares the take's product door for the phone (served UNAVAILABLE until DS-4b)", () => {
    expect(METHODS.find((m) => m.method === "terminal.takeGeometry")).toEqual({
      surface: "product",
      method: "terminal.takeGeometry",
      scope: "terminal.attach",
      idempotent: false,
      locality: "local",
    });
    expect(TerminalTakeGeometryParams.safeParse({ sessionId: "s1" }).success).toBe(true);
    expect(TerminalTakeGeometryParams.safeParse({}).success).toBe(false);
  });

  it("lets the routable doors carry `device`, and nothing else changes about them", () => {
    for (const schema of [TerminalOpenTicketParams, TerminalTerminateParams]) {
      expect(schema.parse({ sessionId: "s1", device: "dev-a" })).toEqual({
        sessionId: "s1",
        device: "dev-a",
      });
      expect(schema.safeParse({ sessionId: "s1", device: "" }).success).toBe(false);
      expect(schema.safeParse({ device: "dev-a" }).success).toBe(false);
    }
    expect(
      TerminalRenewAttachParams.parse({
        sessionId: "s1",
        expectGeneration: 2,
        requestId: "r1",
        device: "dev-a",
      }).device,
    ).toBe("dev-a");
  });

  it("lets the sessions read name the owner, and stays a read nothing keys", () => {
    expect(TerminalSessionsParams.parse({})).toEqual({});
    expect(TerminalSessionsParams.parse({ device: "dev-a" })).toEqual({ device: "dev-a" });
    expect(TerminalSessionsParams.safeParse({ device: "" }).success).toBe(false);
    // idempotent: a forwarded read carries no idempotency key (DS-D15)
    expect(METHODS.find((m) => m.method === "terminal.sessions")).toEqual({
      surface: "product",
      method: "terminal.sessions",
      scope: "terminal.attach",
      idempotent: true,
      locality: "federate",
    });
  });
});

// AR-8 (build-hf.md L1, 2026-10-08) — the delegated threads: a third catalog
// table, local-only, read through a window's door.
describe("AR-8 — index.threads, a window's door", () => {
  it("is local and idempotent on index.search — the D36 wall refuses a peer daemon, a guest holds no scope, the handler refuses the rest", () => {
    const def = METHODS.find((m) => m.method === "index.threads");
    expect(def).toEqual({
      surface: "product",
      method: "index.threads",
      scope: "index.search",
      idempotent: true,
      locality: "local",
    });
    expect(def?.subscription).toBeUndefined();
    expect(def?.guestOk).toBeUndefined();
    // the scope alone would admit the phone: the handler's kind gate is what
    // keeps the threads a window's (fieldd's index-threads.test.ts)
    expect(TAILNET_SCOPES).toContain("index.search");
  });

  it("names the threads in the pings' vocabulary, and keeps them out of the replication door", () => {
    expect(INDEX_CATALOG_TABLES).toEqual(["projects", "sessions", "threads"]);
    expect(INDEX_REPLICATED_TABLES).toEqual(["projects", "sessions"]);
    expect(IndexCatalogSubscribeParams.safeParse({ table: "sessions" }).success).toBe(true);
    expect(IndexCatalogSubscribeParams.safeParse({ table: "threads" }).success).toBe(false);
  });
});

// SP-3 (thinking-sync-planes.md §5.4, §6; design-06 §6, §8) — the direct
// plane's door, DECLARED: its handler answers `direct-plane-unbuilt` until DS-7
// mints rosetta's grant (RO-10) at the pin move.
describe("SP-3 — index.openTicket, declared", () => {
  it("is a mint at the owner — index.read, federate, not idempotent — so a routed one is keyed", () => {
    const def = METHODS.find((m) => m.method === "index.openTicket");
    expect(def).toEqual({
      surface: "product",
      method: "index.openTicket",
      scope: "index.read",
      idempotent: false,
      locality: "federate",
    });
    // DS-D15 — the client mints one key per logical call and the owner
    // journals its receipt under it
    expect(KEYED_FORWARD_METHODS.has("index.openTicket")).toBe(true);
    // reachable from the tailnet — the phone's preset and a peer daemon's both
    // hold index.read, and `federate` crosses devices by definition — and NOT
    // a subscription, so SP-1's descriptor rule has nothing to ask of it
    expect(TAILNET_SCOPES).toContain("index.read");
    expect(PEER_FIELDD_SCOPES).toContain("index.read");
    expect(reachableFromTailnet(def!)).toBe(true);
    expect(def?.subscription).toBeUndefined();
  });

  it("takes a session and the device? that holds it", () => {
    expect(IndexOpenTicketParams.parse({ sessionId: "s1", device: "dev-a" })).toEqual({
      sessionId: "s1",
      device: "dev-a",
    });
    expect(IndexOpenTicketParams.safeParse({ sessionId: "" }).success).toBe(false);
    expect(IndexOpenTicketParams.safeParse({ device: "dev-a" }).success).toBe(false);
    expect(IndexOpenTicketParams.safeParse({ sessionId: "s1", device: "" }).success).toBe(false);
  });
});

// MA-1a (`draft/thinking-mini-apps.md` v0.2, RULED 2026-11-05; the build plan's
// §1.3 as the lead ruled it) — the six doors of the apps your agents made,
// declared with no handler (L9). Four reads on `index.search`, two acts on the
// new `apps.use`; every one idempotent, so none is keyed and none journals a
// receipt.
describe("MA-1a — the six made-app doors, declared", () => {
  const row = (method: string) => METHODS.find((m) => m.method === method);
  const appId = "cdc9b5a0f9dddc659b00fa9702977bd55d1ed957ec08b4f0b446e468922d818c";

  it("names exactly six, four reads and two acts", () => {
    const doors = METHODS.filter(
      (m) =>
        m.method.startsWith("index.apps.") ||
        m.method === "index.artifacts" ||
        m.method === "artifact.open" ||
        m.method === "artifact.mark",
    ).map((m) => m.method);
    expect(doors.sort()).toEqual([
      "artifact.mark",
      "artifact.open",
      "index.apps.catalog.subscribe",
      "index.apps.list",
      "index.apps.subscribe",
      "index.artifacts",
    ]);
    for (const m of doors) {
      expect(KEYED_FORWARD_METHODS.has(m), m).toBe(false);
      expect(reachableFromTailnet(row(m)!), m).toBe(true);
      expect(row(m)?.guestOk, m).toBeUndefined();
    }
  });

  it("index.apps.list pages the fold — index.search, federate, a read", () => {
    expect(row("index.apps.list")).toEqual({
      surface: "product",
      method: "index.apps.list",
      scope: "index.search",
      idempotent: true,
      locality: "federate",
    });
    expect(IndexAppsParams.parse({})).toEqual({});
    expect(IndexAppsParams.safeParse({ scope: "mesh", limit: 500 }).success).toBe(true);
    // A6: a stack's sessions, at least one and at most INDEX_APPS_SESSION_IDS_MAX
    expect(IndexAppsParams.safeParse({ sessionIds: ["ses-1", "ses-root"] }).success).toBe(true);
    expect(IndexAppsParams.safeParse({ sessionIds: [] }).success).toBe(false);
    expect(
      IndexAppsParams.safeParse({
        sessionIds: Array.from({ length: INDEX_APPS_SESSION_IDS_MAX + 1 }, (_, i) => `ses-${i}`),
      }).success,
    ).toBe(false);
    expect(IndexAppsParams.safeParse({ limit: 501 }).success).toBe(false);
  });

  it("index.apps.subscribe is the shelf's pings, at the History page's floor", () => {
    expect(row("index.apps.subscribe")).toEqual({
      surface: "product",
      method: "index.apps.subscribe",
      scope: "index.search",
      idempotent: true,
      locality: "stream",
      subscription: { shape: "rows", cadenceFloorMs: INDEX_MESH.CHANGES_MIN_INTERVAL_MS },
    });
  });

  it("index.apps.catalog.subscribe is the apps table's own peer door, naming no table (L1)", () => {
    expect(row("index.apps.catalog.subscribe")).toEqual({
      surface: "product",
      method: "index.apps.catalog.subscribe",
      scope: "index.search",
      idempotent: true,
      locality: "stream",
      subscription: { shape: "rows", cadenceFloorMs: ROWS.MIN_INTERVAL_MS },
    });
    // the history catalog's door and its two tables do not move
    expect(INDEX_CATALOG_TABLES).toEqual(["projects", "sessions", "threads"]);
    expect(INDEX_REPLICATED_TABLES).toEqual(["projects", "sessions"]);
    expect(IndexCatalogSubscribeParams.safeParse({ table: "apps" }).success).toBe(false);
    expect(IndexAppsCatalogSubscribeParams.safeParse({ minIntervalMs: 1000 }).success).toBe(true);
  });

  it("index.artifacts reads one desktop's library — federate, routed by device", () => {
    expect(row("index.artifacts")).toEqual({
      surface: "product",
      method: "index.artifacts",
      scope: "index.search",
      idempotent: true,
      locality: "federate",
    });
    expect(IndexArtifactsParams.parse({ device: "dev-a", appId })).toEqual({
      device: "dev-a",
      appId,
    });
    expect(IndexArtifactsParams.safeParse({ device: "" }).success).toBe(false);
    // rosetta's own page bound
    expect(IndexArtifactsParams.safeParse({ limit: 100 }).success).toBe(true);
    expect(IndexArtifactsParams.safeParse({ limit: 101 }).success).toBe(false);
  });

  it("artifact.open is apps.use, federate and declarative (compose.sparks.open's precedent)", () => {
    expect(row("artifact.open")).toEqual({
      surface: "product",
      method: "artifact.open",
      scope: "apps.use",
      idempotent: true,
      locality: "federate",
    });
    expect(ArtifactOpenParams.parse({ appId, device: "dev-a" })).toEqual({
      appId,
      device: "dev-a",
    });
    expect(ArtifactOpenParams.safeParse({ appId, device: "" }).success).toBe(false);
  });

  it("artifact.reveal is apps.use and LOCAL: a window's ask of its own desktop, by a catalog key alone", () => {
    expect(row("artifact.reveal")).toEqual({
      surface: "product",
      method: "artifact.reveal",
      scope: "apps.use",
      idempotent: false,
      locality: "local",
    });
    const artifactKey = "dev-a:01J3QH5XX6M8QPK7R2B4F9C1TZ";
    expect(ArtifactRevealParams.parse({ artifactKey })).toEqual({ artifactKey });
    expect(ArtifactRevealParams.safeParse({}).success).toBe(false);
    expect(ArtifactRevealParams.safeParse({ artifactKey: "" }).success).toBe(false);
    expect(ArtifactRevealParams.safeParse({ artifactKey: "x".repeat(300) }).success).toBe(false);
  });

  it("artifact.mark is apps.use and LOCAL: the home answers it, the D36 wall refuses a peer", () => {
    expect(row("artifact.mark")).toEqual({
      surface: "product",
      method: "artifact.mark",
      scope: "apps.use",
      idempotent: true,
      locality: "local",
    });
    // no `device`: a local method is refused its routing before the forwarder
    const mark = { foldKey: "native:claude-code:review", kept: true };
    expect(ArtifactMarkParams.safeParse(mark).success).toBe(true);
  });

  it("apps.use is the window's and the phone's: in the tailnet preset, the peer's by derivation, never plugin-eligible", () => {
    expect(SCOPES).toContain("apps.use");
    expect(TAILNET_SCOPES).toContain("apps.use");
    expect(PEER_FIELDD_SCOPES).toContain("apps.use");
    expect([...PEER_FIELDD_SCOPES]).toEqual([...new Set([...TAILNET_SCOPES, "index.search"])]);
    expect(PLUGIN_CAPABILITY_ELIGIBILITY).not.toHaveProperty(["apps.use"]);
    for (const source of ["bundled", "dev-linked", "registry", "sideload"] as const) {
      const grants = computeEffectiveGrants({
        requested: ["apps.use"],
        hasRenderer: true,
        hasService: true,
        source,
      });
      expect(grants.granted, source).toEqual([]);
      expect(grants.denied, source).toEqual([{ capability: "apps.use", reason: "entry-kind" }]);
    }
    // the made apps' two acts and the Live apps' open are the scope's doors; since PB-1 and PB-2 (2026-12-03) a
    // published app's versions list and Share, the person's press on the Mac or the phone (PB-D8 (a)); and since
    // AP-2 (2026-12-04) the deal of an app's or a page's icon
    const acts = METHODS.filter((m) => m.scope === "apps.use").map((m) => m.method);
    expect(acts.sort()).toEqual([
      "artifact.icon.deal",
      "artifact.mark",
      "artifact.open",
      "artifact.reveal",
      "artifact.share.close",
      "artifact.share.open",
      "artifact.share.state",
      "artifact.share.subscribe",
      "artifact.versions",
    ]);
  });

  it("leaves the live artifacts' doors as they were: local mutations, sync reads", () => {
    const isLive = (m: (typeof METHODS)[number]) =>
      m.method.startsWith("artifact.") && m.scope !== "apps.use";
    const live = Object.fromEntries(
      METHODS.filter(isLive).map((m) => [m.method, [m.scope, m.locality]]),
    );
    expect(live).toEqual({
      "artifact.publish": ["artifact.publish", "local"],
      "artifact.update": ["artifact.publish", "local"],
      "artifact.unpublish": ["artifact.publish", "local"],
      "artifact.refreshPreview": ["artifact.publish", "local"],
      "artifact.list": ["workspace.read", "sync"],
      "artifact.subscribe": ["workspace.read", "sync"],
      // PB-1 (2026-12-03): which version a published app serves is a local mutation on the same scope
      "artifact.version.show": ["artifact.publish", "local"],
      "artifact.version.drop": ["artifact.publish", "local"],
      // 2026-12-19: Settings → Storage's act on one app's old versions, a desktop caller's alone
      "artifact.version.dropOlder": ["settings.manage", "local"],
    });
    expect(TAILNET_SCOPES).not.toContain("artifact.publish");
  });
});

// IOS-8f (AP-D3's end state) — who this desktop's person is, read by the phone beside the roster.
describe("IOS-8f — user.me, the desktop's own person", () => {
  it("is local and idempotent on workspace.read, the roster's scope: the phone reads it, a peer daemon never", () => {
    const def = METHODS.find((m) => m.method === "user.me");
    expect(def).toEqual({
      surface: "product",
      method: "user.me",
      scope: "workspace.read",
      idempotent: true,
      locality: "local",
    });
    expect(def?.subscription).toBeUndefined();
    expect(def?.guestOk).toBeUndefined();
    expect(def !== undefined && reachableFromTailnet(def)).toBe(true);
    expect(TAILNET_SCOPES).toContain("workspace.read");
  });

  it("names its honest UNAVAILABLE: a daemon with no user id has no person to answer", () => {
    expect(USER_ME).toEqual({ SERVICE: "user", STATE_NO_USER: "no-user" });
  });
});

// UM-D8 (A; the Profile Meters page, round 4, ruled 2026-11-06) — the phone may
// read usage: the batch its home desktop holds, with no poll of its own.
// `agent.usage` joins the tailnet preset as SP-D13 admitted `index.search`; the
// rule that a phone spends no reading is fieldd's, at the door (daemon.ts; the
// fieldd half: `test/agent-usage-tailnet.test.ts`).
describe("UM-D8 — the phone may read usage", () => {
  it("agent.usage joins the phone's preset after index.search, the peer's by derivation; a guest holds nothing, a plugin never", () => {
    expect(SCOPES).toContain("agent.usage");
    expect(TAILNET_SCOPES[TAILNET_SCOPES.indexOf("index.search") + 1]).toBe("agent.usage");
    expect(PEER_FIELDD_SCOPES).toContain("agent.usage");
    // derived, never a copy: the two presets stay equal, scope for scope
    expect([...PEER_FIELDD_SCOPES]).toEqual([...new Set([...TAILNET_SCOPES, "index.search"])]);
    expect(TAILNET_GUEST_SCOPES).toEqual([]);
    // a reading is the account's billing state and a credentialed call (AR-5b)
    expect(PLUGIN_CAPABILITY_ELIGIBILITY).not.toHaveProperty(["agent.usage"]);
    for (const source of ["bundled", "dev-linked", "registry", "sideload"] as const) {
      const grants = computeEffectiveGrants({
        requested: ["agent.usage"],
        hasRenderer: true,
        hasService: true,
        source,
      });
      expect(grants.granted, source).toEqual([]);
      expect(grants.denied, source).toEqual([{ capability: "agent.usage", reason: "entry-kind" }]);
    }
  });

  it("both usage doors leave the device as reads and reach the phone from its own preset; the subscription declares whole batches at the stream floor", () => {
    const doors = METHODS.filter((m) => m.scope === "agent.usage");
    expect(doors.map((m) => m.method)).toEqual(["agents.usage", "agents.usage.subscribe"]);
    for (const m of doors) {
      // the quota is still READ on its own desktop, for its own windows and
      // phone; DV-2 (2026-12-01) lets a peer ask for what it holds (`device`),
      // where until then a peer daemon met the D36 wall
      expect(m.locality, m.method).toBe(m.subscription === undefined ? "federate" : "stream");
      expect(reachableFromTailnet(m), m.method).toBe(true);
      expect(m.guestOk ?? false, m.method).toBe(false);
    }
    expect(doors[1]?.subscription).toEqual({
      shape: "stream",
      cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS,
    });
  });
});

describe("item 172 — fieldd's signed stores when the disk does not answer (RECORD_STORES)", () => {
  it("names its tries and its honest UNAVAILABLE, one state for every store", () => {
    expect(RECORD_STORES).toEqual({
      READ_TRIES: 3,
      SERVICE_AGENTS: "agents",
      SERVICE_COMPOSE: "compose",
      SERVICE_NEEDS: "needs",
      SERVICE_OBJECTS: "objects",
      SERVICE_FLOWS: "flows",
      STATE_UNREADABLE: "records-unreadable",
    });
  });

  it("its four refusals parse as ErrorData, each an UNAVAILABLE with the row's service and state", () => {
    const refusals = [
      ["error-data.compose-records-unreadable.json", RECORD_STORES.SERVICE_COMPOSE, true],
      ["error-data.compose-inputs-unreadable.json", RECORD_STORES.SERVICE_COMPOSE, false],
      ["error-data.needs-records-unreadable.json", RECORD_STORES.SERVICE_NEEDS, false],
      // CP-4a1 — the flow records, item 172's fifth store: read at each ask, so retryable
      ["error-data.flows-records-unreadable.json", RECORD_STORES.SERVICE_FLOWS, true],
    ] as const;
    for (const [file, service, retryable] of refusals) {
      const data = ErrorData.parse(
        JSON.parse(
          readFileSync(
            join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", file),
            "utf8",
          ),
        ),
      );
      expect(data.kind, file).toBe("UNAVAILABLE");
      expect(data.retryable, file).toBe(retryable);
      expect(UnavailableDetails.parse(data.details), file).toMatchObject({
        service,
        state: RECORD_STORES.STATE_UNREADABLE,
      });
    }
  });
});

describe("item 177 — the sessions' records, one of fieldd's signed stores (RECORD_STORES.SERVICE_AGENTS)", () => {
  it("its refusal parses as ErrorData: UNAVAILABLE {service: agents, state: records-unreadable}, retryable", () => {
    const file = "error-data.agents-records-unreadable.json";
    const data = ErrorData.parse(
      JSON.parse(
        readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", file), "utf8"),
      ),
    );
    expect(data.kind).toBe("UNAVAILABLE");
    // read at each ask, as the sparks are: the person can ask again once the disk answers
    expect(data.retryable).toBe(true);
    expect(UnavailableDetails.parse(data.details)).toMatchObject({
      service: RECORD_STORES.SERVICE_AGENTS,
      state: RECORD_STORES.STATE_UNREADABLE,
    });
  });
});

// Item 406 (track WI's Desktop slice; VF-PM's rulings 2026-11-14 04:49Z) — Remove for a phone,
// declared beside the rename it copies. A phone must never reach it: the act refuses the phone
// account-wide with no lift, so its scope stays out of every grant a tailnet caller is minted.
describe("406 — device.remove, declared beside device.rename", () => {
  const row = (method: string) => METHODS.find((m) => m.method === method);

  it("is device.rename's row in all but its name: product, settings.manage, declarative, local", () => {
    expect(row("device.remove")).toEqual({
      surface: "product",
      method: "device.remove",
      scope: "settings.manage",
      idempotent: true,
      locality: "local",
    });
    expect({ ...row("device.remove"), method: "device.rename" }).toEqual(row("device.rename"));
  });

  it("no phone, guest or peer daemon reaches it: settings.manage is in no tailnet grant, and no plugin's", () => {
    for (const preset of [TAILNET_SCOPES, TAILNET_GUEST_SCOPES, PEER_FIELDD_SCOPES])
      expect(preset).not.toContain("settings.manage");
    const def = row("device.remove");
    expect(def).toBeDefined();
    expect(def !== undefined && reachableFromTailnet(def)).toBe(false);
    expect(def?.guestOk).toBeUndefined();
    expect(PLUGIN_CAPABILITY_ELIGIBILITY).not.toHaveProperty(["settings.manage"]);
  });
});
