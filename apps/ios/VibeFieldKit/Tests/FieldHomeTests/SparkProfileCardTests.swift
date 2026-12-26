import FieldAgents
import FieldMesh
import FieldProduct
import Foundation
import SwiftUI
import Testing
import UIKit

@testable import FieldHome

/// SA-12 (2026-12-25; DESIGN.md §8 "The phone's Chat", ⋯) — the thread's ⋯ opens the spark's profile: the agent it
/// thinks with and, while its run is live, the model under it, then the acts ⋯'s menu held. It says what the spark is
/// and never what it is doing.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("SA-12: ⋯ opens a spark's profile, its agent and its live model, and the acts the menu held")
@MainActor
struct SparkProfileCardTests {
  /// The catalog as the home says it.
  static func catalog() throws -> AgentCatalog {
    let answer = try #require(ChatFixtureDoor.fixture("agent-catalog.valid"))
    return AgentCatalog(try AgentCatalogResult(json: answer))
  }

  /// Vela of the merged list, whose record names a model by its id, over `rows`. Her session is `live` by the record.
  static func vela(_ rows: [AgentRemoteRow], live: Bool = true, agent: String? = nil) throws -> SparkEntry {
    let list = try #require(ChatFixtureDoor.fixture("compose-sparks-list.merged"))
    guard case .object(var fields)? = list["sparks"]?.arrayValue?.first,
      case .object(var session)? = fields["session"], fields["modelSelection"]?["modelId"] != nil
    else { throw HomeFixture.MissingFixture(name: "compose-sparks-list.merged") }
    session["live"] = .bool(live)
    fields["session"] = .object(session)
    if let agent { fields["agent"] = .string(agent) }
    let spark = try SparkSummary(json: .object(fields))
    return try #require(SparkEntries.entries(sparks: [spark], rows: rows, items: []).first)
  }

  // MARK: - What it says

  @Test("while its run is live it says the agent by the catalog's label, the run's model, and Open its pane")
  func live() throws {
    let entry = try Self.vela([ChatFeedTests.row(spark: ChatThreadTests.vela)])
    let profile = SparkProfile(entry, catalog: try Self.catalog())
    #expect(profile.agent == entry.spark.agent)
    #expect(profile.label == "Claude Code")
    #expect(profile.model == "Opus 5.5")
    #expect(profile.acts == [.openPane])
    #expect(SparkProfileCard.words(.openPane) == "Open its pane")
    #expect(SparkProfileWords.open == "Its profile")
    #expect(SparkProfileWords.card(entry.spark.name) == "Vela's profile")
  }

  @Test("asleep it says the agent alone and offers Wake, though the run that ended still stands on the board")
  func asleep() throws {
    let ended = try ChatFeedTests.row(spark: ChatThreadTests.vela, alive: false)
    try #require(ended.monitorRow.model == "Opus 5.5")
    let profile = SparkProfile(try Self.vela([ended], live: false), catalog: try Self.catalog())
    #expect(profile.label == "Claude Code")
    #expect(profile.model == nil, "a run that has ended has no model to say")
    #expect(profile.acts == [.wake])
    #expect(SparkProfileCard.words(.wake) == "Wake")
  }

  @Test("awake with no run on the board, it says the agent alone and offers nothing: never the chosen model's id")
  func noRun() throws {
    let entry = try Self.vela([])
    try #require(entry.awake && entry.run == nil)
    let profile = SparkProfile(entry, catalog: try Self.catalog())
    #expect(profile.label == "Claude Code")
    #expect(profile.model == nil)
    #expect(profile.acts.isEmpty)
  }

  @Test("an agent the catalog doesn't list, or that no catalog has named yet, is said by its id")
  func unlisted() throws {
    let entry = try Self.vela([], agent: "newcomer")
    let listed = SparkProfile(entry, catalog: try Self.catalog())
    #expect(listed.label == "newcomer")
    let early = SparkProfile(try Self.vela([]), catalog: .empty)
    #expect(early.label == early.agent)
  }

  // MARK: - The card

  static func size(_ profile: SparkProfile, room: CGFloat) -> CGSize {
    let card = SparkProfileCard(
      profile: profile, catalog: .empty, name: "Vela", busy: false, onAct: { _ in }, onClose: {})
    return UIHostingController(rootView: card).sizeThatFits(in: CGSize(width: room, height: 2000))
  }

  @Test("the card is 232 wide, a longer line widens it, and past the page's sides that line is cut")
  func width() throws {
    let catalog = try Self.catalog()
    // the page less 16 at each side
    let room = HostedPage.width - 2 * ChatThreadView.side
    let alone = Self.size(SparkProfile(try Self.vela([]), catalog: catalog), room: room)
    #expect(alone == CGSize(width: 232, height: 66), "one line of 46, padded 10")
    let awake = SparkProfile(try Self.vela([ChatFeedTests.row(spark: ChatThreadTests.vela)]), catalog: catalog)
    let withAct = Self.size(awake, room: room)
    #expect(withAct.width == 232)
    // a half point may be rounded up to a pixel
    #expect(abs(withAct.height - (66 + 4 + 0.5 + 4 + 46)) < 1, "then a hairline and the act's row, 4 apart")
    func labelled(_ label: String) throws -> CGSize {
      let named = AgentCatalogEntry(id: AgentProvider(rawValue: awake.agent), label: label, status: "supported")
      return Self.size(SparkProfile(try Self.vela([]), catalog: AgentCatalog(entries: [named])), room: room)
    }
    let longer = try labelled("An agent with a long label")
    #expect(longer.width > 232 && longer.width < room)
    #expect(longer.height == alone.height)
    let cut = try labelled(String(repeating: "a label that never ends ", count: 5))
    #expect(cut == CGSize(width: room, height: alone.height), "cut, never wrapped, inside the page's sides")
  }

  @Test("the agent's mark is the one its catalog row names, and a letter where no row and no drawing does")
  func mark() throws {
    let claude = try Self.vela([]).spark.agent
    func row(mark: String?) -> AgentCatalog {
      let row = AgentCatalogEntry(
        id: AgentProvider(rawValue: "newcomer"), label: "Newcomer", status: "supported", mark: mark)
      return AgentCatalog(entries: [row])
    }
    func drawn(_ agent: String, _ catalog: AgentCatalog) throws -> PinPicture {
      // one label for all, so two pictures differ by the mark alone
      let entry = try Self.vela([], agent: agent)
      let named = AgentCatalogEntry(id: AgentProvider(rawValue: agent), label: "The agent", status: "supported")
      let profile = SparkProfile(entry, catalog: AgentCatalog(entries: [named]))
      let line = SparkProfileThinks(profile: profile, catalog: catalog)
        .background(Color.white)
        .environment(\.colorScheme, .light)
      return try PinPicture(try #require(ImageRenderer(content: line).cgImage))
    }
    let own = try drawn(claude, .empty)
    let named = try drawn("newcomer", row(mark: claude))
    let letter = try drawn("newcomer", row(mark: nil))
    #expect(named == own, "the drawing its row names")
    #expect(letter != own)
  }

  // MARK: - The thread that opens it

  @Test("a thread asks the home for the catalog's labels as it opens, whichever desktop keeps the spark")
  func asksForTheLabels() async throws {
    let door = ChatThreadTests.Door()
    let thread = ChatThreadTests()
    let feed = await thread.heard(door)
    let kiwi = try thread.entry(ChatThreadTests.kiwi, in: try thread.entries(feed))
    // the loft's, whose own profiles this phone never reads
    try #require(!feed.isHome(kiwi.spark))
    #expect(door.count("agent.catalog") == 0)
    let page = NavigationStack { ChatThreadView(entry: kiwi, feed: feed, away: nil, onOpenPane: { _ in }) }
    let shown = try await HostedPage.show(page) { _ in door.count("agent.catalog") > 0 }
    defer { shown.close() }
    #expect(door.count("agent.catalog") == 1)
  }

  @Test("labels the home could not say are asked for again as the next thread opens, once, and never between")
  func asksAgain() async throws {
    let door = ChatThreadTests.Door()
    // refused, then unreadable, then said
    let said = try #require(ChatFixtureDoor.fixture("agent-catalog.valid"))
    door.catalogs = [.failure(ChatThreadTests.lost), .success(.null), .success(said)]
    let thread = ChatThreadTests()
    let feed = await thread.heard(door)
    let kiwi = try thread.entry(ChatThreadTests.kiwi, in: try thread.entries(feed))
    func opened() async throws -> String {
      let asked = door.count("agent.catalog")
      let page = NavigationStack { ChatThreadView(entry: kiwi, feed: feed, away: nil, onOpenPane: { _ in }) }
      let shown = try await HostedPage.show(page) { _ in door.count("agent.catalog") > asked }
      // the queue moves while the thread stands: that asks for no labels
      let queues = door.count("needs.list")
      feed.refresh()
      try await shown.until { door.count("needs.list") > queues }
      try await Task.sleep(for: .milliseconds(100))
      shown.close()
      return SparkProfile(kiwi, catalog: feed.agents).label
    }
    let first = try await opened()
    #expect(first == kiwi.spark.agent)
    #expect(door.count("agent.catalog") == 1)
    let second = try await opened()
    #expect(second == kiwi.spark.agent)
    #expect(door.count("agent.catalog") == 2)
    let third = try await opened()
    #expect(third == "Claude Code")
    #expect(door.count("agent.catalog") == 3)
    // said, they are the door's for good
    feed.wantLabels(again: true)
    try await Task.sleep(for: .milliseconds(100))
    #expect(door.count("agent.catalog") == 3)
  }
}

/// SA-12 (2026-12-26) — what a press does, on the thread's own page in a window: the card ⋯ opens, its acts, and what
/// folds it. A touch outside the card is SwiftUI's own gesture, which nothing here can send.
@Suite("SA-12: a press on ⋯, on the card's acts and on the head's Wake", .serialized, .elementsRead)
@MainActor
struct SparkProfilePressTests {
  final class Panes {
    var opened: [String] = []
  }

  /// The thread of `entry`, or of Vela over her own live run, shown with ⋯ standing.
  static func shown(_ door: ChatThreadTests.Door, _ panes: Panes, entry: SparkEntry? = nil) async throws -> HostedPage {
    let thread = ChatThreadTests()
    let feed = await thread.heard(door)
    let vela = try entry ?? thread.entry(ChatThreadTests.vela, in: try thread.entries(feed))
    let page = NavigationStack {
      ChatThreadView(entry: vela, feed: feed, away: nil, onOpenPane: { panes.opened.append($0.runtimeRunId) })
    }
    return try await HostedPage.show(page) { $0.element(SparkProfileWords.open) != nil }
  }

  static func stands(_ page: HostedPage) -> Bool { page.element(SparkProfileWords.card("Vela")) != nil }

  @Test("⋯ opens the card, and ⋯ again folds it")
  func opens() async throws {
    let page = try await Self.shown(ChatThreadTests.Door(), Panes())
    defer { page.close() }
    #expect(!Self.stands(page))
    #expect(page.press(SparkProfileWords.open))
    try await page.until { Self.stands(page) }
    #expect(Self.stands(page))
    let more = page.element(SparkProfileWords.open)?.accessibilityValue
    #expect(more == "open")
    #expect(page.press(SparkProfileWords.open))
    try await page.until { !Self.stands(page) }
    #expect(!Self.stands(page))
  }

  @Test("Open its pane opens the spark's own run, once, and folds the card")
  func opensItsPane() async throws {
    let panes = Panes()
    let page = try await Self.shown(ChatThreadTests.Door(), panes)
    defer { page.close() }
    #expect(page.press(SparkProfileWords.open))
    try await page.until { Self.stands(page) }
    #expect(page.press(ChatThreadWords.openPane))
    try await page.until { !Self.stands(page) }
    #expect(!Self.stands(page))
    #expect(panes.opened == ["run-\(ChatThreadTests.vela)"])
  }

  @Test("VoiceOver's escape folds the card, and does nothing more")
  func escapes() async throws {
    let panes = Panes()
    let page = try await Self.shown(ChatThreadTests.Door(), panes)
    defer { page.close() }
    #expect(page.press(SparkProfileWords.open))
    try await page.until { Self.stands(page) }
    let escaped = page.element(SparkProfileWords.card("Vela"))?.accessibilityPerformEscape()
    #expect(escaped == true)
    try await page.until { !Self.stands(page) }
    #expect(!Self.stands(page))
    #expect(panes.opened.isEmpty)
  }

  @Test("asleep, Wake in the card and Wake in the head each wake it once, and fold the card", arguments: [true, false])
  func wakes(inTheCard: Bool) async throws {
    let door = ChatThreadTests.Door()
    let page = try await Self.shown(door, Panes(), entry: try SparkProfileCardTests.vela([], live: false))
    defer { page.close() }
    #expect(page.press(SparkProfileWords.open))
    try await page.until { Self.stands(page) }
    let wakes = page.elements(ChatWords.wake).sorted { $0.accessibilityFrame.minY < $1.accessibilityFrame.minY }
    let head = try #require(wakes.first)
    let row = try #require(wakes.last)
    #expect(head.accessibilityFrame.maxY <= row.accessibilityFrame.minY, "the head's stands over the card's")
    #expect((inTheCard ? row : head).accessibilityActivate())
    try await page.until { !Self.stands(page) && door.count("compose.sparks.open") > 0 }
    #expect(!Self.stands(page))
    #expect(door.count("compose.sparks.open") == 1)
  }

  @Test("⋯ folds @'s box, and keeps what was typed")
  func foldsTheBox() async throws {
    let page = try await Self.shown(ChatThreadTests.Door(), Panes())
    defer { page.close() }
    let field = try #require(page.field)
    // the box is a scroll view of its own over the page, whose rows no element here says
    let before = page.scrolls.count
    field.becomeFirstResponder()
    field.insertText("@")
    try await page.until { page.scrolls.count > before }
    #expect(page.scrolls.count == before + 1, "@'s box stands")
    #expect(page.press(SparkProfileWords.open))
    try await page.until { Self.stands(page) && page.scrolls.count == before }
    #expect(Self.stands(page))
    #expect(page.scrolls.count == before, "and is folded")
    #expect(field.text == "@")
  }
}
