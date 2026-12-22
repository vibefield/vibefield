import SwiftUI

// PF-23, PF-24 — THE PANE HEADER'S COLOURS (DESIGN.md §2.7; §8 "The pane header's cards"), the desktop's own: the five
// parts of a context window, and the agents' signs for an effort level, kept exact, since a person knows them from
// there.

/// The colours, resolved for one look, as `GodviewSkin` is. `pnpm check:ios-fixtures` reads every line and every list
/// here against tokens.css, so keep the shapes.
struct HeaderSkin: Equatable, Sendable {
  /// A colour with a value for each look: the raw value is its token's name after `--vf-godview-{light,dark}-`.
  enum Key: String, CaseIterable, Sendable {
    case partSystem = "part-system"
    case partMcp = "part-mcp"
    case partSkills = "part-skills"
    case partInstructions = "part-instructions"
    case partConversation = "part-conversation"
    case claudeLow = "effort-claude-low"
    case claudeLowFill = "effort-claude-low-fill"
    case claudeMedium = "effort-claude-medium"
    case claudeMediumFill = "effort-claude-medium-fill"
    case claudeHigh = "effort-claude-high"
    case claudeHighFill = "effort-claude-high-fill"
    case claudeXhigh = "effort-claude-xhigh"
    case claudeXhighFill = "effort-claude-xhigh-fill"
    case claudeUltracodeFill = "effort-claude-ultracode-fill"
    case codexMax = "effort-codex-max"
    case codexUltra = "effort-codex-ultra"
    case codexPersistent = "effort-codex-persistent"
  }

  static let table: [(key: Key, light: UInt32, dark: UInt32)] = [
    (.partSystem, 0x8A8A8F, 0x8A8A8F),
    (.partMcp, 0x137738, 0x17803F),
    (.partSkills, 0xCC9500, 0xC4960C),
    (.partInstructions, 0xB84A2E, 0xCB5B3E),
    (.partConversation, 0x7A66D4, 0x9184EE),
    (.claudeLow, 0x804C00, 0xFFC107),
    (.claudeLowFill, 0xF2B705, 0xFFC107),
    (.claudeMedium, 0x197A3B, 0x4EBA65),
    (.claudeMediumFill, 0x3AA857, 0x4EBA65),
    (.claudeHigh, 0x4C4CEE, 0xB1B9F9),
    (.claudeHighFill, 0x7C7FF5, 0xA4ADF7),
    (.claudeXhigh, 0x8700FF, 0xAF87FF),
    (.claudeXhighFill, 0x9A45FF, 0xAF87FF),
    (.claudeUltracodeFill, 0x6A4CE2, 0x785EE8),
    (.codexMax, 0xB06200, 0xFFB242),
    (.codexUltra, 0x7C3AD9, 0xBA82FF),
    (.codexPersistent, 0x532D8D, 0xBE95FA),
  ]

  // A token of several colours, in its own order.

  /// `--vf-effort-claude-max-fill`, and by night the level's name as well
  static let claudeMaxFill: [UInt32] = [
    0xEB5F57, 0xF58B57, 0xFAC35F, 0x91C882, 0x82AADC, 0x9B82C8, 0xC882B4, 0xEB5F57,
  ]
  /// `--vf-godview-light-effort-claude-max`
  static let claudeMaxLight: [UInt32] = [
    0xE01919, 0xB24C19, 0x7F4C00, 0x197F32, 0x194CB8, 0x4C4CB3, 0x961982, 0xE01919,
  ]
  /// `--vf-godview-light-effort-claude-ultracode`
  static let claudeUltracodeLight: [UInt32] = [0x8700FF, 0xC98BFF, 0x8700FF]
  /// `--vf-godview-dark-effort-claude-ultracode`
  static let claudeUltracodeDark: [UInt32] = [0xAF87FF, 0xE6D8FF, 0xAF87FF]
  /// `--vf-effort-codex-fill`
  static let codexFill: [UInt32] = [0x0285FF]
  /// `--vf-effort-codex-max-fill`
  static let codexMaxFill: [UInt32] = [0xFF783C, 0xFFB242, 0xFFD678]
  /// `--vf-effort-codex-ultra-fill`: its four lights, then the ground they move over
  static let codexUltraFill: [UInt32] = [
    0xD4B5F3, 0x490067, 0xC775E9, 0x361066, 0x6636D1, 0x9763F1, 0x9700FE, 0xA846E8, 0xB993FF,
  ]
  /// `--vf-effort-codex-persistent-fill`
  static let codexPersistentFill: [UInt32] = [0x3F226A, 0x532D8D]

  let scheme: ColorScheme

  init(scheme: ColorScheme) {
    self.scheme = scheme
  }

  subscript(key: Key) -> Color {
    guard let line = Self.table.first(where: { $0.key == key }) else { return .clear }
    return GodviewSkin.color(scheme == .dark ? line.dark : line.light)
  }

  /// A context part's colour by its id; nil for a part this build does not know, which wears the ink.
  func part(_ id: String) -> Color? {
    Key(rawValue: "part-" + id).map { self[$0] }
  }
}
