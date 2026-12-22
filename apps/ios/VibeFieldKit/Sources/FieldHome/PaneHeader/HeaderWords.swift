import FieldAgents
import FieldProduct
import Foundation

// PF-23, PF-25 — WHAT THE PANE HEADER SAYS (DESIGN.md §2.7; §8 "The phone's live card is its terminal"), kept pure. The
// time reads as the clock in a desktop pane's frame does; money and tokens are the kit's own words for them.

enum HeaderWords {
  /// How long a run's session has run: an ended run's whole time, else what it ran before this run and the time since.
  /// nil: no agent's, or a run that ended and whose desktop kept no time.
  static func ran(_ bubble: FieldBubble, now: Date) -> TimeInterval? {
    guard let agent = bubble.agent else { return nil }
    if let total = agent.running?.total { return total }
    if agent.join?.exited == true { return nil }
    return (agent.running?.before ?? 0) + max(0, now.timeIntervalSince(bubble.createdAt))
  }

  /// `12m`, `1h 05m`, `1d 02h`
  static func time(_ ran: TimeInterval) -> String {
    func two(_ part: Int) -> String { part < 10 ? "0\(part)" : "\(part)" }
    let minutes = Int(max(0, ran) / 60)
    if minutes < 60 { return "\(minutes)m" }
    if minutes < 1440 { return "\(minutes / 60)h \(two(minutes % 60))m" }
    return "\(minutes / 1440)d \(two(minutes / 60 % 24))h"
  }

  /// How long the agent worked: `38m working`, and `<1m working` under a minute, since "0m" says it didn't.
  static func worked(_ ms: Double) -> String {
    "\(ms > 0 && ms < 60_000 ? "<1m" : time(ms / 1000)) working"
  }

  /// What the tokens would cost at API list prices, an estimate: `~$3.35`, or `~$3.35+` where part of them has no
  /// price. With no price the tokens stand there, never $0. nil: nothing was used.
  static func cost(usd: Double?, partial: Bool, tokens: Double?) -> String? {
    if let usd, isPrice(usd, partial: partial) { return money(usd, partial: partial) }
    return tokens.flatMap { $0 > 0 ? formatTokens($0) : nil }
  }

  /// A priced part under a cent says nothing of the part with no price, so it counts as no price at all.
  static func isPrice(_ usd: Double, partial: Bool) -> Bool { usd >= 0.01 || (usd > 0 && !partial) }

  static func cost(_ agent: AgentFacet) -> String? {
    cost(usd: agent.cost?.total, partial: agent.cost?.coverage != "complete", tokens: agent.tokens)
  }

  /// What moves as a session goes on: what it has used, and whether that is all of it, as it is once History has read
  /// the whole session.
  static func figures(_ agent: AgentFacet?) -> [Double] {
    [agent?.cost?.usd ?? 0, agent?.tokens ?? 0, agent?.cost?.coverage == "complete" ? 1 : 0]
  }

  /// An estimate. Under a cent it says that, and none yet is none.
  static func money(_ usd: Double, partial: Bool) -> String {
    usd < 0.01 ? dollars(usd) : "~\(dollars(usd))\(partial ? "+" : "")"
  }

  /// One of the figures it adds up from, which wears no sign of its own.
  static func dollars(_ usd: Double) -> String { usd > 0 && usd < 0.01 ? underACent : formatUsd(usd) }

  static let underACent = "<$0.01"

  static func tokens(_ count: Int64) -> String { formatTokens(Double(count)) }

  /// How much of which window. The row a phone is sent has the ring's percent and not these two, which are an answer's:
  /// they are said while both agree within a point. Before anything is used, an agent may name a window it won't work
  /// in.
  static func window(_ answer: AgentContextResult, ring percent: Int) -> String? {
    let share = 100 * Double(answer.usedTokens) / Double(answer.windowTokens)
    guard answer.usedTokens > 0, abs(share - Double(percent)) <= 1 else { return nil }
    return "\(tokens(answer.usedTokens)) of \(tokens(answer.windowTokens))"
  }

  /// A cost with its unit: money has one, and tokens are said to be that.
  static func named(_ cost: String) -> String { cost.contains("$") ? cost : "\(cost) tokens" }

  /// A cost as speech says it, without its signs.
  static func spoken(_ cost: String) -> String {
    if cost == underACent { return "less than a cent" }
    guard cost.hasPrefix("~") else { return named(cost) }
    return cost.hasSuffix("+") ? "at least \(cost.dropFirst().dropLast())" : "about \(cost.dropFirst())"
  }
}

/// What the pill says of a run now: its row's words, with what is asked for in their place.
struct HeaderReadout: Equatable {
  /// A word after the model's: its effort, and the mode its agent keeps beside it while that is on.
  struct Level: Equatable {
    let id: String
    let asked: Bool
    /// the launch's intent, not the agent's evidence
    var intent = false
  }

  /// the catalog's id of the agent whose signs the levels wear
  let agent: String
  let model: String
  let modelAsked: Bool
  let levels: [Level]
  /// the context share, 0…100
  let percent: Int?
  let spoken: String

  /// nil: a bare terminal, which has no header of these.
  init?(_ bubble: FieldBubble, asks: HeaderAsks) {
    guard let facet = bubble.agent, let row = FieldHomeModel.liveCardReadout(bubble) else { return nil }
    let look = EffortLook.of(facet.provider.rawValue)
    let model = asks[.model]?.word ?? row.model
    var levels: [Level] = []
    var said = [model]
    let effort = Self.stands(.effort, of: bubble, asks: asks)
    if let level = effort.word {
      levels.append(Level(id: level, asked: effort.asked, intent: !effort.asked && row.effortIsIntent))
      said.append(look.name(level))
    }
    let setting = Self.stands(.mode, of: bubble, asks: asks)
    if let mode = look.setting, setting.word == "on" {
      levels.append(Level(id: mode.word.lowercased(), asked: setting.asked))
      said.append(mode.word)
    }
    agent = facet.provider.rawValue
    self.model = model
    modelAsked = asks[.model] != nil
    self.levels = levels
    percent = row.contextPercent
    spoken = said.joined(separator: ", ")
  }

  /// What a run's row says one of its dials stands at. The model by its own id, where the row knows it.
  static func stands(_ dial: HeaderAsk.Dial, of bubble: FieldBubble) -> String? {
    let offer = bubble.agent?.modelSwitch
    switch dial {
    case .model: return offer?.nowModel ?? FieldHomeModel.liveCardReadout(bubble)?.model
    case .effort: return FieldHomeModel.liveCardReadout(bubble)?.effort
    case .mode: return offer?.nowControls["mode"]
    }
  }

  /// What a dial stands at with what is asked of it. A model asked for has its own levels: one it lacks gives way to
  /// its default, and to none where it has none. A mode that no row says is not known, and never taken for off.
  static func stands(
    _ dial: HeaderAsk.Dial, of bubble: FieldBubble, asks: HeaderAsks
  ) -> (word: String?, asked: Bool) {
    if let ask = asks[dial] { return (ask.word, true) }
    let said = stands(dial, of: bubble)
    guard let model = asks[.model]?.model else { return (said, false) }
    let control = model.controls.first { $0.role == dial.rawValue }
    if control?.values.contains(where: { $0.id == said }) == true { return (said, false) }
    let its = dial == .effort ? control?.defaultValue : nil
    return (its, its != nil)
  }

  /// The row says what was asked for.
  static func stands(_ ask: HeaderAsk, of bubble: FieldBubble) -> Bool {
    stands(ask.dial, of: bubble).map(ask.said.contains) ?? false
  }
}
