import FieldProduct
import SwiftUI

// PF-24 — HOW EACH AGENT DRAWS ITS EFFORTS (DESIGN.md §8 "The effort control"). A level, its order and whether a model
// has it are the agent's own list; what stands here is only the look a person knows from that agent, the words of the
// two agents whose lists say none, and nothing any rule reads. An agent with no row wears the ink. The desktop's table
// is `agent-looks.ts`, and the two say the same.

struct EffortLook: Sendable {
  /// whose colours and shapes
  enum Signs: Sendable { case claude, codex, antigravity }

  /// A control of another role the agent keeps beside its level, on or off.
  struct Setting: Sendable {
    let role: String
    let word: String
    let line: String
  }

  var signs: Signs?
  /// names of its own for levels we name otherwise
  var names: [String: String] = [:]
  /// a line for each level, where the agent's list gives none
  var lines: [String: String] = [:]
  /// what its slider says at each end
  var ends: [String] = []
  /// the level that bursts as it is reached
  var bursts: String?
  /// the level that is no stop of the track but a button beside it, held to turn on
  var held: String?
  var setting: Setting?
  /// what the head of the effort's section says while a level stands
  var notes: [String: String] = [:]

  static func of(_ agent: String) -> EffortLook { looks[agent] ?? EffortLook() }

  private static let looks: [String: EffortLook] = [
    "claude": EffortLook(
      signs: .claude,
      lines: [
        "low": "Quick exchanges and small changes",
        "medium": "Day-to-day work with a clear scope",
        "high": "When edge cases are likely",
        "xhigh": "Deeper reasoning, more tokens",
        "max": "For hard problems. May use excessive tokens",
      ],
      ends: ["Faster", "Smarter"],
      setting: Setting(role: "mode", word: "Ultracode", line: "Dynamic workflows on every task"),
      notes: ["max": "This session only"]),
    "codex": EffortLook(
      signs: .codex, names: ["low": "Light", "xhigh": "Extra High"], bursts: "ultra", held: "persistent"),
    "antigravity": EffortLook(
      signs: .antigravity, names: ["xhigh": "Extra"],
      lines: [
        "low": "Faster responses, lighter reasoning",
        "medium": "Balanced speed and reasoning quality",
        "high": "Deeper reasoning for complex work",
        "xhigh": "Extra-high reasoning",
      ]),
  ]

  /// A level's name: the agent's own where it has one, else its id as a word.
  func name(_ id: String, label: String? = nil) -> String {
    if let own = names[id] { return own }
    if let label, label != id { return label }
    if id == "xhigh" { return "Extra high" }
    return id.prefix(1).uppercased() + id.dropFirst()
  }

  /// What a level is for, in one line: the agent's own words, else ours where its docs say it, else nothing.
  func line(_ level: AgentModelControlValue) -> String { level.description ?? lines[level.id] ?? "" }

  // MARK: - Its colours

  /// What a level's name is drawn in.
  enum Ink: Equatable {
    case plain
    case color(Color)
    /// from the first colour to the last, which is the first again
    case rainbow([UInt32])
  }

  func ink(_ level: String, _ skin: HeaderSkin) -> Ink {
    switch (signs, level) {
    case (.claude, "low"): .color(skin[.claudeLow])
    case (.claude, "medium"): .color(skin[.claudeMedium])
    case (.claude, "high"): .color(skin[.claudeHigh])
    case (.claude, "xhigh"): .color(skin[.claudeXhigh])
    case (.claude, "max"):
      .rainbow(skin.scheme == .dark ? HeaderSkin.claudeMaxFill : HeaderSkin.claudeMaxLight)
    case (.codex, "max"): .color(skin[.codexMax])
    case (.codex, "ultra"): .color(skin[.codexUltra])
    case (.codex, "persistent"): .color(skin[.codexPersistent])
    default: .plain
    }
  }

  /// A level's sign in a line of text, which only the agent's top ones wear.
  func sign(_ level: String, _ skin: HeaderSkin) -> Ink {
    switch (signs, level) {
    case (.claude, "low"), (.claude, "medium"), (.claude, "high"), (.claude, "xhigh"): .plain
    case (.claude, let word) where word == setting?.word.lowercased(): .color(skin[.claudeXhigh])
    default: ink(level, skin)
    }
  }

  /// What the track is filled with up to a level.
  enum Fill: Equatable {
    case ink
    case color(Color)
    /// Claude Code's Max: a rainbow that runs
    case rainbow
    /// Codex's Max: three colours along it
    case amber
    /// Codex's Ultra: a field of light that moves
    case field
  }

  func fill(_ level: String, _ skin: HeaderSkin) -> Fill {
    switch (signs, level) {
    case (.claude, "low"): .color(skin[.claudeLowFill])
    case (.claude, "medium"): .color(skin[.claudeMediumFill])
    case (.claude, "high"): .color(skin[.claudeHighFill])
    case (.claude, "xhigh"): .color(skin[.claudeXhighFill])
    case (.claude, "max"): .rainbow
    case (.codex, "max"): .amber
    case (.codex, "ultra"): .field
    case (.codex, _): .color(GodviewSkin.color(HeaderSkin.codexFill[0]))
    default: .ink
    }
  }
}
