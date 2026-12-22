import FieldAgents
import FieldProduct

// PF-25 — WHAT IS ASKED OF A RUN AND NOT YET SAID BY IT (DESIGN.md §8 "The pane header's cards"), kept pure. The model,
// the effort and the mode are each asked for on their own, one after another, so a level picked right after a model
// drops neither. What the agent won't take in the middle of a turn waits for the turn's end.

/// One change asked of a run.
struct HeaderAsk: Equatable {
  /// The model, or an agent's own control by its role.
  enum Dial: String { case model, effort, mode }

  let dial: Dial
  let change: AgentSwitchModelChange
  /// what the pill draws for it until the run's row says it
  let word: String
  /// what the row may say once it stands: a model goes by several names
  let said: [String]
  /// the model asked for, with the levels it has
  var model: AgentModelChoice?
  /// it is what serves already, so asking for it only takes back another
  var stands = false
  /// the model that serves now has it too, so it stays when the model asked for before it doesn't come
  var outlives = true
  fileprivate(set) var state = State.waiting
  fileprivate(set) var number = 0

  /// `held`: refused in the middle of a turn. `going`: on its way.
  enum State { case waiting, held, going, sent }
}

/// One run's asks, in the order they were made.
struct HeaderAsks: Equatable {
  private(set) var all: [HeaderAsk] = []
  /// the last refusal, in the phone's words
  var refusal: String?
  private var count = 0

  subscript(dial: HeaderAsk.Dial) -> HeaderAsk? { all.first { $0.dial == dial } }

  /// Something waits for the turn's end.
  var waitsForTurn: Bool { all.contains { $0.state == .held } }

  /// A later ask for a dial takes the place of the one before it, and goes last. A model takes along the levels that
  /// only the one asked for before it has. What already stands is asked for only to take back one that has left.
  mutating func ask(_ ask: HeaderAsk) {
    refusal = nil
    let left = self[ask.dial].map { $0.state == .going || $0.state == .sent } ?? false
    all.removeAll { $0.dial == ask.dial || (ask.dial == .model && !$0.outlives) }
    if ask.stands, !left { return }
    count += 1
    var ask = ask
    ask.number = count
    all.append(ask)
  }

  /// The one to send now: the oldest that hasn't left. One that is held goes when the run is idle.
  func next(idle: Bool) -> HeaderAsk? {
    all.first { $0.state == .waiting || $0.state == .held }.flatMap { $0.state == .held && !idle ? nil : $0 }
  }

  mutating func going(_ number: Int) { set(number, .going) }

  mutating func sent(_ number: Int) { set(number, .sent) }

  mutating func held(_ number: Int) { set(number, .held) }

  mutating func refused(_ number: Int, _ words: String) {
    guard let ask = all.first(where: { $0.number == number }) else { return }
    refusal = words
    all.removeAll { $0.number == number || (ask.dial == .model && !$0.outlives) }
  }

  /// Nobody answered, and nobody would what waits behind it. What was sent stays: its row may say it yet.
  mutating func unanswered(_ words: String) {
    refusal = words
    all.removeAll { $0.state != .sent }
  }

  /// The row has said it, or it was sent long enough ago.
  mutating func settle(_ says: (HeaderAsk) -> Bool) {
    all.removeAll { $0.state == .sent && says($0) }
  }

  mutating func forget(_ number: Int) { all.removeAll { $0.number == number } }

  private mutating func set(_ number: Int, _ state: HeaderAsk.State) {
    guard let at = all.firstIndex(where: { $0.number == number }) else { return }
    all[at].state = state
  }
}
