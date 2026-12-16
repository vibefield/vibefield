import FieldDesign
import FieldProduct
import SwiftUI
import UIKit

// A4 (2026-12-03; AW-D1 (a), AW-D3 (a), AW-D5 (a), AW-D6 (a), AW-D7 (a), AW-D8 (a)) — the open app's frame on the
// iPhone, refined from the built row (MA-5b): ✕ · the capsule · ⋯. The capsule's name is a button that opens the app's
// card, with Share at its head; the star stands right after the name and is Keep renamed (it calls the keep door);
// ⋯ holds the verbs; the top and bottom bands take the page's own colours, the ink following for contrast; scrolling
// down folds the row to a pill. The numbers are The App Window's (v0.2–v0.5). Nothing of it has been seen on a device.

/// The frame's measures beyond the built row's (`AppsGlassRow`).
enum AppsFrameChrome {
  /// The star's button at the capsule's end, its star, and the capsule's padding after it.
  static let star: CGFloat = 36
  static let starGlyph: CGFloat = 20
  static let starTrail: CGFloat = 7
  /// The name's button starts 12 in.
  static let nameLead: CGFloat = 12
  /// The star's pop: from 72% through 120% to whole, over 380ms; none under Reduce Motion.
  static let popFrom: CGFloat = 0.72
  static let popOver: CGFloat = 1.2
  static let pop: Double = 0.38
  /// The folded pill: 30 tall, padded 14, its name 13/600, 21 from the foot; the page then ends 59 above the foot.
  static let pillHeight: CGFloat = 30
  static let pillPad: CGFloat = 14
  static let pillName: CGFloat = 13
  static let foldedFoot: CGFloat = 59
  /// The card: padded 12 21 22, its head's icon 44, its name 17/600 over a line at 13; 18 to its body, 10 apart.
  static let cardTop: CGFloat = 12
  static let cardSide: CGFloat = 21
  static let cardFoot: CGFloat = 22
  static let cardIcon: CGFloat = 44
  static let cardName: CGFloat = 17
  static let cardLine: CGFloat = 13
  static let cardBodyTop: CGFloat = 18
  static let cardGap: CGFloat = 10
  /// The card's big button: 50 tall, round; its smaller ones 44.
  static let cardGo: CGFloat = 50
  static let cardButton: CGFloat = 44
  /// The QR code: 196 square on white, padded 12, corners 22.
  static let qr: CGFloat = 196
  static let qrPad: CGFloat = 12
  static let qrRadius: CGFloat = 22
}

/// Where the row stands as the page scrolls (The App Window's rule): back at the top (under 10); folded when a scroll
/// down of more than 3 passes 40; back on a scroll up of more than 6.
struct AppsRowFold: Equatable {
  private(set) var folded = false
  private(set) var last: CGFloat = 0

  mutating func scrolled(to y: CGFloat) {
    if y < 10 {
      folded = false
    } else if y - last > 3, y > 40 {
      folded = true
    } else if last - y > 6 {
      folded = false
    }
    last = y
  }

  /// A tap on the pill brings the row back.
  mutating func unfold() {
    folded = false
  }
}

/// AW-D3 (a): the page's own colours at its two edges, as its web view reports them: its theme colour (or, without
/// one, its background) at the top, its background at the foot.
struct AppsPageColors: Equatable {
  var top: UIColor?
  var bottom: UIColor?

  /// The band at the status bar, and the band behind the row.
  var topBand: UIColor? { top ?? bottom }
  var bottomBand: UIColor? { bottom ?? top }
}

/// The ink that reads on a band (AW-D3 (a): the ink follows for contrast): light ink on a dark band, dark on a light.
enum AppsBandInk {
  /// WCAG's relative luminance of an sRGB colour.
  static func luminance(_ color: UIColor) -> Double {
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0
    guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else { return 1 }
    func linear(_ channel: CGFloat) -> Double {
      let value = Double(min(max(channel, 0), 1))
      return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
  }

  /// The scheme whose ink reads best on `band`: white ink (the dark scheme) when white contrasts more than black.
  static func scheme(on band: UIColor) -> ColorScheme {
    let light = luminance(band)
    let againstWhite = 1.05 / (light + 0.05)
    let againstBlack = (light + 0.05) / 0.05
    return againstWhite > againstBlack ? .dark : .light
  }
}

/// ⋯'s verbs (The App Window, AW-D7 (a): Keep left ⋯ for the star): Reload while a page stands · Versions · Open on
/// ‹desktop› · Open in ‹host› with a hosted link · About this app. Versions and Open on ‹desktop› stand only once
/// their doors answer the phone (nothing inert lands, MA-6's gate).
enum AppsFrameVerb: Equatable, Hashable {
  case reload
  case versions
  case openOn(String)
  case openIn(String)
  case about

  var word: String {
    switch self {
    case .reload: "Reload"
    case .versions: "Versions"
    case .openOn(let desktop): "Open on \(desktop)"
    case .openIn(let host): "Open in \(host)"
    case .about: "About this app"
    }
  }

  static func of(page: Bool, versions: Bool, openOn: String?, hosted: String?) -> [AppsFrameVerb] {
    var verbs: [AppsFrameVerb] = []
    if page { verbs.append(.reload) }
    if versions { verbs.append(.versions) }
    if let openOn { verbs.append(.openOn(openOn)) }
    if let hosted { verbs.append(.openIn(hosted)) }
    verbs.append(.about)
    return verbs
  }
}

/// The two doors ⋯ will hold, each a port that answers nothing yet: Versions of a page (a made app's presentations)
/// and Open on ‹desktop› (the Mac's own window, IN-2). Until one answers, its verb is not in ⋯. AP-4 (2026-12-04): a
/// published app's Versions is PB-1's `artifact.versions`, which answers a phone, so the frame offers it from its own
/// port (`AppsAppScreen.makeVersions`, `AppsVersionsModel`).
struct AppsFrameDoors {
  var versions: Bool = false
  var openOn: Bool = false

  static let notYet = AppsFrameDoors()
}

/// The star (AW-D6 (a), AW-D8 (a)): an outline in the band's quiet ink, filled in its own ink once on, popping as it
/// turns on. Its words are VoiceOver's.
struct AppsStarButton: View {
  let on: Bool
  let action: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var pops = 0

  var body: some View {
    let reduced = reduceMotion
    Button {
      if !on { pops += 1 }
      action()
    } label: {
      Group {
        if on {
          AppsStarFilled(size: AppsFrameChrome.starGlyph)
            .foregroundStyle(ChromePalette.ink)
        } else {
          AppsMarkStroke(name: .star, size: AppsFrameChrome.starGlyph, weight: 2)
            .foregroundStyle(ChromePalette.inkTertiary)
        }
      }
      .keyframeAnimator(initialValue: CGFloat(1), trigger: pops) { content, scale in
        content.scaleEffect(reduced ? 1 : scale)
      } keyframes: { _ in
        KeyframeTrack {
          LinearKeyframe(AppsFrameChrome.popFrom, duration: 0)
          CubicKeyframe(AppsFrameChrome.popOver, duration: AppsFrameChrome.pop * 0.55)
          CubicKeyframe(1, duration: AppsFrameChrome.pop * 0.45)
        }
      }
      .frame(width: AppsFrameChrome.star, height: AppsFrameChrome.star)
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(AppsFavoriteWords.star(on: on))
  }
}

/// The QR code drawn module by module, black on white, crisp at any size.
struct AppsQRView: View {
  let text: String

  var body: some View {
    let modules = AppsQR.matrix(text) ?? []
    Canvas { context, size in
      let count = modules.count
      guard count > 0 else { return }
      let cell = min(size.width, size.height) / CGFloat(count)
      var path = Path()
      for (row, line) in modules.enumerated() {
        for (column, dark) in line.enumerated() where dark {
          path.addRect(CGRect(x: CGFloat(column) * cell, y: CGFloat(row) * cell, width: cell, height: cell))
        }
      }
      context.fill(path, with: .color(.black))
    }
    .aspectRatio(1, contentMode: .fit)
    .accessibilityElement()
    .accessibilityLabel("QR code for \(text)")
  }
}

/// The app's card (AW-D1 (a)): its icon and name, who made it and where, Share at its head, and its project and day at
/// its foot. Share's state, start and stop are the Mac's (PB-D8 (a)): the card asks, and draws what comes back.
struct AppsAppCard: View {
  let thing: AppsThing
  let agent: String?
  let desktop: String
  let foot: String
  let share: AppsShareModel

  @Environment(\.openURL) private var openURL
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      head
      VStack(alignment: .center, spacing: AppsFrameChrome.cardGap) {
        section(share.card)
      }
      .frame(maxWidth: .infinity)
      .padding(.top, AppsFrameChrome.cardBodyTop)
      Text(foot)
        .font(ChromeType.sans(AppsFrameChrome.cardLine))
        .foregroundStyle(ChromePalette.inkTertiary)
        .frame(maxWidth: .infinity)
        .padding(.top, 16)
      Spacer(minLength: 0)
    }
    .padding(.top, AppsFrameChrome.cardTop)
    .padding(.horizontal, AppsFrameChrome.cardSide)
    .padding(.bottom, AppsFrameChrome.cardFoot)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(ChromePalette.paper.ignoresSafeArea())
    .task { await share.read() }
  }

  private var head: some View {
    HStack(spacing: 12) {
      AppsThingPicture(thing: thing, place: .sheet)
        .overlay(alignment: .bottomTrailing) {
          if share.card.isPublic {
            AppsGlobeSticker(side: AppsCardChrome.globe(icon: AppsFrameChrome.cardIcon))
              .offset(
                x: AppsCardChrome.globeOut(icon: AppsFrameChrome.cardIcon),
                y: AppsCardChrome.globeOut(icon: AppsFrameChrome.cardIcon))
          }
        }
      VStack(alignment: .leading, spacing: 0) {
        Text(thing.title)
          .font(ChromeType.sans(AppsFrameChrome.cardName, .semibold))
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(1)
        Text(AppsShareWords.madeBy(agent, desktop: desktop))
          .font(ChromeType.sans(AppsFrameChrome.cardLine))
          .foregroundStyle(ChromePalette.inkTertiary)
          .lineLimit(1)
      }
      Spacer(minLength: 0)
    }
  }

  @ViewBuilder
  private func section(_ card: AppsShareCard) -> some View {
    switch card {
    case .reading:
      waiting(AppsShareWords.reading, cancels: false)
    case .notYet:
      need(AppsShareWords.notYetTitle, AppsShareWords.update(desktop))
    case .unreachable:
      need(AppOpen.cantReach(desktop).title, AppOpen.cantReach(desktop).detail)
    case .asking(let view):
      if let view, view.state == .on {
        shared(view, busy: true)
      } else {
        waiting(AppsShareWords.asking(desktop), cancels: false)
      }
    case .shown(let view):
      shown(view)
    }
  }

  @ViewBuilder
  private func shown(_ view: AppsShareView) -> some View {
    switch view.state {
    case .off:
      shareButton
      line(AppsShareWords.whatItDoes)
    case .stopped:
      need(AppsShareWords.stoppedTitle, AppsShareWords.stoppedLine)
      shareButton
      line(AppsShareWords.whatItDoes)
    case .opening:
      waiting(AppsShareWords.waiting, cancels: true)
    case .needsApproval:
      need(AppsShareWords.onceFor(desktop), view.text ?? AppsShareWords.funnelLine)
      step(AppsShareWords.turnOn, view.enableUrl)
      line(AppsShareWords.carriesOn)
    case .needsHttps:
      need(AppsShareWords.onceFor(desktop), view.text ?? AppsShareWords.httpsLine)
      step(AppsShareWords.turnOnHttps, view.enableUrl)
      line(AppsShareWords.carriesOn)
    case .on:
      shared(view, busy: false)
    case .asleep:
      if view.link != nil {
        shared(view, busy: false, asleep: true)
      } else {
        need(AppsShareWords.cantReach(desktop), nil)
      }
    case .unavailable:
      switch view.reason {
      case .inactiveLink:
        need(AppsShareWords.inactiveTitle, AppsShareWords.inactiveLine)
        go(AppsShareWords.shareAgain) { await share.share() }
      case .stopPending:
        need(AppsShareWords.stopPendingTitle, AppsShareWords.stopPendingLine)
        go(AppsShareWords.retryStop) { await share.stop() }
      case nil:
        need(AppsShareWords.cannotBeMade(desktop), view.text)
      }
    }
  }

  /// AW-D5 (a): the QR code first, its link under it with Copy, then Send… and Stop sharing.
  @ViewBuilder
  private func shared(_ view: AppsShareView, busy: Bool, asleep: Bool = false) -> some View {
    if let text = view.code ?? view.link {
      AppsQRView(text: text)
        .padding(AppsFrameChrome.qrPad)
        .frame(width: AppsFrameChrome.qr, height: AppsFrameChrome.qr)
        .background(
          RoundedRectangle(cornerRadius: AppsFrameChrome.qrRadius, style: .continuous).fill(Color.white)
        )
        .overlay {
          RoundedRectangle(cornerRadius: AppsFrameChrome.qrRadius, style: .continuous)
            .strokeBorder(Color.black.opacity(0.12), lineWidth: 0.5)
        }
    }
    if let link = view.link {
      HStack(spacing: 8) {
        Text(link)
          .font(.system(size: 13, design: .monospaced))
          .foregroundStyle(ChromePalette.inkSecondary)
          .lineLimit(1)
          .truncationMode(.middle)
        Spacer(minLength: 0)
        Button(copied ? AppsShareWords.copied : AppsShareWords.copy) {
          UIPasteboard.general.string = link
          copied = true
        }
        .font(ChromeType.sans(13, .semibold))
        .foregroundStyle(ChromePalette.ink)
        .padding(.horizontal, 14)
        .frame(height: 32)
        .background(Capsule().fill(ChromePalette.paper))
        .buttonStyle(.plain)
      }
      .padding(.leading, 16)
      .padding(.trailing, 6)
      .frame(height: AppsFrameChrome.cardButton)
      .background(Capsule().fill(ChromePalette.fill))
      HStack(spacing: AppsFrameChrome.cardGap) {
        if let url = URL(string: link) {
          ShareLink(item: url) {
            Label(AppsShareWords.send, systemImage: "square.and.arrow.up")
              .frame(maxWidth: .infinity, minHeight: AppsFrameChrome.cardButton)
              .background(Capsule().fill(ChromePalette.fill))
          }
          .font(ChromeType.sans(15, .semibold))
          .foregroundStyle(ChromePalette.ink)
        }
        Button {
          Task { await share.stop() }
        } label: {
          Text(AppsShareWords.stop)
            .frame(maxWidth: .infinity, minHeight: AppsFrameChrome.cardButton)
            .background(Capsule().fill(ChromePalette.fill))
        }
        .font(ChromeType.sans(15, .semibold))
        .foregroundStyle(ChromePalette.ink)
        .buttonStyle(.plain)
        .disabled(busy)
      }
    }
    line(asleep ? AppsShareWords.opensWhenAwake(desktop) : AppsShareWords.opensWhileAwake(desktop))
  }

  private var shareButton: some View {
    Button {
      Task { await share.share() }
    } label: {
      Label(AppsShareWords.share, systemImage: "square.and.arrow.up")
        .font(ChromeType.sans(17, .semibold))
        .foregroundStyle(ChromePalette.paper)
        .frame(maxWidth: .infinity, minHeight: AppsFrameChrome.cardGo)
        .background(Capsule().fill(ChromePalette.ink))
    }
    .buttonStyle(.plain)
  }

  /// The card's one solid button, for an act said in words alone.
  private func go(_ word: String, _ act: @escaping @MainActor () async -> Void) -> some View {
    Button {
      Task { await act() }
    } label: {
      Text(word)
        .font(ChromeType.sans(17, .semibold))
        .foregroundStyle(ChromePalette.paper)
        .frame(maxWidth: .infinity, minHeight: AppsFrameChrome.cardGo)
        .background(Capsule().fill(ChromePalette.ink))
    }
    .buttonStyle(.plain)
  }

  private func step(_ word: String, _ address: String?) -> some View {
    Button {
      if let address, let url = URL(string: address) { openURL(url) }
    } label: {
      Text(word)
        .font(ChromeType.sans(17, .semibold))
        .foregroundStyle(ChromePalette.paper)
        .frame(maxWidth: .infinity, minHeight: AppsFrameChrome.cardGo)
        .background(Capsule().fill(ChromePalette.ink))
    }
    .buttonStyle(.plain)
    .disabled(address == nil)
  }

  /// A wait always says what it waits for (MA-L10: no spinner stands without words).
  private func waiting(_ words: String, cancels: Bool) -> some View {
    VStack(spacing: 6) {
      HStack(spacing: 10) {
        ProgressView()
        Text(words)
          .font(ChromeType.sans(15, .medium))
          .foregroundStyle(ChromePalette.inkSecondary)
      }
      .frame(minHeight: AppsFrameChrome.cardGo)
      if cancels {
        Button(AppsShareWords.cancel) { Task { await share.stop() } }
          .font(ChromeType.sans(14, .semibold))
          .foregroundStyle(ChromePalette.inkSecondary)
          .buttonStyle(.plain)
      }
    }
  }

  private func need(_ title: String, _ detail: String?) -> some View {
    VStack(spacing: 2) {
      Text(title)
        .font(ChromeType.sans(15, .semibold))
        .foregroundStyle(ChromePalette.ink)
      if let detail {
        Text(detail)
          .font(ChromeType.sans(15))
          .foregroundStyle(ChromePalette.inkSecondary)
      }
    }
    .multilineTextAlignment(.center)
  }

  private func line(_ words: String) -> some View {
    Text(words)
      .font(ChromeType.sans(AppsFrameChrome.cardLine))
      .foregroundStyle(ChromePalette.inkTertiary)
      .multilineTextAlignment(.center)
  }
}
