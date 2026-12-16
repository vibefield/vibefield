import CoreGraphics
import Testing

@testable import FieldDesign

/// IOS-12f's f6 (PC-D8 A, Q4; DESIGN.md §2.10, §8 "The phone's Chat", Created) — the flight, held by hand to
/// hatch.tsx's own lines (:290–323):
/// - u = (t − t0) / 0.66, clamped to 0…1, and e = 1 − (1 − u)³;
/// - x and y run from → to by e, y lifted by sin(π·e) · min(90, distance · 0.18);
/// - R runs to the row's, its box's width / 2 / its disc's radius, and the target is the star's place on that disc,
///   which fills the box (SF-D1);
/// - past u = 0.45 the face wears its row's disc, at faceScale 1.12.
/// Each value below is that arithmetic done by hand (in doubles) for one flight: from (200, 300) at R 120 / 2 / 1.26 to
/// a row face's box at (16, 120), 48 square, on a disc of 1.25 whose centre stands at (0.1, −0.05). No golden: the hatch golden carries no flight, and no script is
/// retro-fitted (Q6, decided 2026-11-07).
@Suite("Created, the face flies to its row as hatch.tsx flies it")
struct SparkFlightTests {
  static let from = SparkFlight.Start(x: 200, y: 300, R: 120 / 2 / 1.26)
  static let box = CGRect(x: 16, y: 120, width: 48, height: 48)
  static let disc = SparkDisc(x: 0.1, y: -0.05, radius: 1.25)

  struct Moment: Sendable, CustomStringConvertible {
    let u: Double
    let x, y, R: Double
    let framed, landed: Bool
    var description: String { "u = \(u)" }
  }

  static let moments = [
    Moment(u: 0, x: 200, y: 300, R: 47.61904761904762, framed: false, landed: false),
    Moment(u: 0.3, x: 93.61856, y: 161.12377475005115, R: 28.947733333333332, framed: false, landed: false),
    Moment(u: 0.45, x: 65.01944, y: 148.89058586147792, R: 23.92821904761905, framed: false, landed: false),
    Moment(u: 0.46, x: 63.57657088, y: 148.4843581497979, R: 23.674976914285715, framed: true, landed: false),
    Moment(u: 1, x: 38.08, y: 143.04, R: 19.2, framed: true, landed: true),
  ]

  @Test("at each share of the way it is where hatch.tsx's frame puts it", arguments: moments)
  func pose(_ moment: Moment) {
    let pose = SparkFlight(from: Self.from, t0: 0, disc: Self.disc).pose(u: moment.u, to: Self.box)
    #expect(abs(pose.x - moment.x) < 1e-9)
    #expect(abs(pose.y - moment.y) < 1e-9)
    #expect(abs(pose.R - moment.R) < 1e-9)
    #expect(pose.framed == moment.framed)
    #expect(pose.landed == moment.landed)
  }

  @Test("its clock is its own: u is the time since it left over 0.66 s, held at 0 before and 1 after")
  func share() {
    let flight = SparkFlight(from: Self.from, t0: 2, disc: Self.disc)
    #expect(flight.share(at: 1) == 0)
    #expect(abs(flight.share(at: 2.33) - 0.5) < 1e-12)
    #expect(flight.share(at: 5) == 1)
    let landed = flight.pose(at: 2.66, to: Self.box)
    #expect(landed.landed)
    let leaving = flight.pose(at: 2, to: Self.box)
    #expect(leaving == SparkFlight.Pose(x: 200, y: 300, R: Self.from.R, framed: false, landed: false))
  }

  @Test("past 0.45 of the way the face puts on its row's disc, eyes at 1.12, and keeps it")
  func wearsItsDisc() {
    var buddy = SparkBuddy(seed: 4211, status: "ready", framed: false, cut: nil, random: Mulberry32(seed: 4211))
    let own = SparkDisc(body: buddy.body)
    let flight = SparkFlight(from: Self.from, t0: 0, disc: Self.disc)
    #expect(buddy.disc == .free)
    buddy.fly(flight.pose(u: 0.3, to: Self.box))
    #expect(!buddy.framed)
    let x = buddy.x
    #expect(abs(x - 93.61856) < 1e-9)
    buddy.fly(flight.pose(u: 0.46, to: Self.box))
    #expect(buddy.framed)
    #expect(buddy.disc == own)
    #expect(buddy.faceScale == 1.12)
    let R = buddy.R
    #expect(abs(R - 23.674976914285715) < 1e-9)
    // hatch.tsx puts the disc on once (`!flight.framed && u > 0.45`): a pose before it never takes it off
    buddy.fly(flight.pose(u: 0.3, to: Self.box))
    #expect(buddy.framed)
  }

  @Test("the hero leaves the sky for its flight, its place and size with it, and the sky has no face to give again")
  func hero() throws {
    var live = HatchSky.Live()
    live.deal(seed: 4211, draws: .seeded(4211), sky: CGSize(width: 382, height: 300), reducedMotion: false)
    for frame in 1...72 { live.frame(at: Double(frame) / 60) }
    let buddy = try #require(live.faces.first?.buddy)
    let hero = live.takeHero()
    #expect(hero == SparkFlight.Start(x: buddy.x, y: buddy.y, R: buddy.R))
    #expect(live.faces.isEmpty)
    #expect(live.hero == nil)
    let again = live.takeHero()
    #expect(again == nil)
  }
}
