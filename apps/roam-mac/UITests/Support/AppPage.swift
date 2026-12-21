// What the UI tests do with the app's window and the Pi Roam page in it: wait for something to hold, zoom a window to
// Pi Roam's desktop layout (whose account is in the top bar), and open the account's Keyboard shortcuts over the page,
// whose search field holds what only the page's state holds.

import XCTest

extension XCTestCase {
	/// Waits up to 10 s until `done` holds, named `what` in the failure.
	func wait(until what: String, _ done: @escaping () -> Bool) {
		let expectation = expectation(for: NSPredicate { _, _ in done() }, evaluatedWith: nil)
		expectation.expectationDescription = what
		wait(for: [expectation], timeout: 10)
	}

	/// Zooms `window` of `app` when it is narrower than Pi Roam's desktop layout (48rem).
	@MainActor func zoomToDesktopWidth(_ window: XCUIElement, of app: XCUIApplication) {
		guard window.frame.width < 800 else { return }
		app.menuBars.menuBarItems["Window"].menuItems["Zoom"].click()
		wait(until: "the window zoomed") { window.frame.width >= 800 }
	}

	/// Opens the account's settings over the page in `window`, then their Keyboard shortcuts, chosen in place; the
	/// page's controls are clicked where they are drawn.
	///
	/// - Returns: The Keyboard shortcuts' search field.
	@MainActor func openKeyboardShortcuts(in window: XCUIElement) -> XCUIElement {
		let page = window.webViews.firstMatch
		let account = page.links.matching(NSPredicate(format: "label ==[c] %@", "\(NSUserName()), your settings"))
			.firstMatch
		XCTAssertTrue(account.waitForExistence(timeout: 30), "no account in the top bar")
		let shortcuts = page.links.matching(NSPredicate(format: "title == %@", "Keyboard shortcuts")).firstMatch
		// Pressed again while the settings did not open: on a fresh Pi's first page (a class's first test) a press
		// right after the page showed can come before the page takes it there (measured).
		for _ in 0..<3 where !shortcuts.exists {
			account.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
			_ = shortcuts.waitForExistence(timeout: 10)
		}
		XCTAssertTrue(shortcuts.exists, "no Keyboard shortcuts in the settings")
		shortcuts.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		let search = page.textFields.matching(
			NSPredicate(
				format: "label == %@ OR title == %@ OR placeholderValue == %@", "Search commands", "Search commands",
				"Search commands")
		).firstMatch
		XCTAssertTrue(search.waitForExistence(timeout: 10), "no search in Keyboard shortcuts")
		return search
	}
}
