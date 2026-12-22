import Foundation

// `agent.spend` of one run, read on the phone (`packages/contracts/src/agent-spend.ts`): what the session has used since
// it began and what that costs at API list prices, for the card the pill's time opens (DESIGN.md §8 "The pane header's
// cards"). Money is whole micro-dollars, so the parts add up exactly: a session's steps to its total, a member's steps to
// its own, the kinds to the figure they stand under.
//
// Read as `AgentContextShapes.swift` reads its answer: each field the phone draws as zod reads it, and the rest (a
// session's title, project, models and window, a member's id and model, the gaps behind `partial`) not at all.

/// Tokens and what they cost.
public struct AgentSpendAmount: Sendable, Equatable {
  public let tokens: Int64
  /// nil: nothing of it has a price, and a reader shows the tokens, never $0
  public let costMicroUsd: Int64?

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendAmount", value: json)
    try self.init(of: &object)
  }

  init(of object: inout WireObject) throws {
    tokens = try object.integer("tokens", atLeast: 0)
    costMicroUsd = try object.typedInt("costMicroUsd", atLeast: 0)
  }
}

/// The four kinds of token a price list knows, and `other`: money that belongs to no token (a web search, a fee on each
/// request).
public enum AgentSpendKind: String, Sendable, CaseIterable {
  case input, cacheWrite, cacheRead, output, other

  /// An amount's split by kind (`byKind`). A kind with nothing in it is left out.
  static func split(_ object: inout WireObject) throws -> [AgentSpendKind: AgentSpendAmount] {
    guard let json = try object.present("byKind") else { return [:] }
    var kinds = try WireObject(shape: "AgentSpendKinds", value: json)
    var split: [AgentSpendKind: AgentSpendAmount] = [:]
    for kind in allCases {
      split[kind] = try kinds.strictObject(kind.rawValue, AgentSpendAmount.init(json:))
    }
    return split
  }
}

/// `partial`: at least this much. Part of it has no price, was never written down, or has not been read yet.
public enum AgentSpendCoverage: String, Sendable { case complete, partial }

/// What a session, or one of its members, used.
public struct AgentSpendFigure: Sendable, Equatable {
  public let amount: AgentSpendAmount
  public let coverage: AgentSpendCoverage
  public let byKind: [AgentSpendKind: AgentSpendAmount]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendFigure", value: json)
    try self.init(of: &object)
  }

  init(of object: inout WireObject) throws {
    amount = try AgentSpendAmount(of: &object)
    coverage = try object.requiredClosed("coverage", AgentSpendCoverage.self)
    byKind = try AgentSpendKind.split(&object)
  }
}

/// One step that holds something. `at` is its first moment, a whole multiple of the answer's `stepMs`.
public struct AgentSpendStep: Sendable, Equatable {
  public let at: Int64
  public let amount: AgentSpendAmount
  public let byKind: [AgentSpendKind: AgentSpendAmount]
  public let workedMs: Int64?

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendStep", value: json)
    at = try object.integer("at", atLeast: 0)
    amount = try AgentSpendAmount(of: &object)
    byKind = try AgentSpendKind.split(&object)
    workedMs = try object.typedInt("workedMs", atLeast: 0)
  }
}

/// The agent itself (`root`), one of its subagents, or the rest of them as one (`others`, past the dearest 40).
public struct AgentSpendMember: Sendable, Equatable {
  public let root: Bool
  /// how many subagents this one stands for; nil: it is a single one
  public let others: Int64?
  /// a subagent's kind, in its agent's own word
  public let kind: String?
  public let figure: AgentSpendFigure
  /// oldest first
  public let steps: [AgentSpendStep]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendMember", value: json)
    root = try object.flag("root")
    others = try object.typedInt("others", atLeast: 1)
    kind = try object.typedString("kind")
    figure = try AgentSpendFigure(of: &object)
    steps = try object.strictRows("steps", AgentSpendStep.init(json:)) ?? []
  }
}

/// A stretch the pane was open: `openMs` of the time from `fromMs` to `toMs`, all of it for a run its desktop timed
/// itself. A clock kept without its moments is one stretch that was open for part of it.
public struct AgentSpendOpen: Sendable, Equatable {
  public let fromMs: Int64
  public let toMs: Int64
  public let openMs: Int64

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendOpen", value: json)
    fromMs = try object.integer("fromMs")
    toMs = try object.integer("toMs")
    openMs = try object.integer("openMs", atLeast: 0)
    guard openMs <= toMs - fromMs else {
      throw WireDecodeError(shape: object.shape, reason: "open for longer than it lasts")
    }
  }
}

/// One running pane with every conversation it has held.
public struct AgentSpendSession: Sendable, Equatable {
  /// History's id of its first conversation
  public let key: String
  /// when it was open, oldest first, the last to now while the pane runs. Laid end to end they are its running time
  public let open: [AgentSpendOpen]
  /// its whole life, its subagents too
  public let total: AgentSpendFigure
  public let workedMs: Int64?
  public let members: [AgentSpendMember]
  /// oldest first
  public let steps: [AgentSpendStep]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendSession", value: json)
    key = try object.text("key", 1...Int.max)
    open = try object.strictRows("open", AgentSpendOpen.init(json:)) ?? []
    total = try object.requiredObject("total", AgentSpendFigure.init(json:))
    workedMs = try object.typedInt("workedMs", atLeast: 0)
    members = try object.strictRows("members", AgentSpendMember.init(json:)) ?? []
    steps = try object.strictRows("steps", AgentSpendStep.init(json:)) ?? []
  }
}

/// `agent.spend`'s answer. A pane whose agent History doesn't read answers no session, and its row's own figure stands.
public struct AgentSpendResult: Sendable, Equatable {
  /// the step it was cut by, coarser than the ask's where the pane is long
  public let stepMs: Int64?
  public let sessions: [AgentSpendSession]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentSpendResult", value: json)
    stepMs = try object.typedInt("stepMs")
    sessions = try object.requiredArray(strict: "sessions").map(AgentSpendSession.init(json:))
  }
}
