import FieldAgents
import FieldProduct
import Observation

/// PF-25 — the live card's road to its run's desktop (DESIGN.md §8 "The pane header's cards"): what its three cards
/// ask. The card knows no agent's command and no vendor's list: each answer is the agent's own, as that desktop reads
/// it, and a change is made there by the run's adapter.
struct PaneHeaderDoor {
  /// the agent's own picker (`agent.models`)
  let models: () async throws -> AgentModelsResult
  /// one change of the run (`agent.switchModel`)
  let ask: (AgentSwitchModelChange) async throws -> AgentSwitchModelResult
  /// what is in its context window (`agent.context`)
  let context: () async throws -> AgentContextResult
  /// what its session has used, in steps of so many milliseconds (`agent.spend`)
  let spend: (Int64) async throws -> AgentSpendResult
  /// the desktop's name, for the line that says it could not be reached
  let desktop: String
}

/// The phone's pane headers: the one card that is open, and what was asked of each run. An ask outlives the card it was
/// made on, since one that waits for the turn's end was promised.
@MainActor @Observable
final class PaneHeader {
  enum Card: CaseIterable { case model, context, spend }

  struct Open: Equatable {
    let run: String
    let card: Card
    /// what of the card was gone into, a step at a time: a part of the context and then a row of it, or the subagents
    fileprivate(set) var into: [String] = []
    /// the step it came back from; nil: it went further, or nowhere yet
    fileprivate(set) var from: String?
  }

  private(set) var open: Open?
  private var asks: [String: HeaderAsks] = [:]
  @ObservationIgnored private var rows: [String: FieldBubble] = [:]
  @ObservationIgnored private var doors: [String: PaneHeaderDoor] = [:]
  @ObservationIgnored private var sending: Set<String> = []
  @ObservationIgnored private let askedFor: Duration
  @ObservationIgnored private let again: Duration

  /// `askedFor`: how long a change that was sent is drawn as asked while the row does not say it. `again`: the soonest
  /// a run that said it was in a turn is asked once more, since its row may say the turn is over before its desktop
  /// does.
  init(askedFor: Duration = .seconds(30), again: Duration = .seconds(1)) {
    self.askedFor = askedFor
    self.again = again
  }

  /// A run's key here. The mock fleet's have none, and go by their body's.
  static func run(_ bubble: FieldBubble) -> String { bubble.runKey ?? bubble.id }

  /// A press on a button: its card opens, takes the open one's place, or closes.
  func press(_ card: Card, of run: String) {
    if open?.run == run, open?.card == card { close() } else { open = Open(run: run, card: card) }
  }

  /// A step into the open card, or with nil one back.
  func enter(_ step: String?) {
    guard var now = open else { return }
    now.from = step == nil ? now.into.popLast() : nil
    if let step { now.into.append(step) }
    open = now
  }

  func close() {
    guard let was = open else { return }
    open = nil
    if was.card == .model { asks[was.run]?.refusal = nil }
  }

  func asks(of run: String) -> HeaderAsks { asks[run] ?? HeaderAsks() }

  func ask(_ ask: HeaderAsk, of bubble: FieldBubble, through door: PaneHeaderDoor) {
    let run = Self.run(bubble)
    rows[run] = bubble
    doors[run] = door
    asks[run, default: HeaderAsks()].ask(ask)
    send(run)
  }

  /// The rows as they stand now. One that says what was asked of it settles that ask, one whose turn has ended is asked
  /// again for what it would not take in the middle of it, and a run that ended takes its asks along.
  func follow(_ bubbles: [FieldBubble]) {
    for bubble in bubbles {
      let run = Self.run(bubble)
      guard asks[run]?.all.isEmpty == false, rows[run] != bubble else { continue }
      rows[run] = bubble
      if bubble.agent?.join?.exited == true { asks[run] = nil }
      settle(run)
      send(run)
    }
  }

  /// One at a time, in the order they were asked.
  private func send(_ run: String) {
    guard !sending.contains(run), let door = doors[run],
      let ask = asks[run]?.next(idle: rows[run]?.status == .idle)
    else { return }
    sending.insert(run)
    asks[run]?.going(ask.number)
    Task {
      await answer(ask, of: run, through: door)
      settle(run)
      if asks(of: run).waitsForTurn { try? await Task.sleep(for: again) }
      sending.remove(run)
      send(run)
    }
  }

  private func answer(_ ask: HeaderAsk, of run: String, through door: PaneHeaderDoor) async {
    do {
      let answer = try await door.ask(ask.change)
      if answer.sent {
        asks[run]?.sent(ask.number)
        Task {
          try? await Task.sleep(for: askedFor)
          asks[run]?.forget(ask.number)
        }
      } else if answer.reason == "working", answer.retryable != false {
        asks[run]?.held(ask.number)
      } else {
        asks[run]?.refused(ask.number, ModelSwitch.refusal(answer.reason ?? ""))
      }
    } catch {
      asks[run]?.unanswered(ModelSwitch.unreachable(door.desktop))
    }
  }

  private func settle(_ run: String) {
    guard let row = rows[run] else { return }
    asks[run]?.settle { HeaderReadout.stands($0, of: row) }
  }
}
