import FieldDesign
import FieldProduct
import SwiftUI

// SA-12 (2026-12-25; SA-D1 A; DESIGN.md §8 "The phone's Chat", "The pinned sparks") — THE PINNED SPARKS, first on
// Chat's page: a grid three across with no heading, in the order they were pinned, under the title and under Needs you
// while anything waits. The other sparks are the rows under it. A pin is its star at 84 over its name and its status's
// word, and in everything else it is a row: the same dot, the same press, the same held menu, and the same words to
// VoiceOver with "Pinned" after the status. The grid stands inside the list, so its stars join the list's one stage
// (§2.10). A pin is made and taken off on a desktop; the phone reads it (SA-11).

/// Chat's list in its two parts (pure): every spark stands once, in the grid or as a row under it.
struct ChatSparks {
  /// The order you pinned them. Every desktop's stand in that one order and none is cut, so with two desktops there may
  /// be more than five.
  let pins: [SparkEntry]
  /// The others, newest activity first.
  let rows: [SparkEntry]

  init(_ entries: [SparkEntry]) {
    pins = SparkEntries.pinned(entries)
    rows = SparkEntries.unpinned(entries)
  }

  /// What "Sparks · 3" says: the rows under it. With no row there is no heading.
  var count: Int? { rows.isEmpty ? nil : rows.count }
}

/// The grid. One `ForEach` over every pin, so a pin keeps its place on the stage when it moves to another row.
struct ChatPins: View {
  let pins: [SparkEntry]
  let ledger: ThreadLedger
  let now: Int64
  let onWake: (SparkSummary) -> Void
  let onOpen: (String) -> Void
  let onOpenPane: (AgentRemoteRow) -> Void

  static let across = 3
  /// Between two rows of the grid.
  static let rowGap: CGFloat = 18

  var body: some View {
    LazyVGrid(
      columns: Array(repeating: GridItem(.flexible(), spacing: 0, alignment: .top), count: Self.across),
      spacing: Self.rowGap
    ) {
      ForEach(pins) { entry in
        ChatPin(
          entry: entry, mark: ledger.mark(of: entry), now: now, onWake: onWake, onOpen: { onOpen(entry.spark.id) },
          onOpenPane: onOpenPane)
      }
    }
    .padding(.horizontal, ChatRow.side)
  }
}

/// One pin: a row's press, its held menu and its words to VoiceOver, on a star over its name.
struct ChatPin: View {
  let entry: SparkEntry
  let mark: ThreadMark?
  let now: Int64
  let onWake: (SparkSummary) -> Void
  let onOpen: () -> Void
  let onOpenPane: (AgentRemoteRow) -> Void

  var body: some View {
    ChatPinLook(entry: entry, mark: mark, live: ChatRow.atWork.contains(entry.status))
      .frame(maxWidth: .infinity)
      .contentShape(Rectangle())
      .onTapGesture(perform: onOpen)
      .contextMenu {
        acts
      } preview: {
        // a live star is the stage's and never in the view, so the pin the system lifts is drawn with a still
        ChatPinLook(entry: entry, mark: mark, live: false)
          .padding(16)
          .background(ChromePalette.paper)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(
        ChatWords.row(entry, time: SparkEntries.activityWords(at: entry.activityAt, now: now), mark: mark))
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, onOpen)
      .accessibilityActions { acts }
  }

  private var acts: some View { ChatRow.acts(entry, onWake: onWake, onOpenPane: onOpenPane) }
}

/// A pin as it is drawn: its star at 84, then 12 under it its name, with a row's dot before it, and its status's word.
/// A long name is cut with an ellipsis where its third of the width ends, never wrapped.
struct ChatPinLook: View {
  let entry: SparkEntry
  let mark: ThreadMark?
  let live: Bool

  static let face: CGFloat = 84
  /// From the face to the name.
  static let gap: CGFloat = 12
  /// From the dot to the name.
  static let dotGap: CGFloat = 6
  /// At each side of the words, so two names that are both cut never touch.
  static let side: CGFloat = 4

  var body: some View {
    VStack(spacing: 0) {
      SparkFaceView(seed: entry.spark.seed, status: entry.status.rawValue, size: Self.face, live: live)
      HStack(spacing: Self.dotGap) {
        if let mark { ChatDot(mark: mark) }
        Text(entry.spark.name)
          .font(ChromeType.sans(15, .semibold))
          .foregroundStyle(ChromePalette.ink)
      }
      .padding(.top, Self.gap)
      Text(entry.status.word)
        .font(ChromeType.sans(13))
        .foregroundStyle(entry.needsYou ? ChromePalette.attention : ChromePalette.inkTertiary)
        .padding(.top, 2)
    }
    .lineLimit(1)
    .padding(.horizontal, Self.side)
  }
}
