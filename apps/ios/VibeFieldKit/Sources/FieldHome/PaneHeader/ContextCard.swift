import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

/// PF-24, PF-25 — WHAT IS IN A RUN'S CONTEXT WINDOW, the card under the pill's ring (DESIGN.md §8 "The pane header's
/// cards"). The run's desktop puts every word on it. A press on a part, in the bar or the list, goes into it, and on a
/// server or a source of skills that names what it holds, a step further.
struct ContextCard: View {
  /// the ring's own percent, so the two never disagree
  let percent: Int
  /// the catalog's key of the agent's mark
  let agent: String
  let door: PaneHeaderDoor?
  let open: PaneHeader.Open
  let room: CGFloat
  let enter: (String?) -> Void
  /// opens History at the run's own conversation; nil: its agent has named none
  let onHistory: (() -> Void)?

  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var read = HeaderRead<AgentContextResult>()
  @State private var lit: Int?

  private var window: AgentContextResult? { read.answer }

  var body: some View {
    let page = ContextPage(window, into: open.into)
    HeaderCardSheet(open: open, room: room) {
      head(page)
      if page.bar {
        ContextBar(
          window: window, percent: percent, open: page.open, lit: lit, width: HeaderCard.width - 2 * HeaderCard.side,
          onPress: { if let step = page.lines[$0].step { go(step) } }
        )
        .accessibilityLabel(page.spoken ?? "\(percent)% full")
        .padding(.horizontal, HeaderCard.side)
        .padding(.top, 9)
        .padding(.bottom, 6)
        .takesPlace()
      }
    } rows: {
      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(page.lines.enumerated()), id: \.offset) { at, line in
          row(line, at: at, in: page).padding(.horizontal, HeaderCard.side - 10)
        }
        if let line = page.more ?? (unreadable ? "What's in it can't be read here." : nil) {
          HeaderCardLine(words: line)
        }
      }
      .padding(.bottom, 8)
    }
    .onChange(of: percent, initial: true) { ask() }
    // an answer that was not read yet is asked for once more
    .onChange(of: window?.reason) { _, reason in
      if reason == "unread" { ask() }
    }
    // a later answer may lack what was gone into: out of it, a step at a time
    .onChange(of: page.astray) { _, astray in
      if astray > 0 { go(nil) }
    }
  }

  private func ask() {
    guard let door else { return }
    read.ask(gap: .seconds(2)) { try await door.context() }
  }

  /// Nobody can say this agent's parts, or its desktop gave no answer.
  private var unreadable: Bool {
    if let window { return window.parts == nil && window.reason != "unread" }
    return door == nil || read.failure != nil
  }

  private func go(_ step: String?) {
    lit = nil
    withAnimation(still ? nil : FieldMotion.island(0.38)) { enter(step) }
  }

  // MARK: - The head

  private func head(_ page: ContextPage) -> some View {
    HStack(spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        if let name = page.name {
          HeaderCardBack(name: name) { go(nil) }
          words(page.words)
        } else {
          Text("\(percent)%")
            .font(ChromeType.sans(23, .semibold).monospacedDigit())
            .tracking(ChromeType.tracking(-0.02, of: 23))
            .foregroundStyle(ChromePalette.ink)
          words(window.flatMap { HeaderWords.window($0, ring: percent) })
        }
      }
      .id(open.into)
      .takesPlace()
      Spacer(minLength: 0)
      if let onHistory {
        HeaderCardWay(label: "Open in History", action: onHistory) { FieldGlyph(.history, size: 16) }
      }
    }
    .lineLimit(1)
    .frame(height: 28)
    .padding(.top, 11)
    .padding(.leading, HeaderCard.side)
    .padding(.trailing, 10)
  }

  @ViewBuilder
  private func words(_ words: String?) -> some View {
    if let words {
      Text(words)
        .font(ChromeType.sans(12, .medium).monospacedDigit())
        .foregroundStyle(ChromePalette.inkTertiary)
    }
  }

  // MARK: - The list

  @ViewBuilder
  private func row(_ line: ContextPage.Line, at place: Int, in page: ContextPage) -> some View {
    let light = { (held: Bool) in lit = held && line.tokens > 0 ? place : nil }
    if let step = line.step {
      Button {
        go(step)
      } label: {
        drawn(line, mark: page.mark(at: place), code: !page.open.isEmpty)
      }
      .buttonStyle(HeaderRowPress(pressed: light))
      .id(step)
    } else {
      HeaderStillRow(pressed: light) {
        drawn(line, mark: page.mark(at: place), code: !page.open.isEmpty)
          // one that opens nothing keeps its figure in the others' column
          .padding(.trailing, page.lines.contains { $0.step != nil } && !line.faint ? 20 : 0)
      }
      .disabled(line.faint)
    }
  }

  /// `code`: the names in a server's part and in the instructions' are code, and the parts' own are not.
  private func drawn(_ line: ContextPage.Line, mark: ContextPage.Mark?, code: Bool) -> some View {
    HeaderCardRow(
      name: line.name, mono: code && (line.part == "mcp" || line.part == "instructions"), small: line.small,
      figure: line.figure, leads: line.step != nil, marked: mark != nil, faint: line.faint
    ) {
      if case .chip(let shade) = mark {
        RoundedRectangle(cornerRadius: 3)
          .fill((HeaderSkin(scheme: scheme).part(line.part) ?? ChromePalette.ink.opacity(0.72)).opacity(shade))
          .frame(width: 10, height: 10)
      } else {
        glyph(line)
      }
    }
  }

  /// What a thing is, or whose.
  @ViewBuilder
  private func glyph(_ line: ContextPage.Line) -> some View {
    switch (line.part, line.kind) {
    case ("mcp", "vibefield"), ("skills", "vibefield"): FieldGlyph(.sparkle, size: 15)
    case ("mcp", _): FieldGlyph(.link, size: 15)
    case ("instructions", _): FieldGlyph(.document, size: 15)
    case ("skills", "agent"): AgentGlyph(mark: agent, letterSize: 11).frame(width: 14, height: 14)
    case ("skills", "yours"): FieldGlyph(.person, size: 15)
    case ("skills", "project"): FieldGlyph(.folder, size: 15)
    default: FieldGlyph(.plugin, size: 15)
    }
  }
}
