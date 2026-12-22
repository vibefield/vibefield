import FieldAgents
import FieldProduct

// PF-3, PF-25 — WHAT THE MODEL CARD READS AND SAYS (DESIGN.md §8 "The capsule is the switch", "The pane header's
// cards"), kept pure. The list is the agent's own, as its desktop reads it; the phone knows no vendor's.

enum ModelSwitch {
  static let reading = "Reading its models…"
  static let unread = "Couldn't read its models."
  /// the note of an agent that keeps a change as its own default
  static let keeps = "Also for new sessions"

  /// A refusal in the phone's words. `working` and `blocked` are the owner's for a run in a turn, which refuses only
  /// where no later try can land, and for one that waits on an answer. Any other reason is said as the owner said it.
  static func refusal(_ reason: String) -> String {
    if reason == "working" { return "It's mid-turn. Ask again when it's idle." }
    if reason == "blocked" { return "It's waiting on an answer. Ask again after." }
    let word = reason.hasSuffix(".") ? String(reason.dropLast()) : reason
    return "It couldn't take that: \(word)."
  }

  static func unreachable(_ desktop: String) -> String { "Couldn't reach \(desktop)." }

  static func waits(_ agent: String) -> String {
    "\(agent.isEmpty ? "The agent" : agent) takes it when this turn ends."
  }

  /// PF-12 (2026-11-22) — what the card of a run that offers no switch says. The phone cannot tell why (the agent's
  /// adapter names none, its turns are not read, or its desktop is older than the switch), so the line says only that.
  /// `agent` is the catalog's name for it, empty where it names none.
  static func noSwitch(_ agent: String) -> String {
    agent.isEmpty ? "This agent's model can't be changed from here." : "\(agent)'s model can't be changed from here."
  }

  /// The listed model that serves the run: the one that runs the model the row names by its id, the LAST of them, since
  /// an agent lists its default before the model it stands for. A row with no such id goes by its word. nil where the
  /// serving model is not in the list, and then no row is checked.
  static func serving(_ models: [AgentModelChoice], of bubble: FieldBubble) -> AgentModelChoice? {
    if let now = bubble.agent?.modelSwitch?.nowModel {
      return models.last { $0.id == now || $0.resolvedModelId == now }
    }
    let word = FieldHomeModel.liveCardReadout(bubble)?.model
    return models.first { $0.id.lowercased() == word || $0.label.lowercased() == word }
  }
}

/// What the model card stands on: the model that was asked for, else the one that serves, and that model's own levels.
struct ModelChoice {
  let chosen: AgentModelChoice?
  /// nil: the run can't change it, or the model has none
  let effort: AgentModelControl?
  /// nil while no level is known
  let level: String?
  /// it was asked for, or comes with the model that was
  let levelAsked: Bool
  /// the agent's setting beside its level, where the model lists one the run can change
  let mode: AgentModelControl?
  /// nil: the run does not say
  let modeOn: Bool?
  let modeAsked: Bool

  private let bubble: FieldBubble
  private let serving: AgentModelChoice?

  init(_ models: [AgentModelChoice], of bubble: FieldBubble, asks: HeaderAsks) {
    self.bubble = bubble
    let offer = bubble.agent?.modelSwitch
    serving = ModelSwitch.serving(models, of: bubble)
    let asked = asks[.model].flatMap { ask in models.first { ask.change == .model(id: $0.id) } }
    let chosen = asked ?? serving
    self.chosen = chosen
    let effort = offer?.effort == true ? chosen.map(\.effort) ?? Self.shared(models) : nil
    self.effort = effort
    let stands = asks[.effort]?.word ?? HeaderReadout.stands(.effort, of: bubble)
    // a model that lacks the level that stands falls to its own default
    let falls = effort?.values.contains { $0.id == stands } == false && chosen?.id != serving?.id
    level = falls ? effort?.defaultValue : stands
    levelAsked = falls || asks[.effort] != nil
    mode =
      offer?.controls.contains("mode") == true ? chosen?.controls.first { $0.role == "mode" } : nil
    modeOn = (asks[.mode]?.word ?? HeaderReadout.stands(.mode, of: bubble)).map { $0 == "on" }
    modeAsked = asks[.mode] != nil
  }

  /// With no serving model, the control every listed model offers with the same values.
  private static func shared(_ models: [AgentModelChoice]) -> AgentModelControl? {
    guard let first = models.first?.effort else { return nil }
    let values = first.values.map(\.id)
    return models.allSatisfy { $0.effort?.id == first.id && $0.effort?.values.map(\.id) == values } ? first : nil
  }

  // MARK: - Its asks

  /// A choice that runs the serving model under another name ("default") is asked for all the same.
  func ask(_ model: AgentModelChoice) -> HeaderAsk {
    let word = model.label.lowercased()
    return HeaderAsk(
      dial: .model, change: .model(id: model.id), word: word,
      said: [model.id, model.resolvedModelId, word, model.id.lowercased()].compactMap { $0 },
      stands: model.id == serving?.id)
  }

  func ask(level: String) -> HeaderAsk? {
    effort.map { ask(.effort, $0, level, outlives: serving?.effort?.values.contains { $0.id == level } ?? true) }
  }

  func ask(mode on: Bool) -> HeaderAsk? {
    mode.map { mode in
      ask(.mode, mode, on ? "on" : "off", outlives: serving?.controls.contains { $0.role == mode.role } ?? true)
    }
  }

  private func ask(
    _ dial: HeaderAsk.Dial, _ control: AgentModelControl, _ value: String, outlives: Bool
  ) -> HeaderAsk {
    var ask = HeaderAsk(
      dial: dial, change: .control(id: control.id, value: value), word: value.lowercased(),
      said: [value, value.lowercased()], outlives: outlives)
    ask.stands = HeaderReadout.stands(ask, of: bubble)
    return ask
  }
}
