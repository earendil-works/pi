// The page's downloads as a person makes them, against a Pi Roam server from this checkout the tests start for this
// class (`Support/PiRoam.swift`), through XCUIAutomation: Export in the account's Keyboard shortcuts (a link with
// `download` to a `data:` address) saves `pi-keys.json` into the home's Downloads folder, and the Downloads button
// comes at the bar's trailing end, after the switcher; it opens the list, which shows the file, and closes it again,
// and View › Show Downloads opens it again. A held ⌥⌘L opens the list once, its repeats skipped, and a second closes it
// (with the runner trusted to post keys: Support/HeldKey.swift). Run with `xcodebuild test -testPlan UITests
// -only-testing:PiUITests/DownloadsUITests` (README "Test": it takes the screen).

import XCTest

@MainActor
final class DownloadsUITests: XCTestCase {
	private var app: XCUIApplication!
	/// The dev app's user defaults its runs write, as they were before the test.
	private var kept: KeptDefaults?

	/// The Pi Roam server this class's tests show: started by its first test, stopped after its last (the class's
	/// `tearDown()`).
	private static var roam: PiRoam?

	override func setUp() async throws {
		continueAfterFailure = false
		kept = KeptDefaults()
		if Self.roam == nil { Self.roam = try await PiRoam.start(pis: ["default"]) }
		app = XCUIApplication()
		app.launchEnvironment["CFFIXED_USER_HOME"] = try XCTUnwrap(Self.roam?.root).path
		// The question whether to keep the Pi servers running stopped, as a person's answer would (PiUITests).
		app.launchArguments = ["-ApplePersistenceIgnoreState", "YES", "-askToKeepPiRunning", "NO"]
		app.launch()
	}

	override class func tearDown() {
		// XCTest calls it on the main thread, after the class's last test.
		MainActor.assumeIsolated {
			roam?.stop()
			roam = nil
		}
		super.tearDown()
	}

	override func tearDown() async throws {
		app?.terminate()
		kept?.putBack()
	}

	private var window: XCUIElement { app.windows.firstMatch }
	private var downloads: XCUIElement { window.toolbars.buttons["Downloads"] }
	private var list: XCUIElement { app.popovers.firstMatch }

	func testAnExportIsSavedIntoDownloadsAndTheBarsButtonAndViewShowDownloadsOpenItsList() throws {
		try export()
		// The bar's trailing end: after everything else in the bar.
		XCTAssertLessThan(window.descendants(matching: .any)["Switch Pi"].firstMatch.frame.maxX, downloads.frame.minX)
		downloads.click()
		wait(until: "the list open") { self.list.exists }
		XCTAssertTrue(list.staticTexts["pi-keys.json"].exists, "the export in the list")
		downloads.click()
		wait(until: "the list closed by the button") { !self.list.exists }
		app.menuBars.menuBarItems["View"].menuItems["Show Downloads"].click()
		wait(until: "the list open from the View menu") { self.list.exists }
	}

	func testAHeldOptionCommandLOpensTheListOnce() throws {
		try XCTSkipUnless(HeldKey.canHold, HeldKey.cannotHold)
		try export()
		// Its press opens the list; each repeat would open or close it again, and an odd number of them would leave it
		// closed.
		try HeldKey.optionCommandL.hold(repeats: 5)
		wait(until: "the list open") { self.list.exists }
		try HeldKey.optionCommandL.hold(repeats: 5)
		wait(until: "the list closed") { !self.list.exists }
	}

	/// Exports the page's keys from its Keyboard shortcuts (a link with `download` to a `data:` address), and waits
	/// until they are saved into the home's Downloads folder and the bar shows Downloads.
	///
	/// The folder is emptied first: the class's tests share their home, and a second export would be `pi-keys 2.json`.
	private func export() throws {
		let folder = try XCTUnwrap(Self.roam?.root).appending(path: "Downloads")
		try? FileManager.default.removeItem(at: folder)
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
		XCTAssertFalse(downloads.exists, "no Downloads button before a download")
		zoomToDesktopWidth(window, of: app)
		_ = openKeyboardShortcuts(in: window)
		let page = window.webViews.firstMatch
		let tools = page.popUpButtons["Import, export, edit as JSON"]
		XCTAssertTrue(tools.waitForExistence(timeout: 10), "no Import, export, edit as JSON")
		tools.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).click()
		let export = page.menuItems["Export"]
		XCTAssertTrue(export.waitForExistence(timeout: 10), "no Export")
		// WebKit reports a menu item of the page as wide as its scroller: clicked near its start, where its text is.
		export.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 24, dy: 12)).click()
		XCTAssertTrue(downloads.waitForExistence(timeout: 10), "no Downloads button after the export")
		let file = folder.appending(path: "pi-keys.json")
		wait(until: "the export saved") { FileManager.default.fileExists(atPath: file.path) }
	}
}
