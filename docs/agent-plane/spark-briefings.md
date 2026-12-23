# Run briefings: sparks (CP-1d) and plain runs (MT-0)

The runtime API is owned by Puppeteer's [per-run briefing guide](https://github.com/vibefield/puppeteer/blob/main/docs/guides/run-briefings.md), introduced by [#53](https://github.com/vibefield/puppeteer/pull/53) for [#52](https://github.com/vibefield/puppeteer/issues/52). This page owns VibeField's consumption of that API. The dependency pin is [Puppeteer v0.3.2](https://github.com/vibefield/puppeteer/releases/tag/v0.3.2), commit `95a70aa77aad6bb0ca30805651797cffb153e1c2`; its publication and clean npm-consumer verification passed. The implementation remains stacked on CP-1c until that compose slice lands.

`packages/fieldd/src/agent-briefing.ts` (`AgentBriefings`; `agent-spark-briefing.ts` until MT-0) constructs each spark's briefing from the verified spark record, the current contents of its editable `CLAUDE.md`, and a fresh `native.door.info` result. It passes `mcpServers.vibefield`, `allowTools: ["vibefield/*"]`, and `instructions`. The door's command and arguments contain no credential or caller-supplied identity. No `.mcp.json` is created.

`AgentRuntimeService` requests the briefing for every spark process birth: hatch/spawn, run-id resume, native-id resume of a recorded conversation, and manual or idle replacement of a pending run. A native-id resume retains the newest signed record's spark and origin, alongside the existing rule for its most recent recorded model selection. A pending replacement prepares and validates the briefing before terminating its old terminal. Preparation failures retain the pending run. Ordinary sessions receive no spark briefing. *(Corrected 2026-10-30 by MT-0, the tool plane: an ordinary session now receives the plane's briefing for its audience; see "Plain runs" below.)*

The signed session record keeps the spark identity. It does not keep MCP configuration or instructions; the next process receives freshly constructed values. The spark's signed record still bounds tool access through its Agent Profiles. The compose service and its verbs continue to import only fieldd services (R29); the runtime handoff lives outside `compose/`.

`agent.providers[].briefing` projects Puppeteer's optional capability declaration. A reader must treat missing fields as unsupported, and an unknown process topology as unidentified. Hatch refuses unsupported agents before writing a spark folder or record, and each later birth checks support again. Since CP-5a both read the catalog's spark claim before these facts (see "The catalog's spark claim" below). An installed executable can still refuse flags its adapter supports. *(Item 124, 2026-10-31: such a birth is made once more without the briefing, and says so; see "Plain runs" below.)*

## Plain runs (MT-0, the tool plane)

Every run the door can name is an agent (MT-D3), and the tool plane serves it the catalog's `agent` rows (History and
the projects list at MT-0; `draft/thinking-tool-plane.md`, ruled 2026-10-30). `AgentRuntimeService` asks for a plain
run's briefing at the same four births (`briefingFor`, with no spark). `AgentBriefings.forRun` answers
`mcpServers.vibefield` (the same `native.door.info` bridge) and `allowTools` naming the run's read-only `agent` rows
exactly (`vibefield/history_search`, `vibefield/history_read`, `vibefield/projects_list`, and the desk's read-only rows `vibefield/canvas_kinds`, `vibefield/canvas_list`, `vibefield/object_open` and `vibefield/object_read`, OB-3), with no `instructions`: the
server's own `instructions` say which rooms the caller holds (provisional, until the history room's eval shows the
harness puts a server's instructions in front of the model). It degrades rather than refuses: an agent that does not
declare `mcpServers` and `allowTools`, a process topology other than `terminal`, or a door that does not answer means
the run starts with no briefing. The check comes first, because the runtime refuses a whole launch
(`UNSUPPORTED_LAUNCH_FIELD`) whose briefing carries a field the agent does not declare. A launch typed into a managed
pane is adopted by puppeteer's spawn-through, which applies no briefing at 0.3.2, so it holds no door until petition
PU-J.

*Corrected 2026-10-31 (item 124):* "the check comes first" checked the agent's DECLARED capability
(`agent.providers[].briefing`), never the executable on the PATH. puppeteer's adapter probes the executable itself
(Claude's `--help`, for `--mcp-config`, `--allowedTools` and the instructions' two flags) and refused every briefed birth
of a Claude that lacks them as `UNSUPPORTED_LAUNCH_FIELD`. So from MT-0 such a Claude started no agent at all, and the
godview smoke's stub was one (`smoke:godview` row 23's launch rung, red since MT-0 and unseen while the row was owed). Since item 124
such a birth is made once more without the briefing (`fieldd/src/agent-door-launch.ts`): the fold's row says
`door: "off"`, the ledger has `tools.door.withheld`, and the log carries puppeteer's own sentence. A spark's birth too:
it thinks with its folder's `CLAUDE.md`, which Claude reads itself, and without its tools. A second refusal is the
launch's own.

*Corrected 2026-12-22 (CP-5c):* a plain run's birth alone. A spark's birth without its briefing gave the person a plain
agent in the spark's folder, read as Ready. That was so for every agent, and worse where the agent does not read the
folder's `CLAUDE.md` itself (Codex): it had neither its tools nor its brief. A spark is born with both or not at all. An
executable that takes no door or a config its adapter cannot read (`UNSUPPORTED_LAUNCH_FIELD` for both), or a config of
the person's own that names a server `vibefield` (`CONFLICTING_LAUNCH_FIELD`), refuses its hatch and its wake:
`PRECONDITION_FAILED {reason: "spark-door-refused", refusal, provider}`, in DESIGN.md §9's words, with puppeteer's own
sentence in the log (`fieldd.agents.spark_door_refused`). A refused wake leaves the spark asleep in its conversation. A
hatch whose first session did not start, for any reason, leaves no record, no brief and no empty folder, so its name is
free. Until then the record stayed, and Create asked again was answered "name-taken".

*Added 2026-12-22 (CP-5c):* an adapter leaves a note on a run for what it kept out or could not do
(`adapter:native-event` with a `diagnostic`): another program refused at its helper's door, a brief it could not give, a
watcher that failed. fieldd's log has each by its code, once per code and run, for every agent
(`fieldd.agents.adapter_note`), and no surface shows one yet. The note's sentence is not in the log: some adapters pass
on an error that quotes the line of the conversation it failed on, or their agent's own words (LOG-18).

## The talk room (CP-2)

A spark's door also serves CP-2's six rows (`draft/compose-plane/cp2-talk-room.md`, ruled 2026-10-31): `agent_spawn`,
`agent_watch` and `agent_unwatch`, and `agent_send`, `agent_interrupt` and `agent_stop`. The talk room
(`fieldd/src/tool-plane/rooms/talk/`) answers them. Every call is held to the spark's profiles and to CP-D5 and CP-D6's
reach, and is written to the audit log before it acts.

- **One queue per session** (`fieldd/src/agent-input-queue.ts`; CP-L5). `agent_send` and a spawn's tasks join it, and
  so do fieldd's own wakes. The head is delivered when the session's monitor reads idle with no blocker, through
  puppeteer's `submitPrompt`, one input per idle moment.
  *Corrected 2026-12-22 (CP-5c):* and after a turn that failed in a way the session can go on from (every blocker a
  `failure` the agent calls `recoverable`), for every agent. That blocker leaves the row only when the next turn
  starts, so words sent after a failed turn waited forever. A permission or a question is still waited out.
- **Marked by source** (CP2-D1). A spark's words land as "Vela (your spark) on your behalf:" and then the words. A wake
  lands as "VibeField: …". The words count as the person's, by proxy (CP-D2), but no wording is a boundary. The door's
  naming, the holds and the record are.
- **Receipts** (CP2-D2). A rejected delivery (a dialog open, another injection, or the person's keystrokes overtaking it)
  waits for the next idle. An uncertain one is never resent, and its sender is told on its next wake.
  *Added 2026-12-22 (CP-5c):* words that wait for a session go with it when it ends, and the spark that sent them is told
  they were not delivered, in one line with the end. Until then it heard of the end alone, if it had started or watched
  the session, and never that its words went too.
  A session is handed nothing more from the moment its end is asked for: its own End, its crew's or its flow's stop, a
  Quit, an update, the floor's restart. The floor ends one by steps, an interrupt first, and an agent that lives through
  that reads idle until a signal ends it, about two seconds later. Until this day it was handed what waited then, and
  began a turn that died with it: at a Quit every agent, because a floor that stops whole still takes a paste, and at
  its own End one whose words go to its helper, as Codex's do. A run typed in the person's shell is handed nothing
  either once its end is asked for: words that came too late for it would be typed into that shell. Nor is any run once
  fieldd alone is asked to stop, which ends an agent that does not re-attach: what waits is kept, and goes on with the
  conversation.
  Words already on their way at the end are told once their receipt is in, by the name the session's record keeps
  (DESIGN.md §9). What a spark is told while its own session ends waits for its next one. It waits in memory, so a Quit
  or an update still loses it (item 152).
- **Kept** (CP2-D3). Each session's queue is one file under `LAYOUT.AGENT_INPUTS_DIR` (0600 in 0700), so it outlives a
  fieldd restart. Since CP-3 (LEANS P3) each file is signed by fieldd's one record signer under
  `LAYOUT.AGENT_INPUTS_KEY_FILE`, its run inside the signature. At restore a file that is unsigned (CP-2's own bare
  array among them), does not verify, does not parse, names another run, or is exposed to other users is set aside
  (`fieldd.inputs.set_aside`) and never delivered. That holds against an edit. The key is 0600 to the same uid, so it
  is no wall against an agent that reads it (EL7), nor against one that puts back a file fieldd once wrote for that
  run.
- **Wakes** (CP2-D6, `fieldd/src/agent-waker.ts`). They come from the monitor rows fieldd already hears: a run finished,
  is asking, failed, or ended. They wake the spark that started it and the sparks watching it, and a spark with no live
  session keeps its wakes until one opens.
  *Corrected 2026-12-22 (CP-5c):* "ended" reached only a spark that watched the run, never the one that started it, and
  a watcher, and the crew's kept record, had the run's id for its name: the run had left the fold before its end was
  told. It is told first now, for every agent. And a run whose process went while it worked was told as "finished" (or
  "paused by the user") before "ended", because its row reads idle by then. It is told as ended alone. So is one whose
  end was asked for: what the floor's interrupt made of its turn is not told.
- **Not yet:**
  - CP2-D7's "wait for his quiet" needs the time of the person's last keystroke in the pane, which the floor does not
    give fieldd. Until it does, the terminal service's ordering against accepted human input is the guard (the mark's
    B).
  - *Corrected 2026-10-31 (CP-3):* this said "CP-D7's cap past 8 live agents is refused as `limit`. Its needs-you card
    comes with CP-3." Since CP-3 such a spawn waits in the needs-you queue for Allow one more (below), and Not now is
    told as `limit`. The window's needs-you card answers it (DESIGN.md §8 "Chat's thread").

## The person (CP-3)

A spark's door serves CP-3's two rows too (`draft/compose-plane/cp3-the-person.md`, ruled 2026-10-31), and every
settled run's door serves `notify` (MT-D11). The you room (`fieldd/src/tool-plane/rooms/you/`) answers them over the
needs-you queue, fieldd's one list of what waits on the person, which the window reads and answers through `needs.*`.

- **`ask_user`** returns at once with the item its question waits in. The answer is a wake: one marked line of facts in
  the spark's own input queue ("VibeField: you answered Vela's question "Push the fix?": Push", DESIGN.md §9), and a
  sleeping spark is resumed for it (CP3-D7 A).
- **`notify`** is said on every window's status line, and as an OS notice while no window is in front (CP3-D5 A). A
  plain run's harness asks the person before each call, because its allowance takes read-only rows alone (MT-D7).
- **Holds.** A spark's first send into a session the person started answers `{queued: false, held}` and waits for his
  Allow, which lasts for that run (CP3-D3 B). Past 8 live agents a spawn answers `{held, queued}` and waits for Allow
  one more (CP3-D4 A). Each call answers at once and is no refusal; the person's answer reaches the spark as a wake.
- **Kept.** Each item is a signed record under `LAYOUT.NEEDS_DIR`, signed by the one record signer under
  `LAYOUT.NEEDS_KEY_FILE`, with the input queues' EL7 claim: it holds against an edit, not against an agent that reads
  the key. An agent's own ask is read from its run's blockers and never kept.

## The catalog's spark claim (CP-5a)

Which agents may be a spark is a decision, and the catalog makes it (CP5-Q9 (a), ruled 2026-11-04). `AgentOffers.spark`
(`packages/contracts/src/agent-catalog.ts`) is claimed only on a `supported` row, once a live spark of that agent is
witnessed here, and a `deprecated` row may keep it, because a deprecated agent's sparks still wake (AC-D3). Wall R23
holds the claim to the pin: it needs the pin's `descriptor.briefing` to declare all three fields with
`mcpServerProcess: "terminal"` or, since CP-5c (2026-12-22), `"run-helper"` (`pin-claim` otherwise), and a claim under
any other status is red (`claim-status`). The claim is the decision and the facts are the proof, so a claim can never
get ahead of the pin.

fieldd's gate (`AgentBriefings`) reads the claim first, before any fact:

- **Hatch** (`requireSupported`, before a folder or record is written) needs the catalog to offer the row and the row
  to claim `spark` (`isOffered(id, "spark")`). Without that it refuses `PRECONDITION_FAILED {reason:
  "spark-not-offered", provider}`, "VibeField does not offer this agent as a spark", and reads no fact.
- **Every later birth** (`prepare`: a wake, a resume, a pending replacement) needs the row visible and claiming
  (`isVisible(id)` and `offers.spark`). It answers the same refusal when either is missing, so a spark whose agent
  loses the claim cannot wake, and its Wake says so in fieldd's words (ruled with CP5-Q9, 2026-11-04).
- Then the facts, as CP-1d wrote them: `spark-briefing-unsupported`, then `spark-door-identity-unsupported`.
  `sparkHatchRefusal` and `sparkFactsRefusal` are the one copy of the rule. `agent.providers` reads the same
  predicate for `offers.spark` (true only where this device's hatch would pass it), and the New spark sheet reads that
  key, never the facts (DESIGN.md §8). The facts stay as the sheet's fallback only for a row with no key: only a daemon
  older than the claim sends one, and that daemon's own hatch is gated by those facts alone. *CP-5c (2026-12-22):* the
  fallback, the Mac's and the phone's, keeps `terminal` alone though the gate no longer does. `run-helper` came to the
  pin after the claim (OB-3d), so a daemon that declares one always sends the key; one that did not would refuse the
  Create the sheet offered.
- A plain run's `forRun` reads no claim (MT-D9): every run the door can name is briefed by the facts.

From CP-5a every unclaimed row reads `spark-not-offered` at hatch: Codex, Grok, ACP and the rest. The two older reasons
remain only for a row that claims `spark` on a pin lacking the facts, which R23 fails at preflight, and for `forRun`'s
silent degrade. Claude Code is the one row that claims it. Its live witness, a spark by hand on Claude Code (hatch,
Ready, the audit's `tools.agents_list` line naming its run, Stop), is owed by James before CP-5a's records.

*Amended 2026-12-23 (CP-5c):* Claude Code is still the one row that claims it. All that a Codex spark needs is in the
code and in the pin (puppeteer 0.5.0), and its sparks were witnessed on Codex 0.179.0 itself, in a sealed stage with a
scripted model: no sign-in and no model's own judgement. So the claim on Codex's row waits for a spark by hand on a
signed-in Codex. It needs puppeteer's Codex adapter at `84f4826` or later, which R23 cannot read from the pin: before it
the adapter took the hidden thread Codex titles a conversation in for the run's own, and a spark stopped at its first
words.

## Process identity is a separate prerequisite

The current native door authenticates a process by its terminal ancestry. CP-1d therefore requires all three briefing fields and `mcpServerProcess === "terminal"`. There are no vendor-id branches in this policy. Claude's adapter declares this topology. Codex's app-server and Grok's shared leader start MCP children under helpers, and ACP delegates their ownership externally. They remain refused until the door has a trusted process-to-run association for those topologies.

*Corrected 2026-11-09 (OB-3d):* the door now has that association for a helper of the run's own (`mcpServerProcess: "run-helper"`). puppeteer names the helper before anything can start an MCP server (`HostIngress.onHelperProcess`), fieldd tells the floor its pid (`native.door.roots.set`, keyed to the launch attempt), the floor reads its start from the kernel, and a door under that process reports the root. A pane on the chain still wins. That door is a plain run's: `forRun` accepts `terminal` or `run-helper` (`doorCanName`). A spark stays a pane's process, so R23, `sparkFactsRefusal` and the sheet's fallback still require `terminal`, and a `run-helper` agent is refused as a spark by `spark-door-identity-unsupported` even under a row that claims it. No ruling widens that. Who holds the door today: Claude Code by its pane, on the pin. Codex (its private app-server) and Grok (a per-run leader for a briefed run) declare `run-helper` on puppeteer's `ob/foundations` branch, not yet on the installed pin (0.3.3), and neither has run live. Both are plain runs only: `offers.spark` stays false for each. A plain run's `forRun` needs only `mcpServers`, so Grok, which has no `allowTools`, gets the door and no allowance, and asks before each tool. A typed launch gets the same briefing under `briefingRefusal: "withhold"`, on puppeteer's branch: a person's own `--mcp-config` never fails their launch.

*Corrected 2026-11-18 (item 528):* the pin is puppeteer 0.4.2, and on it Codex and Grok both declare `run-helper`. Grok's built-in provider carries ACP's capabilities with `mcpServerProcess: "run-helper"` over ACP's own `external`, so a Grok plain run holds the door through its helper root, as Codex's does. `HostIngress.onHelperProcess` is declared there, and `prepareInvocation` forwards a typed launch's briefing and `briefingRefusal` and returns what was withheld. Neither agent's helper has run live, and both stay plain runs only.

*Corrected 2026-11-04 (CP-5a; ER-C32):* "they remain refused until the door has a trusted
process-to-run association" was true of Codex alone. Grok's adapter at 0.3.3 declares ACP's capabilities on a helper
(`mcpServers` only; no `allowTools` and no `instructions`), so it also waits on taking a spark's brief and allowance
(PU-O). ACP declares the same fields on an external process, so it waits on both. From CP-5a every agent waits first on
the catalog's claim (above), and an unclaimed row is refused `spark-not-offered` before either fact is read.

*Corrected 2026-12-22 (CP-5c):* a spark's door and a plain run's pass one gate now. `sparkFactsRefusal` and R23 take
`terminal` or `run-helper` (`doorCanName`), so three things said above no longer hold: that a spark stays a pane's
process, that no ruling widens that, and that a helper agent holds the door as a plain run only. A shared helper
(`helper`) and an `external` process are still refused, `spark-door-identity-unsupported`. Whether an agent may be a
spark is the catalog's claim, read first; these facts say only whether its briefing can be delivered and its caller
named. What a helper changes for a spark is the next section.

This corrects the compose study's §17 assumption that receiving the briefing alone enables Codex sparks. Puppeteer delivers Codex's briefing; VibeField still needs to identify its MCP child. A role name, environment token or claimed run id does not supply that proof.

## A spark whose servers run under a helper (CP-5c)

An agent that declares `run-helper` starts its MCP servers in one process of the run's own, outside its pane: at the
pin, Codex's private app-server, a child of fieldd. puppeteer names that process to fieldd before a thread opens, and
fieldd to the floor, so the door knows the run by it (OB-3d). For a spark this differs from a pane's process in what
follows.

- **It lists its tools inside its own birth.** Codex starts the servers inside `thread/start` or `thread/resume`, asks
  each for its instructions and its tools once, and keeps both for the thread's life. That is before puppeteer's spawn
  returns, so before fieldd has written the run's record. A plain birth in that window has been listed its rows since
  OB-3d; a spark's was listed nothing, and would have lived without a tool. Since 2026-12-22 a spark's birth is listed
  every row its spark will hold, and is given the same instructions. It is still named as no one: the door knows it as
  the root it is, each call answers `unavailable` and leaves no line, and it becomes the spark when the record and the
  spark both verify (`tool-plane/index.ts`, `#identify` and `listFor`). A birth that fails, or whose record names a
  spark no store holds, is listed nothing more.
- **Who the door takes for it.** Everything below the helper: the servers it starts, and the shells its turns run, as
  everything below a pane is that pane's run (CP-D1). Such a shell may dial the door, and is this spark and never
  another. A pane anywhere on the caller's way up wins over a helper, so an agent that a spark's shell starts in a
  terminal of VibeField's is itself. Another program of the same user that dials the door is nobody, and so is a child
  of fieldd's that no adapter named; what it can do by way of the helper is said below. Which process is the helper is
  puppeteer's word, and that fieldd started it is the kernel's: since 2026-12-22 the floor takes a helper only below the
  process that holds fieldd's management connection (`pid-not-descended`), and one process is one run's helper alone
  (`pid-held`).
- **A command of the spark's own is the spark, and this is no sandbox** (TL-D5). The kernel cannot tell a command from
  the bridge: both are children of the helper. On Codex 0.179.0 a command that dialled the door after the person's yes
  was served as its spark, and a dial from outside as nobody. What keeps the others from it is Codex's own sandbox: on
  macOS its policy refuses a command every unix socket while its network access is off (measured with that policy). So
  the commands that can dial are those the person allowed outside the sandbox, and every one of a session with full
  access or network access. Claude Code's have no such sandbox unless its own is turned on.
- **Weaker than a pane: the helper is reached over a port, and what comes in there acts as the run.** A program let in
  can start a turn, or ask the helper to call an MCP server of the thread's (`mcpServer/tool/call`), and at the door
  that call is the run's: VibeField cannot tell the two apart, since either comes out of the helper. So the adapter
  keeps others out, since puppeteer 0.5.0. Codex's app-server asks a token of each connection. It stays in fieldd's
  memory, and the command line shows its digest alone, which opens nothing. Codex's screen could be handed a token only
  in its environment, which any program of the user can read, so it dials a relay of the adapter's inside fieldd. The
  relay adds the app-server's token, lets in one guest at a time, and asks that guest for a token of the screen's own,
  which opens the relay alone. Nothing the agent runs has it: its commands and its MCP servers start from the helper's
  environment. *Before 0.5.0* it asked no one who they were: on Codex 0.179.0 a program of no run asked for
  `agents_list` that way and was served as the spark, and Codex asked no one (measured 2026-12-22). A plain Codex run
  had been open so since OB-3d, with 56 of a spark's 66 rows. What is left:
  - A program that reads the screen's environment has the screen's token, and can be in before it. What it asks of the
    helper is then carried out as the run's until the screen, refused, ends, and the run with it: within 3 seconds
    (measured on 0.179.0, before the relay asked for a token: `agents_list` was carried out as the spark, and the run
    ended before the answer came back). One that came first and left again leaves the place free, and the screen comes
    in after it.
  - Codex before 0.167.0 opens a second connection for its list of conversations, so nobody is turned away there.
  - A fieldd that is gone leaves the port free, and the old screen dials it for two more minutes: a program that takes
    it can speak to that pane in Codex's name. It reaches no tool.
  - The adapter leaves a note on the run for all but the last (`codex-door-refused`, `codex-door-again`,
    `codex-door-open`). fieldd's log has its code (`fieldd.agents.adapter_note`), and nothing on screen says it yet.
- **It is held for the run's life, and by the fieldd that started it.** A run's end asks its doors again, so what a
  command left running holds nothing after it. A fieldd that stops ends its helpers with it. One that crashes leaves
  them running, and the next fieldd holds such a run without attaching to it (the pin's Codex declares no `reattach`):
  its old helper is named by nobody, and its calls are answered `unavailable`.
- **Two processes never hold one conversation.** A helper that a crash left behind has the run's thread open, and beside
  one every resume of that thread was refused for 40 to 47 seconds (measured, Codex 0.179.0). So the run's record names
  its helper, `helper {pid, startedAt}` (`AgentSessionRecord`), read from the process table before the launch goes on,
  and only for a process below this fieldd. The next fieldd ends that process, proved by its start, before it continues
  the conversation, and when the held run ends. One it cannot end refuses the resume, `UNAVAILABLE {service: "agents",
  state: "helper-alive"}`, retryable. Until then its turn in flight is let finish. Not covered: a crash inside a birth,
  before the record is written, leaves a helper that no record names. It holds no tools, and runs until it is ended by
  hand or the machine restarts.
- **A spark's run ends with its helper.** Codex's pane outlives its app-server: it waits for it, then stands there, and
  hears nothing. Since puppeteer 0.5.0 a turn at work then ends as failed, with the reason, and later words are refused
  with it; the terminal is not the adapter's to end. So fieldd watches the pid of a spark's own helper, and when it goes
  ends the run (`agent.session.end`, `reason: "helper-gone"`, the daemon's own). The spark is asleep, and the next words
  wake it in the same conversation. A person's own run is left as it stands, with whatever is typed in its pane.
- **After fieldd restarts alone, words bring a spark back.** Its run is held (AR-4): the pane lives, and nothing fieldd
  sends reaches it. A Wake, or words from Chat, continues the conversation in a new run at once
  (`tool-plane/sparks.ts`, `#wakeNow`), unless History saw it move in the last 30 seconds: then its agent may be at
  work, the words wait, and fieldd continues it once it has been still that long, as it does for any held run. What
  waited in the held run's queue goes with it (`AgentInputQueues.follow`), yours, another spark's and VibeField's own
  facts, each once. A held run that ends without being continued drops its words, and the thread says they were not
  delivered.

**What it is told, and what History hears of it.** Measured on Codex 0.179.0; these are the adapter's or rosetta's, and
VibeField keys on none of them.

- **Its brief is told once,** when its conversation starts, and again after a compaction. A change of model or effort and
  a resume keep it. One that changed while the spark slept is told at the next Wake, once, as a message of its own
  (since puppeteer 0.5.0; before, it was given and not read until a compaction).
- **The brief and the tools belong to the conversation.** One that `/new`, `/clear`, `/fork` or `/resume`, typed in its
  pane, goes to has both, for the adapter adds them to what the screen asks for (since puppeteer 0.5.0; before, it had
  neither). Each such conversation has a server process of its own, and the door knows every one as this spark. Codex
  ends one, with its servers and what its commands left running, a minute after the pane left it. Claude Code's brief
  and tools are its process's, and stay.
- **A home whose config names `CLAUDE.md` among its `project_doc_fallback_filenames`** reads the brief twice, once from
  the spark's folder.
- **History hears a turn up to 30 seconds late.** Codex holds its session's file open while it runs, macOS tells of a
  write to a file at its close, and rosetta then finds the turn at its own look, every 30 seconds. Until it does,
  `agent_read` says so in its `note`, and Chat's thread has the reply only from the live stream, which leaves two seconds
  after the turn's end (DESIGN.md §8). So a finished reply goes from the thread and comes back with History's row, 18 to
  26 seconds later (measured with the window's own stream, not looked at in a window). rosetta looking sooner at the
  sessions that moved lately ends it, there and in `agent_read`, with nothing to change here.
- **"Used n tools" counts its cells of code** (DESIGN.md §8, "A stretch's line stays a count").

## Validation

- `agent-briefing.test.ts` (`agent-spark-briefing.test.ts` until MT-0): fresh endpoints and edited instructions, verified records, capability and ancestry refusals, missing briefs, and no folder MCP configuration.
- `compose-sparks.test.ts`: unsupported hatch has no durable side effects, and the existing hatch/list/open behavior.
- `agent-session.test.ts`: real native terminals with a scripted provider; hatch and run-id resume receive the briefing, and a terminal child launches its native bridge, lists the tools and calls `agents_list` on both births. Ordinary launches receive no spark briefing (since MT-0 they receive the plain-run briefing below), a legacy spark resumes by native id with its identity, and a failed pending preparation leaves its old terminal alive.
- `agent-providers.valid.json`: the optional capability declaration beside an older row that omits it; contracts fixtures remain tolerant of older daemons. Since CP-5a the claimed row carries `offers.spark` and the older row has no key.
- CP-5c: `agent-briefing.test.ts` briefs a spark over a `run-helper` agent and refuses a shared helper;
  `tool-plane-service.test.ts` lists a spark's birth its rows and its instructions, serves it nothing until it verifies,
  and keeps a plain birth beside it to a plain run's rows; `agent-runtime.test.ts` answers `offers.spark` true for a
  claim on the pin's own Codex; R23's self-test takes `run-helper` and refuses `helper`.
- CP-5c, on the real floor with a scripted helper (`run-helper-world.ts`, a real process with a real bridge under it):
  `run-helper-door.test.ts` holds who the door names; `run-helper-restart.test.ts` a Quit, a fieldd that restarts alone
  and a fieldd that crashes, for a person's run and a spark; `spark-held-run.test.ts` the words said to a held spark, a
  resume through another door, and a helper that dies.
- CP-5a: `agent-briefing.test.ts` refuses an unclaimed row `spark-not-offered` at hatch and at every birth before a fact is read, lets a deprecated row's claimed spark be born again, and leaves `forRun` unchanged; `compose-sparks.test.ts` shows that refusal writes no folder or record; `agent-runtime.test.ts` answers `offers.spark` on the real pin; R23's self-test holds the claim's four rotten shapes (no fields, a helper's process, unclaimed on a supported row, claimed on a preview row); `new-spark.test.ts` holds the sheet's order, its filter and its fallback.

The daemon witness uses an isolated `CARGO_TARGET_DIR` and disposable user roots. Native vendor delivery is covered by the upstream Claude and Codex briefing proofs. These are separate from a live-user Chat smoke and from authorizing helper-process callers.
