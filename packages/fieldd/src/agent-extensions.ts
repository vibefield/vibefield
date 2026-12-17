import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { SessionExitedEvent } from "@vibecook/ghosttea-client";
import {
  AGENT_OPERATION_OUTPUT_BYTES,
  type AgentCatalogReaders,
  type AgentExtensionAct,
  type AgentExtensionActUnavailable,
  type AgentExtensionCatalogPlugin,
  type AgentExtensionChange,
  type AgentExtensionColumn,
  type AgentExtensionHolding,
  type AgentExtensionKeep,
  type AgentExtensionMarketplace,
  type AgentExtensionOffer,
  type AgentExtensionPlugin,
  type AgentExtensionReceipt,
  type AgentExtensionRow,
  type AgentExtensionRun,
  type AgentExtensionServerDefinition,
  type AgentExtensionSupport,
  type AgentsExtensionsActParams,
  type AgentsExtensionsActResult,
  type AgentsExtensionsAddParams,
  type AgentsExtensionsAddResult,
  type AgentsExtensionsAddSkillParams,
  type AgentsExtensionsAddSkillResult,
  type AgentsExtensionsCatalogParams,
  type AgentsExtensionsCatalogResult,
  type AgentsExtensionsCheckParams,
  type AgentsExtensionsCheckResult,
  type AgentsExtensionsListResult,
  type AgentsExtensionsPlanParams,
  type AgentsExtensionsPlanResult,
  type AgentsExtensionsPlanSkillParams,
  type AgentsExtensionsPlanSkillResult,
  type AgentsExtensionsPlanSourceParams,
  type AgentsExtensionsPlanSourceResult,
  type AgentsExtensionsSignInParams,
  type AgentsExtensionsSignInResult,
  type AgentsExtensionsTerminalParams,
  type AgentsExtensionsTerminalResult,
  ENV_PREFIXES,
  LAYOUT,
  type TerminalCreateOpenResult,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import {
  type AgentProfile,
  EXTENSION_SKILL_FOLDER_NAME,
  type ExtensionActItem,
  type ExtensionActPlan,
  type ExtensionCatalog,
  type ExtensionFailure,
  type ExtensionInventory,
  type ExtensionItem,
  type ExtensionOrigin,
  type ExtensionProvider,
  type MarketplaceItem,
  type McpServerDefinition,
  type McpServerItem,
  mcpServerDefinition,
  type PluginItem,
  type SkillItem,
} from "@vibefield/puppeteer-core";
import {
  type AgentRuntime,
  type ExtensionActEnd,
  isLaunchValueName,
  type StartedExtensionAct,
} from "@vibefield/puppeteer-runtime";
import { requireVisible } from "./agent-catalog-gates";
import { displayTail } from "./agent-distribution";
import {
  type AgentExtensionStore,
  changeKey,
  type KeptSkill,
  type SeenAgent,
} from "./agent-extension-store";
import { RpcCallError } from "./native-link";
import type { GrantPrincipal } from "./terminal-grants";

// EXTENSIONS (AR-S4b; the design record's pass 24) — the doors behind the
// profile page's MCP servers and skills, and each agent page's own lists.
//
// The page draws a LENS: for one Agent Profile, every server and every skill
// its agents hold, by name, a cell per agent. Nothing in it is VibeField's:
// puppeteer reads each agent's own stores (RFC 006 C1) and this file only
// groups what came back. A read happens when a page asks and after an act —
// never on a timer — because reading can start a process (Codex answers over
// its app-server) and costs the agents' own listings.
//
// EL7: a holding crosses with puppeteer's masked target and the NAMES of what
// it reads; a place crosses home-abbreviated, for display only. An act names
// its item by the agent's own id, never by a path from here.
//
// ACTS (AR-S4c; RFC 006 C2): each holding carries the acts its agent offers
// on it, as the adapter planned them from the same read (no second read per
// holding). One act runs at a time per profile, through the agent's own
// command or protocol; its output rides the profile's frames as display text,
// and the receipt is puppeteer's second read, never the output. When it
// finishes, the whole profile is read again, so every cell says what the
// agents hold now.
//
// A remote server's SIGN-IN is the act a person answers — the agent's own
// login opens a browser, and may ask for a pasted code — so it runs in a pane
// on the floor, like a profile's sign-in (`agents.profiles.login`): the door
// answers with the caller's ticket, the run rides the frames while the pane
// lives, and when it ends puppeteer reads the agent again for the receipt,
// the husk is closed and the profile is read again. A pane nobody finishes is
// waited on for ten minutes, then settled and left to the person.
//
// ADDING ONCE (AR-S4d; pass 24, S1): a server some agent holds — or one the
// profile keeps — can be turned on for an agent that holds none of it, by
// that agent's own add. Each empty cell carries that add as its offer (or why
// the agent cannot take it), planned from the row's definition: the one the
// profile keeps, else the one its holdings agree on when it hides nothing.
// The profile keeps a definition once it has given it to an agent or taken
// it from one, so turning it on again is one click; each value a server reads
// is kept in the keychain (agent-extension-store.ts), and an agent is given
// only the values of the servers VibeField gave it, when VibeField starts it.
//
// SKILLS KEPT ONCE (AR-S4d2; pass 24): a skill's one copy is in the profile's
// skills folder, and every agent is given a LINK to it where it looks, by
// puppeteer's placing (RFC 006 C2: the runtime makes the link itself). A skill
// that is still one agent's own folder moves into the profile's folder, linked
// back, the first time another agent takes it; one in the shared folder
// (`~/.agents/skills`) is linked from there. Codex reads a person's skills
// only from the shared folder, so turning one on for Codex moves the copy
// there (a link stays in the profile's folder) and turns it off with Codex's
// own switch in the other profiles. Copies are told apart by their real path,
// so a link to a link is still the one copy.
//
// The profile's folder is deleted with the profile, so no other profile ever
// depends on it (2026-12-17). A skill in a folder every profile reads
// (OpenCode's one skills folder) is no one profile's: it stays there, other
// agents link to it there, and it is never taken away into a profile's folder.
// A skill another profile keeps, seen here through such a folder, is copied
// into this profile's own before an agent here is given it.
//
// O1: every read is compared with the last one VibeField saw of the profile
// (agent-extension-store.ts keeps it), and a difference no act of VibeField's
// made becomes a line: who changed what, between which reads.
//
// PLUGINS (AR-S4e; pass 23's D1): a plugin stays on its agent's own list, and
// carries the acts its agent offers on it — its switch, its update, its
// removal keeping the plugin's data or with it — planned from the same read,
// and the ones it offers none of with the agent's own words, which the
// plugin's page says in their place. An act on one runs like any other: one
// at a time per profile, the whole profile read again after.
//
// BROWSE AND INSTALL (AR-S4e2; pass 23's B1): an agent's PLUGIN CATALOG — what
// its marketplaces list — is read from the catalogs it already fetched, on
// demand (the Browse page), never on a timer and never with a fetch of
// fieldd's own. Each listed plugin carries the agent's own install or why
// not, planned from that read against what the agent holds; the read is kept
// per agent, so the profile's frames can say which held plugins have a newer
// version listed. "Check for updates" runs the agent's own fetch of each of
// its catalogs in one run, then reads the profile and the catalog again. A
// marketplace is acted on like a plugin: added from a source, fetched again,
// removed. An act whose plan runs in a terminal the person answers — an
// install that asks for values or consent — runs in a pane, as a sign-in
// does (`agents.extensions.terminal`).

export interface AgentExtensionServiceOptions {
  runtime: Pick<
    AgentRuntime,
    | "profileSet"
    | "profileSets"
    | "profileProviders"
    | "extensionProviders"
    | "extensionInventory"
    | "extensionCatalog"
    | "extensionActPlans"
    | "runExtensionAct"
    | "startExtensionAct"
    | "settleExtensionAct"
  >;
  /** AC-3 — the catalog's readers: a lens has a column only for an agent the
   * catalog shows, and an act runs only for one */
  catalog: AgentCatalogReaders;
  /** The OS user's home, which places are abbreviated against. */
  home: string;
  /** A sign-in's pane on the floor; without one (no terminal floor here) a sign-in is refused. */
  panes?: ExtensionSignInPanes;
  /** AR-S4d — what each profile keeps once; without one, nothing is kept and no value is taken. */
  store?: AgentExtensionStore;
  /** Test seam: how long a sign-in's pane is waited on (production: ten minutes). */
  signInWaitMs?: number;
  now?: () => Date;
  logger?: Logger;
}

/** The floor, as a sign-in needs it: the caller's ticket for its pane, and the pane closed when it is over. */
export interface ExtensionSignInPanes {
  /** The ticket for a pane the runtime just spawned, minted for the caller; throws when the floor did not spawn it. */
  open(sessionId: string, principal: GrantPrincipal): TerminalCreateOpenResult;
  /** The floor forgets the pane and its husk is closed; a pane already gone is not an error. */
  close(sessionId: string): Promise<void>;
  /** Item 81 — the floor's exit for a pane once it has come (`TerminalService.exitOf`): a pane that ends at once can
   * be over before its sign-in is registered, and its exit was then dropped. */
  exited(sessionId: string): SessionExitedEvent | undefined;
}

/** How long a sign-in's pane is waited on before it is settled and left to the person (a profile login's wait). */
const SIGN_IN_WAIT_MS = 10 * 60_000;

type Frame = AgentsExtensionsListResult;

/** A cell lists what the agent holds, the most its own first. */
const ORIGIN_RANK: Record<ExtensionOrigin, number> = {
  own: 0,
  project: 1,
  agent: 2,
  managed: 3,
  bundled: 4,
  plugin: 5,
  borrowed: 6,
};

export function abbreviateHome(path: string, home: string): string {
  // An inventory may spell a Windows directory with either separator.
  // Compare its components and preserve the agent's spelling in the lens.
  if (!home) return path;
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(home);
  const root = windows ? home.replaceAll("\\", "/") : home;
  const place = windows ? path.replaceAll("\\", "/") : path;
  if (place === root) return "~";
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return place.startsWith(prefix) ? `~${path.slice(prefix.length - 1)}` : path;
}

const byName = (a: { name: string }, b: { name: string }): number =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** The copy of one server a host can compare: what it runs or reaches, and the names it reads. */
function serverDefinition(item: McpServerItem): string {
  return JSON.stringify([
    item.transport,
    item.target,
    [...(item.env ?? [])].sort(),
    [...(item.headers ?? [])].sort(),
  ]);
}

/**
 * A skill's copy is its folder's real path — a link, or a link to a link, is
 * the folder it ends at — else where the agent keeps it.
 */
function skillDefinition(canonical: ReadonlyMap<string, string>) {
  return (item: SkillItem, provider: string): string =>
    (item.location !== undefined ? canonical.get(item.location) : undefined) ??
    item.linkTarget ??
    item.location ??
    `${provider} ${item.id}`;
}

/** Whether a path is a folder's own or anything below it. */
function within(folder: string, path: string): boolean {
  const inside = relative(folder, path);
  return inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
}

/** Where a skill's one copy is, and what another agent is given a link to. */
export interface SkillCopy {
  /** The copy's real path. */
  folder: string;
  /** The folder a link goes to: the profile's folder's entry, the shared copy, or the one elsewhere. */
  from: string;
  /** In the profile's skills folder. */
  kept?: true;
  /** In `~/.agents/skills`, which every profile shares. */
  shared?: true;
  /** Still this agent's own folder: the first other agent moves it to the profile's folder. */
  owner?: string;
  /** In another profile's skills folder, which goes with that profile: copied to `from` first. */
  elsewhere?: true;
}

/** The facts a read gathers about skill folders beside the agents' own reads. */
export interface SkillFolders {
  /** The profile's skills folder, absolute. */
  library: string;
  /** The folder this user's profiles keep theirs in, `library`'s parent, its real path. */
  libraries: string;
  /** What it keeps. */
  kept: readonly KeptSkill[];
  /** Every skill folder a read names, to its real path. */
  canonical: ReadonlyMap<string, string>;
  /** `~/.agents/skills`, its real path. */
  shared: string;
}

/** Whether a profile of another user of this computer keeps a skill there: `users/<id>/agents/skills/<profile>/<name>`. */
function keptByAnotherUser(folder: string): boolean {
  const [users, , ...skills] = folder.split(sep).slice(-6, -2);
  return users === LAYOUT.USERS_DIR[0] && skills.join(sep) === join(...LAYOUT.AGENT_SKILLS_DIR);
}

/**
 * Each skill's one copy, by name: the profile's kept one wins; else the one
 * real folder every holding of the profile's own agrees on — in the shared
 * folder, an agent's own (which moves to the profile's folder when another
 * agent takes it, unless every profile reads it there), another profile's
 * (copied into this one's), or elsewhere; two of them give none, since which
 * is meant is the person's to say.
 */
export function skillCopies(
  agents: ReadonlyArray<{ provider: string; result: ExtensionInventory | ExtensionFailure }>,
  folders: SkillFolders,
): Map<string, SkillCopy> {
  const real = (path: string) => folders.canonical.get(path) ?? path;
  const own = new Map<string, Array<{ provider: string; item: SkillItem; real: string }>>();
  for (const agent of agents) {
    if (isFailure(agent.result)) continue;
    for (const item of agent.result.items) {
      if (item.kind !== "skill" || item.origin !== "own" || item.location === undefined) continue;
      own.set(item.name, [
        ...(own.get(item.name) ?? []),
        { provider: agent.provider, item, real: real(item.location) },
      ]);
    }
  }
  const copies = new Map<string, SkillCopy>();
  for (const kept of folders.kept) {
    const folder = real(kept.folder);
    copies.set(kept.name, {
      folder,
      // an entry that is a link only points at the copy: an agent is linked to the copy itself
      from: kept.linkTarget === undefined ? kept.folder : folder,
      kept: true,
      ...(within(folders.shared, folder) ? { shared: true as const } : {}),
    });
  }
  for (const [name, holdings] of own) {
    if (copies.has(name)) continue;
    const paths = new Set(holdings.map((holding) => holding.real));
    if (paths.size !== 1) continue;
    const [folder] = paths as unknown as [string];
    if (within(folders.shared, folder)) {
      copies.set(name, { folder, from: folder, shared: true });
      continue;
    }
    const keepable = EXTENSION_SKILL_FOLDER_NAME.test(name);
    const from = join(folders.library, name);
    // another profile's folder, which goes when that profile does: this user's, or another user's
    const anothers =
      !within(real(folders.library), folder) &&
      (within(folders.libraries, folder) || keptByAnotherUser(folder));
    if (anothers) {
      if (keepable) copies.set(name, { folder, from, elsewhere: true });
      continue;
    }
    // the holdings that are the folder itself, not a link to it: none, or one every profile reads, and it stays
    const owners = holdings.filter((holding) => holding.item.linkTarget === undefined);
    const [owner] = owners;
    if (owner === undefined || owners.some((holding) => holding.item.shared)) {
      copies.set(name, { folder, from: folder });
    } else if (keepable) copies.set(name, { folder, from, owner: owner.provider });
  }
  return copies;
}

/** What one agent holds of the profile's own, as O1 compares reads: names, each on or off. */
function seenOf(result: ExtensionInventory): SeenAgent {
  const seen: SeenAgent = { servers: {}, skills: {} };
  for (const item of result.items) {
    if (item.origin !== "own") continue;
    if (item.kind === "mcp-server") seen.servers[item.name] = item.enabled;
    else if (item.kind === "skill") seen.skills[item.name] = item.enabled;
  }
  return seen;
}

function holdingOf(item: McpServerItem | SkillItem, home: string): AgentExtensionHolding {
  const place = (path: string | undefined) =>
    path === undefined ? undefined : abbreviateHome(path, home);
  const holding: AgentExtensionHolding = {
    id: item.id,
    origin: item.origin,
    enabled: item.enabled,
    ...(item.shared ? { shared: true as const } : {}),
    ...(item.plugin !== undefined ? { plugin: item.plugin } : {}),
    ...(item.lender !== undefined ? { lender: item.lender } : {}),
    ...(item.project !== undefined ? { project: place(item.project) } : {}),
    ...(item.location !== undefined ? { place: place(item.location) } : {}),
  };
  if (item.kind === "skill") {
    return {
      ...holding,
      ...(item.switchable ? { switchable: true as const } : {}),
      ...(item.linkTarget !== undefined ? { linkTarget: place(item.linkTarget) } : {}),
    };
  }
  return {
    ...holding,
    transport: item.transport,
    target: item.target,
    ...(item.env !== undefined && item.env.length > 0 ? { env: [...item.env] } : {}),
    ...(item.headers !== undefined && item.headers.length > 0
      ? { headers: [...item.headers] }
      : {}),
    ...(item.auth !== undefined ? { auth: item.auth } : {}),
  };
}

export interface ExtensionLensAgent {
  provider: string;
  label: string;
  profileId: string;
  support: ExtensionProvider["support"];
  result: ExtensionInventory | ExtensionFailure;
  /** What the adapter answered for each held server and skill, each act (RFC 006 C2). */
  plans?: readonly ExtensionActPlan[];
}

/**
 * The acts a holding offers now: the available plans for it, without the one
 * that would change nothing (turning on what is on, off what is off).
 */
/** Where a skill's steps move its copy, home-abbreviated: the act says so before it runs. */
function movesOf(plan: ExtensionActPlan, home: string): { moves?: string } {
  if (!plan.available || plan.runs.kind !== "files") return {};
  const move = plan.runs.steps.find((step) => step.op === "move");
  return move?.op === "move" ? { moves: abbreviateHome(move.to, home) } : {};
}

/**
 * A skill's add that moves its copy into a folder every profile of the agent
 * reads: the agent reads a person's skills only there (Codex's), and its own
 * switch is what keeps the skill to one profile.
 */
function sharesFolder(act: AgentExtensionAct): boolean {
  return act.moves !== undefined && act.reaches.includes("shared-folder");
}

function actsOf(
  plans: readonly ExtensionActPlan[] | undefined,
  item: ExtensionActItem,
  home: string,
): AgentExtensionAct[] {
  const acts: AgentExtensionAct[] = [];
  const signedIn = item.kind === "mcp-server" && item.auth === "signed-in";
  for (const plan of plans ?? []) {
    // an add or an install is an offer for what the agent does not hold, never an act on a holding
    if (!plan.available || plan.act === "add" || plan.act === "install") continue;
    if (plan.target.kind !== item.kind || plan.target.id !== item.id) continue;
    if ((plan.act === "enable" && item.enabled) || (plan.act === "disable" && !item.enabled))
      continue;
    const moves = movesOf(plan, home);
    // a folder every profile reads never becomes one profile's, which is deleted with that profile
    if (item.kind === "skill" && item.shared && plan.act === "remove" && moves.moves !== undefined)
      continue;
    // a sign-in to a server the agent does not load, or is signed in to, changes nothing; a
    // sign-out is offered only where the agent says it is signed in, so the read can say it went
    if (plan.act === "sign-in" && (!item.enabled || signedIn)) continue;
    if (plan.act === "sign-out" && !signedIn) continue;
    acts.push({
      act: plan.act,
      runs: plan.display,
      reaches: [...plan.reaches],
      ...(plan.runs.kind === "terminal" ? { terminal: true as const } : {}),
      ...moves,
    });
  }
  return acts;
}

/**
 * AR-S4e — the acts an agent offers none of on a plugin it holds, with its
 * reason and words: what the plugin's page says in their place. A switch that
 * would not change it (turning on one that is on) is no act to explain.
 * AR-S4e2 — a marketplace's too: its fetch and its removal.
 */
function unavailableOf(
  plans: readonly ExtensionActPlan[] | undefined,
  item: PluginItem | MarketplaceItem,
): AgentExtensionActUnavailable[] {
  const unavailable: AgentExtensionActUnavailable[] = [];
  for (const plan of plans ?? []) {
    if (plan.available || plan.act === "add" || plan.act === "install") continue;
    if (plan.target.kind !== item.kind || plan.target.id !== item.id) continue;
    if ((plan.act === "enable" && item.enabled) || (plan.act === "disable" && !item.enabled))
      continue;
    unavailable.push({ act: plan.act, reason: plan.reason, message: plan.message });
  }
  return unavailable;
}

/** One agent's column before anything of it is read. */
function emptyColumn(agent: Omit<ExtensionLensAgent, "result">): AgentExtensionColumn {
  const support: AgentExtensionSupport = {};
  for (const key of ["plugins", "marketplaces", "mcpServers", "skills"] as const) {
    const kind = agent.support[key];
    if (kind !== undefined) support[key] = { ...kind };
  }
  return {
    provider: agent.provider,
    label: agent.label,
    profileId: agent.profileId,
    support,
    counts: { plugins: 0, marketplaces: 0, mcpServers: 0, skills: 0 },
  };
}

function isFailure(result: ExtensionInventory | ExtensionFailure): result is ExtensionFailure {
  return "status" in result;
}

function rowsOf<T extends McpServerItem | SkillItem>(
  agents: ReadonlyArray<{ provider: string; items: T[]; plans?: readonly ExtensionActPlan[] }>,
  definition: (item: T, provider: string) => string,
  home: string,
): AgentExtensionRow[] {
  const plansOf = new Map(agents.map((agent) => [agent.provider, agent.plans]));
  const byRowName = new Map<string, Map<string, T[]>>();
  for (const { provider, items } of agents) {
    for (const item of items) {
      const row = byRowName.get(item.name) ?? new Map<string, T[]>();
      byRowName.set(item.name, row);
      row.set(provider, [...(row.get(provider) ?? []), item]);
    }
  }
  const rows: AgentExtensionRow[] = [];
  for (const [name, byAgent] of byRowName) {
    // Versions are numbered in the order the profile's agents first show them.
    const versions = new Map<string, number>();
    for (const { provider } of agents) {
      for (const item of byAgent.get(provider) ?? []) {
        const key = definition(item, provider);
        if (!versions.has(key)) versions.set(key, versions.size);
      }
    }
    const cells: AgentExtensionRow["cells"] = {};
    let description: string | undefined;
    for (const { provider } of agents) {
      const items = byAgent.get(provider);
      if (items === undefined) continue;
      const ordered = [...items].sort(
        (a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || (a.id < b.id ? -1 : 1),
      );
      cells[provider] = ordered.map((item) => {
        const acts = actsOf(plansOf.get(provider), item, home);
        return {
          ...holdingOf(item, home),
          ...(versions.size > 1 ? { version: versions.get(definition(item, provider))! } : {}),
          ...(acts.length > 0 ? { acts } : {}),
        };
      });
      if (description === undefined) {
        description = ordered.find(
          (item): item is T & SkillItem => item.kind === "skill" && item.description !== undefined,
        )?.description;
      }
    }
    rows.push({
      name,
      ...(description !== undefined ? { description } : {}),
      versions: versions.size,
      cells,
    });
  }
  return rows.sort(byName);
}

/** A definition as the wire carries it: the known fields, nothing a file or a read added. */
function definitionOf(
  definition: McpServerDefinition | AgentExtensionServerDefinition,
): McpServerDefinition {
  return definition.transport === "stdio"
    ? {
        transport: "stdio",
        command: definition.command,
        args: [...definition.args],
        ...(definition.env !== undefined && definition.env.length > 0
          ? { env: [...definition.env] }
          : {}),
      }
    : { transport: definition.transport, url: definition.url };
}

/**
 * AR-S4d — what turning each server on for another agent gives it, by name:
 * the profile's kept definition, else the one its holdings agree on when one
 * of them could travel (puppeteer sets `definition` only on a server that
 * hides nothing). Two versions under one name give none: which is meant is
 * the person's to say.
 */
export function serverDefinitions(
  agents: ReadonlyArray<{ result: ExtensionInventory | ExtensionFailure }>,
  keep?: Pick<AgentExtensionKeep, "servers">,
): Map<string, McpServerDefinition> {
  const byName = new Map<string, { versions: Set<string>; definition?: McpServerDefinition }>();
  for (const agent of agents) {
    if (isFailure(agent.result)) continue;
    for (const item of agent.result.items) {
      if (item.kind !== "mcp-server") continue;
      const entry = byName.get(item.name) ?? { versions: new Set<string>() };
      entry.versions.add(serverDefinition(item));
      if (entry.definition === undefined && item.definition !== undefined)
        entry.definition = item.definition;
      byName.set(item.name, entry);
    }
  }
  const definitions = new Map<string, McpServerDefinition>();
  for (const [name, entry] of byName) {
    if (entry.versions.size === 1 && entry.definition !== undefined)
      definitions.set(name, definitionOf(entry.definition));
  }
  for (const [name, kept] of Object.entries(keep?.servers ?? {}))
    definitions.set(name, definitionOf(kept.definition));
  return definitions;
}

/** An empty cell's offer: the agent's own add, or why it cannot take the server or the skill.
 * AR-S4e2 — a typed source's too: its install, or a marketplace's add. */
function offerOf(plan: ExtensionActPlan, home: string): AgentExtensionOffer {
  return plan.available
    ? {
        act: {
          act: plan.act,
          runs: plan.display,
          reaches: [...plan.reaches],
          ...(plan.runs.kind === "terminal" ? { terminal: true as const } : {}),
          ...movesOf(plan, home),
        },
      }
    : { unavailable: { reason: plan.reason, message: plan.message } };
}

/**
 * The lens for one Agent Profile from its agents' reads, in the profile's own
 * agent order: pure, so the rules — a cell's order, what counts as another
 * version, what stays on an agent's own list — are measured without a runtime.
 */
export function buildExtensionLens(input: {
  set: string;
  readAt: string;
  agents: readonly ExtensionLensAgent[];
  home: string;
  /** AR-S4d — what the profile keeps once: its kept servers and the names it keeps values for. */
  keep?: Pick<AgentExtensionKeep, "servers" | "values">;
  /** AR-S4d2 — the profile's skills folder and the real paths of the skills a read names. */
  skills?: SkillFolders;
  /** AR-S4d2 (O1) — the changes made outside VibeField that reads found. */
  changes?: readonly AgentExtensionChange[];
}): Frame {
  const columns: AgentExtensionColumn[] = [];
  const servers: Array<{
    provider: string;
    items: McpServerItem[];
    plans?: readonly ExtensionActPlan[];
  }> = [];
  const skills: Array<{
    provider: string;
    items: SkillItem[];
    plans?: readonly ExtensionActPlan[];
  }> = [];
  const plugins: Frame["plugins"] = {};
  const marketplaces: Frame["marketplaces"] = {};
  const place = (path: string | undefined) =>
    path === undefined ? undefined : abbreviateHome(path, input.home);

  for (const agent of input.agents) {
    const column = emptyColumn(agent);
    columns.push(column);
    if (isFailure(agent.result)) {
      column.failure = {
        status: agent.result.status,
        message: agent.result.message,
        retryable: agent.result.retryable,
      };
      continue;
    }
    const items: ExtensionItem[] = agent.result.items;
    column.fetchedAt = agent.result.fetchedAt;
    if (agent.result.unread !== undefined && agent.result.unread.length > 0) {
      column.unread = agent.result.unread.map(({ kind, message }) => ({ kind, message }));
    }
    const own = {
      servers: items.filter((item): item is McpServerItem => item.kind === "mcp-server"),
      skills: items.filter((item): item is SkillItem => item.kind === "skill"),
    };
    const plans = agent.plans === undefined ? {} : { plans: agent.plans };
    servers.push({ provider: agent.provider, items: own.servers, ...plans });
    skills.push({ provider: agent.provider, items: own.skills, ...plans });
    const pluginRows: AgentExtensionPlugin[] = [];
    const marketplaceRows: AgentExtensionMarketplace[] = [];
    for (const item of items) {
      if (item.kind === "plugin") {
        const acts = actsOf(agent.plans, item, input.home);
        const unavailable = unavailableOf(agent.plans, item);
        pluginRows.push({
          id: item.id,
          name: item.name,
          origin: item.origin,
          enabled: item.enabled,
          ...(item.shared ? { shared: true as const } : {}),
          ...(item.lender !== undefined ? { lender: item.lender } : {}),
          ...(item.version !== undefined ? { version: item.version } : {}),
          ...(item.marketplace !== undefined ? { marketplace: item.marketplace } : {}),
          ...(item.description !== undefined ? { description: item.description } : {}),
          ...(item.location !== undefined ? { place: place(item.location) } : {}),
          ...(item.author !== undefined ? { author: item.author } : {}),
          ...(item.homepage !== undefined ? { homepage: item.homepage } : {}),
          ...(item.brings !== undefined ? { brings: structuredClone(item.brings) } : {}),
          ...(acts.length > 0 ? { acts } : {}),
          ...(unavailable.length > 0 ? { unavailable } : {}),
        });
      } else if (item.kind === "marketplace") {
        // AR-S4e2 — its catalog fetched again, its removal: the agent's own, from the same read
        const acts = actsOf(agent.plans, item, input.home);
        const unavailable = unavailableOf(agent.plans, item);
        marketplaceRows.push({
          id: item.id,
          name: item.name,
          origin: item.origin,
          enabled: item.enabled,
          ...(item.shared ? { shared: true as const } : {}),
          ...(item.lender !== undefined ? { lender: item.lender } : {}),
          ...(item.source !== undefined ? { source: item.source } : {}),
          ...(item.updatedAt !== undefined ? { updatedAt: item.updatedAt } : {}),
          ...(item.location !== undefined ? { place: place(item.location) } : {}),
          ...(acts.length > 0 ? { acts } : {}),
          ...(unavailable.length > 0 ? { unavailable } : {}),
        });
      }
    }
    column.counts = {
      plugins: pluginRows.length,
      marketplaces: marketplaceRows.length,
      mcpServers: own.servers.length,
      skills: own.skills.length,
    };
    if (pluginRows.length > 0) plugins[agent.provider] = pluginRows.sort(byName);
    if (marketplaceRows.length > 0) marketplaces[agent.provider] = marketplaceRows.sort(byName);
  }

  const serverRows = rowsOf(servers, serverDefinition, input.home);
  const kept = input.keep?.servers ?? {};
  const values = [...(input.keep?.values ?? [])].sort();
  // a server the profile keeps is its own even while no agent holds it
  for (const name of Object.keys(kept)) {
    if (!serverRows.some((row) => row.name === name))
      serverRows.push({ name, versions: 0, cells: {} });
  }
  const definitions = serverDefinitions(input.agents, input.keep);
  for (const row of serverRows) {
    const definition = definitions.get(row.name);
    if (definition !== undefined) row.definition = definition;
    if (row.name in kept) row.kept = true;
    const needs = (definition?.transport === "stdio" ? (definition.env ?? []) : []).filter(
      (name) => !values.includes(name),
    );
    if (needs.length > 0) row.needs = needs;
    const offers: Record<string, AgentExtensionOffer> = {};
    for (const agent of input.agents) {
      if (isFailure(agent.result) || row.cells[agent.provider] !== undefined) continue;
      const plan = agent.plans?.find(
        (candidate) =>
          candidate.act === "add" &&
          candidate.target.kind === "mcp-server" &&
          candidate.target.id === row.name,
      );
      if (plan !== undefined) offers[agent.provider] = offerOf(plan, input.home);
    }
    if (Object.keys(offers).length > 0) row.offers = offers;
  }

  const skillRows = rowsOf(
    skills,
    skillDefinition(input.skills?.canonical ?? new Map()),
    input.home,
  );
  // a skill the profile keeps is its own even while no agent holds it
  for (const skill of input.skills?.kept ?? []) {
    if (!skillRows.some((row) => row.name === skill.name)) {
      skillRows.push({
        name: skill.name,
        ...(skill.description !== undefined ? { description: skill.description } : {}),
        versions: 0,
        cells: {},
      });
    }
  }
  const copies = input.skills === undefined ? new Map() : skillCopies(input.agents, input.skills);
  for (const row of skillRows) {
    const copy = copies.get(row.name);
    if (copy !== undefined) {
      row.folder = abbreviateHome(copy.folder, input.home);
      if (copy.kept) row.kept = true;
      if (copy.shared) row.shared = true;
      if (copy.owner !== undefined) row.owner = copy.owner;
      if (row.kept) {
        // a folder of an agent's own beside the kept copy is another version: it cannot move where the copy is
        for (const holdings of Object.values(row.cells)) {
          for (const holding of holdings) {
            if (holding.origin !== "own" || holding.linkTarget !== undefined || holding.shared)
              continue;
            const acts = holding.acts?.filter((act) => act.act !== "remove");
            if (acts === undefined || acts.length === 0) delete holding.acts;
            else holding.acts = acts;
          }
        }
      }
    }
    const offers: Record<string, AgentExtensionOffer> = {};
    for (const agent of input.agents) {
      if (isFailure(agent.result) || row.cells[agent.provider] !== undefined) continue;
      const plan = agent.plans?.find(
        (candidate) =>
          candidate.act === "add" &&
          candidate.target.kind === "skill" &&
          candidate.target.id === row.name,
      );
      if (plan !== undefined) offers[agent.provider] = offerOf(plan, input.home);
    }
    if (Object.keys(offers).length > 0) row.offers = offers;
  }

  return {
    set: input.set,
    reading: false,
    readAt: input.readAt,
    agents: columns,
    servers: serverRows.sort(byName),
    skills: skillRows.sort(byName),
    plugins,
    marketplaces,
    ...(values.length > 0 ? { values } : {}),
    ...(input.skills !== undefined
      ? { library: abbreviateHome(input.skills.library, input.home) }
      : {}),
    ...(input.changes !== undefined && input.changes.length > 0
      ? { changes: [...input.changes] }
      : {}),
  };
}

/**
 * What an agent holds of plugins and marketplaces, as the lens has it, in the
 * shape a pure plan checks an offer against: an install of one it holds, or a
 * marketplace added from a source it already reads, is `held`.
 */
function heldItems(lens: Frame, provider: string): ExtensionActItem[] {
  return [
    ...(lens.plugins[provider] ?? []).map(
      (plugin): PluginItem => ({
        kind: "plugin",
        id: plugin.id,
        name: plugin.name,
        origin: plugin.origin,
        enabled: plugin.enabled,
      }),
    ),
    ...(lens.marketplaces[provider] ?? []).map(
      (market): MarketplaceItem => ({
        kind: "marketplace",
        id: market.id,
        name: market.name,
        origin: market.origin,
        enabled: market.enabled,
        ...(market.source !== undefined ? { source: market.source } : {}),
      }),
    ),
  ];
}

/** "Check for updates" as one receipt: each catalog's fetch, the ones that failed named. */
function checkReceipt(
  label: string,
  receipts: readonly AgentExtensionReceipt[],
  finishedAt: string,
): AgentExtensionReceipt {
  if (receipts.length === 0) {
    return {
      status: "unchanged",
      message: `${label} fetches none of its catalogs itself; they were read again`,
      finishedAt,
    };
  }
  if (receipts.length === 1) return receipts[0]!;
  const failed = receipts.filter((receipt) => receipt.status === "failed");
  const changed = receipts.filter((receipt) => receipt.status === "changed").length;
  const status: AgentExtensionReceipt["status"] =
    failed.length === receipts.length
      ? "failed"
      : changed > 0
        ? "changed"
        : receipts.every((receipt) => receipt.status === "unconfirmed")
          ? "unconfirmed"
          : "unchanged";
  return {
    status,
    message:
      failed.length > 0
        ? `${failed.length} of ${receipts.length} catalogs could not be fetched`
        : changed > 0
          ? `fetched ${receipts.length} catalogs; ${changed} of them had something new`
          : `fetched ${receipts.length} catalogs`,
    finishedAt,
  };
}

/** The act a plan runs, as a person reads it, or nothing when the agent offers none. */
function actOf(plan: ExtensionActPlan | undefined, home: string): AgentExtensionAct | undefined {
  if (plan === undefined || !plan.available) return undefined;
  return {
    act: plan.act,
    runs: plan.display,
    reaches: [...plan.reaches],
    ...(plan.runs.kind === "terminal" ? { terminal: true as const } : {}),
    ...movesOf(plan, home),
  };
}

/**
 * AR-S4e2 — one agent's plugin catalog as the Browse page draws it: each
 * marketplace with how many plugins it lists, each plugin with the agent's own
 * install or why not (planned from the same read, against what the agent
 * holds), and the marketplaces the agent adds by itself later, with its own add
 * where a host may make it now. Pure.
 */
export function projectCatalog(input: {
  set: string;
  provider: string;
  label: string;
  readAt: string;
  catalog: ExtensionCatalog;
  /** The adapter's plans for this read: each listed plugin's install, each suggestion's add. */
  plans: readonly ExtensionActPlan[];
  checkedAt?: string;
  home: string;
}): AgentsExtensionsCatalogResult {
  const counts = new Map<string, number>();
  for (const plugin of input.catalog.plugins) {
    counts.set(plugin.marketplace, (counts.get(plugin.marketplace) ?? 0) + 1);
  }
  // a folder a catalog comes from crosses home-abbreviated, like every place
  const sourceOf = (source: string) =>
    isAbsolute(source) ? abbreviateHome(source, input.home) : source;
  const marketplaces = input.catalog.marketplaces.map((market) => ({
    id: market.id,
    name: market.name,
    origin: market.origin,
    ...(market.source !== undefined ? { source: sourceOf(market.source) } : {}),
    ...(market.updatedAt !== undefined ? { updatedAt: market.updatedAt } : {}),
    ...(market.lender !== undefined ? { lender: market.lender } : {}),
    ...(market.shared ? { shared: true as const } : {}),
    ...(market.unread !== undefined ? { unread: market.unread } : {}),
    count: counts.get(market.id) ?? 0,
  }));
  const plugins = input.catalog.plugins.map((plugin): AgentExtensionCatalogPlugin => {
    const plan = input.plans.find(
      (candidate) =>
        candidate.act === "install" &&
        candidate.target.kind === "plugin" &&
        candidate.target.id === plugin.id,
    );
    const install = actOf(plan, input.home);
    return {
      id: plugin.id,
      name: plugin.name,
      marketplace: plugin.marketplace,
      ...(plugin.description !== undefined ? { description: plugin.description } : {}),
      ...(plugin.author !== undefined ? { author: plugin.author } : {}),
      ...(plugin.category !== undefined ? { category: plugin.category } : {}),
      ...(plugin.version !== undefined ? { version: plugin.version } : {}),
      ...(plugin.homepage !== undefined ? { homepage: plugin.homepage } : {}),
      ...(plugin.brings !== undefined ? { brings: structuredClone(plugin.brings) } : {}),
      ...(plugin.featured ? { featured: true as const } : {}),
      ...(plugin.asks !== undefined && plugin.asks.length > 0
        ? { asks: structuredClone(plugin.asks) }
        : {}),
      ...(plugin.blocked !== undefined ? { blocked: plugin.blocked } : {}),
      ...(plugin.held !== undefined ? { held: plugin.held } : {}),
      ...(plugin.newer ? { newer: true as const } : {}),
      ...(install !== undefined ? { install } : {}),
      // an install of one it holds is no act to explain: the row says it is installed
      ...(plan !== undefined && !plan.available && plan.reason !== "held"
        ? { unavailable: { reason: plan.reason, message: plan.message } }
        : {}),
    };
  });
  const suggested = (input.catalog.suggested ?? []).map((suggestion) => {
    const add =
      suggestion.source === undefined
        ? undefined
        : actOf(
            input.plans.find(
              (candidate) =>
                candidate.act === "add" &&
                candidate.target.kind === "marketplace" &&
                candidate.target.id === suggestion.source,
            ),
            input.home,
          );
    return {
      name: suggestion.name,
      ...(suggestion.source !== undefined ? { source: suggestion.source } : {}),
      message: suggestion.message,
      ...(add !== undefined ? { add } : {}),
    };
  });
  return {
    set: input.set,
    provider: input.provider,
    label: input.label,
    readAt: input.readAt,
    marketplaces,
    plugins,
    ...(suggested.length > 0 ? { suggested } : {}),
    ...(input.checkedAt !== undefined ? { checkedAt: input.checkedAt } : {}),
  };
}

/**
 * AR-S4e2 — a profile's lens with what the last read of each agent's catalog
 * said: a held plugin its catalog lists newer, and when "Check for updates"
 * last ran for the agent. Pure; the lens itself is left as it is.
 */
export function annotateLens(
  lens: Frame,
  catalogs: ReadonlyMap<string, AgentsExtensionsCatalogResult>,
  checked: ReadonlyMap<string, string>,
): Frame {
  if (catalogs.size === 0 && checked.size === 0) return lens;
  const plugins: Frame["plugins"] = {};
  for (const [provider, rows] of Object.entries(lens.plugins)) {
    const listed = catalogs.get(provider)?.plugins ?? [];
    plugins[provider] = rows.map((row) => {
      const entry = listed.find(
        (candidate) => candidate.newer === true && (candidate.held ?? candidate.id) === row.id,
      );
      if (entry === undefined) return row;
      return {
        ...row,
        newer: entry.version !== undefined ? { version: entry.version } : {},
      };
    });
  }
  return {
    ...lens,
    agents: lens.agents.map((column) => {
      const at = checked.get(column.provider);
      return at === undefined ? column : { ...column, checkedAt: at };
    }),
    plugins,
  };
}

/** A run's output frames coalesce to this tick. */
const RUN_TICK_MS = 16;
/** The raw output kept per run, rendered at projection (as the update runs do). */
const RUN_RAW_BYTES = 4 * AGENT_OPERATION_OUTPUT_BYTES;

interface RunEntry {
  id: string;
  provider: string;
  label: string;
  kind: "mcp-server" | "skill" | "plugin" | "marketplace";
  item: string;
  name: string;
  act: AgentExtensionAct["act"];
  runs: string;
  state: "running" | "finished";
  startedAt: string;
  finishedAt?: string;
  raw: string;
  dropped: boolean;
  receipt?: AgentExtensionReceipt;
  /** A sign-in's pane on the floor. */
  sessionId?: string;
}

/** One act as puppeteer takes it, its output riding a run. */
type ActRequest = Omit<Parameters<AgentRuntime["runExtensionAct"]>[0], "onOutput">;

/** Runs an act inside a run; `shows` makes its line the run's own. */
type ActRunner = (
  request: ActRequest,
  options?: { shows?: boolean },
) => Promise<AgentExtensionReceipt>;

/** A sign-in whose pane is open: what settles it when the pane ends. */
interface OpenSignIn {
  setId: string;
  started: StartedExtensionAct;
  entry: RunEntry;
  timer: ReturnType<typeof setTimeout>;
}

function projectRun(entry: RunEntry): AgentExtensionRun {
  const { output, truncated } = displayTail(entry.raw, entry.dropped);
  return {
    id: entry.id,
    provider: entry.provider,
    label: entry.label,
    kind: entry.kind,
    item: entry.item,
    name: entry.name,
    act: entry.act,
    runs: entry.runs,
    state: entry.state,
    startedAt: entry.startedAt,
    ...(entry.finishedAt !== undefined ? { finishedAt: entry.finishedAt } : {}),
    output,
    truncated,
    ...(entry.receipt !== undefined ? { receipt: entry.receipt } : {}),
    // the pane only while it runs: a finished sign-in names none
    ...(entry.sessionId !== undefined && entry.state === "running"
      ? { terminal: { sessionId: entry.sessionId } }
      : {}),
  };
}

function appendRaw(entry: RunEntry, chunk: string): void {
  entry.raw += chunk;
  if (entry.raw.length > RUN_RAW_BYTES) {
    const kept = entry.raw.slice(entry.raw.length - RUN_RAW_BYTES);
    // start on a whole line: never inside an escape, never mid-redraw
    const firstBreak = kept.indexOf("\n");
    entry.raw = firstBreak === -1 ? kept : kept.slice(firstBreak + 1);
    entry.dropped = true;
  }
}

/**
 * The lens per Agent Profile: read on demand, the last read kept, a frame to a
 * profile's subscribers each time one finishes. Concurrent asks for one
 * profile share one read. An act runs one at a time per profile; its run
 * rides every frame of that profile until the next one replaces it.
 */
export class AgentExtensionService {
  private readonly lenses = new Map<string, Frame>();
  private readonly inflight = new Map<string, Promise<Frame>>();
  private readonly subscribers = new Map<string, Set<(frame: Frame) => void>>();
  private readonly runs = new Map<string, RunEntry>();
  /** sign-ins whose pane is open, by the floor's session id */
  private readonly signIns = new Map<string, OpenSignIn>();
  /** sign-ins settled when their wait ran out, whose pane is still the person's, by session id → profile */
  private readonly waitedOut = new Map<string, string>();
  private readonly ticks = new Map<string, ReturnType<typeof setTimeout>>();
  /** AR-S4d — profiles an Add is working through, agent by agent: no other act lands between two */
  private readonly adding = new Map<string, string>();
  /** AR-S4d2 — each profile's skill copies at its last read: what a turn gives an agent a link to */
  private readonly copies = new Map<string, Map<string, SkillCopy>>();
  /** O1 — the cells VibeField turned, per profile, and when: a read does not call their change outside */
  private readonly touched = new Map<string, Map<string, number>>();
  /** AR-S4e2 — each profile's last read of each agent's plugin catalog, by provider */
  private readonly catalogs = new Map<string, Map<string, AgentsExtensionsCatalogResult>>();
  /** AR-S4e2 — when "Check for updates" last ran, per profile, by provider */
  private readonly checked = new Map<string, Map<string, string>>();
  private readonly now: () => Date;
  private readonly logger: Logger;
  private disposed = false;

  constructor(private readonly opts: AgentExtensionServiceOptions) {
    this.now = opts.now ?? (() => new Date());
    this.logger = opts.logger ?? createNoopLogger();
  }

  /** `agents.extensions.list`: the last read, or a new one when there is none or `refresh` asks. */
  async list(setId: string, refresh = false): Promise<Frame> {
    const known = refresh ? undefined : this.lenses.get(setId);
    // a refresh skips the kept read, and still shares one already under way
    return this.frameOf(setId, known ?? (await this.read(setId)));
  }

  /**
   * `agents.extensions.act`: one act on one holding, as its agent offered it
   * in the last read; the profile's output on its frames while it runs, then
   * the whole profile read again. A second act for the profile while one runs
   * is a CONFLICT, never two of the agents' commands racing.
   */
  async act(params: AgentsExtensionsActParams): Promise<AgentsExtensionsActResult> {
    // AC-3 — an agent the catalog does not show is acted on nowhere here
    requireVisible(this.opts.catalog, params.provider, "act on its extensions");
    const setId = params.set;
    this.refuseWhileRunning(setId);
    if (params.source !== undefined && params.source !== params.id) {
      throw new RpcCallError("PRECONDITION_FAILED", "a source is its own id", false, {
        set: setId,
      });
    }
    // AR-S4e2 — a marketplace, and an install from a catalog or a source
    if (params.kind === "marketplace") return await this.actOnMarketplace(params);
    if (params.kind === "plugin" && params.act === "install") return await this.install(params);
    if (params.source !== undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "a source goes only with an install or a marketplace's add",
        false,
        { set: setId },
      );
    }
    if (params.kind === "plugin") return await this.actOnPlugin(params);
    if (params.act === "add") return await this.turnOn(params);
    if (params.values !== undefined) {
      throw new RpcCallError("PRECONDITION_FAILED", "values are kept only with an add", false, {
        set: setId,
      });
    }
    // a plugin went its own way above: this is a server or a skill
    const kind = params.kind;
    const { column, found, offered } = await this.offered(setId, { ...params, kind });
    // a read above may have let another act start
    this.refuseWhileRunning(setId);
    // AR-S4d — a server an agent lets go keeps its definition here, so turning it on again is one click
    const letsGo = params.kind === "mcp-server" && params.act === "remove";
    if (letsGo && found.row.definition !== undefined && found.row.kept !== true)
      await this.opts.store?.keep(setId, found.row.name, found.row.definition);
    // AR-S4d2 — a skill that is a folder of the agent's own moves to the profile's folder: the profile keeps it
    const keepsSkill =
      params.kind === "skill" &&
      params.act === "remove" &&
      found.holding.linkTarget === undefined &&
      this.opts.store !== undefined;
    const folder = keepsSkill ? join(this.opts.store!.libraryOf(setId), found.row.name) : undefined;
    const { entry, receipt } = await this.touching(
      setId,
      params.provider,
      params.kind,
      found.row.name,
      () =>
        this.runAct(
          setId,
          {
            provider: params.provider,
            label: column.label,
            kind: params.kind,
            item: params.id,
            name: found.row.name,
            act: params.act,
            runs: offered.runs,
          },
          {
            providerId: params.provider,
            profileId: column.profileId,
            target: { kind: params.kind, id: params.id },
            act: params.act,
            ...(folder !== undefined ? { folder } : {}),
          },
        ),
    );
    if (letsGo && receipt.status === "changed")
      await this.remember(setId, () =>
        this.opts.store?.take(setId, params.provider, found.row.name),
      );
    // every cell says what the agents hold now: a read that began before the act finished cannot
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return { run: projectRun(entry), receipt };
  }

  /**
   * AR-S4e — an act on a plugin its agent holds, as the agent offered it in
   * the last read: its switch, its update, its removal (keeping its data, or
   * with it). A plugin is the agent's alone, so nothing of the profile's own
   * changes with it; the whole profile is read again after, since its servers
   * and skills come and go with it.
   */
  private async actOnPlugin(params: AgentsExtensionsActParams): Promise<AgentsExtensionsActResult> {
    const setId = params.set;
    if (params.values !== undefined) {
      throw new RpcCallError("PRECONDITION_FAILED", "a plugin reads no values", false, {
        set: setId,
      });
    }
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const plugin = lens.plugins[params.provider]?.find((candidate) => candidate.id === params.id);
    if (plugin === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `${column.label} does not hold ${params.id} in this Agent Profile`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    const offered = plugin.acts?.find((candidate) => candidate.act === params.act);
    if (offered === undefined) {
      const why = plugin.unavailable?.find((candidate) => candidate.act === params.act);
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} offers no ${params.act} for ${plugin.name} here${why !== undefined ? `: ${why.message}` : ""}`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    this.refuseTerminal(offered, setId, params.provider);
    // a read above may have let another act start
    this.refuseWhileRunning(setId);
    const { entry, receipt } = await this.runAct(
      setId,
      {
        provider: params.provider,
        label: column.label,
        kind: "plugin",
        item: plugin.id,
        name: plugin.name,
        act: params.act,
        runs: offered.runs,
      },
      {
        providerId: params.provider,
        profileId: column.profileId,
        target: { kind: "plugin", id: plugin.id },
        act: params.act,
      },
    );
    await this.afterPluginAct(setId, column);
    return { run: projectRun(entry), receipt };
  }

  /**
   * AR-S4e2 — an act on a marketplace its agent holds (its catalog fetched
   * again, its removal), as the agent offered it in the last read; or a
   * marketplace added from a source a person gave, planned against what the
   * agent holds. The profile and the agent's catalog are read again after.
   */
  private async actOnMarketplace(
    params: AgentsExtensionsActParams,
  ): Promise<AgentsExtensionsActResult> {
    const setId = params.set;
    if (params.values !== undefined) {
      throw new RpcCallError("PRECONDITION_FAILED", "a marketplace reads no values", false, {
        set: setId,
      });
    }
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    let offered: AgentExtensionAct;
    let name: string;
    if (params.act === "add") {
      if (params.source === undefined) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "a marketplace is added from its source",
          false,
          {
            set: setId,
          },
        );
      }
      offered = await this.sourceOffer(lens, column, "marketplace", params.source);
      name = params.source;
    } else {
      const market = lens.marketplaces[params.provider]?.find(
        (candidate) => candidate.id === params.id,
      );
      if (market === undefined) {
        throw new RpcCallError(
          "NOT_FOUND",
          `${column.label} has no marketplace ${params.id} in this Agent Profile`,
          false,
          { set: setId, provider: params.provider },
        );
      }
      const act = market.acts?.find((candidate) => candidate.act === params.act);
      if (act === undefined) {
        const why = market.unavailable?.find((candidate) => candidate.act === params.act);
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `${column.label} offers no ${params.act} for ${market.name} here${why !== undefined ? `: ${why.message}` : ""}`,
          false,
          { set: setId, provider: params.provider },
        );
      }
      offered = act;
      name = market.name;
    }
    this.refuseTerminal(offered, setId, params.provider);
    this.refuseWhileRunning(setId);
    const { entry, receipt } = await this.runAct(
      setId,
      {
        provider: params.provider,
        label: column.label,
        kind: "marketplace",
        item: params.id,
        name,
        act: params.act,
        runs: offered.runs,
      },
      {
        providerId: params.provider,
        profileId: column.profileId,
        target: { kind: "marketplace", id: params.id },
        act: params.act,
        ...(params.source !== undefined ? { source: params.source } : {}),
      },
    );
    await this.afterPluginAct(setId, column);
    return { run: projectRun(entry), receipt };
  }

  /**
   * AR-S4e2 — an install: a plugin the agent's catalog listed at the last read
   * of it here, with the install its agent offered; or one from a source a
   * person gave, for an agent that takes one. The profile and the agent's
   * catalog are read again after.
   */
  private async install(params: AgentsExtensionsActParams): Promise<AgentsExtensionsActResult> {
    const setId = params.set;
    if (params.values !== undefined) {
      throw new RpcCallError("PRECONDITION_FAILED", "an install reads no values", false, {
        set: setId,
      });
    }
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const { offered, name } = await this.installOffer(lens, column, params);
    this.refuseTerminal(offered, setId, params.provider);
    this.refuseWhileRunning(setId);
    const { entry, receipt } = await this.runAct(
      setId,
      {
        provider: params.provider,
        label: column.label,
        kind: "plugin",
        item: params.id,
        name,
        act: "install",
        runs: offered.runs,
      },
      {
        providerId: params.provider,
        profileId: column.profileId,
        target: { kind: "plugin", id: params.id },
        act: "install",
        ...(params.source !== undefined ? { source: params.source } : {}),
      },
    );
    await this.afterPluginAct(setId, column);
    return { run: projectRun(entry), receipt };
  }

  /**
   * The install an agent offers for a plugin its catalog listed at the last
   * read here (read now when there is none), or for a source a person gave —
   * or the door's refusal in the agent's words.
   */
  private async installOffer(
    lens: Frame,
    column: AgentExtensionColumn,
    params: { set: string; provider: string; id: string; source?: string | undefined },
  ): Promise<{ offered: AgentExtensionAct; name: string }> {
    const setId = params.set;
    if (params.source !== undefined) {
      return {
        offered: await this.sourceOffer(lens, column, "plugin", params.source),
        name: params.source,
      };
    }
    const catalog =
      this.catalogs.get(setId)?.get(params.provider) ?? (await this.readCatalog(setId, column));
    const listed = catalog.plugins.find((candidate) => candidate.id === params.id);
    if (listed === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `no marketplace ${column.label} knows lists ${params.id} in this Agent Profile`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    if (listed.install === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        listed.held !== undefined
          ? `${column.label} already has ${listed.name} in this Agent Profile`
          : `${column.label} offers no install for ${listed.name} here${listed.unavailable !== undefined ? `: ${listed.unavailable.message}` : ""}`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    return { offered: listed.install, name: listed.name };
  }

  /**
   * What an agent would run for a source a person gave — an install from it,
   * or a marketplace's add — planned against what the last read found the
   * agent holding (never a read of its own: reading some agents starts one).
   */
  private async sourceOffer(
    lens: Frame,
    column: AgentExtensionColumn,
    kind: "plugin" | "marketplace",
    source: string,
  ): Promise<AgentExtensionAct> {
    const plan = await this.sourcePlan(lens, column, kind, source);
    if (plan === undefined) {
      throw new RpcCallError(
        "UNAVAILABLE",
        `${column.label}'s ${kind === "plugin" ? "install" : "marketplace add"} could not be planned`,
        true,
        { provider: column.provider },
      );
    }
    if (!plan.available) {
      throw new RpcCallError("PRECONDITION_FAILED", plan.message, false, {
        provider: column.provider,
        reason: plan.reason,
      });
    }
    return actOf(plan, this.opts.home)!;
  }

  /** The adapter's plan for a source, against the last read; undefined when it could not plan. */
  private async sourcePlan(
    lens: Frame,
    column: AgentExtensionColumn,
    kind: "plugin" | "marketplace",
    source: string,
  ): Promise<ExtensionActPlan | undefined> {
    try {
      const plans = await this.opts.runtime.extensionActPlans(
        column.provider,
        column.profileId,
        heldItems(lens, column.provider),
        undefined,
        undefined,
        {
          sources: kind === "plugin" ? { plugins: [source] } : { marketplaces: [source] },
          only: true,
        },
      );
      if (!Array.isArray(plans)) return undefined;
      return plans.find(
        (candidate) =>
          candidate.act === (kind === "plugin" ? "install" : "add") &&
          candidate.target.kind === kind &&
          candidate.target.id === source,
      );
    } catch (error) {
      this.logger.warn("fieldd.agents.extension_plans_failed", "Planning a source failed", {
        provider: column.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  /** An act the person answers in a terminal runs on `agents.extensions.terminal`, never here. */
  private refuseTerminal(offered: AgentExtensionAct, setId: string, provider: string): void {
    if (offered.terminal !== true) return;
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      `${offered.runs} runs in a terminal the person answers`,
      false,
      { set: setId, provider, reason: "terminal" },
    );
  }

  /**
   * After an act on a plugin or a marketplace: the profile read again, and the
   * agent's catalog too when one was read here (what it lists as installed and
   * newer has moved with it).
   */
  private async afterPluginAct(setId: string, column: AgentExtensionColumn): Promise<void> {
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    if (this.catalogs.get(setId)?.has(column.provider) === true) {
      await this.readCatalog(setId, column, true).catch((error: unknown) =>
        this.logger.warn("fieldd.agents.extension_catalog_failed", "A catalog read failed", {
          set: setId,
          provider: column.provider,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  /**
   * `agents.extensions.catalog` (AR-S4e2): what one agent of the profile could
   * install, read from the catalogs it already fetched — a read, nothing is
   * fetched — each listed plugin with the agent's own install or why not.
   */
  async catalog(params: AgentsExtensionsCatalogParams): Promise<AgentsExtensionsCatalogResult> {
    requireVisible(this.opts.catalog, params.provider, "browse its plugins");
    const lens = this.lenses.get(params.set) ?? (await this.read(params.set));
    const column = this.columnIn(lens, params.set, params.provider);
    return await this.readCatalog(params.set, column, true);
  }

  /**
   * `agents.extensions.check` (AR-S4e2): "Check for updates" — the agent's own
   * fetch of each of its catalogs it fetches itself, one run on the frames,
   * then the profile and the catalog read again. Nothing else is changed by
   * VibeField; an agent whose fetch also updates what it installed from there
   * (the act says so beforehand) does that itself.
   */
  async check(params: AgentsExtensionsCheckParams): Promise<AgentsExtensionsCheckResult> {
    requireVisible(this.opts.catalog, params.provider, "check its plugins for updates");
    const setId = params.set;
    this.refuseWhileRunning(setId);
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const fetches = (lens.marketplaces[params.provider] ?? []).flatMap((market) => {
      const act = market.acts?.find(
        (candidate) => candidate.act === "update" && candidate.terminal !== true,
      );
      return act === undefined ? [] : [{ market, act }];
    });
    this.refuseWhileRunning(setId);
    const one = fetches.length === 1 ? fetches[0] : undefined;
    const { entry, receipt } = await this.runActs(
      setId,
      {
        provider: params.provider,
        label: column.label,
        kind: "marketplace",
        item: one?.market.id ?? "*",
        name: one?.market.name ?? `${column.label}'s catalogs`,
        act: "update",
        runs:
          fetches.length === 0
            ? `${column.label}'s catalogs, read again`
            : fetches.map((fetch) => fetch.act.runs).join(" · "),
      },
      async (act, say) => {
        const receipts: AgentExtensionReceipt[] = [];
        for (const fetch of fetches) {
          const done = await act(
            {
              providerId: params.provider,
              profileId: column.profileId,
              target: { kind: "marketplace", id: fetch.market.id },
              act: "update",
            },
            { shows: one !== undefined },
          );
          if (one === undefined) say(`${fetch.market.name}: ${done.message}`);
          receipts.push(done);
        }
        return checkReceipt(column.label, receipts, this.now().toISOString());
      },
    );
    const checks = this.checked.get(setId) ?? new Map<string, string>();
    checks.set(params.provider, this.now().toISOString());
    this.checked.set(setId, checks);
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    const catalog = await this.readCatalog(setId, column, true);
    return {
      run: projectRun(entry),
      receipt,
      updates: catalog.plugins.filter((plugin) => plugin.newer === true).length,
    };
  }

  /**
   * `agents.extensions.planSource` (AR-S4e2): what the agent would run for a
   * source a person is typing — an install from it, or a marketplace's add —
   * planned against the last read: the form's "Runs". A read.
   */
  async planSource(
    params: AgentsExtensionsPlanSourceParams,
  ): Promise<AgentsExtensionsPlanSourceResult> {
    requireVisible(this.opts.catalog, params.provider, "plan what it would run");
    const lens = this.lenses.get(params.set) ?? (await this.read(params.set));
    const column = this.columnIn(lens, params.set, params.provider);
    const plan = await this.sourcePlan(lens, column, params.kind, params.source);
    if (plan === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} takes no source like that`,
        false,
        { provider: params.provider },
      );
    }
    return { offer: offerOf(plan, this.opts.home) };
  }

  /** One agent's plugin catalog read now, projected with its installs, and kept for the profile's frames. */
  private async readCatalog(
    setId: string,
    column: AgentExtensionColumn,
    fresh = false,
  ): Promise<AgentsExtensionsCatalogResult> {
    const result = await this.opts.runtime.extensionCatalog(
      column.provider,
      column.profileId,
      fresh ? { fresh: true } : undefined,
    );
    const readAt = this.now().toISOString();
    const checkedAt = this.checked.get(setId)?.get(column.provider);
    const kept = this.catalogs.get(setId) ?? new Map<string, AgentsExtensionsCatalogResult>();
    if ("status" in result) {
      kept.delete(column.provider);
      return {
        set: setId,
        provider: column.provider,
        label: column.label,
        failure: { status: result.status, message: result.message, retryable: result.retryable },
        marketplaces: [],
        plugins: [],
        ...(checkedAt !== undefined ? { checkedAt } : {}),
      };
    }
    const lens = this.lenses.get(setId);
    let plans: ExtensionActPlan[] = [];
    try {
      const sources = (result.suggested ?? []).flatMap((suggestion) =>
        suggestion.source === undefined ? [] : [suggestion.source],
      );
      const answer = await this.opts.runtime.extensionActPlans(
        column.provider,
        column.profileId,
        lens === undefined ? [] : heldItems(lens, column.provider),
        undefined,
        undefined,
        {
          installs: result.plugins,
          ...(sources.length > 0 ? { sources: { marketplaces: sources } } : {}),
          only: true,
        },
      );
      if (Array.isArray(answer)) plans = answer;
    } catch (error) {
      // no installs is a safe answer: the list stays one to read
      this.logger.warn("fieldd.agents.extension_plans_failed", "Planning installs failed", {
        provider: column.provider,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const projected = projectCatalog({
      set: setId,
      provider: column.provider,
      label: column.label,
      readAt,
      catalog: result,
      plans,
      ...(checkedAt !== undefined ? { checkedAt } : {}),
      home: this.opts.home,
    });
    if (this.disposed) return projected;
    kept.set(column.provider, projected);
    this.catalogs.set(setId, kept);
    // the plugin rows say what it lists newer now
    if (lens !== undefined) this.emit(setId, this.frameOf(setId, lens));
    return projected;
  }

  /**
   * AR-S4d — an act `add`: the row named `id` turned on for an agent that
   * holds none of it, by that agent's own add, from the row's definition. The
   * values it reads are kept first (those given here, and those kept before);
   * the definition is kept too, so the profile has it whoever lets it go.
   */
  private async turnOn(params: AgentsExtensionsActParams): Promise<AgentsExtensionsActResult> {
    const setId = params.set;
    if (params.kind === "skill") {
      if (params.values !== undefined) {
        throw new RpcCallError("PRECONDITION_FAILED", "a skill reads no values", false, {
          set: setId,
        });
      }
      return await this.turnOnSkill(params);
    }
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const row = lens.servers.find((candidate) => candidate.name === params.id);
    if (row === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `this Agent Profile has no server named ${params.id}`,
        false,
        {
          set: setId,
        },
      );
    }
    const offer = row.offers?.[params.provider];
    if (row.definition === undefined || offer?.act === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} cannot take ${row.name} here${offer?.unavailable !== undefined ? `: ${offer.unavailable.message}` : ""}`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    const definition = definitionOf(row.definition);
    await this.keepValues(setId, row.name, definition, params.values ?? {}, lens.values ?? []);
    this.refuseWhileRunning(setId);
    if (row.kept !== true) await this.opts.store?.keep(setId, row.name, definition);
    const runs = offer.act.runs;
    const { entry, receipt } = await this.touching(
      setId,
      params.provider,
      "mcp-server",
      row.name,
      () =>
        this.runAct(
          setId,
          {
            provider: params.provider,
            label: column.label,
            kind: "mcp-server",
            item: row.name,
            name: row.name,
            act: "add",
            runs,
          },
          {
            providerId: params.provider,
            profileId: column.profileId,
            target: { kind: "mcp-server", id: row.name },
            act: "add",
            definition,
          },
        ),
    );
    if (receipt.status === "changed") await this.gave(setId, params.provider, row.name, definition);
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return { run: projectRun(entry), receipt };
  }

  /**
   * `agents.extensions.add` (AR-S4d's Add server): the definition kept once for
   * the profile, with the values it reads, then each named agent's own add in
   * turn, one run each on the frames — no other act between two — and the
   * profile read again once at the end.
   */
  async add(params: AgentsExtensionsAddParams): Promise<AgentsExtensionsAddResult> {
    const setId = params.set;
    for (const provider of params.agents)
      requireVisible(this.opts.catalog, provider, "turn on a server for it");
    this.refuseWhileRunning(setId);
    const definition = this.travelling(params.name, params.definition);
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    if (lens.servers.some((row) => row.name === params.name)) {
      throw new RpcCallError(
        "CONFLICT",
        `this Agent Profile already has a server named ${params.name}`,
        false,
        { set: setId },
      );
    }
    const columns = [...new Set(params.agents)].map((provider) =>
      this.columnIn(lens, setId, provider),
    );
    await this.keepValues(setId, params.name, definition, params.values ?? {}, lens.values ?? []);
    this.refuseWhileRunning(setId);
    await this.opts.store?.keep(setId, params.name, definition);
    this.adding.set(setId, params.name);
    const receipts: AgentsExtensionsAddResult["receipts"] = [];
    try {
      for (const column of columns) {
        const runs = await this.addLine(column, params.name, definition);
        const { receipt } = await this.touching(
          setId,
          column.provider,
          "mcp-server",
          params.name,
          () =>
            this.runAct(
              setId,
              {
                provider: column.provider,
                label: column.label,
                kind: "mcp-server",
                item: params.name,
                name: params.name,
                act: "add",
                // what the agent's own add will run, as a person reads it (puppeteer plans it again as it runs)
                runs,
              },
              {
                providerId: column.provider,
                profileId: column.profileId,
                target: { kind: "mcp-server", id: params.name },
                act: "add",
                definition,
              },
            ),
        );
        receipts.push({ provider: column.provider, receipt });
        if (receipt.status === "changed")
          await this.gave(setId, column.provider, params.name, definition);
      }
    } finally {
      this.adding.delete(setId);
    }
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return { receipts };
  }

  /**
   * AR-S4d2 — an act `add` on a skill: the row named `id` given to an agent
   * that holds none of it, as a link to its one copy (Codex: the copy moves to
   * the shared folder). A copy that is still another agent's own folder moves
   * to the profile's folder first, linked back, in the same run.
   */
  private async turnOnSkill(params: AgentsExtensionsActParams): Promise<AgentsExtensionsActResult> {
    const setId = params.set;
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const row = lens.skills.find((candidate) => candidate.name === params.id);
    if (row === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `this Agent Profile has no skill named ${params.id}`,
        false,
        { set: setId },
      );
    }
    const offer = row.offers?.[params.provider];
    const copy = this.copies.get(setId)?.get(row.name);
    if (offer?.act === undefined || copy === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} cannot take ${row.name} here${offer?.unavailable !== undefined ? `: ${offer.unavailable.message}` : ""}`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    this.refuseWhileRunning(setId);
    const shares = sharesFolder(offer.act);
    const { entry, receipt } = await this.runActs(
      setId,
      {
        provider: params.provider,
        label: column.label,
        kind: "skill",
        item: row.name,
        name: row.name,
        act: "add",
        runs: offer.act.runs,
      },
      (act, say) => this.giveSkill(setId, lens, row, copy, column, shares, act, say),
    );
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return { run: projectRun(entry), receipt };
  }

  /**
   * `agents.extensions.addSkill` (AR-S4d2's Add skill): the folder copied into
   * the profile's skills folder under its own name, then each named agent given
   * it in turn, one run each on the frames — no other act between two — and
   * the profile read again once at the end.
   */
  async addSkill(params: AgentsExtensionsAddSkillParams): Promise<AgentsExtensionsAddSkillResult> {
    const setId = params.set;
    for (const provider of params.agents)
      requireVisible(this.opts.catalog, provider, "give it a skill");
    this.refuseWhileRunning(setId);
    const store = this.requireStore(setId);
    const source = await store.inspectSkill(setId, params.from);
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    if (lens.skills.some((row) => row.name === source.name)) {
      throw new RpcCallError(
        "CONFLICT",
        `this Agent Profile already has a skill named ${source.name}`,
        false,
        { set: setId, reason: "taken" },
      );
    }
    const columns = [...new Set(params.agents)].map((provider) =>
      this.columnIn(lens, setId, provider),
    );
    this.refuseWhileRunning(setId);
    const from = await store.keepSkill(setId, source);
    const copy: SkillCopy = { folder: from, from, kept: true };
    this.adding.set(setId, source.name);
    const receipts: AgentsExtensionsAddSkillResult["receipts"] = [];
    try {
      for (const column of columns) {
        const plan = await this.skillPlan(column, source.name, from);
        const offer = plan === undefined ? undefined : offerOf(plan, this.opts.home).act;
        const { receipt } = await this.runActs(
          setId,
          {
            provider: column.provider,
            label: column.label,
            kind: "skill",
            item: source.name,
            name: source.name,
            act: "add",
            runs: offer?.runs ?? `${column.label}'s link to ${source.name}`,
          },
          (act, say) =>
            this.giveSkill(
              setId,
              lens,
              { name: source.name, cells: {} },
              copy,
              column,
              offer !== undefined && sharesFolder(offer),
              act,
              say,
            ),
        );
        receipts.push({ provider: column.provider, receipt });
      }
    } finally {
      this.adding.delete(setId);
    }
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return { name: source.name, receipts };
  }

  /**
   * `agents.extensions.planSkill`: the folder a person named, read before
   * anything is copied — its name, what it does, where it would be kept — and
   * what each of the profile's agents would run to take it.
   */
  async planSkill(
    params: AgentsExtensionsPlanSkillParams,
  ): Promise<AgentsExtensionsPlanSkillResult> {
    const setId = params.set;
    const store = this.requireStore(setId);
    const source = await store.inspectSkill(setId, params.from);
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    if (lens.skills.some((row) => row.name === source.name)) {
      throw new RpcCallError(
        "CONFLICT",
        `this Agent Profile already has a skill named ${source.name}`,
        false,
        { set: setId, reason: "taken" },
      );
    }
    const from = join(store.libraryOf(setId), source.name);
    const offers: AgentsExtensionsPlanSkillResult["offers"] = {};
    await Promise.all(
      lens.agents.map(async (column) => {
        if (column.failure !== undefined) {
          offers[column.provider] = {
            unavailable: { reason: "unread", message: column.failure.message },
          };
          return;
        }
        const plan = await this.skillPlan(column, source.name, from);
        if (plan !== undefined) offers[column.provider] = offerOf(plan, this.opts.home);
      }),
    );
    return {
      name: source.name,
      ...(source.description !== undefined ? { description: source.description } : {}),
      folder: abbreviateHome(from, this.opts.home),
      offers,
    };
  }

  /**
   * `agents.extensions.plan`: what an Add would run on each of the profile's
   * agents — or why an agent cannot take the server — before anything is kept.
   */
  async plan(params: AgentsExtensionsPlanParams): Promise<AgentsExtensionsPlanResult> {
    const setId = params.set;
    const definition = this.travelling(params.name, params.definition);
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const row = lens.servers.find((candidate) => candidate.name === params.name);
    const offers: AgentsExtensionsPlanResult["offers"] = {};
    await Promise.all(
      lens.agents.map(async (column) => {
        if (column.failure !== undefined) {
          offers[column.provider] = {
            unavailable: { reason: "unread", message: column.failure.message },
          };
          return;
        }
        if (row?.cells[column.provider] !== undefined) {
          offers[column.provider] = {
            unavailable: {
              reason: "held",
              message: `${column.label} already has a server named ${params.name}`,
            },
          };
          return;
        }
        try {
          const plans = await this.opts.runtime.extensionActPlans(
            column.provider,
            column.profileId,
            [],
            [{ name: params.name, definition }],
          );
          const plan = Array.isArray(plans)
            ? plans.find((candidate) => candidate.act === "add")
            : undefined;
          if (plan !== undefined) offers[column.provider] = offerOf(plan, this.opts.home);
        } catch (error) {
          this.logger.warn("fieldd.agents.extension_plans_failed", "Planning an add failed", {
            provider: column.provider,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }),
    );
    return { offers };
  }

  /**
   * `agents.extensions.signIn`: the agent's own sign-in to one of its remote
   * servers, as its agent offered it in the last read, in a pane on the floor.
   * The caller gets the pane's ticket; the run rides the profile's frames until
   * the pane ends, then the receipt. One act at a time per profile, this too.
   */
  async signIn(
    params: AgentsExtensionsSignInParams,
    principal: GrantPrincipal,
  ): Promise<AgentsExtensionsSignInResult> {
    requireVisible(this.opts.catalog, params.provider, "sign in to its servers");
    const panes = this.opts.panes;
    if (panes === undefined) {
      throw new RpcCallError(
        "UNAVAILABLE",
        "agent terminals are not hosted: this daemon lends no terminal floor",
        false,
        { service: "agents", state: "no-terminal-host" },
      );
    }
    const setId = params.set;
    this.refuseWhileRunning(setId);
    const request = { ...params, kind: "mcp-server" as const, act: "sign-in" as const };
    const { column, found, offered } = await this.offered(setId, request);
    this.refuseWhileRunning(setId);
    const started = await this.opts.runtime.startExtensionAct({
      providerId: params.provider,
      profileId: column.profileId,
      target: { kind: "mcp-server", id: params.id },
      act: "sign-in",
    });
    if (!("runtimeSessionId" in started)) {
      // puppeteer read the agent again and it no longer offers this, or its login would not start
      throw new RpcCallError(
        started.status === "unavailable" ? "PRECONDITION_FAILED" : "UNAVAILABLE",
        `${column.label}'s sign-in to ${found.row.name} did not start: ${started.message}`,
        started.status !== "unavailable",
        { set: setId, provider: params.provider },
      );
    }
    const sessionId = started.runtimeSessionId;
    let terminal: TerminalCreateOpenResult;
    try {
      terminal = panes.open(sessionId, principal);
    } catch (error) {
      // a pane no ticket can reach is a login nobody could finish: it ends here
      await panes.close(sessionId).catch(() => undefined);
      throw error;
    }
    const entry: RunEntry = {
      id: randomUUID(),
      provider: params.provider,
      label: column.label,
      kind: "mcp-server",
      item: params.id,
      name: found.row.name,
      act: "sign-in",
      runs: offered.runs,
      state: "running",
      startedAt: started.startedAt,
      raw: "",
      dropped: false,
      sessionId,
    };
    const timer = setTimeout(
      () => void this.settleSignIn(sessionId, undefined),
      this.opts.signInWaitMs ?? SIGN_IN_WAIT_MS,
    );
    timer.unref?.();
    this.runs.set(setId, entry);
    this.signIns.set(sessionId, { setId, started, entry, timer });
    this.publishRun(setId);
    this.logger.info("fieldd.agents.extension_sign_in", "A server's sign-in pane opened", {
      set: setId,
      provider: params.provider,
      sessionId,
    });
    this.settleEarlyExit(panes, sessionId);
    return { run: projectRun(entry), terminal };
  }

  /**
   * `agents.extensions.terminal` (AR-S4e2): an act whose plan runs in a
   * terminal the person answers — an install that asks for values or consent,
   * an update that asks again, a switch that asks consent — in a pane on the
   * floor, as a server's sign-in is: the caller's ticket, the run on the
   * frames until the pane ends, then the receipt, the profile and the agent's
   * catalog read again.
   */
  async terminal(
    params: AgentsExtensionsTerminalParams,
    principal: GrantPrincipal,
  ): Promise<AgentsExtensionsTerminalResult> {
    requireVisible(this.opts.catalog, params.provider, "run its act in a terminal");
    const panes = this.opts.panes;
    if (panes === undefined) {
      throw new RpcCallError(
        "UNAVAILABLE",
        "agent terminals are not hosted: this daemon lends no terminal floor",
        false,
        { service: "agents", state: "no-terminal-host" },
      );
    }
    const setId = params.set;
    this.refuseWhileRunning(setId);
    if (params.source !== undefined && params.source !== params.id) {
      throw new RpcCallError("PRECONDITION_FAILED", "a source is its own id", false, {
        set: setId,
      });
    }
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = this.columnIn(lens, setId, params.provider);
    const { offered, name } = await this.terminalOffer(lens, column, params);
    if (offered.terminal !== true) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${offered.runs} runs without a terminal: ask agents.extensions.act`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    this.refuseWhileRunning(setId);
    const started = await this.opts.runtime.startExtensionAct({
      providerId: params.provider,
      profileId: column.profileId,
      target: { kind: params.kind, id: params.id },
      act: params.act,
      ...(params.source !== undefined ? { source: params.source } : {}),
    });
    if (!("runtimeSessionId" in started)) {
      // puppeteer read the agent again and it no longer offers this, or the terminal would not start
      throw new RpcCallError(
        started.status === "unavailable" ? "PRECONDITION_FAILED" : "UNAVAILABLE",
        `${offered.runs} did not start: ${started.message}`,
        started.status !== "unavailable",
        { set: setId, provider: params.provider },
      );
    }
    const sessionId = started.runtimeSessionId;
    let terminal: TerminalCreateOpenResult;
    try {
      terminal = panes.open(sessionId, principal);
    } catch (error) {
      // a pane no ticket can reach is an act nobody could answer: it ends here
      await panes.close(sessionId).catch(() => undefined);
      throw error;
    }
    const entry: RunEntry = {
      id: randomUUID(),
      provider: params.provider,
      label: column.label,
      kind: params.kind,
      item: params.id,
      name,
      act: params.act,
      runs: started.display,
      state: "running",
      startedAt: started.startedAt,
      raw: "",
      dropped: false,
      sessionId,
    };
    const timer = setTimeout(
      () => void this.settleSignIn(sessionId, undefined),
      this.opts.signInWaitMs ?? SIGN_IN_WAIT_MS,
    );
    timer.unref?.();
    this.runs.set(setId, entry);
    this.signIns.set(sessionId, { setId, started, entry, timer });
    this.publishRun(setId);
    this.logger.info("fieldd.agents.extension_terminal", "An extension act's pane opened", {
      set: setId,
      provider: params.provider,
      act: params.act,
      sessionId,
    });
    this.settleEarlyExit(panes, sessionId);
    return { run: projectRun(entry), terminal };
  }

  /** Item 81 — a pane registered above after its birth answered may already have ended (`ExtensionSignInPanes.exited`).
   * Asked in the registration's own turn, so each exit is settled once, and settled in a turn of its own, as the
   * floor's event would have been one read later: settled in the registration's turn, the pane's close (its birth
   * forgotten, its husk terminated) would begin before the door had handed out the ticket to it. */
  private settleEarlyExit(panes: ExtensionSignInPanes, sessionId: string): void {
    const exited = panes.exited(sessionId);
    if (exited !== undefined) setImmediate(() => void this.handleTerminalExit(exited));
  }

  /** The act a terminal door runs, as the agent offered it in the last read (or its catalog's) — or the refusal. */
  private async terminalOffer(
    lens: Frame,
    column: AgentExtensionColumn,
    params: AgentsExtensionsTerminalParams,
  ): Promise<{ offered: AgentExtensionAct; name: string }> {
    const setId = params.set;
    const refuse = (name: string, why?: string): never => {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} offers no ${params.act} for ${name} here${why !== undefined ? `: ${why}` : ""}`,
        false,
        { set: setId, provider: params.provider },
      );
    };
    if (params.kind === "plugin" && params.act === "install") {
      return await this.installOffer(lens, column, params);
    }
    if (params.kind === "marketplace" && params.act === "add") {
      if (params.source === undefined) return refuse(params.id);
      return {
        offered: await this.sourceOffer(lens, column, "marketplace", params.source),
        name: params.source,
      };
    }
    if (params.kind === "plugin" || params.kind === "marketplace") {
      const rows = params.kind === "plugin" ? lens.plugins : lens.marketplaces;
      const found = rows[params.provider]?.find((candidate) => candidate.id === params.id);
      if (found === undefined) {
        throw new RpcCallError(
          "NOT_FOUND",
          `${column.label} does not hold ${params.id} in this Agent Profile`,
          false,
          { set: setId, provider: params.provider },
        );
      }
      const act = found.acts?.find((candidate) => candidate.act === params.act);
      if (act === undefined) {
        return refuse(
          found.name,
          found.unavailable?.find((candidate) => candidate.act === params.act)?.message,
        );
      }
      return { offered: act, name: found.name };
    }
    const { found, offered } = await this.offered(setId, { ...params, kind: params.kind });
    return { offered, name: found.row.name };
  }

  /**
   * The floor's exit facts: a sign-in's pane ended (the person finished, or
   * cancelled — `requestedTermination`), or one whose wait ran out finally
   * did. True when the pane was a sign-in's.
   */
  async handleTerminalExit(event: SessionExitedEvent): Promise<boolean> {
    if (this.signIns.has(event.sessionId)) {
      await this.settleSignIn(event.sessionId, {
        exitCode: event.exitCode,
        // the floor names who asked for an end (a Cancel's terminate); a pane that ended itself has none
        stopped: event.requestedTermination !== null,
      });
      return true;
    }
    const setId = this.waitedOut.get(event.sessionId);
    if (setId === undefined) return false;
    this.waitedOut.delete(event.sessionId);
    await this.closePane(event.sessionId);
    // a sign-in finished after its wait ran out: the cells say so now
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
    return true;
  }

  /**
   * `agents.extensions.subscribe`: the last read as the snapshot — or, before
   * the first, the profile's agents with `reading: true`, the read under way
   * and its frame to follow.
   */
  async subscribe(
    setId: string,
    emit: (frame: Frame) => void,
  ): Promise<{ snapshot: Frame; dispose: () => void }> {
    const known = this.lenses.get(setId);
    const snapshot = this.frameOf(setId, known ?? (await this.placeholder(setId)));
    const listeners = this.subscribers.get(setId) ?? new Set<(frame: Frame) => void>();
    this.subscribers.set(setId, listeners);
    listeners.add(emit);
    if (known === undefined) this.readInBackground(setId);
    return {
      snapshot,
      dispose: () => {
        listeners.delete(emit);
        if (listeners.size === 0) this.subscribers.delete(setId);
      },
    };
  }

  /**
   * The registry changed: a profile's agents may have. Every kept read is
   * dropped; a profile someone is watching is read again, and one that no
   * longer exists is simply no longer read.
   */
  profilesChanged(): void {
    this.lenses.clear();
    this.catalogs.clear();
    for (const setId of this.subscribers.keys()) this.readInBackground(setId);
  }

  dispose(): void {
    this.disposed = true;
    for (const tick of this.ticks.values()) clearTimeout(tick);
    this.ticks.clear();
    // an open pane outlives fieldd, as a profile login's does; nothing settles it now
    for (const signIn of this.signIns.values()) clearTimeout(signIn.timer);
    this.signIns.clear();
    this.waitedOut.clear();
    this.subscribers.clear();
    this.lenses.clear();
    this.catalogs.clear();
    this.checked.clear();
  }

  /** A profile's frame: its lens, what its agents' catalogs say of it, and its act while one runs or the last that did. */
  private frameOf(setId: string, lens: Frame): Frame {
    const run = this.runs.get(setId);
    const annotated = annotateLens(
      lens,
      this.catalogs.get(setId) ?? new Map(),
      this.checked.get(setId) ?? new Map(),
    );
    return run === undefined ? annotated : { ...annotated, run: projectRun(run) };
  }

  /** The holding an act names, and the act its agent offered on it in the last read — or the door's refusal. */
  private async offered(
    setId: string,
    params: {
      provider: string;
      kind: "mcp-server" | "skill";
      id: string;
      act: AgentExtensionAct["act"];
    },
  ): Promise<{
    column: AgentExtensionColumn;
    found: { row: AgentExtensionRow; holding: AgentExtensionHolding };
    offered: AgentExtensionAct;
  }> {
    const lens = this.lenses.get(setId) ?? (await this.read(setId));
    const column = lens.agents.find((candidate) => candidate.provider === params.provider);
    if (column === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `${params.provider} is not in this Agent Profile`,
        false,
        {
          set: setId,
          provider: params.provider,
        },
      );
    }
    const rows = params.kind === "mcp-server" ? lens.servers : lens.skills;
    let found: { row: AgentExtensionRow; holding: AgentExtensionHolding } | undefined;
    for (const row of rows) {
      const holding = row.cells[params.provider]?.find((candidate) => candidate.id === params.id);
      if (holding !== undefined) {
        found = { row, holding };
        break;
      }
    }
    if (found === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `${column.label} does not hold ${params.id} in this Agent Profile`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    const offered = found.holding.acts?.find((candidate) => candidate.act === params.act);
    if (offered === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${column.label} offers no ${params.act} for ${found.row.name} here`,
        false,
        { set: setId, provider: params.provider },
      );
    }
    return { column, found, offered };
  }

  /**
   * One agent given a skill, inside a run: its copy moved to the profile's
   * folder first when it is still another agent's own (and linked back there),
   * or copied there when another profile keeps it, then the agent's link. An
   * agent that reads a person's skills only from a folder every profile shares
   * (Codex) takes the copy there (`shares`), and its own switch then turns it
   * off in the other profiles.
   */
  private async giveSkill(
    setId: string,
    lens: Frame,
    row: Pick<AgentExtensionRow, "name" | "cells">,
    copy: SkillCopy,
    column: AgentExtensionColumn,
    shares: boolean,
    act: ActRunner,
    say: (line: string) => void,
  ): Promise<AgentExtensionReceipt> {
    if (copy.owner !== undefined && copy.kept !== true) {
      const owner = lens.agents.find((candidate) => candidate.provider === copy.owner);
      const holding = row.cells[copy.owner]?.find(
        (candidate) => candidate.origin === "own" && candidate.linkTarget === undefined,
      );
      if (owner === undefined || holding === undefined) {
        return {
          status: "failed",
          message: `${row.name} is no longer where it was`,
          finishedAt: this.now().toISOString(),
        };
      }
      const kept = await this.touching(setId, owner.provider, "skill", row.name, async () => {
        const moved = await act({
          providerId: owner.provider,
          profileId: owner.profileId,
          target: { kind: "skill", id: holding.id },
          act: "remove",
          folder: copy.from,
        });
        if (moved.status !== "changed") return { moved };
        const back = await act({
          providerId: owner.provider,
          profileId: owner.profileId,
          target: { kind: "skill", id: row.name },
          act: "add",
          folder: copy.from,
        });
        return { moved, back };
      });
      if (kept.back === undefined) {
        return {
          ...kept.moved,
          message: `${row.name} could not move to this profile's folder: ${kept.moved.message}`,
        };
      }
      const back = kept.back;
      if (back.status !== "changed") {
        return {
          ...back,
          status: "failed",
          message: `${row.name} is in this profile's folder now, but ${owner.label} lost it: ${back.message}`,
        };
      }
    }
    if (copy.elsewhere === true) {
      const { home } = this.opts;
      try {
        const store = this.requireStore(setId);
        const source = await store.inspectSkill(setId, copy.folder);
        await store.keepSkill(setId, { ...source, name: row.name });
      } catch (error) {
        // a refusal's words are for the person; a file error's name paths
        const why = error instanceof RpcCallError ? error.message : "its folder could not be read";
        return {
          status: "failed",
          message: `${row.name} could not be copied to this profile's folder: ${why}`,
          finishedAt: this.now().toISOString(),
        };
      }
      say(`copy ${abbreviateHome(copy.folder, home)} → ${abbreviateHome(copy.from, home)}`);
    }
    const given = await this.touching(setId, column.provider, "skill", row.name, () =>
      act(
        {
          providerId: column.provider,
          profileId: column.profileId,
          target: { kind: "skill", id: row.name },
          act: "add",
          folder: copy.from,
        },
        { shows: true },
      ),
    );
    if (shares && given.status === "changed" && copy.shared !== true) {
      await this.offElsewhere(setId, column, row.name, act, say);
    }
    return given;
  }

  /**
   * An agent took a skill to the folder every one of its profiles reads: its
   * own switch turns it off in each other profile with that agent, so it
   * stays this profile's (pass 24). What each one did is said on the run.
   */
  private async offElsewhere(
    setId: string,
    column: AgentExtensionColumn,
    name: string,
    act: ActRunner,
    say: (line: string) => void,
  ): Promise<void> {
    let sets: Awaited<ReturnType<AgentExtensionServiceOptions["runtime"]["profileSets"]>>;
    try {
      sets = await this.opts.runtime.profileSets();
    } catch {
      say(
        `The other profiles could not be read; ${name} is on for ${column.label} in each of them.`,
      );
      return;
    }
    for (const info of sets) {
      if (info.set.id === setId) continue;
      const there = info.profiles.find((profile) => profile.provider === column.provider);
      if (there === undefined) continue;
      const off = await this.touching(info.set.id, column.provider, "skill", name, () =>
        act({
          providerId: column.provider,
          profileId: there.id,
          target: { kind: "skill", id: name },
          act: "disable",
        }),
      );
      say(
        off.status === "changed"
          ? `Off for ${column.label} in ${info.set.label}`
          : `Still on for ${column.label} in ${info.set.label}: ${off.message}`,
      );
    }
  }

  /** The adapter's plan for giving an agent a skill from a folder: pure, so this reads nothing. */
  private async skillPlan(
    column: AgentExtensionColumn,
    name: string,
    from: string,
  ): Promise<ExtensionActPlan | undefined> {
    try {
      const plans = await this.opts.runtime.extensionActPlans(
        column.provider,
        column.profileId,
        [],
        undefined,
        { adds: [{ name, folder: from }] },
      );
      return Array.isArray(plans) ? plans.find((candidate) => candidate.act === "add") : undefined;
    } catch (error) {
      this.logger.warn("fieldd.agents.extension_plans_failed", "Planning a skill failed", {
        provider: column.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  private requireStore(setId: string): AgentExtensionStore {
    if (this.opts.store === undefined) {
      throw new RpcCallError("UNAVAILABLE", "this daemon keeps no skills for agents", false, {
        set: setId,
      });
    }
    return this.opts.store;
  }

  /**
   * O1: VibeField turns this cell while `work` runs. No read calls its change
   * one made outside until a read that begins after the turn ended has seen it.
   */
  private async touching<T>(
    setId: string,
    provider: string,
    kind: "mcp-server" | "skill",
    name: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const cells = this.touched.get(setId) ?? new Map<string, number>();
    this.touched.set(setId, cells);
    const key = changeKey(provider, kind, name);
    cells.set(key, Number.POSITIVE_INFINITY);
    try {
      return await work();
    } finally {
      cells.set(key, this.now().getTime());
    }
  }

  /** An add's line for the run card before it runs: the adapter's plan is pure, so this reads nothing. */
  private async addLine(
    column: AgentExtensionColumn,
    name: string,
    definition: McpServerDefinition,
  ): Promise<string> {
    try {
      const plans = await this.opts.runtime.extensionActPlans(
        column.provider,
        column.profileId,
        [],
        [{ name, definition }],
      );
      const plan = Array.isArray(plans)
        ? plans.find((candidate) => candidate.act === "add")
        : undefined;
      if (plan?.available === true) return plan.display;
    } catch {
      // the run says what ran once it has
    }
    return `${column.label}'s own add`;
  }

  /** The profile's column for an agent — or NOT_FOUND, an agent the profile does not have. */
  private columnIn(lens: Frame, setId: string, provider: string): AgentExtensionColumn {
    const column = lens.agents.find((candidate) => candidate.provider === provider);
    if (column === undefined) {
      throw new RpcCallError("NOT_FOUND", `${provider} is not in this Agent Profile`, false, {
        set: setId,
        provider,
      });
    }
    return column;
  }

  /**
   * A definition as the person gave it, checked the way puppeteer checks what
   * may travel: nothing a listing would hide (a key in the command line or the
   * address belongs in a value) and no variable inside itself.
   */
  private travelling(name: string, given: AgentExtensionServerDefinition): McpServerDefinition {
    const definition = definitionOf(given);
    const checked = mcpServerDefinition(
      definition.transport === "stdio"
        ? {
            transport: "stdio",
            command: definition.command,
            args: definition.args,
            env: definition.env,
          }
        : { transport: definition.transport, url: definition.url },
    );
    if (checked === undefined || JSON.stringify(checked) !== JSON.stringify(definition)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        definition.transport === "stdio"
          ? `${name}'s command carries what looks like a key or a variable: give it as an environment value instead`
          : `${name}'s address carries what looks like a key or a variable: VibeField keeps a key only as a value`,
        false,
        { reason: "hides-a-value" },
      );
    }
    for (const variable of definition.transport === "stdio" ? (definition.env ?? []) : []) {
      if (
        !isLaunchValueName(variable) ||
        ENV_PREFIXES.some((prefix) => variable.startsWith(prefix))
      ) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `${variable} is a name an agent's own environment keeps; a server's value takes another`,
          false,
          { reason: "reserved-name", name: variable },
        );
      }
    }
    return definition;
  }

  /**
   * The values a server reads, kept before an agent is given it: those given
   * now (only names the definition reads), and every name it reads must have
   * one — given now or kept before.
   */
  private async keepValues(
    setId: string,
    name: string,
    definition: McpServerDefinition,
    values: Readonly<Record<string, string>>,
    kept: readonly string[],
  ): Promise<void> {
    const reads = definition.transport === "stdio" ? (definition.env ?? []) : [];
    const stray = Object.keys(values).filter((variable) => !reads.includes(variable));
    if (stray.length > 0) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${name} does not read ${stray.join(", ")}`,
        false,
        { set: setId },
      );
    }
    const missing = reads.filter(
      (variable) => values[variable] === undefined && !kept.includes(variable),
    );
    if (missing.length > 0) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${name} needs a value for ${missing.join(", ")}`,
        false,
        { set: setId, needs: missing },
      );
    }
    if (Object.keys(values).length === 0) return;
    if (this.opts.store === undefined) {
      throw new RpcCallError("UNAVAILABLE", "this daemon keeps no values for agents", false, {
        set: setId,
      });
    }
    await this.opts.store.keepValues(setId, values);
  }

  /** An agent took the server: it is given the values the server reads when VibeField starts it. */
  private async gave(
    setId: string,
    provider: string,
    name: string,
    definition: McpServerDefinition,
  ): Promise<void> {
    await this.remember(setId, () =>
      this.opts.store?.give(
        setId,
        provider,
        name,
        definition.transport === "stdio" ? (definition.env ?? []) : [],
      ),
    );
  }

  /** A note in the profile's keep after an act that already ran: its failure is said, never thrown. */
  private async remember(setId: string, note: () => Promise<void> | undefined): Promise<void> {
    try {
      await note();
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.extension_keep_failed",
        "The profile's keep was not updated",
        {
          set: setId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** One act through puppeteer, riding the profile's frames: the run, then its receipt. */
  private runAct(
    setId: string,
    run: Pick<RunEntry, "provider" | "label" | "kind" | "item" | "name" | "act" | "runs">,
    request: ActRequest,
  ): Promise<{ entry: RunEntry; receipt: AgentExtensionReceipt }> {
    return this.runActs(setId, run, (act) => act(request, { shows: true }));
  }

  /**
   * Acts through puppeteer riding ONE run on the profile's frames — each act's
   * output and every line `say`s, in order — whose receipt is what `body`
   * answers: a skill given to an agent can move its copy first, and Codex's
   * turns off its switch in the other profiles after.
   */
  private async runActs(
    setId: string,
    run: Pick<RunEntry, "provider" | "label" | "kind" | "item" | "name" | "act" | "runs">,
    body: (act: ActRunner, say: (line: string) => void) => Promise<AgentExtensionReceipt>,
  ): Promise<{ entry: RunEntry; receipt: AgentExtensionReceipt }> {
    const entry: RunEntry = {
      id: randomUUID(),
      ...run,
      state: "running",
      startedAt: this.now().toISOString(),
      raw: "",
      dropped: false,
    };
    this.runs.set(setId, entry);
    this.publishRun(setId);
    const output = (chunk: string) => {
      appendRaw(entry, chunk);
      this.publishRun(setId);
    };
    const act: ActRunner = async (request, options) => {
      const result = await this.opts.runtime.runExtensionAct({ ...request, onOutput: output });
      // what puppeteer ran, as it planned it from the read it made
      if (options?.shows === true && result.display !== undefined) entry.runs = result.display;
      return {
        status: result.status,
        message: result.message,
        ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
        finishedAt: result.finishedAt,
      };
    };
    let receipt: AgentExtensionReceipt;
    try {
      receipt = await body(act, (line) => output(`${line}\n`));
    } catch (error) {
      this.logger.warn("fieldd.agents.extension_act_failed", "An extension act could not run", {
        set: setId,
        provider: run.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      receipt = {
        status: "failed",
        message: "it could not be run",
        finishedAt: this.now().toISOString(),
      };
    }
    entry.state = "finished";
    entry.finishedAt = receipt.finishedAt;
    entry.receipt = receipt;
    this.logger.info("fieldd.agents.extension_act", "An extension act ran", {
      set: setId,
      provider: run.provider,
      act: run.act,
      status: receipt.status,
    });
    return { entry, receipt };
  }

  /**
   * A sign-in's pane ended, or its wait ran out: puppeteer reads the agent
   * again for the receipt, an ended pane's husk is closed, and the profile is
   * read again. A pane still open when the wait ran out stays the person's;
   * its end, when it comes, reads the profile again.
   */
  private async settleSignIn(sessionId: string, ended: ExtensionActEnd | undefined): Promise<void> {
    const signIn = this.signIns.get(sessionId);
    if (signIn === undefined) return;
    this.signIns.delete(sessionId);
    clearTimeout(signIn.timer);
    const { setId, started, entry } = signIn;
    if (ended === undefined) this.waitedOut.set(sessionId, setId);
    else await this.closePane(sessionId);
    let receipt: AgentExtensionReceipt;
    try {
      const result = await this.opts.runtime.settleExtensionAct(started, ended);
      receipt = {
        status: result.status,
        message: result.message,
        ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
        finishedAt: result.finishedAt,
      };
    } catch (error) {
      this.logger.warn("fieldd.agents.extension_act_failed", "A sign-in could not be read again", {
        set: setId,
        provider: entry.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      receipt = {
        status: "failed",
        message: "it could not be read again",
        finishedAt: this.now().toISOString(),
      };
    }
    if (this.disposed) return;
    entry.state = "finished";
    entry.finishedAt = receipt.finishedAt;
    entry.receipt = receipt;
    this.logger.info("fieldd.agents.extension_act", "An extension act ran", {
      set: setId,
      provider: entry.provider,
      act: entry.act,
      status: receipt.status,
    });
    const column = this.lenses
      .get(setId)
      ?.agents.find((candidate) => candidate.provider === entry.provider);
    if ((entry.kind === "plugin" || entry.kind === "marketplace") && column !== undefined) {
      await this.afterPluginAct(setId, column);
      return;
    }
    await this.read(setId, true).catch((error: unknown) => this.readFailed(setId, error));
  }

  private async closePane(sessionId: string): Promise<void> {
    try {
      await this.opts.panes?.close(sessionId);
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.extension_pane_close_failed",
        "A sign-in's pane could not be closed",
        {
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** A read after an act failed: the run's end still reaches the page, on the last lens. */
  private readFailed(setId: string, error: unknown): void {
    this.publishRun(setId);
    this.logger.warn(
      "fieldd.agents.extensions_read_failed",
      "Reading an Agent Profile's extensions failed",
      { set: setId, error: error instanceof Error ? error.message : String(error) },
    );
  }

  private refuseWhileRunning(setId: string): void {
    const adding = this.adding.get(setId);
    if (adding !== undefined) {
      throw new RpcCallError(
        "CONFLICT",
        `${adding} is still being turned on in this Agent Profile`,
        true,
        { set: setId },
      );
    }
    const running = this.runs.get(setId);
    if (running?.state === "running") {
      throw new RpcCallError(
        "CONFLICT",
        running.act === "sign-in"
          ? `${running.label} is still signing in to ${running.name} in this Agent Profile`
          : `${running.label} is still changing ${running.name} in this Agent Profile`,
        true,
        { set: setId },
      );
    }
  }

  private emit(setId: string, frame: Frame): void {
    for (const emit of this.subscribers.get(setId) ?? []) {
      try {
        emit(frame);
      } catch (error) {
        this.logger.warn(
          "fieldd.agents.extensions_emit_failed",
          "An extensions frame was not delivered",
          { set: setId, error: error instanceof Error ? error.message : String(error) },
        );
      }
    }
  }

  /** The run's output as it arrives, coalesced to the tick, on the profile's last lens. */
  private publishRun(setId: string): void {
    if (this.disposed || this.ticks.has(setId) || !this.subscribers.has(setId)) return;
    const tick = setTimeout(() => {
      this.ticks.delete(setId);
      const lens = this.lenses.get(setId);
      if (lens !== undefined) this.emit(setId, this.frameOf(setId, lens));
    }, RUN_TICK_MS);
    tick.unref?.();
    this.ticks.set(setId, tick);
  }

  private readInBackground(setId: string): void {
    void this.read(setId).catch((error: unknown) => {
      this.logger.warn(
        "fieldd.agents.extensions_read_failed",
        "Reading an Agent Profile's extensions failed",
        {
          set: setId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    });
  }

  private async profileSet(setId: string) {
    const info = await this.opts.runtime.profileSet(setId);
    if (info === undefined)
      throw new RpcCallError("NOT_FOUND", `unknown Agent Profile: ${setId}`, false);
    return info;
  }

  private labels(): Map<string, string> {
    const labels = new Map<string, string>();
    for (const provider of this.opts.runtime.profileProviders())
      labels.set(provider.id, provider.label);
    for (const provider of this.opts.runtime.extensionProviders())
      labels.set(provider.id, provider.label);
    return labels;
  }

  /** The profile's agents, nothing read yet. */
  private async placeholder(setId: string): Promise<Frame> {
    const info = await this.profileSet(setId);
    return {
      set: setId,
      reading: true,
      agents: this.columnsOf(info.profiles).map(emptyColumn),
      servers: [],
      skills: [],
      plugins: {},
      marketplaces: {},
    };
  }

  private columnsOf(profiles: readonly AgentProfile[]) {
    const labels = this.labels();
    const support = new Map(
      this.opts.runtime.extensionProviders().map((provider) => [provider.id, provider.support]),
    );
    // AC-3 — a sign-in of an agent the catalog does not show has no column: a
    // `declined` id never leaves fieldd through the lens either
    return profiles
      .filter((profile) => this.opts.catalog.isVisible(profile.provider))
      .map((profile) => ({
        provider: profile.provider,
        label: labels.get(profile.provider) ?? profile.provider,
        profileId: profile.id,
        support: support.get(profile.provider) ?? {},
      }));
  }

  /** One read of every agent in the profile; `fresh` never joins a read that began earlier. */
  private read(setId: string, fresh = false): Promise<Frame> {
    const running = this.inflight.get(setId);
    if (running !== undefined && !fresh) return running;
    const request: Promise<Frame> = (async () => {
      const startedAt = this.now().getTime();
      const info = await this.profileSet(setId);
      const reads = await Promise.all(
        this.columnsOf(info.profiles).map(async (column) => ({
          ...column,
          result: await this.opts.runtime.extensionInventory(column.provider, column.profileId),
        })),
      );
      const keep = await this.keepOf(setId);
      // AR-S4d — each empty cell's add is planned from the definition its row would give
      const definitions = serverDefinitions(reads, keep);
      // AR-S4d2 — and each skill's link from its one copy; a folder of an agent's own moves to the profile's
      const folders = await this.skillFolders(setId, reads);
      const copies =
        folders === undefined ? new Map<string, SkillCopy>() : skillCopies(reads, folders);
      const agents = await Promise.all(
        reads.map(async (agent) => ({
          ...agent,
          ...(await this.plansFor(agent, agent.result, definitions, copies, folders?.library)),
        })),
      );
      const readAt = this.now().toISOString();
      const changes = await this.notice(setId, readAt, reads, startedAt);
      const lens = buildExtensionLens({
        set: setId,
        readAt,
        agents,
        home: this.opts.home,
        ...(keep !== undefined ? { keep } : {}),
        ...(folders !== undefined ? { skills: folders } : {}),
        ...(changes !== undefined ? { changes } : {}),
      });
      this.copies.set(setId, copies);
      if (this.disposed) return lens;
      this.lenses.set(setId, lens);
      this.emit(setId, this.frameOf(setId, lens));
      return lens;
    })().finally(() => {
      // a fresh read may have taken the profile over: leave its entry alone
      if (this.inflight.get(setId) === request) this.inflight.delete(setId);
    });
    this.inflight.set(setId, request);
    return request;
  }

  /**
   * AR-S4d2 — the skill folders a read names beside the agents' own reads: the
   * profile's skills folder and what it keeps, and every folder's real path,
   * so a link to a link is still the one copy.
   */
  private async skillFolders(
    setId: string,
    reads: ReadonlyArray<{ result: ExtensionInventory | ExtensionFailure }>,
  ): Promise<SkillFolders | undefined> {
    const store = this.opts.store;
    if (store === undefined) return undefined;
    let kept: KeptSkill[] = [];
    try {
      kept = await store.keptSkills(setId);
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.extension_skills_unreadable",
        "The profile's skills could not be read",
        {
          set: setId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
    const shared = join(this.opts.home, ".agents", "skills");
    const library = store.libraryOf(setId);
    const libraries = dirname(library);
    const paths = new Set<string>([
      shared,
      library,
      libraries,
      ...kept.map((skill) => skill.folder),
    ]);
    for (const read of reads) {
      if (isFailure(read.result)) continue;
      for (const item of read.result.items) {
        if (item.kind === "skill" && item.location !== undefined) paths.add(item.location);
      }
    }
    const canonical = new Map<string, string>();
    await Promise.all(
      [...paths].map(async (path) => {
        canonical.set(path, await realpath(path).catch(() => path));
      }),
    );
    return {
      library,
      libraries: canonical.get(libraries) ?? libraries,
      kept,
      canonical,
      shared: canonical.get(shared) ?? shared,
    };
  }

  /**
   * O1 — this read against the last one VibeField saw: what each agent read
   * now holds of the profile's own, less the cells VibeField turned; a turn
   * that ended before this read began is settled by it.
   */
  private async notice(
    setId: string,
    readAt: string,
    reads: ReadonlyArray<{ provider: string; result: ExtensionInventory | ExtensionFailure }>,
    startedAt: number,
  ): Promise<AgentExtensionChange[] | undefined> {
    const store = this.opts.store;
    if (store === undefined) return undefined;
    const seen: Record<string, SeenAgent> = {};
    for (const read of reads) {
      if (!isFailure(read.result)) seen[read.provider] = seenOf(read.result);
    }
    const cells = this.touched.get(setId) ?? new Map<string, number>();
    try {
      return await store.noticeChanges(setId, readAt, seen, new Set(cells.keys()));
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.extension_keep_failed",
        "The profile's keep was not updated",
        {
          set: setId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      return undefined;
    } finally {
      for (const [key, finished] of cells) if (finished <= startedAt) cells.delete(key);
    }
  }

  /** The profile's keep, or nothing when there is no store or it cannot be read. */
  private async keepOf(setId: string): Promise<AgentExtensionKeep | undefined> {
    try {
      return await this.opts.store?.read(setId);
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.extension_keep_unreadable",
        "The profile's keep could not be read",
        {
          set: setId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      return undefined;
    }
  }

  /**
   * What each held server and skill offers, planned from this same read (no
   * read per holding) — and, AR-S4d, each server the agent holds none of, its
   * add from the row's definition; AR-S4d2, each skill it holds none of, its
   * link from the skill's one copy, and a folder of its own moving to the
   * profile's (`library`) when it lets one go.
   */
  private async plansFor(
    column: { provider: string; profileId: string },
    result: ExtensionInventory | ExtensionFailure,
    definitions: ReadonlyMap<string, McpServerDefinition> = new Map(),
    copies: ReadonlyMap<string, SkillCopy> = new Map(),
    library?: string,
  ): Promise<{ plans?: ExtensionActPlan[] }> {
    if (isFailure(result)) return {};
    // AR-S4e — a plugin's acts are planned from the same read as its servers' and skills';
    // AR-S4e2 — and a marketplace's (its fetch, its removal)
    const items: ExtensionActItem[] = result.items;
    const held = new Set(
      result.items.filter((item) => item.kind === "mcp-server").map((item) => item.name),
    );
    const adds = [...definitions]
      .filter(([name]) => !held.has(name))
      .map(([name, definition]) => ({ name, definition }));
    const heldSkills = new Set(
      result.items.filter((item) => item.kind === "skill").map((item) => item.name),
    );
    const skillAdds = [...copies]
      .filter(([name]) => !heldSkills.has(name))
      .map(([name, copy]) => ({ name, folder: copy.from }));
    if (items.length === 0 && adds.length === 0 && skillAdds.length === 0) return {};
    const skills = {
      ...(skillAdds.length > 0 ? { adds: skillAdds } : {}),
      ...(library !== undefined ? { keep: library } : {}),
    };
    try {
      const plans =
        Object.keys(skills).length > 0
          ? await this.opts.runtime.extensionActPlans(
              column.provider,
              column.profileId,
              items,
              adds.length > 0 ? adds : undefined,
              skills,
            )
          : await this.opts.runtime.extensionActPlans(
              column.provider,
              column.profileId,
              items,
              ...(adds.length > 0 ? [adds] : []),
            );
      return Array.isArray(plans) ? { plans } : {};
    } catch (error) {
      // no acts is a safe answer: the cells stay read-only
      this.logger.warn("fieldd.agents.extension_plans_failed", "Planning extension acts failed", {
        provider: column.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      return {};
    }
  }
}
