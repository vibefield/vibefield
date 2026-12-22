import CoreGraphics

/// PF-25 — what of the band's row is drawn where it doesn't all fit (DESIGN.md §8 "The phone's live card is its
/// terminal"): the cost goes first, then the effort, then the badge's name is cut short, and last the model's. Every
/// one of them is in its card.
struct HeaderFit: Equatable {
  /// The row's words. One it hasn't got is nil and takes no room.
  struct Words: Equatable {
    var model: String
    /// its effort, and a mode that is on
    var levels: [String] = []
    var share: String?
    var time: String?
    var cost: String?
    /// the badge's
    var name: String
  }

  /// the words after the model's
  let levels: Bool
  let cost: Bool
  /// the widest the model's name may be; nil: whole
  let model: CGFloat?
  /// the widest the badge's name may be; nil: whole
  let name: CGFloat?

  /// `switches`: the model wears its chevron. `measure` gives a word's width in the pill's type or the badge's.
  init(_ words: Words, switches: Bool, width: CGFloat, measure: (String, Face) -> CGFloat) {
    let model = measure(words.model, .pill)
    let name = measure(words.name, .badge)

    func pill(levels: Bool, cost: Bool) -> CGFloat {
      func after(_ word: String) -> CGFloat {
        2 * Self.dotGap + measure(Self.dot, .pill) + measure(word, .pill)
      }
      let second = levels ? words.levels.map(after).reduce(0, +) : 0
      var parts = [model + second + (switches ? Self.gap + Self.chevron : 0)]
      if let share = words.share { parts.append(Self.ring + Self.gap + measure(share, .pill)) }
      if let time = words.time { parts.append(measure(time, .pill) + (cost ? words.cost.map(after) ?? 0 : 0)) }
      let count = CGFloat(parts.count)
      return parts.reduce(0, +) + 2 * Self.side * count + 2 * (Self.end - Self.side) + count - 1
    }

    let room = width - Self.lead - Self.trail - Self.apart
    let badge = Self.badge + name
    cost = pill(levels: true, cost: true) + badge <= room
    levels = cost || pill(levels: true, cost: false) + badge <= room
    let over = pill(levels: levels, cost: cost) + badge - room
    let cut = min(over, max(0, badge - Self.leastBadge))
    // a word that is cut ends where its last whole letter does
    func whole(_ room: CGFloat, _ face: Face) -> CGFloat {
      let letter = measure("0123456789", face) / 10
      return max(0, (room / letter).rounded(.down) * letter)
    }
    self.name = over > 0 ? whole(name - cut, .badge) : nil
    self.model = over > cut && over > 0 ? whole(model - (over - cut), .pill) : nil
  }

  enum Face { case pill, badge }

  // The band's measures.

  /// from the band's top to the pill's, the pill, and from its foot to the band's: its buttons are as tall as the band
  static let above: CGFloat = 12, tall: CGFloat = 28, below: CGFloat = 4
  /// what the band keeps clear at its two ends, and between the pill and the badge
  static let lead: CGFloat = 20, trail: CGFloat = 24, apart: CGFloat = 10
  /// a part's padding: beside a hairline, and at the pill's round ends
  static let side: CGFloat = 9, end: CGFloat = 12
  static let gap: CGFloat = 5, ring: CGFloat = 12, chevron: CGFloat = 7
  static let dot = "·", dotGap: CGFloat = 3.5
  /// the sign before a level that is held to turn on
  static let sign: CGFloat = 11, signGap: CGFloat = 3
  /// the badge without its name: two marks of 11, their gaps of 6 and its padding
  static let badge: CGFloat = 54
  /// the least of it that is drawn: three letters of its name and the mark that says it was cut
  static let leastBadge: CGFloat = 84
}
