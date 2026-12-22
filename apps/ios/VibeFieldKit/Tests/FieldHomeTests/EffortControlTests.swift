import CoreGraphics
import FieldProduct
import SwiftUI
import Testing

@testable import FieldHome

@Suite("each agent's efforts wear its own signs, and an agent with none wears the ink")
struct EffortLookTests {
  private static let levels = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]

  @Test("a level's name is the agent's own, else the list's label, else its id as a word")
  func theNames() {
    let names = ["claude", "codex", "antigravity", "a-newer-agent"].map { agent in
      ["low", "xhigh"].map { EffortLook.of(agent).name($0) }
    }
    #expect(names == [["Low", "Extra high"], ["Light", "Extra High"], ["Low", "Extra"], ["Low", "Extra high"]])
    #expect(EffortLook.of("claude").name("think-hard", label: "Think hard") == "Think hard")
    // a list whose labels are its ids says nothing more
    #expect(EffortLook.of("claude").name("think-hard", label: "think-hard") == "Think-hard")
  }

  @Test("a level's line is the list's own, else ours where the agent's docs say it, else none")
  func theLines() throws {
    func level(_ id: String, _ line: String? = nil) throws -> AgentModelControlValue {
      var value: [String: JSONValue] = ["id": .string(id)]
      if let line { value["description"] = .string(line) }
      return try AgentModelControlValue(json: .object(value))
    }
    let said = [
      EffortLook.of("claude").line(try level("low")), EffortLook.of("claude").line(try level("low", "Its own words")),
      EffortLook.of("claude").line(try level("a-newer-level")), EffortLook.of("codex").line(try level("low")),
    ]
    #expect(said == ["Quick exchanges and small changes", "Its own words", "", ""])
  }

  @Test("only an agent's top levels keep their sign in the header")
  func theSigns() {
    let skin = HeaderSkin(scheme: .light)
    func signed(_ agent: String) -> [String] {
      (Self.levels + ["ultracode"]).filter { EffortLook.of(agent).sign($0, skin) != .plain }
    }
    #expect(signed("claude") == ["max", "ultracode"])
    #expect(signed("codex") == ["max", "ultra", "persistent"])
    #expect(signed("antigravity").isEmpty)
    #expect(signed("a-newer-agent").isEmpty)
  }

  @Test("an agent that is not known, or a level no row has, is drawn in the ink alone")
  func theInk() {
    let skin = HeaderSkin(scheme: .dark)
    let newer = EffortLook.of("a-newer-agent")
    let plain = Self.levels.allSatisfy { newer.ink($0, skin) == .plain && newer.fill($0, skin) == .ink }
    #expect(plain)
    #expect(EffortLook.of("claude").ink("a-newer-level", skin) == .plain)
    #expect(EffortLook.of("claude").fill("a-newer-level", skin) == .ink)
  }

  @Test("the stops stand evenly between the track's ends, and a finger takes the nearest")
  func theTrack() {
    let width: CGFloat = 304
    let places = (0..<5).map { EffortTrack.x($0, of: 5, width: width) }
    #expect(places == [12, 82, 152, 222, 292])
    let under: [CGFloat] = [-40, 0, 46, 48, 152, 290, 900]
    let stops = under.map { EffortTrack.stop(at: $0, of: 5, width: width) }
    #expect(stops == [0, 0, 0, 1, 2, 4, 4])
    #expect(EffortTrack.stop(at: 200, of: 1, width: width) == 0)
  }

  /// Read on pixels, on white at 1×, down a column that is clear of the thumb, the stops and the words.
  @Test("the track lies lower than its thumb, and what fills it is as tall as it is")
  @MainActor
  func theTrackIsLow() throws {
    let levels = ["low", "medium", "high", "xhigh", "max"].map { JSONValue.object(["id": .string($0)]) }
    let control = try AgentModelControl(
      json: .object(["id": .string("effort"), "role": .string("effort"), "values": .array(levels)]))
    func rows(at x: Int, level: String) throws -> Int {
      let view = EffortControl(
        agent: "claude", control: control, level: level, asked: false, setting: nil, width: 304, onLevel: { _ in }
      )
      .background(.white)
      .environment(\.colorScheme, .light)
      let image = try #require(ImageRenderer(content: view).cgImage)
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
      // from under the words to over the names
      return (70..<108).filter { y in bytes[(y * image.width + x) * 4] < 250 }.count
    }
    let empty = try rows(at: 187, level: "low")
    let full = try rows(at: 117, level: "high")
    #expect(empty == 24)
    #expect(full == 24)
  }
}
