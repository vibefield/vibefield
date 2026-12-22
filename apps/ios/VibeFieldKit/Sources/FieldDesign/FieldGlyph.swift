import SwiftUI
import UIKit

/// The chrome's glyph set (DESIGN.md §13) on the phone: template images
/// generated from `tooling/glyphs` — the same drawings the desktop draws, so
/// the two apps share one geometry. A glyph is `currentColor` and nothing
/// else; the host tints it with `foregroundStyle`, as it would text.
public enum FieldGlyphName: String, CaseIterable, Sendable {
  case keyboard
  case mic
  /// `>_` — the rail's terminal key and a peer's bare shell.
  case prompt
  case plus
  case `return`
  /// Drawn pointing up; turn it for the cursor keys.
  case arrow
  case ellipsis
  case backspace
  case scanText = "scantext"
  case snippets
  case clipboard
  /// PJ-7 — the Session Glyphs (DESIGN.md §13): `terminal`'s window with its
  /// verb — a plus for New agent, play for Resume, the arrow coming in through
  /// the opened wall for Jump to.
  case start
  case resume
  case jump
  /// IOS-10a — Settings' rows (DESIGN.md §13, the rail's own drawings): a tick
  /// for what the phone can do, Appearance's sun, Terminal's window, About's
  /// package, a page that opens outside the app, and the credits' document.
  case check
  case sun
  case terminal
  case package
  case outward
  case document
  /// WI-3 — Settings › This phone › Lock: a padlock, shut (DESIGN.md §13). It was the set's `tape` until that was drawn as
  /// tape (OM-D8, 2026-12-16); the drawing is the same.
  case lock
  /// IOS-12c — the phone's thread (DESIGN.md §8 "The phone's Chat", §13's drawings): a turn's tools (`code`),
  /// VibeField's notify (`message`) and a crew's start (`agents`); the earlier conversations' `chevron`; and the
  /// hello's three starters (`agents`, `session`, `duplicate`; the second wore `panes` until SG-D1 A, 2026-12-01).
  case code
  case message
  case agents
  case chevron
  case duplicate
  /// SG-D1 A (2026-12-01; DESIGN.md §13 "The session family") — `session`, the terminal's window holding the agent at
  /// work: the Field tab, as Godview's cell wears it on the Mac, and the hello's second starter. `history` is the
  /// History tab's and wherever the phone marks History, the Mac's own clock turning back.
  case session
  case history
  /// IOS-12f — New spark (DESIGN.md §8 "The phone's Chat", §13's drawings): its door beside Chat's title (`sparkle`,
  /// the Mac's create) and ↻ Another face (`reset`).
  case sparkle
  case reset
  /// Item 586 — the launch sheet (DESIGN.md §8, "The phone's launch sheet asks two things"): a recent folder's pill,
  /// Start's folder and Browse's rows (`folder`), Browse's search circle and field (`search`), the sheet's close
  /// circle (`close`).
  case folder
  case search
  case close
  /// DV-D1 A (2026-12-01; DESIGN.md §8 "The phone's corner", amended that day) — the Me menu's Devices row, as the
  /// Mac's Me menu wears it: your desktops folded into one row that opens the Devices sheet.
  case mesh
  /// AP-7d (2026-12-04; DESIGN.md §8 "The phone's Apps") — a URL page's card: §13's `link`, over the site's host; and an MCP server in the context card.
  case link
  /// PF-25 (DESIGN.md §8 "The pane header's cards") — whose a source of skills is, in the context card: yours
  /// (`person`), or a plugin's.
  case person
  case plugin

  var assetName: String { "glyph-\(rawValue)" }

  /// The same template asset for UIKit, at its own 24: the system tab bar on iOS 26 takes a `UIImage`, and the Field
  /// and History tabs wear `session` and `history` there as the earlier bar does (SG-D1 A, 2026-12-01).
  public var uiImage: UIImage? {
    UIImage(named: assetName, in: .module, compatibleWith: nil)?.withRenderingMode(.alwaysTemplate)
  }
}

public struct FieldGlyph: View {
  public let name: FieldGlyphName
  public let size: CGFloat
  /// Degrees clockwise.
  public let turn: Double

  public init(_ name: FieldGlyphName, size: CGFloat, turn: Double = 0) {
    self.name = name
    self.size = size
    self.turn = turn
  }

  public var body: some View {
    Image(name.assetName, bundle: .module)
      .renderingMode(.template)
      .resizable()
      .scaledToFit()
      .frame(width: size, height: size)
      .rotationEffect(.degrees(turn))
  }

  /// The box that reads at the size an SF Symbol read at `pointSize`: a
  /// symbol's optical size sits about a quarter over its point size, and the
  /// drawing's live area sits a quarter inside its box.
  public static func box(for pointSize: CGFloat) -> CGFloat {
    (pointSize * 1.25).rounded()
  }
}
