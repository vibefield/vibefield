import Foundation

// SF-D1 (2026-12-16; DESIGN.md §2.10) — A STAR'S OWN DISC: the kit's `sparkDisc` (`engine.ts`) transcribed. A framed
// face sits on the smallest circle that holds its star's resting points, with room for its rim light, so the star fills
// its disc whatever its points. The disc is ground, never a mask: `SparkStar.metal` lays the star over it.

/// The disc a framed face sits on, in the star's radii and y up: its centre from the star's, and its radius.
public struct SparkDisc: Equatable, Sendable {
  public let x, y: Double
  public let radius: Double

  /// A free face's box (`engine.ts`'s SPARK_FRAME): 1.26 of the star's radius each way from its centre. A free face's
  /// rows carry it as the desktop's do, unread.
  static let free = SparkDisc(x: 0, y: 0.06, radius: 1.26)

  /// What the disc leaves round the resting points for the rim light.
  static let margin = 0.08
  static let steps = 240

  init(x: Double, y: Double, radius: Double) {
    self.x = x
    self.y = y
    self.radius = radius
  }

  /// `sparkDisc(body)`: the centre walks toward the farthest point by steps that shrink, as the desktop walks it, so the
  /// two settle on one circle (held by the rows golden).
  public init(body: SparkBody) {
    let tips = body.points.map { point -> (x: Double, y: Double, r: Double) in
      let dx = cos(point.angle)
      let dy = sin(point.angle)
      let across = point.bend * point.length * point.length
      return (dx * point.length - dy * across, dy * point.length + dx * across, point.halfWidth * body.tip)
    }
    var x = 0.0
    var y = 0.0
    var step = 0.1
    var radius = 0.0
    for i in 0...Self.steps {
      var far = (dx: 0.0, dy: 0.0, distance: 0.0)
      radius = 0
      for tip in tips {
        let dx = tip.x - x
        let dy = tip.y - y
        let distance = hypot(dx, dy)
        if distance + tip.r > radius {
          radius = distance + tip.r
          far = (dx, dy, distance)
        }
      }
      if i == Self.steps || far.distance == 0 { break }
      x += far.dx / far.distance * step
      y += far.dy / far.distance * step
      step *= 0.95
    }
    self.init(x: x, y: y, radius: radius + Self.margin)
  }
}
