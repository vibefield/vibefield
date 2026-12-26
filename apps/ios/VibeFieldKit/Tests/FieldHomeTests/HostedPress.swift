import SwiftUI
import Testing
import UIKit

@testable import FieldHome

// SA-12 (2026-12-26) — A PRESS IN THE KIT'S TEST WINDOW. A test cannot touch a SwiftUI view, but it can press one as
// VoiceOver does, by its accessibility element. SwiftUI makes those elements only while something reads them, so a suite
// that presses says so for its own length: `@Suite(…, .elementsRead)`.

/// The suite's rows find SwiftUI's accessibility elements. The switch is the simulator's and outlives the run, so it is
/// put back as the suite ends, whether or not a row failed.
struct ElementsRead: SuiteTrait, TestScoping {
  func provideScope(
    for test: Test, testCase: Test.Case?, performing function: @Sendable () async throws -> Void
  ) async throws {
    let was = try Self.turn(1)
    do {
      try await function()
    } catch {
      _ = try Self.turn(was)
      throw error
    }
    _ = try Self.turn(was)
  }

  /// The system's own switch for a program that reads the screen's elements (libAccessibility), and what it was.
  private static func turn(_ on: Int32) throws -> Int32 {
    typealias Read = @convention(c) () -> Int32
    typealias Write = @convention(c) (Int32) -> Void
    let root = ProcessInfo.processInfo.environment["SIMULATOR_ROOT"] ?? ""
    let library = try #require(dlopen("\(root)/usr/lib/libAccessibility.dylib", RTLD_NOW))
    let read = try #require(dlsym(library, "_AXSAutomationEnabled"))
    let write = try #require(dlsym(library, "_AXSSetAutomationEnabled"))
    let was = unsafeBitCast(read, to: Read.self)()
    unsafeBitCast(write, to: Write.self)(on)
    return was
  }
}

extension Trait where Self == ElementsRead {
  static var elementsRead: Self { Self() }
}

extension HostedPage {
  /// Every accessibility element in the window called `label`.
  func elements(_ label: String) -> [NSObject] {
    // each element is held until the walk ends: SwiftUI makes them as they are asked for
    var seen: [ObjectIdentifier: NSObject] = [:]
    var found: [NSObject] = []
    func walk(_ element: NSObject) {
      guard seen.updateValue(element, forKey: ObjectIdentifier(element)) == nil else { return }
      if element.accessibilityLabel == label { found.append(element) }
      for child in element.accessibilityElements ?? [] { (child as? NSObject).map(walk) }
      for view in (element as? UIView)?.subviews ?? [] { walk(view) }
    }
    walk(window)
    return found
  }

  func element(_ label: String) -> NSObject? { elements(label).last }

  /// Presses the element called `label`, as VoiceOver's double tap does. False: there is none, or it took no press.
  func press(_ label: String) -> Bool { element(label)?.accessibilityActivate() ?? false }

  /// Waits for `what`, five seconds at most.
  func until(_ what: () -> Bool) async throws {
    for _ in 0..<250 {
      window.layoutIfNeeded()
      if what() { return }
      try await Task.sleep(for: .milliseconds(20))
    }
  }

  /// Every scroll view in the window. What stands inside one of SwiftUI's has no element to be found by.
  var scrolls: [UIScrollView] {
    func all(in view: UIView) -> [UIScrollView] {
      ((view as? UIScrollView).map { [$0] } ?? []) + view.subviews.flatMap(all(in:))
    }
    return all(in: window)
  }

  /// The thread's own field.
  var field: UITextView? { scrolls.lazy.compactMap { $0 as? UITextView }.first }
}
