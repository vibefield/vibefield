import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

/// PF-24, PF-25 — WHAT IS IN A RUN'S CONTEXT WINDOW, the card under the pill's ring (DESIGN.md §8 "The pane header's
/// cards"). The run's desktop puts every word on it. A press on a part, in the bar or the list, opens what is in it.
struct ContextCard: View {
  /// the ring's own percent, so the two never disagree
  let percent: Int
  /// the catalog's key of the agent's mark
  let agent: String
  let door: PaneHeaderDoor?
  /// the id of the part that is opened
  let into: String?
  let enter: (String?) -> Void
  /// opens History at the run's own conversation; nil: its agent has named none
  let onHistory: (() -> Void)?

  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var read = HeaderRead<AgentContextResult>()
  @State private var lit: Int?

  private var window: AgentContextResult? { read.answer }
  private var parts: [AgentContextPart] { window?.parts ?? [] }
  private var opened: AgentContextPart? { parts.first { $0.id == into } }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      head
      ContextBar(
        window: window, percent: percent, open: parts.firstIndex { $0.id == into }, lit: lit,
        width: HeaderCard.width - 2 * HeaderCard.side, onPart: { if !parts[$0].rows.isEmpty { go(parts[$0].id) } }
      )
      .padding(.horizontal, HeaderCard.side)
      .padding(.top, 9)
      .padding(.bottom, 6)
      list
      if unreadable { HeaderCardLine(words: "What's in it can't be read here.") }
    }
    .padding(.bottom, 8)
    .onChange(of: percent, initial: true) { ask() }
    // an answer that was not read yet is asked for once more
    .onChange(of: window?.reason) { _, reason in
      if reason == "unread" { ask() }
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

  private func go(_ part: String?) {
    lit = nil
    withAnimation(still ? nil : FieldMotion.island(0.38)) { enter(part) }
  }

  // MARK: - The head

  private var head: some View {
    HStack(spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        if let opened {
          HeaderCardBack(name: opened.name) { go(nil) }
          words(opened.tokens.map { "\(HeaderWords.tokens($0)) tokens" } ?? opened.count.map { "\($0)" })
        } else {
          Text("\(percent)%")
            .font(ChromeType.sans(23, .semibold).monospacedDigit())
            .tracking(ChromeType.tracking(-0.02, of: 23))
            .foregroundStyle(ChromePalette.ink)
          words(window.map { "\(HeaderWords.tokens($0.usedTokens)) of \(HeaderWords.tokens($0.windowTokens))" })
        }
      }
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

  private var list: some View {
    VStack(spacing: 0) {
      if let opened {
        ForEach(Array(opened.rows.enumerated()), id: \.offset) { at, row in
          self.row(row, at: at, in: opened)
        }
      } else {
        ForEach(Array(parts.enumerated()), id: \.element.id) { at, part in
          let light = { (held: Bool) in lit = held && (part.tokens ?? 0) > 0 ? at : nil }
          if part.rows.isEmpty {
            HeaderStillRow(pressed: light) { self.row(part) }.disabled(part.isNone)
          } else {
            Button {
              go(part.id)
            } label: {
              self.row(part)
            }
            .buttonStyle(HeaderRowPress(pressed: light))
          }
        }
      }
    }
    .padding(.horizontal, HeaderCard.side - 10)
    .headerPage(opened != nil, still: still)
  }

  private func row(_ part: AgentContextPart) -> some View {
    let none = part.isNone
    return HeaderCardRow(
      name: part.name, small: none ? nil : part.count.map(String.init),
      figure: none ? "None" : part.tokens.map(HeaderWords.tokens), leads: !part.rows.isEmpty, faint: none
    ) {
      if colored { chip(color(part)) } else { mark(nil, in: part) }
    }
    // a part that opens nothing keeps its figure in the others' column
    .padding(.trailing, part.rows.isEmpty && !none ? 20 : 0)
  }

  /// The bar has a colour for each part, and the list says whose it is.
  private var colored: Bool { parts.contains { ($0.tokens ?? 0) > 0 } }

  private func color(_ part: AgentContextPart) -> Color {
    HeaderSkin(scheme: scheme).part(part.id) ?? ChromePalette.ink.opacity(0.72)
  }

  private func chip(_ color: Color) -> some View {
    RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 10, height: 10)
  }

  private func row(_ row: AgentContextRow, at: Int, in part: AgentContextPart) -> some View {
    // its place among the rows the bar has pieces of
    let piece = (row.tokens ?? 0) > 0 ? part.rows[..<at].filter { ($0.tokens ?? 0) > 0 }.count : nil
    let named = part.id == "mcp" || part.id == "instructions"
    return HeaderStillRow {
      lit = $0 ? piece : nil
    } label: {
      HeaderCardRow(
        name: row.name, mono: named, small: row.count.map(String.init) ?? row.of,
        figure: row.off ?? row.tokens.map(HeaderWords.tokens), faint: row.off != nil
      ) {
        mark(row.kind, in: part, shade: ContextBarLayout.shade(piece ?? 0))
      }
    }
  }

  /// Whose a row of a part is, or the shade of its piece where every row is the agent's own.
  @ViewBuilder
  private func mark(_ kind: String?, in part: AgentContextPart, shade: Double = 1) -> some View {
    switch (part.id, kind) {
    case ("mcp", "vibefield"), ("skills", "vibefield"): FieldGlyph(.sparkle, size: 15)
    case ("mcp", _): FieldGlyph(.link, size: 15)
    case ("instructions", _): FieldGlyph(.document, size: 15)
    case ("skills", "agent"): AgentGlyph(mark: agent, letterSize: 11).frame(width: 14, height: 14)
    case ("skills", "yours"): FieldGlyph(.person, size: 15)
    case ("skills", "project"): FieldGlyph(.folder, size: 15)
    case ("skills", _): FieldGlyph(.plugin, size: 15)
    default: chip(color(part).opacity(shade))
    }
  }
}

extension AgentContextPart {
  /// Nothing of it is in the window. A part the agent counts and names none of has no rows either.
  var isNone: Bool { rows.isEmpty && (tokens ?? 0) == 0 && (count ?? 0) == 0 }
}
