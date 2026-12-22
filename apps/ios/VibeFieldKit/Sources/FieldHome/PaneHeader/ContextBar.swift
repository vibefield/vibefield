import FieldDesign
import FieldProduct
import SwiftUI

// PF-24 — THE BAR OF A CONTEXT WINDOW (DESIGN.md §8 "The pane header's cards"): the whole window, a colour for each
// part of what is in it, and a hatched end where the agent makes room by itself. A part that is opened takes the bar.

/// Where the bar's pieces stand, kept pure.
struct ContextBarLayout: Equatable {
  struct Piece: Equatable {
    /// which of the parts
    let part: Int
    let x: CGFloat
    let width: CGFloat
    /// its rows' shares of it, each beside the one before; one that has no figure is 0
    let rows: [CGFloat]
  }

  let pieces: [Piece]
  /// from where it is hatched; nil: nowhere
  let hatch: CGFloat?

  static let gap: CGFloat = 2
  /// the least of the bar a part takes, so the smallest is still seen
  static let least = 0.011

  /// `open`: the part that has the bar. A part that has no figure has no piece.
  init(_ window: AgentContextResult, open: Int?, width: CGFloat) {
    let parts = (window.parts ?? []).enumerated().filter { ($1.tokens ?? 0) > 0 }
    var shares = parts.map { max(Self.least, Double($1.tokens ?? 0) / Double(window.windowTokens)) }
    // what the least widths add to a full window comes off its largest part
    let over = shares.reduce(0, +) - 1
    if over > 0, let most = shares.indices.max(by: { shares[$0] < shares[$1] }) { shares[most] -= over }

    var x: CGFloat = 0
    pieces = zip(parts, shares).map { part, share in
      defer { x += share * width }
      let total = part.element.rows.reduce(0) { $0 + ($1.tokens ?? 0) }
      let rows = part.element.rows.map { total > 0 ? CGFloat($0.tokens ?? 0) / CGFloat(total) : 0 }
      switch open {
      case nil: return Piece(part: part.offset, x: x, width: max(1, share * width - Self.gap), rows: rows)
      case part.offset: return Piece(part: part.offset, x: 0, width: width, rows: rows)
      // the parts before it fold to the left edge and those after it to the right
      case .some(let at): return Piece(part: part.offset, x: part.offset < at ? 0 : width, width: 0, rows: rows)
      }
    }
    hatch =
      open == nil
      ? window.compactsAtTokens.map { min(1, CGFloat($0) / CGFloat(window.windowTokens)) * width } : nil
  }

  /// The shades of an opened part's rows, the first its own colour. Rows with no figure take none.
  static let shades: [Double] = [1, 0.76, 0.56, 0.42, 0.32, 0.25, 0.2]
  static func shade(_ row: Int) -> Double { shades[min(row, shades.count - 1)] }
}

struct ContextBar: View {
  let window: AgentContextResult?
  /// the share the ring says, for the bar with no parts
  let percent: Int
  let open: Int?
  /// the part, or the opened part's row, whose own row is under the finger
  let lit: Int?
  let width: CGFloat
  let onPart: (Int) -> Void

  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still

  static let height: CGFloat = 22

  var body: some View {
    let layout = window.map { ContextBarLayout($0, open: open, width: width) }
    ZStack(alignment: .topLeading) {
      ChromePalette.ink.opacity(0.06)
      if let hatch = layout?.hatch {
        Hatch().frame(width: width - hatch).offset(x: hatch).transition(.opacity)
      }
      // the total stands first, and takes its parts' colours as they are read
      if let layout, !layout.pieces.isEmpty {
        ForEach(layout.pieces, id: \.part) { piece in
          self.piece(piece)
            .frame(width: piece.width, height: Self.height)
            .offset(x: piece.x)
            .transition(.opacity)
        }
      } else {
        ChromePalette.ink.opacity(0.72)
          .frame(width: max(1, width * CGFloat(percent) / 100))
          .clipShape(RoundedRectangle(cornerRadius: 2.5))
          .transition(.opacity)
      }
    }
    .frame(width: width, height: Self.height)
    .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
    .animation(still ? nil : FieldMotion.island(0.38), value: layout)
    .animation(still ? nil : FieldMotion.plainEase(0.16), value: lit)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
  }

  private func piece(_ piece: ContextBarLayout.Piece) -> some View {
    let part = window?.parts?[piece.part]
    let color = HeaderSkin(scheme: scheme).part(part?.id ?? "") ?? ChromePalette.ink.opacity(0.72)
    let opened = open == piece.part
    return GeometryReader { room in
      let rows = piece.rows.filter { $0 > 0 }
      let gaps = opened ? ContextBarLayout.gap * CGFloat(max(0, rows.count - 1)) : 0
      HStack(spacing: opened ? ContextBarLayout.gap : 0) {
        if rows.isEmpty {
          color
        } else {
          ForEach(Array(rows.enumerated()), id: \.offset) { at, share in
            color
              .opacity(shade(at, opened: opened))
              .frame(width: max(0, room.size.width - gaps) * share)
          }
        }
      }
    }
    .clipShape(RoundedRectangle(cornerRadius: opened ? 0 : 2.5))
    .opacity(opened || lit == nil || lit == piece.part ? 1 : 0.24)
    .contentShape(Rectangle())
    .onTapGesture { if !opened { onPart(piece.part) } }
  }

  private func shade(_ row: Int, opened: Bool) -> Double {
    guard opened else { return 1 }
    guard let lit else { return ContextBarLayout.shade(row) }
    return row == lit ? 1 : ContextBarLayout.shade(row) * 0.3
  }

  private var spoken: String {
    let parts = (window?.parts ?? []).filter { ($0.tokens ?? 0) > 0 }
    guard !parts.isEmpty else { return "\(percent)% full" }
    return parts.map { "\($0.name) \(HeaderWords.tokens($0.tokens ?? 0))" }.joined(separator: ", ")
  }

  /// The end the window never reaches: the agent makes room there by itself.
  private struct Hatch: View {
    var body: some View {
      Canvas { context, size in
        var lines = Path()
        for x in stride(from: -size.height, to: size.width, by: 5 * 2.0.squareRoot()) {
          lines.move(to: CGPoint(x: x, y: size.height))
          lines.addLine(to: CGPoint(x: x + size.height, y: 0))
        }
        context.stroke(lines, with: .color(ChromePalette.ink.opacity(0.15)), lineWidth: 1.2)
        context.fill(
          Path(CGRect(x: 0, y: 0, width: 1.5, height: size.height)), with: .color(ChromePalette.ink.opacity(0.34)))
      }
      .accessibilityHidden(true)
    }
  }
}
