import Foundation

/// The union model the swarm renders — D-i7, the desktop's GT-4b shape adopted
/// rather than re-invented: ONE visual model, projected by pure functions from
/// either source, so the field has one stage and the views never branch on
/// where a bubble came from. Since IOS-6a it is also the reference's
/// `MonitorAgent` row: the project's colour, the pane it is worked in, the
/// unread mark and the stale flag ride the row, dressed by `FieldAssembly`.
/// (Corrected 2026-11-02, PG-3e, the review's [2]: the unread mark and the
/// stale flag are the OWNER's, read off the row by `fieldBubble(from:)`, the
/// grey being `row.stale || !fieldIsLive`; `FieldAssembly` dresses only the
/// colour and the open card's pane.)

/// How long a run's session has run: `before`, the seconds it ran before this run's terminal was born, and `total`, the
/// whole of it once the run has ended.
public struct AgentRunning: Sendable, Equatable {
  public let before: TimeInterval
  public let total: TimeInterval?

  public init(before: TimeInterval, total: TimeInterval? = nil) {
    self.before = before
    self.total = total
  }
}

/// What an agent bubble knows that a terminal cannot.
public struct AgentFacet: Sendable, Equatable {
  public let provider: AgentProvider
  /// The producer's word for the agent, as the snapshot carried it — see
  /// `AgentSnapshot.label`.
  public let label: String?
  public let modelName: String?
  public let branch: String?
  public let contextUsedPercent: Double?
  /// What this agent is waiting on right now (IOS-5c, K-D4).
  ///
  /// It rides the FACET rather than being fetched from a snapshot at the card,
  /// because the chips that answer a permission read the FEED and never the
  /// terminal's frame: this phone has no text access to a frame (they arrive
  /// as TRF1 bytes that only the Metal view can read), so an approval the user
  /// can tap is only ever something the agent stream said. Empty is the honest
  /// default — an agent that is not waiting has nothing to answer, and a
  /// terminal bubble has no agent facet at all.
  public let permissions: [AgentPermission]
  /// Why the agent is blocked, when it is, with the evidence the state line
  /// quotes (the tool, the question, the detail, the code — D-i19).
  public let blocker: AgentBlocker?
  public var blockerKind: AgentBlockerKind? { blocker?.kind }
  public let effort: AgentEffort?
  /// The root agent's latest reply; the body shows its first line.
  public let lastMessage: String?
  /// PG-3e — the run's cost as its owner priced it (the remote cut's `cost`): the body's total, the working shares'
  /// rank and the burn per hour. nil: no cost said, or not yet observed. (Corrected 2026-11-02, PG-3e: the facet
  /// carried Core's usage verbatim beside the phone's own `UsageLedger` history, which the body read for its total;
  /// both retired with the ledger. The owner keeps the ledger now.)
  public let cost: AgentCost?
  /// The tokens that cost is of. nil: the agent says none.
  public let tokens: Double?
  /// nil: its owner's row says no clock of its own, and a live run's is the time since the bubble's `createdAt`.
  public let running: AgentRunning?
  public let statusSince: Date?
  public let lastEvidenceAt: Date?
  /// G3's join: where this run's terminal is, and on whose desktop. nil for a
  /// feed that has no desktop behind it.
  public let join: AgentJoin?
  /// The catalog's row for this agent, as the snapshot carried it (AC-D9). nil
  /// draws the raw id and the letter — see `AgentSnapshot.catalogEntry`.
  public let catalogEntry: AgentCatalogEntry?
  /// PF-3 — what the run's own model switch can change, as its owner's row says. nil: none is offered (the run's
  /// adapter names no switch, a daemon before PF-3, or a feed with no desktop behind it).
  public let modelSwitch: AgentModelSwitch?

  /// What this agent is called on every surface: the catalog's label (AC-D4),
  /// else the label its row carries, else the raw id.
  public var providerName: String { provider.displayName(with: catalogEntry, orLabel: label) }
  /// The key its mark is drawn by in both atlases — the swarm's tiles and the
  /// card's glyphs: the catalog's `mark` (the id unless the row names another),
  /// else the id.
  public var markKey: String { provider.markKey(with: catalogEntry) }

  public init(
    provider: AgentProvider,
    label: String? = nil,
    modelName: String? = nil,
    branch: String? = nil,
    contextUsedPercent: Double? = nil,
    permissions: [AgentPermission] = [],
    blocker: AgentBlocker? = nil,
    effort: AgentEffort? = nil,
    lastMessage: String? = nil,
    cost: AgentCost? = nil,
    tokens: Double? = nil,
    running: AgentRunning? = nil,
    statusSince: Date? = nil,
    lastEvidenceAt: Date? = nil,
    join: AgentJoin? = nil,
    catalogEntry: AgentCatalogEntry? = nil,
    modelSwitch: AgentModelSwitch? = nil
  ) {
    self.provider = provider
    self.label = label
    self.modelName = modelName
    self.branch = branch
    self.contextUsedPercent = contextUsedPercent
    self.permissions = permissions
    self.blocker = blocker
    self.effort = effort
    self.lastMessage = lastMessage
    self.cost = cost
    self.tokens = tokens
    self.running = running
    self.statusSince = statusSince
    self.lastEvidenceAt = lastEvidenceAt
    self.join = join
    self.catalogEntry = catalogEntry
    self.modelSwitch = modelSwitch
  }
}

/// What a remote bubble knows, and what the card needs to open it.
public struct RemoteFacet: Sendable, Equatable {
  public let deviceID: String
  public let deviceName: String
  /// The session's id on the PEER — there is no local session until attach.
  public let sessionID: String
  public let attachable: Bool
  /// Whether the HOST permits writes at all; who gets them is decided at attach.
  public let readWrite: Bool
  public let cwdLabel: String?

  public init(
    deviceID: String,
    deviceName: String,
    sessionID: String,
    attachable: Bool,
    readWrite: Bool,
    cwdLabel: String? = nil
  ) {
    self.deviceID = deviceID
    self.deviceName = deviceName
    self.sessionID = sessionID
    self.attachable = attachable
    self.readWrite = readWrite
    self.cwdLabel = cwdLabel
  }
}

/// One citizen of the field. Exactly one facet is non-nil: a bubble is an
/// agent's or a peer's, and the absent facet is what tells the model to draw a
/// hollow rather than a body.
///
/// (Corrected 2026-11-02, PG-3e, design v2 §2.3 and the review's [1]: on the
/// remote cut a BARE terminal, home or peer, has NEITHER facet —
/// `fieldBubble(from: RemoteFieldRow)` maps every terminal row with `agent: nil,
/// remote: nil`. It is a hollow, and its glyph is the terminal prompt
/// (`glyph`). At most one facet is non-nil; never both.)
public struct FieldBubble: Identifiable, Sendable, Equatable {
  public let id: String
  /// The headline.
  public let project: String
  /// The one-line truth under it.
  public let detail: String
  public let status: AgentVisualStatus
  /// What the card header's hue still hashes (D-i16). Split from `id` because
  /// the two sources key it differently and both reasons are findings.
  public let identityKey: String
  public let createdAt: Date
  public let agent: AgentFacet?
  public let remote: RemoteFacet?
  /// The project's colour (record §02): the tag before the name, the flood,
  /// the centre light. nil is the ramp — a bare terminal belongs to no
  /// project, and an agent whose project has not been dealt yet wears it too.
  public var color: SwarmColor?
  /// Evidence recency is presentation metadata, never a fourth status. Since PG-3e the row's own: a home row's
  /// owner's `stale`, a peer's desktop standing, or the phone-only grey while no live home answers.
  public var stale: Bool
  /// Worked in the pane the user has in front of them: the open card's subject.
  public var active: Bool
  /// Shown in the phone's one pane, the open card (D-i12). Its band and light
  /// are the theme's ink, never a pane colour: one pane needs no colour to
  /// tell it from another (asked for 2026-10-18).
  public var mounted: Bool
  /// A reply nobody has looked at, by its OWNER's mark (`MonitorAgentRow.unread`) since PG-3e: a row the desktop's
  /// window showed is never unread. (Corrected 2026-11-02, PG-3e: it was the phone's own `UnreadLedger`'s, "finished
  /// something while another session had the card", which retired.)
  public var unread: Bool
  /// PG-3e — the desktop a PEER's row lives on, by name: the host line every body from another desktop wears (the
  /// window's `hostLine`, agent or terminal). nil on the home's own rows and on every source with no desktop.
  public let host: String?
  /// PG-3e — the row's MODEL id (`MonitorAgentRow.id`), which `agent.reportShown` names. nil on the mock.
  public let modelId: String?
  /// PG-3e — the row's board KEY (`runtimeRunId`), which a resume or a stop names. nil on the mock.
  public let runKey: String?
  /// Item 154 — a BARE terminal's pane join (the remote row's `terminal`): the session its card attaches to, on the
  /// desktop that owns it. Not a facet (the facet doc's "at most one" stands): a bare terminal still draws hollow, and
  /// an agent's join stays its facet's. Read through `join`, never directly. nil on every agent and on the mock.
  public let terminalJoin: AgentJoin?
  /// IOS-12b (PC-D5 A, one need, one count) — the run is a spark's (`AgentRemoteRow.ofSpark`): its own session, or an
  /// agent it started. Its wait is counted on Chat, with its spark, so Field's badge leaves it out; its bubble still
  /// turns orange. false on every run a person started, on every bare terminal and on the mock.
  public let ofSpark: Bool
  /// SE-2 (SE-P6; DESIGN.md §8 "The phone's profile token", the lens on Field) — the home's profile the run is under
  /// (`MonitorAgentRow.profileSet`), which the phone's lens keys on: only on the home's own rows, a profile id being a
  /// desktop's own (SE-2n, 2026-11-06). nil on a peer's row and on every source with no desktop. The swarm's recede
  /// reads it (`GodviewRecede.swarm`, FieldHome), as the list, the rain and the timeline read the row's.
  public let profileSet: String?

  public init(
    id: String,
    project: String,
    detail: String,
    status: AgentVisualStatus,
    identityKey: String,
    createdAt: Date,
    agent: AgentFacet? = nil,
    remote: RemoteFacet? = nil,
    color: SwarmColor? = nil,
    stale: Bool = false,
    active: Bool = false,
    mounted: Bool = false,
    unread: Bool = false,
    host: String? = nil,
    modelId: String? = nil,
    runKey: String? = nil,
    terminalJoin: AgentJoin? = nil,
    ofSpark: Bool = false,
    profileSet: String? = nil
  ) {
    self.id = id
    self.project = project
    self.detail = detail
    self.status = status
    self.identityKey = identityKey
    self.createdAt = createdAt
    self.agent = agent
    self.remote = remote
    self.color = color
    self.stale = stale
    self.active = active
    self.mounted = mounted
    self.unread = unread
    self.host = host
    self.modelId = modelId
    self.runKey = runKey
    self.terminalJoin = terminalJoin
    self.ofSpark = ofSpark
    self.profileSet = profileSet
  }

  /// Item 154 — the card's join, whatever the body is: an agent's run, or a bare terminal's pane. Every reader of a
  /// card's terminal reads this (the face, the badge's desktop, the keyring's sessions, the DEBUG auto-open).
  public var join: AgentJoin? { agent?.join ?? terminalJoin }
}

/// nil when the session has left the field (exited/failed) — the same law as
/// `classifyAgentStatus`, kept in one place so a dead agent cannot reach the
/// stage through a second door.
public func fieldBubble(from snapshot: AgentSnapshot) -> FieldBubble? {
  guard let status = classifyAgentStatus(snapshot.state) else { return nil }
  let state = snapshot.state
  return FieldBubble(
    id: snapshot.id,
    project: snapshot.project,
    detail: agentDetail(state, status: status),
    status: status,
    // Agents keep hashing the RUNTIME alias, as the desktop did: it is the
    // handle that survives a session's state churn.
    identityKey: snapshot.runtimeSessionID,
    createdAt: snapshot.createdAt,
    agent: AgentFacet(
      provider: snapshot.provider,
      label: snapshot.label,
      modelName: state?.modelName,
      branch: state?.branch,
      contextUsedPercent: state?.contextUsedPercent,
      // The card's chips are derived from this and nothing else. `?? []` is
      // not a default standing in for missing news: a snapshot with no state
      // has not reported yet, and "not reported" is not "waiting".
      permissions: state?.permissions ?? [],
      blocker: status == .blocked ? agentBlocker(state) : nil,
      effort: state?.effort,
      lastMessage: state?.lastAssistantMessage,
      cost: agentCost(state?.usage),
      statusSince: state?.statusSince,
      lastEvidenceAt: state?.lastEvidenceAt,
      join: snapshot.join,
      catalogEntry: snapshot.catalogEntry),
    // NEVER both facets. "Exactly one facet is non-nil" is what tells the
    // renderer to draw a body rather than a hollow, so an agent whose PTY is
    // published does NOT become a remote bubble — the card resolves the join
    // itself (`agentTerminalFace`). (Corrected 2026-11-02, PG-3e: "at most
    // one" — a bare terminal on the remote cut has neither; see `FieldBubble`.)
    remote: nil)
}

/// PG-3e — a snapshot's usage as the owner's cost: the USD, its coverage word, and the per-minute rate as USD an hour
/// (J3 (a)). No USD is no cost, which draws the same "—", unpriced, as a cost the owner says is unavailable. A USD
/// with no coverage word reads `unavailable`, the ledger's own default for a run with none, so no total is drawn
/// that nothing priced.
public func agentCost(_ usage: AgentUsage?) -> AgentCost? {
  guard let usage, let usd = usage.costUsd else { return nil }
  return AgentCost(
    usd: usd, coverage: usage.costCoverage?.rawValue ?? AgentCostCoverage.unavailable.rawValue,
    burnPerHour: usage.costRatePerMin.map { $0 * 60 })
}

/// Ported from the desktop's `monitorAgentFromRemote`, where every clause is a
/// finding rather than a preference (§10.2).
public func fieldBubble(from row: RemoteSessionRow) -> FieldBubble {
  let id = row.id
  let host = row.host
  let session = row.session
  // The JS truthiness clause, kept: an EMPTY label is no label, and rendering
  // `host · ` would hang a separator on nothing. It governs EVERY use of the
  // field below, the facet included — the desktop can pass its raw value on
  // because every JS consumer writes `if (cwdLabel)` and `""` is falsy there,
  // but a Swift consumer writes `if let cwd` and would bind an empty string
  // into an empty row. The peer's literal answer is not lost: the row keeps it
  // untouched in `RemoteSessionInfo`, and normalizing belongs in the
  // projection, never at the mesh seam that records what the peer said.
  let label = (session.cwdLabel?.isEmpty == false) ? session.cwdLabel : nil
  let untitled = session.title.isEmpty ? "remote" : session.title
  return FieldBubble(
    id: id,
    project: folderName(label, fallback: untitled),
    // The host rides in the detail as well as in the facet, because the detail
    // is what the swarm reads out: "a path with no machine attached to it" is
    // exactly the confusion GT-3's finding warned of.
    detail: label.map { "\(host.deviceName) · \($0)" } ?? host.deviceName,
    status: classifyTerminalStatus(session.activityKind),
    // The card header's hue keys by the QUALIFIED id, so the same session id
    // on two peers is two colours (D-i16 keeps the hue there, not on the field).
    identityKey: id,
    createdAt: Date(timeIntervalSince1970: Double(session.createdAtMs) / 1000),
    agent: nil,
    remote: RemoteFacet(
      deviceID: host.deviceID,
      deviceName: host.deviceName,
      sessionID: session.sessionID,
      attachable: session.attachable,
      readWrite: session.readWrite,
      cwdLabel: label))
}

// MARK: - The field's ledger (the desktop's `assembleMonitorAgents` + its folds)

/// Everything the field decides ABOUT the rows rather than from them, folded
/// once per projection: the project colours (D-i13) and the one pane (D-i12).
/// A plain value the home screen keeps and folds; every rule inside is a pure
/// function with its own tests.
///
/// (Corrected 2026-11-02, PG-3e: it folded a usage ledger, an unread ledger,
/// the 30 s freshness rule and the DS-8 desktop grey too. The row carries its
/// owner's cost, `unread` and `stale` now, and the phone-only grey is the
/// link's (`FieldLink.fieldIsLive`), so the dress only colours and mounts.)
public struct FieldAssembly: Sendable {
  public var projects: ProjectLedger
  /// The theme's tint; the home screen swaps it with the colour scheme.
  public var tint: ProjectTint

  public init(tint: ProjectTint, projects: ProjectLedger = .empty) {
    self.tint = tint
    self.projects = projects
  }

  /// Fold one projection and dress its rows. `cardSubjectID` is the open card's body: the VISUAL id
  /// (`selection.id`), which a bubble's `id` is.
  public mutating func fold(_ bubbles: [FieldBubble], cardSubjectID: String?) -> [FieldBubble] {
    projects = projects.dealing(bubbles.filter { $0.agent != nil }.map(\.project))
    return bubbles.map { bubble in
      // Never rebuilt: every fact the row carries rides through the dress — its ids (F1), its owner's `stale` and
      // `unread` (F2).
      var dressed = bubble
      if bubble.agent != nil {
        dressed.color = projects.seqByKey[bubble.project].map { SwarmColor.project($0, tint) }
      }
      dressed.active = bubble.id == cardSubjectID
      dressed.mounted = dressed.active
      return dressed
    }
  }
}

/// PG-3e (the review's [1]; J-E3) — the mark a bubble wears, decided where a row can test it: `BubbleGlyph` draws it.
public enum FieldBubbleGlyph: Equatable, Sendable {
  /// The terminal prompt: a shell is running, and nothing says who drives it.
  case terminalPrompt
  /// An agent's mark, by its catalog mark key (`AgentGlyph`: the drawn glyph, or its letter).
  case agentMark(String)
}

extension FieldBubble {
  /// What `BubbleGlyph` draws for this bubble: an agent its mark; anything else a terminal, the prompt (a peer's
  /// terminal session, and since PG-3e a bare terminal on the home or a peer, which has neither facet).
  public var glyph: FieldBubbleGlyph {
    if remote == nil, let agent { return .agentMark(agent.markKey) }
    return .terminalPrompt
  }
}
