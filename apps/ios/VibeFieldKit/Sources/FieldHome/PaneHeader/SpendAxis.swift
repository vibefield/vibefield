import FieldAgents
import FieldProduct

// PF-24 — WHAT A SESSION HAD USED BY EACH MOMENT IT WAS OPEN (DESIGN.md §8 "The pane header's cards"), kept pure. The
// stretches a pane was open are laid end to end, so the axis is the clock its header says, and time it was closed is no
// part of it. Places along it are open milliseconds.

struct SpendAxis: Equatable {
  private struct Stretch: Equatable {
    let from: Double
    let to: Double
    /// where it begins on the axis, and how much of it was open, spread evenly over it
    let start: Double
    let open: Double
  }

  private let stretches: [Stretch]
  let length: Double

  init(_ open: [AgentSpendOpen]) {
    var length = 0.0
    var stretches: [Stretch] = []
    for stretch in open where stretch.toMs > stretch.fromMs {
      stretches.append(
        Stretch(
          from: Double(stretch.fromMs), to: Double(stretch.toMs), start: length, open: Double(stretch.openMs)))
      length += Double(stretch.openMs)
    }
    self.stretches = stretches
    self.length = length
  }

  /// Where a moment stands. One that fell while the pane was closed stands at the joint.
  func place(_ at: Int64) -> Double {
    let at = Double(at)
    guard let stretch = stretches.last(where: { $0.from <= at }) else { return 0 }
    return stretch.start + stretch.open * min(1, (at - stretch.from) / (stretch.to - stretch.from))
  }
}

/// How a session's figures climb along its axis: to each request over the time it was worked on, and level between two.
struct SpendCurve: Equatable {
  struct Used: Equatable {
    var tokens = 0.0
    /// micro-dollars; nil: nothing of it has a price
    var micro: Double?

    fileprivate mutating func add(_ part: Used) {
      tokens += part.tokens
      if let more = part.micro { micro = (micro ?? 0) + more }
    }

    /// None of it yet: what has a price later on has cost nothing, and what never has one says none.
    fileprivate var none: Used { Used(micro: micro.map { _ in 0 }) }
  }

  /// What stood at a place.
  struct Sum: Equatable {
    var used = Used()
    var kinds: [AgentSpendKind: Used] = [:]
    /// the milliseconds the agent worked
    var worked = 0.0

    fileprivate mutating func add(_ step: AgentSpendStep) {
      func read(_ amount: AgentSpendAmount) -> Used {
        Used(tokens: Double(amount.tokens), micro: amount.costMicroUsd.map(Double.init))
      }
      let all = read(step.amount)
      used.add(all)
      worked += Double(step.workedMs ?? 0)
      var split = Used()
      for (kind, amount) in step.byKind {
        kinds[kind, default: Used()].add(read(amount))
        split.add(read(amount))
      }
      // what a step has beyond its kinds is no kind's
      let rest = Used(
        tokens: max(0, all.tokens - split.tokens), micro: all.micro.map { max(0, $0 - (split.micro ?? 0)) })
      if rest.tokens > 0 || (rest.micro ?? 0) > 0 { kinds[.other, default: Used()].add(rest) }
    }

    fileprivate var none: Sum { Sum(used: used.none, kinds: kinds.mapValues { $0.none }) }

    /// What stood part of the way from here to a later one.
    fileprivate func toward(_ later: Sum, _ along: Double) -> Sum {
      func between(_ from: Used, _ to: Used) -> Used {
        Used(
          tokens: from.tokens + (to.tokens - from.tokens) * along,
          micro: to.micro.map { to in (from.micro ?? 0) + (to - (from.micro ?? 0)) * along })
      }
      var sum = Sum(used: between(used, later.used), worked: worked + (later.worked - worked) * along)
      for (kind, to) in later.kinds { sum.kinds[kind] = between(kinds[kind] ?? Used(), to) }
      return sum
    }
  }

  struct Point: Equatable {
    let x: Double
    fileprivate(set) var sum: Sum
  }

  /// oldest first, from nothing at the start to all of it at the end
  let points: [Point]
  /// where the agent worked, a piece for each stretch of it. A step says how long it worked, not when: work that goes
  /// on from the step before stands at its start, and work that begins in it at its end
  let lit: [ClosedRange<Double>]

  /// One agent's steps, or several agents' together: they are cut alike, so those of one moment are one.
  init(_ steps: [AgentSpendStep], stepMs: Int64, on axis: SpendAxis) {
    var sum = steps.reduce(into: Sum()) { $0.add($1) }.none
    var points = [Point(x: 0, sum: sum)]
    var lit: [ClosedRange<Double>] = []
    // where the climb to the next request begins: one is counted as it ends, and was worked on in the steps before that
    // used nothing
    var foot = 1
    for (at, those) in Dictionary(grouping: steps, by: \.at).sorted(by: { $0.key < $1.key }) {
      let from = axis.place(at)
      let to = max(from, axis.place(at + stepMs))
      let before = sum
      if from - points[points.count - 1].x >= 1 { foot = points.count }
      points.append(Point(x: from, sum: before))
      for step in those { sum.add(step) }
      points.append(Point(x: to, sum: sum))
      if sum.used != before.used {
        let start = points[foot].x
        for on in foot..<points.count - 1 where to > start {
          var stood = before.toward(sum, (points[on].x - start) / (to - start))
          stood.worked = points[on].sum.worked
          points[on].sum = stood
        }
        foot = points.count
      }
      let worked = min(to - from, sum.worked - before.worked)
      guard worked > 0 else { continue }
      if let last = lit.last, from - last.upperBound < 1 {
        lit[lit.count - 1] = last.lowerBound...max(last.upperBound, from + worked)
      } else {
        lit.append((to - worked)...to)
      }
    }
    points.append(Point(x: axis.length, sum: sum))
    self.points = points
    self.lit = lit
  }

  var end: Sum { points[points.count - 1].sum }

  /// What stood at a place.
  func at(_ x: Double) -> Sum {
    guard let next = points.firstIndex(where: { $0.x > x }), next > 0 else { return x < 0 ? points[0].sum : end }
    let (a, b) = (points[next - 1], points[next])
    return a.sum.toward(b.sum, (x - a.x) / (b.x - a.x))
  }

  /// The picture's bands from the foot up: what a request says, reads, keeps and is sent, and what is no kind's.
  static let bands: [AgentSpendKind] = [.output, .cacheRead, .cacheWrite, .input, .other]

  /// How high each band's top stands at a point, of the whole curve's end. In money, or in tokens where nothing has a
  /// price.
  func tops(_ point: Point, priced: Bool) -> [Double] {
    func measure(_ used: Used?) -> Double { (priced ? used?.micro : used?.tokens) ?? 0 }
    let whole = measure(end.used)
    var top = 0.0
    return Self.bands.map { kind in
      top += measure(point.sum.kinds[kind])
      return whole > 0 ? top / whole : 0
    }
  }
}

/// One session's answer as the card draws it.
struct SpendStory: Equatable {
  /// A subagent, or the rest of them as one.
  struct Agent: Equatable {
    let name: String
    let curve: SpendCurve
    /// part of its own has no price
    let partial: Bool
  }

  let session: AgentSpendSession
  let length: Double
  let whole: SpendCurve
  let agents: [Agent]
  /// how many subagents there were
  let count: Int
  /// all of them as one
  let together: SpendCurve
  /// part of theirs has no price
  let agentsPartial: Bool

  /// nil: History holds nothing of this session, and its row's own figures stand.
  init?(_ answer: AgentSpendResult) {
    guard let session = answer.sessions.first else { return nil }
    let axis = SpendAxis(session.open)
    let stepMs = answer.stepMs ?? 0
    let subagents = session.members.filter { !$0.root }
    self.session = session
    length = axis.length
    whole = SpendCurve(session.steps, stepMs: stepMs, on: axis)
    agents = subagents.map { member in
      Agent(
        name: member.others.map { "\($0) more" } ?? member.kind ?? "Subagent",
        curve: SpendCurve(member.steps, stepMs: stepMs, on: axis), partial: member.figure.coverage == .partial)
    }
    count = subagents.reduce(0) { $0 + Int($1.others ?? 1) }
    together = SpendCurve(subagents.flatMap(\.steps), stepMs: stepMs, on: axis)
    agentsPartial = agents.contains { $0.partial }
  }

  /// part of the whole session's has no price
  var partial: Bool { session.total.coverage == .partial }

  /// Its figures are money; else its picture and its list are tokens.
  var priced: Bool { HeaderWords.isPrice(Double(session.total.amount.costMicroUsd ?? 0) / 1_000_000, partial: partial) }

  /// What can be said in dollars of something it used. Beside a part with no price, less than a cent is nothing to say.
  func usd(_ used: SpendCurve.Used, partial: Bool) -> Double? {
    guard priced, let micro = used.micro, !partial || micro >= 10_000 else { return nil }
    return micro / 1_000_000
  }

  /// What the head says of something it used: money, or the tokens of what has no price. nil: nothing was used yet.
  func figure(_ used: SpendCurve.Used, partial: Bool) -> String? {
    guard used.tokens >= 1 else { return nil }
    let usd = usd(used, partial: partial) ?? 0
    return usd > 0 ? HeaderWords.money(usd, partial: partial) : formatTokens(used.tokens)
  }

  /// Why there is no story to tell. nil: nobody says, as of a desktop older than the door.
  static func missing(_ answer: AgentSpendResult?, _ failure: (any Error)?) -> String? {
    if (failure as? FieldProductError)?.kind == "UNAVAILABLE" { return "History can't be read right now." }
    return answer?.sessions.isEmpty == true ? "History hasn't read this session." : nil
  }

  /// The kinds that have a row. One that comes to less than a cent has none, and one whose price isn't known has its
  /// tokens to say. Nor has a session whose record splits nothing.
  var kinds: [AgentSpendKind] {
    guard !session.total.byKind.isEmpty else { return [] }
    return AgentSpendKind.allCases.filter { kind in
      guard let used = whole.end.kinds[kind] else { return false }
      return usd(used, partial: partial).map { $0 >= 0.01 } ?? (used.tokens > 0)
    }
  }

  /// How long its picture is, in open milliseconds: to the clock's now, which goes on past the answer. 0: nobody kept
  /// when it was open, and there is none.
  func length(ran: Double?) -> Double { length > 0 ? max(length, (ran ?? 0) * 1000) : 0 }
}
