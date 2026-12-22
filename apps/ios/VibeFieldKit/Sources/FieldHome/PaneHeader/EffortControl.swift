import FieldDesign
import FieldProduct
import SwiftUI

// PF-24 — THE EFFORT CONTROL (DESIGN.md §8): one slider for every agent, wearing that agent's own signs. It draws the
// levels a model lists, in the model's order, and asks; what stands is its owner's to say. It asks where a drag is let
// go, so a thumb pulled across the track is one ask and not one for each stop.

/// Where a track's stops stand, kept pure.
enum EffortTrack {
  static let height: CGFloat = 24
  /// from the track's ends to the middle of its first and last stop
  static let end: CGFloat = 12

  static func x(_ stop: Int, of count: Int, width: CGFloat) -> CGFloat {
    end + (width - 2 * end) * CGFloat(stop) / CGFloat(max(1, count - 1))
  }

  /// The stop nearest `x`.
  static func stop(at x: CGFloat, of count: Int, width: CGFloat) -> Int {
    let along = (x - end) / max(1, width - 2 * end) * CGFloat(count - 1)
    return max(0, min(count - 1, Int(along.rounded())))
  }
}

struct EffortControl: View {
  /// A setting the agent keeps beside the level.
  struct Setting {
    let word: String
    let line: String
    /// nil: the run does not say, and the switch stands between the two
    let on: Bool?
    /// asked for, and not yet said by the agent
    let asked: Bool
    let onChange: (Bool) -> Void
  }

  /// the catalog's id of the agent whose signs it wears
  let agent: String
  /// the effort of one model, as `agent.models` lists it
  let control: AgentModelControl
  /// the level it stands at; nil while the agent hasn't said one
  let level: String?
  /// asked for, and not yet said by the agent
  let asked: Bool
  let setting: Setting?
  let width: CGFloat
  let onLevel: (String) -> Void

  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still
  /// the stop under the finger
  @GestureState private var dragged: String?
  @State private var holding = false
  @State private var bursts = 0
  /// where a held level goes back to when it is turned off
  @State private var before: String?

  /// how long the held level is held
  private static let hold = 0.9

  private var look: EffortLook { .of(agent) }
  private var skin: HeaderSkin { HeaderSkin(scheme: scheme) }
  private var held: AgentModelControlValue? { control.values.first { $0.id == look.held } }
  private var stops: [AgentModelControlValue] { control.values.filter { $0.id != look.held } }
  private var stands: String? { dragged ?? level }
  private var isHeld: Bool { held != nil && stands == held?.id }
  private var at: Int? { isHeld ? stops.count - 1 : stops.firstIndex { $0.id == stands } }
  private var shown: AgentModelControlValue? { holding ? held : control.values.first { $0.id == stands } }
  private var name: String {
    shown.map { look.name($0.id, label: $0.label) } ?? stands.map { look.name($0) } ?? "Its own"
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      words
      if !look.ends.isEmpty {
        HStack {
          ForEach(look.ends, id: \.self) { end in
            if end != look.ends.first { Spacer() }
            Text(end)
          }
        }
        .font(ChromeType.sans(11.5, .medium))
        .foregroundStyle(ChromePalette.inkSecondary)
        .frame(height: 14)
        .padding(.bottom, 7)
        .accessibilityHidden(true)
      }
      ZStack(alignment: .trailing) {
        track.frame(maxWidth: .infinity, alignment: .leading)
        if let held {
          // light circles the whole row while the held level is on, and the track rests under it
          if isHeld {
            EffortOrbit()
              .clipShape(RoundedRectangle(cornerRadius: 14))
              .transition(.opacity)
          }
          holdButton(held)
        }
      }
      .frame(height: 28)
      .animation(still ? nil : FieldMotion.plainEase(0.26), value: isHeld)
      names
      if let setting { settingRow(setting) }
    }
    .frame(width: width, alignment: .leading)
    .onChange(of: level, initial: true) { _, level in
      if level != held?.id { before = level }
    }
  }

  private func ask(_ next: String?) {
    guard let next, next != level else { return }
    if next == look.bursts { bursts += 1 }
    onLevel(next)
  }

  // MARK: - The level in words

  private var words: some View {
    let line = holding ? "Keep holding to enable" : shown.map(look.line) ?? ""
    // an agent that describes none of its levels gives the line no room
    let lined = held != nil || control.values.contains { !look.line($0).isEmpty }
    return VStack(alignment: .leading, spacing: 1) {
      ZStack(alignment: .leading) {
        EffortText(words: name, ink: shown.map { look.ink($0.id, skin) } ?? .plain)
          .font(asked ? ChromeType.sans(20, .semibold).italic() : ChromeType.sans(20, .semibold))
          .tracking(ChromeType.tracking(-0.01, of: 20))
          .id(name)
          .transition(.asymmetric(insertion: .offset(y: 10).combined(with: .opacity), removal: .identity))
      }
      .animation(still ? nil : FieldMotion.island(0.2), value: name)
      .frame(height: 26)
      .clipped()
      if lined {
        Text(line)
          .font(ChromeType.sans(12))
          .foregroundStyle(ChromePalette.inkTertiary)
          .frame(height: 16)
      }
    }
    .lineLimit(1)
    .foregroundStyle(ChromePalette.ink)
    .padding(.bottom, 12)
    .accessibilityHidden(true)
  }

  // MARK: - The track

  private var trackWidth: CGFloat { held == nil ? width : width - 36 }

  private func x(_ stop: Int) -> CGFloat { EffortTrack.x(stop, of: stops.count, width: trackWidth) }

  private var track: some View {
    let onLine = look.signs == .antigravity
    return ZStack(alignment: .leading) {
      if onLine {
        Rectangle()
          .fill(ChromePalette.ink.opacity(0.22))
          .frame(width: trackWidth - 2 * EffortTrack.end, height: 2)
          .offset(x: EffortTrack.end)
      } else {
        Capsule()
          .fill(ChromePalette.ink.opacity(0.1))
          .overlay(Capsule().strokeBorder(ChromePalette.ink.opacity(0.14), lineWidth: 0.5))
          // said here too: a stack stretches a shape to its tallest, which is the thumb
          .frame(height: EffortTrack.height)
      }
      if let at, let stands {
        if onLine {
          ChromePalette.ink
            .frame(width: x(at) - EffortTrack.end, height: 2)
            .offset(x: EffortTrack.end)
        } else {
          fill(stands)
            .frame(width: x(at) + EffortTrack.end, height: EffortTrack.height)
            .clipShape(Capsule())
        }
      }
      ForEach(stops.indices, id: \.self) { index in
        stop(reached: index <= at ?? -1)
          .frame(width: 10, height: 10)
          .offset(x: x(index) - 5)
      }
      if let at {
        thumb
          .overlay {
            if bursts > 0, stands == look.bursts { EffortBurst().id(bursts) }
          }
          .scaleEffect(dragged == nil ? 1 : 1.14)
          .offset(x: x(at) - 14)
          .opacity(isHeld ? 0 : 1)
      }
    }
    .frame(width: trackWidth, height: EffortTrack.height, alignment: .leading)
    .animation(still ? nil : FieldMotion.island(dragged == nil ? 0.34 : 0.12), value: at)
    .animation(still ? nil : FieldMotion.plainEase(0.16), value: dragged == nil)
    .contentShape(Rectangle().inset(by: -10))
    .gesture(
      DragGesture(minimumDistance: 0)
        .updating($dragged) { drag, dragged, _ in dragged = under(drag) }
        .onEnded { ask(under($0)) },
      isEnabled: !isHeld
    )
    .accessibilityElement()
    .accessibilityLabel(control.label)
    .accessibilityValue(name)
    .accessibilityAdjustableAction { direction in
      guard !isHeld else { return }
      let next = (at ?? 0) + (direction == .increment ? 1 : -1)
      if stops.indices.contains(next) { ask(stops[next].id) }
    }
  }

  private func under(_ drag: DragGesture.Value) -> String? {
    stops.isEmpty ? nil : stops[EffortTrack.stop(at: drag.location.x, of: stops.count, width: trackWidth)].id
  }

  @ViewBuilder
  private func fill(_ stands: String) -> some View {
    switch look.fill(stands, skin) {
    case .ink: ChromePalette.ink
    case .color(let color): color
    case .rainbow: EffortStripes(colors: HeaderSkin.claudeMaxFill, width: 308, period: 5)
    case .amber:
      let colors = EffortLights.colors(HeaderSkin.codexMaxFill)
      LinearGradient(
        stops: [
          .init(color: colors[0], location: 0), .init(color: colors[1], location: 0.55),
          .init(color: colors[2], location: 1),
        ], startPoint: .leading, endPoint: .trailing)
    case .field: EffortField()
    }
  }

  @ViewBuilder
  private func stop(reached: Bool) -> some View {
    switch look.signs {
    case .antigravity:
      if reached {
        Circle().fill(ChromePalette.ink)
      } else {
        Circle()
          .fill(ChromePalette.paper)
          .overlay(Circle().strokeBorder(ChromePalette.ink.opacity(0.34), lineWidth: 2))
      }
    case .claude, .codex:
      Circle().fill(reached ? .white.opacity(0.52) : ChromePalette.ink.opacity(0.38)).frame(width: 4, height: 4)
    case nil:
      Circle()
        .fill(reached ? ChromePalette.paper.opacity(0.6) : ChromePalette.ink.opacity(0.38))
        .frame(width: 4, height: 4)
    }
  }

  @ViewBuilder
  private var thumb: some View {
    switch look.signs {
    case .antigravity:
      Circle()
        .fill(ChromePalette.paper)
        .frame(width: 28, height: 28)
        .overlay(Circle().inset(by: 4).strokeBorder(ChromePalette.ink, lineWidth: 5))
    case .claude, .codex:
      Circle()
        .fill(.white)
        .overlay(Circle().strokeBorder(.black.opacity(0.14), lineWidth: 0.5))
        .frame(width: 28, height: 28)
        .shadow(color: .black.opacity(0.14), radius: 1, y: 1)
        .shadow(color: .black.opacity(0.16), radius: 6, y: 4)
    case nil:
      Circle()
        .fill(ChromePalette.paper)
        .overlay(Circle().strokeBorder(ChromePalette.ink, lineWidth: 2.5))
        .frame(width: 28, height: 28)
        .shadow(color: .black.opacity(0.16), radius: 6, y: 4)
    }
  }

  /// Each stop's name under it, the first and the last against the track's ends.
  private var names: some View {
    ZStack(alignment: .topLeading) {
      ForEach(Array(stops.enumerated()), id: \.element.id) { index, stop in
        let place = Button {
          ask(stop.id)
        } label: {
          EffortText(words: look.name(stop.id, label: stop.label), ink: stop.id == stands ? ink(stop.id) : .plain)
            .font(ChromeType.sans(10.5, .medium))
            .foregroundStyle(stop.id == stands ? ChromePalette.ink : ChromePalette.inkTertiary)
            .fixedSize()
            // the finger's room, down to what follows
            .frame(height: 33)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        if index == 0 {
          place
        } else if index == stops.count - 1 {
          place.frame(maxWidth: .infinity, alignment: .trailing)
        } else {
          place.position(x: x(index), y: 16.5)
        }
      }
    }
    .frame(width: trackWidth, height: 33)
    .padding(.bottom, -9)
    .opacity(isHeld ? 0.45 : 1)
    .allowsHitTesting(!isHeld)
    .accessibilityHidden(true)
  }

  private func ink(_ level: String) -> EffortLook.Ink { look.ink(level, skin) }

  // MARK: - The held level

  private func holdButton(_ held: AgentModelControlValue) -> some View {
    let own = look.name(held.id, label: held.label)
    let violet = isHeld ? HeaderSkin(scheme: .light)[.codexPersistent] : skin[.codexPersistent]
    return Image(systemName: "infinity")
      .font(.system(size: 13, weight: .semibold))
      .foregroundStyle(isHeld || holding ? violet : ChromePalette.inkSecondary)
      .frame(width: 28, height: 28)
      .background {
        Circle()
          .fill(isHeld ? Color.white : ChromePalette.ink.opacity(0.1))
          .overlay(Circle().strokeBorder(ChromePalette.ink.opacity(isHeld ? 0 : 0.14), lineWidth: 0.5))
          .shadow(color: .black.opacity(isHeld ? 0.3 : 0), radius: 1.5, y: 1)
      }
      .overlay {
        Circle()
          .trim(from: 0, to: holding ? 1 : 0)
          .stroke(violet, lineWidth: 3)
          .rotationEffect(.degrees(-90))
          .frame(width: 33, height: 33)
          .animation(still || !holding ? nil : .linear(duration: Self.hold), value: holding)
      }
      .scaleEffect(holding && !still ? 1.06 : 1)
      .animation(still ? nil : FieldMotion.plainEase(0.16), value: holding)
      .contentShape(Circle().inset(by: -8))
      .onTapGesture { if isHeld { letGo() } }
      .onLongPressGesture(minimumDuration: Self.hold, maximumDistance: 40) {
        if !isHeld { ask(held.id) }
      } onPressingChanged: { pressing in
        holding = pressing && !isHeld
      }
      .accessibilityElement()
      .accessibilityAddTraits(.isButton)
      .accessibilityLabel(isHeld ? "\(own) is on: press to turn it off" : "\(own): press and hold to turn on")
      .accessibilityAction { if isHeld { letGo() } else { ask(held.id) } }
  }

  /// The held level is turned off: back to the level before it.
  private func letGo() { ask(before ?? control.defaultValue ?? stops.first?.id) }

  // MARK: - The setting beside it

  private func settingRow(_ setting: Setting) -> some View {
    Button {
      setting.onChange(setting.on != true)
    } label: {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 0) {
          Group {
            if setting.on == true { UltracodeText(words: setting.word) } else { Text(setting.word) }
          }
          .font(ChromeType.sans(13, .semibold))
          .italic(setting.asked)
          .foregroundStyle(ChromePalette.ink)
          .frame(height: 18)
          Text(setting.line)
            .font(ChromeType.sans(11.5))
            .foregroundStyle(ChromePalette.inkTertiary)
            .frame(height: 15)
        }
        Spacer(minLength: 0)
        toggle(setting.on)
      }
      .padding(.top, 12)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .overlay(alignment: .top) { Rectangle().fill(ChromePalette.ink.opacity(0.1)).frame(height: 1) }
    .padding(.top, 14)
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isToggle)
    .accessibilityLabel(setting.word)
    .accessibilityHint(setting.line)
    .accessibilityValue(setting.on.map { $0 ? "On" : "Off" } ?? "Not known")
  }

  private func toggle(_ on: Bool?) -> some View {
    Capsule()
      .fill(on == true ? skin[.claudeUltracodeFill] : ChromePalette.ink.opacity(0.16))
      .frame(width: 38, height: 22)
      .overlay(alignment: .leading) {
        Circle()
          .fill(.white)
          .frame(width: 18, height: 18)
          .shadow(color: .black.opacity(0.2), radius: 1, y: 1)
          .offset(x: on.map { $0 ? 18 : 2 } ?? 10)
      }
      .animation(still ? nil : FieldMotion.island(0.22), value: on)
  }
}
