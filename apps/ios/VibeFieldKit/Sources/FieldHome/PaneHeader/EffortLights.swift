import SwiftUI

// PF-24 — THE MOVING SIGNS OF AN AGENT'S TOP LEVELS (DESIGN.md §8 "The effort control"): the rainbow of Claude Code's
// Max and the light that crosses Ultracode; the field of Codex's Ultra with its drifting lights and its one burst, and
// what circles a track that is Persistent. Ornament alone, dealt from fixed numbers, and still under Reduced Motion.

enum EffortLights {
  /// A fraction for light `n`, the same each time.
  static func dealt(_ n: Int, _ salt: Int) -> Double {
    let x = sin(Double(n) * 127.1 + Double(salt) * 311.7) * 43758.5453
    return x - x.rounded(.down)
  }

  /// How far through a loop of `period` seconds a moment is, 0 to 1.
  static func turn(_ date: Date, _ period: Double) -> Double {
    let laps = date.timeIntervalSinceReferenceDate / period
    return laps - laps.rounded(.down)
  }

  static func colors(_ list: [UInt32]) -> [Color] { list.map(GodviewSkin.color) }
}

/// A drawing that moves, thirty frames a second, and stands at its first frame under Reduced Motion.
private struct MovingCanvas: View {
  /// draws the frame at a moment; nil: the still one
  let draw: (inout GraphicsContext, CGSize, Date?) -> Void
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    TimelineView(.animation(minimumInterval: 1 / 30, paused: still)) { frame in
      Canvas { context, size in draw(&context, size, still ? nil : frame.date) }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// Colours laid side by side over `width` points, again and again, running to the right.
struct EffortStripes: View {
  let colors: [UInt32]
  let width: CGFloat
  /// the seconds one width takes; nil: they stand
  let period: Double?

  var body: some View {
    if let period {
      MovingCanvas { context, size, now in
        Self.fill(&context, size, colors, width, from: width * (now.map { EffortLights.turn($0, period) } ?? 0))
      }
    } else {
      Canvas { context, size in Self.fill(&context, size, colors, width, from: 0) }
    }
  }

  static func fill(
    _ context: inout GraphicsContext, _ size: CGSize, _ colors: [UInt32], _ width: CGFloat, from x: CGFloat
  ) {
    context.fill(
      Path(CGRect(origin: .zero, size: size)),
      with: .linearGradient(
        Gradient(colors: EffortLights.colors(colors)), startPoint: CGPoint(x: x, y: 0),
        endPoint: CGPoint(x: x + width, y: 0), options: .repeat))
  }
}

/// A level's name in its own ink.
struct EffortText: View {
  let words: String
  let ink: EffortLook.Ink
  var moves = true

  var body: some View {
    switch ink {
    case .plain: Text(words)
    case .color(let color): Text(words).foregroundStyle(color)
    case .rainbow(let colors):
      Text(words)
        .overlay { EffortStripes(colors: colors, width: 56, period: moves ? 1.9 : nil) }
        .mask { Text(words) }
    }
  }
}

/// Ultracode while it is on: a light crosses the word.
struct UltracodeText: View {
  let words: String
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let colors = scheme == .dark ? HeaderSkin.claudeUltracodeDark : HeaderSkin.claudeUltracodeLight
    Text(words)
      .overlay {
        MovingCanvas { context, size, now in
          let along = 1.3 - 2.6 * (now.map { EffortLights.turn($0, 2.6) } ?? 0.5)
          let all = Path(CGRect(origin: .zero, size: size))
          let from = -1.6 * size.width * along
          context.fill(
            all,
            with: .linearGradient(
              Gradient(stops: [
                .init(color: GodviewSkin.color(colors[0]), location: 0.42),
                .init(color: GodviewSkin.color(colors[1]), location: 0.5),
                .init(color: GodviewSkin.color(colors[2]), location: 0.58),
              ]), startPoint: CGPoint(x: from, y: 0), endPoint: CGPoint(x: from + 2.6 * size.width, y: 0)))
        }
      }
      .mask { Text(words) }
  }
}

/// Codex's Ultra: four lights that move to and fro over a violet ground, and specks that drift through them.
struct EffortField: View {
  private struct Light {
    let color: UInt32
    /// how many times the field's width it is drawn over
    let over: Double
    let middle: UnitPoint
    let across: Double
    let high: Double
    /// where its colour has gone
    let end: Double
    /// it goes from the right to the left first
    let back: Bool
  }

  private static let lights = [
    Light(
      color: HeaderSkin.codexUltraFill[0], over: 1.9, middle: UnitPoint(x: 0.16, y: 0), across: 0.34, high: 1.5,
      end: 0.7, back: false),
    Light(
      color: HeaderSkin.codexUltraFill[1], over: 2.1, middle: UnitPoint(x: 0.4, y: 1), across: 0.3, high: 1.7,
      end: 0.72, back: true),
    Light(
      color: HeaderSkin.codexUltraFill[2], over: 1.8, middle: UnitPoint(x: 0.62, y: 0), across: 0.3, high: 1.5,
      end: 0.7, back: false),
    Light(
      color: HeaderSkin.codexUltraFill[3], over: 2, middle: UnitPoint(x: 0.86, y: 1), across: 0.34, high: 1.7,
      end: 0.72, back: true),
  ]
  private static let ground: [CGFloat] = [0, 0.3, 0.58, 0.78, 1]

  var body: some View {
    MovingCanvas { context, size, now in
      let all = Path(CGRect(origin: .zero, size: size))
      let ground = zip(Self.ground, EffortLights.colors(Array(HeaderSkin.codexUltraFill.dropFirst(4))))
      context.fill(
        all,
        with: .linearGradient(
          Gradient(stops: ground.map { Gradient.Stop(color: $1, location: $0) }), startPoint: .zero,
          endPoint: CGPoint(x: size.width, y: 0)))
      // there and back in fourteen seconds
      let lap = now.map { EffortLights.turn($0, 14) * 2 } ?? 0
      let along = UnitCurve.easeInOut.value(at: lap > 1 ? 2 - lap : lap)
      for light in Self.lights.reversed() {
        let width = light.over * size.width
        let from = (size.width - width) * (light.back ? 1 - along : along)
        let color = GodviewSkin.color(light.color)
        var ellipse = context
        ellipse.clip(to: all)
        ellipse.translateBy(x: from + light.middle.x * width, y: light.middle.y * size.height)
        ellipse.scaleBy(x: light.across * width, y: light.high * size.height)
        ellipse.fill(
          Path(ellipseIn: CGRect(x: -1, y: -1, width: 2, height: 2)),
          with: .radialGradient(
            Gradient(stops: [
              .init(color: color, location: 0), .init(color: color.opacity(0), location: light.end),
            ]), center: .zero, startRadius: 0, endRadius: 1))
      }
      guard let now else { return }
      for n in 0..<14 {
        let period = 3.4 + 3.6 * EffortLights.dealt(n, 6)
        let along = EffortLights.turn(now.addingTimeInterval(6 * EffortLights.dealt(n, 7)), period)
        let wide = 1 + 1.6 * EffortLights.dealt(n, 5)
        let x = size.width * EffortLights.dealt(n, 1) + 26 * along
        let y = size.height * (0.12 + 0.76 * EffortLights.dealt(n, 2)) + 3 - 8 * along
        let shown = along < 0.3 ? 3 * along : 0.9 * (1 - along) / 0.7
        context.fill(
          Path(ellipseIn: CGRect(x: x, y: y, width: wide, height: wide)), with: .color(.white.opacity(shown)))
      }
    }
  }
}

/// The burst as Ultra is reached, once: it plays as it appears.
struct EffortBurst: View {
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var out = false

  var body: some View {
    let color = HeaderSkin(scheme: scheme)[.codexUltra].mix(with: .white, by: 0.4)
    ZStack {
      ForEach(0..<16, id: \.self) { n in
        Circle()
          .fill(color)
          .frame(width: 4, height: 4)
          .scaleEffect(out ? 0.3 : 1.4)
          .offset(x: out ? 20 + 20 * EffortLights.dealt(n, 9) : 10)
          .rotationEffect(.degrees(Double(n) * 22.5 + 14 * EffortLights.dealt(n, 8)))
      }
    }
    .opacity(still || out ? 0 : 1)
    .onAppear {
      withAnimation(.timingCurve(0.16, 1, 0.3, 1, duration: 0.76).delay(0.14)) { out = true }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// Codex's Persistent: a violet row that light circles, nearer and brighter as it passes in front.
struct EffortOrbit: View {
  var body: some View {
    MovingCanvas { context, size, now in
      let violet = EffortLights.colors(HeaderSkin.codexPersistentFill)
      context.fill(
        Path(CGRect(origin: .zero, size: size)),
        with: .linearGradient(
          Gradient(stops: [
            .init(color: violet[0], location: 0.2), .init(color: violet[1], location: 0.43),
            .init(color: violet[0], location: 0.65), .init(color: violet[0], location: 0.84),
            .init(color: violet[1], location: 1),
          ]), startPoint: .zero, endPoint: CGPoint(x: size.width, y: 0)))
      for n in 0..<42 {
        let lap = 5 + 4 * EffortLights.dealt(n, 3)
        let round = (now.map { EffortLights.turn($0, lap) } ?? 0) + EffortLights.dealt(n, 14)
        let angle = 2 * Double.pi * round
        let radius = size.width * (0.34 + 0.12 * EffortLights.dealt(n, 12))
        // the ring leans 4.5 degrees toward the eye, which is 600 points away
        let near = 600 / (600 - radius * cos(angle) * cos(Double.pi / 40))
        let x = size.width / 2 + near * radius * sin(angle)
        let y = size.height / 2 + near * radius * cos(angle) * sin(Double.pi / 40)
        let wide = near * (1.2 + 0.8 * EffortLights.dealt(n, 4))
        let half = abs(1 - 2 * (round - round.rounded(.down)))
        context.fill(
          Path(ellipseIn: CGRect(x: x - wide / 2, y: y - wide / 2, width: wide, height: wide)),
          with: .color(.white.opacity(0.45 + 0.55 * half)))
      }
    }
  }
}
