import FieldAgents
import FieldProduct

// PF-24, PF-25 — WHERE THE CONTEXT CARD STANDS (DESIGN.md §8 "The pane header's cards"), kept pure: at the whole
// window, in one of its parts, or a step further, in a row of a part that names what it holds.

struct ContextPage: Equatable {
  struct Line: Equatable {
    /// the id of the part it is, or is in
    let part: String
    let name: String
    /// after the name: how many, or whose
    var small: String?
    var figure: String?
    var tokens: Int64 = 0
    /// whose it is, for its glyph
    var kind: String?
    /// what a press on it goes into
    var step: String?
    /// there is none of it, or it can't be used
    var faint = false
  }

  /// what a row of the list wears before its name
  enum Mark: Equatable {
    /// its part's colour, as strong as its piece of the bar
    case chip(Double)
    /// what it is, or whose
    case glyph
  }

  /// the places of what was gone into: a part among the window's, then a row among the part's
  let open: [Int]
  /// how many of the steps an answer has nothing for: a later one may lack what was gone into
  let astray: Int
  /// its name and what it comes to, for the head. The whole window has none, and goes by the ring's percent
  let name: String?
  let words: String?
  let lines: [Line]
  /// those that are counted and not named
  let more: String?
  /// it has figures, for a bar to divide and its list to be the legend of
  let figured: Bool

  /// the parts whose rows are things, each with its own glyph, and what such a row holds
  private static let things = ["mcp": "tool", "skills": "skill", "instructions": "file"]

  /// `into`: a part by its id, then a row of it by its name.
  init(_ window: AgentContextResult?, into: [String]) {
    let parts = window?.parts ?? []
    let part = parts.firstIndex { $0.id == into.first }
    let rows = part.map { parts[$0].rows } ?? []
    let row = into.count > 1 ? rows.firstIndex { $0.name == into[1] && !$0.holds.isEmpty } : nil
    open = [part, row].compactMap { $0 }
    astray = window == nil ? 0 : into.count - open.count

    func figure(_ tokens: Int64?) -> String? { tokens.map(HeaderWords.tokens) }
    var tokens: Int64?
    if let part, let row {
      let (id, row) = (parts[part].id, rows[row])
      let count = row.count ?? Int64(row.holds.count)
      let many = Self.things[id].map { "\(count) \($0)\(count == 1 ? "" : "s")" } ?? "\(count)"
      (name, tokens) = (row.name, row.tokens)
      words = figure(row.tokens).map(HeaderWords.named) ?? many
      lines = row.holds.map { Line(part: id, name: $0.name, figure: figure($0.tokens), tokens: $0.tokens ?? 0) }
      more = count > row.holds.count ? "and \(count - Int64(row.holds.count)) more" : nil
    } else if let part {
      let part = parts[part]
      (name, tokens, more) = (part.name, part.tokens, nil)
      words = figure(part.tokens).map(HeaderWords.named) ?? part.count.map(String.init)
      lines = part.rows.map { row in
        Line(
          part: part.id, name: row.name, small: row.count.map(String.init) ?? row.of,
          figure: row.off ?? figure(row.tokens), tokens: row.tokens ?? 0, kind: row.kind,
          step: row.holds.isEmpty ? nil : row.name, faint: row.off != nil)
      }
    } else {
      (name, words, more) = (nil, nil, nil)
      lines = parts.map { part in
        let none = part.isNone
        return Line(
          part: part.id, name: part.name, small: none ? nil : part.count.map(String.init),
          figure: none ? "None" : figure(part.tokens), tokens: part.tokens ?? 0,
          step: part.rows.isEmpty ? nil : part.id, faint: none)
      }
    }
    figured = lines.contains { $0.tokens > 0 } && (open.isEmpty || (tokens ?? 0) > 0)
  }

  /// The whole window always has one, with its total in it before anything else is known.
  var bar: Bool { open.isEmpty || figured }

  /// The bar's figures, as speech says them. nil: it has none.
  var spoken: String? {
    let figures = lines.filter { $0.tokens > 0 }.map { "\($0.name) \(HeaderWords.tokens($0.tokens))" }
    return figures.isEmpty ? nil : figures.joined(separator: ", ")
  }

  func mark(at place: Int) -> Mark? {
    let glyph = open.count < 2 && Self.things[lines[place].part] != nil
    if open.isEmpty { return figured || !glyph ? .chip(1) : .glyph }
    return glyph ? .glyph : figured ? .chip(ContextBarLayout.shade(place)) : nil
  }
}

extension AgentContextPart {
  /// Nothing of it is in the window. A part the agent counts and names none of has no rows either.
  var isNone: Bool { rows.isEmpty && (tokens ?? 0) == 0 && (count ?? 0) == 0 }
}
