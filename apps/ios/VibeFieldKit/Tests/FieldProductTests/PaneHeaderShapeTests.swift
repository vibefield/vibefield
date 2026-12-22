import Foundation
import Testing

@testable import FieldProduct

// EL9 on the third side for the pane header's two answers: the bytes the contracts' zod parses (`agent-context.ts`,
// `agent-spend.ts`) are the bytes these parse. What the phone draws of them is refused where zod refuses it, each
// refusal an EDIT of a golden whose unedited baseline is read first; a newer desktop's keys and words are not.
//
// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first.

/// One wrong value in a golden.
private func wrong(_ name: String, _ path: [Step], _ value: JSONValue?) -> RemoteGoldenTests.RowEdit {
  .init(name: name, path: path, value: value)
}

@Suite struct AgentContextShapeTests {
  @Test func theFivePartsAddUpToWhatTheModelCounted() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.remote"))
    #expect(answer.usedTokens == 81852)
    #expect(answer.windowTokens == 400_000)
    #expect(answer.compactsAtTokens == 367_000)
    #expect(answer.reason == nil)
    let parts = try #require(answer.parts)
    let ids = parts.map { $0.id }
    #expect(ids == ["system", "mcp", "skills", "instructions", "conversation"])
    let names = parts.map { $0.name }
    #expect(names == ["System", "MCP servers", "Skills", "Instructions", "Conversation"])
    let counts = parts.map { $0.count }
    #expect(counts == [nil, 3, 5, 3, nil])
    let used = parts.reduce(Int64(0)) { $0 + ($1.tokens ?? 0) }
    #expect(used == answer.usedTokens)
    for part in parts {
      let held = part.rows.reduce(Int64(0)) { $0 + ($1.tokens ?? 0) }
      #expect(held == part.tokens, "\(part.id)")
    }
  }

  @Test func aRowSaysWhoseItIsWhatItHoldsAndWhyItCantBeUsed() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.remote"))
    let parts = try #require(answer.parts)
    let servers = parts[1].rows
    let kinds = servers.map { $0.kind }
    #expect(kinds == ["vibefield", nil, nil])
    let held = servers.map { $0.count }
    #expect(held == [56, 3, nil])
    let off = servers.map { $0.off }
    #expect(off == [nil, nil, "Not signed in"])
    #expect(servers[2].tokens == nil)
    // two files of one name are told apart by the word after it
    let files = parts[3].rows
    let named = files.map { $0.name }
    #expect(named == ["CLAUDE.md", "MEMORY.md", "CLAUDE.md"])
    let places = files.map { $0.of }
    #expect(places == ["vibe-field", "memory", "yours"])
  }

  @Test func aRowNamesTheThingsItHoldsEachWithItsFigureWhereItHasOne() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.remote"))
    let servers = try #require(answer.parts)[1].rows
    let named = servers.map { row in row.holds.map { $0.name } }
    #expect(named == [["canvas_list", "browser_open"], ["read", "update", "guide"], []])
    let figures = servers.map { row in row.holds.map { $0.tokens } }
    #expect(figures == [[nil, nil], [182, 171, 117], []])
  }

  @Test func aPartMayHaveOneFigureForAllItsRowsOrNothingInIt() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.one-figure"))
    let parts = try #require(answer.parts)
    let skills = parts[2]
    #expect(skills.tokens == 1068)
    let figures = skills.rows.compactMap { $0.tokens }
    #expect(figures.isEmpty)
    #expect(skills.rows.count == 2)
    let instructions = parts[3]
    #expect(instructions.tokens == nil)
    #expect(instructions.rows.isEmpty)
  }

  @Test func aPartMayBeCountedAndNoneOfItNamed() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.counted"))
    let parts = try #require(answer.parts)
    let counts = parts.map { $0.count }
    #expect(counts == [nil, 1, 3, nil, nil])
    let tokens = parts.map { $0.tokens }
    #expect(tokens == [12125, 114, 1068, nil, 61188])
    let rows = parts.map { $0.rows.count }
    #expect(rows == [3, 0, 0, 0, 2])
  }

  @Test func theTotalAloneSaysWhy() throws {
    let answer = try AgentContextResult(json: try Fixture.json("agent-context.total"))
    #expect(answer.usedTokens == 61240)
    #expect(answer.compactsAtTokens == nil)
    #expect(answer.parts == nil)
    #expect(answer.reason == "unsupported")
  }

  /// "Claude Docs", its first tool
  static let held: [Step] = [
    .key("parts"), .index(1), .key("rows"), .index(1), .key("holds"), .index(0),
  ]
  static let refusals = [
    wrong("usedTokens -1", [.key("usedTokens")], .int(-1)),
    wrong("usedTokens removed", [.key("usedTokens")], nil),
    wrong("windowTokens 0", [.key("windowTokens")], .int(0)),
    wrong("compactsAtTokens null", [.key("compactsAtTokens")], .null),
    wrong("reason \"\"", [.key("reason")], .string("")),
    wrong("reason of 33", [.key("reason")], .string(String(repeating: "a", count: 33))),
    wrong("parts null", [.key("parts")], .null),
    wrong("a part's id \"\"", [.key("parts"), .index(0), .key("id")], .string("")),
    wrong("a part with no rows key", [.key("parts"), .index(0), .key("rows")], nil),
    wrong("a part's tokens 1.5", [.key("parts"), .index(0), .key("tokens")], .double(1.5)),
    wrong("a row with no name", [.key("parts"), .index(1), .key("rows"), .index(0), .key("name")], nil),
    wrong("a row's kind \"\"", [.key("parts"), .index(1), .key("rows"), .index(0), .key("kind")], .string("")),
    wrong("a row's count -1", [.key("parts"), .index(1), .key("rows"), .index(0), .key("count")], .int(-1)),
    wrong("a row's holds null", [.key("parts"), .index(1), .key("rows"), .index(0), .key("holds")], .null),
    wrong("a held thing with no name", held + [.key("name")], nil),
    wrong("a held thing's tokens -1", held + [.key("tokens")], .int(-1)),
    wrong("a row's off \"\"", [.key("parts"), .index(1), .key("rows"), .index(2), .key("off")], .string("")),
  ]

  @Test(arguments: refusals)
  func anAnswerZodRefusesIsRefused(_ edit: RemoteGoldenTests.RowEdit) throws {
    let golden = try Fixture.json("agent-context.remote")
    _ = try AgentContextResult(json: golden)
    let refused = edited(golden, edit.path, edit.value)
    #expect(throws: WireDecodeError.self) { try AgentContextResult(json: refused) }
  }

  @Test func aNewerDesktopsKeysAndWordsAreNoRefusal() throws {
    let golden = try Fixture.json("agent-context.remote")
    let whole = try AgentContextResult(json: golden)
    let row: [Step] = [.key("parts"), .index(1), .key("rows"), .index(0)]
    var newer = edited(golden, [.key("later")], .int(1))
    newer = edited(newer, [.key("parts"), .index(0), .key("later")], .int(1))
    newer = edited(newer, row + [.key("later")], .int(1))
    let read = try AgentContextResult(json: newer)
    #expect(read == whole)
    let word = try AgentContextResult(json: edited(golden, row + [.key("kind")], .string("a-newer-kind")))
    #expect(word.parts?[1].rows[0].kind == "a-newer-kind")
    let part = try AgentContextResult(json: edited(golden, [.key("parts"), .index(0), .key("id")], .string("memory")))
    #expect(part.parts?[0].id == "memory")
  }
}

@Suite struct AgentSpendShapeTests {
  /// The one session a named pane's ask answers.
  static func pane() throws -> (AgentSpendResult, AgentSpendSession) {
    let answer = try AgentSpendResult(json: try Fixture.json("agent-spend.pane"))
    return (answer, try #require(answer.sessions.first))
  }

  static func cost(_ steps: [AgentSpendStep]) -> Int64 {
    steps.reduce(0) { $0 + ($1.amount.costMicroUsd ?? 0) }
  }

  @Test func aPanesStepsItsMembersAndItsKindsAddUp() throws {
    let (answer, session) = try Self.pane()
    #expect(answer.sessions.count == 1)
    #expect(answer.stepMs == 60000)
    #expect(session.key == "ses_a")
    #expect(session.total.coverage == .complete)
    #expect(session.total.amount.tokens == 139_437)
    #expect(session.total.amount.costMicroUsd == 604_262)
    #expect(session.workedMs == 204_000)
    #expect(Self.cost(session.steps) == 604_262)
    let kinds = AgentSpendKind.allCases.compactMap { session.total.byKind[$0]?.costMicroUsd }
    #expect(kinds == [112, 483_125, 33_300, 77_725, 10_000])
    let ofKinds = kinds.reduce(0, +)
    #expect(ofKinds == 604_262)
    let ofMembers = session.members.reduce(Int64(0)) { $0 + ($1.figure.amount.costMicroUsd ?? 0) }
    #expect(ofMembers == 604_262)
    for member in session.members {
      #expect(Self.cost(member.steps) == member.figure.amount.costMicroUsd)
    }
  }

  @Test func theAgentItselfComesFirstAndASubagentSaysItsKind() throws {
    let (_, session) = try Self.pane()
    let roots = session.members.map { $0.root }
    #expect(roots == [true, false])
    let kinds = session.members.map { $0.kind }
    #expect(kinds == [nil, "Explore"])
  }

  /// A step that only worked holds no token and no price, and says so by saying neither.
  @Test func aStepThatOnlyWorkedHasNoCost() throws {
    let (_, session) = try Self.pane()
    let root = try #require(session.members.first)
    let idle = root.steps[1]
    #expect(idle.amount.tokens == 0)
    #expect(idle.amount.costMicroUsd == nil)
    #expect(idle.byKind.isEmpty)
    #expect(idle.workedMs == 60000)
  }

  /// The older stretch's clock was kept without its moments: ten minutes, open for seven.
  @Test func theStretchesItWasOpenAreItsRunningTime() throws {
    let (_, session) = try Self.pane()
    let open = session.open.map { $0.openMs }
    #expect(open == [420_000, 300_000])
    let spans = session.open.map { $0.toMs - $0.fromMs }
    #expect(spans == [600_000, 300_000])
  }

  /// The board's own answer has the two a pane's does not: a figure that is at least this much, and one with no price.
  @Test func aPartFigureAndOneWithNoPriceAreReadAsThat() throws {
    let answer = try AgentSpendResult(json: try Fixture.json("agent-spend.valid"))
    let coverages = answer.sessions.map { $0.total.coverage }
    #expect(coverages.contains(.partial))
    let unpriced = answer.sessions.filter { $0.total.amount.costMicroUsd == nil }
    #expect(unpriced.count == 1)
    let tokens = unpriced.map { $0.total.amount.tokens }
    #expect(tokens.allSatisfy { $0 > 0 })
    let open = answer.sessions.flatMap { $0.open }
    #expect(open.isEmpty)
  }

  static let session: [Step] = [.key("sessions"), .index(0)]
  static let refusals = [
    wrong("sessions removed", [.key("sessions")], nil),
    wrong("stepMs a word", [.key("stepMs")], .string("60000")),
    wrong("key \"\"", session + [.key("key")], .string("")),
    wrong("total removed", session + [.key("total")], nil),
    wrong("coverage `most`", session + [.key("total"), .key("coverage")], .string("most")),
    wrong("tokens -1", session + [.key("total"), .key("tokens")], .int(-1)),
    wrong("costMicroUsd null", session + [.key("total"), .key("costMicroUsd")], .null),
    wrong("costMicroUsd 1.5", session + [.key("total"), .key("costMicroUsd")], .double(1.5)),
    wrong("a kind null", session + [.key("total"), .key("byKind"), .key("output")], .null),
    wrong("steps null", session + [.key("steps")], .null),
    wrong("a step with no at", session + [.key("steps"), .index(0), .key("at")], nil),
    wrong("a step's workedMs -1", session + [.key("steps"), .index(0), .key("workedMs")], .int(-1)),
    wrong("a member with no root", session + [.key("members"), .index(0), .key("root")], nil),
    wrong("others 0", session + [.key("members"), .index(1), .key("others")], .int(0)),
    wrong(
      "a stretch open for longer than it lasts", session + [.key("open"), .index(1), .key("openMs")], .int(300_001)),
  ]

  @Test(arguments: refusals)
  func anAnswerZodRefusesIsRefused(_ edit: RemoteGoldenTests.RowEdit) throws {
    let golden = try Fixture.json("agent-spend.pane")
    _ = try AgentSpendResult(json: golden)
    let refused = edited(golden, edit.path, edit.value)
    #expect(throws: WireDecodeError.self) { try AgentSpendResult(json: refused) }
  }

  @Test func aNewerDesktopsKeysAreNoRefusal() throws {
    let golden = try Fixture.json("agent-spend.pane")
    let whole = try AgentSpendResult(json: golden)
    var newer = edited(golden, [.key("later")], .int(1))
    newer = edited(newer, Self.session + [.key("later")], .int(1))
    newer = edited(newer, Self.session + [.key("total"), .key("byKind"), .key("thinking")], .object([:]))
    newer = edited(newer, Self.session + [.key("steps"), .index(0), .key("later")], .int(1))
    let read = try AgentSpendResult(json: newer)
    #expect(read == whole)
  }
}
