import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// A4 (2026-12-03; AW-D1 (a), AW-D4 (a), AW-D5 (a), PB-D7 (b), PB-D8 (a)) — Share from the phone's card: PB-2's
/// `ShareView` as the phone reads it, the three methods it asks its home, what the card stands in for each answer, the
/// card reading again while a step waits on Tailscale, and the QR code made on the phone. The shapes are pb1's contract
/// note's (`publish.ts`), written here by hand: no mirrored fixture carries them yet.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@MainActor
@Suite("A4 — Share from the phone: the Mac's answer, the card's states, the QR code")
struct AppsShareTests {
  /// A home that answers the share door from a script, one answer per call, and remembers what it was asked.
  final class Home: ChatDoor {
    var calls: [(method: String, params: JSONValue?)] = []
    var answers: [Result<JSONValue, FieldProductError>] = []

    final class Watch: ChatWatch {
      func cancel() {}
    }

    func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
      calls.append((method, params))
      guard !answers.isEmpty else { throw FieldProductError(kind: "INTERNAL", message: "no answer scripted") }
      return try answers.removeFirst().get()
    }

    func watch(
      _ method: String, params: JSONValue?, onFrame: @escaping @MainActor (JSONValue) -> Void
    ) async throws -> any ChatWatch {
      Watch()
    }

    func reader(spark: String, device: String?, whole: Bool, held: SparkTranscriptReading) -> any ChatThreadReader {
      ChatThreadTests.Reader(held)
    }
  }

  private static let link = "https://mac-mini.tail-sample.ts.net/s/k7Pq2x9/"

  private static func view(_ state: String, link: String? = nil, enableUrl: String? = nil) -> JSONValue {
    var fields: [String: JSONValue] = [
      "target": .object(["kind": .string("page"), "appId": .string("app-1")]), "state": .string(state),
    ]
    if let link {
      fields["link"] = .string(link)
      fields["code"] = .string(link)
    }
    if let enableUrl { fields["enableUrl"] = .string(enableUrl) }
    return .object(fields)
  }

  /// An `unavailable` share as the Mac answers it (share-service.ts): its reason, and the Mac's own sentence.
  private static func unavailable(_ reason: String) -> JSONValue {
    .object([
      "target": .object(["kind": .string("page"), "appId": .string("app-1")]),
      "state": .string("unavailable"), "reason": .string(reason), "text": .string("the Mac's sentence"),
    ])
  }

  private static let refused = FieldProductError(kind: "UNAVAILABLE", message: "refused", retryable: true)

  private static let target = AppsShareTarget(target: .page(appId: "app-1"), device: "mini")

  // MARK: - The Mac's answer

  @Test("a ShareView is read by its state; its link, its code and its step's address; a state not heard is no answer")
  func readsTheView() throws {
    let on = try #require(AppsShareView(json: Self.view("on", link: Self.link)))
    #expect(on.state == .on && on.link == Self.link && on.code == Self.link)
    let step = try #require(
      AppsShareView(json: Self.view("needs-approval", enableUrl: "https://login.tailscale.com/f/funnel?node=x")))
    #expect(step.state == .needsApproval && step.enableUrl != nil)
    #expect(AppsShareView(json: Self.view("leaping")) == nil)
    let plain = try #require(AppsShareView(json: Self.view("on", link: "http://mac-mini.local/s/x/")))
    #expect(plain.link == nil, "only an https address is a link the phone shows")
  }

  @Test("the phone asks for a page by its appId, routed to the Mac that holds it; the home itself is not named")
  func targetParams() throws {
    let params = Self.target.params
    #expect(params["target"]?["kind"]?.stringValue == "page")
    #expect(params["target"]?["appId"]?.stringValue == "app-1")
    #expect(params["device"]?.stringValue == "mini")
    let home = AppsShareTarget(target: .page(appId: "app-1"), device: nil).params
    #expect(home["device"] == nil)
  }

  @Test("AP-4: an app is shared by its target, on its origin, which is always named")
  func appTargetParams() throws {
    let app = try ArtifactViewRow(json: AppsLive.row("live-1", origin: "mini"))
    let appTarget = try #require(AppsShareTarget.of(.app(app), sources: []))
    let params = appTarget.params
    #expect(params["target"]?["kind"]?.stringValue == "app")
    #expect(params["target"]?["artifactId"]?.stringValue == "live-1")
    #expect(params["target"]?["appId"] == nil)
    #expect(params["device"]?.stringValue == "mini")
    let page = try IndexAppRow(json: AppsWire.row("page-1"))
    let source = try IndexAppsSource(json: AppsWire.source())
    let pageTarget = try #require(AppsShareTarget.of(.page(page), sources: [source]))
    let home = pageTarget.params
    #expect(home["target"]?["kind"]?.stringValue == "page")
    #expect(home["device"] == nil, "a page on the home itself names no device")
  }

  // MARK: - The door

  @Test("the door asks state, open and close by PB-2's names, and draws what comes back")
  func doorAsks() async throws {
    let home = Home()
    home.answers = [.success(Self.view("off")), .success(Self.view("on", link: Self.link)), .success(Self.view("stopped"))]
    let door = AppsHomeShareDoor(door: home)
    let first = await door.state(Self.target)
    #expect(first == .shown(AppsShareView(state: .off)))
    let opened = await door.open(Self.target)
    #expect(opened.isPublic)
    let closed = await door.close(Self.target)
    #expect(closed == .shown(AppsShareView(state: .stopped)))
    let methods = home.calls.map { $0.method }
    #expect(methods == ["artifact.share.state", "artifact.share.open", "artifact.share.close"])
  }

  @Test("a home from before PB-2 is not ready yet; a home that does not answer, or no home, is out of reach")
  func doorHonestStates() async {
    let older = Home()
    older.answers = [.failure(FieldProductError(kind: "NOT_FOUND", message: "no such method", code: -32601))]
    let notYet = await AppsHomeShareDoor(door: older).state(Self.target)
    #expect(notYet == .notYet)
    let broken = Home()
    broken.answers = [.failure(FieldProductError(kind: "UNAVAILABLE", message: "the Mac is asleep"))]
    let away = await AppsHomeShareDoor(door: broken).state(Self.target)
    #expect(away == .unreachable)
    let none = await AppsHomeShareDoor(door: nil).open(Self.target)
    #expect(none == .unreachable)
    let unreadable = Home()
    unreadable.answers = [.success(.object(["state": .string("leaping")]))]
    let unread = await AppsHomeShareDoor(door: unreadable).state(Self.target)
    #expect(unread == .notYet, "an answer with no state this build knows is no share door it can use")
  }

  // MARK: - The card

  @Test("Share is one press (AW-D4 (a)): the card asks, then shows the QR code's state; Stop makes it stopped")
  func shareAndStop() async {
    let home = Home()
    home.answers = [.success(Self.view("off")), .success(Self.view("on", link: Self.link)), .success(Self.view("stopped"))]
    let model = AppsShareModel(door: AppsHomeShareDoor(door: home), target: Self.target)
    #expect(model.card == .reading)
    await model.read()
    #expect(model.card == .shown(AppsShareView(state: .off)))
    await model.share()
    let shared = model.card
    #expect(shared.isPublic)
    #expect(shared.view?.link == Self.link)
    await model.stop()
    #expect(model.card == .shown(AppsShareView(state: .stopped)))
    let opens = home.calls.filter { $0.method == "artifact.share.open" }.count
    #expect(opens == 1, "the first Share asks nothing more")
  }

  @Test("while a step waits on Tailscale the card reads again by itself, and stops once the link is on")
  func readsAgainWhileWaiting() async {
    let home = Home()
    home.answers = [
      .success(Self.view("needs-approval", enableUrl: "https://login.tailscale.com/f/funnel?node=x")),
      .success(Self.view("needs-approval", enableUrl: "https://login.tailscale.com/f/funnel?node=x")),
      .success(Self.view("opening")),
      .success(Self.view("on", link: Self.link)),
    ]
    let model = AppsShareModel(door: AppsHomeShareDoor(door: home), target: Self.target)
    model.sleep = { _ in }
    await model.share()
    #expect(model.card.isPublic)
    let reads = home.calls.filter { $0.method == "artifact.share.state" }.count
    #expect(reads == 3)
  }

  @Test("waiting and public, as the card reads them")
  func cardFacts() {
    #expect(AppsShareCard.shown(AppsShareView(state: .opening)).waits)
    #expect(AppsShareCard.shown(AppsShareView(state: .needsHttps)).waits)
    #expect(AppsShareCard.shown(AppsShareView(state: .on, link: Self.link)).waits == false)
    #expect(AppsShareCard.notYet.isPublic == false)
    #expect(
      AppsShareCard.asking(AppsShareView(state: .on, link: Self.link)).isPublic,
      "a Stop on its way leaves the app public until the Mac says it stopped")
  }

  // MARK: - A link that is inactive, a Stop that waits (2026-12-15)

  @Test("the two reasons with an act are read; any other, or one not heard, keeps its words alone")
  func readsTheReason() throws {
    let inactive = try #require(AppsShareView(json: Self.unavailable("inactive-link")))
    #expect(inactive.state == .unavailable && inactive.reason == .inactiveLink)
    let pending = try #require(AppsShareView(json: Self.unavailable("stop-pending")))
    #expect(pending.reason == .stopPending)
    for word in ["not-linked", "failed", "leaping"] {
      let other = try #require(AppsShareView(json: Self.unavailable(word)))
      #expect(other.reason == nil && other.text == "the Mac's sentence")
    }
    let card = AppsShareCard.shown(inactive)
    #expect(card.isPublic == false && card.waits == false)
  }

  @Test("an inactive link is shared again from the phone, with a new link")
  func shareAgain() async {
    let home = Home()
    home.answers = [.success(Self.unavailable("inactive-link")), .success(Self.view("on", link: Self.link))]
    let model = AppsShareModel(door: AppsHomeShareDoor(door: home), target: Self.target)
    await model.read()
    #expect(model.card.view?.reason == .inactiveLink)
    await model.share()
    let card = model.card
    #expect(card.isPublic && card.view?.link == Self.link)
  }

  @Test("a Stop the Mac could not confirm shows its retry, never a Mac out of reach; the retry finishes it")
  func retryStop() async {
    let home = Home()
    home.answers = [
      .failure(Self.refused), .success(Self.unavailable("stop-pending")), .success(Self.view("stopped")),
    ]
    let model = AppsShareModel(door: AppsHomeShareDoor(door: home), target: Self.target)
    await model.stop()
    #expect(model.card.view?.reason == .stopPending)
    await model.stop()
    #expect(model.card == .shown(AppsShareView(state: .stopped)))
    let methods = home.calls.map { $0.method }
    #expect(methods == ["artifact.share.close", "artifact.share.state", "artifact.share.close"])
  }

  @Test("a press to a Mac out of reach reads once more, then says so")
  func pressOutOfReach() async {
    let home = Home()
    home.answers = [.failure(Self.refused), .failure(Self.refused)]
    let model = AppsShareModel(door: AppsHomeShareDoor(door: home), target: Self.target)
    await model.share()
    #expect(model.card == .unreachable)
    let asked = home.calls.count
    #expect(asked == 2)
  }

  // MARK: - The words

  @Test("the card's words are The App Window's")
  func words() {
    #expect(AppsShareWords.whatItDoes == "Anyone with the link can open it, from any phone or computer.")
    #expect(AppsShareWords.onceFor("Mac mini") == "Once for Mac mini")
    #expect(AppsShareWords.opensWhileAwake("Mac mini") == "Opens while Mac mini is awake.")
    #expect(AppsShareWords.stoppedLine == "The old link and its QR code no longer open it.")
    #expect(AppsShareWords.cannotBeMade("Mac mini") == "Public links can't be made on Mac mini right now")
    #expect(AppsShareWords.inactiveTitle == "This link is inactive" && AppsShareWords.shareAgain == "Share again")
    #expect(AppsShareWords.inactiveLine.hasPrefix("\(AppsShareWords.shareAgain) to create a new link."))
    #expect(AppsShareWords.stopPendingTitle == "Stop sharing needs confirmation")
    #expect(AppsShareWords.retryStop == "Retry stop sharing")
    #expect(AppsShareWords.madeBy("Claude Code", desktop: "Mac mini") == "Made by Claude Code · Mac mini")
    #expect(AppsShareWords.madeBy(nil, desktop: "Mac mini") == "Mac mini")
  }

  // MARK: - The QR code (AW-D5 (a))

  @Test("the QR code is made on the phone: a square of modules, the same for the same text, none for no text")
  func qr() throws {
    let modules = try #require(AppsQR.matrix(Self.link))
    let side = modules.count
    let square = modules.allSatisfy { $0.count == side }
    #expect(side >= 21 && square)
    let dark = modules.joined().filter { $0 }.count
    #expect(dark > 0 && dark < side * side)
    let again = AppsQR.matrix(Self.link)
    #expect(again == modules)
    #expect(AppsQR.matrix("") == nil)
  }
}
