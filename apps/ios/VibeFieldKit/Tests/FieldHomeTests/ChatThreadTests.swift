import CoreGraphics
import FieldDesign
import FieldHistory
import FieldProduct
import Foundation
import SwiftUI
import Testing
import UIKit

// HR-V7 (vfp-6b) — rosetta's own shapes a scripted session answers with, by name alone: the module's `JSONValue` would
// meet FieldProduct's
import struct RosettaClient.AssetRef
import struct RosettaClient.ConversationTurn
import enum RosettaClient.ImageVariant
import class RosettaClient.PlayableMember
import enum RosettaClient.RosettaError
import struct RosettaClient.TimelineEntry
import struct RosettaClient.TimelinePage
import struct RosettaClient.TurnPage
import struct RosettaClient.TurnsSubscriptionHandlers

@testable import FieldHome

/// IOS-12c (PC-D2, PC-L1, PC-L2, PC-L4, PC-L5; DESIGN.md §8 "The phone's Chat" → the thread; §9 "Chat on the phone") —
/// the thread on the phone. It reads its spark's record through the home (one reader per open thread), draws the
/// Mac's own fold, and sends your words as the Mac's Send does: the bubble at the press, a sleeping spark woken first,
/// and a lost answer asked once more by the same request id. While its desktop is away nothing is sent behind you.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("The thread reads its spark through the home, and your words go as yours")
@MainActor
struct ChatThreadTests {
  static let vela = "sp-7k2m9q4x"
  static let kiwi = "sp-9q2wloft1"
  static let studio = "dev-01HQ9S7UD1"
  static let loft = "dev-01HQ9S7XZ2"

  /// A scripted reader: its reading is the test's, and every ask is counted.
  final class Reader: ChatThreadReader {
    var reading: SparkTranscriptReading
    /// HR-V7 — what the keeping desktop's ticket said of the spine (nil: none heard yet)
    var writesSpine: Bool?
    /// HR-V5b — the replies as they arrive, as the record's socket streams them
    var stream: ChatStreamHeld = [:]
    var started = 0
    var whole = 0
    var reconnects = 0
    var cancelled = 0
    init(_ reading: SparkTranscriptReading) { self.reading = reading }
    func start() { started += 1 }
    func readWhole() { whole += 1 }
    func reconnected() { reconnects += 1 }
    func cancel() { cancelled += 1 }
  }

  /// The home's door, scripted: the merged lists, the wake, the say's answers in turn, and the readers it made.
  final class Door: ChatDoor {
    var calls: [(method: String, params: JSONValue?)] = []
    var readers: [(spark: String, device: String?, whole: Bool, reader: Reader)] = []
    /// each say's answer in turn: its receipt's state, or the refusal thrown; "queued" once they run out
    var says: [Result<String, FieldProductError>] = []
    var wakeRefusal: FieldProductError?
    /// each `agent.catalog`'s answer in turn; one nothing can read once they run out
    var catalogs: [Result<JSONValue, FieldProductError>] = []
    /// runs at each say, before it answers: what stands then
    var atSay: (() -> Void)?

    func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
      calls.append((method, params))
      switch method {
      case "compose.sparks.list": return ChatFixtureDoor.fixture("compose-sparks-list.merged") ?? .null
      case "needs.list": return ChatFixtureDoor.fixture("needs-list.merged") ?? .null
      case "compose.sparks.open":
        if let wakeRefusal { throw wakeRefusal }
        return .object(["spark": .object([:])])
      case SparkSay.method:
        atSay?()
        let next: Result<String, FieldProductError> = says.isEmpty ? .success("queued") : says.removeFirst()
        switch next {
        case .failure(let refusal): throw refusal
        case .success(let state):
          return .object([
            "spark": params?["spark"] ?? .null, "requestId": params?["requestId"] ?? .null,
            "state": .string(state), "queued": .bool(true),
          ])
        }
      case "agent.catalog": return try catalogs.isEmpty ? .null : catalogs.removeFirst().get()
      case "agents.profileSets.list": return ChatFixtureDoor.fixture("agents-profile-sets.meters") ?? .null
      case "agent.models": return ChatFixtureDoor.fixture("agent-models.valid") ?? .null
      default:
        return .null
      }
    }

    func watch(
      _ method: String, params: JSONValue?, onFrame: @escaping @MainActor (JSONValue) -> Void
    ) async throws -> any ChatWatch {
      ChatFeedTests.Door.Watch()
    }

    func reader(spark: String, device: String?, whole: Bool, held: SparkTranscriptReading) -> any ChatThreadReader {
      let reader = Reader(held)
      readers.append((spark, device, whole, reader))
      return reader
    }

    func count(_ method: String) -> Int { calls.filter { $0.method == method }.count }
  }

  /// A feed on the scripted door, heard once, and its entries over `rows` (Vela's own run on studio by default).
  func heard(_ door: Door) async -> ChatFeed {
    let feed = ChatFeed()
    feed.attach(door, home: Self.studio)
    for _ in 0..<200 where !(feed.reading.heard && feed.reading.needsHeard) {
      try? await Task.sleep(for: .milliseconds(10))
    }
    return feed
  }

  func entries(_ feed: ChatFeed, rows: [AgentRemoteRow]? = nil) throws -> [SparkEntry] {
    let board = try rows ?? [ChatFeedTests.row(spark: Self.vela)]
    return SparkEntries.entries(sparks: feed.reading.sparks, rows: board, items: feed.reading.items)
  }

  func entry(_ spark: String, in entries: [SparkEntry]) throws -> SparkEntry {
    try #require(entries.first { $0.spark.id == spark })
  }

  /// One run and its lines, read as the reader reads them.
  static func reading(you requestId: String?) -> SparkTranscriptReading {
    let run = SparkTranscriptRun(runtimeRunId: "run-sp-7k2m9q4x", startedAt: "2026-11-06T09:00:00.000Z", fresh: true)
    var you: [String: JSONValue] = [
      "v": .int(1), "seq": .int(2), "mac": .string(String(repeating: "5b2e", count: 16)), "kind": .string("you"),
      "at": .string("2026-11-06T09:01:00.000Z"), "via": .string("chat"), "text": .string("Look at the composer test"),
      "state": .string("delivered"),
    ]
    if let requestId { you["requestId"] = .string(requestId) }
    return SparkTranscriptReading.of(runs: [run], raw: [run.runtimeRunId: [.object(you)]])
  }

  static let lost = FieldProductError(kind: "UNAVAILABLE", message: "the socket closed", retryable: true)

  // MARK: - The ledger

  @Test("PC-L5: opening a thread reads it, so its dots clear; one left while it needs you keeps its orange")
  func ledger() async throws {
    let door = Door()
    let feed = await heard(door)
    let asks = try entries(feed)
    let velaAsks = try entry(Self.vela, in: asks)
    #expect(velaAsks.needsYou)
    var ledger = ThreadLedger()
    ledger.read(asks)
    // the need ends while the thread is not on screen: its orange stays
    let answered = SparkEntries.entries(
      sparks: feed.reading.sparks, rows: [try ChatFeedTests.row(spark: Self.vela)], items: [])
    ledger.read(answered)
    let velaAnswered = try entry(Self.vela, in: answered)
    #expect(ledger.mark(of: velaAnswered) == .needs)
    // open on another page: not on screen, nothing clears
    ledger.show(ChatThreads.onScreen(tab: .field, thread: Self.vela), answered)
    #expect(ledger.mark(of: velaAnswered) == .needs)
    // open on Chat: read
    let shown = ChatThreads.onScreen(tab: .chat, thread: Self.vela)
    #expect(shown == Self.vela)
    ledger.show(shown, answered)
    #expect(ledger.mark(of: velaAnswered) == nil)
    // shown while it needs you, then left: the orange is latched again
    ledger.show(shown, asks)
    ledger.show(ChatThreads.onScreen(tab: .chat, thread: nil), asks)
    ledger.read(answered)
    #expect(ledger.mark(of: velaAnswered) == .needs)
  }

  // MARK: - The head

  @Test("SA-12: while its spark works, its star stands in the thread's head, on a stage with room for its ring")
  func headStar() async throws {
    let feed = await heard(Door())
    let juno = try #require(ChatPinsTests.atWork([try ChatPinsTests.spark("Juno", seed: 9)]).first)
    let page = NavigationStack { ChatThreadView(entry: juno, feed: feed, away: nil, onOpenPane: { _ in }) }
    let shown = try await HostedPage.show(page) { $0.faces.count == 1 }
    defer { shown.close() }
    #expect(shown.stages.count == 1)
    let star = try #require(shown.faces.first)
    #expect(star.face.size == 30)
    // its ring and its badge pass its box, by a quarter of it at each side
    let stage = try #require(shown.stages.first).bounds
    #expect(stage.contains(star.box.insetBy(dx: -7, dy: -7)), "the star's box is \(star.box) on a stage of \(stage)")
    // and the head gives it its 30 and no more: it stands at the title's own edge
    let title = try #require(shown.title)
    #expect(abs(star.face.frame.minX - title.minX) < 1, "the star stands at \(star.face.frame), the title at \(title)")
  }

  // MARK: - The reader

  @Test("one reader per open thread, asked of the home with the spark's desktop, closed when the thread leaves")
  func oneReader() async throws {
    let door = Door()
    let feed = await heard(door)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    thread.open(device: Self.studio)
    #expect(door.readers.count == 1)
    let first = try #require(door.readers.first)
    #expect(first.spark == Self.vela)
    #expect(first.device == Self.studio)
    #expect(!first.whole)
    #expect(first.reader.started == 1)
    // the record moves, then the thread leaves: the reader closes, and its reading is held for the next open
    first.reader.reading = Self.reading(you: nil)
    thread.close()
    #expect(first.reader.cancelled == 1)
    #expect(thread.reader == nil)
    thread.open(device: Self.studio)
    #expect(door.readers.count == 2)
    let second = try #require(door.readers.last)
    #expect(second.reader.reading == Self.reading(you: nil))
  }

  @Test("with no door nothing is read, and a door handed over reads again with the reading held")
  func noDoor() async throws {
    let door = Door()
    let feed = await heard(door)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let first = try #require(door.readers.first)
    first.reader.reading = Self.reading(you: nil)
    feed.attach(nil, home: nil)
    thread.redial(device: Self.studio)
    #expect(first.reader.cancelled == 1)
    #expect(thread.reader == nil)
    #expect(thread.reading == Self.reading(you: nil))
    feed.attach(door, home: Self.studio)
    thread.redial(device: Self.studio)
    #expect(door.readers.count == 2)
    let again = try #require(door.readers.last)
    #expect(again.reader.reading == Self.reading(you: nil))
  }

  @Test("Earlier conversations asks every run once, and the flow opens them")
  func earlier() async throws {
    let door = Door()
    let feed = await heard(door)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    thread.showEarlier()
    thread.showEarlier()
    let reader = try #require(door.readers.first?.reader)
    #expect(reader.whole == 1)
    #expect(thread.earlier)
  }

  // HR-V7 (vfp-6b, 2026-11-28): changed in the open. The thread's place is the model now (`ChatThread.model`), not the
  // fold's flow: the first read holds with the mark over the same line, and a record that can't be read says fieldd's
  // words in the same line as before.
  @Test("the thread says its reading: Reading… first, then fieldd's refusal in its words")
  func readingStates() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let first = thread.model(vela, away: nil, now: 0).hold
    #expect(first == .reading(line: "Reading Vela's conversation…"))
    let reader = try #require(door.readers.first?.reader)
    reader.reading = .unreadable(reason: "loft has not published its doors", device: Self.loft)
    let refused = thread.model(vela, away: nil, now: 0).hold
    #expect(refused == .unreadable(line: "Couldn't read Vela's conversation: loft has not published its doors"))
  }

  // MARK: - Send

  @Test("a press stands its bubble at once with no receipt, then ONE say to the spark's desktop, by a fresh id")
  func press() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    #expect(vela.awake)
    let thread = ChatThread(spark: Self.vela, feed: feed, requestId: { "say-test-00000001" })
    var standing: [ChatPendingSay] = []
    door.atSay = { standing = feed.sends.of(Self.vela) }
    thread.draft = "Look at the composer test"
    let outcome = await thread.send(vela, away: nil)
    let says = door.calls.filter { $0.method == SparkSay.method }
    #expect(says.count == 1)
    let params = says.first?.params
    #expect(
      params
        == .object([
          "spark": .string(Self.vela), "text": .string("Look at the composer test"),
          "requestId": .string("say-test-00000001"), "device": .string(Self.studio),
        ]))
    // at the say, the bubble already stood, with no receipt
    let stoodIds = standing.map { $0.requestId }
    #expect(stoodIds == ["say-test-00000001"])
    #expect(standing.first?.state == nil)
    // answered: the receipt is the say's, the sent words leave the draft, and the note says nothing
    guard case .queued(let receipt)? = outcome else {
      Issue.record("the send was not queued: \(String(describing: outcome))")
      return
    }
    #expect(receipt.state == "queued")
    let after = feed.sends.of(Self.vela).map { $0.state }
    #expect(after == ["queued"])
    #expect(thread.draft == "")
    #expect(thread.sendNote == nil)
    #expect(!thread.busy)
  }

  @Test("a lost answer is asked once more by the SAME id; the record's line with that id lets the bubble go")
  func lostAnswer() async throws {
    let door = Door()
    door.says = [.failure(Self.lost), .success("delivered")]
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed, requestId: { "say-test-00000002" })
    thread.open(device: Self.studio)
    thread.draft = "Look at the composer test"
    let outcome = await thread.send(vela, away: nil)
    let ids = door.calls.filter { $0.method == SparkSay.method }.map { $0.params?["requestId"]?.stringValue }
    #expect(ids == ["say-test-00000002", "say-test-00000002"])
    guard case .queued? = outcome else {
      Issue.record("the send was not queued: \(String(describing: outcome))")
      return
    }
    #expect(feed.sends.of(Self.vela).count == 1)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.reading(you: "say-test-00000002")
    thread.settleRecord()
    #expect(feed.sends.of(Self.vela).isEmpty)
  }

  @Test("a refusal that is not the connection's is said once in fieldd's words: no bubble, the draft as typed")
  func refused() async throws {
    let door = Door()
    door.says = [.failure(FieldProductError(kind: "NOT_FOUND", message: "Vela's session ended"))]
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed, requestId: { "say-test-00000003" })
    thread.draft = "Look at the composer test"
    let outcome = await thread.send(vela, away: nil)
    #expect(door.count(SparkSay.method) == 1)
    #expect(outcome == .failed("Vela's session ended"))
    #expect(feed.sends.of(Self.vela).isEmpty)
    #expect(thread.draft == "Look at the composer test")
    #expect(thread.sendNote == "Couldn't send to Vela: Vela's session ended")
  }

  @Test("longer than the door takes is never sent; words typed while a send ran stay in the draft")
  func bounds() async throws {
    var stood = false
    let deps = ChatSend.Deps(
      needsWake: false, wake: {}, say: { _, _ in throw Self.lost }, sending: { _ in stood = true })
    let long = String(repeating: "a", count: SparkSay.wordsMax + 1)
    let outcome = await ChatSend.send(deps, text: long, requestId: "say-test-00000004")
    #expect(outcome == .tooLarge)
    #expect(!stood)
    #expect(ChatThreadWords.sendNote(.tooLarge, name: "Vela") == "Not sent — a message holds 32,000 characters at most")
    // re-read at IOS-12f's M-f2 (the 02:24:16Z ruling): the draft is parts now, and what stays has its leading space
    // trimmed, as the Mac's `draftAfterSend` has always had it
    let sent: [ChatDraftPart] = [.text("Look")]
    #expect(ChatDraft.after(sent: sent, now: [ChatDraftPart.text("Look again")]) == [ChatDraftPart.text("again")])
    #expect(ChatDraft.after(sent: sent, now: [ChatDraftPart.text("Look")]).isEmpty)
    #expect(ChatDraft.after(sent: sent, now: [ChatDraftPart.text("Lo0k")]) == [ChatDraftPart.text("Lo0k")])
  }

  @Test("Q7: while its desktop is away nothing is said; the draft waits under its line, and goes as typed after")
  func away() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed, requestId: { "say-test-00000005" })
    thread.draft = "Look at the composer test"
    for standing in [ChatAway.Standing.asleep, .silent, .incompatible] {
      let away = ChatAway(device: Self.studio, name: "studio", standing: standing, carried: true)
      let outcome = await thread.send(vela, away: away)
      #expect(outcome == nil)
    }
    #expect(door.count(SparkSay.method) == 0)
    #expect(thread.draft == "Look at the composer test")
    #expect(feed.sends.of(Self.vela).isEmpty)
    #expect(ChatThreadWords.draftWaits("studio", .asleep) == "Waits here until studio wakes")
    #expect(ChatThreadWords.draftWaits("studio", .silent) == "Waits here until studio answers")
    #expect(ChatThreadWords.draftWaits("studio", .incompatible) == "Waits here until studio is updated")
    // the desktop answers: Send returns, with the draft as typed
    _ = await thread.send(vela, away: nil)
    let text = door.calls.first { $0.method == SparkSay.method }?.params?["text"]?.stringValue
    #expect(text == "Look at the composer test")
  }

  @Test("the thread's away line is its spark's desktop's, or with no door the home's, which stands for every one")
  func awayLine() async throws {
    let door = Door()
    let feed = await heard(door)
    let kiwi = try #require(feed.reading.sparks.first { $0.id == Self.kiwi })
    let loftAsleep = ChatAway(device: Self.loft, name: "loft", standing: .asleep, carried: true)
    let miniAsleep = ChatAway(device: "dev-01HQ9S7Y44", name: "mini", standing: .asleep, carried: false)
    #expect(ChatThreads.away(of: kiwi, in: [miniAsleep, loftAsleep], connected: true) == loftAsleep)
    #expect(ChatThreads.away(of: kiwi, in: [miniAsleep], connected: true) == nil)
    let home = ChatAway(device: Self.studio, name: "studio", standing: .silent, carried: true)
    #expect(ChatThreads.away(of: kiwi, in: [home], connected: false) == home)
  }

  @Test("asleep, a send wakes it first and its bubble says Waking ‹name›…; a refused wake says so and sends nothing")
  func asleep() async throws {
    let door = Door()
    let feed = await heard(door)
    let kiwi = try entry(Self.kiwi, in: entries(feed))
    #expect(!kiwi.awake)
    let thread = ChatThread(spark: Self.kiwi, feed: feed, requestId: { "say-test-00000006" })
    var standing: [ChatPendingSay] = []
    door.atSay = { standing = feed.sends.of(Self.kiwi) }
    let before = door.calls.count
    thread.draft = "Pick up where you left off"
    _ = await thread.send(kiwi, away: nil)
    let acts = door.calls.dropFirst(before).map { $0.method }
      .filter { $0 != "compose.sparks.list" && $0 != "needs.list" }
    #expect(acts == ["compose.sparks.open", SparkSay.method])
    #expect(standing.first?.state == "waking")
    let waking = ChatFlows.receipt("waking", ChatFlowSpark(entry: kiwi), last: true)
    #expect(waking?.words == "Waking Kiwi…")
    // refused: said in fieldd's words, nothing said to it, no bubble left
    door.wakeRefusal = FieldProductError(kind: "UNAVAILABLE", message: "loft is asleep")
    let says = door.count(SparkSay.method)
    thread.draft = "Again"
    let refused = await thread.send(kiwi, away: nil)
    #expect(refused == .wakeRefused("loft is asleep"))
    #expect(door.count(SparkSay.method) == says)
    #expect(thread.sendNote == "Couldn't wake Kiwi: loft is asleep")
    #expect(thread.draft == "Again")
  }

  // MARK: - The head and ⋯

  @Test("the head offers Wake while it sleeps; Wake refused is said in the status's place until the next act")
  func headWake() async throws {
    let door = Door()
    let feed = await heard(door)
    let all = try entries(feed)
    let vela = try entry(Self.vela, in: all)
    let kiwi = try entry(Self.kiwi, in: all)
    #expect(ChatThreadActs.head(vela) == nil)
    #expect(ChatThreadActs.head(kiwi) == .wake)
    let thread = ChatThread(spark: Self.kiwi, feed: feed)
    door.wakeRefusal = FieldProductError(kind: "UNAVAILABLE", message: "loft is asleep")
    await thread.wake(kiwi.spark)
    #expect(thread.headNote == "Couldn't wake Kiwi: loft is asleep")
    #expect(!thread.waking)
    #expect(!thread.busy)
    door.wakeRefusal = nil
    await thread.wake(kiwi.spark)
    #expect(thread.headNote == nil)
  }

  // SA-12 (2026-12-25): they were ⋯'s menu's items, and are the rows of the profile it opens (SparkProfileCardTests)
  @Test("a held row, a pin and the profile offer Open its pane while its own run is live, then Wake while it sleeps")
  func menu() async throws {
    let door = Door()
    let feed = await heard(door)
    let live = try entries(feed)
    let velaLive = try entry(Self.vela, in: live)
    let kiwiAsleep = try entry(Self.kiwi, in: live)
    #expect(ChatThreadActs.menu(velaLive) == [.openPane])
    #expect(ChatThreadActs.menu(kiwiAsleep) == [.wake])
    let ended = try entries(feed, rows: [ChatFeedTests.row(spark: Self.vela, alive: false)])
    let velaEnded = try entry(Self.vela, in: ended)
    #expect(ChatThreadActs.menu(velaEnded) == [.wake])
    #expect(ChatThreadWords.openPane == "Open its pane")
  }

  // MARK: - The page

  @Test("scrolled up, rows that land raise the arrival pill by their count; at the foot, or redrawn, nothing is new")
  func arrival() {
    func act(_ key: String) -> ChatThreadFlowItem { .act(key: key, what: "wake", words: key, crew: nil, lead: false) }
    var arrival = ChatArrival()
    arrival.read([act("a")], atFoot: true)
    arrival.read([act("a"), act("b"), act("c")], atFoot: false)
    #expect(arrival.count == 2)
    arrival.read([act("a"), act("b"), act("c")], atFoot: false)
    #expect(arrival.count == 2)
    arrival.read([act("a"), act("b"), act("c"), act("d")], atFoot: false)
    #expect(arrival.count == 3)
    arrival.read([act("a"), act("b"), act("c"), act("d")], atFoot: true)
    #expect(arrival.count == 0)
    #expect(ChatThreadWords.arrival(3) == "3 new ↓")
  }

  @Test("a key the fold repeats is its own row on the page: the first keeps the key, each repeat its count after it")
  func drawnRows() {
    // two runs of one conversation each number their lines from 1, so the fold can key two rows alike (the at-rest
    // golden repeats three): rows sharing one identity are drawn one in the other's place, the other left blank
    func act(_ key: String, _ words: String) -> ChatThreadFlowItem {
      .act(key: key, what: "wake", words: words, crew: nil, lead: false)
    }
    let items = [act("day:a", "one"), act("you:a:2", "two"), act("day:a", "three"), act("you:a:2", "four")]
    let rows = ChatThreads.drawn(items)
    let ids = rows.map { $0.id }
    #expect(ids == ["day:a", "you:a:2", "day:a#1", "you:a:2#1"])
    let drawnItems = rows.map { $0.item }
    #expect(drawnItems == items)
  }

  @Test("a bubble says its words, then its receipt")
  func bubbleLabel() {
    #expect(ChatThreadWords.bubble("Look at it", receipt: ChatReceipt("Delivered")) == "Look at it, Delivered")
    #expect(ChatThreadWords.bubble("Look at it", receipt: nil) == "Look at it")
  }

  // MARK: - IOS-12f's M-f2: the draft and @

  static let sessionChip = ChatDraftChip.session(
    ChatSessionChip(
      id: "session:run-1", session: "run-1", agent: "agent-a", label: "Agent A", handle: "vibe-field",
      project: "vibe-field"))

  @Test("M-f2: a send carries its chips as spans of its words, the bubble holds them, and they leave the draft")
  func sendCarriesChips() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed, requestId: { "say-test-00000001" })
    var standing: [ChatPendingSay] = []
    door.atSay = { standing = feed.sends.of(Self.vela) }
    thread.parts = [.text("Ask "), .chip(Self.sessionChip), .text(" what changed")]
    let message = ChatDraft.message(thread.parts)
    let outcome = await thread.send(vela, away: nil)
    guard case .queued(_)? = outcome else {
      Issue.record("the send was not queued: \(String(describing: outcome))")
      return
    }
    let params = door.calls.first { $0.method == SparkSay.method }?.params
    let text = params?["text"]?.stringValue
    #expect(text == message.text)
    let spans = params?["chips"]?.arrayValue ?? []
    #expect(spans.count == 1)
    let stood = standing.first?.chips
    #expect(stood == message.chips)
    #expect(thread.parts.isEmpty)
  }

  @Test("M-f2 Q2: @ opens for a spark on the home, and on another desktop it types as an @")
  func atOnTheHomeAlone() async throws {
    let door = Door()
    let feed = await heard(door)
    let listed = try entries(feed)
    let vela = try entry(Self.vela, in: listed)
    let kiwi = try entry(Self.kiwi, in: listed)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.draft = "ask @co"
    thread.caret = 7
    let here = thread.atPlace(of: vela.spark)
    #expect(here == ChatAtPlace(index: 0, at: 4, query: "co", offset: 4))
    let there = thread.atPlace(of: kiwi.spark)
    #expect(there == nil)
    thread.caret = 2
    let off = thread.atPlace(of: vela.spark)
    #expect(off == nil)
  }

  @Test("M-f2: a session taken stands where the @ was, the caret past it and its space")
  func takeSession() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.draft = "ask @ve now"
    thread.caret = 7
    let place = try #require(thread.atPlace(of: vela.spark))
    let row = ChatAtSessionRow(
      id: "session:run-1", session: "run-1", agent: "agent-a", label: "Agent A", handle: "vibe-field",
      project: "vibe-field", word: .working)
    thread.take(row, at: place)
    #expect(thread.parts == [ChatDraftPart.text("ask "), .chip(Self.sessionChip), .text(" now")])
    #expect(thread.caret == 6)
    let after = thread.atPlace(of: vela.spark)
    #expect(after == nil)
  }

  @Test("M-f2: a tap outside folds the list and keeps the words, until the caret stands on another @")
  func foldHolds() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.draft = "@"
    thread.caret = 1
    thread.foldAt()
    thread.atMoved()
    let folded = thread.atPlace(of: vela.spark)
    #expect(folded == nil)
    #expect(thread.draft == "@")
    thread.draft = "x @"
    thread.caret = 3
    thread.atMoved()
    let open = thread.atPlace(of: vela.spark)
    #expect(open == ChatAtPlace(index: 0, at: 2, query: "", offset: 2))
  }

  @Test("M-f2 Q4: an agent taken opens its menu, a model chosen is its chip's, and the chip gone folds the menu")
  func agentMenu() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.draft = "@"
    thread.caret = 1
    let place = try #require(thread.atPlace(of: vela.spark))
    let row = ChatAtAgentRow(
      id: "agent:agent-a:native", agent: "agent-a", label: "Agent A",
      profile: ChatAtProfile(id: "native", name: "This Mac"), pill: "This Mac")
    await thread.take(row, at: place)
    let menu = try #require(thread.menu)
    #expect(menu.offset == 0)
    var modelId: String?
    for each in thread.menuRows(menu) {
      if case .model(let id?, _, _) = each {
        modelId = id
        break
      }
    }
    let id = try #require(modelId)
    thread.chooseModel(id)
    let chosen = try #require(thread.menu)
    let selected = chosen.chip.model?.selection?.modelId
    #expect(selected == id)
    let first = thread.parts.first
    #expect(first == ChatDraftPart.chip(.agent(chosen.chip)))
    thread.partsMoved()
    #expect(thread.menu == chosen)
    thread.parts = []
    thread.partsMoved()
    #expect(thread.menu == nil)
  }

  @Test("M-f2 Q3: @ reads the runs of the spark's own desktop, and says it is reading until the board is live")
  func atBoard() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    guard case .reading = feed.atBoard(of: vela.spark) else {
      Issue.record("the board was read before it was live")
      return
    }
    let row = try ChatFeedTests.row(spark: nil)
    feed.board([row], live: true)
    guard case .read(let runs) = feed.atBoard(of: vela.spark) else {
      Issue.record("the live board was not read")
      return
    }
    #expect(runs.count == (row.device == vela.spark.device ? 1 : 0))
  }

  // MARK: - HR-V7 (vfp-6b): the thread drawn from History

  /// One session's read, scripted: its socket's handlers, the stretches' rows asked, what closed.
  final class Session: ConversationSource {
    final class Socket: ConversationSubscription {
      var closed = false
      func close() { closed = true }
    }

    var handlers: TurnsSubscriptionHandlers?
    let socket = Socket()
    var rowAsks: [String] = []
    /// what each ask of a stretch's rows answers, in order; none left: an empty page
    var rowAnswers: [Result<TimelinePage, any Error>] = []
    var closed = false

    func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription {
      self.handlers = handlers
      return socket
    }
    func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage {
      throw CancellationError()
    }
    func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
      -> TimelinePage
    {
      rowAsks.append(cursor.map { "\(key) before \($0)" } ?? key)
      guard !rowAnswers.isEmpty else { return TimelinePage(entries: [], watermark: "w", cursor: nil) }
      return try rowAnswers.removeFirst().get()
    }
    func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data { Data() }
    func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage { throw CancellationError() }
    func playable(_ asset: AssetRef) throws -> PlayableMember { throw CancellationError() }
    func renew() async -> Bool { true }
    func close() { closed = true }
  }

  /// History's road on each desktop, scripted: every session it opened, and on which desktop.
  @MainActor
  final class Road {
    var opened: [String] = []
    var sessions: [String: Session] = [:]

    var road: ChatFeed.ConversationRoad {
      { device in
        { session in
          self.opened.append("\(device)/\(session)")
          let made = Session()
          self.sessions[session] = made
          return .success(made)
        }
      }
    }
  }

  /// A feed on the scripted door with History's road scripted, heard once.
  func heard(_ door: Door, road: Road) async -> ChatFeed {
    let feed = ChatFeed()
    feed.attach(door, home: Self.studio, conversation: road.road, names: [Self.studio: "studio", Self.loft: "loft"])
    for _ in 0..<200 where !(feed.reading.heard && feed.reading.needsHeard) {
      try? await Task.sleep(for: .milliseconds(10))
    }
    return feed
  }

  /// One run whose record names its session (S17): the thread's spine.
  static func spined(_ session: String) -> SparkTranscriptReading {
    let run = SparkTranscriptRun(runtimeRunId: "run-sp-7k2m9q4x", startedAt: "2026-11-06T09:00:00.000Z", fresh: true)
    let line: JSONValue = .object([
      "v": .int(1), "seq": .int(1), "mac": .string(String(repeating: "5b2e", count: 16)), "kind": .string("session"),
      "at": .string("2026-11-06T09:00:01.000Z"), "session": .string(session),
    ])
    return SparkTranscriptReading.of(runs: [run], raw: [run.runtimeRunId: [line]])
  }

  /// A turn of `session` as History's service sends it, with one stretch of three tools.
  static func turn(_ key: String, session: String) throws -> ConversationTurn {
    let json = """
      {"key":"\(key)","session_id":"\(session)","first_ordinal":10,"last_ordinal":14,"prompt":null,
       "parts":[{"kind":"run","run":{"first_ordinal":11,"last_ordinal":13,"tools":3,"mcp":[],"media":[]}}],
       "parts_omitted":0,"first_at":1762419661000,"last_at":1762419665000,"outcome":{"state":"finished"}}
      """
    return try JSONDecoder().decode(ConversationTurn.self, from: Data(json.utf8))
  }

  func settle(_ what: String, _ condition: @MainActor () -> Bool) async {
    for _ in 0..<500 where !condition() { try? await Task.sleep(for: .milliseconds(10)) }
    if !condition() { Issue.record("timed out waiting for \(what)") }
  }

  @Test("the thread reads its conversation by History's road on the spark's desktop: the spine's newest session first")
  func chainOnTheSparksDesktop() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.loft)
    #expect(thread.chain != nil)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.spined("s1")
    thread.follow()
    await settle("the session's read") { road.sessions["s1"]?.handlers != nil }
    #expect(road.opened == ["\(Self.loft)/s1"])
    thread.follow()
    #expect(road.opened.count == 1, "one read a session")
  }

  @Test("the demo door: a case's thread reads its golden's turns by the door's own History road, and draws them")
  func demoDoorDrawsItsCase() async throws {
    let golden = try #require(ChatFixtureDoor.threadGolden(ChatFixtureDoor.threadCase))
    let turns = try #require(golden["input"]?["turns"]?.objectValue)
    // the road answers each session with the turns the golden holds of it, and one it holds nothing of with none
    final class Heard { var keys: [String]? }
    let asked = turns.sorted(by: { $0.key < $1.key }) + [(key: "s-none", value: JSONValue.array([]))]
    for (session, held) in asked {
      let opened = await ChatFixtureDoor.conversationRoad(Self.studio)(session)
      guard case .success(let source) = opened else {
        Issue.record("\(session): refused")
        continue
      }
      let heard = Heard()
      let socket = source.subscribe(
        session, limit: 20, handlers: TurnsSubscriptionHandlers(onSnapshot: { heard.keys = $0.turns.map(\.key) }))
      await settle("\(session)'s turns") { heard.keys != nil }
      let wanted = (held.arrayValue ?? []).compactMap { $0["key"]?.stringValue }
      #expect(heard.keys == wanted, "\(session)")
      socket.close()
    }
    // the thread on the door, as the home attaches it under `-vf-mock`: no hold once the chain's turns are held
    let feed = ChatFeed()
    feed.attach(
      ChatFixtureDoor.shared, home: ChatFixtureDoor.home, conversation: ChatFixtureDoor.conversationRoad,
      names: ChatFixtureDoor.names)
    for _ in 0..<200 where !(feed.reading.heard && feed.reading.needsHeard) {
      try? await Task.sleep(for: .milliseconds(10))
    }
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: vela.spark.device)
    thread.follow()
    await settle("the case's turns drawn") { thread.model(vela, away: nil, now: 0).hold == nil }
    let rows = thread.model(vela, away: nil, now: 0).rows
    let drawn = rows.contains { item in
      guard case .answer(_, let session, _, _, _) = item else { return false }
      return turns.keys.contains(session)
    }
    #expect(drawn, "a reply of the case's turns is drawn")
    thread.close()
  }

  @Test("no spine from the keeping desktop: the place says it can't show this conversation, and Send still works")
  func noSpine() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.reading(you: nil)
    reader.writesSpine = false
    let hold = thread.model(vela, away: nil, now: 0).hold
    #expect(
      hold == .cannotShow(line: "studio can't show this conversation yet", under: "Update VibeField on studio."))
    #expect(road.opened.isEmpty)
    let sent = await thread.send(vela, away: nil, words: "Look at it")
    #expect(sent != nil)
    #expect(door.count(SparkSay.method) == 1)
  }

  @Test("nothing held and the desktop away: its hold says why, asleep or not answering, with the mark at rest")
  func awayHolds() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let asleep = ChatAway(device: Self.studio, name: "studio", standing: .asleep, carried: true)
    let held = thread.model(vela, away: asleep, now: 0)
    #expect(held.hold == .away(line: "studio is asleep", under: "Vela's conversation opens when it wakes."))
    let silent = ChatAway(device: Self.studio, name: "studio", standing: .silent, carried: true)
    let quiet = thread.model(vela, away: silent, now: 0).hold
    #expect(quiet == .away(line: "studio isn't answering", under: "Vela's conversation opens when it answers."))
    let words = ChatThreadView.holdWords(try #require(quiet))
    #expect(words.resting && words.sub == "Vela's conversation opens when it answers.")
  }

  @Test("held and then away: the thread stands as it last read, under the away line, and a redial holds its turns")
  func heldUnderAway() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.spined("s1")
    thread.follow()
    await settle("the session's read") { road.sessions["s1"]?.handlers != nil }
    let session = try #require(road.sessions["s1"])
    session.handlers?.onSnapshot?(([try Self.turn("t1", session: "s1")], "w", false, false))
    let live = thread.model(vela, away: nil, now: 0)
    #expect(live.hold == nil && !live.away)
    #expect(live.rows.contains { if case .run = $0 { true } else { false } })
    // the home's door goes: every read closes, and what the thread held stands under the away line
    feed.attach(nil, home: nil)
    thread.redial(device: Self.studio)
    #expect(session.closed && session.socket.closed)
    let away = ChatAway(device: Self.studio, name: "studio", standing: .silent, carried: true)
    let held = thread.model(vela, away: away, now: 0)
    #expect(held.hold == nil && held.away)
    #expect(held.rows == live.rows)
  }

  @Test("a send stands its bubble in the thread at the press, before the record or History has it")
  func sendStandsInTheThread() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.reading(you: nil)
    var standing = false
    door.atSay = {
      let rows = thread.model(vela, away: nil, now: 0).rows
      standing = rows.contains { if case .say(_, "Run the suite", _, _) = $0 { true } else { false } }
    }
    _ = await thread.send(vela, away: nil, words: "Run the suite")
    #expect(standing)
  }

  @Test("a stretch opened reads its rows once; leaving closes every read and keeps what was held")
  func stretchRowsOnce() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.spined("s1")
    thread.follow()
    await settle("the session's read") { road.sessions["s1"]?.handlers != nil }
    let session = try #require(road.sessions["s1"])
    session.handlers?.onSnapshot?(([try Self.turn("t1", session: "s1")], "w", false, false))
    await thread.openRun(key: "run:s1:t1:11", session: "s1", turn: "t1", first: 11, last: 13)
    await thread.openRun(key: "run:s1:t1:11", session: "s1", turn: "t1", first: 11, last: 13)
    #expect(session.rowAsks == ["t1"])
    #expect(thread.runRows["run:s1:t1:11"] == ChatRunRows())
    thread.close()
    #expect(session.closed && session.socket.closed)
    #expect(thread.chain == nil)
    #expect(thread.conversation.holds(["s1"]))
  }

  /// A row of a stretch as History's service sends it: one command the agent ran.
  static func toolRow(_ id: String, ordinal: Int64) throws -> TimelineEntry {
    let json = """
      {"timeline_id":"\(id)","session_id":"s1","ordinal":\(ordinal),
       "group":{"derivation":"native","id":"\(id)-cycle","kind":"agent_cycle"},
       "response":{"derivation":"native","id":"response-\(id)"},"block_index":0,"native_id":"native-\(id)",
       "parent_native_id":null,"parent_tool_native_id":null,"at":1764099970000,"model":null,"effort":null,
       "body":{"type":"tool_use","tool":{"correlation":{"derivation":"native_id","key":"toolu_\(id)"},
        "native":{"id":"toolu_\(id)","name":"Bash","namespace":null,"provider":null},
        "status":{"basis":"native_terminal_record","value":"succeeded"},
        "action":{"type":"shell","command":{"type":"inline","text":"pnpm test"},"cwd":null,"timeout_ms":null,
         "background":false,"outcome":null},"failure":null,"timing":null}},
       "usage":{"billed_pico_usd":null,"cache_read":null,"cache_write":null,"cache_write_1h":null,"input":null,
        "output":null,"requests":null,"route":null,"scope":"request","service_tier":null,"thinking":null,
        "web_searches":null},
       "provenance":{"agent_version":"2.1.240","src_cursor":7,"src_offset":82000}}
      """
    return try JSONDecoder().decode(TimelineEntry.self, from: Data(json.utf8))
  }

  @Test("a stretch's rows: reading, a read that failed said and asked again, and the earlier steps set above them")
  func stretchRowStates() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.spined("s1")
    thread.follow()
    await settle("the session's read") { road.sessions["s1"]?.handlers != nil }
    let session = try #require(road.sessions["s1"])
    session.handlers?.onSnapshot?(([try Self.turn("t1", session: "s1")], "w", false, false))
    let key = "run:s1:t1:11"
    let ran = ChatRunRow(words: "Ran a command", detail: "pnpm test")
    // the first read can't be had: the stretch says so, never a blank, and a press asks again
    session.rowAnswers = [
      .failure(RosettaError.unauthorized(reason: .wrongScope, message: "refused")),
      .success(TimelinePage(entries: [try Self.toolRow("r20", ordinal: 20)], watermark: "w", cursor: "c-1")),
      .failure(CancellationError()),
      .success(TimelinePage(entries: [try Self.toolRow("r12", ordinal: 12)], watermark: "w", cursor: nil)),
    ]
    await thread.openRun(key: key, session: "s1", turn: "t1", first: 11, last: 13)
    #expect(thread.runRows[key] == ChatRunRows(failed: true))
    await thread.retryRun(key: key, session: "s1", turn: "t1", first: 11, last: 13)
    // the newest page, with the rows before it still unread: "Earlier steps" stands above
    #expect(thread.runRows[key] == ChatRunRows(rows: [ran], cursor: "c-1"))
    // the earlier page can't be had: what is held stays, said failed, and the same press asks again
    await thread.earlierRun(key: key, session: "s1", turn: "t1", first: 11, last: 13)
    #expect(thread.runRows[key] == ChatRunRows(rows: [ran], cursor: "c-1", failed: true))
    await thread.retryRun(key: key, session: "s1", turn: "t1", first: 11, last: 13)
    #expect(thread.runRows[key] == ChatRunRows(rows: [ran, ran], cursor: nil))
    #expect(session.rowAsks == ["t1", "t1", "t1 before c-1", "t1 before c-1"])
    // opened again, nothing is read again
    await thread.openRun(key: key, session: "s1", turn: "t1", first: 11, last: 13)
    #expect(session.rowAsks.count == 4)
    thread.close()
  }

  // MARK: - HR-V5b (vfp-9): a reply as it arrives

  /// A turn of `session` holding one reply row at `ordinal`, as History's service sends it.
  static func replied(_ key: String, session: String, ordinal: Int64) throws -> ConversationTurn {
    let json = """
      {"key":"\(key)","session_id":"\(session)","first_ordinal":\(ordinal - 1),"last_ordinal":\(ordinal),"prompt":null,
       "parts":[{"kind":"reply","row":{"timeline_id":"r\(ordinal)","session_id":"\(session)","ordinal":\(ordinal),
        "group":{"derivation":"native","id":"g\(ordinal)","kind":"agent_cycle"},
        "response":{"derivation":"native","id":"resp-\(ordinal)"},"block_index":0,"native_id":"n\(ordinal)",
        "parent_native_id":null,"parent_tool_native_id":null,"at":1764099970000,"model":null,"effort":null,
        "body":{"type":"text","text":"The badge took its ink."},
        "usage":{"billed_pico_usd":null,"cache_read":null,"cache_write":null,"cache_write_1h":null,"input":null,
         "output":null,"requests":null,"route":null,"scope":"request","service_tier":null,"thinking":null,
         "web_searches":null},
        "provenance":{"agent_version":"2.1.240","src_cursor":7,"src_offset":82000}}}],
       "parts_omitted":0,"first_at":1762419661000,"last_at":1762419665000,"outcome":{"state":"open"}}
      """
    return try JSONDecoder().decode(ConversationTurn.self, from: Data(json.utf8))
  }

  static func partial(_ message: String, _ text: String, at: String) -> SparkTranscriptPartial {
    SparkTranscriptPartial(
      run: "run-sp-7k2m9q4x", message: message, turn: nil, turnAt: "2026-11-06T09:00:01.000Z", index: 0, text: text,
      at: at)
  }

  @Test("the reply as it arrives stands in Thinking…'s place, else at the foot above Catching up…, never doubled")
  func pageFoot() {
    let frame = ChatStreamFrame(Self.partial("msg_01", "The badge", at: "2026-11-06T09:00:02.000Z"))
    let preview = ChatStreamPreview(frame: frame, baseline: ChatStreamBaseline(nil), hidden: false)
    let hello: ChatThreadFlowItem = .day(key: "d1", words: "Today")
    let thinking: ChatThreadFlowItem = .thinking(key: "thinking", words: "Thinking…", lead: false)
    let catching: ChatThreadFlowItem = .catchingUp(key: "catching-up", words: "Catching up…")
    let growing = { (lead: Bool) in ChatPageRow.preview(run: "run-sp-7k2m9q4x", text: "The badge", lead: lead) }
    // none drawn: the thread's rows as they are
    let plain = ChatThreads.page([hello, thinking], preview: nil, latest: nil).map { $0.id }
    #expect(plain == ["d1", "thinking"])
    // in Thinking…'s place, with its lead
    let replaced = ChatThreads.page([hello, thinking], preview: preview, latest: nil)
    let replacedIds = replaced.map { $0.id }
    #expect(replacedIds == ["d1", "preview:run-sp-7k2m9q4x"])
    #expect(replaced.last == growing(false))
    // no Thinking…: at the foot, above Catching up…; its face leads while the newest turn holds no reply
    let footed = ChatThreads.page(
      [hello, catching], preview: preview, latest: ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: nil))
    let footedIds = footed.map { $0.id }
    #expect(footedIds == ["d1", "preview:run-sp-7k2m9q4x", "catching-up"])
    #expect(footed[1] == growing(true))
    let after = ChatThreads.page(
      [hello], preview: preview, latest: ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: 9, replies: 1))
    #expect(after.last == growing(false))
  }

  @Test("the thread draws the reader's growing reply until its row lands from History, then never again")
  func previewHandsOff() async throws {
    let door = Door()
    let road = Road()
    let feed = await heard(door, road: road)
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.studio)
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.spined("s1")
    thread.follow()
    await settle("the session's read") { road.sessions["s1"]?.handlers != nil }
    let session = try #require(road.sessions["s1"])
    // the newest turn holds its reply at 845: the baseline
    session.handlers?.onSnapshot?(([try Self.replied("t1", session: "s1", ordinal: 845)], "w", false, false))
    #expect(thread.latest == ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: 845, replies: 1))
    reader.stream = ChatThreadStreams.heard([:], Self.partial("msg_02", "Then the scrubber", at: "2026-11-06T09:00:03Z"))
    let now: Int64 = 1_762_419_700_000
    #expect(thread.preview(now: now)?.text == "Then the scrubber")
    // it grows
    reader.stream = ChatThreadStreams.heard(
      reader.stream, Self.partial("msg_02", "Then the scrubber took", at: "2026-11-06T09:00:04Z"))
    #expect(thread.preview(now: now)?.text == "Then the scrubber took")
    // the reply lands (a reply past the baseline): the render that draws the row draws no preview
    session.handlers?.onTurn?(try Self.replied("t1", session: "s1", ordinal: 846))
    #expect(thread.preview(now: now) == nil)
    // and the same message is never drawn again, whatever the view tells next
    reader.stream = ChatThreadStreams.heard(
      reader.stream, Self.partial("msg_02", "Then the scrubber took its", at: "2026-11-06T09:00:05Z"))
    #expect(thread.preview(now: now) == nil)
    thread.close()
  }

  @Test("S16 item 9: the thread reads when its spark's history was cleared, and its own run while it is alive")
  func threadSpark() async throws {
    let door = Door()
    let feed = await heard(door)
    let vela = try entry(Self.vela, in: entries(feed))
    let spark = ChatThread.threadSpark(of: vela)
    #expect(spark.historyClearedAt == vela.spark.historyClearedAt)
    #expect(spark.live == (vela.run?.monitorRow.alive == true ? vela.run?.runtimeRunId : nil))
    #expect(ChatThread.standing(nil) == .answering)
    let incompatible = ChatAway(device: Self.studio, name: "studio", standing: .incompatible, carried: true)
    #expect(ChatThread.standing(incompatible) == .silent)
  }

  // MARK: - HR-V7 (2026-11-30): History's service on the keeping desktop

  /// History's status on each desktop, pushed, scripted: the desktops asked, the last push's `heard`, the cancels.
  @MainActor
  final class Service {
    var asked: [String] = []
    var heard: (@MainActor (String?) -> Void)?
    var cancelled = 0

    var road: ChatFeed.ServiceRoad {
      { device, heard in
        self.asked.append(device)
        self.heard = heard
        return HistoryTailHandle { self.cancelled += 1 }
      }
    }
  }

  @Test("no session held: the thread hears History's service on the spark's desktop, says Not available while it does not serve, and lets the push go when it leaves")
  func serviceNotServing() async throws {
    let door = Door()
    let service = Service()
    let feed = ChatFeed()
    feed.attach(door, home: Self.studio, service: service.road, names: [Self.studio: "studio", Self.loft: "loft"])
    for _ in 0..<200 where !(feed.reading.heard && feed.reading.needsHeard) {
      try? await Task.sleep(for: .milliseconds(10))
    }
    let vela = try entry(Self.vela, in: entries(feed))
    let thread = ChatThread(spark: Self.vela, feed: feed)
    thread.open(device: Self.loft)
    await settle("the push asked") { service.heard != nil }
    #expect(service.asked == [Self.loft])
    let reader = try #require(door.readers.first?.reader)
    reader.reading = Self.reading(you: nil)
    func state() -> ChatThreadFlowItem? {
      thread.model(vela, away: nil, now: 0).rows.first { $0.key == "unavailable" }
    }
    #expect(state() == nil, "nothing heard yet: never a guess")
    service.heard?("unconfigured")
    #expect(
      state()
        == .unavailable(
          key: "unavailable", line: "Vela's conversation isn't available right now.", under: nil, resting: true))
    service.heard?("restarting")
    #expect(
      state()
        == .unavailable(
          key: "unavailable", line: "Vela's conversation isn't available right now.",
          under: "VibeField is restarting it.", resting: false))
    service.heard?("ready")
    #expect(state() == nil, "a session not named yet is an ordinary first turn")
    thread.open(device: Self.loft)
    #expect(service.asked.count == 1, "again is a no-op")
    thread.close()
    await settle("the push let go") { service.cancelled == 1 }
    #expect(service.cancelled == 1 && thread.service == nil)
    service.heard?("failed")
    #expect(thread.service == nil, "a frame after it left is not the thread's")
  }
}
