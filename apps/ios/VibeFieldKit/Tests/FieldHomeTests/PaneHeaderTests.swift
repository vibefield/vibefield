import CoreGraphics
import FieldAgents
import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// PF-25 — a run for the pane header's suites.
enum HeaderFixture {
  static let born = Date(timeIntervalSince1970: 1_000_000)

  static func run(
    agent: String = "claude", model: String? = "Opus 5.6", effort: AgentEffort? = AgentEffort(value: "high"),
    percent: Double? = 23.4, cost: AgentCost? = nil, tokens: Double? = nil, running: AgentRunning? = nil,
    offer: AgentModelSwitch? = AgentModelSwitch(
      model: true, controls: ["effort", "mode"], persistence: "default", nowModel: "claude-opus-5-6"),
    status: AgentVisualStatus = .idle, exited: Bool = false
  ) -> FieldBubble {
    FieldBubble(
      id: "body-1", project: "vibe-field", detail: "", status: status, identityKey: "body-1", createdAt: born,
      agent: AgentFacet(
        provider: AgentProvider(rawValue: agent), modelName: model, contextUsedPercent: percent, effort: effort,
        cost: cost, tokens: tokens, running: running,
        join: AgentJoin(deviceID: "dev", hosted: "local", exited: exited), modelSwitch: offer),
      runKey: "run-1")
  }

  static func model(_ id: String, said: [String] = []) -> HeaderAsk {
    HeaderAsk(dial: .model, change: .model(id: id), word: id, said: [id] + said)
  }

  static func level(_ id: String, stands: Bool = false, outlives: Bool = true) -> HeaderAsk {
    HeaderAsk(
      dial: .effort, change: .control(id: "effort", value: id), word: id, said: [id], stands: stands,
      outlives: outlives)
  }

  static func mode(_ value: String) -> HeaderAsk {
    HeaderAsk(dial: .mode, change: .control(id: "mode", value: value), word: value, said: [value])
  }
}

@Suite("the pane header says its time, its cost and its model as a desktop pane does")
struct PaneHeaderWordsTests {
  @Test("minutes, hours and days, each as the clock in a pane's frame says them")
  func theTime() {
    let said: [(TimeInterval, String)] = [
      (-5, "0m"), (59, "0m"), (60, "1m"), (3599, "59m"), (3600, "1h 00m"), (3900, "1h 05m"), (86_399, "23h 59m"),
      (86_400, "1d 00h"), (93_600, "1d 02h"), (1_000_000, "11d 13h"),
    ]
    for (ran, words) in said { #expect(HeaderWords.time(ran) == words) }
  }

  @Test("under a minute of work is said as that, and only no work as none")
  func theWork() {
    let said = [0, 1, 41_000, 59_999, 60_000, 2_280_000, 3_900_000].map(HeaderWords.worked)
    let minutes = ["0m", "<1m", "<1m", "<1m", "1m", "38m", "1h 05m"]
    #expect(said == minutes.map { "\($0) working" })
  }

  @Test("the clock goes on from a session's earlier runs, and stands once the run has ended")
  func theClock() {
    func ran(_ running: AgentRunning?, exited: Bool = false, after: TimeInterval = 600) -> TimeInterval? {
      HeaderWords.ran(
        HeaderFixture.run(running: running, exited: exited), now: HeaderFixture.born.addingTimeInterval(after))
    }
    #expect(ran(nil) == 600)
    #expect(ran(AgentRunning(before: 3300)) == 3900)
    #expect(ran(AgentRunning(before: 60, total: 1500)) == 1500)
    // a desktop that kept no time for a run that ended says none, and a clock ahead of this one says no less than none
    #expect(ran(nil, exited: true) == nil)
    #expect(ran(nil, after: -30) == 0)
  }

  @Test("the cost is an estimate, the tokens where it has no price, and never nothing for free")
  func theCost() {
    func cost(_ usd: Double?, partial: Bool = false, tokens: Double? = 214_000) -> String? {
      HeaderWords.cost(usd: usd, partial: partial, tokens: tokens)
    }
    #expect(cost(3.35) == "~$3.35")
    #expect(cost(3.35, partial: true) == "~$3.35+")
    #expect(cost(0.004) == "<$0.01")
    // at least less than a cent says nothing of the rest
    #expect(cost(0.004, partial: true) == "214k")
    #expect(cost(nil) == "214k")
    #expect(cost(0) == "214k")
    #expect(cost(nil, tokens: 0) == nil)
    #expect(cost(nil, tokens: nil) == nil)
  }

  @Test("a run's cost is read with its coverage")
  func theCoverage() throws {
    func cost(_ coverage: String) throws -> String? {
      let bubble = HeaderFixture.run(cost: AgentCost(usd: 1.5, coverage: coverage), tokens: 9_400)
      return HeaderWords.cost(try #require(bubble.agent))
    }
    let said = try ["complete", "partial", "a-newer-word", "unavailable"].map(cost)
    #expect(said == ["~$1.50", "~$1.50+", "~$1.50+", "9.4k"])
  }

  @Test("speech says a cost without its signs")
  func theSpokenCost() {
    let said = ["~$3.35", "~$3.35+", "<$0.01", "$0.00", "214k"].map(HeaderWords.spoken)
    #expect(said == ["about $3.35", "at least $3.35", "less than a cent", "$0.00", "214k tokens"])
  }

  @Test("a window's two figures are said while their share is the ring's within a point, and once something is used")
  func theWindow() throws {
    func said(_ used: Int64, of window: Int64, ring: Int) throws -> String? {
      let answer = JSONValue.object(["usedTokens": .int(used), "windowTokens": .int(window)])
      return HeaderWords.window(try AgentContextResult(json: answer), ring: ring)
    }
    #expect(try said(92_000, of: 400_000, ring: 23) == "92k of 400k")
    #expect(try said(95_600, of: 400_000, ring: 23) == "96k of 400k", "the ring's percent is rounded down")
    #expect(try said(92_000, of: 400_000, ring: 24) == "92k of 400k", "the answer comes after the ring's row")
    #expect(try said(92_000, of: 400_000, ring: 25) == nil)
    #expect(try said(92_000, of: 1_000_000, ring: 23) == nil, "another window than the ring's")
    #expect(try said(0, of: 400_000, ring: 0) == nil)
  }

  @Test("a moment's money under a cent wears no sign of an estimate, and nothing yet is nothing")
  func theMoney() {
    let then = [0, 0.004, 3.35, 1234.5].map { HeaderWords.money($0, partial: true) }
    #expect(then == ["$0.00", "<$0.01", "~$3.35+", "~$1,234.50+"])
    let rows = [0, 0.004, 3.35].map(HeaderWords.dollars)
    #expect(rows == ["$0.00", "<$0.01", "$3.35"])
  }

  @Test("the pill says the row's words, and what was asked for in their place until the row says it")
  func theReadout() throws {
    let bubble = HeaderFixture.run()
    let now = try #require(HeaderReadout(bubble, asks: HeaderAsks()))
    #expect(now.model == "opus 5.6")
    #expect(!now.modelAsked)
    #expect(now.levels == [HeaderReadout.Level(id: "high", asked: false)])
    #expect(now.percent == 23)
    #expect(now.spoken == "opus 5.6, High")

    var asks = HeaderAsks()
    asks.ask(HeaderFixture.model("sonnet"))
    asks.ask(HeaderFixture.level("max"))
    let asked = try #require(HeaderReadout(bubble, asks: asks))
    #expect(asked.model == "sonnet")
    #expect(asked.modelAsked)
    #expect(asked.levels == [HeaderReadout.Level(id: "max", asked: true)])
  }

  @Test("an effort that is only the launch's intent is marked, and what an agent has not said is left out")
  func theIntent() throws {
    let intent = HeaderFixture.run(effort: AgentEffort(value: "max", intent: .configured))
    let meant = try #require(HeaderReadout(intent, asks: HeaderAsks()))
    #expect(meant.levels == [HeaderReadout.Level(id: "max", asked: false, intent: true)])
    let bare = try #require(HeaderReadout(HeaderFixture.run(effort: nil, percent: nil), asks: HeaderAsks()))
    #expect(bare.levels.isEmpty)
    #expect(bare.percent == nil)
  }

  @Test("the setting an agent keeps beside its effort is said while it is on, and one that is not known is not")
  func theMode() throws {
    func levels(_ mode: String?, agent: String = "claude", asked: String? = nil) throws -> [String] {
      let offer = AgentModelSwitch(
        model: true, controls: ["effort", "mode"], persistence: "default",
        nowControls: mode.map { ["mode": $0] } ?? [:])
      var asks = HeaderAsks()
      if let asked { asks.ask(HeaderFixture.mode(asked)) }
      let readout = try #require(HeaderReadout(HeaderFixture.run(agent: agent, offer: offer), asks: asks))
      return readout.levels.map { $0.id }
    }
    let said = [
      try levels("on"), try levels("off"), try levels(nil), try levels(nil, asked: "on"),
      try levels("on", asked: "off"), try levels("on", agent: "a-newer-agent"),
    ]
    #expect(said == [["high", "ultracode"], ["high"], ["high"], ["high", "ultracode"], ["high"], ["high"]])
  }

  @Test("a bare terminal has no pill")
  func aBareTerminal() {
    let bubble = FieldBubble(
      id: "peer", project: "mini", detail: "", status: .idle, identityKey: "peer", createdAt: HeaderFixture.born)
    #expect(HeaderReadout(bubble, asks: HeaderAsks()) == nil)
  }
}

/// The widths are the approved page's own type: the pill's 11.5 and the badge's 12, each letter 0.602 of its size.
@Suite("where the pill's parts don't all fit, the cost goes first, then the effort, then the names are cut")
struct HeaderFitTests {
  static func fit(
    _ width: CGFloat, model: String = "opus 5.6", levels: [String] = ["high"], share: String? = "23%",
    time: String? = "1h 05m", cost: String? = "~$3.35", name: String = "vibe-field", switches: Bool = true
  ) -> HeaderFit {
    HeaderFit(
      HeaderFit.Words(model: model, levels: levels, share: share, time: time, cost: cost, name: name),
      switches: switches, width: width
    ) { word, face in CGFloat(word.count) * 0.602 * (face == .pill ? 11.5 : 12) }
  }

  @Test("the cost, then the effort, while both names are whole")
  func whatGoesFirst() {
    let widths: [CGFloat] = [600, 487, 485, 431, 429, 402]
    let drawn = widths.map { width in
      let fit = Self.fit(width)
      return [fit.levels, fit.cost]
    }
    #expect(
      drawn == [[true, true], [true, true], [true, false], [true, false], [false, false], [false, false]])
    let whole = widths.allSatisfy { width in
      let fit = Self.fit(width)
      return fit.name == nil && fit.model == nil
    }
    #expect(whole)
  }

  @Test("then the badge's name is cut short, down to a few letters, and last the model's own")
  func whatIsCut() throws {
    let narrow = Self.fit(375)
    #expect(narrow.model == nil)
    // each ends at a whole letter
    let name = try #require(narrow.name) / (12 * 0.602)
    #expect(abs(name - 8) < 0.01)
    let long = Self.fit(375, model: "gemini-3.5-flash-lite", name: "a-long-project-name")
    let shortest = try #require(long.name) / (12 * 0.602)
    #expect(abs(shortest - 4) < 0.01)
    let model = try #require(long.model) / (11.5 * 0.602)
    #expect(abs(model - 12) < 0.01)
  }

  @Test("what a run has not said takes no room")
  func whatIsMissing() {
    #expect(Self.fit(402, levels: [], share: nil, time: nil, cost: nil, switches: false).cost)
    #expect(Self.fit(402, share: nil).levels)
    #expect(!Self.fit(402).levels)
  }

  @Test("the pill clears the handle by 4, and its middle is where the band's row stood")
  func theBand() {
    let handle = FieldHomeModel.livePanelGrabberTop + FieldHomeModel.livePanelGrabber.height
    let clear: CGFloat = 4
    #expect(HeaderFit.above - handle == clear)
    let middle: CGFloat = 26
    #expect(HeaderFit.above + HeaderFit.tall / 2 == middle)
    #expect(HeaderFit.above + HeaderFit.tall + HeaderFit.below == FieldHomeModel.liveCardBand)
  }
}

@Suite("what is asked of a run is held for each part of it, and goes in the order it was asked")
struct HeaderAsksTests {
  private static func words(_ asks: HeaderAsks) -> [String] { asks.all.map { $0.word } }

  @Test("a later ask for a part takes the place of the one before it, and goes last")
  func aLaterAsk() {
    var asks = HeaderAsks()
    asks.ask(HeaderFixture.level("high"))
    asks.ask(HeaderFixture.model("big"))
    asks.ask(HeaderFixture.level("max"))
    #expect(Self.words(asks) == ["big", "max"])
    #expect(asks.next(idle: true)?.word == "big")
  }

  @Test("what already stands is not asked for, but it takes back what was, and is asked for once that has left")
  func whatStands() throws {
    var asks = HeaderAsks()
    asks.ask(HeaderFixture.level("high", stands: true))
    #expect(asks.all.isEmpty)
    // one that still waits is taken back
    asks.ask(HeaderFixture.level("max"))
    asks.ask(HeaderFixture.level("high", stands: true))
    #expect(asks.all.isEmpty)
    // one that is on its way may land, so the way back is asked for
    asks.ask(HeaderFixture.level("max"))
    let max = try #require(asks.next(idle: true))
    asks.going(max.number)
    asks.ask(HeaderFixture.level("high", stands: true))
    #expect(Self.words(asks) == ["high"])
  }

  @Test("one that was refused in the middle of a turn waits for its end, and those after it wait too")
  func theTurn() throws {
    var asks = HeaderAsks()
    asks.ask(HeaderFixture.model("big"))
    asks.ask(HeaderFixture.level("max"))
    let model = try #require(asks.next(idle: false))
    asks.going(model.number)
    asks.held(model.number)
    #expect(asks.waitsForTurn)
    #expect(asks.next(idle: false) == nil)
    #expect(asks.next(idle: true)?.word == "big")
  }

  @Test("a model that is refused, or that another takes the place of, takes the levels only it has along")
  func aModelThatDoesNotCome() throws {
    var asks = HeaderAsks()
    asks.ask(HeaderFixture.model("big"))
    asks.ask(HeaderFixture.level("ultra", outlives: false))
    asks.ask(HeaderFixture.mode("on"))
    let model = try #require(asks.next(idle: true))
    asks.going(model.number)
    asks.refused(model.number, "It couldn't take that.")
    #expect(Self.words(asks) == ["on"])
    #expect(asks.refusal == "It couldn't take that.")
    // the next ask is a new try
    asks.ask(HeaderFixture.level("low"))
    #expect(asks.refusal == nil)

    var other = HeaderAsks()
    other.ask(HeaderFixture.model("big"))
    other.ask(HeaderFixture.level("ultra", outlives: false))
    other.ask(HeaderFixture.model("small"))
    #expect(Self.words(other) == ["small"])
  }

  @Test("the row's word settles what was sent, and nothing that has not gone")
  func theRowsWord() throws {
    var asks = HeaderAsks()
    asks.ask(HeaderFixture.model("big"))
    asks.ask(HeaderFixture.level("max"))
    let model = try #require(asks.next(idle: true))
    asks.going(model.number)
    asks.sent(model.number)
    asks.settle { _ in true }
    #expect(Self.words(asks) == ["max"])
  }
}

/// A run's desktop as the header knows it: what it was asked, and what it says to each ask in turn.
@MainActor
private final class Desk {
  var asked: [AgentSwitchModelChange] = []
  /// what it refuses each ask with, in order; past them it takes everything
  var refusals: [String?] = []
  /// and says no later try can land
  var forGood = false
  /// it holds its answers
  var holds = false
  var gone = false

  var door: PaneHeaderDoor {
    PaneHeaderDoor(
      models: { throw Gone() }, ask: { try await self.take($0) }, context: { throw Gone() },
      spend: { _ in throw Gone() }, desktop: "studio")
  }

  private func take(_ change: AgentSwitchModelChange) async throws -> AgentSwitchModelResult {
    asked.append(change)
    let reason = refusals.isEmpty ? nil : refusals.removeFirst()
    while holds { try await Task.sleep(for: .milliseconds(2)) }
    if gone { throw Gone() }
    return try AgentSwitchModelResult(
      json: .object(
        reason.map {
          ["status": .string("rejected"), "reason": .string($0), "retryable": .bool(!forGood)]
        } ?? ["status": .string("sent")]))
  }

  struct Gone: Error {}
}

@MainActor
@Suite("a run's header opens one card at a time, and carries its asks to the run's desktop")
struct PaneHeaderStoreTests {
  private let desk = Desk()
  private let header = PaneHeader(again: .milliseconds(5))

  private func asks() -> HeaderAsks { header.asks(of: "run-1") }
  private func ask(_ ask: HeaderAsk, _ bubble: FieldBubble = HeaderFixture.run()) {
    header.ask(ask, of: bubble, through: desk.door)
  }

  private func until(_ what: Comment, _ done: () -> Bool) async throws {
    for _ in 0..<500 {
      if done() { return }
      try await Task.sleep(for: .milliseconds(4))
    }
    Issue.record(what)
  }

  @Test("a press opens a card, another button's takes its place, and the same one closes it")
  func oneCard() {
    header.press(.context, of: "run-1")
    header.enter("mcp")
    #expect(header.open?.card == .context)
    #expect(header.open?.into == ["mcp"])
    header.press(.spend, of: "run-1")
    #expect(header.open == PaneHeader.Open(run: "run-1", card: .spend))
    header.press(.spend, of: "run-1")
    #expect(header.open == nil)
  }

  @Test("a card is gone into a step at a time, and the way back leads through each, where it was left")
  func steps() {
    header.press(.context, of: "run-1")
    header.enter("mcp")
    header.enter("figma")
    #expect(header.open?.into == ["mcp", "figma"])
    #expect(header.open?.from == nil)
    header.enter(nil)
    #expect(header.open?.into == ["mcp"])
    #expect(header.open?.from == "figma")
    header.enter("vercel")
    #expect(header.open?.from == nil)
    header.enter(nil)
    header.enter(nil)
    #expect(header.open?.into == [])
    #expect(header.open?.from == "mcp")
    header.enter(nil)
    #expect(header.open == PaneHeader.Open(run: "run-1", card: .context))
  }

  @Test("one ask is on its way at a time, and a level picked right after a model goes after it")
  func oneAtATime() async throws {
    desk.holds = true
    ask(HeaderFixture.model("sonnet"))
    ask(HeaderFixture.level("max"))
    try await until("the model is asked for") { !desk.asked.isEmpty }
    #expect(desk.asked == [.model(id: "sonnet")])
    desk.holds = false
    try await until("the level is asked for") { desk.asked.count == 2 }
    #expect(desk.asked == [.model(id: "sonnet"), .control(id: "effort", value: "max")])
    // both are drawn until the row says them
    try await until("both were sent") { asks().all.allSatisfy { $0.state == .sent } }
    #expect(asks().all.count == 2)
    header.follow([HeaderFixture.run(model: "Sonnet", effort: AgentEffort(value: "max"), offer: nil)])
    #expect(asks().all.isEmpty)
  }

  @Test("what a run won't take in the middle of a turn is asked again once the turn is over")
  func theTurnsEnd() async throws {
    desk.refusals = ["working"]
    ask(HeaderFixture.level("max"), HeaderFixture.run(status: .working))
    try await until("it waits") { asks().waitsForTurn }
    header.follow([HeaderFixture.run(percent: 31, status: .working)])
    try await Task.sleep(for: .milliseconds(20))
    #expect(desk.asked.count == 1)
    #expect(asks().refusal == nil)
    header.follow([HeaderFixture.run(percent: 31, status: .idle)])
    try await until("it is asked again") { desk.asked.count == 2 }
    try await until("it was sent") { asks()[.effort]?.state == .sent }
  }

  @Test("a run whose row says idle before its desktop does is asked again after a pause, with no other move of the row")
  func theRowIsFirst() async throws {
    desk.refusals = ["working", "working"]
    ask(HeaderFixture.level("max"))
    try await until("it is asked until it goes") { asks()[.effort]?.state == .sent }
    #expect(desk.asked.count == 3)

    let patient = PaneHeader(again: .seconds(60))
    desk.refusals = ["working"]
    patient.ask(HeaderFixture.level("max"), of: HeaderFixture.run(), through: desk.door)
    try await until("it waits") { patient.asks(of: "run-1").waitsForTurn }
    try await Task.sleep(for: .milliseconds(20))
    #expect(desk.asked.count == 4)
  }

  @Test("a refusal is said until the next ask or until its card closes, and the ask is gone")
  func aRefusal() async throws {
    desk.refusals = ["blocked"]
    header.press(.model, of: "run-1")
    ask(HeaderFixture.level("max"))
    try await until("it is refused") { asks().refusal != nil }
    #expect(asks().refusal == "It's waiting on an answer. Ask again after.")
    #expect(asks().all.isEmpty)
    header.close()
    #expect(asks().refusal == nil)
  }

  @Test("what no later try can land is refused, in the middle of a turn or not")
  func aRefusalForGood() async throws {
    desk.refusals = ["working"]
    desk.forGood = true
    ask(HeaderFixture.level("max"), HeaderFixture.run(status: .working))
    try await until("it is refused") { asks().refusal != nil }
    #expect(asks().refusal == "It's mid-turn. Ask again when it's idle.")
    #expect(asks().all.isEmpty)
  }

  @Test("a desktop that can't be reached is named")
  func aDesktopThatIsGone() async throws {
    desk.gone = true
    ask(HeaderFixture.model("sonnet"))
    try await until("it is said") { asks().refusal != nil }
    #expect(asks().refusal == "Couldn't reach studio.")
  }

  @Test("an ask nobody answers takes along what waited behind it, and what was sent stays")
  func nobodyAnswers() async throws {
    ask(HeaderFixture.mode("on"))
    try await until("the mode was sent") { asks()[.mode]?.state == .sent }
    desk.gone = true
    desk.holds = true
    ask(HeaderFixture.model("sonnet"))
    ask(HeaderFixture.level("max"))
    try await until("the model is asked for") { desk.asked.count == 2 }
    desk.holds = false
    try await until("it is said") { asks().refusal != nil }
    let left = asks().all.map { $0.dial }
    #expect(left == [.mode])
    try await Task.sleep(for: .milliseconds(20))
    #expect(desk.asked.count == 2)
    #expect(asks().refusal == "Couldn't reach studio.")
  }

  @Test("an ask that was sent and that the row never says gives way to the row's own word")
  func anAskTheRowNeverSays() async throws {
    let header = PaneHeader(askedFor: .milliseconds(30))
    header.ask(HeaderFixture.level("max"), of: HeaderFixture.run(), through: desk.door)
    #expect(header.asks(of: "run-1").all.count == 1)
    try await until("it is forgotten") { header.asks(of: "run-1").all.isEmpty }
    #expect(desk.asked.count == 1)
  }

  @Test("a run that ended takes its asks along")
  func aRunThatEnded() async throws {
    desk.refusals = ["working"]
    ask(HeaderFixture.level("max"), HeaderFixture.run(status: .working))
    try await until("it waits") { asks().waitsForTurn }
    header.follow([HeaderFixture.run(exited: true)])
    #expect(asks().all.isEmpty)
    try await Task.sleep(for: .milliseconds(20))
    #expect(desk.asked.count == 1)
  }
}
