// THE ROLES of fieldd's own executable (FS-1a's files worker; TH-1's transcript
// worker; CP-4a2a's flow host; AR-7j's agent shim; RV #1's agent forwarder).
// A packaged fieldd is a Node single-executable application (EDP-14): it
// runs nothing but its own blob, its RunAsNode fuse is closed, and it carries no
// Node a second program could be handed. So whatever else must run as Node runs
// as fieldd ITSELF, in a role, and each role loads ONE bundle sealed beside the
// executable — a real file next to it, as the service harness is.
//
// The roles are CLOSED: this file names every one, and a role is picked by the
// executable's FIRST argument alone (`roleOf`). A SEA hands its user arguments
// from `process.argv[2]`, the index `node bin.cjs <arg>` hands them at, so one
// rule serves the packaged executable and a development bundle alike. Never by
// `argv.includes`: an agent typed with `--vibefield-role=files-host` among its
// arguments passes that word on as ITS argument, and it must never pick a role
// of ours. A first argument that ASKS for a role this build does not have (a
// launcher another build wrote, one this build's fieldd has not yet rewritten)
// is refused in one line, never taken for the daemon: a launcher runs in a pane,
// where the daemon would boot on the person's real root.
//
// The daemon takes NO argument (RV #1, item 203): every spawn of it hands it
// none — the shell's `fielddArgs` is empty for the executable and the bundle's
// path alone in development. So a first argument that is no role and asks for
// none is `"stray"`, refused in one line too, never the daemon. It comes from a
// program that took the executable for a Node and handed it a script, as
// Claude Code's hook and status-line commands did while puppeteer named its own
// `process.execPath` as their Node: from an agent's process tree, where the
// daemon would boot on the person's real root and could supersede the live one.
//
// No imports: bin.ts dispatches on this before any module of the daemon's is
// evaluated, so a role pays for builtins and its own bundle and nothing more.

/** What every role's argument begins with: a first argument that begins so asks
 * for a role, known or not. */
export const ROLE_ARG_PREFIX = "--vibefield-role=";
// The offline command is bundled into the executable, with no external role bundle.
export const VAULT_CLI_ARG = "--vault";

/** The argument that makes the executable a files worker (FS-1a, L1). */
export const FILES_HOST_ROLE_ARG = "--vibefield-role=files-host";
/** The files worker's bundle, beside fieldd's. */
export const FILES_HOST_BUNDLE = "files-host.cjs";

/** The argument that makes the executable the transcript worker (TH-1, TH0-Q5 (b)): mille-free, it serves a spark's
 * transcript to a window on its own loopback socket. */
export const TRANSCRIPT_HOST_ROLE_ARG = "--vibefield-role=transcript-host";
/** The transcript worker's bundle, beside fieldd's. */
export const TRANSCRIPT_HOST_BUNDLE = "transcript-host.cjs";

/** The argument that makes the executable a run's flow host (CP-4a2a, 4A2-Q1 (a)): one child per run, its script in
 * a locked-down compartment in a worker of its own, its one door its pipe on fd 3. */
export const FLOWS_HOST_ROLE_ARG = "--vibefield-role=flows-host";
/** The flow host's bundle, beside fieldd's. */
export const FLOWS_HOST_BUNDLE = "flows-host.cjs";

/** The argument that makes the executable an agent's launcher runtime (AR-7j):
 * the program every launcher in a packaged build execs on the shim. */
export const AGENT_SHIM_ROLE_ARG = "--vibefield-role=agent-shim";
/** puppeteer's spawn-through shim, bundled by fieldd's build and SEALED beside
 * the executable — the copy the role runs, never the shim home's. */
export const AGENT_SHIM_BUNDLE = "agent-shim.cjs";

/** The argument that makes the executable the agents' forwarder (RV #1, item
 * 203; rv-forwarder-role at its lean A): the program a managed agent's command
 * hooks and status lines run in a packaged build (agent-forwarder.ts lends it
 * to puppeteer as `AgentHost.forwarderRuntime`), followed by puppeteer's word
 * and the word's arguments. */
export const AGENT_FORWARDER_ROLE_ARG = "--vibefield-role=agent-forwarder";
/** puppeteer's builtin forwarder entry, bundled by fieldd's build and SEALED
 * beside the executable — the one program the role runs. */
export const AGENT_FORWARDER_BUNDLE = "agent-forwarder.cjs";

/** How the agent-shim and agent-forwarder roles leave when their sealed bundle
 * cannot be loaded, and how the executable leaves when asked for a role it does
 * not have or handed an argument it does not take: the kit's own status for a
 * launcher that cannot run anything (`SPAWN_THROUGH_EXIT_UNAVAILABLE`, the shell's "not found"),
 * spelled here because this file imports nothing; a row holds the two equal. */
export const AGENT_SHIM_EXIT_UNAVAILABLE = 127;

/** A command name as the kit writes launchers for (its `COMMAND_NAME`). */
const COMMAND_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

/** The one line a person reads when this copy of VibeField has lost the file
 * it starts agents with — after the gateway chose the role, which it does only
 * while that file stands (a damaged install, a half-finished update). The
 * launcher's name when it is one the kit writes, else "the agent"; never a
 * path. */
export function agentShimUnavailable(name: string | undefined): string {
  const agent = name !== undefined && COMMAND_NAME.test(name) ? name : "the agent";
  return `VibeField: ${agent} was not started: this copy of VibeField is missing the file it starts agents with. Reinstall VibeField.`;
}

/** The one line a person reads when the executable is asked for a role this
 * build does not have — a launcher written by another build of VibeField, which
 * this build's fieldd rewrites at its next start. The launcher's name when it is
 * one the kit writes, else "the agent"; never the role's word, never a path. */
export function unknownRoleLine(name: string | undefined): string {
  const agent = name !== undefined && COMMAND_NAME.test(name) ? name : "the agent";
  return `VibeField: ${agent} was not started: it was set up by another version of VibeField. Open VibeField, then try again.`;
}

/** The one line a person reads when the executable is handed an argument it
 * does not take — a script's path from a program that took it for a Node (the
 * header says whose). Nothing was started, the daemon least of all. DESIGN.md
 * §9's words ("When VibeField's own program starts nothing"; ruled with
 * rv-forwarder-role, James 11-06): no path, no argument and no agent's name, so nothing
 * the program was handed is said back. */
export function strayArgumentLine(): string {
  return "VibeField: this program takes no arguments; nothing was started.";
}

/** DESIGN.md §9's reason ("When the file an agent is observed with is
 * missing"; ruled with rv-forwarder-role, James 11-06): this copy of VibeField
 * lost its sealed forwarder (a damaged install, a half-finished update). The
 * door's refusal of a launch that would need it is this sentence BARE
 * (agent-runtime.ts; the lead's ruling rv-forwarder-door-clause): the app says
 * every door refusal as a clause after its own words, so "VibeField: " is the
 * role's own line's (`forwarderUnavailable`) and, in a pane, the kit's label. */
export const FORWARDER_MISSING_REASON =
  "this copy of VibeField is missing the file it observes agents with. Reinstall VibeField.";

/** The one line the agent-forwarder role says when it cannot load its sealed
 * forwarder — in the agent's hook or status-line output, since the agent ran
 * it. DESIGN.md §9's words: no path, no argument and no agent's name. */
export function forwarderUnavailable(): string {
  return `VibeField: ${FORWARDER_MISSING_REASON}`;
}

/** puppeteer's neutral refusal (core `AgentLaunchRefusedError`'s code) of a
 * managed launch whose host lends no forwarder runtime and has no script
 * runner: here, a single-executable fieldd whose sealed forwarder is gone, so
 * agent-forwarder.ts lent nothing. Spelled here because this file imports
 * nothing; the door and the gateway say it in DESIGN.md §9's words. */
export const FORWARDER_RUNTIME_UNAVAILABLE = "FORWARDER_RUNTIME_UNAVAILABLE";

/** puppeteer's neutral refusal (core `AgentLaunchRefusedError`'s code) of a
 * managed launch whose agent's own install names no interpreter to run it
 * with: since 0.4.1 (#80), Hermes's gateway, when no `hermes` wrapper on the
 * launch's PATH names its Python and none is set. Spelled here beside the
 * forwarder's; the door and the gateway say it in `agentInstallMissing`'s
 * words (item 278, V1). */
export const INTERPRETER_UNAVAILABLE = "INTERPRETER_UNAVAILABLE";

/** DESIGN.md §9's reason ("When an agent's own install can't be found";
 * item 278, asked for 2026-11-13). Bare, as the
 * forwarder's: the door answers this clause ("then try again"), and a pane's
 * line puts its command in ("then run ‹command› again"). The agent is named
 * by its label, never by a literal here (R23b). */
export function agentInstallMissing(label: string, then = "try again"): string {
  return `VibeField can't find this Mac's ${label} install. Reinstall ${label}, then ${then}.`;
}

export type FielddRole =
  | "vault"
  | "files-host"
  | "transcript-host"
  | "flows-host"
  | "agent-shim"
  | "agent-forwarder";

/** The role the process's FIRST argument names; `"unknown"` when that argument
 * asks for a role (`ROLE_ARG_PREFIX`) this build does not have; `"stray"` when
 * it is any other argument; none (the daemon) only when there is no argument at
 * all. Positional, so an argument further along — an agent's own, typed by a
 * person — is never read. `argv` is `process.argv`: the runtime, the script (a
 * SEA repeats the executable there), then the user's arguments. */
export function roleOf(argv: readonly string[]): FielddRole | "unknown" | "stray" | undefined {
  if (argv.length <= 2) return undefined;
  const first = argv[2];
  if (first === VAULT_CLI_ARG) return "vault";
  if (first === FILES_HOST_ROLE_ARG) return "files-host";
  if (first === TRANSCRIPT_HOST_ROLE_ARG) return "transcript-host";
  if (first === FLOWS_HOST_ROLE_ARG) return "flows-host";
  if (first === AGENT_SHIM_ROLE_ARG) return "agent-shim";
  if (first === AGENT_FORWARDER_ROLE_ARG) return "agent-forwarder";
  if (first?.startsWith(ROLE_ARG_PREFIX) === true) return "unknown";
  return "stray";
}

/** The argv the sealed shim runs with: as if `node <sealed> <the agent's
 * arguments…>` had started it — the shim reads its arguments from
 * `process.argv.slice(2)`.
 *
 * A launcher execs `<runtime.command> <runtime.args…> <home>/lib/agent-shim.cjs
 * "$@"` (the kit's `launcherScript`), so the role stands at argv[2] and the
 * HOME's copy of the shim at argv[3]. The role DROPS that copy — never reads it,
 * never runs it — and runs the sealed bundle in its place. Everything after it
 * is the agent's, passed on exactly.
 *
 * What that does and does not close: the role never runs a shim the shim home
 * holds, so rewriting `lib/agent-shim.cjs` steers no launcher. The shim home
 * itself — the launchers (`bin/<name>`, 0700) and the rendezvous (0600) the kit
 * writes there — stays writable by the same uid, in a packaged build as under
 * `pnpm dev`: a process of the person's can rewrite a launcher to exec anything,
 * or point the rendezvous at a listener of its own, and the role never runs.
 * EL7's same-uid adversary is not closed at the shim home by this role, and
 * sealing the shim inside the blob or checking its hash would not change that. */
export function agentShimArgv(argv: readonly string[], execPath: string, sealed: string): string[] {
  return [execPath, sealed, ...argv.slice(4)];
}

/** The argv the sealed forwarder runs with: as if `node <sealed> <word> <the
 * word's arguments…>` had started it — puppeteer's entry reads its word from
 * `process.argv.slice(2)`.
 *
 * A packaged agent's hook or status line runs `<this executable>
 * --vibefield-role=agent-forwarder <word> <the word's arguments…>` (the
 * `forwarderRuntime` agent-forwarder.ts lends), so the role stands at argv[2]
 * and is DROPPED; everything after it is passed on exactly and never read
 * here. A script's path among them is a word the entry does not know: the role
 * runs only the sealed bundle, never a program its caller names. */
export function agentForwarderArgv(
  argv: readonly string[],
  execPath: string,
  sealed: string,
): string[] {
  return [execPath, sealed, ...argv.slice(3)];
}
