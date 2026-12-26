import FieldAgents
import FieldDesign
import FieldHistory
import FieldProduct
import SwiftUI

// SA-12 (2026-12-25; DESIGN.md §8 "The phone's Chat", the thread, ⋯) — A SPARK'S PROFILE: the card that hangs from the
// thread's ⋯. It says what the spark is, never what it is doing: the agent it thinks with, by its mark and the
// catalog's label, and under that the model of its live run. Then the acts ⋯'s menu held, Open its pane and Wake, as
// rows, each only when the menu would have shown it (`ChatThreadActs.menu`). The head over it holds the star and the
// name, so the card says neither again.

/// The card's words (§9).
enum SparkProfileWords {
  /// ⋯'s name.
  static let open = "Its profile"

  /// The card's own name: "Vela's profile", the Mac's.
  static func card(_ name: String) -> String { "\(name)'s profile" }
}

/// What the card says (pure).
struct SparkProfile: Equatable {
  /// The agent's id, which its mark is drawn by (AR-L1: compared to nothing here).
  let agent: String
  /// Its label in the catalog; its id until the home has said the catalog, and for an agent it doesn't list.
  let label: String
  /// The model its run is on, as the board names it, while that run is live; else none. A model chosen when the spark
  /// was made is an id, which is no name for a person, so it is never said.
  let model: String?
  let acts: [ChatThreadAct]

  init(_ entry: SparkEntry, catalog: AgentCatalog) {
    agent = entry.spark.agent
    label = AgentProvider(rawValue: agent).displayName(in: catalog)
    let run = entry.run?.monitorRow
    model = run?.alive == true ? run?.model.flatMap { $0.isEmpty ? nil : $0 } : nil
    acts = ChatThreadActs.menu(entry)
  }
}

struct SparkProfileCard: View {
  let profile: SparkProfile
  let catalog: AgentCatalog
  /// The spark's name.
  let name: String
  /// The thread is at something (a send, a wake): Wake waits, as the head's does.
  let busy: Bool
  let onAct: (ChatThreadAct) -> Void
  let onClose: () -> Void

  @AccessibilityFocusState private var read: Bool

  static let corner: CGFloat = 28
  static let padding: CGFloat = 10
  /// At least this wide; a long label or model widens it, and past the page's sides it is cut.
  static let width: CGFloat = 232
  /// A line's height, and what stands between two.
  static let line: CGFloat = 46
  static let lineGap: CGFloat = 4
  /// From a line's side to its mark, the mark, and from the mark to the words.
  static let inset: CGFloat = 12
  static let mark: CGFloat = 20
  static let markGap: CGFloat = 13

  var body: some View {
    ViewThatFits(in: .horizontal) {
      card.fixedSize(horizontal: true, vertical: false)
      card
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(SparkProfileWords.card(name))
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape, onClose)
    // VoiceOver goes to what the card says as it opens
    .task { read = true }
  }

  private var card: some View {
    VStack(alignment: .leading, spacing: Self.lineGap) {
      SparkProfileThinks(profile: profile, catalog: catalog)
        .accessibilityFocused($read)
      if !profile.acts.isEmpty {
        Rectangle()
          .fill(ChromePalette.menuSeparator)
          .frame(height: 0.5)
          .padding(.horizontal, Self.inset)
        ForEach(profile.acts, id: \.self) { row($0) }
      }
    }
    .padding(Self.padding)
    .background(ChromeMaterial.floating(radius: Self.corner))
  }

  private func row(_ act: ChatThreadAct) -> some View {
    Button {
      onAct(act)
    } label: {
      HStack(spacing: Self.markGap) {
        FieldGlyph(Self.glyph(act), size: Self.mark)
        Text(Self.words(act))
          .font(ChromeType.sans(17))
          .lineLimit(1)
      }
      .modifier(SparkProfileLine())
      .contentShape(Rectangle())
    }
    .buttonStyle(SparkProfileRowStyle())
    .disabled(act == .wake && busy)
    .accessibilityLabel(Self.words(act))
  }

  static func words(_ act: ChatThreadAct) -> String {
    switch act {
    case .openPane: ChatThreadWords.openPane
    case .wake: ChatWords.wake
    }
  }

  /// §13's session glyphs: `jump` goes to a session that is running, `resume` is Wake wherever it stands.
  static func glyph(_ act: ChatThreadAct) -> FieldGlyphName {
    switch act {
    case .openPane: .jump
    case .wake: .resume
    }
  }
}

/// The agent a spark thinks with, by its mark and its label, and under it the model of its live run.
struct SparkProfileThinks: View {
  let profile: SparkProfile
  /// The home's catalog, which says the key the agent's mark is drawn by.
  let catalog: AgentCatalog

  var body: some View {
    HStack(spacing: SparkProfileCard.markGap) {
      AgentMark(agent: profile.agent, opacity: 1, size: SparkProfileCard.mark)
        .environment(\.historyAgentGlyph, HistoryAgentGlyph.marks(in: catalog))
      VStack(alignment: .leading, spacing: 2) {
        Text(profile.label)
          .font(ChromeType.sans(17, .semibold))
          .foregroundStyle(ChromePalette.ink)
        if let model = profile.model {
          Text(model)
            .font(ChromeType.sans(13.5))
            .foregroundStyle(ChromePalette.inkTertiary)
        }
      }
    }
    .lineLimit(1)
    .modifier(SparkProfileLine())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel([profile.label, profile.model].compactMap { $0 }.joined(separator: ", "))
  }
}

/// A line of the card, as wide as the card: every line takes the widest one's width.
private struct SparkProfileLine: ViewModifier {
  func body(content: Content) -> some View {
    content
      .padding(.horizontal, SparkProfileCard.inset)
      .frame(
        minWidth: SparkProfileCard.width - 2 * SparkProfileCard.padding, maxWidth: .infinity,
        minHeight: SparkProfileCard.line, alignment: .leading)
  }
}

/// A row of the card, pressed: a ground inside the card's own corners. Off (§7), its words and its glyph wear t4.
private struct SparkProfileRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background {
        RoundedRectangle(cornerRadius: SparkProfileCard.corner - SparkProfileCard.padding, style: .continuous)
          .fill(ChromePalette.ink.opacity(configuration.isPressed ? 0.08 : 0))
      }
      .modifier(Ink())
  }

  /// A style is no view, and only a view reads `isEnabled`.
  private struct Ink: ViewModifier {
    @Environment(\.isEnabled) private var isEnabled

    func body(content: Content) -> some View {
      content.foregroundStyle(isEnabled ? ChromePalette.ink : ChromePalette.inkT4)
    }
  }
}
