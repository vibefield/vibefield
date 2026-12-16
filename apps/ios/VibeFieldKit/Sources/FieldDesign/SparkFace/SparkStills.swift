import CoreGraphics
import Foundation

// IOS-12e (PC-D6 A; DESIGN.md §2.10, amended 2026-11-06) — A STILL: a face that is not moving, drawn once offscreen by
// `SparkStar.metal` and kept as a picture, as the kit's `stills.ts` keeps one. It is the face built and placed at the
// centre of its box and written once, never stepped (`render(t, { frozen: true })`), so its pose is its status's at
// rest and its phases are its seed's. A framed still stands still (SF-D1, 2026-12-16; the kit's `sparkStillPose`): no
// motion, at the moment its waving arm is up and straight, so it stands whole on its disc.

public enum SparkStills {
  /// A face's picture is half again its box, so a free face's props (thought dots, Zzz, hearts) are whole, and a framed
  /// one's ring, badge and hat (`stills.ts`'s FREE_FACE_ROOM; framed since SF-D1).
  public static let freeFaceRoom = 1.5

  /// The box a face's picture fills: half again its size.
  public static func box(size: Double) -> Double { size * freeFaceRoom }

  /// The moment a still is drawn at, the shader's clock in seconds: free, 0; framed, when its waving arm is straight
  /// (it swings by sin 9t and bends by cos 9t).
  public static func time(framed: Bool) -> Double { framed ? Double.pi / 18 : 0 }

  /// A still's rows: the face built, placed at the centre of its box, written once.
  public static func rows(
    seed: UInt32, status: String, size: Double, framed: Bool, cut: SIMD3<Double>?, reducedMotion: Bool = false
  ) -> [Float] {
    var buddy = SparkBuddy(seed: seed, status: status, framed: framed, cut: cut, random: Mulberry32(seed: seed))
    if framed { buddy.motionScale = 0 }
    let box = Self.box(size: size)
    buddy.place(centreX: box / 2, centreY: box / 2, size: size, framed: framed)
    var rows = [Float](repeating: 0, count: SparkBuddy.floats)
    buddy.write(into: &rows, at: 0, reducedMotion: reducedMotion)
    return rows
  }

  /// One face's rows drawn by `SparkStar.metal` offscreen on the system's GPU at `time`: `round(box × scale)` pixels
  /// square.
  public static func picture(rows: [Float], box: Double, scale: Double, time: Double) throws -> CGImage {
    try SparkStarRenderer.system.get().picture(rows: rows, box: box, scale: scale, time: time)
  }
}

/// The stills the app has drawn, the last 256, kept by everything that changes one: its seed, status, size, frame,
/// ground (which carries the theme), scale and motion.
@MainActor
public final class SparkStillCache {
  public static let shared = SparkStillCache()

  struct Key: Hashable {
    let seed: UInt32
    let status: String
    let size: Double
    let framed: Bool
    let ground: SIMD3<Int>
    let scale: Double
    let reducedMotion: Bool
  }

  static let keep = 256
  private var pictures: [Key: CGImage] = [:]
  private var order: [Key] = []

  /// The face's picture, drawn once; nil where Metal cannot draw it (the face is then the flat star).
  public func picture(
    seed: UInt32, status: String, size: Double, framed: Bool, cut: SIMD3<Double>, scale: Double, reducedMotion: Bool
  ) -> CGImage? {
    let ground = SIMD3<Int>(Int((cut.x * 255).rounded()), Int((cut.y * 255).rounded()), Int((cut.z * 255).rounded()))
    let key = Key(
      seed: seed, status: status, size: size, framed: framed, ground: ground, scale: scale, reducedMotion: reducedMotion)
    if let kept = pictures[key] {
      order.removeAll { $0 == key }
      order.append(key)
      return kept
    }
    let rows = SparkStills.rows(
      seed: seed, status: status, size: size, framed: framed, cut: cut, reducedMotion: reducedMotion)
    guard
      let picture = try? SparkStills.picture(
        rows: rows, box: SparkStills.box(size: size), scale: scale, time: SparkStills.time(framed: framed))
    else { return nil }
    pictures[key] = picture
    order.append(key)
    if order.count > Self.keep { pictures[order.removeFirst()] = nil }
    return picture
  }
}
