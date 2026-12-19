import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AgentHolding,
  AgentKind,
  AgentPersona,
  AgentPlan,
  AgentPlanTier,
  AgentProfileSet,
  AgentSignIn,
  AgentsProfileSetsListResult,
  AgentsProfilesVerifyResult,
  AgentsReleasesParams,
  AgentsReleasesResult,
  AgentsSetActiveResult,
  INDEX_PHASES,
  INDEX_SEARCH_BUILD_STAGES,
  INDEX_SESSION_SOURCES_MAX,
  IndexDiscoveriesResult,
  IndexDiscovery,
  IndexEnrollmentRecord,
  IndexPhase,
  IndexProjectBackfill,
  IndexProjectsParams,
  IndexProjectsResponse,
  IndexRecentParams,
  IndexRecentResult,
  IndexRecentSession,
  IndexRollCallCounts,
  IndexSearchBuildProgress,
  IndexSearchParams,
  IndexSession,
  IndexSessionResult,
  IndexSessionRow,
  IndexSessionSourcesResponse,
  IndexSessionsParams,
  IndexSessionsResponse,
  IndexStatus,
  NATIVE_PROFILE_SET_ID,
  PLAN_TIER_LABEL,
  PLAN_TIER_LABEL_MAX,
  personaSetsOf,
  profileSetOfRun,
} from "../src/agent-index";
import { METHODS, reachableFromTailnet } from "../src/methods";
import { PLUGIN_CAPABILITY_ELIGIBILITY } from "../src/plugins";
import {
  INDEX_TAILNET_LIMITS,
  LAYOUT,
  LAYOUT_ROOT_LEVEL,
  PEER_FIELDD_SCOPES,
  SCOPES,
  TAILNET_GUEST_SCOPES,
  TAILNET_SCOPES,
} from "../src/registries";

// AR-1 — the agent-index and agent-runtime doors (thinking-ar-data-topology.md
// §7, AR-D15…D22). The registry rows are pinned the way plugins.update's are:
// widening is a deliberate edit against this file, never drift.

describe("index.* and agents.* registry rows (AR-1)", () => {
  const rows = (prefix: string) =>
    METHODS.filter((m) => m.method.startsWith(prefix)).map((m) => ({
      method: m.method,
      scope: m.scope,
      idempotent: m.idempotent,
      locality: m.locality,
    }));

  it("index.*: census reads on index.read, content reads on index.search, mutations on the local-only index.manage", () => {
    // DS-2 (2026-09-30, DS-D1 — thinking-desktop-sync-plane.md §6.1): the five
    // READS federate (each device's index is asked where it lives, DS-D8); the
    // two consent ACTS stay local — consent is the person's act at this device.
    // Scopes are unchanged by the reclassification.
    expect(rows("index.")).toEqual([
      // landing 2026-10-01 — DS-2 had made every index read `federate`; DS-6's
      // doors are the index rows that leave the device, so the census, the
      // status and the launcher's list (`index.recent`) stay `local`
      { method: "index.discoveries", scope: "index.read", idempotent: true, locality: "local" },
      { method: "index.status", scope: "index.read", idempotent: true, locality: "local" },
      // AO-4b — the same status pushed (the desk's History cell, Setting up)
      {
        method: "index.status.subscribe",
        scope: "index.read",
        idempotent: true,
        locality: "local",
      },
      // AR-5e — the find sheet's doors, reads like the two above
      // AR-5b: the sheet's CONTENT reads ride their own scope — a plugin holding
      // index.read for the roll call must not gain transcript search on an upgrade
      // DS-6 (DS-D8 RULED, search by asking) — the two content reads FEDERATE:
      // a self peer's daemon is served them (the D36 wall refuses every local
      // method to a peer), each still defaulting to this desktop's index
      { method: "index.sessions", scope: "index.search", idempotent: true, locality: "federate" },
      { method: "index.search", scope: "index.search", idempotent: true, locality: "federate" },
      // DS-6 — the history catalog across desktops: the project page, the peer
      // replication stream (rows), the invalidation pings — the same content,
      // so the same consent
      { method: "index.projects", scope: "index.search", idempotent: true, locality: "federate" },
      {
        method: "index.catalog.subscribe",
        scope: "index.search",
        idempotent: true,
        locality: "stream",
      },
      {
        method: "index.changes.subscribe",
        scope: "index.search",
        idempotent: true,
        locality: "stream",
      },
      // AR-8 (build-hf.md L1) — the delegated threads: the same content, so the
      // same consent; this desktop's own and a window's door alone, so `local`
      { method: "index.threads", scope: "index.search", idempotent: true, locality: "local" },
      // QL — the launcher's list is the same content, so the same consent
      { method: "index.recent", scope: "index.search", idempotent: true, locality: "local" },
      // AR-8b — the History room's reads: a session's header, a project's
      // panels, one day's hours — content, so index.search; asked where the
      // index lives, so federate (the phone and a peer read them later, SP-6)
      { method: "index.session", scope: "index.search", idempotent: true, locality: "federate" },
      { method: "index.project", scope: "index.search", idempotent: true, locality: "federate" },
      {
        method: "index.projectDay",
        scope: "index.search",
        idempotent: true,
        locality: "federate",
      },
      // TL (docket v9, T4/T5) — the record's sessions and turns in a window:
      // content, so index.search; per desktop, so federate
      {
        method: "index.activity",
        scope: "index.search",
        idempotent: true,
        locality: "federate",
      },
      { method: "index.enroll", scope: "index.manage", idempotent: true, locality: "local" },
      { method: "index.retire", scope: "index.manage", idempotent: true, locality: "local" },
      { method: "index.clear", scope: "index.manage", idempotent: false, locality: "local" },
      // HR-V3, HR-V4 (S16) — History's bulks: the read and the clear of one bulk, on the consent
      // acts' scope and this desktop's own; the clear deletes, so it is not idempotent
      { method: "index.bulks", scope: "index.manage", idempotent: true, locality: "local" },
      { method: "index.bulks.clear", scope: "index.manage", idempotent: false, locality: "local" },
      // SP-3 — the direct plane's door, declared (it answers
      // `direct-plane-unbuilt` until DS-7): a MINT at the owner, so not
      // idempotent, and it leaves the device by definition — a transcript is
      // read at the OWNER's rosettad. index.read: H-D1's scope for history reads
      {
        method: "index.openTicket",
        scope: "index.read",
        idempotent: false,
        locality: "federate",
      },
      // MA-1a — the made apps: the fold, the shelf's pings, the apps table's peer door, one
      // library's page — the history's content, so index.search
      { method: "index.apps.list", scope: "index.search", idempotent: true, locality: "federate" },
      {
        method: "index.apps.subscribe",
        scope: "index.search",
        idempotent: true,
        locality: "stream",
      },
      {
        method: "index.apps.catalog.subscribe",
        scope: "index.search",
        idempotent: true,
        locality: "stream",
      },
      { method: "index.artifacts", scope: "index.search", idempotent: true, locality: "federate" },
      // SP-6 — one session's transcript over the door until the ticket: the
      // page door is `local` (the connected desktop's own history — the phone
      // dials each desktop, SP-D2 (a)), the tail a rows stream; both read the
      // history's content, so index.search
      { method: "index.timeline", scope: "index.search", idempotent: true, locality: "local" },
      {
        method: "index.session.subscribe",
        scope: "index.search",
        idempotent: true,
        locality: "stream",
      },
    ]);
  });

  it("agents.*: distribution on the local-only agents.manage, personas on agent.spawn", () => {
    expect(rows("agents.")).toEqual([
      { method: "agents.installs", scope: "agents.manage", idempotent: true, locality: "local" },
      { method: "agents.releases", scope: "agents.manage", idempotent: true, locality: "local" },
      { method: "agents.update", scope: "agents.manage", idempotent: false, locality: "local" },
      { method: "agents.setActive", scope: "agents.manage", idempotent: true, locality: "local" },
      // The Agents settings section — reads on the same local-only scope: an
      // update's own output while it runs, and Show in Finder for an install
      {
        method: "agents.operations.subscribe",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      { method: "agents.reveal", scope: "agents.manage", idempotent: true, locality: "local" },
      { method: "agents.update.stop", scope: "agents.manage", idempotent: true, locality: "local" },
      { method: "agents.profiles.list", scope: "agent.spawn", idempotent: true, locality: "local" },
      {
        method: "agents.profiles.create",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      {
        method: "agents.profiles.delete",
        scope: "agent.spawn",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.profiles.verify",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      // AR-3 — the persona login pane
      {
        method: "agents.profiles.login",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      // AR-S2 — Agent Profiles (puppeteer's profile sets), on the persona
      // rows' own scope: a profile is what one spawns in
      // DV-2 (2026-12-01): the list and its subscription leave the device as
      // reads — a desktop asks a peer for its profiles (`device`)
      {
        method: "agents.profileSets.list",
        scope: "agent.spawn",
        idempotent: true,
        locality: "federate",
      },
      {
        method: "agents.profileSets.subscribe",
        scope: "agent.spawn",
        idempotent: true,
        locality: "stream",
      },
      {
        method: "agents.profileSets.create",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      {
        method: "agents.profileSets.update",
        scope: "agent.spawn",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.profileSets.delete",
        scope: "agent.spawn",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.profileSets.discard",
        scope: "agent.spawn",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.profileSets.reveal",
        scope: "agent.spawn",
        idempotent: true,
        locality: "local",
      },
      // AR-S4b — Extensions: a read of the agents' own configuration on this
      // machine (servers, folders; reading Codex starts its app-server), so the
      // distribution reads' native.admin posture
      {
        method: "agents.extensions.list",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.extensions.subscribe",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      // AR-S4c — an act through the agent's own command: a mutation, audited
      {
        method: "agents.extensions.act",
        scope: "agents.manage",
        idempotent: false,
        locality: "local",
      },
      // AR-S4c — a server's sign-in opens a pane, as a persona's login does
      {
        method: "agents.extensions.signIn",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      // AR-S4d — a server kept once: the add keeps a value in the keychain and
      // runs agents' commands (a mutation, audited); its plan only reads
      {
        method: "agents.extensions.add",
        scope: "agents.manage",
        idempotent: false,
        locality: "local",
      },
      {
        method: "agents.extensions.plan",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      // AR-S4d2 — a skill kept once: Add skill copies a folder and places links
      // (a mutation, audited); its plan only reads the folder
      {
        method: "agents.extensions.addSkill",
        scope: "agents.manage",
        idempotent: false,
        locality: "local",
      },
      {
        method: "agents.extensions.planSkill",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      // AR-S4e2 — browse and install: the catalog and a source's plan only read;
      // Check for updates runs the agents' own fetches (a mutation, audited); an
      // act a person answers in a pane takes agent.spawn, as a sign-in does
      {
        method: "agents.extensions.catalog",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.extensions.check",
        scope: "agents.manage",
        idempotent: false,
        locality: "local",
      },
      {
        method: "agents.extensions.planSource",
        scope: "agents.manage",
        idempotent: true,
        locality: "local",
      },
      {
        method: "agents.extensions.terminal",
        scope: "agent.spawn",
        idempotent: false,
        locality: "local",
      },
      // AR-5d — account usage: a READ of the agent plane, so it rides
      // AR-5b: the account's billing state, a credentialed call per reading —
      // its own scope, not the fold's
      // DV-2 (2026-12-01): and leave the device as reads, as the profiles do
      { method: "agents.usage", scope: "agent.usage", idempotent: true, locality: "federate" },
      {
        method: "agents.usage.subscribe",
        scope: "agent.usage",
        idempotent: true,
        locality: "stream",
      },
    ]);
  });

  it("none of the rows admits a guest; only the history reads leave the device; only the feeds subscribe", () => {
    // DS-6 — the history doors are the family's ONLY rows that leave the
    // device: consent (enroll/retire), the census and every agents.* row stay
    // the person's act at this desktop
    const meshReads = new Set([
      "index.sessions",
      "index.search",
      "index.projects",
      "index.catalog.subscribe",
      "index.changes.subscribe",
      // SP-3 — the direct plane's door: the transcript is the owner's to open
      "index.openTicket",
      // AR-8b — the History room's reads, asked where the index lives
      "index.session",
      "index.project",
      "index.projectDay",
      // TL — the timeline's past, asked of the desktop that recorded it
      "index.activity",
      // MA-1a — the made apps leave the device as the history does: the fold
      // and one library's page federate, the pings and the peer door stream
      "index.apps.list",
      "index.apps.subscribe",
      "index.apps.catalog.subscribe",
      "index.artifacts",
      // SP-6 — the tail is a stream; the page door `index.timeline` is NOT
      // here: it stays `local` like `index.recent` (the phone dials each
      // desktop; DS-7 may federate it with the ticket)
      "index.session.subscribe",
      // DV-2 (2026-12-01; the page Where Agents Live) — a desktop's profiles and
      // its meters, read by its peers for the Devices map and Godview's column;
      // every agents.* act stays the person's at its own desktop
      "agents.profileSets.list",
      "agents.profileSets.subscribe",
      "agents.usage",
      "agents.usage.subscribe",
    ]);
    for (const m of METHODS.filter(
      (m) => m.method.startsWith("index.") || m.method.startsWith("agents."),
    )) {
      expect(m.locality, m.method).toBe(
        !meshReads.has(m.method)
          ? "local"
          : m.method.endsWith(".subscribe")
            ? "stream"
            : "federate",
      );
      expect(m.guestOk ?? false, m.method).toBe(false);
      // AR-5d widened this family by exactly one subscription (the usage
      // column's feed), the Agents settings section by one more (an update's
      // output while it runs), Agent Profiles by a third (the profiles and
      // their sign-ins), Extensions by a fourth (a profile's lens, again when
      // a read finishes); every other row stays a one-shot call.
      // (SP-1: a descriptor is a subscription too; registry.test.ts pins it)
      expect(m.subscription !== undefined, m.method).toBe(
        m.method === "agents.usage.subscribe" ||
          m.method === "agents.operations.subscribe" ||
          m.method === "agents.profileSets.subscribe" ||
          m.method === "agents.extensions.subscribe" ||
          // DS-6 — the catalog's rows and the History page's pings
          m.method === "index.catalog.subscribe" ||
          m.method === "index.changes.subscribe" ||
          // MA-1a — the shelf's pings and the apps table's peer door
          m.method === "index.apps.subscribe" ||
          m.method === "index.apps.catalog.subscribe" ||
          // SP-6 — one session's live tail over the door
          m.method === "index.session.subscribe" ||
          // AO-4b — the first reading, pushed whole
          m.method === "index.status.subscribe",
      );
    }
  });

  it("a self peer DAEMON may search, and since SP-D13 the phone may too (DS-D8; SP-D13 (a), 2026-10-03)", () => {
    expect(PEER_FIELDD_SCOPES).toContain("index.search");
    // SP-D13 RULED (a), James, 2026-10-03: a self phone may search and list
    // its own history — bounded for a tailnet caller (INDEX_TAILNET_LIMITS,
    // applied at fieldd's doors), so the content scope joins its preset
    expect(TAILNET_SCOPES).toContain("index.search");
    // derived, never a copy: the peer preset is still the tailnet preset plus
    // `index.search` — which since SP-D13 adds nothing, so the two are equal,
    // scope for scope and in the preset's order, with no scope twice
    expect([...PEER_FIELDD_SCOPES]).toEqual([...new Set([...TAILNET_SCOPES, "index.search"])]);
    expect([...PEER_FIELDD_SCOPES]).toEqual([...TAILNET_SCOPES]);
    expect(new Set(PEER_FIELDD_SCOPES).size).toBe(PEER_FIELDD_SCOPES.length);
    expect(PEER_FIELDD_SCOPES).not.toContain("index.manage");
  });

  it("the two new scopes exist, never enter the tailnet preset, and are never plugin-eligible", () => {
    for (const scope of ["index.manage", "agents.manage"] as const) {
      expect(SCOPES).toContain(scope);
      expect(TAILNET_SCOPES).not.toContain(scope);
      expect(PLUGIN_CAPABILITY_ELIGIBILITY[scope]).toBeUndefined();
    }
  });
});

// SP-D13 (a), James, 2026-10-03 — the phone may search and list its own
// history. `index.search` joins the tailnet preset, and a tailnet caller's
// answers are bounded by ONE registry number, clamped at fieldd's doors (the
// fieldd half: `test/index-tailnet-bound.test.ts`).
describe("SP-D13 — the phone's own history, bounded", () => {
  it("every door on index.search is reachable from the phone's OWN preset, and each subscription among them declares its frames", () => {
    const doors = METHODS.filter((m) => m.surface === "product" && m.scope === "index.search");
    expect(doors.map((m) => m.method).sort()).toEqual([
      // TL — the lanes' past (the backend's) and the record's turns under it
      "agent.recordedLanes",
      "index.activity",
      // MA-1a — the made apps: the peer door (refused the phone by its handler,
      // as the catalog door is), the fold, the shelf's pings, one library's page
      "index.apps.catalog.subscribe",
      "index.apps.list",
      "index.apps.subscribe",
      "index.artifacts",
      "index.catalog.subscribe",
      "index.changes.subscribe",
      // AR-8b — the History room's three reads
      "index.project",
      "index.projectDay",
      "index.projects",
      "index.recent",
      "index.search",
      "index.session",
      // SP-6 — the live tail and the page door
      "index.session.subscribe",
      "index.sessions",
      // AR-8 (L1) — reachable by its scope like the catalog door above, and
      // like it refused the phone by its handler: the threads are a window's
      "index.threads",
      "index.timeline",
    ]);
    for (const m of doors) {
      // the phone's preset, not the peer daemon's: before SP-D13 these were
      // reachable from the tailnet only through PEER_FIELDD_SCOPES
      expect(TAILNET_SCOPES, m.method).toContain("index.search");
      expect(reachableFromTailnet(m), m.method).toBe(true);
      // SP-1's lint, read for this family: a bare `true` never reaches a phone
      if (m.subscription !== undefined) expect(m.subscription, m.method).not.toBe(true);
      // a guest still holds nothing and calls none of them
      expect(m.guestOk ?? false, m.method).toBe(false);
    }
    expect(TAILNET_GUEST_SCOPES).toEqual([]);
  });

  it("the bound is one registry number, a limit every bounded door's own schema admits — and below what each admits", () => {
    expect(INDEX_TAILNET_LIMITS).toEqual({ MAX_ROWS: 100 });
    const max = INDEX_TAILNET_LIMITS.MAX_ROWS;
    expect(Number.isSafeInteger(max) && max >= 1).toBe(true);
    // the clamped ask is one the door already accepts, so fieldd hands its
    // service a limit the contract admits — and each schema admits MORE, which
    // is why the bound is a door's clamp and not a schema's ceiling (a
    // window keeps every one of these limits)
    const asks: Array<[string, (limit: number) => boolean]> = [
      ["index.search", (limit) => IndexSearchParams.safeParse({ q: "x", limit }).success],
      ["index.sessions", (limit) => IndexSessionsParams.safeParse({ limit }).success],
      ["index.projects", (limit) => IndexProjectsParams.safeParse({ limit }).success],
      ["index.recent", (limit) => IndexRecentParams.safeParse({ scope: "all", limit }).success],
    ];
    for (const [door, admits] of asks) {
      expect(admits(max), door).toBe(true);
      expect(admits(max + 1), door).toBe(true);
    }
  });
});

describe("LAYOUT — the topology's segments (AR-D15…D18)", () => {
  it("the user-scope additions hang off their owners", () => {
    expect(LAYOUT.INDEX_ENROLLMENT_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_DIR]);
    expect(LAYOUT.INDEX_ENROLLMENT_FILE.at(-1)).toBe("enrollment.json");
    // AR-8b — the daemon's per-start credentials, in their own directory under
    // the index's (0700 there, 0600 each; removed once the daemon is ready)
    expect(LAYOUT.INDEX_AUTH_DIR.slice(0, -1)).toEqual([...LAYOUT.INDEX_DIR]);
    expect(LAYOUT.INDEX_TOKEN_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_AUTH_DIR]);
    expect(LAYOUT.INDEX_GRANT_KEY_FILE.slice(0, -1)).toEqual([...LAYOUT.INDEX_AUTH_DIR]);
    expect(LAYOUT.INDEX_TOKEN_FILE.at(-1)).not.toBe(LAYOUT.INDEX_GRANT_KEY_FILE.at(-1));
    expect(LAYOUT.AGENT_PROFILES_FILE.slice(0, -1)).toEqual([...LAYOUT.AGENTS_DIR]);
    expect(LAYOUT.AGENT_ROOTS_DIR.slice(0, -1)).toEqual([...LAYOUT.AGENTS_DIR]);
    // AR-S2 — each Agent Profile's folder, beside the registry that names it
    expect(LAYOUT.AGENT_PROFILE_SETS_DIR.slice(0, -1)).toEqual([...LAYOUT.AGENTS_DIR]);
    expect(LAYOUT.AGENT_PROFILE_SETS_DIR.at(-1)).toBe("profiles");
  });

  it("the machine scope is exactly distribution, and it never re-roots", () => {
    expect(LAYOUT.MACHINE_AGENTS_DIR.slice(0, -1)).toEqual([...LAYOUT.MACHINE_DIR]);
    expect(LAYOUT.MACHINE_DISTRIBUTION_FILE.slice(0, -1)).toEqual([...LAYOUT.MACHINE_AGENTS_DIR]);
    expect(LAYOUT.MACHINE_UPDATES_DIR.slice(0, -1)).toEqual([...LAYOUT.MACHINE_AGENTS_DIR]);
    const machine = Object.entries(LAYOUT)
      .filter(([, segs]) => segs[0] === LAYOUT.MACHINE_DIR[0])
      .map(([name]) => name);
    expect(machine.sort()).toEqual(
      [
        "MACHINE_DIR",
        "MACHINE_AGENTS_DIR",
        "MACHINE_DISTRIBUTION_FILE",
        "MACHINE_UPDATES_DIR",
      ].sort(),
    );
    for (const name of machine) expect([...LAYOUT_ROOT_LEVEL] as string[]).toContain(name);
  });

  it("LAYOUT_ROOT_LEVEL is the whole never-re-root set: UA-1's four, the machine set and the shell's custody key, and nothing under a user shares a first segment with it", () => {
    expect([...LAYOUT_ROOT_LEVEL].sort()).toEqual(
      [
        "USERS_DIR",
        "USERS_FILE",
        "USERS_LOCK",
        "LAYOUT_STAMP",
        "MACHINE_DIR",
        "MACHINE_AGENTS_DIR",
        "MACHINE_DISTRIBUTION_FILE",
        "MACHINE_UPDATES_DIR",
        // OB custody (C1) — the shell's wrapped root, one for every user of this install
        "CUSTODY_KEY",
      ].sort(),
    );
    const rootFirsts = new Set<string>(LAYOUT_ROOT_LEVEL.map((name) => LAYOUT[name][0] as string));
    for (const [name, segs] of Object.entries(LAYOUT)) {
      if (([...LAYOUT_ROOT_LEVEL] as string[]).includes(name)) continue;
      expect(rootFirsts.has(segs[0] as string), `${name} re-roots but shares ${segs[0]}`).toBe(
        false,
      );
    }
  });
});

describe("the enrollment record — rosettad's --enroll input and VibeField's truth (AR-D17)", () => {
  // The exact JSON rosetta's own real-binary bench writes for the daemon
  // (crates/rosettad/tests/enrolled_serve.rs `write_enrollment`): what the
  // daemon reads, this package must parse.
  const rosettaBench = {
    format: 1,
    enabled_kinds: ["claude-code"],
    runtimes: [
      {
        kind: "claude-code",
        data_root: "/tmp/bench/users/u1/agents/roots/claude-code/9a3d",
        label: "Kim",
      },
    ],
  };

  it("parses rosetta's bench file verbatim and keeps VibeField's keys beside it", () => {
    expect(IndexEnrollmentRecord.parse(rosettaBench)).toEqual(rosettaBench);
    const ours = {
      ...rosettaBench,
      runtimes: [{ ...rosettaBench.runtimes[0], profile_id: "claude:9a3d" }],
      retired: [],
      updated_at: "2026-09-12T17:05:00.000Z",
    };
    expect(IndexEnrollmentRecord.parse(ours)).toEqual(ours);
  });

  it("refuses what the daemon refuses before binding: the wrong format, a `~` or relative root, a bad kind", () => {
    expect(IndexEnrollmentRecord.safeParse({ ...rosettaBench, format: 2 }).success).toBe(false);
    for (const data_root of ["~/.claude", "users/1/agents/roots/claude-code/9a3d", "", "~"]) {
      expect(
        IndexEnrollmentRecord.safeParse({
          ...rosettaBench,
          runtimes: [{ kind: "claude-code", data_root }],
        }).success,
        data_root,
      ).toBe(false);
    }
    expect(
      IndexEnrollmentRecord.safeParse({ ...rosettaBench, enabled_kinds: ["Claude"] }).success,
    ).toBe(false);
    expect(AgentKind.safeParse("kimi-code").success).toBe(true);
    expect(AgentKind.safeParse("claude_code").success).toBe(false);
  });

  it("a Windows drive root is absolute too", () => {
    expect(
      IndexEnrollmentRecord.safeParse({
        ...rosettaBench,
        runtimes: [
          { kind: "codex", data_root: "C:\\VibeField\\users\\1\\agents\\roots\\codex\\1" },
        ],
      }).success,
    ).toBe(true);
  });
});

describe("IndexPhase — the tolerant fold", () => {
  it("names the supervisor's phases and rosetta's IngestPhase, and reads an unheard-of phase as unknown", () => {
    expect(INDEX_PHASES).toContain("awaiting_consent");
    expect(INDEX_PHASES).toContain("failed");
    // DEBTS — the schema upgrade's own phase, never folded to unknown
    expect(IndexPhase.parse("rebuilding")).toBe("rebuilding");
    expect(IndexPhase.parse("hyperspace")).toBe("unknown");
    const status = IndexStatus.parse({
      phase: "hyperspace",
      rosettad: { phase: "ready", detail: null, pid: 1, protocolVersion: 20 },
      enrollment: { enabledKinds: [], runtimes: [], retired: [], updatedAt: null },
      runtimes: [],
    });
    expect(status.phase).toBe("unknown");
  });
});

describe("AO-4 — History's first reading rides index.status", () => {
  const base = {
    phase: "backfilling",
    rosettad: { phase: "ready", detail: null, pid: 1, protocolVersion: 20 },
    enrollment: { enabledKinds: [], runtimes: [], retired: [], updatedAt: null },
    runtimes: [],
  };
  const fold = { sessionsTotal: 3, sessionsDone: 1, bytesTotal: 900, bytesStreamed: 300 };

  it("names the search build's stage, and reads an unheard-of stage as unknown — never as a step it can name", () => {
    expect(INDEX_SEARCH_BUILD_STAGES).toEqual([
      "indexing",
      "optimizing",
      "validating",
      "publishing",
      "unknown",
    ]);
    const stageOf = (stage: unknown) =>
      IndexStatus.parse({
        ...base,
        search: {
          reachable: true,
          capabilities: { sessionScope: true, prefix: true },
          readiness: "building",
          progress: { done: 1, total: 2, stage },
        },
      }).search?.progress?.stage;
    expect(stageOf("optimizing")).toBe("optimizing");
    expect(stageOf("compacting")).toBe("unknown");
    // a build before AO-4 sends none, and none is read into it
    expect(IndexSearchBuildProgress.parse({ done: 1, total: 2 }).stage).toBeUndefined();
  });

  it("carries the daemon's start and the per-project fold: a project's key, or null for the room's unassigned bucket", () => {
    const status = IndexStatus.parse({
      ...base,
      startedAt: 1_793_092_320_000,
      projects: [
        { key: "p1:k7m2q9x4c3v8b6n1z5r0t2w4y6a8", ...fold },
        { key: null, ...fold },
      ],
    });
    expect(status.startedAt).toBe(1_793_092_320_000);
    expect(status.projects?.map((row) => row.key)).toEqual([
      "p1:k7m2q9x4c3v8b6n1z5r0t2w4y6a8",
      null,
    ]);
    // a key is a key: never an empty one standing in for the bucket
    expect(IndexProjectBackfill.safeParse({ key: "", ...fold }).success).toBe(false);
    expect(IndexProjectBackfill.safeParse({ key: null, ...fold, bytesStreamed: -1 }).success).toBe(
      false,
    );
    // an answer from before AO-4 still parses: neither is required
    const before = IndexStatus.parse(base);
    expect(before.startedAt).toBeUndefined();
    expect(before.projects).toBeUndefined();
  });
});

describe("the session rows fieldd READS from rosetta (AR-4)", () => {
  // Hand-written, deliberately fixture-free: the witness for this shape is
  // rosetta's documented wire, and the row below is a FULL one — every column
  // `SessionRow` carries, so the test also pins that a reading narrower than
  // the wire stays a reading and never becomes a refusal. (fieldd's own suite
  // parses the sibling's GENERATED type, where that package is on the graph.)
  const row = {
    id: "s1",
    native_session_id: "nat-1",
    runtime_id: "rt-1",
    project_id: null,
    cwd: null,
    parent_session_id: null,
    delegation: null,
    root_session_id: "s1",
    role: "main",
    title: null,
    summary: null,
    started_at: 1_700_000_000_000,
    updated_at: 1_700_000_100_000,
    activity: { first_at: 1_700_000_000_000, last_at: 1_700_000_100_000 },
    stream_state: "indexed",
  };

  it("parses a full rosetta row, keeps every column fieldd does not read, and carries an unheard-of stream_state", () => {
    const parsed = IndexSessionsResponse.parse({ sessions: [row], cursor: "next-page" });
    expect(parsed).toMatchObject({ cursor: "next-page" });
    expect(parsed.sessions[0]).toMatchObject({ id: "s1", runtime_id: "rt-1", role: "main" });
    expect(parsed.sessions[0]?.activity).toEqual({
      first_at: 1_700_000_000_000,
      last_at: 1_700_000_100_000,
    });
    expect(IndexSessionRow.parse({ ...row, stream_state: "hyperspace" }).stream_state).toBe(
      "hyperspace",
    );
  });

  it("refuses a stamp that is not finite: an infinite last_at would answer every idle question the same way forever", () => {
    const infinite = JSON.parse('{"first_at":1,"last_at":1e999}') as Record<string, number>;
    expect(Number.isFinite(infinite["last_at"])).toBe(false);
    expect(IndexSessionRow.safeParse({ ...row, activity: infinite }).success).toBe(false);
    expect(
      IndexSessionRow.safeParse({ ...row, activity: { first_at: 1, last_at: Number.NaN } }).success,
    ).toBe(false);
  });

  it("no evidence is a null activity, whether the field is null or absent — never a refusal", () => {
    expect(IndexSessionRow.parse({ ...row, activity: null }).activity).toBeNull();
    const { activity, ...withoutActivity } = row;
    expect(activity.last_at).toBe(1_700_000_100_000);
    expect(IndexSessionRow.parse(withoutActivity).activity).toBeNull();
  });

  it("bounds that contradict each other still parse: folding nonsense to 'no evidence' is the READER's job", () => {
    expect(
      IndexSessionRow.parse({ ...row, activity: { first_at: 2, last_at: 1 } }).activity,
    ).toEqual({ first_at: 2, last_at: 1 });
  });

  it("refuses a row missing a column fieldd joins on, and an envelope that is not one", () => {
    const { root_session_id, ...missingRoot } = row;
    expect(root_session_id).toBe("s1");
    expect(IndexSessionRow.safeParse(missingRoot).success).toBe(false);
    expect(IndexSessionRow.safeParse({ ...row, id: "" }).success).toBe(false);
    expect(IndexSessionsResponse.safeParse({}).success).toBe(false);
    expect(IndexSessionsResponse.safeParse({ sessions: {} }).success).toBe(false);
  });

  it("QL — reads the join columns index.recent needs, and a row without them still parses", () => {
    const parsed = IndexSessionRow.parse({ ...row, project_id: "p-1" });
    expect(parsed).toMatchObject({
      runtime_id: "rt-1",
      project_id: "p-1",
      started_at: 1_700_000_000_000,
    });
    const { runtime_id, project_id, started_at, ...bare } = row;
    expect([runtime_id, project_id, started_at]).toEqual(["rt-1", null, 1_700_000_000_000]);
    expect(IndexSessionRow.safeParse(bare).success).toBe(true);
    const infinite = JSON.parse('{"started_at":1e999}') as Record<string, number>;
    expect(IndexSessionRow.safeParse({ ...row, ...infinite }).success).toBe(false);
  });
});

describe("index.recent's shapes (QL)", () => {
  it("params: a scope is required, the folder optional and absolute, the limit 1..500", () => {
    expect(IndexRecentParams.safeParse({ scope: "here", cwd: "/w/app" }).success).toBe(true);
    expect(IndexRecentParams.safeParse({ scope: "all" }).success).toBe(true);
    expect(IndexRecentParams.safeParse({ cwd: "/w/app" }).success).toBe(false);
    expect(IndexRecentParams.safeParse({ scope: "near" }).success).toBe(false);
    expect(IndexRecentParams.safeParse({ scope: "all", limit: 0 }).success).toBe(false);
    expect(IndexRecentParams.safeParse({ scope: "all", limit: 501 }).success).toBe(false);
    expect(IndexRecentParams.safeParse({ scope: "all", limit: 500 }).success).toBe(true);
    expect(IndexRecentParams.safeParse({ scope: "all", cwd: "" }).success).toBe(false);
    // the folder is absolute, or it is no folder at all
    for (const cwd of ["relative/dir", "./app", "~/app", "app", "/w/a\0b"]) {
      expect(IndexRecentParams.safeParse({ scope: "here", cwd }).success, cwd).toBe(false);
    }
    for (const cwd of ["/", "C:\\Users\\kim", "D:/w", "\\\\host\\share"]) {
      expect(IndexRecentParams.safeParse({ scope: "here", cwd }).success, cwd).toBe(true);
    }
  });

  it("a row is an IndexSession plus the launcher's columns; `here` is required, the rest optional, unknown keys ride through", () => {
    const base = {
      sessionId: "s1",
      nativeSessionId: "nat-1",
      rootSessionId: "s1",
      activity: null,
      streamState: "indexed",
    };
    expect(IndexRecentSession.safeParse(base).success).toBe(false);
    const row = IndexRecentSession.parse({ ...base, here: false, future: 1 });
    expect(row).toMatchObject({ here: false, future: 1 });
    expect(
      IndexRecentSession.safeParse({ ...base, here: true, provider: "not a provider id!" }).success,
    ).toBe(false);
    expect(
      IndexRecentResult.parse({ rows: [], project: { id: "p", name: "app" } }).project,
    ).toEqual({ id: "p", name: "app" });
  });

  it("rosetta's projects body: root_paths is the one column the resolution reads", () => {
    const project = { id: "p-1", name: "app", root_paths: ["/w/app"], git_repo: null };
    expect(IndexProjectsResponse.parse({ projects: [project] }).projects[0]).toMatchObject(project);
    const { root_paths, ...noRoots } = project;
    expect(root_paths).toEqual(["/w/app"]);
    expect(IndexProjectsResponse.safeParse({ projects: [noRoots] }).success).toBe(false);
  });
});

describe("the roll call's counts (2026-12-19)", () => {
  const row = {
    kind: "claude-code",
    dataRoot: "~/.claude",
    installed: true,
    files: 1284,
    bytes: 73_400_320,
    newestModifiedMs: 1_789_232_400_000,
    consented: false,
  };

  it("a row carries how many conversations the agent's folder holds and how many History holds already: a count, null for 'cannot say', or nothing", () => {
    // a daemon before the counts: the row reads as it always did
    const older = IndexDiscovery.parse(row);
    expect(older).not.toHaveProperty("conversations");
    expect(older).not.toHaveProperty("held");
    expect(IndexDiscovery.parse({ ...row, conversations: 353, held: 312 })).toMatchObject({
      conversations: 353,
      held: 312,
    });
    // zero is a count, and null is not zero
    expect(IndexDiscovery.parse({ ...row, conversations: 0, held: 0 })).toMatchObject({
      conversations: 0,
      held: 0,
    });
    expect(IndexDiscovery.parse({ ...row, conversations: null, held: null })).toMatchObject({
      conversations: null,
      held: null,
    });
    for (const bad of [-1, 1.5, "353"]) {
      expect(IndexDiscovery.safeParse({ ...row, conversations: bad }).success, String(bad)).toBe(
        false,
      );
      expect(IndexDiscovery.safeParse({ ...row, held: bad }).success, String(bad)).toBe(false);
    }
  });

  it("the answer says what History holds in all, or nothing: never a zero for 'not counted'", () => {
    expect(IndexDiscoveriesResult.parse({ discoveries: [row] })).not.toHaveProperty("vault");
    expect(
      IndexDiscoveriesResult.parse({ discoveries: [], vault: { conversations: 1408, future: 1 } })
        .vault,
    ).toEqual({ conversations: 1408, future: 1 });
    expect(
      IndexDiscoveriesResult.parse({ discoveries: [], vault: { conversations: 0 } }).vault,
    ).toEqual({
      conversations: 0,
    });
    for (const bad of [{}, { conversations: null }, { conversations: -1 }]) {
      expect(IndexDiscoveriesResult.safeParse({ discoveries: [], vault: bad }).success).toBe(false);
    }
  });

  it("rosetta's two counts are read tolerantly: a count, null, absent from an older daemon, and anything unreadable is 'cannot say'", () => {
    const read = (counts: Record<string, unknown>) =>
      IndexRollCallCounts.parse({ kind: "claude-code", sessions: 1204, ...counts });
    expect(read({ conversations: 353, held: 312 })).toMatchObject({
      conversations: 353,
      held: 312,
    });
    expect(read({ conversations: null, held: null })).toMatchObject({
      conversations: null,
      held: null,
    });
    const older = read({});
    expect(older.conversations).toBeUndefined();
    expect(older.held).toBeUndefined();
    // the row's other columns ride through untouched
    expect(older).toMatchObject({ kind: "claude-code", sessions: 1204 });
    for (const bad of [-1, 1.5, "353", {}, Number.NaN]) {
      expect(read({ conversations: bad, held: bad })).toMatchObject({
        conversations: null,
        held: null,
      });
    }
  });
});

describe("whether the agent still holds a session (2026-12-19)", () => {
  const base = {
    sessionId: "s1",
    nativeSessionId: "nat-1",
    rootSessionId: "s1",
    activity: null,
    streamState: "indexed",
  };

  it("a row says it only as a plain boolean, and an older daemon's row says nothing", () => {
    expect(IndexSession.parse(base).agentSessionExists).toBeUndefined();
    for (const said of [true, false]) {
      expect(IndexSession.parse({ ...base, agentSessionExists: said }).agentSessionExists).toBe(
        said,
      );
      // the launcher's row and the header carry the listing's column
      expect(
        IndexRecentSession.parse({ ...base, here: true, agentSessionExists: said })
          .agentSessionExists,
      ).toBe(said);
      expect(
        IndexSessionResult.parse({ session: { ...base, agentSessionExists: said } }).session
          .agentSessionExists,
      ).toBe(said);
    }
    // "cannot say" is the column's absence, never a third value on the row
    expect(IndexSession.safeParse({ ...base, agentSessionExists: null }).success).toBe(false);
  });

  it("rosetta's answer keeps its three verdicts, and what cannot be read is 'cannot say', never 'missing'", () => {
    const verdicts = (sources: unknown[]) =>
      IndexSessionSourcesResponse.parse({ sources, future: 1 }).sources.map((row) => row.present);
    expect(
      verdicts([
        { session_id: "a", present: true },
        { session_id: "b", present: false },
        { session_id: "c", present: null },
        // a row with no verdict, and one in a word this build does not know
        { session_id: "d" },
        { session_id: "e", present: "archived", future: true },
      ]),
    ).toEqual([true, false, null, null, null]);
    // a row that names no session is no row
    expect(IndexSessionSourcesResponse.safeParse({ sources: [{ present: true }] }).success).toBe(
      false,
    );
    expect(INDEX_SESSION_SOURCES_MAX).toBe(256);
  });
});

describe("the agents.* door shapes (AR-2)", () => {
  it("verify answers the persona with the adapter's honest failure beside it, or with the identity persisted", () => {
    const persona = {
      profileId: "9a3d1c2e-6b8f-4c1d-9e0a-2f3b4c5d6e7f",
      provider: "pi",
      label: "Research",
      kind: "managed",
      createdAt: "2026-09-12T17:58:00.000Z",
    };
    expect(
      AgentsProfilesVerifyResult.safeParse({
        persona,
        failure: { status: "unsupported", message: "no identity document", retryable: false },
      }).success,
    ).toBe(true);
    expect(AgentsProfilesVerifyResult.safeParse({ persona }).success).toBe(true);
    expect(
      AgentsProfilesVerifyResult.safeParse({
        persona,
        failure: { status: "gone", message: "?", retryable: false },
      }).success,
    ).toBe(false);
  });

  it("releases is a union of facts and honest failures; setActive answers the rewritten choice", () => {
    expect(
      AgentsReleasesResult.parse({
        releases: [
          {
            provider: "claude",
            channel: "stable",
            version: "2.2.0",
            fetchedAt: "2026-09-12T18:00:00.000Z",
            source: { kind: "text", id: "vendor-stable" },
          },
          { provider: "claude", status: "unavailable", message: "offline", retryable: true },
        ],
      }).releases,
    ).toHaveLength(2);
    expect(AgentsSetActiveResult.parse({ changed: true, installs: [] })).toEqual({
      changed: true,
      installs: [],
    });
    expect(AgentsReleasesParams.parse({}).network).toBeUndefined();
    expect(AgentsReleasesParams.safeParse({ provider: "Claude Code" }).success).toBe(false);
  });
});

describe("TU-1 (Q3) — the one rule that places a run in an Agent Profile", () => {
  const P = new Map([["x", "w2"]]);

  it("the profile it was filed under; else This Mac's with no persona; else the one listing its persona; else none", () => {
    expect(profileSetOfRun({ profileSet: "w" }, P)).toBe("w");
    // the filed set is the run's own fact; its persona places only a run filed nowhere
    expect(profileSetOfRun({ profileSet: "w", profileId: "x" }, P)).toBe("w");
    expect(profileSetOfRun({}, P)).toBe("native");
    expect(profileSetOfRun({}, null)).toBe("native");
    expect(profileSetOfRun({ profileId: "x" }, P)).toBe("w2");
    // a persona no profile lists (a retired sign-in) is in none: no spark reaches it
    expect(profileSetOfRun({ profileId: "y" }, P)).toBeUndefined();
    // the profiles not read yet: a persona's run is in none until they are (fail closed)
    expect(profileSetOfRun({ profileId: "x" }, null)).toBeUndefined();
    expect(NATIVE_PROFILE_SET_ID).toBe("native");
  });

  it("maps each persona to the profile listing it, over one frame's sets", () => {
    const persona = (profileId: string) => ({
      profileId,
      provider: "claude",
      label: profileId,
      kind: "managed" as const,
      createdAt: "2026-11-01T08:00:00.000Z",
    });
    const set = (id: string, personas: string[]) =>
      AgentProfileSet.parse({
        id,
        kind: id === "native" ? "native" : "managed",
        label: id,
        default: id === "native",
        createdAt: "2026-11-01T08:00:00.000Z",
        personas: personas.map(persona),
      });
    const map = personaSetsOf([set("native", ["claude:native-default"]), set("work", ["a", "b"])]);
    expect([...map]).toEqual([
      ["claude:native-default", "native"],
      ["a", "work"],
      ["b", "work"],
    ]);
    expect(personaSetsOf([]).size).toBe(0);
  });
});

describe("a plan's tier rides beside its plan word, a record of three cases", () => {
  const ANTHROPIC = { id: "anthropic", label: "Anthropic" };
  const plan = (account: Record<string, unknown>) =>
    AgentPlan.parse({
      id: "anthropic",
      service: ANTHROPIC,
      account: { email: "kim@example.com", plan: "max", ...account },
      holders: [],
      alsoIn: [],
    });
  /** what a reader can never carry: past the cap, outside the pattern, or not a record */
  const UNREADABLE: unknown[] = [
    { label: "" },
    { label: "123456789" },
    { label: "20 x" },
    { label: " 20x" },
    { label: "max_20x" },
    { label: "20×" },
    { label: 20 },
    { label: null },
    "20x",
    20,
    [],
    null,
  ];

  it("keeps a label as given, keeps none, and leaves a tier that was not read absent", () => {
    expect(plan({ planTier: { label: "20x" } }).account?.planTier).toEqual({ label: "20x" });
    expect(plan({ planTier: { label: "200" } }).account?.planTier).toEqual({ label: "200" });
    expect(plan({ planTier: {} }).account?.planTier).toEqual({});
    expect(plan({}).account).not.toHaveProperty("planTier");
    // the plan word is carried as it came: no tier is ever made from it
    expect(plan({}).account?.plan).toBe("max");
    expect(plan({ planTier: { label: "20x" } }).account?.plan).toBe("max");
  });

  it("holds a label to one word of at most eight, letters, digits, '.', '+' and '-'", () => {
    expect(PLAN_TIER_LABEL_MAX).toBe(8);
    for (const label of ["20x", "200", "12345678", "1.5x", "Pro+", "x-2", "ULTRA"]) {
      expect(AgentPlanTier.safeParse({ label }).success, label).toBe(true);
      expect(PLAN_TIER_LABEL.test(label), label).toBe(true);
    }
    for (const label of ["", "123456789", "20 x", "max_20x", "20×"]) {
      expect(AgentPlanTier.safeParse({ label }).success, label).toBe(false);
    }
    // a newer field inside the record rides through (the tolerant reader)
    expect(plan({ planTier: { label: "20x", later: true } }).account?.planTier).toEqual({
      label: "20x",
      later: true,
    });
  });

  it("reads a tier it cannot carry as not read, never as none, and keeps the plan", () => {
    for (const planTier of UNREADABLE) {
      const read = plan({ planTier });
      expect(read.account?.planTier, JSON.stringify(planTier)).toBeUndefined();
      expect(read.account?.plan, JSON.stringify(planTier)).toBe("max");
      expect(read.account?.email).toBe("kim@example.com");
    }
  });

  it("is mirrored on a sign-in, a holding and an identity, each as tolerant as the plan's", () => {
    const signIn = { service: ANTHROPIC, method: "oauth", plan: "max" };
    expect(AgentSignIn.parse({ ...signIn, planTier: { label: "20x" } }).planTier).toEqual({
      label: "20x",
    });
    expect(AgentSignIn.parse({ ...signIn, planTier: "max_20x" }).planTier).toBeUndefined();
    const holding = { service: ANTHROPIC, key: false, runsOn: true, plan: "max" };
    expect(AgentHolding.parse({ ...holding, planTier: {} }).planTier).toEqual({});
    const unreadable = AgentHolding.parse({ ...holding, planTier: { label: "max 20x" } });
    expect(unreadable.planTier).toBeUndefined();
    expect(unreadable.plan).toBe("max");
    const persona = (planTier: unknown) =>
      AgentPersona.parse({
        profileId: "claude:native-default",
        provider: "claude",
        label: "Default",
        kind: "native-default",
        createdAt: "1970-01-01T00:00:00.000Z",
        identity: {
          loggedIn: true,
          plan: "max",
          planTier,
          verifiedAt: "2026-11-17T01:00:00.000Z",
        },
      });
    expect(persona({ label: "20x" }).identity?.planTier).toEqual({ label: "20x" });
    expect(persona([]).identity).toMatchObject({ loggedIn: true, plan: "max" });
    expect(persona([]).identity?.planTier).toBeUndefined();
  });

  it("the feed's golden: a label, none, not read and unreadable, every set and plan kept", () => {
    const fixtures = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
    const raw = JSON.parse(readFileSync(join(fixtures, "agents-profile-sets.tier.json"), "utf8"));
    const feed = AgentsProfileSetsListResult.parse(raw);
    expect(feed.sets.map((set) => [set.id, set.personas.length, set.plans?.length])).toEqual([
      ["native", 2, 2],
      ["side", 1, 1],
      ["home", 1, 1],
      ["lab", 2, 5],
    ]);
    const tiers = feed.sets.flatMap((set) =>
      (set.plans ?? []).map((each) => [set.id, each.id, each.account?.planTier]),
    );
    expect(tiers).toEqual([
      ["native", "anthropic", { label: "20x" }],
      ["native", "openai", undefined],
      // the same family as This Mac's, its tier not read
      ["side", "anthropic", undefined],
      ["home", "anthropic", {}],
      // what no reader can carry is not read, never none
      ["lab", "anthropic", undefined],
      ["lab", "anthropic-2", undefined],
      ["lab", "anthropic-3", undefined],
      ["lab", "anthropic-4", undefined],
      ["lab", "anthropic-5", undefined],
    ]);
    // a tier not read is no key at all
    for (const [index, id] of [
      [0, "openai"],
      [1, "anthropic"],
    ] as const) {
      const account = feed.sets[index]?.plans?.find((each) => each.id === id)?.account;
      expect(account, id).not.toHaveProperty("planTier");
    }
    // the kit reads the same golden (check-ios-fixtures holds the copies byte for byte), so its
    // reader meets these very forms: a raw token, nine characters, a space, a null label, a string
    type RawSet = { id: string; plans: Array<{ account: { planTier?: unknown } }> };
    const lab = (raw.sets as RawSet[]).find((set) => set.id === "lab");
    expect(lab?.plans.map((each) => each.account.planTier)).toEqual([
      { label: "max_20x" },
      { label: "123456789" },
      { label: "20 x" },
      { label: null },
      "20x",
    ]);
    const mac = feed.sets[0]?.personas[0];
    expect(mac?.identity?.planTier).toEqual({ label: "20x" });
    expect(mac?.holds?.[0]?.planTier).toEqual({ label: "20x" });
    expect(feed.sets[0]?.personas[1]?.identity).not.toHaveProperty("planTier");
    const home = feed.sets[2]?.personas[0];
    expect(home?.identity?.planTier).toEqual({});
    expect(home?.holds?.[0]?.planTier).toEqual({});
    // the mirrors are as tolerant: each unreadable tier gone, its sign-in and holding whole
    const [claude, hermes] = feed.sets[3]?.personas ?? [];
    expect(claude?.identity?.planTier).toBeUndefined();
    expect(hermes?.identity?.planTier).toBeUndefined();
    expect(hermes?.identity?.signIns?.map((each) => [each.email, each.planTier])).toEqual([
      ["bo@example.com", undefined],
      ["cy@example.com", undefined],
      ["di@example.com", undefined],
      ["ed@example.com", undefined],
    ]);
    expect(hermes?.holds?.map((each) => [each.planId, each.planTier])).toEqual([
      ["anthropic-2", undefined],
      ["anthropic-3", undefined],
      ["anthropic-4", undefined],
      ["anthropic-5", undefined],
    ]);
    // every plan word and account as it came
    const words = feed.sets.flatMap((set) =>
      (set.plans ?? []).map((each) => [each.account?.email, each.account?.plan]),
    );
    expect(words).toEqual([
      ["kim@example.com", "max"],
      ["kim@example.com", "pro"],
      ["lee@example.com", "max"],
      ["ray@example.com", "pro"],
      ["ann@example.com", "max"],
      ["bo@example.com", "max"],
      ["cy@example.com", "max"],
      ["di@example.com", "max"],
      ["ed@example.com", "max"],
    ]);
  });
});
