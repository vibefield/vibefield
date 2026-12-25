import FieldDesign
import FieldHistory
import Foundation
import Testing

@testable import FieldHome
@testable import FieldProduct

/// IOS-12b (PC-L2, PC-L4; §9 "Chat on the phone") — Chat's feed and its words. The feed asks the home for both lists
/// with `scope: "mesh"` and asks again only when something moved (a door handed over, the board's live sparks, a
/// needs or a sparks frame, a wake), never on a timer; a desktop that did not answer keeps its last word.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("Chat's feed asks the home, and its words say what is true")
@MainActor
struct ChatFeedTests {
  /// A door that answers the contracts' merged lists (the demo door's own copies) and records every ask.
  final class Door: ChatDoor {
    var calls: [(method: String, params: JSONValue?)] = []
    var watched: [(method: String, params: JSONValue?)] = []
    var frames: [(method: String, device: String?, say: @MainActor (JSONValue) -> Void)] = []
    var held: [Watch] = []
    var sparks: JSONValue? = ChatFixtureDoor.fixture("compose-sparks-list.merged")
    var needs: JSONValue? = ChatFixtureDoor.fixture("needs-list.merged")
    /// The methods no desktop here knows: refused, as an older fieldd refuses them.
    var unknown: Set<String> = []
    /// Each watch says what its desktop holds as it opens, before its answer, as the home's client hands it on.
    var saysAtOpen = false
    /// What the sparks' list waits for before its answer, and a watch before its own.
    var beforeList: @MainActor () async -> Void = {}
    var beforeWatch: @MainActor (_ device: String?) async -> Void = { _ in }
    /// The sparks' lists asked for and not yet answered, now and at most.
    var listsOut = 0
    var mostListsOut = 0

    final class Watch: ChatWatch {
      var cancelled = false
      func cancel() { cancelled = true }
    }

    func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
      calls.append((method, params))
      switch method {
      case "compose.sparks.list":
        listsOut += 1
        mostListsOut = max(mostListsOut, listsOut)
        await beforeList()
        listsOut -= 1
        return sparks ?? .null
      case "needs.list": return needs ?? .null
      // IOS-12f — New spark's asks: the home lists no agent and no profile, an agent's picker has no catalog, and the
      // hatch answers the merged list's first spark
      case "agent.providers": return .object(["providers": .array([])])
      case "agents.profileSets.list": return .object(["sets": .array([])])
      case "agent.models": return .object(["provider": params?["provider"] ?? .null, "refreshing": .bool(false)])
      case "compose.sparks.hatch": return .object(["spark": sparks?["sparks"]?.arrayValue?.first ?? .null])
      default: return .object(["spark": .object([:])])
      }
    }

    func watch(
      _ method: String, params: JSONValue?, onFrame: @escaping @MainActor (JSONValue) -> Void
    ) async throws -> any ChatWatch {
      watched.append((method, params))
      if unknown.contains(method) {
        throw FieldProductError(kind: "NOT_FOUND", message: "method not found", code: -32601)
      }
      let device = params?["device"]?.stringValue
      await beforeWatch(device)
      frames.append((method, device, onFrame))
      if saysAtOpen { onFrame(.object([:])) }
      let watch = Watch()
      held.append(watch)
      return watch
    }

    func count(_ method: String) -> Int { calls.filter { $0.method == method }.count }

    /// Every watch asked for, by its method and its desktop, in name order.
    var asked: [String] {
      watched.map { "\($0.method) \($0.params?["device"]?.stringValue ?? "home")" }.sorted()
    }

    /// The watches that were answered and are not let go, said the same way.
    var standing: [String] {
      zip(frames, held).compactMap { frame, watch in
        watch.cancelled ? nil : "\(frame.method) \(frame.device ?? "home")"
      }.sorted()
    }

    /// A frame of `method` from one desktop (nil: the home).
    func say(_ method: String, on device: String? = nil, _ payload: JSONValue = .object([:])) {
      for frame in frames where frame.method == method && frame.device == device { frame.say(payload) }
    }

    func reader(spark: String, device: String?, whole: Bool, held: SparkTranscriptReading) -> any ChatThreadReader {
      ChatThreadTests.Reader(held)
    }
  }

  /// What Chat watches while the home and the loft answer: the queue and the sparks of each, once (`Door.asked`).
  static let everyWatch = [
    "compose.sparks.subscribe dev-01HQ9S7XZ2", "compose.sparks.subscribe home",
    "needs.subscribe dev-01HQ9S7XZ2", "needs.subscribe home",
  ]

  /// Until `done` holds, or two seconds.
  func settle(_ done: () -> Bool) async {
    for _ in 0..<200 where !done() {
      try? await Task.sleep(for: .milliseconds(10))
    }
  }

  /// The witness's idle home agent (`run-h-turn`, on dev-01HQ9S7UD1), as a spark's own run or no spark's.
  static func row(spark: String?, alive: Bool = true) throws -> AgentRemoteRow {
    let open = try HomeFixture.json("agent-remote-mesh-open.witness")
    let rows = open["devices"]?.arrayValue?.first?["snapshot"]?["rows"]?.arrayValue ?? []
    let turn = try #require(rows.first { $0["runtimeRunId"]?.stringValue == "run-h-turn" })
    guard case .object(var fields) = turn, case .object(var monitor)? = fields["monitorRow"] else {
      throw HomeFixture.MissingFixture(name: "run-h-turn")
    }
    fields["runtimeRunId"] = .string("run-\(spark ?? "plain")")
    if let spark { fields["spark"] = .string(spark) }
    monitor["alive"] = .bool(alive)
    fields["monitorRow"] = .object(monitor)
    return try AgentRemoteRow(json: .object(fields))
  }

  @Test("a door handed over asks both lists of every desktop, and watches the queue and the sparks of each (SA-11)")
  func attach() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    await settle { feed.reading.heard && !feed.reading.items.isEmpty }
    let asked = door.calls.map { $0.method }.sorted()
    #expect(asked == ["compose.sparks.list", "needs.list"])
    let params = door.calls.map { $0.params }
    #expect(params.allSatisfy { $0 == .object(["scope": .string("mesh")]) })
    let names = feed.reading.sparks.map { $0.name }
    #expect(names == ["Vela", "Kiwi"])
    #expect(feed.reading.items.count == 2)
    #expect(feed.reading.connected)
    // the home's own, and the loft's (it answered; mini sleeps), each watched through the home
    await settle { door.held.count == 4 }
    #expect(door.asked == Self.everyWatch)
    // the same door again asks nothing
    feed.attach(door, home: "dev-01HQ9S7UD1")
    #expect(door.calls.count == 2)
    #expect(door.asked == Self.everyWatch)
    // no door: every watch is let go
    #expect(door.held.allSatisfy { !$0.cancelled })
    feed.attach(nil, home: nil)
    #expect(door.held.allSatisfy { $0.cancelled })
  }

  @Test("the list is asked again when a spark's live run appears or leaves, never for the rest of the board")
  func boardKey() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    await settle { feed.reading.heard }
    let before = door.count("compose.sparks.list")
    let plain = try Self.row(spark: nil)
    feed.board([plain])
    #expect(door.count("compose.sparks.list") == before)
    let vela = try Self.row(spark: "sp-7k2m9q4x")
    feed.board([plain, vela])
    await settle { door.count("compose.sparks.list") == before + 1 }
    #expect(door.count("compose.sparks.list") == before + 1)
    // the same live sparks: nothing
    feed.board([vela])
    #expect(door.count("compose.sparks.list") == before + 1)
    // its run ended: asked again
    feed.board([try Self.row(spark: "sp-7k2m9q4x", alive: false)])
    await settle { door.count("compose.sparks.list") == before + 2 }
    #expect(door.count("compose.sparks.list") == before + 2)
    #expect(ChatFeed.liveSparkKey([vela, plain]) == "dev-01HQ9S7UD1/sp-7k2m9q4x")
  }

  @Test("a needs frame asks the merged queue again; a wake asks its spark's desktop, then both lists")
  func framesAndWake() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    await settle { feed.reading.heard && door.held.count == 4 }
    let needsBefore = door.count("needs.list")
    let sparksBefore = door.count("compose.sparks.list")
    door.say("needs.subscribe", .object(["items": .array([])]))
    await settle { door.count("needs.list") > needsBefore }
    #expect(door.count("needs.list") == needsBefore + 1)
    #expect(door.count("compose.sparks.list") == sparksBefore)

    let kiwi = try #require(feed.reading.sparks.last)
    try await feed.wake(kiwi)
    let open = door.calls.first { $0.method == "compose.sparks.open" }
    let openParams = open?.params
    #expect(openParams == .object(["spark": .string("sp-9q2wloft1"), "device": .string("dev-01HQ9S7XZ2")]))
    await settle { door.count("compose.sparks.list") >= 2 }
    #expect(door.count("compose.sparks.list") >= 2)
  }

  // MARK: - SA-11 (2026-12-24): a desktop's sparks as they change

  static let loft = "dev-01HQ9S7XZ2"

  /// The contracts' merged list with these sparks pinned, by id. With `desktops`, how each answered: one that did not
  /// has no row in it, as in the home's own merge.
  static func listed(pins: [String: String] = [:], desktops: [String: String]? = nil) throws -> JSONValue {
    let name = "compose-sparks-list.merged"
    guard case .object(var fields)? = ChatFixtureDoor.fixture(name), let sparks = fields["sparks"]?.arrayValue else {
      throw HomeFixture.MissingFixture(name: name)
    }
    fields["sparks"] = .array(
      sparks.compactMap { spark in
        guard case .object(var each) = spark, let id = each["id"]?.stringValue else { return spark }
        if let word = desktops?[each["device"]?.stringValue ?? ""], word != "answered" { return nil }
        if let at = pins[id] { each["pinnedAt"] = .string(at) }
        return .object(each)
      })
    if let desktops {
      fields["desktops"] = .array(
        desktops.sorted { $0.key < $1.key }.map { .object(["device": .string($0.key), "state": .string($0.value)]) })
    }
    return .object(fields)
  }

  /// The pinned sparks of the feed's reading, by name, in their order.
  func pins(_ feed: ChatFeed) -> [String] {
    let entries = SparkEntries.entries(sparks: feed.reading.sparks, rows: [], items: [])
    return SparkEntries.pinned(entries).map { $0.spark.name }
  }

  @Test("SA-11: a pin made on any desktop is read at that desktop's frame, by one ask of the merged list")
  func hearsAPin() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { feed.reading.heard && door.held.count == 4 }
    #expect(pins(feed).isEmpty)
    let needsBefore = door.count("needs.list")
    // Vela is pinned on studio, the home
    let velas = [ChatNeedsTests.vela: "2026-12-24T09:12:40.318Z"]
    door.sparks = try Self.listed(pins: velas)
    door.say("compose.sparks.subscribe")
    await settle { !pins(feed).isEmpty }
    #expect(pins(feed) == ["Vela"])
    #expect(door.count("compose.sparks.list") == 2)
    // then Kiwi on the loft, which says so itself
    let both = velas.merging(["sp-9q2wloft1": "2026-12-24T09:13:02.551Z"]) { first, _ in first }
    door.sparks = try Self.listed(pins: both)
    door.say("compose.sparks.subscribe", on: Self.loft)
    await settle { pins(feed).count == 2 }
    #expect(pins(feed) == ["Vela", "Kiwi"])
    #expect(door.count("compose.sparks.list") == 3)
    #expect(door.count("needs.list") == needsBefore)
    // the loft falls asleep: its pin stands with its spark, as it last said (PC-L4)
    door.sparks = try Self.listed(pins: velas, desktops: [ChatFixtureDoor.home: "answered", Self.loft: "asleep"])
    feed.refresh()
    await settle { feed.reading.away == [Self.loft] }
    #expect(feed.reading.away == [Self.loft])
    #expect(pins(feed) == ["Vela", "Kiwi"])
  }

  @Test("SA-11: a desktop whose fieldd has no sparks stream refuses it, and Chat reads both lists as it did")
  func noSparksStream() async throws {
    let feed = ChatFeed()
    let door = Door()
    door.unknown = ["compose.sparks.subscribe"]
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { feed.reading.heard && feed.reading.needsHeard && Set(door.asked) == Set(Self.everyWatch) }
    #expect(Set(door.asked) == Set(Self.everyWatch))
    let names = feed.reading.sparks.map { $0.name }
    #expect(names == ["Vela", "Kiwi"])
    #expect(feed.reading.failure == nil)
    #expect(door.count("compose.sparks.list") == 1)
    // both queues are watched still, and heard
    await settle { door.held.count == 2 }
    #expect(door.held.count == 2)
    let needsBefore = door.count("needs.list")
    door.say("needs.subscribe", on: Self.loft)
    await settle { door.count("needs.list") > needsBefore }
    #expect(door.count("needs.list") == needsBefore + 1)
    // both updated: a refused watch is asked for again as the next list lands
    door.unknown = []
    feed.refresh()
    await settle { door.held.count == 4 }
    let watching = door.frames.map { "\($0.method) \($0.device ?? "home")" }.sorted()
    #expect(watching == Self.everyWatch)
  }

  @Test("SA-11: the merged list is asked one at a time: one more answers every desktop whose watches open meanwhile")
  func asksTogether() async throws {
    for others in [1, 2, 5] {
      let feed = ChatFeed()
      let door = Door()
      let gate = ChatNeedsTests.Gate()
      var desktops = [ChatFixtureDoor.home: "answered"]
      for n in 1...others { desktops["dev-other-\(n)"] = "answered" }
      door.sparks = try Self.listed(desktops: desktops)
      door.saysAtOpen = true
      door.beforeList = { await gate.wait() }
      feed.attach(door, home: ChatFixtureDoor.home)
      // the home's sparks said as their watch opened, with the first ask on its way: no second beside it
      await settle { door.held.count == 2 && door.listsOut == 1 }
      #expect(door.count("compose.sparks.list") == 1, "\(others) others")
      gate.open()
      // answered, the others' watches open and each says its own, with the second ask on its way
      await settle { door.held.count == 2 + 2 * others && door.count("compose.sparks.list") == 2 }
      #expect(door.count("compose.sparks.list") == 2, "\(others) others")
      gate.open()
      // and one more for all of them
      await settle { door.count("compose.sparks.list") == 3 }
      gate.open()
      await settle { door.listsOut == 0 }
      try? await Task.sleep(for: .milliseconds(50))
      #expect(door.count("compose.sparks.list") == 3, "\(others) others")
      #expect(door.mostListsOut == 1, "\(others) others")
      #expect(door.watched.count == 2 + 2 * others, "\(others) others")
    }
  }

  @Test("SA-11: a desktop whose watches open with no ask on its way costs one more, and a pin made by then is read")
  func opensLate() async throws {
    let feed = ChatFeed()
    let door = Door()
    let gate = ChatNeedsTests.Gate()
    door.saysAtOpen = true
    door.beforeWatch = { device in if device != nil { await gate.wait() } }
    feed.attach(door, home: ChatFixtureDoor.home)
    // two asks have landed, the second for what the home's watch said as it opened; the loft's two are still opening
    await settle { door.watched.count == 4 && door.count("compose.sparks.list") == 2 && door.listsOut == 0 }
    try? await Task.sleep(for: .milliseconds(20))
    #expect(door.count("compose.sparks.list") == 2)
    // Kiwi is pinned there before they open
    door.sparks = try Self.listed(pins: ["sp-9q2wloft1": "2026-12-24T09:13:02.551Z"])
    gate.open()
    await settle { !pins(feed).isEmpty }
    #expect(pins(feed) == ["Kiwi"])
    try? await Task.sleep(for: .milliseconds(20))
    #expect(door.count("compose.sparks.list") == 3)
    #expect(door.mostListsOut == 1)
  }

  @Test("SA-11: a list that lands while a desktop's watches are still opening opens no second ones")
  func opensOnce() async throws {
    let feed = ChatFeed()
    let door = Door()
    let gate = ChatNeedsTests.Gate()
    door.beforeWatch = { device in if device != nil { await gate.wait() } }
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { door.watched.count == 4 }
    // the loft's two are asked for and not answered yet, and two more lists land
    for asked in 2...3 {
      feed.refresh()
      await settle { door.count("compose.sparks.list") == asked && door.listsOut == 0 }
      try? await Task.sleep(for: .milliseconds(20))
    }
    #expect(door.count("compose.sparks.list") == 3)
    #expect(door.asked == Self.everyWatch)
    // open now, and held through the next list
    gate.open()
    await settle { door.held.count == 4 }
    feed.refresh()
    await settle { door.count("compose.sparks.list") == 4 && door.listsOut == 0 }
    try? await Task.sleep(for: .milliseconds(20))
    #expect(door.asked == Self.everyWatch)
    #expect(door.held.count == 4 && door.held.allSatisfy { !$0.cancelled })
  }

  @Test("SA-11: what moves while an ask is on its way is asked for once more, though that ask fails")
  func asksAfterAFailure() async throws {
    let feed = ChatFeed()
    let door = Door()
    let gate = ChatNeedsTests.Gate()
    let list = door.sparks
    door.sparks = nil
    door.beforeList = { await gate.wait() }
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { door.held.count == 2 && door.listsOut == 1 }
    door.say("compose.sparks.subscribe")
    door.say("compose.sparks.subscribe")
    gate.open()
    await settle { door.count("compose.sparks.list") == 2 }
    #expect(!feed.reading.heard && feed.reading.failure != nil)
    door.sparks = list
    gate.open()
    await settle { feed.reading.heard }
    #expect(feed.reading.heard && feed.reading.failure == nil)
    #expect(door.count("compose.sparks.list") == 2)
  }

  @Test("SA-11: a new door is asked at once, whatever the old one still owes, and the old one's answer is not read")
  func newDoorMidAsk() async throws {
    let feed = ChatFeed()
    let old = Door()
    let gate = ChatNeedsTests.Gate()
    old.beforeList = { await gate.wait() }
    feed.attach(old, home: ChatFixtureDoor.home)
    await settle { old.held.count == 2 && old.listsOut == 1 }
    old.say("compose.sparks.subscribe")
    let next = Door()
    next.sparks = ChatFixtureDoor.fixture("compose-sparks-list.pinned")
    feed.attach(next, home: ChatFixtureDoor.home)
    await settle { feed.reading.heard }
    #expect(pins(feed) == ["Vela", "Juno"])
    gate.open()
    await settle { old.listsOut == 0 }
    try? await Task.sleep(for: .milliseconds(50))
    #expect(pins(feed) == ["Vela", "Juno"])
    #expect(old.count("compose.sparks.list") == 1)
    #expect(next.count("compose.sparks.list") == 1)
  }

  @Test("SA-11: a new door is watched at once, and the old one's watches still opening are let go as they land")
  func newDoorMidWatch() async throws {
    let feed = ChatFeed()
    let old = Door()
    let next = Door()
    let oldGate = ChatNeedsTests.Gate()
    let nextGate = ChatNeedsTests.Gate()
    old.beforeWatch = { _ in await oldGate.wait() }
    next.beforeWatch = { _ in await nextGate.wait() }
    feed.attach(old, home: ChatFixtureDoor.home)
    await settle { old.watched.count == 4 }
    feed.attach(next, home: ChatFixtureDoor.home)
    await settle { next.watched.count == 4 }
    #expect(next.asked == Self.everyWatch)
    // the old door answers first, and none of its watches is kept
    oldGate.open()
    await settle { old.held.count == 4 && old.standing.isEmpty }
    nextGate.open()
    await settle { next.held.count == 4 }
    try? await Task.sleep(for: .milliseconds(20))
    #expect(old.held.count == 4 && old.standing.isEmpty)
    #expect(next.standing == Self.everyWatch)
  }

  @Test("SA-11: a home lost and found again while its watches are still opening is watched once for each")
  func sameDoorMidWatch() async throws {
    let feed = ChatFeed()
    let door = Door()
    let gate = ChatNeedsTests.Gate()
    door.beforeWatch = { _ in await gate.wait() }
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { door.watched.count == 4 }
    feed.attach(nil, home: nil)
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { door.watched.count == 8 }
    gate.open()
    await settle { door.held.count == 8 && door.standing.count == 4 }
    #expect(door.held.count == 8)
    #expect(door.standing == Self.everyWatch)
  }

  @Test("SA-11: under -vf-mock the demo door admits the two watches Chat opens, and refuses any other")
  func demoWatches() async throws {
    let door = ChatFixtureDoor()
    for method in ["needs.subscribe", "compose.sparks.subscribe"] {
      let watch = try? await door.watch(method, params: .object([:]), onFrame: { _ in })
      #expect(watch != nil, "\(method)")
    }
    await #expect(throws: FieldProductError.self) {
      _ = try await door.watch("index.apps.subscribe", params: .object([:]), onFrame: { _ in })
    }
  }

  /// IOS-12f (f2; decided (a) 2026-11-07: zero door changes) — New spark rides Chat's door, the home's own
  /// client, beside the say and Wake: the home's agents, its Agent Profiles and an agent's models under a profile, then
  /// the hatch with the sheet's params (the contracts' own fixture) and no device, since the home answers it itself.
  @Test("New spark asks the home on Chat's door: its agents, its profiles, an agent's models, and the hatch, no device")
  func newSparkRidesChatsDoor() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    await settle { feed.reading.heard }
    let params = SparkHatchParams(
      name: "Vela", seed: 2_846_113_027, agent: "claude",
      modelSelection: AgentModelSelection(modelId: "claude-opus-5-5", controls: ["effort": "high"]),
      profiles: ["work", "native"], thinksUnder: "work")
    var made: SparkSummary?
    do {
      _ = try await feed.providers()
      _ = try await feed.profileSets()
      _ = try await feed.models(provider: "claude", profileSet: "work")
      made = try await feed.hatch(params)
    } catch {
      Issue.record("New spark's ask was refused: \(error)")
    }
    let lists: Set<String> = ["compose.sparks.list", "needs.list", "agent.catalog"]
    let asked = door.calls.map { $0.method }.filter { !lists.contains($0) }
    #expect(asked == ["agent.providers", "agents.profileSets.list", "agent.models", "compose.sparks.hatch"])
    let providers = door.calls.first { $0.method == "agent.providers" }?.params
    let sets = door.calls.first { $0.method == "agents.profileSets.list" }?.params
    let models = door.calls.first { $0.method == "agent.models" }?.params
    let hatch = door.calls.first { $0.method == "compose.sparks.hatch" }?.params
    let wantHatch = try HomeFixture.json("compose-sparks-hatch-params.valid")
    let wantModels = AgentModelsParams(provider: "claude", profileSet: "work").json
    #expect(providers == .object([:]))
    #expect(sets == .object([:]))
    #expect(models == wantModels)
    #expect(hatch == wantHatch)
    let device = hatch?["device"]
    #expect(device == nil)
    let name = made?.name
    #expect(name == "Vela")
  }

  /// IOS-12f — `-vf-mock`'s door: New spark's reads parse the contracts' own copies (EL9, the kit's side), and a spark
  /// it hatches is the home's, never worked, listed after the merge's own, with an empty record.
  @Test("under -vf-mock, New spark reads the contracts' own answers, and a spark it makes is listed on the home")
  func newSparkUnderTheMock() async throws {
    let feed = ChatFeed()
    let door = ChatFixtureDoor()
    feed.attach(door, home: ChatFixtureDoor.home)
    await settle { feed.reading.heard }
    let providers = try await feed.providers()
    let sets = try await feed.profileSets()
    let picker = try await feed.models(provider: "claude", profileSet: "work")
    let made = try await feed.hatch(
      SparkHatchParams(name: "Polaris", seed: 7, agent: "claude", profiles: ["work"], thinksUnder: "work"))
    await settle { feed.reading.sparks.contains { $0.id == made.id } }

    let agents = providers.map { "\($0.id) \($0.spark == true)" }
    #expect(agents == ["claude true", "pi false"])
    let profiles = sets.map { $0.id }
    #expect(profiles == ["native", "work", "side", "new-profile"])
    let models = picker.catalog?.models.map { $0.id }
    #expect(models == ["default", "opus", "sonnet", "haiku"])
    await #expect(throws: FieldProductError.self) { _ = try await feed.models(provider: "pi", profileSet: "work") }

    #expect(made.name == "Polaris")
    #expect(made.seed == 7)
    #expect(made.device == ChatFixtureDoor.home)
    #expect(made.turned == .never)
    let live = made.session?.live
    #expect(live == true)
    let listed = feed.reading.sparks.map { $0.name }
    #expect(listed == ["Vela", "Kiwi", "Polaris"])
    let reader = door.reader(spark: made.id, device: made.device, whole: true, held: .reading)
    let record = (reader as? ChatFixtureReader)?.reading
    let empty = SparkTranscriptReading.of(runs: [], raw: [:], dropped: 0, whole: true)
    #expect(record == empty)
  }

  @Test("PC-L4: with no door the list stands as the home last said; a desktop that did not answer keeps its sparks")
  func lastWord() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    await settle { feed.reading.heard }
    feed.attach(nil, home: nil)
    #expect(!feed.reading.connected)
    let names = feed.reading.sparks.map { $0.name }
    #expect(names == ["Vela", "Kiwi"])

    // the loft stops answering: Kiwi is carried, said as the loft's last word
    let previous = feed.reading.sparks
    let next = try ComposeSparksList(
      json: .object([
        "sparks": .array([]),
        "desktops": .array([
          .object(["device": .string("dev-01HQ9S7UD1"), "state": .string("answered")]),
          .object(["device": .string("dev-01HQ9S7XZ2"), "state": .string("timeout")]),
        ]),
      ]))
    let carried = ChatReading.carry(previous, into: next.sparks, desktops: next.desktops, device: { $0.device })
    let carriedNames = carried.map { $0.name }
    #expect(carriedNames == ["Kiwi"])
    // every desktop answered: the next list as it is
    let answered = ChatReading.carry(previous, into: [], desktops: [], device: { $0.device })
    #expect(answered.isEmpty)
  }

  // MARK: - The note (S-4)

  @Test("the note says a need that STARTS while another page stands; the first whole reading is no news")
  func note() throws {
    let sparks = try ComposeSparksList(json: try #require(ChatFixtureDoor.fixture("compose-sparks-list.merged"))).sparks
    let needsJSON = try #require(ChatFixtureDoor.fixture("needs-list.merged"))
    let items = try NeedsList(json: needsJSON).items
    // a new item for Vela: the first one, under a new id
    guard case .object(var fields)? = needsJSON["items"]?.arrayValue?.first else {
      Issue.record("no item in the golden")
      return
    }
    fields["id"] = .string("ny-0new0item0vela")
    let fresh = try NeedsItem(json: .object(fields))
    let calm = SparkEntries.entries(sparks: sparks, rows: [], items: items)
    let more = SparkEntries.entries(sparks: sparks, rows: [], items: items + [fresh])
    let vela = try #require(calm.first { $0.spark.name == "Vela" })
    let keys = ChatNotes.keys(vela)
    #expect(keys == items.map { $0.id })

    var notes = ChatNotes()
    // the queue not heard yet: nothing is said, nothing is known
    let unheard = notes.read(calm, elsewhere: true, whole: false)
    // the first whole reading: Vela's two items stand, and are no news
    let first = notes.read(calm, elsewhere: true, whole: true)
    let again = notes.read(calm, elsewhere: true, whole: true)
    // a new item, on another page: said, once
    let said = notes.read(more, elsewhere: true, whole: true)
    let saidAgain = notes.read(more, elsewhere: true, whole: true)
    #expect(unheard == nil && first == nil && again == nil && saidAgain == nil)
    let saidName = try #require(said).spark.name
    #expect(saidName == "Vela")
    // on Chat's own page: never said, but known
    var onChat = ChatNotes()
    _ = onChat.read(calm, elsewhere: false, whole: true)
    let onPage = onChat.read(more, elsewhere: false, whole: true)
    let afterwards = onChat.read(more, elsewhere: true, whole: true)
    #expect(onPage == nil && afterwards == nil)
    #expect(ChatWords.note("Vela") == "Vela needs you")
  }

  // MARK: - The words (§9 "Chat on the phone")

  // IOS-12d (TH-1, the Mac's `needsOf`; the 12d plan's Found 1)
  @Test("its own run waiting with its ask in the queue is ONE need, its key the item's")
  func oneNeed() throws {
    let list = try ComposeSparksList(json: try #require(ChatFixtureDoor.fixture("compose-sparks-list.merged")))
    let vela = try #require(list.sparks.first { $0.id == ChatNeedsTests.vela })
    let row = try Self.row(spark: ChatNeedsTests.vela)
    let ask = try NeedsItem(json: try #require(ChatFixtureDoor.fixture("needs-item.agent-ask")))
    let from: JSONValue = .object(["name": .string("Claude Code"), "session": .string(row.runtimeRunId)])
    let ownAsk = try ChatNeedsTests.ask(["from": from])
    func entry(_ items: [NeedsItem]) -> SparkEntry {
      SparkEntry(
        spark: vela, run: row, status: .approval, needsYou: true, awake: true, blocked: true, heard: true,
        items: items, ownRuns: [row.runtimeRunId], activityAt: 0)
    }
    let queued = ChatNotes.keys(entry([ownAsk]))
    #expect(queued == [ownAsk.id])
    let waiting = ChatNotes.keys(entry([]))
    #expect(waiting == ["\(row.runtimeRunId):wait"])
    // an agent it started asking beside its own run's wait: two needs
    let both = ChatNotes.keys(entry([ask]))
    #expect(both == ["\(row.runtimeRunId):wait", ask.id])
  }

  @Test("the subtitle counts what is true: the sparks, where they live, and how many need you")
  func subtitle() {
    #expect(ChatWords.subtitle(sparks: 4, on: ["studio"], needing: 2) == "4 sparks on studio · 2 need you")
    #expect(ChatWords.subtitle(sparks: 1, on: ["studio"], needing: 1) == "1 spark on studio · 1 needs you")
    #expect(ChatWords.subtitle(sparks: 2, on: ["studio", "loft"], needing: 0) == "2 sparks on studio and loft")
    let three = ChatWords.subtitle(sparks: 3, on: ["studio", "loft", "mini"], needing: 0)
    #expect(three == "3 sparks on studio, loft and mini")
    #expect(ChatWords.subtitle(sparks: 0, on: [], needing: 0) == "0 sparks")
  }

  @Test("a desktop's last word is said in the fact that holds: asleep, not answering, or a build it can't read")
  func away() {
    #expect(
      ChatWords.away("studio", .asleep, carried: true, device: .iPhone)
        == "studio is asleep. These are as it last said; your words wait here until it wakes.")
    #expect(
      ChatWords.away("loft", .silent, carried: true, device: .iPhone)
        == "loft isn't answering. These are as it last said; your words wait here until it answers.")
    #expect(
      ChatWords.away("mini", .incompatible, carried: true, device: .iPhone)
        == "mini runs a build this iPhone can't read. These are as it last said; "
        + "your words wait here until it's updated.")
    // a desktop the phone never heard: the same fact, never a last word (decided 2026-11-05, §9)
    #expect(
      ChatWords.away("studio", .asleep, carried: false, device: .iPhone)
        == "studio is asleep. Its sparks show here when it wakes.")
    #expect(
      ChatWords.away("loft", .silent, carried: false, device: .iPhone)
        == "loft isn't answering. Its sparks show here when it answers.")
    #expect(
      ChatWords.away("mini", .incompatible, carried: false, device: .iPhone)
        == "mini runs a build this iPhone can't read. Its sparks show here when it's updated.")
    // the merge's words, as the person reads them: a timeout and unreachable are one fact; a newer word is no answer
    let standings = [ComposeDesktopState.asleep, .timeout, .unreachable, .incompatible, nil].map(ChatAway.Standing.init)
    #expect(standings == [.asleep, .silent, .silent, .incompatible, .silent])
    // L4's word pass: the build the person's device can't read is said as its platform names it, never a phone
    for device in [DeviceWord.iPad, .unknown] {
      for standing in [ChatAway.Standing.asleep, .silent, .incompatible] {
        for carried in [true, false] {
          let said = ChatWords.away("mini", standing, carried: carried, device: device)
          #expect(!said.localizedCaseInsensitiveContains("phone"), "\(device) \(standing) \(carried): \(said)")
        }
      }
    }
    #expect(
      ChatWords.away("mini", .incompatible, carried: false, device: .iPad)
        == "mini runs a build this iPad can't read. Its sparks show here when it's updated.")
  }

  /// The merged list's own desktops (`compose-sparks-list.merged`): studio and the loft answered, mini is asleep and
  /// holds no spark.
  static func merged() throws -> ChatReading {
    let list = try ComposeSparksList(json: try #require(ChatFixtureDoor.fixture("compose-sparks-list.merged")))
    var reading = ChatReading()
    reading.connected = true
    reading.heard = true
    reading.sparks = list.sparks
    reading.desktops = list.desktops
    return reading
  }

  static func name(_ device: String?) -> String {
    ChatFixtureDoor.names[device ?? ChatFixtureDoor.home] ?? "your desktop"
  }

  @Test("a desktop never heard is said as never heard, never as its last word")
  func neverHeard() throws {
    // mini is asleep with no spark of its own in the reading: "as it last said" would claim a last word the phone
    // never heard (decided 2026-11-05, IOS-12b's Found, ruled (a) then (i)); it is said as never heard
    var reading = try Self.merged()
    let mini = ChatAway(device: "dev-01HQ9S7Y44", name: "mini", standing: .asleep, carried: false)
    let calm = ChatAway.lines(reading, home: ChatFixtureDoor.home, homeListed: true, name: Self.name)
    #expect(calm == [mini])
    let said = ChatWords.away(mini.name, mini.standing, carried: mini.carried, device: .iPhone)
    #expect(said == "mini is asleep. Its sparks show here when it wakes.")

    // the loft stops answering while Kiwi is carried from the last reading: its last word, as not answering
    let silent = try ComposeSparksList(
      json: .object([
        "sparks": .array([]),
        "desktops": .array([
          .object(["device": .string("dev-01HQ9S7UD1"), "state": .string("answered")]),
          .object(["device": .string("dev-01HQ9S7XZ2"), "state": .string("timeout")]),
          .object(["device": .string("dev-01HQ9S7Y44"), "state": .string("asleep")]),
        ]),
      ]))
    reading.desktops = silent.desktops
    let loft = ChatAway(device: "dev-01HQ9S7XZ2", name: "loft", standing: .silent, carried: true)
    let away = ChatAway.lines(reading, home: ChatFixtureDoor.home, homeListed: true, name: Self.name)
    #expect(away == [loft, mini])

    // an item alone is a row of its desktop: mini, asleep, holding an ask carried from before, says its last word
    let needsJSON = try #require(ChatFixtureDoor.fixture("needs-list.merged"))
    guard case .object(var fields)? = needsJSON["items"]?.arrayValue?.first else {
      Issue.record("no item in the golden")
      return
    }
    fields["device"] = .string("dev-01HQ9S7Y44")
    reading.items = [try NeedsItem(json: .object(fields))]
    let asked = ChatAway.lines(reading, home: ChatFixtureDoor.home, homeListed: true, name: Self.name)
    #expect(asked == [loft, ChatAway(device: "dev-01HQ9S7Y44", name: "mini", standing: .asleep, carried: true)])

    // no door: the whole list is the home's last word while the reading carries any row, in the fact that holds
    // (listed on the tailnet and silent, else asleep)
    reading.connected = false
    let listed = ChatAway.lines(reading, home: ChatFixtureDoor.home, homeListed: true, name: Self.name)
    #expect(listed == [ChatAway(device: ChatFixtureDoor.home, name: "studio", standing: .silent, carried: true)])
    let asleep = ChatAway.lines(reading, home: ChatFixtureDoor.home, homeListed: false, name: Self.name)
    #expect(asleep == [ChatAway(device: ChatFixtureDoor.home, name: "studio", standing: .asleep, carried: true)])

    // a cold start with the home asleep, the common case: nothing heard, so never "as it last said", and never a blank
    let cold = ChatAway.lines(ChatReading(), home: ChatFixtureDoor.home, homeListed: false, name: Self.name)
    #expect(cold == [ChatAway(device: ChatFixtureDoor.home, name: "studio", standing: .asleep, carried: false)])
  }

  // MARK: - IOS-12c: the thread's half of the feed

  static func say(_ n: Int) -> ChatPendingSay {
    ChatPendingSay(
      requestId: "say-test-\(String(format: "%08d", n))", text: "words \(n)", chips: [], at: "2026-11-06T09:00:00.000Z")
  }

  @Test("your sends stand until the record has them: newest last, 32 kept, and a send not taken leaves none")
  func sends() {
    let feed = ChatFeed()
    let vela = "sp-7k2m9q4x"
    for n in 1...33 { feed.stand(vela, Self.say(n)) }
    let held = feed.sends.of(vela).map { $0.requestId }
    #expect(held.count == ChatSends.kept)
    #expect(held.first == "say-test-00000002")
    #expect(held.last == "say-test-00000033")
    // a send stood again moves last, never twice
    feed.stand(vela, Self.say(5))
    let again = feed.sends.of(vela).map { $0.requestId }
    #expect(again.count == ChatSends.kept)
    #expect(again.last == "say-test-00000005")
    // answered: its receipt's state; not taken: gone
    feed.settle(vela, "say-test-00000033", state: "queued")
    let answered = feed.sends.of(vela).filter { $0.requestId == "say-test-00000033" }.map { $0.state }
    #expect(answered == ["queued"])
    feed.settle(vela, "say-test-00000033", state: nil)
    let left = feed.sends.of(vela).map { $0.requestId }
    #expect(!left.contains("say-test-00000033"))
    // the record shows two: they go, and another spark's sends are its own
    feed.stand("sp-9q2wloft1", Self.say(1))
    feed.letGo(vela, said: ["say-test-00000005", "say-test-00000006"])
    let after = feed.sends.of(vela).map { $0.requestId }
    #expect(!after.contains("say-test-00000005") && !after.contains("say-test-00000006"))
    #expect(after.count == ChatSends.kept - 3)
    #expect(feed.sends.of("sp-9q2wloft1").count == 1)
  }

  @Test("your words go through the home's door, and a different door is a new turn for an open thread")
  func sayAndTurn() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    let turn = feed.doorTurn
    feed.attach(door, home: "dev-01HQ9S7UD1")
    #expect(feed.doorTurn == turn)
    let params = try SparkSayParams(
      spark: "sp-7k2m9q4x", text: "Look at the composer test", requestId: "say-test-00000001", device: "dev-01HQ9S7UD1")
    _ = try? await feed.say(params)
    let said = door.calls.first { $0.method == SparkSay.method }?.params
    #expect(said == params.json)
    let reader = feed.reader(spark: "sp-7k2m9q4x", device: "dev-01HQ9S7UD1", whole: false, held: .reading)
    #expect(reader != nil)
    feed.attach(nil, home: nil)
    #expect(feed.doorTurn == turn + 1)
    let none = feed.reader(spark: "sp-7k2m9q4x", device: "dev-01HQ9S7UD1", whole: false, held: .reading)
    #expect(none == nil)
    await #expect(throws: FieldProductError.self) { _ = try await feed.say(params) }
  }

  @Test("HR-V7 (vfp-6b): a thread's road is the one the door was handed with, on the spark's desktop or the home's")
  func conversationRoad() async throws {
    let feed = ChatFeed()
    let door = Door()
    feed.attach(door, home: "dev-01HQ9S7UD1")
    #expect(feed.conversation(on: "dev-01HQ9S7XZ2") == nil, "no road, the record alone")
    var asked: [String] = []
    let road: ChatFeed.ConversationRoad = { device in
      asked.append(device)
      return { _ in .failure(.noPages) }
    }
    feed.attach(door, home: "dev-01HQ9S7UD1", conversation: road, names: ["dev-01HQ9S7XZ2": "loft"])
    let turn = feed.doorTurn
    let onLoft = try #require(feed.conversation(on: "dev-01HQ9S7XZ2"))
    let answer = await onLoft("s1")
    #expect(throws: ConversationRefusal.self) { _ = try answer.get() }
    _ = feed.conversation(on: nil)
    #expect(asked == ["dev-01HQ9S7XZ2", "dev-01HQ9S7UD1"], "a spark of the home asks the home's History")
    #expect(feed.doorTurn == turn, "the same door: no new turn")
    #expect(feed.desktopName("dev-01HQ9S7XZ2") == "loft")
    #expect(feed.desktopName("dev-01HQ9S7ZZZ") == "your home")
    feed.attach(nil, home: nil)
    #expect(feed.conversation(on: "dev-01HQ9S7XZ2") == nil, "no door, no road")
  }
}
