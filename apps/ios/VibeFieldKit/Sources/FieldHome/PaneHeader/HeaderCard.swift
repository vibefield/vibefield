import FieldAgents
import FieldDesign
import SwiftUI

// PF-25 — WHAT THE PILL'S THREE CARDS SHARE (DESIGN.md §8 "The pane header's cards"): the sheet they stand on, a row of
// their lists, and how one reads its answer.

enum HeaderCard {
  static let width: CGFloat = 340
  static let corner: CGFloat = 26
  /// under the panel's top edge, 12 below the pill
  static let top: CGFloat = 52
  /// what it keeps clear of the panel's sides and foot
  static let clear: CGFloat = 12
  /// from its edge to its words
  static let side: CGFloat = 16
  static let row: CGFloat = 42
  /// §4's scroll fade, at the foot of a card that outgrows the panel
  static let fade: CGFloat = 20

  /// Its left edge: under its button, and inside the panel.
  static func left(button: CGFloat, room: CGFloat) -> CGFloat {
    max(clear, min(button, room - width - clear))
  }
}

/// One answer of a run's desktop: asked as a card opens and again as what it is about moves, never more often than each
/// `gap`. A later failure leaves the last answer standing.
@MainActor @Observable
final class HeaderRead<Answer: Sendable> {
  private(set) var answer: Answer?
  /// why there is none
  private(set) var failure: (any Error)?
  @ObservationIgnored private var next: (() async throws -> Answer)?
  @ObservationIgnored private var asking = false

  func ask(gap: Duration, _ ask: @escaping () async throws -> Answer) {
    next = ask
    guard !asking else { return }
    asking = true
    Task {
      while let ask = next {
        next = nil
        do {
          answer = try await ask()
          failure = nil
        } catch {
          if answer == nil { failure = error }
        }
        try? await Task.sleep(for: gap)
      }
      asking = false
    }
  }
}

/// A card's sheet, as tall as what it holds: past the panel's room it scrolls. It is solid, as a menu is (§5): what it
/// lies on would show through its controls.
struct HeaderCardSheet<Content: View>: View {
  let room: CGFloat
  @ViewBuilder let content: () -> Content

  @Environment(\.accessibilityReduceMotion) private var still
  @State private var tall: CGFloat?

  var body: some View {
    let outgrows = (tall ?? 0) > room
    let shape = RoundedRectangle(cornerRadius: HeaderCard.corner, style: .continuous)
    ScrollView {
      content()
        .frame(width: HeaderCard.width, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { proxy in
          proxy.size.height
        } action: { height in
          withAnimation(tall == nil || still ? nil : FieldMotion.island(0.26)) { tall = height }
        }
        .padding(.bottom, outgrows ? HeaderCard.fade : 0)
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollIndicators(.hidden)
    .frame(width: HeaderCard.width, height: min(tall ?? 0, room))
    .mask {
      VStack(spacing: 0) {
        Color.black
        LinearGradient(colors: [.black, outgrows ? .clear : .black], startPoint: .top, endPoint: .bottom)
          .frame(height: HeaderCard.fade)
      }
    }
    .clipShape(shape)
    .background {
      shape.fill(ChromePalette.paper)
        .overlay { shape.strokeBorder(ChromePalette.menuHairline, lineWidth: 0.5) }
        .shadow(color: ChromeShadow.menu.color, radius: ChromeShadow.menu.radius, y: ChromeShadow.menu.y)
    }
  }
}

/// A row of a card's list: its mark, its name with what tells it apart, and its figures at the end.
struct HeaderCardRow<Mark: View>: View {
  let name: String
  /// the name is a server's or a file's own
  var mono = false
  /// after the name: how many, or whose
  var small: String?
  /// what it comes to, and what stands before that where a card's figures are in two columns
  var figure: String?
  var before: String?
  var columns = false
  /// it opens something
  var leads = false
  /// it can't be used, or there is none of it
  var faint = false
  @ViewBuilder let mark: () -> Mark

  var body: some View {
    HStack(spacing: 9) {
      mark()
        .frame(width: 16, height: 16)
        .foregroundStyle(ChromePalette.inkSecondary)
      HStack(spacing: 7) {
        Text(name)
          .font(mono ? ChromeType.mono(12.5, .medium) : ChromeType.sans(14.5, .medium))
          .foregroundStyle(ChromePalette.ink)
        if let small {
          Text(small)
            .font(ChromeType.sans(12))
            .foregroundStyle(ChromePalette.inkTertiary)
            .layoutPriority(-1)
        }
        if leads, columns { chevron }
      }
      Spacer(minLength: 8)
      if let before {
        Text(before)
          .font(ChromeType.sans(13, .medium).monospacedDigit())
          .foregroundStyle(ChromePalette.inkTertiary)
          .layoutPriority(1)
      }
      // two columns stay two where a row has nothing for the last
      if let figure = figure ?? (columns ? "" : nil) {
        Text(figure)
          .font(ChromeType.sans(13, faint ? .medium : .semibold).monospacedDigit())
          .foregroundStyle(columns ? ChromePalette.ink : ChromePalette.inkSecondary)
          .frame(minWidth: columns ? 62 : nil, alignment: .trailing)
          .layoutPriority(1)
      }
      if leads, !columns { chevron }
    }
    .lineLimit(1)
    .opacity(faint ? 0.55 : 1)
    .padding(.horizontal, 10)
    .frame(minHeight: HeaderCard.row)
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  private var chevron: some View {
    FieldGlyph(.chevron, size: 11).foregroundStyle(ChromePalette.inkTertiary)
  }
}

/// A pressed row's ground, and the press told to the card, which lights the row's piece of its picture meanwhile.
struct HeaderRowPress: ButtonStyle {
  let pressed: (Bool) -> Void

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background {
        RoundedRectangle(cornerRadius: 10, style: .continuous)
          .fill(ChromePalette.ink.opacity(configuration.isPressed ? 0.08 : 0))
      }
      .onChange(of: configuration.isPressed) { _, now in pressed(now) }
  }
}

/// A row that opens nothing: held, it lights its piece of the picture all the same.
struct HeaderStillRow<Label: View>: View {
  let pressed: (Bool) -> Void
  @ViewBuilder let label: () -> Label

  var body: some View {
    Button(action: {}, label: label)
      .buttonStyle(HeaderRowPress(pressed: pressed))
      .accessibilityRemoveTraits(.isButton)
  }
}

extension View {
  /// A card's list turns its page: what a row holds comes from the right, and the list comes back from the left.
  func headerPage(_ inside: Bool, still: Bool) -> some View {
    id(inside)
      .transition(
        .asymmetric(
          insertion: .offset(x: still ? 0 : inside ? 18 : -18).combined(with: .opacity), removal: .identity))
  }
}

/// The one line at a card's foot.
struct HeaderCardLine: View {
  let words: String
  var ink = ChromePalette.inkTertiary
  var side = HeaderCard.side

  var body: some View {
    Text(words)
      .font(ChromeType.sans(13))
      .foregroundStyle(ink)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, side)
      .padding(.vertical, 8)
  }
}

/// A part that is opened, in a card's head: its name goes back.
struct HeaderCardBack: View {
  let name: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 5) {
        FieldGlyph(.chevron, size: 13, turn: 180)
        Text(name).font(ChromeType.sans(15, .semibold))
      }
      .foregroundStyle(ChromePalette.ink)
      .frame(height: 28)
      .contentShape(Rectangle().inset(by: -8))
    }
    .buttonStyle(.plain)
    .padding(.leading, -5)
    .accessibilityLabel("Back from \(name)")
  }
}

/// What leads out of a card: a round 28 at its head's end.
struct HeaderCardWay<Mark: View>: View {
  let label: String
  let action: () -> Void
  @ViewBuilder let mark: () -> Mark

  var body: some View {
    Button(action: action) {
      mark()
        .frame(width: 16, height: 16)
        .foregroundStyle(ChromePalette.inkSecondary)
        .frame(width: 28, height: 28)
        .contentShape(Circle().inset(by: -8))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}
