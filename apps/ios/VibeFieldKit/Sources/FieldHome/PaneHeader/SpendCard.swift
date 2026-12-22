import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

/// PF-24, PF-25 — HOW LONG A SESSION HAS RUN AND WHAT IT HAS USED, the card under the pill's time (DESIGN.md §8 "The
/// pane header's cards"). The money climbs from the session's start to now. A finger on the picture turns the whole
/// card to that moment, and lets go for now.
struct SpendCard: View {
  let bubble: FieldBubble
  let door: PaneHeaderDoor?
  let open: PaneHeader.Open
  let room: CGFloat
  let enter: (String?) -> Void
  /// opens History at the run's own conversation; nil: its agent has named none
  let onHistory: (() -> Void)?
  /// opens the Spend view
  let onSpend: () -> Void

  @Environment(\.accessibilityReduceMotion) private var still
  @State private var read = HeaderRead<AgentSpendResult>()
  @State private var story: SpendStory?
  @State private var lit: AgentSpendKind?
  /// the moment under the finger, in open milliseconds, and the one VoiceOver stepped to
  @GestureState private var held: Double?
  @State private var stepped: Double?

  /// the step into them
  private static let subagents = "subagents"
  /// what a moment says before anything was used
  private static let nothing = "nothing yet"
  /// the finest step a desktop cuts a session in
  private static let leastStep: Int64 = 1_000

  private var moment: Double? { held ?? stepped }
  /// the subagents' own page
  private var inside: Bool { !open.into.isEmpty }

  var body: some View {
    HeaderClock(bubble: bubble) { now in
      let ran = HeaderWords.ran(bubble, now: now)
      let length = story?.length(ran: ran) ?? 0
      HeaderCardSheet(open: open, room: room) {
        head(ran)
        if let story, length > 0 { picture(story, length: length) }
      } rows: {
        VStack(spacing: 0) {
          if let story {
            list(story)
          } else if let why = SpendStory.missing(read.answer, read.failure) {
            HeaderCardLine(words: why)
          }
        }
        .padding(.bottom, 8)
      }
    }
    // again as its row's figures move
    .onChange(of: HeaderWords.figures(bubble.agent), initial: true) { ask() }
    .onChange(of: read.answer) { _, answer in story = answer.flatMap(SpendStory.init) }
  }

  private func ask() {
    guard let door else { return }
    let open = (HeaderWords.ran(bubble, now: .now) ?? 0) * 1000
    let step = max(Self.leastStep, Int64(open / 120))
    read.ask(gap: .seconds(5)) { try await door.spend(step) }
  }

  // MARK: - The picture

  private func picture(_ story: SpendStory, length: Double) -> some View {
    SpendPicture(
      curve: inside ? story.together : story.whole, length: length, priced: story.priced,
      inks: SpendKindInk(bubble.color), lit: lit, moment: moment
    )
    .id(inside)
    .contentShape(Rectangle())
    .gesture(
      DragGesture(minimumDistance: 0).updating($held) { drag, held, _ in
        held = max(0, min(1, drag.location.x / SpendPicture.width)) * length
      }
    )
    .accessibilityElement()
    .accessibilityLabel("Any moment of the session")
    .accessibilityValue(spoken(story))
    .accessibilityAdjustableAction { direction in
      let next = (moment ?? length) + (direction == .increment ? 1 : -1) * length / 60
      stepped = next >= length ? nil : max(0, next)
    }
    .padding(.horizontal, HeaderCard.side)
    .padding(.top, 9)
    .padding(.bottom, 6)
  }

  // MARK: - The head

  private func head(_ ran: TimeInterval?) -> some View {
    HStack(alignment: .top, spacing: 20) {
      if inside, let story {
        HStack(spacing: 8) {
          HeaderCardBack(name: "Subagents") { go(nil) }
          small(cost(at(story.together).used, in: story).map(HeaderWords.named) ?? Self.nothing)
        }
      } else {
        if let ran = moment.map({ $0 / 1000 }) ?? ran {
          figure(HeaderWords.time(ran)) {
            if let worked = story?.session.workedMs {
              RoundedRectangle(cornerRadius: 1.5).fill(ChromePalette.inkSecondary).frame(width: 12, height: 3)
              Text(HeaderWords.worked(moment == nil ? Double(worked) : at(story?.whole).worked))
            }
          }
        }
        if let used {
          figure(used.figure) { Text(used.line) }
        } else if moment != nil {
          small(Self.nothing).frame(height: 28)
        }
      }
    }
    .id(open.into)
    .takesPlace()
    .frame(minHeight: 46, alignment: .top)
    .padding(.leading, HeaderCard.side)
    .frame(width: HeaderCard.width, alignment: .leading)
    // beside the figures alone: a long line under them runs on below
    .overlay(alignment: .topTrailing) { ways.padding(.trailing, 10) }
    .padding(.top, 12)
  }

  private var ways: some View {
    HStack(spacing: 2) {
      if let onHistory {
        HeaderCardWay(label: "Open in History", action: onHistory) { FieldGlyph(.history, size: 16) }
      }
      HeaderCardWay(label: "Open in Spend", action: onSpend) {
        ChromePalette.inkSecondary.mask { GodviewMark(face: GodviewViewChoice.spend.face) }
      }
    }
  }

  private func small(_ words: String) -> some View {
    Text(words)
      .font(ChromeType.sans(12, .medium).monospacedDigit())
      .foregroundStyle(ChromePalette.inkTertiary)
  }

  private func figure(_ words: String, @ViewBuilder under: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(words)
        .font(ChromeType.sans(23, .semibold).monospacedDigit())
        .tracking(ChromeType.tracking(-0.02, of: 23))
        .foregroundStyle(ChromePalette.ink)
        .frame(height: 28)
      HStack(spacing: 6) { under() }
        .font(ChromeType.sans(11.5, .medium).monospacedDigit())
        .foregroundStyle(ChromePalette.inkTertiary)
        .frame(height: 16)
    }
    .lineLimit(1)
    .fixedSize()
    .accessibilityElement(children: .combine)
  }

  /// The cost and what it is of: now the pill's own words, at a moment what stood then.
  private var used: (figure: String, line: String)? {
    var said = bubble.agent.flatMap(HeaderWords.cost)
    var tokens = bubble.agent?.tokens
    if let story, moment != nil {
      let then = at(story.whole).used
      said = cost(then, in: story)
      tokens = then.tokens
    }
    guard let figure = said else { return nil }
    guard figure.contains("$") else { return (figure, "tokens") }
    return (figure, "\(tokens.map { "\(formatTokens($0)) tokens, " } ?? "")at API prices")
  }

  /// What the page's own figure says at its moment. nil: nothing was used by then.
  private func cost(_ used: SpendCurve.Used, in story: SpendStory) -> String? {
    story.figure(used, partial: inside ? story.agentsPartial : story.partial)
  }

  private func at(_ curve: SpendCurve?) -> SpendCurve.Sum {
    guard let curve else { return SpendCurve.Sum() }
    return moment.map(curve.at) ?? curve.end
  }

  private func spoken(_ story: SpendStory) -> String {
    guard let moment else { return "Now" }
    let then = at(inside ? story.together : story.whole).used
    return "\(HeaderWords.time(moment / 1000)) in, \(cost(then, in: story).map(HeaderWords.spoken) ?? Self.nothing)"
  }

  // MARK: - The list

  private func list(_ story: SpendStory) -> some View {
    VStack(spacing: 0) {
      if inside {
        ForEach(Array(story.agents.enumerated()), id: \.offset) { _, agent in
          HeaderStillRow {
            _ in
          } label: {
            row(agent.name, at(agent.curve).used, in: story, partial: agent.partial) {
              FieldGlyph(.agents, size: 15)
            }
          }
        }
      } else {
        ForEach(story.kinds, id: \.self) { kind in
          HeaderStillRow {
            lit = $0 ? kind : nil
          } label: {
            row(
              Self.names[kind] ?? "", at(story.whole).kinds[kind] ?? SpendCurve.Used(), in: story,
              partial: story.partial
            ) {
              RoundedRectangle(cornerRadius: 3).fill(SpendKindInk(bubble.color)[kind]).frame(width: 10, height: 10)
            }
          }
        }
        if story.count > 0 {
          Rectangle().fill(ChromePalette.ink.opacity(0.08)).frame(height: 1).padding(.horizontal, 10)
            .padding(.vertical, 5)
          Button {
            go(Self.subagents)
          } label: {
            row(
              "Subagents", at(story.together).used, in: story, partial: story.agentsPartial, count: story.count
            ) {
              FieldGlyph(.agents, size: 15)
            }
          }
          .buttonStyle(HeaderRowPress { _ in })
          .id(Self.subagents)
        }
      }
    }
    .padding(.horizontal, HeaderCard.side - 10)
  }

  private func row<Mark: View>(
    _ name: String, _ used: SpendCurve.Used, in story: SpendStory, partial: Bool, count: Int? = nil,
    @ViewBuilder mark: @escaping () -> Mark
  ) -> some View {
    let tokens = formatTokens(used.tokens)
    return HeaderCardRow(
      name: name, small: count.map(String.init),
      figure: story.priced ? story.usd(used, partial: partial).map(HeaderWords.dollars) : tokens,
      before: story.priced ? tokens : nil, columns: true, leads: count != nil, mark: mark)
  }

  private static let names: [AgentSpendKind: String] = [
    .input: "Input", .cacheWrite: "Cache writes", .cacheRead: "Cache reads", .output: "Output", .other: "Other",
  ]

  private func go(_ step: String?) {
    lit = nil
    stepped = nil
    withAnimation(still ? nil : FieldMotion.island(0.26)) { enter(step) }
  }
}
