import FieldDesign
import FieldProduct
import SwiftUI

// PF-24 — THE BAR OF A CONTEXT WINDOW (DESIGN.md §8 "The pane header's cards"): the whole window, a colour for each
// part of what is in it, and a hatched end where the agent makes room by itself. What is gone into takes the bar: a
// part, then a row of it.

/// Where the bar's pieces stand, kept pure.
struct ContextBarLayout: Equatable {
  /// One of a list, by its place there. One with no figure has none.
  struct Share: Equatable {
    let at: Int
    let x: CGFloat
    let width: CGFloat
    /// how strong it wears its part's colour
    let shade: Double
  }

  struct Piece: Equatable {
    /// which of the parts
    let part: Int
    let x: CGFloat
    let width: CGFloat
    let rows: [Share]
    /// what the opened row holds
    var held: [Share] = []
  }

  let pieces: [Piece]
  /// from where it is hatched; nil: nowhere
  let hatch: CGFloat?

  static let gap: CGFloat = 2
  /// the least of the bar a part takes, so the smallest is still seen
  static let least = 0.011

  /// `open`: the places of the part that has the bar, and of its row that does. A part with no figure has no piece.
  init(_ window: AgentContextResult, open: [Int], width: CGFloat) {
    let parts = (window.parts ?? []).enumerated().filter { ($1.tokens ?? 0) > 0 }
    var shares = parts.map { max(Self.least, Double($1.tokens ?? 0) / Double(window.windowTokens)) }
    // what the least widths add to a full window comes off its largest part
    let over = shares.reduce(0, +) - 1
    if over > 0, let most = shares.indices.max(by: { shares[$0] < shares[$1] }) { shares[most] -= over }

    var x: CGFloat = 0
    pieces = zip(parts, shares).map { part, share in
      defer { x += share * width }
      let rows = part.element.rows
      func piece(_ x: CGFloat, _ width: CGFloat) -> Piece {
        Piece(part: part.offset, x: x, width: width, rows: Self.shares(rows.map(\.tokens), in: width))
      }
      guard let at = open.first else { return piece(x, max(1, share * width - Self.gap)) }
      // the parts before it fold to the left edge and those after it to the right
      guard at == part.offset else { return piece(part.offset < at ? 0 : width, 0) }
      let shaded = Self.shares(rows.map(\.tokens), in: width, shaded: true)
      guard open.count > 1 else { return Piece(part: at, x: 0, width: width, rows: shaded) }
      // and so do its rows, beside the one that has the bar
      let folded = shaded.map { row in
        Share(at: row.at, x: row.at > open[1] ? width : 0, width: row.at == open[1] ? width : 0, shade: 0)
      }
      return Piece(
        part: at, x: 0, width: width, rows: folded,
        held: Self.shares(rows[open[1]].holds.map(\.tokens), in: width, shaded: true))
    }
    hatch =
      open.isEmpty
      ? window.compactsAtTokens.map { min(1, CGFloat($0) / CGFloat(window.windowTokens)) * width } : nil
  }

  /// Side by side, as one. `shaded`: each in its own shade, with a gap between them; the palest stand as one.
  private static func shares(_ tokens: [Int64?], in width: CGFloat, shaded: Bool = false) -> [Share] {
    let figured = tokens.enumerated().map { (at: $0, tokens: CGFloat($1 ?? 0)) }.filter { $0.tokens > 0 }
    let all = figured.reduce(0) { $0 + $1.tokens }
    let gaps = shaded ? min(figured.count, shades.count) - 1 : 0
    var x: CGFloat = 0
    return figured.enumerated().map { nth, one in
      let share = (width - gap * CGFloat(gaps)) * one.tokens / all
      defer { x += share + (nth < gaps ? gap : 0) }
      return Share(at: one.at, x: x, width: share, shade: shaded ? shade(one.at) : 1)
    }
  }

  /// The shades of what is in an opened part, or in a row of it, the first its own colour.
  static let shades: [Double] = [1, 0.76, 0.56, 0.42, 0.32, 0.25, 0.2]
  static func shade(_ at: Int) -> Double { shades[min(at, shades.count - 1)] }
}

struct ContextBar: View {
  let window: AgentContextResult?
  /// the share the ring says, for the bar with no parts
  let percent: Int
  /// the places of what was gone into
  let open: [Int]
  /// the row of the list under the finger, by its place
  let lit: Int?
  let width: CGFloat
  /// a press on the piece of such a row
  let onPress: (Int) -> Void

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
          self.piece(piece).offset(x: piece.x).transition(.opacity)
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
  }

  private func piece(_ piece: ContextBarLayout.Piece) -> some View {
    let color = HeaderSkin(scheme: scheme).part(window?.parts?[piece.part].id ?? "") ?? ChromePalette.ink.opacity(0.72)
    return ZStack(alignment: .topLeading) {
      if piece.rows.isEmpty { color }
      strip(piece.rows, of: color, listed: open.count == 1)
      strip(piece.held, of: color, listed: true)
    }
    .frame(width: piece.width, height: Self.height, alignment: .topLeading)
    .clipShape(RoundedRectangle(cornerRadius: open.isEmpty ? 2.5 : 0))
    .opacity(open.isEmpty && lit != nil && lit != piece.part ? 0.24 : 1)
    .contentShape(Rectangle())
    .onTapGesture { if open.isEmpty { onPress(piece.part) } }
  }

  /// `listed`: the list under the bar is of these.
  private func strip(_ shares: [ContextBarLayout.Share], of color: Color, listed: Bool) -> some View {
    ForEach(shares, id: \.at) { share in
      color
        .opacity(!listed || lit == nil ? share.shade : share.at == lit ? 1 : share.shade * 0.3)
        .frame(width: share.width)
        .offset(x: share.x)
        .onTapGesture { onPress(share.at) }
        .transition(.opacity)
    }
    .allowsHitTesting(listed)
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
