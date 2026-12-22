import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

/// Money in the pane's own colour, as its line is drawn in the Spend view, a step for each kind of token laid on the
/// card's solid (DESIGN.md §2.7). What is no kind's is the ink.
struct SpendKindInk {
  private let color: Color

  init(_ color: SwarmColor?) { self.color = color?.spendColor ?? ChromePalette.inkTertiary }

  subscript(kind: AgentSpendKind) -> Color {
    switch kind {
    case .output: color
    case .cacheRead: laid(0.6)
    case .cacheWrite: laid(0.34)
    case .input: laid(0.16)
    case .other: ChromePalette.ink.opacity(0.24)
    }
  }

  private func laid(_ share: Double) -> Color {
    ChromePalette.paper.mix(with: color, by: share, in: .device)
  }
}

/// PF-24 — THE COST CARD'S PICTURE (DESIGN.md §8 "The pane header's cards"): what a session has used climbs from its
/// start to now, a band for each kind of token on the one before it, and lies flat while the agent waits. The strip
/// under it is lit where the agent worked. What came after the moment that is read fades.
struct SpendPicture: View {
  let curve: SpendCurve
  /// how long the session was open
  let length: Double
  let priced: Bool
  let inks: SpendKindInk
  /// the kind whose row is held
  let lit: AgentSpendKind?
  let moment: Double?

  @Environment(\.accessibilityReduceMotion) private var still
  @State private var drawn = false

  static let width = HeaderCard.width - 2 * HeaderCard.side
  /// the bands' foot, and the strip's
  private static let foot: CGFloat = 62, height: CGFloat = 72

  var body: some View {
    // it lies flat from the answer to now
    let points = curve.points + [SpendCurve.Point(x: length, sum: curve.end)]
    let tops = points.map { curve.tops($0, priced: priced) }
    let xs = points.map { x($0.x) }
    ZStack(alignment: .topLeading) {
      ZStack(alignment: .topLeading) {
        ForEach(Array(SpendCurve.bands.enumerated()), id: \.element) { at, kind in
          band(xs, from: at == 0 ? nil : tops.map { $0[at - 1] }, to: tops.map { $0[at] })
            .fill(inks[kind])
            .opacity(lit == nil || lit == kind ? 1 : 0.28)
        }
        line(xs, tops.map { $0[SpendCurve.bands.count - 1] })
          .stroke(inks[.output], style: StrokeStyle(lineWidth: 1.5, lineJoin: .round))
      }
      .animation(still ? nil : FieldMotion.plainEase(0.16), value: lit)
      .mask(alignment: .leading) {
        Rectangle().frame(width: drawn || still ? Self.width + 4 : 0).padding(.vertical, -4)
      }
      .animation(still ? nil : FieldMotion.island(0.52), value: drawn)
      Rectangle().fill(ChromePalette.ink.opacity(0.14)).frame(height: 1).offset(y: Self.foot)
      strip
    }
    .frame(width: Self.width, height: Self.height, alignment: .topLeading)
    // what came after the moment fades
    .mask(alignment: .leading) {
      HStack(spacing: 0) {
        Color.black.frame(width: (moment.map(x) ?? Self.width) + 4)
        Color.black.opacity(0.32)
      }
      .padding(-4)
    }
    .overlay(alignment: .topLeading) { if let moment { at(moment) } }
    .onAppear { drawn = true }
  }

  private func x(_ place: Double) -> CGFloat { CGFloat(place / length) * Self.width }
  /// a share of the whole; the line's own width stays in the picture
  private func y(_ share: Double) -> CGFloat { Self.foot - CGFloat(share) * (Self.foot - 4) }

  private func line(_ xs: [CGFloat], _ tops: [Double]) -> Path {
    Path { path in path.addLines(zip(xs, tops).map { CGPoint(x: $0, y: y($1)) }) }
  }

  private func band(_ xs: [CGFloat], from lower: [Double]?, to upper: [Double]) -> Path {
    let floor = lower ?? upper.map { _ in 0 }
    return Path { path in
      path.addLines(
        zip(xs, upper).map { CGPoint(x: $0, y: y($1)) }
          + zip(xs, floor).reversed().map { CGPoint(x: $0, y: y($1)) })
      path.closeSubpath()
    }
  }

  private var strip: some View {
    ZStack(alignment: .topLeading) {
      ChromePalette.ink.opacity(0.1)
      ForEach(Array(curve.lit.enumerated()), id: \.offset) { _, work in
        Capsule()
          .fill(ChromePalette.inkSecondary)
          .frame(width: max(2, x(work.upperBound) - x(work.lowerBound)))
          .offset(x: x(work.lowerBound))
      }
    }
    .frame(width: Self.width, height: 3)
    .clipShape(Capsule())
    .offset(y: Self.height - 3)
  }

  private func at(_ moment: Double) -> some View {
    let x = x(moment)
    let top = curve.tops(SpendCurve.Point(x: moment, sum: curve.at(moment)), priced: priced).last ?? 0
    return ZStack(alignment: .topLeading) {
      ChromePalette.inkSecondary.frame(width: 1, height: Self.height).offset(x: x - 0.5)
      Circle()
        .fill(inks[.output])
        .frame(width: 8, height: 8)
        .background { Circle().fill(ChromePalette.paper).frame(width: 12, height: 12) }
        .offset(x: x - 4, y: y(top) - 4)
    }
  }
}
