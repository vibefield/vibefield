import FieldAgents
import FieldProduct
import SwiftUI
import Testing

@testable import FieldHome

@Suite("the context bar gives each part its share of the window, and the whole of it to what is gone into")
struct ContextBarTests {
  private static let width: CGFloat = 308

  private static func window(_ name: String) throws -> AgentContextResult {
    try AgentContextResult(json: HomeFixture.json(name))
  }

  private static func near(_ a: CGFloat, _ b: Double) -> Bool { abs(Double(a) - b) < 0.01 }

  @Test("a piece for each part, side by side, the smallest still seen, and hatched where the agent makes room")
  func theParts() throws {
    let window = try Self.window("agent-context.remote")
    let bar = ContextBarLayout(window, open: [], width: Self.width)
    let parts = bar.pieces.map { $0.part }
    #expect(parts == [0, 1, 2, 3, 4])
    // 14,916, 1,105, 826, 21,129 and 43,876 of 400,000, and no part under 1.1% of the bar
    let shares = [0.03729, 0.011, 0.011, 0.0528225, 0.10969]
    var x = 0.0
    for (piece, share) in zip(bar.pieces, shares) {
      #expect(Self.near(piece.x, x))
      #expect(Self.near(piece.width, share * 308 - 2))
      x += share * 308
    }
    let hatch = try #require(bar.hatch)
    #expect(Self.near(hatch, 308 * 0.9175))
  }

  @Test("a part with no figure has no piece, and a row with none has no share")
  func noFigure() throws {
    let bar = ContextBarLayout(try Self.window("agent-context.one-figure"), open: [], width: Self.width)
    let parts = bar.pieces.map { $0.part }
    #expect(parts == [0, 1, 2, 4])
    let skills = try #require(bar.pieces.first { $0.part == 2 })
    #expect(skills.rows.isEmpty)
    let remote = ContextBarLayout(try Self.window("agent-context.remote"), open: [], width: Self.width)
    let servers = try #require(remote.pieces.first { $0.part == 1 })
    let rows = servers.rows.map { $0.at }
    #expect(rows == [0, 1])
    // side by side in their part, as one
    #expect(Self.near(servers.rows[0].width, Double(servers.width) * 635 / 1105))
    #expect(Self.near(servers.rows[1].x, Double(servers.rows[0].width)))
    let shades = servers.rows.map { $0.shade }
    #expect(shades == [1, 1])
  }

  @Test("an opened part has the whole bar, those before it fold to the left and those after it to the right")
  func anOpenedPart() throws {
    let bar = ContextBarLayout(try Self.window("agent-context.remote"), open: [2], width: Self.width)
    let xs = bar.pieces.map { $0.x }
    let widths = bar.pieces.map { $0.width }
    #expect(xs == [0, 0, 0, 308, 308])
    #expect(widths == [0, 0, 308, 0, 0])
    #expect(bar.hatch == nil)
    // its rows have it in their shades, 2 apart
    let rows = bar.pieces[2].rows
    let shades = rows.map { $0.shade }
    #expect(shades == [1, 0.76, 0.56])
    #expect(Self.near(rows[1].x, Double(rows[0].width) + 2))
    #expect(Self.near(rows[2].x + rows[2].width, 308))
  }

  @Test("and so has an opened row of it, its neighbours folded the same way and what it holds in its place")
  func anOpenedRow() throws {
    let bar = ContextBarLayout(try Self.window("agent-context.remote"), open: [2, 1], width: Self.width)
    let skills = bar.pieces[2]
    #expect(skills.width == 308)
    let xs = skills.rows.map { $0.x }
    let widths = skills.rows.map { $0.width }
    #expect(xs == [0, 0, 308])
    #expect(widths == [0, 308, 0])
    let shades = skills.held.map { $0.shade }
    #expect(shades == [1, 0.76])
    // 236 and 98 of 334, with a gap between them
    #expect(Self.near(skills.held[0].width, 306.0 * 236 / 334))
    #expect(Self.near(skills.held[1].x + skills.held[1].width, 308))
  }

  @Test("the first of many stand apart and the palest as one")
  func many() throws {
    let tools = (0..<10).map { JSONValue.object(["name": .string("t\($0)"), "tokens": .int(10)]) }
    let server = JSONValue.object(["name": .string("s"), "tokens": .int(100), "holds": .array(tools)])
    let part = JSONValue.object([
      "id": .string("mcp"), "name": .string("MCP servers"), "tokens": .int(100), "rows": .array([server]),
    ])
    let window = try AgentContextResult(
      json: .object(["usedTokens": .int(100), "windowTokens": .int(1000), "parts": .array([part])]))
    let held = ContextBarLayout(window, open: [0, 0], width: Self.width).pieces[0].held
    let gaps = zip(held, held.dropFirst()).map { (($1.x - $0.x - $0.width) * 100).rounded() / 100 }
    #expect(gaps == [2, 2, 2, 2, 2, 2, 0, 0, 0])
    #expect(Self.near(held[9].x + held[9].width, 308))
  }

  @Test("the total alone has no pieces, and a full window still ends at the bar's own end")
  func theEnds() throws {
    #expect(ContextBarLayout(try Self.window("agent-context.total"), open: [], width: Self.width).pieces.isEmpty)
    func part(_ id: String, _ tokens: Int64) -> JSONValue {
      .object(["id": .string(id), "name": .string(id), "tokens": .int(tokens), "rows": .array([])])
    }
    let full = try AgentContextResult(
      json: .object([
        "usedTokens": .int(1000), "windowTokens": .int(1000),
        "parts": .array([part("system", 1), part("mcp", 1), part("conversation", 998)]),
      ]))
    let last = try #require(ContextBarLayout(full, open: [], width: Self.width).pieces.last)
    #expect(Self.near(last.x + last.width + ContextBarLayout.gap, 308))
  }

  @Test("an opened part's rows step down from its own colour, and the last shade stands for the rest")
  func theShades() {
    #expect(ContextBarLayout.shade(0) == 1)
    #expect(ContextBarLayout.shade(3) == 0.42)
    #expect(ContextBarLayout.shade(40) == 0.2)
  }
}

@Suite("the context card stands at the whole window, in a part of it, or in a row that names what it holds")
struct ContextPageTests {
  private static func page(_ name: String, _ into: String...) throws -> ContextPage {
    ContextPage(try AgentContextResult(json: HomeFixture.json(name)), into: into)
  }

  @Test("the whole window lists its parts, each a piece of the bar, and one with anything in it is gone into")
  func theWhole() throws {
    let page = try Self.page("agent-context.remote")
    let steps = page.lines.map { $0.step }
    #expect(steps == ["system", "mcp", "skills", "instructions", "conversation"])
    let marks = page.lines.indices.map(page.mark)
    #expect(marks == Array(repeating: .chip(1), count: 5))
    #expect(page.name == nil)
    #expect(page.bar)
    #expect(
      page.spoken
        == "System 15k, MCP servers 1.1k, Skills 826, Instructions 21k, Conversation 44k")
  }

  @Test("a part lists its rows, and those that name what they hold are gone into")
  func aPart() throws {
    let servers = try Self.page("agent-context.remote", "mcp")
    #expect(servers.name == "MCP servers")
    #expect(servers.words == "1.1k tokens")
    let steps = servers.lines.map { $0.step }
    #expect(steps == ["vibefield", "Claude Docs", nil])
    let figures = servers.lines.map { $0.figure }
    #expect(figures == ["635", "470", "Not signed in"])
    // each says whose it is, and rows that are not things wear their piece's shade
    #expect(servers.mark(at: 1) == .glyph)
    let system = try Self.page("agent-context.remote", "system")
    let marks = system.lines.indices.map(system.mark)
    #expect(marks == [.chip(1), .chip(0.76)])
  }

  @Test("a row lists what it holds as it came, each thing the shade of its piece of the bar")
  func aRow() throws {
    let docs = try Self.page("agent-context.remote", "mcp", "Claude Docs")
    #expect(docs.name == "Claude Docs")
    #expect(docs.words == "470 tokens")
    let names = docs.lines.map { $0.name }
    #expect(names == ["read", "update", "guide"])
    let marks = docs.lines.indices.map(docs.mark)
    #expect(marks == [.chip(1), .chip(0.76), .chip(0.56)])
    #expect(docs.lines.allSatisfy { $0.step == nil })
    #expect(docs.bar)
    #expect(docs.spoken == "read 182, update 171, guide 117")
    #expect(docs.more == nil)
  }

  @Test("with no figures for a bar to divide there is none, no chip, and the head counts what is held")
  func noFigures() throws {
    let own = try Self.page("agent-context.remote", "mcp", "vibefield")
    #expect(own.words == "635 tokens")
    #expect(own.more == "and 54 more")
    #expect(!own.bar)
    #expect(own.mark(at: 0) == nil)
    let skills = try Self.page("agent-context.one-figure", "skills")
    #expect(!skills.bar)
    #expect(skills.words == "1.1k tokens")
    let grok = try Self.page("agent-context.one-figure", "skills", "Grok")
    #expect(grok.words == "2 skills")
    #expect(!grok.bar)
    let yours = try Self.page("agent-context.one-figure", "skills", "Yours")
    #expect(yours.words == "1 skill")
    // nor is there one for a part whose rows alone have figures: it has no piece to give the bar to
    let rows = JSONValue.array([.object(["name": .string("Replies"), "tokens": .int(40)])])
    let part = JSONValue.object(["id": .string("conversation"), "name": .string("Conversation"), "rows": rows])
    let loose = try AgentContextResult(
      json: .object(["usedTokens": .int(40), "windowTokens": .int(1000), "parts": .array([part])]))
    #expect(!ContextPage(loose, into: ["conversation"]).bar)
    // the whole window keeps its bar for the total, whatever else is known
    #expect(try Self.page("agent-context.total").bar)
  }

  @Test("an answer that lacks what was gone into leaves it a step at a time, and none is astray before one came")
  func astray() throws {
    #expect(ContextPage(nil, into: ["mcp", "figma"]).astray == 0)
    let gone = try Self.page("agent-context.remote", "mcp", "figma")
    #expect(gone.astray == 1)
    #expect(gone.name == "MCP servers")
    // a server that can't be used holds nothing to go into
    #expect(try Self.page("agent-context.remote", "mcp", "linear").astray == 1)
    #expect(try Self.page("agent-context.remote", "agents", "review").astray == 2)
  }

  @Test("a part that is counted and not named holds something, and only one with nothing said of it holds none")
  func nothingInIt() throws {
    let counted = try Self.page("agent-context.counted").lines
    let faint = counted.map { $0.faint }
    #expect(faint == [false, false, false, true, false])
    #expect(counted[3].figure == "None")
    #expect(counted[2].step == nil)
    // some count what is not there
    let zero = try AgentContextPart(
      json: .object([
        "id": .string("skills"), "name": .string("Skills"), "count": .int(0), "tokens": .int(0), "rows": .array([]),
      ]))
    #expect(zero.isNone)
  }
}

@Suite("the cost climbs along the time a session was open")
struct SpendStoryTests {
  private static func story() throws -> SpendStory {
    try #require(SpendStory(AgentSpendResult(json: HomeFixture.json("agent-spend.pane"))))
  }

  /// the golden's first moment
  private static let start: Int64 = 1_797_930_000_000

  @Test("stretches are laid end to end, one kept without its moments is spread evenly, and a gap is its joint")
  func theAxis() throws {
    let session = try Self.story().session
    let axis = SpendAxis(session.open)
    #expect(axis.length == 720_000)
    // ten minutes that were open for seven; then twenty-nine with no pane; then five, all open
    let moments: [Int64] = [-5000, 0, 60_000, 600_000, 1_500_000, 2_400_000, 2_460_000, 2_700_000, 9_000_000]
    let places = moments.map { axis.place(Self.start + $0) }
    #expect(places == [0, 0, 42_000, 420_000, 420_000, 420_000, 480_000, 720_000, 720_000])
    #expect(SpendAxis([]).length == 0)
  }

  @Test("the curve climbs through each step, lies flat between two, and ends at the row's own figure")
  func theCurve() throws {
    let story = try Self.story()
    let whole = story.whole
    #expect(whole.end.used == SpendCurve.Used(tokens: 139_437, micro: 604_262))
    #expect(whole.end.worked == 204_000)
    #expect(whole.at(0).used.micro == 0)
    #expect(whole.at(21_000).used.micro == 132_145)
    // the first three steps are in, and the agent waits
    let waits = [130_000.0, 420_000, 479_999].map { whole.at($0).used.micro }
    #expect(waits == [358_897, 358_897, 358_897])
    #expect(whole.at(story.length) == whole.end)
    let written = try #require(whole.end.kinds[.cacheWrite])
    #expect(written == SpendCurve.Used(tokens: 59_600, micro: 483_125))
  }

  /// Ten minutes that were open, in steps of one: at a minute, the dollars that were used and the minutes of work.
  private static func minutes(_ steps: [(at: Int64, used: Int64, worked: Int64)]) throws -> SpendCurve {
    let open = try AgentSpendOpen(
      json: .object(["fromMs": .int(0), "toMs": .int(600_000), "openMs": .int(600_000)]))
    let steps = try steps.map { step in
      var json: [String: JSONValue] = [
        "at": .int(step.at * 60_000), "tokens": .int(step.used * 1000), "workedMs": .int(step.worked * 60_000),
      ]
      if step.used > 0 { json["costMicroUsd"] = .int(step.used * 1_000_000) }
      return try AgentSpendStep(json: .object(json))
    }
    return SpendCurve(steps, stepMs: 60_000, on: SpendAxis([open]))
  }

  @Test("a request's money climbs from where the work on it began, and not across a wait")
  func theWork() throws {
    let curve = try Self.minutes([(1, 1, 1), (2, 0, 1), (3, 0, 1), (4, 3, 1), (5, 0, 1), (9, 4, 0)])
    let stood = [1, 2, 3, 4, 5, 6, 9, 9.5, 10].map { (curve.at($0 * 60_000).used.micro ?? 0) / 1_000_000 }
    #expect(stood == [0, 1, 2, 3, 4, 4, 4, 6, 8])
    #expect(curve.at(180_000).worked == 120_000, "the time it worked is its own")
  }

  @Test("two subagents side by side are one climb and one piece of the strip")
  func sideBySide() throws {
    let curve = try Self.minutes([(1, 1, 1), (1, 3, 1), (2, 0, 1), (2, 2, 1)])
    let xs = curve.points.map { $0.x / 60_000 }
    #expect(xs == [0, 1, 2, 2, 3, 10])
    let stood = [1, 1.5, 2, 2.5, 3, 10].map { (curve.at($0 * 60_000).used.micro ?? 0) / 1_000_000 }
    #expect(stood == [0, 2, 4, 5, 6, 6])
    #expect(curve.lit == [60_000...180_000])
  }

  @Test("the strip is lit while the agent worked, one piece for each stretch of it")
  func theStrip() throws {
    let story = try Self.story()
    #expect(story.whole.lit == [0...114_000, 480_000...540_000])
    // work that begins inside a step reaches its end
    let steps = try [(0, 400), (1000, 1000), (2000, 300), (5000, 200)].map { at, worked in
      try AgentSpendStep(
        json: .object(["at": .int(at), "tokens": .int(1), "workedMs": .int(worked)]))
    }
    let open = try AgentSpendOpen(
      json: .object(["fromMs": .int(0), "toMs": .int(10_000), "openMs": .int(10_000)]))
    let curve = SpendCurve(steps, stepMs: 1000, on: SpendAxis([open]))
    #expect(curve.lit == [600...2300, 5800...6000])
  }

  @Test("the bands stand on one another to the whole, in money or in tokens")
  func theBands() throws {
    let whole = try Self.story().whole
    let end = try #require(whole.points.last)
    let money = whole.tops(end, priced: true)
    let tokens = whole.tops(end, priced: false)
    #expect(abs(money[0] - 77_725.0 / 604_262) < 1e-9)
    #expect(abs(money[4] - 1) < 1e-9)
    #expect(abs(tokens[0] - 3_605.0 / 139_437) < 1e-9)
    #expect(abs(tokens[4] - 1) < 1e-9)
    let first = try #require(whole.points.first)
    #expect(whole.tops(first, priced: true) == [0, 0, 0, 0, 0])
  }

  @Test("what a step holds beyond its kinds is a band of its own, so the bands still reach the whole")
  func theUnsplit() throws {
    let step = try AgentSpendStep(
      json: .object([
        "at": .int(0), "tokens": .int(1000), "costMicroUsd": .int(50_000),
        "byKind": .object(["output": .object(["tokens": .int(400), "costMicroUsd": .int(20_000)])]),
      ]))
    let open = try AgentSpendOpen(json: .object(["fromMs": .int(0), "toMs": .int(1000), "openMs": .int(1000)]))
    let curve = SpendCurve([step], stepMs: 1000, on: SpendAxis([open]))
    #expect(curve.end.kinds[.other] == SpendCurve.Used(tokens: 600, micro: 30_000))
    let last = try #require(curve.points.last)
    #expect(curve.tops(last, priced: true) == [0.4, 0.4, 0.4, 0.4, 1])
  }

  @Test("what has no price says none, and what has one later has cost nothing yet")
  func theUnpriced() throws {
    let output: JSONValue = .object(["tokens": .int(400), "costMicroUsd": .int(50_000)])
    let steps: [[String: JSONValue]] = [
      ["at": .int(0), "tokens": .int(600), "byKind": .object(["input": .object(["tokens": .int(600)])])],
      [
        "at": .int(1000), "tokens": .int(400), "costMicroUsd": .int(50_000),
        "byKind": .object(["output": output]),
      ],
    ]
    let open = try AgentSpendOpen(json: .object(["fromMs": .int(0), "toMs": .int(2000), "openMs": .int(2000)]))
    let curve = try SpendCurve(
      steps.map { try AgentSpendStep(json: .object($0)) }, stepMs: 1000, on: SpendAxis([open]))
    #expect(curve.end.used == SpendCurve.Used(tokens: 1000, micro: 50_000))
    #expect(curve.end.kinds == [.input: .init(tokens: 600), .output: .init(tokens: 400, micro: 50_000)])
    let early = curve.at(500)
    #expect(early.used == SpendCurve.Used(tokens: 300, micro: 0))
    #expect(early.kinds == [.input: .init(tokens: 300), .output: .init(tokens: 0, micro: 0)])
  }

  @Test("the picture goes on to the clock's now, past the answer, and there is none of a time nobody kept")
  func theNow() throws {
    let story = try Self.story()
    #expect(story.length(ran: 600) == 720_000)
    #expect(story.length(ran: 900) == 900_000)
    #expect(story.length(ran: nil) == 720_000)
    let answer = try AgentSpendResult(
      json: .object([
        "sessions": .array([
          .object([
            "key": .string("s"), "total": .object(["tokens": .int(6400), "coverage": .string("complete")]),
          ])
        ])
      ]))
    #expect(SpendStory(answer)?.length(ran: 900) == 0)
  }

  @Test("the subagents have a curve each and one together")
  func theSubagents() throws {
    let story = try Self.story()
    let names = story.agents.map { $0.name }
    #expect(names == ["Explore"])
    #expect(story.count == 1)
    #expect(story.together.end.used == SpendCurve.Used(tokens: 25_532, micro: 30_437))
    #expect(story.priced)
  }

  @Test("the rest of many subagents are one row, by how many they are")
  func theRest() throws {
    let figure: [String: JSONValue] = [
      "tokens": .int(500), "costMicroUsd": .int(20_000), "coverage": .string("complete"),
    ]
    func told(_ members: [[String: JSONValue]]) throws -> SpendStory {
      let members = members.map { JSONValue.object(figure.merging($0) { $1 }.merging(["root": .bool(false)]) { $1 }) }
      let answer = try AgentSpendResult(
        json: .object([
          "stepMs": .int(1000),
          "sessions": .array([
            .object([
              "key": .string("s"), "total": .object(figure.merging(["coverage": .string("partial")]) { $1 }),
              "members": .array(members),
            ])
          ]),
        ]))
      return try #require(SpendStory(answer))
    }
    let marked = try told([[:], ["coverage": .string("partial")]])
    let marks = marked.agents.map { $0.partial }
    #expect(marks == [false, true])
    #expect(marked.agentsPartial)
    let story = try told([["kind": .string("Explore")], [:], ["others": .int(12)]])
    let names = story.agents.map { $0.name }
    #expect(names == ["Explore", "Subagent", "12 more"])
    #expect(story.count == 14)
    // what has no price is the agent's own, and says nothing of theirs
    #expect(story.partial)
    #expect(!story.agentsPartial)
  }

  @Test("beside a part with no price, less than a cent is no price: its tokens are said, and such a kind has its row")
  func theDearPart() throws {
    func story(_ coverage: String) throws -> SpendStory {
      func amount(_ tokens: Int64, _ micro: Int64) -> [String: JSONValue] {
        ["tokens": .int(tokens), "costMicroUsd": .int(micro)]
      }
      let all = amount(432, 50_160).merging([
        "byKind": .object(["input": .object(amount(32, 160)), "output": .object(amount(400, 50_000))])
      ]) { $1 }
      let answer = try AgentSpendResult(
        json: .object([
          "stepMs": .int(1000),
          "sessions": .array([
            .object([
              "key": .string("s"), "total": .object(all.merging(["coverage": .string(coverage)]) { $1 }),
              "open": .array([.object(["fromMs": .int(0), "toMs": .int(1000), "openMs": .int(1000)])]),
              "steps": .array([.object(all.merging(["at": .int(0)]) { $1 })]),
            ])
          ]),
        ]))
      return try #require(SpendStory(answer))
    }
    let known = try story("complete")
    let part = try story("partial")
    #expect(known.kinds == [.output])
    #expect(part.kinds == [.input, .output])
    let early = part.whole.at(125).used
    #expect(known.usd(early, partial: known.partial) == 0.00627)
    #expect(part.usd(early, partial: part.partial) == nil)
    #expect(part.usd(part.whole.end.used, partial: part.partial) == 0.05016)
  }

  @Test("before anything was used the head has no figure to say, with a price or without one")
  func nothingYet() throws {
    let story = try Self.story()
    let priced = [0, 200_000, story.length].map { story.figure(story.whole.at($0).used, partial: false) }
    #expect(priced.first == .some(nil))
    #expect(priced.last == "~$0.60")
    let theirs = story.together.at(0).used
    #expect(story.figure(theirs, partial: false) == nil)
    // tokens alone, and what cost nothing beside what has a price
    #expect(story.figure(SpendCurve.Used(tokens: 6400), partial: false) == "6.4k")
    #expect(story.figure(SpendCurve.Used(), partial: true) == nil)
    #expect(story.figure(SpendCurve.Used(tokens: 6400, micro: 0), partial: false) == "6.4k")
  }

  @Test("a session History hasn't read says so, and a History that is away says that, over such an answer too")
  func unread() throws {
    let none = try AgentSpendResult(json: .object(["sessions": .array([])]))
    let away = FieldProductError(kind: "UNAVAILABLE", message: "", retryable: true)
    let older = FieldProductError(kind: "METHOD_NOT_FOUND", message: "", retryable: false)
    #expect(SpendStory.missing(nil, nil) == nil)
    #expect(SpendStory.missing(none, nil) == "History hasn't read this session.")
    #expect(SpendStory.missing(none, away) == "History can't be read right now.")
    #expect(SpendStory.missing(nil, away) == "History can't be read right now.")
    #expect(SpendStory.missing(nil, older) == nil)
  }

  @Test("with no price the card is tokens, and a session History doesn't hold tells no story")
  func noPrice() throws {
    let answer = try AgentSpendResult(json: HomeFixture.json("agent-spend.valid"))
    let last = try #require(answer.sessions.last)
    #expect(last.total.amount.costMicroUsd == nil)
    let one = try AgentSpendResult(
      json: .object([
        "sessions": .array([
          .object([
            "key": .string("s"),
            "total": .object(["tokens": .int(6400), "coverage": .string("partial")]),
            "steps": .array([.object(["at": .int(0), "tokens": .int(6400)])]),
          ])
        ])
      ]))
    #expect(SpendStory(one)?.priced == false)
    #expect(SpendStory(one)?.usd(SpendCurve.Used(tokens: 9, micro: 4000), partial: false) == nil)
    // its record splits nothing, and one row for all of it would say the head again
    #expect(SpendStory(one)?.kinds == [])
    #expect(SpendStory(try AgentSpendResult(json: .object(["sessions": .array([])]))) == nil)
  }
}

@Suite("a card asks its run's desktop as it opens, and again as what it is about moves")
@MainActor
struct HeaderReadTests {
  private struct Gone: Error {}

  private func until(_ what: Comment, _ done: () -> Bool) async throws {
    for _ in 0..<500 {
      if done() { return }
      try await Task.sleep(for: .milliseconds(4))
    }
    Issue.record(what)
  }

  @Test("a failure stands beside the last answer, until the next one")
  func aFailure() async throws {
    let read = HeaderRead<Int>()
    read.ask(gap: .zero) { 1 }
    try await until("the first answer") { read.answer == 1 }
    read.ask(gap: .zero) { throw Gone() }
    try await until("the failure") { read.failure != nil }
    #expect(read.answer == 1)
    read.ask(gap: .zero) { 2 }
    try await until("the next answer") { read.answer == 2 }
    #expect(read.failure == nil)
  }

  @Test("a session's figures move with what it uses, and when they are whole at last")
  func theFigures() {
    func figures(_ usd: Double, _ coverage: String, _ tokens: Double) -> [Double] {
      HeaderWords.figures(HeaderFixture.run(cost: AgentCost(usd: usd, coverage: coverage), tokens: tokens).agent)
    }
    let stood = figures(1.5, "partial", 9_400)
    #expect(stood == figures(1.5, "partial", 9_400))
    #expect(stood != figures(1.6, "partial", 9_400))
    #expect(stood != figures(1.5, "partial", 9_500))
    #expect(stood != figures(1.5, "complete", 9_400))
  }
}

@Suite("a card is as tall as what it holds")
@MainActor
struct HeaderCardRoomTests {
  @Test("past its room its list gives way, and its head stays whole")
  func theRoom() {
    #expect(tall(rows: 3) == [166, 40])
    #expect(tall(rows: 10) == [300, 40])
  }

  /// the card's height and its head's, in a room of 300
  private func tall(rows: Int) -> [CGFloat] {
    var head: CGFloat = 0
    let card = HeaderCardRoom(room: 300) {
      VStack(spacing: 0) {
        Color.black.frame(height: 40).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { head = $0 }
        ScrollView {
          VStack(spacing: 0) { ForEach(0..<rows, id: \.self) { _ in Color.black.frame(height: 42) } }
        }
      }
    }
    return [CGFloat(ImageRenderer(content: card).cgImage?.height ?? 0), head]
  }
}
