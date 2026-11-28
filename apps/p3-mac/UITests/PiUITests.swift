// The app as a person uses it, against a p3 the scheme's Test action started (`scripts/ui-test-pi.sh`: the runner is
// sandboxed and cannot start one; it gets the data directory as `P3_DATA_DIR`, and fails without it), through
// XCUIAutomation: frames and elements are read through accessibility, clicks and drags are the real pointer's. The page
// loads through the Pi's command channel and replaces the loading view once rendered (that the app waits for `rendered`
// is pinned by PiWindowModelTests, that `rendered` comes only after the first frame was painted on the page's side,
// `apps/p3/plugins/host-bridge/test/page.test.ts`); clicks on the page's controls in the top row reach the page,
// windowed and in full screen, in both full-screen bar modes chosen in the Debug menu (in the transparent one also in
// the bar's row while the bar is shown, below the bar in the opaque one); the empty part of the top bar drags the
// window, a drag from the page's control there does not; the Edit menu is there; with no Pi the window shows the
// loading view and says it waits. Run with ⌘U or `xcodebuild test -scheme Pi` (it takes the screen; the Mac must be
// unlocked and in automation mode).
import XCTest

@MainActor
final class PiUITests: XCTestCase {
	private var app: XCUIApplication!

	override func setUp() async throws {
		continueAfterFailure = false
		let dataDirectory = try XCTUnwrap(
			ProcessInfo.processInfo.environment["P3_DATA_DIR"], "no p3 to show: run the UI tests through the scheme Pi")
		XCTAssertTrue(
			FileManager.default.fileExists(atPath: dataDirectory + "/server.sock"),
			"the scheme's pre-action started no p3 at \(dataDirectory); its log: \(dataDirectory)/logs/")
		launch(showing: dataDirectory)
	}

	/// Launches the app showing the Pi in `dataDirectory`.
	private func launch(showing dataDirectory: String) {
		app = XCUIApplication()
		app.launchArguments = ["-PiDataDirectory", dataDirectory, "-ApplePersistenceIgnoreState", "YES"]
		app.launch()
	}

	override func tearDown() async throws {
		app?.terminate()
	}

	private var window: XCUIElement { app.windows.firstMatch }
	private var page: XCUIElement { window.webViews.firstMatch }

	/// Waits until the page is shown: the loading view went.
	private func pageShown() {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
	}

	/// The person menu in the page's top bar: the owner, named after this Mac's user.
	private func personMenu() -> XCUIElement {
		let menu = page.descendants(matching: .any).matching(NSPredicate(format: "(title ==[c] %@ OR label ==[c] %@) AND elementType == %d", NSUserName(), NSUserName(), XCUIElement.ElementType.popUpButton.rawValue)).firstMatch
		XCTAssertTrue(menu.waitForExistence(timeout: 30), "no person menu")
		return menu
	}

	/// Clicks at `y` points below the window's top edge, at the horizontal centre of `element`.
	private func click(_ element: XCUIElement, atWindowY y: CGFloat) {
		let origin = window.coordinate(withNormalizedOffset: .zero)
		origin.withOffset(CGVector(dx: element.frame.midX - window.frame.minX, dy: y)).click()
	}

	/// Whether the person menu's popup opened: it says who is signed in. Closes it again.
	private func personMenuOpened() -> Bool {
		let popup = page.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ OR value BEGINSWITH %@", "Signed in as", "Signed in as"))
		let opened = popup.firstMatch.waitForExistence(timeout: 5)
		app.typeKey(.escape, modifierFlags: [])
		return opened
	}

	func testThePageLoadsThroughTheSocketAndReplacesTheLoadingViewOnceRendered() throws {
		pageShown()
		XCTAssertTrue(page.staticTexts["Pi"].exists, "the page's top bar")
		// The bar is a unified toolbar's 52 points: AppKit centres the window buttons in it (16 in a plain title bar).
		let close = window.buttons[XCUIIdentifierCloseWindow]
		XCTAssertEqual(close.frame.midY - window.frame.minY, Self.barHeight / 2, accuracy: 2)
		addScreenshot("loaded")
	}

	func testWithNoPiTheWindowShowsTheLoadingViewAndSaysItWaits() throws {
		app.terminate()
		launch(showing: "/tmp/p3-mac-ui-no-pi")
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].staticTexts["Waiting for Pi to run on this Mac…"].waitForExistence(timeout: 10))
	}

	func testClicksOnThePagesTopRowReachThePageWindowed() throws {
		pageShown()
		let menu = personMenu()
		// 4 points into the page's control, inside the bar's row (52 points): the page gets the click.
		let y = menu.frame.minY - window.frame.minY + 4
		XCTAssertLessThan(y, Self.barHeight)
		click(menu, atWindowY: y)
		XCTAssertTrue(personMenuOpened())
	}

	func testTheEmptyPartOfTheTopBarDragsTheWindowAndThePagesControlsThereDoNot() throws {
		pageShown()
		// The page's controls are known to the app once its top bar is complete (the person menu comes last).
		let menu = personMenu()
		// In the middle of the screen (the window's frame is kept between runs): no screen edge holds the drag back.
		app.menuBars.menuBarItems["Window"].click()
		app.menuBars.menuItems["Center"].click()
		// Centred and still: the move is animated, in both directions.
		let menuBar = app.menuBars.firstMatch.frame
		var last = CGRect.null
		wait(until: "the window centred and still") { [window] in
			let now = window.frame
			defer { last = now }
			return abs(now.midX - menuBar.midX) < 2 && now == last
		}
		let before = window.frame
		let move = CGVector(dx: 120, dy: 60)
		// The middle of the top bar's row: no control of the page there.
		let start = window.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: before.width * 0.55, dy: 16))
		start.click(forDuration: 0.3, thenDragTo: start.withOffset(move))
		let after = window.frame
		XCTAssertEqual(after.minX - before.minX, move.dx, accuracy: 3)
		XCTAssertEqual(after.minY - before.minY, move.dy, accuracy: 3)
		XCTAssertEqual(after.size, before.size)
		// A drag that starts on the page's control in the row is the page's: the window stays.
		let onMenu = window.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: menu.frame.midX - after.minX, dy: menu.frame.minY - after.minY + 4))
		onMenu.click(forDuration: 0.3, thenDragTo: onMenu.withOffset(CGVector(dx: -60, dy: 30)))
		XCTAssertEqual(window.frame, after)
		app.typeKey(.escape, modifierFlags: [])
	}

	func testTheEditMenuIsThere() throws {
		pageShown()
		let edit = app.menuBars.menuBarItems["Edit"]
		XCTAssertTrue(edit.exists)
		edit.click()
		for item in ["Cut", "Copy", "Paste", "Select All"] { XCTAssertTrue(app.menuBars.menuItems[item].exists, item) }
		app.typeKey(.escape, modifierFlags: [])
	}

	func testFullScreenTransparentBarPassesClicksInItsRowToThePage() throws {
		pageShown()
		chooseFullScreenBar("Transparent, Page Bar in Its Row")
		fullScreen { menu, barTop in
			// The transparent bar's row is the page's: a click there reaches the page's control under it.
			XCTAssertGreaterThan(menu.frame.maxY - window.frame.minY, barTop + Self.barHeight / 2, "the page's control is in the bar's row")
			click(menu, atWindowY: barTop + Self.barHeight / 2)
			XCTAssertTrue(personMenuOpened(), "a click in the bar's row reaches the page")
		}
	}

	func testFullScreenOpaqueBarLeavesClicksBelowItToThePage() throws {
		pageShown()
		chooseFullScreenBar("Opaque, Page Bar Below")
		fullScreen { _, barTop in
			// Below the opaque bar the page gets its clicks: the person's own link in the navigator opens their page.
			// (p3's top bar is not laid out below the bar yet, ERNDL-1209, so its controls are under it; the safe areas
			// that keep the page out of the bar's row are pinned by SafeAreasTests.)
			let me = page.links.matching(NSPredicate(format: "title ==[c] %@", NSUserName())).firstMatch
			XCTAssertTrue(me.waitForExistence(timeout: 10))
			XCTAssertGreaterThan(me.frame.minY - window.frame.minY, barTop + Self.barHeight, "the link is below the bar")
			me.click()
			XCTAssertTrue(page.staticTexts["Only you see this page."].waitForExistence(timeout: 10), "a click below the opaque bar reaches the page")
		}
	}

	/// The bar's height: a unified toolbar's 52 points, windowed and over a full-screen window.
	private static let barHeight: CGFloat = 52

	/// Chooses the full-screen bar's mode in the Debug menu, as a person compares them; it is kept as a user default.
	private func chooseFullScreenBar(_ title: String) {
		app.menuBars.menuBarItems["Debug"].click()
		app.menuBars.menuItems["Full-Screen Bar"].hover()
		app.menuBars.menuItems[title].click()
	}

	/**
	 Puts the window in full screen and checks a click on the page's person menu with the bar away, then shows the bar
	 (the pointer at the screen's top edge) and runs `revealed` with the menu and the bar's top in the window (below the
	 menu bar on a display without a notch, 0 on one with a notch, whose menu bar is above the window); leaves full
	 screen. The bar's window buttons are not in the accessibility tree there; the menu bar, which slides in with the bar,
	 says whether it shows.
	 */
	private func fullScreen(_ revealed: (XCUIElement, CGFloat) -> Void) {
		let windowed = window.frame
		app.menuBars.menuItems["Enter Full Screen"].click()
		wait(until: "in full screen") { [window] in window.exists && window.frame.height > windowed.height + 50 }
		let menuBar = app.menuBars.menuBarItems["Debug"]
		// The pointer in the middle: the bar away, the page has the whole top edge.
		window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).hover()
		wait(until: "the bar away") { !menuBar.isHittable }
		let menu = personMenu()
		click(menu, atWindowY: menu.frame.midY - window.frame.minY)
		XCTAssertTrue(personMenuOpened(), "a click on the page's top bar reaches the page with the bar away")
		// The pointer at the screen's top edge, moved along it: the menu bar and the bar slide in.
		let above = CGVector(dx: 0, dy: -window.frame.minY)
		window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(above).hover()
		window.coordinate(withNormalizedOffset: CGVector(dx: 0.55, dy: 0)).withOffset(above).hover()
		wait(until: "the bar shown") { menuBar.isHittable }
		addScreenshot("full-screen-bar-shown")
		revealed(personMenu(), max(0, app.menuBars.firstMatch.frame.maxY - window.frame.minY))
		app.menuBars.menuItems["Exit Full Screen"].click()
		// The window is briefly out of the accessibility tree while it leaves full screen.
		wait(until: "windowed again") { [window] in window.exists && abs(window.frame.height - windowed.height) < 2 }
	}

	/// Waits up to 10 s until `done` holds, named `what` in the failure.
	private func wait(until what: String, _ done: @escaping () -> Bool) {
		let expectation = expectation(for: NSPredicate { _, _ in done() }, evaluatedWith: nil)
		expectation.expectationDescription = what
		wait(for: [expectation], timeout: 10)
	}

	private func addScreenshot(_ name: String) {
		let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
		shot.name = name
		shot.lifetime = .keepAlways
		add(shot)
	}
}
