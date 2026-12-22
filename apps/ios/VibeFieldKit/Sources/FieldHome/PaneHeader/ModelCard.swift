import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

/// PF-3, PF-24, PF-25 — THE AGENT'S MODELS AND ITS EFFORT, the card under the pill's first part (DESIGN.md §8 "The pane
/// header's cards"). A press asks at once and the card stays open: what was asked is drawn as chosen, and its row's own
/// word is the only confirmation.
struct ModelCard: View {
  let bubble: FieldBubble
  let header: PaneHeader
  let door: PaneHeaderDoor?
  let open: PaneHeader.Open
  let room: CGFloat

  @Environment(\.colorScheme) private var scheme
  @State private var read = HeaderRead<AgentModelsResult>()

  /// from its edge to its words, which stand 12 into a model's row
  private static let side: CGFloat = 18

  private var agent: String { bubble.agent?.providerName ?? "" }
  private var look: EffortLook { .of(bubble.agent?.provider.rawValue ?? "") }
  private var asks: HeaderAsks { header.asks(of: PaneHeader.run(bubble)) }

  var body: some View {
    HeaderCardSheet(open: open, room: room) {
      EmptyView()
    } rows: {
      choices.padding(.top, 8).padding(.bottom, 12)
    }
    .onAppear {
      guard bubble.agent?.modelSwitch != nil, let door else { return }
      read.ask(gap: .zero) { try await door.models() }
    }
  }

  private var choices: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let offer = bubble.agent?.modelSwitch, let door {
        if let models = read.answer?.catalog?.models, !models.isEmpty {
          list(models, offer: offer, door: door)
        } else {
          HeaderCardLine(words: reading(door), side: Self.side)
        }
        if let refusal = asks.refusal {
          HeaderCardLine(words: refusal, ink: ChromePalette.attention, side: Self.side)
        } else if asks.waitsForTurn {
          HeaderCardLine(words: ModelSwitch.waits(agent), side: Self.side)
        }
      } else {
        HeaderCardLine(words: ModelSwitch.noSwitch(agent), side: Self.side)
      }
    }
  }

  private func reading(_ door: PaneHeaderDoor) -> String {
    if read.failure != nil { return ModelSwitch.unreachable(door.desktop) }
    guard let answer = read.answer else { return ModelSwitch.reading }
    return answer.failure.map(\.message).flatMap { $0.isEmpty ? nil : $0 } ?? ModelSwitch.unread
  }

  @ViewBuilder
  private func list(_ models: [AgentModelChoice], offer: AgentModelSwitch, door: PaneHeaderDoor) -> some View {
    let choice = ModelChoice(models, of: bubble, asks: asks)
    let keeps = offer.savesDefault ? ModelSwitch.keeps : nil
    if offer.model {
      head("Model", note: keeps)
      VStack(spacing: 2) {
        ForEach(models) { row($0, in: choice, door: door) }
      }
      .padding(.horizontal, 6)
    }
    if let effort = choice.effort {
      VStack(alignment: .leading, spacing: 0) {
        head("Effort", note: choice.level.flatMap { look.notes[$0] } ?? (offer.model ? nil : keeps))
        EffortControl(
          agent: bubble.agent?.provider.rawValue ?? "", control: effort, level: choice.level,
          asked: choice.levelAsked, setting: setting(choice, door: door), width: HeaderCard.width - 2 * Self.side,
          onLevel: { ask(choice.ask(level: $0), door) }
        )
        .padding(.horizontal, Self.side)
        .padding(.bottom, 4)
      }
      .padding(.top, offer.model ? 8 : 0)
      .overlay(alignment: .top) {
        if offer.model { Rectangle().fill(ChromePalette.ink.opacity(0.08)).frame(height: 1) }
      }
      .padding(.top, offer.model ? 8 : 0)
    }
  }

  private func head(_ words: String, note: String?) -> some View {
    HStack(alignment: .firstTextBaseline) {
      Text(words)
        .font(ChromeType.sans(12, .semibold))
        .foregroundStyle(ChromePalette.inkSecondary)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 8)
      if let note {
        Text(note).font(ChromeType.sans(11, .medium)).foregroundStyle(ChromePalette.inkTertiary)
      }
    }
    .lineLimit(1)
    .padding(.horizontal, Self.side)
    .padding(.top, 6)
    .padding(.bottom, 4)
  }

  // MARK: - A model

  private func row(_ model: AgentModelChoice, in choice: ModelChoice, door: PaneHeaderDoor) -> some View {
    let chosen = model.id == choice.chosen?.id
    return Button {
      ask(choice.ask(model), door)
    } label: {
      HStack(spacing: 9) {
        Text(model.label)
          .font(ChromeType.sans(14.5, .medium))
          .italic(chosen && asks[.model] != nil)
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(1)
        Spacer(minLength: 0)
        dots(model)
        FieldGlyph(.check, size: 12)
          .foregroundStyle(ChromePalette.ink)
          .frame(width: 14)
          .opacity(chosen ? 1 : 0)
      }
      .padding(.leading, 12)
      .padding(.trailing, 8)
      .frame(height: 44)
      .background {
        RoundedRectangle(cornerRadius: 10, style: .continuous)
          .fill(ChromePalette.ink.opacity(chosen ? 0.07 : 0))
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(HeaderRowPress { _ in })
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(model.label)
    .accessibilityAddTraits(chosen ? [.isButton, .isSelected] : .isButton)
  }

  /// A dot for each effort a model has; the agent's top ones keep their sign.
  private func dots(_ model: AgentModelChoice) -> some View {
    let skin = HeaderSkin(scheme: scheme)
    return HStack(spacing: 2.5) {
      ForEach(model.effort?.values ?? []) { level in
        if level.id == look.held {
          Image(systemName: "infinity")
            .font(.system(size: 9, weight: .semibold))
            .foregroundStyle(skin[.codexPersistent])
            .padding(.leading, 1)
        } else {
          Circle()
            .fill(level.id == look.bursts ? skin[.codexUltra] : ChromePalette.inkT4)
            .frame(width: 4, height: 4)
        }
      }
    }
  }

  // MARK: - What it asks

  private func setting(_ choice: ModelChoice, door: PaneHeaderDoor) -> EffortControl.Setting? {
    guard let setting = look.setting, choice.mode != nil else { return nil }
    return EffortControl.Setting(
      word: setting.word, line: setting.line, on: choice.modeOn, asked: choice.modeAsked
    ) {
      ask(choice.ask(mode: $0), door)
    }
  }

  private func ask(_ ask: HeaderAsk?, _ door: PaneHeaderDoor) {
    if let ask { header.ask(ask, of: bubble, through: door) }
  }
}
