import FieldAgents
import FieldDesign
import SwiftUI

/// PF-25 — THE OPEN CARD (DESIGN.md §8 "The phone's live card is its terminal"): under its button, over the terminal
/// and the input's row, one at a time. A touch outside it closes it, but one on the pill, whose other buttons put
/// theirs in its place.
struct HeaderCards: View {
  let bubble: FieldBubble
  let header: PaneHeader
  let door: PaneHeaderDoor?
  /// where the pill's buttons stand
  let parts: [PaneHeader.Card: Anchor<CGRect>]
  /// opens History at the run's own conversation; nil: its agent has named none
  let onHistory: (() -> Void)?
  /// opens the Spend view
  let onSpend: () -> Void

  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    GeometryReader { room in
      if let open = header.open, open.run == PaneHeader.run(bubble), let button = parts[open.card].map({ room[$0] }) {
        let left = HeaderCard.left(button: button.minX, room: room.size.width)
        Color.clear
          .contentShape(Around(hole: parts.values.reduce(button) { $0.union(room[$1]) }), eoFill: true)
          .gesture(DragGesture(minimumDistance: 0).onChanged { _ in header.close() })
          .accessibilityHidden(true)
        HeaderCardSheet(room: room.size.height - HeaderCard.top - HeaderCard.clear) { card(open) }
          .accessibilityElement(children: .contain)
          .accessibilityAddTraits(.isModal)
          .accessibilityAction(.escape) { open.into == nil ? header.close() : header.enter(nil) }
          .id(open.card)
          .transition(
            .asymmetric(
              insertion: still
                ? .identity : .offset(y: -4).combined(with: .scale(scale: 0.98, anchor: .top)).combined(with: .opacity),
              removal: .identity)
          )
          .offset(x: left, y: HeaderCard.top)
          .animation(still ? nil : FieldMotion.island(0.2), value: left)
      }
    }
    .animation(still ? nil : FieldMotion.island(0.2), value: header.open?.card)
  }

  @ViewBuilder
  private func card(_ open: PaneHeader.Open) -> some View {
    switch open.card {
    case .model: ModelCard(bubble: bubble, header: header, door: door)
    case .context:
      ContextCard(
        percent: FieldHomeModel.liveCardReadout(bubble)?.contextPercent ?? 0, agent: bubble.agent?.markKey ?? "",
        door: door, into: open.into, enter: header.enter, onHistory: onHistory)
    case .spend:
      SpendCard(
        bubble: bubble, door: door, inside: open.into != nil, enter: { header.enter($0 ? "subagents" : nil) },
        onHistory: onHistory, onSpend: onSpend)
    }
  }

  /// Everything but the pill.
  private struct Around: Shape {
    let hole: CGRect

    func path(in rect: CGRect) -> Path {
      Path { path in
        path.addRect(rect)
        path.addRect(hole)
      }
    }
  }
}
