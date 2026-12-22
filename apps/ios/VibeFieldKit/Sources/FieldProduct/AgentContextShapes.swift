import Foundation

// `agent.context`, read on the phone (`packages/contracts/src/agent-context.ts`): what stands in a run's context window,
// part by part, for the card the pill's ring opens (DESIGN.md §8 "The pane header's cards"). The desktop puts every word
// on it; the phone draws them.
//
// Every field the phone draws is read as zod reads it (`AgentRemoteShapes.swift`'s strict reads), so one that is wrong
// refuses the answer, and an OPEN word (a part's `id`, a row's `kind`, `reason`) is kept as it came. What nothing here
// draws is not read: what the author of a tool or a skill says of it, which the desktop says in a bubble under its
// pointer, and a row's `path`, which no phone is sent.

/// One thing a row holds: a server's tool, a source's skill.
public struct AgentContextItem: Sendable, Equatable {
  public let name: String
  /// nil: the agent gives no figure for it alone
  public let tokens: Int64?

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentContextItem", value: json)
    name = try object.text("name", 1...Int.max)
    tokens = try object.typedInt("tokens", atLeast: 0)
  }
}

/// One row of a part: a server, the skills of one source, a file of instructions, a kind of message.
public struct AgentContextRow: Sendable, Equatable {
  public let name: String
  /// nil: the agent gives no figure for it alone
  public let tokens: Int64?
  /// whose it is, for its mark: `vibefield`, `agent`, `yours`, `project`, `plugin`, or a newer desktop's word
  public let kind: String?
  /// the word after a file's name that tells two of them apart: its folder by name, or whose it is
  public let of: String?
  /// how many things it holds, those with no name here too
  public let count: Int64?
  /// the ones it names
  public let holds: [AgentContextItem]
  /// a server that can't be used, and why, in words
  public let off: String?

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentContextRow", value: json)
    name = try object.text("name", 1...Int.max)
    tokens = try object.typedInt("tokens", atLeast: 0)
    kind = try object.typedString("kind", 1...Int.max)
    of = try object.typedString("of")
    count = try object.typedInt("count", atLeast: 0)
    holds = try object.strictRows("holds", AgentContextItem.init(json:)) ?? []
    off = try object.typedString("off", 1...Int.max)
  }
}

/// One part of the window. `id` picks its colour; one this build does not know is drawn by its `name`, in the ink.
public struct AgentContextPart: Sendable, Equatable {
  public let id: String
  public let name: String
  public let tokens: Int64?
  /// how many there are: servers, skills, files
  public let count: Int64?
  /// none where nothing is in it, or where the agent counts what is and names none of it
  public let rows: [AgentContextRow]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentContextPart", value: json)
    id = try object.text("id", 1...Int.max)
    name = try object.text("name", 1...Int.max)
    tokens = try object.typedInt("tokens", atLeast: 0)
    count = try object.typedInt("count", atLeast: 0)
    rows = try object.requiredArray(strict: "rows").map(AgentContextRow.init(json:))
  }
}

/// `agent.context`'s answer. Where every part has a figure they add up to `usedTokens`.
public struct AgentContextResult: Sendable, Equatable {
  public let usedTokens: Int64
  public let windowTokens: Int64
  /// where the agent makes room by itself; nil: it waits until the window is full
  public let compactsAtTokens: Int64?
  /// nil: the total alone, and `reason` says why
  public let parts: [AgentContextPart]?
  /// `unread` (a later ask may answer), `unsupported` (nobody can say this agent's parts), or a newer desktop's word
  public let reason: String?

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AgentContextResult", value: json)
    usedTokens = try object.integer("usedTokens", atLeast: 0)
    windowTokens = try object.integer("windowTokens", atLeast: 1)
    compactsAtTokens = try object.typedInt("compactsAtTokens", atLeast: 1)
    parts = try object.strictRows("parts", AgentContextPart.init(json:))
    reason = try object.typedString("reason", 1...32)
  }
}
