import FieldProduct
import Foundation

// PG-7 — SPEND'S LINES ("Where the Money Went", SV), transcribed from puppeteer-views 0.3.3 at the pin `52d09c8e`
// (the spend module's last commit `5abe8f75`, 2026-10-12, byte-identical to 0.3.2's `95a70aa7`):
// `src/views/spend/spend-series.ts` :26-258 (dist `spend-series.js` :23-211). How a meter is laid back through its
// buckets, and the burn at now, re-transcribed 2026-12-22 from the view that takes the record's count; they are cited
// by name, every other line is 0.3.3's. Runtime only: a line is drawn from what the live row says now — its meter, the
// run's estimated API-equivalent USD (`cost.usd`), and its last buckets (`cost.series`, oldest first, the last the
// bucket now is in, begun at `lastStepAt`). The meter climbs across a bucket that holds spend and stands still between
// two. Another desktop's row has no window spend (SV-D2): no line; its row keeps its total. An agent whose provider
// reports no cost is named apart (SV-D5). The longer windows a desktop can draw, which its host lends it, are not here:
// the phone draws the last ten minutes alone.
//
// The arithmetic is JavaScript's double arithmetic in its own order, so every reading is the window's to the bit:
// held to `phone-spend.golden.json` (SpendParityTests P1, P2, V9). The window's per-row-object cache (`cachedMeter`,
// a WeakMap) is the caller's: the view recomputes when its rows change, and a value equality does that work.

/// One row as spend reads it: the replica's row, the window's `self` join (`RemoteFieldRow.isSelf`), and the host's two
/// facts — the unread the stage shows (`GodviewStageInput.unreadIds`, S2: never the row's raw `unread`) and whether it
/// is the open card's row (`activeId`, Q-S6 (a)).
struct SpendAgent: Equatable, Sendable {
  let monitor: MonitorAgentRow
  let isSelf: Bool
  let unread: Bool
  /// J-S4 accepted (2026-11-04): the open card's row. Spend draws it only through the pane square, which shows
  /// only for a row mounted in a pane, and the phone mounts none: so it draws nothing (PG's Q9, desktop parity).
  let active: Bool

  var id: String { monitor.id }
}

enum SpendSeries {
  static let minute = 60_000.0
  /// The burn the view prints: the last five minutes (SV-D7).
  static let rateWindowMs = 5 * minute
  /// Under a billionth of a dollar is the buckets' sum rounding, not money.
  static let epsilonUsd = 1e-9

  /// A reading: the meter `v` at `t` (epoch ms).
  struct Point: Equatable, Sendable {
    var t: Double
    var v: Double
  }

  /// A meter (`SpendMeter`) and, after `lineAt`, a line (`SpendLine`: its points end at its head, at now).
  struct Meter: Equatable, Sendable {
    let id: String
    let agent: SpendAgent
    /// When the run was born; for a conversation taken up again, where its earlier run's spend begins.
    let bornMs: Double
    let partial: Bool
    let total: Double
    let points: [Point]
    /// Its window's spend is known: false for another desktop's row, which has a total alone.
    let recorded: Bool

    func with(bornMs: Double, points: [Point]) -> Meter {
      Meter(id: id, agent: agent, bornMs: bornMs, partial: partial, total: total, points: points, recorded: recorded)
    }
  }

  struct Unpriced: Equatable, Sendable {
    let id: String
    let agent: SpendAgent
    let bornMs: Double
  }

  struct Meters: Equatable, Sendable {
    let lines: [Meter]
    let unpriced: [Unpriced]
  }

  /// `spendOf` (:34): the meter a row reports, its cost's total. A row with no price reports nothing, never $0.
  static func spendOf(_ agent: SpendAgent) -> (usd: Double, partial: Bool)? {
    guard let cost = agent.monitor.cost, cost.coverage != .unavailable else { return nil }
    guard cost.usd.isFinite, cost.usd >= 0 else { return nil }
    return (cost.usd, cost.coverage == .partial)
  }

  /// `settled`: readings that never fall and end at the total: a correction that lowered the meter reads flat under it.
  private static func settled(_ points: [Point], total: Double) -> [Point] {
    var points = points
    var low = total
    for index in points.indices.reversed() {
      let point = points[index]
      low = Swift.min(low, point.v)
      if low < epsilonUsd { low = 0 }
      if point.v != low { points[index] = Point(t: point.t, v: low) }
    }
    return points
  }

  /// What is known of a run's spend (`KnownSpend`): from `since` on, the steps that hold some, each `stepMs` long.
  private typealias Known = (since: Double, stepMs: Double, steps: [(at: Double, usd: Double)])

  /// `bucketsOf`: a series' buckets that hold spend, each with the moment it began. No series: nothing was spent in the
  /// window, so the meter has stood at its total all through it (`NOTHING_SPENT`).
  private static func bucketsOf(_ series: MonitorSeries?) -> Known {
    guard let series, !series.steps.isEmpty else { return (0, 0, []) }
    let stepMs = Double(series.stepMs)
    let since = Double(series.lastStepAt) - Double(series.steps.count - 1) * stepMs
    var held: [(at: Double, usd: Double)] = []
    for (index, usd) in series.steps.enumerated() where usd.isFinite && usd != 0 {
      held.append((since + Double(index) * stepMs, usd))
    }
    return (since, stepMs, held)
  }

  /// `meterBack`: the meter laid back from its total through the steps that hold spend, to its birth, or to `since` for
  /// a run born before: what it read earlier nobody says.
  private static func meterBack(
    _ total: Double, _ known: Known, createdAt: Double
  ) -> (bornMs: Double, points: [Point]) {
    var bornMs = createdAt
    // a step that ended before the run was born is an earlier run's of the same conversation: the line begins there
    if let first = known.steps.first, first.at + known.stepMs <= createdAt { bornMs = first.at }
    var points: [Point] = []
    var v = total
    var from = Double.infinity
    for step in known.steps.reversed() where from > bornMs {
      let end = step.at + known.stepMs
      if end < from { points.append(Point(t: end, v: v)) }
      v -= step.usd
      // in the step it was born in, the line begins at its birth
      from = Swift.max(step.at, bornMs)
      points.append(Point(t: from, v: v))
    }
    let begins = Swift.max(bornMs, known.since)
    if from > begins { points.append(Point(t: begins, v: v)) }
    return (bornMs, settled(points.reversed(), total: total))
  }

  /// `meterOf`: a row's meter back through its own buckets, or nil when it has no price at all.
  static func meterOf(_ agent: SpendAgent) -> Meter? {
    guard let meter = spendOf(agent) else { return nil }
    let createdAt = Double(agent.monitor.createdAt)
    // another desktop's row is a total alone (SV-D2): a peer has no line, whatever its cut carries
    let (bornMs, points) =
      agent.isSelf
      ? meterBack(meter.usd, bucketsOf(agent.monitor.cost?.series), createdAt: createdAt)
      : (bornMs: createdAt, points: [])
    return Meter(
      id: agent.id, agent: agent, bornMs: bornMs, partial: meter.partial, total: meter.usd, points: points,
      recorded: agent.isSelf)
  }

  /// `spendMeters` (:143): every meter the view can draw, and every agent it names apart. Terminals are not here.
  static func spendMeters(_ agents: [SpendAgent]) -> Meters {
    var lines: [Meter] = []
    var unpriced: [Unpriced] = []
    for agent in agents where agent.monitor.kind == .agent {
      if let meter = meterOf(agent) {
        lines.append(meter)
      } else {
        unpriced.append(Unpriced(id: agent.id, agent: agent, bornMs: Double(agent.monitor.createdAt)))
      }
    }
    return Meters(lines: lines, unpriced: unpriced)
  }

  /// `lineAt`: a meter as the chart reads it at `nowMs` — its points up to now, and its head there, at the total.
  static func lineAt(_ meter: Meter, nowMs: Double) -> Meter {
    // a birth the clock has not reached yet (another clock's) begins at now, as nothing can be older than it
    meter.with(
      bornMs: Swift.min(meter.bornMs, nowMs),
      points: meter.points.filter { $0.t < nowMs } + [Point(t: nowMs, v: meter.total)])
  }

  /// `lineOf` (:168): one live agent's line at `nowMs`, or nil when it has no price.
  static func lineOf(_ agent: SpendAgent, nowMs: Double) -> Meter? {
    meterOf(agent).map { lineAt($0, nowMs: nowMs) }
  }

  /// `spendAt` (:174): the meters at `nowMs`.
  static func spendAt(_ set: Meters, nowMs: Double) -> Meters {
    Meters(lines: set.lines.map { lineAt($0, nowMs: nowMs) }, unpriced: set.unpriced)
  }

  /// `spendSet` (:179): every line the view can draw at `nowMs`, and every agent it names apart.
  static func spendSet(_ agents: [SpendAgent], nowMs: Double) -> Meters {
    spendAt(spendMeters(agents), nowMs: nowMs)
  }

  /// `valueAt` (:189): the meter at `t` — nil before the line's first point; between two points the line's own
  /// straight piece; from the head on, the total. A line always has its head.
  static func valueAt(_ line: Meter, _ t: Double) -> Double? {
    let points = line.points
    guard let firstPoint = points.first, let head = points.last else { return nil }
    if t < firstPoint.t { return nil }
    if t >= head.t { return head.v }
    var low = 0
    var high = points.count - 1
    while high - low > 1 {
      let middle = (low + high) >> 1
      if points[middle].t <= t { low = middle } else { high = middle }
    }
    let a = points[low]
    let b = points[high]
    if b.t == a.t { return b.v }
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t)
  }

  /// `rateAt` (:212): estimated USD a minute over the five minutes up to `t` (as much of them as the line reaches),
  /// or nil with under a minute to measure.
  static func rateAt(_ line: Meter, _ t: Double) -> Double? {
    guard let now = valueAt(line, t), let firstPoint = line.points.first else { return nil }
    let from = Swift.max(t - rateWindowMs, firstPoint.t)
    if t - from < minute { return nil }
    let then = valueAt(line, from) ?? now
    return GodviewFormat.jsMax0(now - then) / ((t - from) / minute)
  }

  /// `burnNow`: a line's burn at now, USD a minute. The record's one rate where its row carries one, which every
  /// surface prints: its last five minutes, and none said is nothing spent in them. A run's own count is measured over
  /// its own buckets.
  static func burnNow(_ line: Meter, nowMs: Double) -> Double? {
    if let cost = line.agent.monitor.cost, cost.recorded == true { return (cost.burnPerHour ?? 0) / 60 }
    return rateAt(line, nowMs)
  }

  /// `windowPoints` (:225): the line inside [ta, tb], cut at the window's edges by its own straight pieces. Fewer than
  /// two points — a head alone — is no line.
  static func windowPoints(_ line: Meter, _ ta: Double, _ tb: Double) -> [Point] {
    guard let firstPoint = line.points.first, let lastPoint = line.points.last else { return [] }
    let start = Swift.max(ta, firstPoint.t)
    let end = Swift.min(tb, lastPoint.t)
    if end <= start { return [] }
    guard let startValue = valueAt(line, start), let endValue = valueAt(line, end) else { return [] }
    var out = [Point(t: start, v: startValue)]
    for point in line.points where point.t > start && point.t < end { out.append(point) }
    out.append(Point(t: end, v: endValue))
    return out
  }

  /// `spentAt` (:242): what the line had spent in the window by `t` — its meter less what it read where the window
  /// begins for it (the window's start, or its birth) — so every line starts at $0. Nil before then, and for a row
  /// with a total alone.
  static func spentAt(_ line: Meter, _ ta: Double, _ t: Double) -> Double? {
    guard line.recorded, let firstPoint = line.points.first else { return nil }
    guard let value = valueAt(line, t), let base = valueAt(line, Swift.max(ta, firstPoint.t)) else { return nil }
    return GodviewFormat.jsMax0(value - base)
  }

  /// `spentPoints` (:250): the line as the chart draws it — its window spend across [ta, tb], from $0 to its head.
  static func spentPoints(_ line: Meter, _ ta: Double, _ tb: Double) -> [Point] {
    guard line.recorded else { return [] }
    let points = windowPoints(line, ta, tb)
    let base = points.first?.v ?? 0
    return points.map { Point(t: $0.t, v: GodviewFormat.jsMax0($0.v - base)) }
  }
}
