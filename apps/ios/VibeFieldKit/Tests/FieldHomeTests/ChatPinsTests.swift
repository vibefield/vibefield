import FieldProduct
import Foundation
import SwiftUI
import Testing
import UIKit

@testable import FieldDesign
@testable import FieldHome

/// SA-12 (2026-12-25; SA-D1 A; DESIGN.md §8 "The phone's Chat", "The pinned sparks") — the pinned sparks stand first on
/// Chat's page, as a grid of stars three across, and the other sparks are the rows under it. The grid is read from the
/// page itself, hosted in a window: where the list's one stage draws each star.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("SA-12: the pinned sparks stand over Chat's rows, a grid of stars three across")
@MainActor
struct ChatPinsTests {
  static let studio = ChatFixtureDoor.home
  static let loft = "dev-01HQ9S7XZ2"

  /// A spark made from the contracts' own list with pins (`compose-sparks-list.pinned`), its session live.
  static func spark(
    _ name: String, seed: Int64, on device: String = ChatFixtureDoor.home, pinned: String? = nil
  ) throws -> SparkSummary {
    let list = try #require(ChatFixtureDoor.fixture("compose-sparks-list.pinned"))
    guard case .object(var fields)? = list["sparks"]?.arrayValue?.first else {
      throw HomeFixture.MissingFixture(name: "compose-sparks-list.pinned")
    }
    fields["id"] = .string("sp-spark\(seed)")
    fields["name"] = .string(name)
    fields["face"] = .object(["seed": .int(seed)])
    fields["device"] = .string(device)
    fields["session"] = .object(["runtimeRunId": .string("run-\(seed)"), "live": .bool(true)])
    fields["pinnedAt"] = pinned.map { .string($0) }
    return try SparkSummary(json: .object(fields))
  }

  /// The entries Chat draws for `sparks`, each at work, so each star is live.
  static func atWork(_ sparks: [SparkSummary]) -> [SparkEntry] {
    var reading = ChatReading()
    reading.sparks = sparks
    return ChatFixtureDoor.atWork(reading)
  }

  static func page(_ entries: [SparkEntry]) -> ChatPage {
    ChatPage(
      entries: entries, ledger: ThreadLedger(), desktops: ["studio", "loft"], away: [], heard: true,
      homeName: "studio", sessions: nil, onWake: { _ in }, feed: ChatFeed(), thread: .constant(nil),
      onOpenPane: { _ in })
  }

  // MARK: - The grid

  @Test("ten pins over two desktops are four rows of the grid, in the one order they were pinned in, on one stage")
  func tenPins() async throws {
    #expect(SparkStarGate.app.drawing == .star, "the kit's simulator draws the star")
    // the two desktops' pins were made in turn, and by name, which orders a list all at work, they stand the other way
    let pinned = try (0..<10).map { place in
      try Self.spark(
        "Pin \(9 - place)", seed: Int64(100 + place), on: place.isMultiple(of: 2) ? Self.studio : Self.loft,
        pinned: "2026-12-24T09:1\(place):00.000Z")
    }
    let others = [try Self.spark("Row 1", seed: 200), try Self.spark("Row 2", seed: 201, on: Self.loft)]
    let entries = Self.atWork(others + pinned)
    let working = entries.filter { $0.status == .thinking }.count
    try #require(working == 12)

    let shown = try await HostedPage.show(Self.page(entries), height: 1200) { page in page.faces.count == 12 }
    defer { shown.close() }
    #expect(shown.stages.count == 1, "the grid's stars and the rows' are one Metal layer")
    let faces = shown.faces
    let grid = faces.filter { $0.face.size == 84 }
    let rows = faces.filter { $0.face.size == 48 }
    let gridSeeds = grid.map { $0.face.seed }
    #expect(gridSeeds == Array(100...109), "every pin once, read across and then down")
    // four rows of the grid, of three, three, three and one
    let lines = Dictionary(grouping: grid) { Int($0.box.midY.rounded()) }
    let perLine = lines.sorted { $0.key < $1.key }.map { $0.value.count }
    #expect(perLine == [3, 3, 3, 1])
    // three equal thirds of the width less 16 at each side
    let third = (HostedPage.width - 32) / 3
    let centres = grid.prefix(3).map { $0.box.midX }
    for (at, centre) in centres.enumerated() {
      let wanted = 16 + third * (CGFloat(at) + 0.5)
      #expect(abs(centre - wanted) < 1, "the star stands at \(centre), its third's middle is \(wanted)")
    }
    // the others stand under the whole grid, as rows
    let rowSeeds = rows.map { $0.face.seed }
    #expect(rowSeeds == [200, 201])
    let foot = try #require(grid.map { $0.box.maxY }.max())
    let first = try #require(rows.map { $0.box.minY }.min())
    #expect(foot < first)
  }

  @Test("Sparks · n counts the rows under the grid, and goes when every spark is pinned")
  func heading() throws {
    let vela = try Self.spark("Vela", seed: 1, pinned: "2026-12-24T09:10:00.000Z")
    let juno = try Self.spark("Juno", seed: 2, on: Self.loft, pinned: "2026-12-24T09:11:00.000Z")
    let lyra = try Self.spark("Lyra", seed: 3)
    func said(_ sparks: [SparkSummary]) -> (count: Int?, pins: [String], rows: [String]) {
      let list = ChatSparks(SparkEntries.entries(sparks: sparks, rows: [], items: []))
      return (list.count, list.pins.map { $0.spark.name }, list.rows.map { $0.spark.name })
    }
    let some = said([juno, lyra, vela])
    #expect(some.count == 1)
    #expect(some.pins == ["Vela", "Juno"])
    #expect(some.rows == ["Lyra"], "a pinned spark stands once, in the grid")
    let all = said([juno, vela])
    #expect(all.count == nil)
    #expect(all.pins == ["Vela", "Juno"])
    // with no pin the list is what it was
    let none = said([lyra])
    #expect(none.count == 1)
    #expect(none.pins.isEmpty)
  }

  // MARK: - One pin

  @Test("VoiceOver reads a pin as a row is read, with Pinned after its status")
  func spoken() throws {
    let sparks = [try Self.spark("Vela", seed: 1, pinned: "2026-12-24T09:10:00.000Z"), try Self.spark("Lyra", seed: 2)]
    let entries = SparkEntries.entries(sparks: sparks, rows: [], items: [])
    let vela = try #require(entries.first { $0.spark.name == "Vela" })
    let lyra = try #require(entries.first { $0.spark.name == "Lyra" })
    #expect(ChatWords.row(vela, time: "9:41 AM", mark: nil) == "Vela, Hello, Pinned, 9:41 AM")
    #expect(ChatWords.row(vela, time: "9:41 AM", mark: .unread) == "Vela, Hello, Pinned, 9:41 AM, unread")
    #expect(ChatWords.row(vela, time: "9:41 AM", mark: .needs) == "Vela, Hello, Pinned, 9:41 AM, needed you")
    #expect(ChatWords.row(lyra, time: "Tue", mark: .unread) == "Lyra, Hello, Tue, unread")
  }

  /// A pin drawn in its third of the width, with room at each side that must stay bare.
  static func picture(_ name: String, mark: ThreadMark?) throws -> PinPicture {
    let entry = try #require(atWork([try spark(name, seed: 4211)]).first)
    let view = ChatPinLook(entry: entry, mark: mark, live: false)
      .frame(width: PinPicture.third)
      .padding(.horizontal, PinPicture.room)
      .background(Color.white)
      .environment(\.colorScheme, .light)
    let renderer = ImageRenderer(content: view)
    renderer.scale = 1
    let image = try #require(renderer.cgImage)
    return try PinPicture(image)
  }

  @Test("a long name is cut in its third of the width, and never wraps")
  func longName() throws {
    let short = try Self.picture("Io", mark: nil)
    let long = try Self.picture("Cassiopeia the Second of Two", mark: .unread)
    #expect(long.height == short.height, "one line, as a short name's")
    let words = try #require(long.box(from: PinPicture.words) { $0.gap(to: .white) > 24 })
    #expect(words.minX >= PinPicture.room, "nothing is drawn left of its third")
    #expect(words.maxX <= PinPicture.room + PinPicture.third, "nor right of it")
    // it takes the room it has: a name cut far too soon would pass the two rows above
    #expect(words.width > PinPicture.third * 0.8)
  }

  @Test("a row's dot stands before a pin's name, 10 across: orange for a need, cyan while unread, else none")
  func dot() throws {
    let orange = PinPicture.Pixel(0xFF9F0A)
    let cyan = PinPicture.Pixel(0x5AC8FA)
    func dot(_ picture: PinPicture, _ colour: PinPicture.Pixel) -> CGRect? {
      picture.box(from: PinPicture.words) { $0.gap(to: colour) < 8 }
    }
    let needs = try Self.picture("Vela", mark: .needs)
    let unread = try Self.picture("Vela", mark: .unread)
    let quiet = try Self.picture("Vela", mark: nil)
    #expect(dot(needs, cyan) == nil)
    #expect(dot(unread, orange) == nil)
    #expect(dot(quiet, orange) == nil)
    #expect(dot(quiet, cyan) == nil)
    for (picture, colour) in [(needs, orange), (unread, cyan)] {
      let dot = try #require(dot(picture, colour))
      #expect((8...10).contains(dot.width) && (8...10).contains(dot.height), "a disc of 10, less its soft edge")
      // the name's own ink, which is far darker than either dot
      let name = try #require(picture.box(from: PinPicture.words, to: 112) { $0.gap(to: .white) > 500 })
      #expect(dot.maxX < name.minX, "before the name")
    }
  }

  // MARK: - The stills

  @Test("the stills' five pins are read whole: two desktops, a long name, one that asks, and two rows under them")
  func stills() throws {
    let five = try ComposeSparksList(json: ChatFixtureDoor.pinnedSparks(.five))
    #expect(five.refused.isEmpty)
    var reading = ChatReading()
    reading.sparks = five.sparks
    let queue = try #require(ChatFixtureDoor.pinnedNeeds(.five)["items"]?.arrayValue)
    reading.items = try queue.map(NeedsItem.init(json:))
    let list = ChatSparks(ChatFixtureDoor.atWork(reading))
    let pins = list.pins.map { $0.spark.name }
    #expect(pins == ["Vela", "Juno", "Mira", "Cassiopeia the Second", "Altair"])
    let words = list.pins.map { $0.status.word }
    #expect(words == ["Asleep", "Thinking", "Asking you", "Thinking", "Asleep"])
    let desktops = Set(list.pins.compactMap { $0.spark.device })
    #expect(desktops == [Self.studio, Self.loft])
    let rows = list.rows.map { $0.spark.name }
    #expect(rows == ["Lyra", "Kiwi"])
    let two = try ComposeSparksList(json: ChatFixtureDoor.pinnedSparks(.two))
    #expect(two.refused.isEmpty)
    let nothing = try #require(ChatFixtureDoor.pinnedNeeds(.two)["items"]?.arrayValue)
    #expect(nothing.isEmpty)
  }
}

/// A page in a window of its own, 402 wide, so what the stage draws can be read.
@MainActor
struct HostedPage {
  static let width: CGFloat = 402
  let window: UIWindow

  /// Shown, once `ready` says it stands or five seconds have passed.
  static func show(
    _ page: some View, height: CGFloat = 874, ready: (HostedPage) -> Bool
  ) async throws -> HostedPage {
    let frame = CGRect(x: 0, y: 0, width: width, height: height)
    let window: UIWindow
    if let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene {
      window = UIWindow(windowScene: scene)
      window.frame = frame
    } else {
      window = UIWindow(frame: frame)
    }
    window.rootViewController = UIHostingController(rootView: page)
    window.makeKeyAndVisible()
    let shown = HostedPage(window: window)
    for _ in 0..<250 {
      window.layoutIfNeeded()
      if ready(shown) { break }
      try await Task.sleep(for: .milliseconds(20))
    }
    // settled: the layer's own corner and the stars' boxes are both in
    try await Task.sleep(for: .milliseconds(200))
    window.layoutIfNeeded()
    return shown
  }

  func close() {
    window.isHidden = true
    window.rootViewController = nil
  }

  /// Where the navigation bar's title stands in the window.
  var title: CGRect? {
    func bar(in view: UIView) -> UINavigationBar? {
      (view as? UINavigationBar) ?? view.subviews.lazy.compactMap(bar(in:)).first
    }
    guard let title = bar(in: window)?.topItem?.titleView else { return nil }
    return title.convert(title.bounds, to: nil)
  }

  /// Every stage's layer in the window.
  var stages: [SparkStageLayer] {
    func layers(in view: UIView) -> [SparkStageLayer] {
      (view as? SparkStageLayer).map { [$0] } ?? view.subviews.flatMap(layers(in:))
    }
    return layers(in: window)
  }

  /// The stars on every stage, read as words are: across, then down.
  var faces: [(face: SparkStageFace, box: CGRect)] {
    var drawn: [(face: SparkStageFace, box: CGRect)] = []
    for layer in stages { drawn += layer.stage?.placements() ?? [] }
    return drawn.sorted { first, second in
      let down: CGFloat = second.box.midY - first.box.midY
      let across: CGFloat = second.box.midX - first.box.midX
      return abs(down) > 1 ? down > 0 : across > 0
    }
  }
}

/// A pin's picture on white, at 1×.
struct PinPicture: Equatable {
  /// A third of a phone's width less 16 at each side, rounded, and the bare room drawn at each side of it.
  static let third: CGFloat = 123
  static let room: CGFloat = 40
  /// The line its words begin at, under the star.
  static let words = 96

  struct Pixel {
    let red: Int
    let green: Int
    let blue: Int

    static let white = Pixel(0xFFFFFF)

    init(_ hex: Int) {
      red = hex >> 16 & 0xFF
      green = hex >> 8 & 0xFF
      blue = hex & 0xFF
    }

    init(_ bytes: ArraySlice<UInt8>) {
      red = Int(bytes[bytes.startIndex])
      green = Int(bytes[bytes.startIndex + 1])
      blue = Int(bytes[bytes.startIndex + 2])
    }

    func gap(to other: Pixel) -> Int { abs(red - other.red) + abs(green - other.green) + abs(blue - other.blue) }
  }

  let width: Int
  let height: Int
  private let bytes: [UInt8]

  init(_ image: CGImage) throws {
    var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
    let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))
    let drawn = bytes.withUnsafeMutableBytes { buffer in
      let context = CGContext(
        data: buffer.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8,
        bytesPerRow: image.width * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      context?.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
      return context != nil
    }
    try #require(drawn)
    self.bytes = bytes
    width = image.width
    height = image.height
  }

  /// The smallest box that holds every pixel that `is`, from line `from` down to `to` (the foot unless it is given).
  func box(from: Int, to: Int? = nil, _ is: (Pixel) -> Bool) -> CGRect? {
    var box: CGRect?
    for y in from..<min(to ?? height, height) {
      for x in 0..<width {
        let at = (y * width + x) * 4
        guard `is`(Pixel(bytes[at..<at + 4])) else { continue }
        let pixel = CGRect(x: x, y: y, width: 1, height: 1)
        box = box?.union(pixel) ?? pixel
      }
    }
    return box
  }
}
