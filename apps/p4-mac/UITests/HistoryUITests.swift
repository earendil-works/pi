// Back, Forward and Home as a person uses them, against a p4 from this checkout the tests start for this class
// (`Support/P4.swift`), through XCUIAutomation: Back and Forward the bar's first item, after the window buttons and
// before the Pi switcher; both disabled on the first page (the sign-in's document behind it is no step), Back enabled
// once the page moved, and the page goes back and forward by the bar's buttons and by the History menu's ⌘[ and ⌘],
// each disabled where there is nowhere to go; the menu's Home (⇧⌘H) shows the Pi's home in a new history entry. Run
// with `xcodebuild test -testPlan UITests -only-testing:PiUITests/HistoryUITests`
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
	private var historyMenu: XCUIElement { app.menuBars.menuBarItems["History"] }

	func testBackAndForwardLeadTheBarAndTheyAndHomeMoveThePageByButtonAndByKey() throws {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
		// The bar's order: the window buttons, Back and Forward, the switcher.
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(back.waitForExistence(timeout: 10) && switcher.exists)
		XCTAssertLessThan(window.buttons[XCUIIdentifierCloseWindow].frame.maxX, back.frame.minX)
		XCTAssertLessThan(back.frame.maxX, forward.frame.maxX)
		XCTAssertLessThanOrEqual(forward.frame.maxX, switcher.frame.minX)
		// The first page: the sign-in's document behind it is no step.
		XCTAssertFalse(back.isEnabled)
		XCTAssertFalse(forward.isEnabled)
		XCTAssertFalse(menuItem("Back").isEnabled)
		XCTAssertTrue(menuItem("Home").isEnabled)
		closeHistoryMenu()
		// The person menu's Your page: a step inside the page.
		zoomToDesktopWidth()
		let person = window.webViews.firstMatch.descendants(matching: .any).matching(
			NSPredicate(
				format: "(title ==[c] %@ OR label ==[c] %@) AND elementType == %d", NSUserName(), NSUserName(),
				XCUIElement.ElementType.popUpButton.rawValue)
		).firstMatch
		XCTAssertTrue(person.waitForExistence(timeout: 30), "no person menu")
		// The page's controls are clicked where they are drawn: XCUIAutomation finds a web view's popup not hittable.
		person.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		let yourPage = window.webViews.firstMatch.menuItems.matching(
			NSPredicate(format: "label == %@ OR title == %@", "Your page", "Your page")
		).firstMatch
		XCTAssertTrue(yourPage.waitForExistence(timeout: 10), "no Your page")
		// Chosen by keyboard: the popup's items move as it opens, and a click at a frame read meanwhile misses.
		app.typeKey(.downArrow, modifierFlags: [])
		app.typeKey(.return, modifierFlags: [])
		wait(until: "Back enabled") { self.back.isEnabled }
		XCTAssertFalse(forward.isEnabled)
		// The bar's buttons.
		back.click()
		wait(until: "back on the first page") { !self.back.isEnabled && self.forward.isEnabled }
		forward.click()
		wait(until: "forward on Your page") { self.back.isEnabled && !self.forward.isEnabled }
		// The History menu's keys.
		app.typeKey("[", modifierFlags: .command)
		wait(until: "back by ⌘[") { !self.back.isEnabled && self.forward.isEnabled }
		XCTAssertTrue(menuItem("Forward").isEnabled)
		XCTAssertFalse(menuItem("Back").isEnabled)
		closeHistoryMenu()
		app.typeKey("]", modifierFlags: .command)
		wait(until: "forward by ⌘]") { self.back.isEnabled && !self.forward.isEnabled }
		// Home from Your page: the Pi's home in a new entry, Your page behind it.
		app.typeKey("h", modifierFlags: [.command, .shift])
		// The page names its home in its title bar (Your page names none).
		let home = window.webViews.firstMatch.descendants(matching: .any).matching(
			NSPredicate(format: "label == %@ OR title == %@ OR value == %@", "Home", "Home", "Home")
		).firstMatch
		XCTAssertTrue(home.waitForExistence(timeout: 10), "the page shows its home")
		app.typeKey("[", modifierFlags: .command)
		wait(until: "back on Your page, home ahead") { self.back.isEnabled && self.forward.isEnabled }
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

	/// Zooms a window narrower than p4's desktop layout (48rem), whose person menu is in the top bar.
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
