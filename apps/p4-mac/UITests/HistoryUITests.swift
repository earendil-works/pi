// Back, Forward and Home as a person uses them, against a p4 from this checkout the tests start for this class
// (`Support/P4.swift`), through XCUIAutomation: Back and Forward the bar's first item, after the window buttons and
// before Home and the Pi switcher; both disabled on the first page (the sign-in's document behind it is no step), Back enabled
// once the page moved, and the page goes back and forward by the bar's buttons and by the History menu's ⌘[ and ⌘],
// each disabled where there is nowhere to go; the menu's Home (⇧⌘H) shows the Pi's home in a new history entry, and so
// does the bar's Home, the item before the switcher. Reload,
// by ⌘R and by View › Reload, loads the settings over the page again as a new document, in place: Back stays enabled.
// Reload's test lives here as it asserts Back, and uses this class's helpers and its p4 (one p4 per class).
// Run with `xcodebuild test -testPlan UITests -only-testing:PiUITests/HistoryUITests`
// (README "Test": it takes the screen).

import XCTest

@MainActor
final class HistoryUITests: XCTestCase {
	private var app: XCUIApplication!

	/// The p4 this class's tests show: started by its first test, stopped after its last (the class's `tearDown()`).
	private static var p4: P4?

	override func setUp() async throws {
		continueAfterFailure = false
		if Self.p4 == nil { Self.p4 = try await P4.start(pis: ["default"]) }
		app = XCUIApplication()
		app.launchEnvironment["CFFIXED_USER_HOME"] = try XCTUnwrap(Self.p4?.root).path
		app.launchArguments = ["-ApplePersistenceIgnoreState", "YES"]
		app.launch()
	}

	override class func tearDown() {
		// XCTest calls it on the main thread, after the class's last test.
		MainActor.assumeIsolated {
			p4?.stop()
			p4 = nil
		}
		super.tearDown()
	}

	override func tearDown() async throws {
		app?.terminate()
	}

	private var window: XCUIElement { app.windows.firstMatch }
	private var back: XCUIElement { window.toolbars.buttons["Back"] }
	private var forward: XCUIElement { window.toolbars.buttons["Forward"] }
	private var home: XCUIElement { window.toolbars.buttons["Home"] }
	private var historyMenu: XCUIElement { app.menuBars.menuBarItems["History"] }

	func testBackAndForwardLeadTheBarAndTheyAndHomeMoveThePageByButtonAndByKey() throws {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
		// The bar's order: the window buttons, Back and Forward, Home, the switcher.
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(back.waitForExistence(timeout: 10) && switcher.exists && home.exists)
		XCTAssertLessThan(window.buttons[XCUIIdentifierCloseWindow].frame.maxX, back.frame.minX)
		XCTAssertLessThan(back.frame.maxX, forward.frame.maxX)
		XCTAssertLessThanOrEqual(forward.frame.maxX, home.frame.minX)
		XCTAssertLessThanOrEqual(home.frame.maxX, switcher.frame.minX)
		XCTAssertTrue(home.isEnabled)
		// The first page: the sign-in's document behind it is no step.
		XCTAssertFalse(back.isEnabled)
		XCTAssertFalse(forward.isEnabled)
		XCTAssertFalse(menuItem("Back").isEnabled)
		XCTAssertTrue(menuItem("Home").isEnabled)
		closeHistoryMenu()
		// The account's settings, opened over the page: a step inside the page (its own history entry).
		zoomToDesktopWidth()
		let account = window.webViews.firstMatch.links.matching(
			NSPredicate(format: "label ==[c] %@", "\(NSUserName()), your settings")
		).firstMatch
		XCTAssertTrue(account.waitForExistence(timeout: 30), "no account in the top bar")
		// The page's controls are clicked where they are drawn.
		account.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		wait(until: "Back enabled") { self.back.isEnabled }
		XCTAssertFalse(forward.isEnabled)
		// The bar's buttons.
		back.click()
		wait(until: "back on the first page") { !self.back.isEnabled && self.forward.isEnabled }
		forward.click()
		wait(until: "forward on the settings") { self.back.isEnabled && !self.forward.isEnabled }
		// The History menu's keys.
		app.typeKey("[", modifierFlags: .command)
		wait(until: "back by ⌘[") { !self.back.isEnabled && self.forward.isEnabled }
		XCTAssertTrue(menuItem("Forward").isEnabled)
		XCTAssertFalse(menuItem("Back").isEnabled)
		closeHistoryMenu()
		app.typeKey("]", modifierFlags: .command)
		wait(until: "forward by ⌘]") { self.back.isEnabled && !self.forward.isEnabled }
		// Home from the settings: the Pi's home in a new entry, the settings behind it. A page step drops the settings
		// over the page.
		let settings = window.webViews.firstMatch.descendants(matching: .any).matching(
			NSPredicate(format: "label == %@ OR title == %@", "Your settings", "Your settings")
		).firstMatch
		XCTAssertTrue(settings.exists, "the settings are open")
		app.typeKey("h", modifierFlags: [.command, .shift])
		wait(until: "the settings closed") { !settings.exists }
		app.typeKey("[", modifierFlags: .command)
		wait(until: "back on the settings, home ahead") { self.back.isEnabled && self.forward.isEnabled }
		XCTAssertTrue(settings.waitForExistence(timeout: 10), "the settings again")
		// The bar's Home does the same: a new entry, so nothing ahead.
		home.click()
		wait(until: "the settings closed by the bar's Home") { !settings.exists && !self.forward.isEnabled }
		XCTAssertTrue(back.isEnabled)
	}

	func testCommandRAndViewReloadLoadTheSettingsAgainAsANewDocumentWithBackStillEnabled() throws {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
		// The account's settings over the page, so Back is enabled and the route is not the root; then their Keyboard
		// shortcuts, chosen in place.
		zoomToDesktopWidth()
		let page = window.webViews.firstMatch
		let account = page.links.matching(NSPredicate(format: "label ==[c] %@", "\(NSUserName()), your settings"))
			.firstMatch
		XCTAssertTrue(account.waitForExistence(timeout: 30), "no account in the top bar")
		account.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		wait(until: "Back enabled") { self.back.isEnabled }
		let shortcuts = page.links.matching(NSPredicate(format: "title == %@", "Keyboard shortcuts")).firstMatch
		XCTAssertTrue(shortcuts.waitForExistence(timeout: 10), "no Keyboard shortcuts in the settings")
		shortcuts.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		let search = page.textFields.matching(
			NSPredicate(
				format: "label == %@ OR title == %@ OR placeholderValue == %@", "Search commands", "Search commands",
				"Search commands")
		).firstMatch
		XCTAssertTrue(search.waitForExistence(timeout: 10), "no search in Keyboard shortcuts")
		reload(search) { self.app.typeKey("r", modifierFlags: .command) }
		reload(search) { self.app.menuBars.menuBarItems["View"].menuItems["Reload"].click() }
	}

	/// Types into the keyboard shortcuts' `search`, which only the page's state holds, has `reloading` reload, and
	/// waits until a new document shows the same settings, its search empty, with Back still enabled.
	private func reload(_ search: XCUIElement, by reloading: () -> Void) {
		search.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		search.typeText("reload")
		wait(until: "the search typed") { search.value as? String == "reload" }
		reloading()
		wait(until: "a new document, its search empty") {
			search.exists && !self.window.groups["loading"].exists && (search.value as? String ?? "").isEmpty
		}
		XCTAssertTrue(back.isEnabled, "no sign-in: the history kept")
	}

	/// The History menu's item `title`, the menu left open.
	private func menuItem(_ title: String) -> XCUIElement {
		historyMenu.click()
		let item = historyMenu.menuItems[title]
		XCTAssertTrue(item.waitForExistence(timeout: 5), "no \(title) in History")
		return item
	}

	/// Closes the History menu, and waits until it is gone: a key typed while it closes may reach no one.
	private func closeHistoryMenu() {
		app.typeKey(.escape, modifierFlags: [])
		// A closed menu's items stay in the tree, not hittable.
		wait(until: "the History menu closed") { !self.historyMenu.menuItems["Back"].isHittable }
	}

	/// Zooms a window narrower than p4's desktop layout (48rem), whose account is in the top bar.
	private func zoomToDesktopWidth() {
		guard window.frame.width < 800 else { return }
		app.menuBars.menuBarItems["Window"].menuItems["Zoom"].click()
		wait(until: "the window zoomed") { self.window.frame.width >= 800 }
	}

	/// Waits up to 10 s until `done` holds, named `what` in the failure.
	private func wait(until what: String, _ done: @escaping () -> Bool) {
		let expectation = expectation(for: NSPredicate { _, _ in done() }, evaluatedWith: nil)
		expectation.expectationDescription = what
		wait(for: [expectation], timeout: 10)
	}
}
