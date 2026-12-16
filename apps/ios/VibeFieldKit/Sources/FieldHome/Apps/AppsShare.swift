import CoreImage
import CoreImage.CIFilterBuiltins
import FieldProduct
import Foundation
import Observation

// A4 (2026-12-03; AW-D1 (a), AW-D4 (a), AW-D5 (a), PB-D7 (b), PB-D8 (a)) — Share from the phone: the app's card asks its
// home, which forwards to the Mac that holds the app (PB-2's `artifact.share.*`, contracts `publish.ts`). The phone
// never opens a public door itself. The card draws what the Mac says: off (Share, and what it does), the once-only
// Tailscale step, waiting, on (the QR code first, the link, Send…, Stop sharing), stopped, and every honest state. A
// home from before PB-2 answers no share door: the card says sharing is not ready yet, never a blank.

/// PB-2's `ShareView` as the phone reads it: tolerant, a word this build has not heard costs that word, never the card.
struct AppsShareView: Equatable, Sendable {
  enum State: String, Equatable, Sendable {
    case off, opening, on, stopped
    case needsHttps = "needs-https"
    case needsApproval = "needs-approval"
    case unavailable, asleep
  }

  /// The reasons an `unavailable` share carries an act of its own (`PUBLIC_SHARE.REASON_*`). Any other reason has
  /// words and nothing to press, so the phone does not read it.
  enum Reason: String, Equatable, Sendable {
    /// The Mac could not confirm the old link after an unclean end: Share makes a new one.
    case inactiveLink = "inactive-link"
    /// The link opens nothing already; the Stop itself is still to be confirmed.
    case stopPending = "stop-pending"
  }

  let state: State
  let reason: Reason?
  /// The text a card shows and copies.
  let link: String?
  /// What the QR code draws (today the link's own text).
  let code: String?
  /// Tailscale's own approval link, for the once-only step.
  let enableUrl: String?
  /// Control's own words for the step, when it gives them.
  let text: String?

  /// A reading this build can use, or nil (an answer with no state it knows is no answer).
  init?(json: JSONValue?) {
    guard let word = json?["state"]?.stringValue, let state = State(rawValue: word) else { return nil }
    self.state = state
    reason = json?["reason"]?.stringValue.flatMap(Reason.init(rawValue:))
    link = json?["link"]?.stringValue.flatMap(Self.https)
    code = json?["code"]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
    enableUrl = json?["enableUrl"]?.stringValue.flatMap(Self.https)
    text = json?["text"]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
  }

  init(
    state: State, reason: Reason? = nil, link: String? = nil, code: String? = nil, enableUrl: String? = nil,
    text: String? = nil
  ) {
    self.state = state
    self.reason = reason
    self.link = link
    self.code = code
    self.enableUrl = enableUrl
    self.text = text
  }

  /// Only an https address is a link the phone shows or opens.
  private static func https(_ raw: String) -> String? {
    guard let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host?.isEmpty == false else { return nil }
    return raw
  }
}

/// What the card stands in, drawn from the Mac's answer or the phone's own reach.
enum AppsShareCard: Equatable {
  /// Not asked yet.
  case reading
  /// The home answers no share door (a home from before PB-2): nothing to press.
  case notYet
  /// The phone's home does not answer, or the Mac behind it does not.
  case unreachable
  case shown(AppsShareView)
  /// A press is on its way to the Mac.
  case asking(AppsShareView?)
}

/// The share door, as the card asks it. The real one is the home's (`AppsHomeShareDoor`); tests hand in their own.
@MainActor
protocol AppsShareDoor: AnyObject {
  func state(_ target: AppsShareTarget) async -> AppsShareCard
  func open(_ target: AppsShareTarget) async -> AppsShareCard
  func close(_ target: AppsShareTarget) async -> AppsShareCard
}

/// What is shared: a thing of either kind, by its `AppTarget`, on the Mac that holds it. *(A4 shared
/// pages alone, by `appId`, when the phone read no apps.)*
struct AppsShareTarget: Equatable, Sendable {
  let target: AppTarget
  /// The desktop that holds it; nil when it is the home itself (the home forwards the call whole otherwise).
  let device: String?

  /// A page on the desktop that serves it, or an app on its origin. An app's origin is always named: the phone does not
  /// know which desktop its home is by id, and the home serves a call routed to itself as its own.
  /// AP-7d (2026-12-04): a published page as an app is, on its origin, by its page target; nil for one whose target
  /// this build could not read, which nothing can share.
  static func of(_ thing: AppsThing, sources: [IndexAppsSource]) -> AppsShareTarget? {
    guard let target = thing.target else { return nil }
    switch thing {
    case .page(let page):
      let isSelf = MadeAppFacts.source(of: page, in: sources)?.isSelf ?? false
      return AppsShareTarget(target: target, device: isSelf ? nil : page.device)
    case .app(let row), .published(let row):
      return AppsShareTarget(target: target, device: row.originDeviceId)
    }
  }

  /// PB-2's params: `{target, device?}`, the target `{kind: "app", artifactId}` or `{kind: "page", appId}`.
  var params: JSONValue {
    var fields: [String: JSONValue] = ["target": target.json]
    if let device { fields["device"] = .string(device) }
    return .object(fields)
  }
}

/// The home's share door: PB-2's three methods through the phone's own door to its home.
@MainActor
final class AppsHomeShareDoor: AppsShareDoor {
  private let door: (any ChatDoor)?

  init(door: (any ChatDoor)?) {
    self.door = door
  }

  static let stateMethod = "artifact.share.state"
  static let openMethod = "artifact.share.open"
  static let closeMethod = "artifact.share.close"

  func state(_ target: AppsShareTarget) async -> AppsShareCard { await ask(Self.stateMethod, target) }
  func open(_ target: AppsShareTarget) async -> AppsShareCard { await ask(Self.openMethod, target) }
  func close(_ target: AppsShareTarget) async -> AppsShareCard { await ask(Self.closeMethod, target) }

  private func ask(_ method: String, _ target: AppsShareTarget) async -> AppsShareCard {
    guard let door else { return .unreachable }
    do {
      let answer = try await door.call(method, params: target.params)
      guard let view = AppsShareView(json: answer) else { return .notYet }
      return .shown(view)
    } catch {
      return Self.card(for: error)
    }
  }

  /// A method the home does not know is a home from before PB-2; anything else is a Mac out of reach.
  static func card(for error: any Error) -> AppsShareCard {
    guard let refusal = error as? FieldProductError else { return .unreachable }
    if refusal.code == -32601 || refusal.kind == "NOT_FOUND" || refusal.kind == "METHOD_NOT_FOUND" { return .notYet }
    return .unreachable
  }
}

extension AppsShareModel: Identifiable {}

/// The card's one standing share: read when the card opens, asked by the person's presses, read again while a step
/// waits on Tailscale (the card carries on by itself once it is on).
@MainActor
@Observable
final class AppsShareModel {
  private(set) var card: AppsShareCard = .reading

  @ObservationIgnored private let door: any AppsShareDoor
  @ObservationIgnored private let target: AppsShareTarget
  /// Waits; tests hand in their own.
  @ObservationIgnored var sleep: @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) }
  /// The newest ask: an older answer lands nothing.
  @ObservationIgnored private var asks = 0

  /// While a step waits on Tailscale the card reads again this often, at most this many times.
  static let readAgainAfter: Duration = .seconds(2)
  static let maxReads = 60

  init(door: any AppsShareDoor, target: AppsShareTarget) {
    self.door = door
    self.target = target
  }

  /// The card opened: read what the Mac says, and keep reading while a step waits.
  func read() async {
    asks += 1
    let mine = asks
    land(await door.state(target), mine)
    await follow(mine)
  }

  /// Share: one press, nothing more asked (AW-D4 (a)).
  func share() async {
    asks += 1
    let mine = asks
    card = .asking(card.view)
    await answer(await door.open(target), mine)
    await follow(mine)
  }

  /// Stop sharing: the link stops at once, and the next share is a new one.
  func stop() async {
    asks += 1
    let mine = asks
    card = .asking(card.view)
    await answer(await door.close(target), mine)
  }

  /// A press the Mac refused says nothing about where the share stands, so it is read once, as the Mac's own window
  /// does: a Stop the Mac could not confirm then shows its retry. A Mac out of reach fails that read too.
  private func answer(_ next: AppsShareCard, _ mine: Int) async {
    guard next == .unreachable, mine == asks else { return land(next, mine) }
    land(await door.state(target), mine)
  }

  private func land(_ next: AppsShareCard, _ mine: Int) {
    guard mine == asks else { return }
    card = next
  }

  /// While the Mac is opening the link or waits for the once-only step, read again until it moves.
  private func follow(_ mine: Int) async {
    for _ in 0..<Self.maxReads {
      guard mine == asks, card.waits else { return }
      try? await sleep(Self.readAgainAfter)
      guard mine == asks else { return }
      land(await door.state(target), mine)
    }
  }
}

extension AppsShareCard {
  /// The Mac's answer this card shows, if any.
  var view: AppsShareView? {
    switch self {
    case .shown(let view): view
    case .asking(let view): view
    case .reading, .notYet, .unreachable: nil
    }
  }

  /// Whether a step waits on Tailscale, so the card reads again by itself.
  var waits: Bool {
    guard case .shown(let view) = self else { return false }
    return view.state == .opening || view.state == .needsApproval || view.state == .needsHttps
  }

  /// AP-D9 (a): shared right now.
  var isPublic: Bool { view?.state == .on }
}

/// The card's words (The App Window's card, its "Sharing, step by step" and its honest states; §9's grammar).
enum AppsShareWords {
  static let share = "Share"
  static let whatItDoes = "Anyone with the link can open it, from any phone or computer."
  static let copy = "Copy"
  static let copied = "Copied"
  static let send = "Send…"
  static let stop = "Stop sharing"
  static let cancel = "Cancel"
  static let stoppedTitle = "Stopped"
  static let stoppedLine = "The old link and its QR code no longer open it."
  static let waiting = "Waiting for Tailscale…"
  static let turnOn = "Turn on in Tailscale"
  static let turnOnHttps = "Turn on HTTPS in Tailscale"
  static let carriesOn = "The card carries on by itself once it's on."
  static let funnelLine = "Public links go through Tailscale Funnel, which your tailnet turns on in Tailscale."
  static let httpsLine = "Public links need HTTPS, which your tailnet turns on in Tailscale."
  static let inactiveTitle = "This link is inactive"
  static let inactiveLine = "Share again to create a new link. Anyone with the new link can open it."
  static let shareAgain = "Share again"
  static let stopPendingTitle = "Stop sharing needs confirmation"
  static let stopPendingLine = "Retry to finish removing this link."
  static let retryStop = "Retry stop sharing"
  static let notYetTitle = "Sharing from this phone isn't ready yet"
  static let reading = "Reading…"
  static let publicWord = "Public"

  static func onceFor(_ desktop: String) -> String { "Once for \(desktop)" }
  static func asking(_ desktop: String) -> String { "Asking \(desktop)…" }
  static func opensWhileAwake(_ desktop: String) -> String { "Opens while \(desktop) is awake." }
  static func opensWhenAwake(_ desktop: String) -> String { "Opens when \(desktop) wakes." }
  static func cannotBeMade(_ desktop: String) -> String { "Public links can't be made on \(desktop) right now" }
  static func cantReach(_ desktop: String) -> String { "Can't reach \(desktop)" }
  static func update(_ desktop: String) -> String { "Update VibeField on \(desktop)." }
  static func madeBy(_ agent: String?, desktop: String) -> String {
    agent.map { "Made by \($0) · \(desktop)" } ?? desktop
  }
}

/// AW-D5 (a): the QR code, made on the phone from the Mac's text by the system's own generator (CoreImage, error
/// correction M), as a matrix of dark modules. The card draws it; nothing is fetched.
enum AppsQR {
  /// The modules, row by row, dark as true; nil when the text cannot be encoded.
  static func matrix(_ text: String) -> [[Bool]]? {
    guard !text.isEmpty else { return nil }
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(text.utf8)
    filter.correctionLevel = "M"
    guard let image = filter.outputImage else { return nil }
    let extent = image.extent.integral
    let side = Int(extent.width)
    guard side > 0, Int(extent.height) == side else { return nil }
    var pixels = [UInt8](repeating: 0, count: side * side)
    let context = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull()])
    pixels.withUnsafeMutableBytes { bytes in
      guard let base = bytes.baseAddress else { return }
      context.render(
        image, toBitmap: base, rowBytes: side, bounds: extent, format: .L8, colorSpace: nil)
    }
    return (0..<side).map { row in (0..<side).map { column in pixels[row * side + column] < 128 } }
  }
}
