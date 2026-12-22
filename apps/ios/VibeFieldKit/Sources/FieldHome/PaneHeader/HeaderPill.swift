import FieldAgents
import FieldDesign
import SwiftUI

// PF-25 — THE LIVE CARD'S BAND (DESIGN.md §8 "The phone's live card is its terminal"): at its left one pill of three
// buttons, the model with its effort, the context window, and the time with its cost; at its right the badge, which
// says which session this is.

/// Where each button stands, for the card that opens under it.
struct HeaderPartKey: PreferenceKey {
  static var defaultValue: [PaneHeader.Card: Anchor<CGRect>] { [:] }

  static func reduce(
    value: inout [PaneHeader.Card: Anchor<CGRect>], nextValue: () -> [PaneHeader.Card: Anchor<CGRect>]
  ) {
    value.merge(nextValue()) { $1 }
  }
}

/// Draws again as each minute of a run's clock turns.
struct HeaderClock<Content: View>: View {
  let bubble: FieldBubble
  @ViewBuilder let content: (Date) -> Content

  var body: some View {
    TimelineView(.periodic(from: bubble.createdAt - (bubble.agent?.running?.before ?? 0), by: 60)) { _ in
      content(.now)
    }
  }
}

struct HeaderBand<Badge: View>: View {
  let bubble: FieldBubble
  let header: PaneHeader
  /// the badge, its name no wider than this where that is given
  @ViewBuilder let badge: (CGFloat?) -> Badge

  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still

  private var run: String { PaneHeader.run(bubble) }

  var body: some View {
    GeometryReader { room in
      HeaderClock(bubble: bubble) { now in row(width: room.size.width, now: now) }
    }
    .frame(height: FieldHomeModel.liveCardBand)
  }

  private func row(width: CGFloat, now: Date) -> some View {
    let readout = HeaderReadout(bubble, asks: header.asks(of: run))
    let time = HeaderWords.ran(bubble, now: now).map(HeaderWords.time)
    let cost = bubble.agent.flatMap(HeaderWords.cost)
    let fit = readout.map { said in
      HeaderFit(
        HeaderFit.Words(
          model: said.model, levels: said.levels.map(\.id), share: said.percent.map { "\($0)%" },
          time: time ?? cost, cost: time == nil ? nil : cost, name: bubble.project),
        switches: bubble.agent?.modelSwitch != nil, width: width
      ) { word, face in
        Self.width(word, face) + (word == EffortLook.of(said.agent).held ? HeaderFit.sign + HeaderFit.signGap : 0)
      }
    }
    return HStack(spacing: 0) {
      if let readout, let fit {
        HeaderPill(
          bubble: bubble, header: header, readout: readout, time: time, cost: cost, fit: fit, still: still,
          skin: HeaderSkin(scheme: scheme))
      }
      Spacer(minLength: 0)
      // its middle is the pill's, 26 down
      badge(fit?.name).padding(.top, 8)
    }
    .padding(.leading, HeaderFit.lead)
    .padding(.trailing, HeaderFit.trail)
    .frame(width: width, height: FieldHomeModel.liveCardBand)
  }

  private static func width(_ word: String, _ face: HeaderFit.Face) -> CGFloat {
    let font = UIFont.monospacedSystemFont(ofSize: face == .pill ? 11.5 : 12, weight: .semibold)
    return (word as NSString).size(withAttributes: [.font: font]).width.rounded(.up)
  }
}

private struct HeaderPill: View {
  let bubble: FieldBubble
  let header: PaneHeader
  let readout: HeaderReadout
  let time: String?
  let cost: String?
  let fit: HeaderFit
  let still: Bool
  let skin: HeaderSkin

  private var run: String { PaneHeader.run(bubble) }
  private var open: PaneHeader.Card? { header.open?.run == run ? header.open?.card : nil }
  private var parts: [PaneHeader.Card] {
    PaneHeader.Card.allCases.filter { card in
      switch card {
      case .model: true
      case .context: readout.percent != nil
      case .spend: time != nil || cost != nil
      }
    }
  }

  var body: some View {
    let ink = FieldPalette.textMain
    HStack(spacing: 0) {
      ForEach(Array(parts.enumerated()), id: \.element) { at, card in
        if at > 0 {
          Rectangle()
            .fill(ink.opacity(open == card || open == parts[at - 1] ? 0 : 0.2))
            .frame(width: 1, height: 14)
            .offset(y: (HeaderFit.above - HeaderFit.below) / 2)
        }
        button(card, first: at == 0, last: at == parts.count - 1)
      }
    }
    .font(FieldType.mono(11.5, .semibold))
    .foregroundStyle(ink.opacity(0.92))
    .background {
      Capsule().fill(ink.opacity(0.1)).padding(.top, HeaderFit.above).padding(.bottom, HeaderFit.below)
    }
    .overlay {
      Capsule().strokeBorder(ink.opacity(0.16), lineWidth: 1)
        .padding(.top, HeaderFit.above).padding(.bottom, HeaderFit.below)
        .allowsHitTesting(false)
    }
    .animation(still ? nil : FieldMotion.plainEase(0.14), value: open)
  }

  private func button(_ card: PaneHeader.Card, first: Bool, last: Bool) -> some View {
    Button {
      header.press(card, of: run)
    } label: {
      HStack(spacing: HeaderFit.gap) {
        switch card {
        case .model: model
        case .context: context
        case .spend: spend
        }
      }
      .lineLimit(1)
      .padding(.leading, first ? HeaderFit.end : HeaderFit.side)
      .padding(.trailing, last ? HeaderFit.end : HeaderFit.side)
      .frame(height: HeaderFit.tall)
      .background {
        UnevenRoundedRectangle(
          topLeadingRadius: first ? 14 : 0, bottomLeadingRadius: first ? 14 : 0,
          bottomTrailingRadius: last ? 14 : 0, topTrailingRadius: last ? 14 : 0
        )
        .fill(FieldPalette.textMain.opacity(open == card ? 0.17 : 0))
      }
      .padding(.top, HeaderFit.above)
      .padding(.bottom, HeaderFit.below)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .anchorPreference(key: HeaderPartKey.self, value: .bounds) { [card: $0] }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label(card))
    .accessibilityHint(hint(card))
    .accessibilityAddTraits(open == card ? [.isButton, .isSelected] : .isButton)
  }

  private func hint(_ card: PaneHeader.Card) -> String {
    switch card {
    case .model:
      bubble.agent?.modelSwitch == nil
        ? ModelSwitch.noSwitch(bubble.agent?.providerName ?? "") : "Changes the model or the effort"
    case .context: "Shows what is in it"
    case .spend: "Shows what it was spent on"
    }
  }

  private func label(_ card: PaneHeader.Card) -> String {
    switch card {
    case .model: "Model and effort: \(readout.spoken)"
    case .context: "Context: \(readout.percent ?? 0)% full"
    case .spend:
      "Time and cost: " + [time, cost.map(HeaderWords.spoken)].compactMap { $0 }.joined(separator: ", ")
    }
  }

  // MARK: - What each says

  @ViewBuilder
  private var model: some View {
    HStack(spacing: 0) {
      Text(readout.model)
        .italic(readout.modelAsked)
        .opacity(readout.modelAsked ? 0.62 : 1)
        .fixedSize(horizontal: fit.model == nil, vertical: false)
        .frame(width: fit.model, alignment: .leading)
      if fit.levels {
        ForEach(readout.levels, id: \.id) { level in
          dot
          HStack(spacing: HeaderFit.signGap) {
            if level.id == look.held {
              Image(systemName: "infinity").font(.system(size: 9, weight: .bold)).frame(width: HeaderFit.sign)
            }
            EffortText(words: level.id, ink: look.sign(level.id, skin), moves: false)
          }
          .foregroundStyle(level.id == look.held ? skin[.codexPersistent] : FieldPalette.textMain.opacity(0.92))
          .italic(level.asked || level.intent)
          .opacity(level.asked ? 0.62 : 1)
          .fixedSize()
        }
      }
    }
    if bubble.agent?.modelSwitch != nil {
      Image(systemName: "chevron.up.chevron.down")
        .font(.system(size: 7, weight: .bold))
        .opacity(0.6)
        .frame(width: HeaderFit.chevron)
    }
  }

  private var look: EffortLook { .of(readout.agent) }

  private var dot: some View {
    Text(HeaderFit.dot).opacity(0.6).padding(.horizontal, HeaderFit.dotGap).fixedSize()
  }

  /// The share as a ring from twelve o'clock, heavier past 80%, as a desktop pane's.
  @ViewBuilder
  private var context: some View {
    let percent = readout.percent ?? 0
    let hot = percent >= FieldHomeModel.liveCardContextHot
    ZStack {
      Circle().stroke(FieldPalette.textMain.opacity(0.18), lineWidth: 2.5)
      Circle()
        .trim(from: 0, to: CGFloat(percent) / 100)
        .stroke(FieldPalette.textMain.opacity(hot ? 0.9 : 0.72), lineWidth: 2.5)
        .rotationEffect(.degrees(-90))
    }
    .frame(width: HeaderFit.ring, height: HeaderFit.ring)
    .animation(still ? nil : .timingCurve(0.22, 1, 0.36, 1, duration: 0.42), value: percent)
    Text("\(percent)%").monospacedDigit().fixedSize()
  }

  private var spend: some View {
    HStack(spacing: 0) {
      if let time { Text(time) }
      if let cost, time == nil || fit.cost {
        if time != nil { dot }
        Text(cost)
      }
    }
    .monospacedDigit()
    .fixedSize()
  }
}
