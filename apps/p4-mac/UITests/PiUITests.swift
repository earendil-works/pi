// The app as a person uses it, against a p4 from this checkout the tests start for this class (`Support/P4.swift`),
// through XCUIAutomation: frames and elements are read through accessibility, clicks and drags are the real pointer's.
// The page loads through the Pi's command channel and replaces the cover once the page is ready (that the app waits for
// `ready` is pinned by PiWindowModelTests, when the page says it by
// `apps/p4/plugins/host-bridge/test/signed-in.test.ts`); clicks on the page's controls in the top row reach the page,
// windowed and in full screen, in both full-screen bar modes (set at launch as a user default; in the transparent one
// in the bar's row, also while the menu bar is shown; below the bar in the opaque one, also with the menu bar away);
// the empty part of the top bar drags the window, a drag from the page's control there does not; the Edit menu is
// there; File > New Window opens another window showing the Pi, a window of its own also with tabs preferred; with no
// Pi the window shows the cover, says it waits for one and, a Debug build carrying no runtime, how to start one, and
// its covered page is out of the accessibility tree; the Pi switcher switches the window to the home's other Pi, and
// with ⌥ opens a new window on a Pi; a stopped named Pi's cover says so, with the command that starts it and Copy; with
// windows kept at a quit (the user default a person sets), each window comes back on its Pi. Run with `xcodebuild test
// -testPlan UITests` or ⌘U (README "Test": it takes the screen; the Mac must be unlocked and in automation mode).

import XCTest

@MainActor
final class PiUITests: XCTestCase {
	private var app: XCUIApplication!
	/// The home of this class's p4, which the app is launched with.
	private var root: URL!

	/// The p4 this class's tests show, the default Pi and `dev`: started by its first test, stopped after its last (the
	/// class's `tearDown()`).
	///
	/// A failed start is not kept: the next test starts it again.
	private static var p4: P4?

	override func setUp() async throws {
		continueAfterFailure = false
		if Self.p4 == nil { Self.p4 = try await P4.start(pis: ["default", "dev"]) }
		root = Self.p4?.root
		launch()
	}

	override class func tearDown() {
		// XCTest calls it on the main thread, after the class's last test.
		MainActor.assumeIsolated {
			p4?.stop()
			p4 = nil
		}
		super.tearDown()
	}

	/// Launches the app in p4's home, so it shows and lists p4's Pis (else in `home`), with `arguments` (user defaults)
	/// too.
	private func launch(_ arguments: [String] = [], home: URL? = nil) {
		app = XCUIApplication()
		app.launchEnvironment["CFFIXED_USER_HOME"] = (home ?? root).path
		app.launchArguments = ["-ApplePersistenceIgnoreState", "YES"] + arguments
		app.launch()
	}

	override func tearDown() async throws {
		app?.terminate()
	}

	private var window: XCUIElement { app.windows.firstMatch }
	private var page: XCUIElement { window.webViews.firstMatch }

	/// Waits until the page is shown: the cover went.
	private func pageShown() {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
	}

	/// The person menu in the page's top bar: the owner, named after this Mac's user.
	///
	/// p4 lays out its desktop top bar from 48rem on: a narrower window (macOS may tile it at half the screen) is
	/// zoomed first (Astra, review round 37: the phone bar has an Account button instead).
	private func personMenu() -> XCUIElement {
		if window.frame.width < 800 {
			app.menuBars.menuBarItems["Window"].menuItems["Zoom"].click()
			let deadline = Date().addingTimeInterval(5)
			while window.frame.width < 800, Date() < deadline {
				RunLoop.current.run(until: Date().addingTimeInterval(0.1))
			}
			XCTAssertGreaterThanOrEqual(window.frame.width, 800, "the window zoomed")
		}
		let menu = page.descendants(matching: .any).matching(
			NSPredicate(
				format: "(title ==[c] %@ OR label ==[c] %@) AND elementType == %d", NSUserName(), NSUserName(),
				XCUIElement.ElementType.popUpButton.rawValue)
		).firstMatch
		XCTAssertTrue(menu.waitForExistence(timeout: 30), "no person menu")
		return menu
	}

	/// p4's page in `window`, uncovered: the web view is out of the accessibility tree while covered, and its label is
	/// the document's title, which p4's page always has (`<title>Pi</title>`, apps/p4/src/server.ts).
	private func p4Page(in window: XCUIElement) -> XCUIElement {
		window.webViews["Pi"]
	}

	/// Clicks at `y` points below the window's top edge, at the horizontal centre of `element`.
	private func click(_ element: XCUIElement, atWindowY y: CGFloat) {
		let origin = window.coordinate(withNormalizedOffset: .zero)
		origin.withOffset(CGVector(dx: element.frame.midX - window.frame.minX, dy: y)).click()
	}

	/// Whether the person menu's popup opened: it says who is signed in.
	///
	/// Closes it again.
	private func personMenuOpened() -> Bool {
		let popup = page.descendants(matching: .any).matching(
			NSPredicate(format: "label BEGINSWITH %@ OR value BEGINSWITH %@", "Signed in as", "Signed in as"))
		let opened = popup.firstMatch.waitForExistence(timeout: 5)
		app.typeKey(.escape, modifierFlags: [])
		return opened
	}

	func testThePageLoadsThroughTheSocketAndReplacesTheCoverOnceReady() throws {
		pageShown()
		XCTAssertTrue(p4Page(in: window).waitForExistence(timeout: 10), "p4's page")
		addScreenshot("loaded")
	}

	func testWithNoPiTheWindowShowsTheLoadingViewAndSaysItWaits() throws {
		app.terminate()
		// A home of its own, with no Pi.
		let home = root.appending(path: "no-pi", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: home, withIntermediateDirectories: false)
		launch(home: home)
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		// The cover's debug line says the window's state (WindowState.swift).
		XCTAssertTrue(window.groups["loading"].staticTexts["waiting for Pi"].waitForExistence(timeout: 10))
		// A Debug build carries no runtime: it starts no Pi, and its cover says how to start one (ERNDL-1198).
		XCTAssertTrue(
			window.groups["loading"].staticTexts["Start a Pi with p4 to see it here."].waitForExistence(timeout: 10))
		// ERNDL-1185, D3: the covered web view is out of the accessibility tree.
		XCTAssertFalse(page.exists, "the covered page is no accessibility target")
	}

	func testClicksOnThePagesTopRowReachThePageWindowed() throws {
		pageShown()
		let menu = personMenu()
		// 4 points into the page's control, inside the bar's row: the page gets the click.
		let y = menu.frame.minY - window.frame.minY + 4
		XCTAssertLessThan(y, barHeight)
		click(menu, atWindowY: y)
		XCTAssertTrue(personMenuOpened())
	}

	func testTheEmptyPartOfTheTopBarDragsTheWindowAndThePagesControlsThereDoNot() throws {
		pageShown()
		// The top bar is complete once its person menu is there (it comes last); the page answers about the pointer
		// from then.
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
		// The window may still be on its way when the drag returns (Astra, review round 15: read at 82 and 104 of 120
		// points under load, the recordings showing it arrive): its frame once it is there and still (Opus, review
		// round 16).
		var moving = CGRect.null
		wait(until: "the window moved by the drag and still") { [window] in
			let now = window.frame
			defer { moving = now }
			return abs(now.minX - before.minX - move.dx) <= 3 && abs(now.minY - before.minY - move.dy) <= 3
				&& now == moving
		}
		let after = window.frame
		XCTAssertEqual(after.size, before.size)
		// A drag that starts on the page's control in the row is the page's: the window stays, also a second after (a
		// drag of the window may still be on its way when the drag returns: Opus, review round 16).
		let onMenu = window.coordinate(withNormalizedOffset: .zero).withOffset(
			CGVector(dx: menu.frame.midX - after.minX, dy: menu.frame.minY - after.minY + 4))
		onMenu.click(forDuration: 0.3, thenDragTo: onMenu.withOffset(CGVector(dx: -60, dy: 30)))
		let watched = Date.now.addingTimeInterval(1)
		wait(until: "the window moved, or a second passed") { [window] in window.frame != after || Date.now > watched }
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

	func testFileNewWindowOpensAnotherWindowShowingThePi() throws {
		// Owner, 2026-12-02: Pi is a multi-window app; it had one window and no File menu.
		pageShown()
		app.menuBars.menuBarItems["File"].click()
		// On the front window's Pi (ERNDL-1693).
		app.menuBars.menuItems["New Window"].click()
		XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 10), "no second window")
		for index in 0..<2 {
			let window = app.windows.element(boundBy: index)
			XCTAssertTrue(
				window.groups["loading"].waitForNonExistence(timeout: 60), "window \(index) never showed the page")
			XCTAssertTrue(p4Page(in: window).waitForExistence(timeout: 10), "window \(index) shows p4's page")
		}
	}

	func testTheSwitcherSwitchesTheWindowsPiAndWithOptionOpensANewWindow() throws {
		// ERNDL-1693, decision A1: the window's Pi is the switcher's; ⌥ opens the pick in a new window.
		pageShown()
		XCTAssertEqual(window.title, "default")
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(switcher.waitForExistence(timeout: 10), "no switcher")
		switcher.click()
		let dev = app.menuItems["dev"].firstMatch
		XCTAssertTrue(dev.waitForExistence(timeout: 30), "dev not listed")
		dev.click()
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "the window switched to dev")
		XCTAssertEqual(app.windows.count, 1)
		pageShown()
		XCTAssertTrue(p4Page(in: window).waitForExistence(timeout: 10), "dev's page")
		switcher.click()
		let pi = app.menuItems["default"].firstMatch
		XCTAssertTrue(pi.waitForExistence(timeout: 10), "default not listed")
		XCUIElement.perform(withKeyModifiers: .option) { pi.click() }
		XCTAssertTrue(app.windows["default"].waitForExistence(timeout: 10), "a new window on the default Pi")
		XCTAssertEqual(app.windows.count, 2)
		XCTAssertTrue(app.windows["dev"].exists, "the window on dev stays")
		XCTAssertTrue(
			app.windows["default"].groups["loading"].waitForNonExistence(timeout: 60), "the new window shows its page")
	}

	func testAStoppedNamedPisCoverSaysSoWithTheCommandThatStartsItAndCopy() throws {
		// ERNDL-1693, decision A2: the app starts only the default Pi; a stopped named Pi's cover shows `p4 --pi`.
		app.terminate()
		// A Pi of the home that started once and is stopped: its data directory and its config, as p4 left them.
		let files = FileManager.default
		let data = root.appending(path: "Library/Application Support/Pi/Pis/idle", directoryHint: .isDirectory)
		let config = root.appending(path: ".config/pi/pis/idle", directoryHint: .isDirectory)
		for folder in [data, config] {
			try files.createDirectory(
				at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		}
		XCTAssertTrue(
			files.createFile(
				atPath: config.appending(path: "pi.json").path, contents: Data(#"{"port":1}"#.utf8),
				attributes: [.posixPermissions: 0o600]))
		launch()
		pageShown()
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(switcher.waitForExistence(timeout: 10), "no switcher")
		switcher.click()
		let idle = app.menuItems["idle"].firstMatch
		XCTAssertTrue(idle.waitForExistence(timeout: 30), "idle not listed")
		idle.click()
		let cover = app.windows["idle"].groups["loading"]
		XCTAssertTrue(cover.staticTexts["idle isn't running."].waitForExistence(timeout: 30), "the cover says so")
		XCTAssertTrue(cover.staticTexts["p4 --pi idle"].exists, "the command that starts it")
		// Not pressed: it would write the person's clipboard.
		XCTAssertTrue(cover.buttons["Copy"].exists, "Copy")
	}

	func testEachWindowComesBackOnItsPiAfterAQuit() throws {
		// ERNDL-1693, part A: the window's Pi is its scene value, which SwiftUI restores. With windows kept at a quit,
		// as a person keeps them ("Close windows when quitting an application" off).
		app.terminate()
		let keepWindows = ["-NSQuitAlwaysKeepsWindows", "YES"]
		launch(keepWindows)
		pageShown()
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(switcher.waitForExistence(timeout: 10), "no switcher")
		switcher.click()
		let dev = app.menuItems["dev"].firstMatch
		XCTAssertTrue(dev.waitForExistence(timeout: 30), "dev not listed")
		dev.click()
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "the window switched to dev")
		app.menuBars.menuBarItems["File"].click()
		app.menuBars.menuItems["New Window"].click()
		XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 10), "a second window")
		// The new window is on the front window's Pi: switched to the default Pi.
		let second = app.windows.element(boundBy: 0)
		let secondSwitcher = second.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(secondSwitcher.waitForExistence(timeout: 10))
		secondSwitcher.click()
		app.menuItems["default"].firstMatch.click()
		XCTAssertTrue(app.windows["default"].waitForExistence(timeout: 10), "a window on the default Pi")
		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "the app quit")
		launch(keepWindows)
		for pi in ["dev", "default"] {
			let restored = app.windows[pi]
			XCTAssertTrue(restored.waitForExistence(timeout: 30), "the window on \(pi) came back")
			XCTAssertEqual(
				restored.descendants(matching: .any)["Switch Pi"].firstMatch.value as? String, pi, "its switcher")
		}
		XCTAssertEqual(app.windows.count, 2)
		// None kept for the tests after: the windows closed before the quit.
		app.menuBars.menuBarItems["File"].click()
		app.menuBars.menuItems["Close All"].click()
		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "the app quit")
	}

	func testWithTabsPreferredANewWindowIsAWindowOfItsOwn() throws {
		// Opus, review rounds 25 and 26: windows were tabbed together, and the tab bar grew the page's titlebar area.
		// The window's own setting is enough for a new one; the app's, off at launch, is for windows restored together.
		app.terminate()
		// System Settings' "Prefer tabs when opening documents: Always".
		launch(["-AppleWindowTabbingMode", "always"])
		pageShown()
		app.menuBars.menuBarItems["File"].click()
		app.menuBars.menuItems["New Window"].click()
		XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 10), "a window of its own, not a tab")
		// Tabbed, the two would be one window to accessibility (measured with tabbing left on).
		XCTAssertEqual(app.windows.count, 2)
	}

	func testFullScreenTransparentBarPassesClicksInItsRowToThePage() throws {
		app.terminate()
		launch(["-fullScreenBar", "transparent"])
		pageShown()
		fullScreen { menu, barHeight in
			XCTAssertLessThan(menu.frame.minY - window.frame.minY, barHeight, "the page's top bar is in the bar's row")
		} revealed: { menu, barTop, barHeight in
			// The transparent bar's row is the page's: a click there reaches the page's control under it.
			XCTAssertGreaterThan(
				menu.frame.maxY - window.frame.minY, barTop + barHeight / 2, "the page's control is in the bar's row")
			click(menu, atWindowY: barTop + barHeight / 2)
			XCTAssertTrue(personMenuOpened(), "a click in the bar's row reaches the page")
		}
	}

	func testFullScreenOpaqueBarLeavesClicksBelowItToThePage() throws {
		app.terminate()
		launch(["-fullScreenBar", "opaque"])
		pageShown()
		fullScreen { menu, barHeight in
			// The bar stays with the menu bar away (astra, review round 6: it once showed only with the menu bar).
			XCTAssertGreaterThanOrEqual(
				menu.frame.minY - window.frame.minY, barHeight, "the page's top bar is below the bar")
		} revealed: { menu, barTop, barHeight in
			// p4's top bar lays itself out below the opaque bar (ERNDL-1209), and its controls get their clicks there.
			XCTAssertGreaterThanOrEqual(
				menu.frame.minY - window.frame.minY, barTop + barHeight, "the page's top bar is below the bar")
			click(menu, atWindowY: menu.frame.midY - window.frame.minY)
			XCTAssertTrue(personMenuOpened(), "a click below the opaque bar reaches the page")
		}
	}

	/// The bar's height, measured in the window: AppKit centres the window buttons in it.
	///
	/// The same bar shows over a full-screen window, where its buttons are not in the accessibility tree.
	private var barHeight: CGFloat {
		2 * (window.buttons[XCUIIdentifierCloseWindow].frame.midY - window.frame.minY)
	}

	/// Puts the window in full screen, runs `away` with the page's person menu and the bar's height (measured before)
	/// with the menu bar away (the bar's window buttons hidden) and checks a click on the menu, then shows the menu bar
	/// (`showBar`) and runs `revealed` with the menu, the bar's top in the window (where the menu bar's own frame ends,
	/// 0 when the menu bar is above the window) and the bar's height; leaves full screen.
	///
	/// The bar's window buttons are not in the accessibility tree there; the menu bar, which they show with, says
	/// whether they show.
	private func fullScreen(away: (XCUIElement, CGFloat) -> Void, revealed: (XCUIElement, CGFloat, CGFloat) -> Void) {
		let windowed = window.frame
		let bar = barHeight
		app.menuBars.menuItems["Enter Full Screen"].click()
		wait(until: "in full screen") { [window] in window.exists && window.frame.height > windowed.height + 50 }
		let appMenu = app.menuBars.menuBarItems["Pi"]
		// The pointer in the middle: the menu bar away, the window buttons hidden.
		window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).hover()
		wait(until: "the menu bar away") { !appMenu.isHittable }
		let menu = personMenu()
		away(menu, bar)
		click(menu, atWindowY: menu.frame.midY - window.frame.minY)
		XCTAssertTrue(personMenuOpened(), "a click on the page's top bar reaches the page with the menu bar away")
		showBar(appMenu)
		addScreenshot("full-screen-bar-shown")
		revealed(personMenu(), app.menuBars.firstMatch.frame.maxY - window.frame.minY, bar)
		// `revealed` may have moved the pointer away (a click below the bar): the menu bar is hidden again.
		showBar(appMenu)
		app.menuBars.menuItems["Exit Full Screen"].click()
		// The window is briefly out of the accessibility tree while it leaves full screen.
		wait(until: "windowed again") { [window] in window.exists && abs(window.frame.height - windowed.height) < 2 }
	}

	/// Shows the menu bar and with it the window buttons: the pointer on `appMenu`, the app's menu in the menu bar,
	/// moved a point to and fro until the menu is hittable (up to 10 s).
	///
	/// Its frame is where macOS shows it, also while it is hidden: on the full-screen window's display. So the pointer
	/// reaches that menu bar however many displays there are and however they are arranged.
	private func showBar(_ appMenu: XCUIElement) {
		let deadline = Date.now.addingTimeInterval(10)
		var step = 0
		while !appMenu.isHittable {
			let point = appMenu.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
				.withOffset(CGVector(dx: step % 2, dy: 0))
			guard Date.now < deadline else {
				addScreenshot("full-screen-bar-not-shown")
				let menuBarFrame = app.menuBars.firstMatch.frame
				return XCTFail(
					"the bar not shown: window \(window.frame), menu bar \(menuBarFrame), pointer \(point.screenPoint)")
			}
			point.hover()
			step += 1
		}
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
