// What an accessibility client reads of the views a suite in `OnScreen` shows: AppKit's tree, built while the test
// asks for it (`withAccessibilityTree`), and a view's labels in it, for a check of what a SwiftUI view says where the
// drawn text can't be read back.

import AppKit

/// Runs `body` with AppKit building the tree a screen reader reads, then puts the app's state back.
///
/// AppKit builds that tree only with AXEnhancedUserInterface on (without it a hosted SwiftUI view has no elements and
/// a page none: measured). The attribute is no public one: the NSAccessibility protocol has no setter for it, and the
/// AXUIElement API answers kAXErrorNotImplemented for one's own process (measured), so the deprecated attribute calls
/// stay, with their warnings.
@MainActor func withAccessibilityTree<T>(_ body: () async throws -> T) async rethrows -> T {
	let enhanced = NSAccessibility.Attribute(rawValue: "AXEnhancedUserInterface")
	let before = NSApp.accessibilityAttributeValue(enhanced)
	NSApp.accessibilitySetValue(NSNumber(value: true), forAttribute: enhanced)
	defer { NSApp.accessibilitySetValue(before ?? NSNumber(value: false), forAttribute: enhanced) }
	return try await body()
}

extension NSView {
	/// The labels of the accessibility elements below the view (itself included), depth first, as an accessibility
	/// client reads them (in `withAccessibilityTree`); an element without one is passed over.
	@MainActor var accessibilityLabels: [String] {
		Self.labels(of: self)
	}

	/// The labels of `element` and the elements below it, depth first.
	///
	/// Asked by message, not through `NSAccessibilityProtocol`: SwiftUI's elements answer its messages without
	/// declaring it (measured on macOS 27: a cast to it fails for a button's element).
	@MainActor private static func labels(of element: AnyObject) -> [String] {
		let own = (element.accessibilityLabel?() ?? nil).map { [$0] } ?? []
		let children = (element.accessibilityChildren?() ?? nil) ?? []
		return own + children.flatMap { labels(of: $0 as AnyObject) }
	}
}
