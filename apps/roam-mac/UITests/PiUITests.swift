// The app as a person uses it, against a Pi Roam server from this checkout the tests start for this class
// (`Support/PiRoam.swift`), through XCUIAutomation: frames and elements are read through accessibility, clicks and
// drags are the real pointer's. The page loads through the Pi's command channel and replaces the cover once the page is
// ready (that the app waits for `ready` is pinned by PageModelTests, when the page says it by
// `apps/roam/plugins/host-bridge/test/signed-in.test.ts`); clicks on the page's controls in the top row reach the page,
// windowed and in full screen (in the bar's row, also while the menu bar is shown); the empty part of the top bar drags
// the window, a drag from the page's control there does not; the Edit menu is there; with the page focused, ⌘N opens a
// window and ⌘Q quits; File > New Window opens another window showing the Pi, a window of its own also with tabs
// preferred; with no Pi the window shows the cover, says it waits for one and, a Debug build carrying no runtime, how
// to start one, and its covered page is out of the accessibility tree; the Pi switcher switches the window to the
// home's other Pi, and with ⌥ opens a new window on a Pi; a stopped named Pi's cover says so, with the command that
// starts it and Copy (a Debug build carries no runtime: it starts no Pi). The menu bar item lists the Pis as rows, each
// Pi of This Mac with its switch (on while the Pi runs; disabled in a Debug build, which starts and stops no Pi): a
// pick, by a click on its name or Return, brings forward the window showing the Pi, else opens one (a stopped Pi's
// too), and closes the menu; a click on the switch opens nothing, in the background as with another Pi's window in
// front, and leaves the menu open; closing the last window while a Pi runs leaves the app running in the menu bar with
// no Dock icon, and a pick there brings it back into the Dock with its menus; unless the person stopped it, the app
// asks first whether to keep the Pi servers running, and Stop quits, the answer kept with "Don't ask again". A deep
// link naming a Pi id no relay knows (the default Pi, asked, claims none), opened with Finder in front, opens no
// window: with one open (Pi stays in front), with none (the app in the background: Pi steps back, Finder in front
// again) and launching the app (it runs on with no window, Finder in front). The tests launch the app with the question
// stopped (`-askToKeepPiRunning NO`, in the arguments domain, as a person's answer would be in the user defaults), but
// for the one that answers it; none answers Keep Running, which registers the app as a login item. Each puts back the
// dev app's user defaults its runs write (`Support/KeptDefaults.swift`). Run with `xcodebuild test -testPlan UITests`
// or ⌘U (README "Test": it takes the screen; the Mac must be unlocked and in automation mode).

import AppKit
import XCTest

@MainActor
final class PiUITests: XCTestCase {
	private var app: XCUIApplication!
	/// The dev app's user defaults its runs write, as they were before the test.
	private var kept: KeptDefaults?
	/// The home of this class's Pi Roam server, which the app is launched with.
	private var root: URL!

	/// The Pi Roam server this class's tests show, the default Pi and `dev`: started by its first test, stopped after
	/// its last (the class's `tearDown()`).
	///
	/// A failed start is not kept: the next test starts it again.
	private static var roam: PiRoam?

	override func setUp() async throws {
		continueAfterFailure = false
		kept = KeptDefaults()
		if Self.roam == nil { Self.roam = try await PiRoam.start(pis: ["default", "dev"]) }
		root = Self.roam?.root
		launch()
	}

	override class func tearDown() {
		// XCTest calls it on the main thread, after the class's last test.
		MainActor.assumeIsolated {
			roam?.stop()
			roam = nil
		}
		super.tearDown()
	}

	/// Launches the app in Pi Roam's home, so it shows and lists Pi Roam's Pis (else in `home`), with `arguments` (user
	/// defaults) too; unless they say otherwise, the question whether to keep Pi running is stopped.
	private func launch(_ arguments: [String] = ["-askToKeepPiRunning", "NO"], home: URL? = nil) {
		app = XCUIApplication()
		app.launchEnvironment["CFFIXED_USER_HOME"] = (home ?? root).path
		app.launchArguments = ["-ApplePersistenceIgnoreState", "YES"] + arguments
		app.launch()
	}

	override func tearDown() async throws {
		app?.terminate()
		kept?.putBack()
	}

	private var window: XCUIElement { app.windows.firstMatch }
	private var page: XCUIElement { window.webViews.firstMatch }

	/// Waits until the page is shown: the cover went.
	private func pageShown() {
		XCTAssertTrue(window.waitForExistence(timeout: 10))
		XCTAssertTrue(window.groups["loading"].waitForNonExistence(timeout: 60), "the page was never shown")
	}

	/// The account in the page's top bar: a link named after the owner, this Mac's user, that opens their settings.
	///
	/// Pi Roam lays out its desktop top bar from 48rem on: a narrower window (macOS may tile it at half the screen) is
	/// zoomed first (Astra, review round 37: the phone bar has the person's icon instead).
	private func account() -> XCUIElement {
		if window.frame.width < 800 {
			app.menuBars.menuBarItems["Window"].menuItems["Zoom"].click()
			let deadline = Date().addingTimeInterval(5)
			while window.frame.width < 800, Date() < deadline {
				RunLoop.current.run(until: Date().addingTimeInterval(0.1))
			}
			XCTAssertGreaterThanOrEqual(window.frame.width, 800, "the window zoomed")
		}
		// Its name is the person's, then what it opens (Pi Roam's chrome, `account.tsx`).
		let account = page.links.matching(NSPredicate(format: "label ==[c] %@", "\(NSUserName()), your settings"))
			.firstMatch
		XCTAssertTrue(account.waitForExistence(timeout: 30), "no account in the top bar")
		return account
	}

	/// Pi Roam's page in `window`, uncovered: the web view is out of the accessibility tree while covered, and its
	/// label is the document's title, which Pi Roam's page always has (`<title>Pi Roam</title>`,
	/// apps/roam/src/server.ts).
	private func piRoamPage(in window: XCUIElement) -> XCUIElement {
		window.webViews["Pi Roam"]
	}

	/// Clicks at `y` points below the window's top edge, at the horizontal centre of `element`.
	private func click(_ element: XCUIElement, atWindowY y: CGFloat) {
		let origin = window.coordinate(withNormalizedOffset: .zero)
		origin.withOffset(CGVector(dx: element.frame.midX - window.frame.minX, dy: y)).click()
	}

	/// Whether the account's settings opened over the page: their navigation, named "Your settings".
	///
	/// Closes them again.
	private func settingsOpened() -> Bool {
		let settings = page.descendants(matching: .any).matching(
			NSPredicate(format: "label == %@ OR title == %@", "Your settings", "Your settings"))
		let opened = settings.firstMatch.waitForExistence(timeout: 5)
		app.typeKey(.escape, modifierFlags: [])
		return opened
	}

	func testThePageLoadsThroughTheSocketAndReplacesTheCoverOnceReady() throws {
		pageShown()
		XCTAssertTrue(piRoamPage(in: window).waitForExistence(timeout: 10), "Pi Roam's page")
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
			window.groups["loading"].staticTexts["Start a Pi with pi-roam to see it here."].waitForExistence(
				timeout: 10))
		// ERNDL-1185, D3: the covered web view is out of the accessibility tree.
		XCTAssertFalse(page.exists, "the covered page is no accessibility target")
	}

	func testClicksOnThePagesTopRowReachThePageWindowed() throws {
		pageShown()
		let menu = account()
		// 4 points into the page's control, inside the bar's row: the page gets the click.
		let y = menu.frame.minY - window.frame.minY + 4
		XCTAssertLessThan(y, barHeight)
		click(menu, atWindowY: y)
		XCTAssertTrue(settingsOpened())
	}

	func testTheEmptyPartOfTheTopBarDragsTheWindowAndThePagesControlsThereDoNot() throws {
		pageShown()
		// The top bar is complete once its account is there (it comes last); the page answers about the pointer
		// from then.
		let menu = account()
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
		// Owner, 2026-12-02: Pi Roam is a multi-window app; it had one window and no File menu.
		pageShown()
		app.menuBars.menuBarItems["File"].click()
		// On the front window's Pi.
		app.menuBars.menuItems["New Window"].click()
		XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 10), "no second window")
		for index in 0..<2 {
			let window = app.windows.element(boundBy: index)
			XCTAssertTrue(
				window.groups["loading"].waitForNonExistence(timeout: 60), "window \(index) never showed the page")
			XCTAssertTrue(piRoamPage(in: window).waitForExistence(timeout: 10), "window \(index) shows Pi Roam's page")
		}
	}

	/// The app under test's bundle, beside the tests' runner.
	private static var bundle: URL {
		Bundle.main.bundleURL.deletingLastPathComponent().appending(path: "Pi Roam Dev.app")
	}

	/// Opens a deep link naming a Pi id no relay knows with the app under test, with `configuration`: of the built
	/// app's scheme, its bundle identifier.
	///
	/// The id is no UUID, so Radius's relay passes it on also signed out, as the tests' default Pi is (a UUID it
	/// answers `signedOut`: seen).
	///
	/// By its bundle: by the scheme alone (`XCUIApplication.open`), Launch Services started another instance of the
	/// app, in the person's home (measured).
	private func openDeepLink(_ configuration: NSWorkspace.OpenConfiguration = NSWorkspace.OpenConfiguration()) throws {
		let scheme = try XCTUnwrap(Bundle(url: Self.bundle)?.bundleIdentifier, "the built app's bundle identifier")
		let deepLink = try XCTUnwrap(URL(string: "\(scheme)://open/no-such-pi/w/abc?app=x"))
		NSWorkspace.shared.open([deepLink], withApplicationAt: Self.bundle, configuration: configuration)
	}

	/// Waits until the app has one window, `what` saying why: a count read once may miss the window for a moment, as
	/// the accessibility tree is read again (seen: 0 with the window on screen).
	private func oneWindow(_ what: String) {
		wait(until: what) { [app] in app!.windows.count == 1 }
	}

	/// An expectation that Finder becomes the active app, as NSWorkspace tells it (XCUIApplication's state calls
	/// Finder in the foreground whenever it runs: seen).
	private func finderComesForward() -> XCTestExpectation {
		expectation(
			forNotification: NSWorkspace.didActivateApplicationNotification, object: nil,
			notificationCenter: NSWorkspace.shared.notificationCenter
		) { notification in
			let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
			return app?.bundleIdentifier == "com.apple.finder"
		}
	}

	/// Makes Finder the active app, as a browser would be as its link opens in Pi: XCUIAutomation's activation, which
	/// returns once Finder is in front (no notification comes when it is already, as once Pi's last window closed).
	private func bringFinderForward() {
		XCUIApplication(bundleIdentifier: "com.apple.finder").activate()
	}

	/// Opens a link of no Pi with `configuration` (a launch's) and waits until Pi came forward for it (macOS
	/// activates the app a URL opens with).
	private func openLinkOfNoPi(_ configuration: NSWorkspace.OpenConfiguration = NSWorkspace.OpenConfiguration())
		throws
	{
		let bundle = Self.bundle.resolvingSymlinksInPath()
		let piCameForward = expectation(
			forNotification: NSWorkspace.didActivateApplicationNotification, object: nil,
			notificationCenter: NSWorkspace.shared.notificationCenter
		) { notification in
			let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
			return app?.bundleURL?.resolvingSymlinksInPath() == bundle
		}
		try openDeepLink(configuration)
		wait(for: [piCameForward], timeout: 30)
	}

	func testALinkOfNoPiWithAWindowOpenOpensNoWindowAndPiStaysInFront() throws {
		// Measured on macOS 27.2.1: a plain `WindowGroup` opens a window per URL; with
		// `handlesExternalEvents(matching: [])` none opens, and the delegate gets the URL.
		pageShown()
		bringFinderForward()
		let stepsBack = finderComesForward()
		stepsBack.isInverted = true
		try openLinkOfNoPi()
		// For as long as the link takes to open nothing (a link of no Pi: at once) and more.
		wait(for: [stepsBack], timeout: 5)
		oneWindow("no second window")
	}

	func testALinkOfNoPiWithNoWindowOpensNoneAndLeavesTheAppBeforeInFront() throws {
		// This class's Pis run, the question stopped with no answer kept (`launch()`): the app stays, without its Dock
		// icon.
		pageShown()
		window.buttons[XCUIIdentifierCloseWindow].click()
		wait(until: "no window") { [app] in app!.windows.count == 0 }
		wait(until: "out of the Dock") { [self] in running?.activationPolicy == .accessory }
		bringFinderForward()
		let stepsBack = finderComesForward()
		try openLinkOfNoPi()
		wait(for: [stepsBack], timeout: 30)
		XCTAssertEqual(app.windows.count, 0, "no window made for it")
	}

	func testALaunchByALinkOfNoPiOpensNoWindowAndLeavesTheAppBeforeInFront() throws {
		app.terminate()
		bringFinderForward()
		let configuration = NSWorkspace.OpenConfiguration()
		configuration.environment = ["CFFIXED_USER_HOME": root.path]
		configuration.arguments = ["-ApplePersistenceIgnoreState", "YES", "-askToKeepPiRunning", "NO"]
		let stepsBack = finderComesForward()
		try openLinkOfNoPi(configuration)
		wait(for: [stepsBack], timeout: 30)
		// By its bundle, not its bundle id: an installed copy of the dev app may run beside it.
		app = XCUIApplication(url: Self.bundle)
		XCTAssertNotEqual(app.state, .notRunning, "running")
		XCTAssertEqual(app.windows.count, 0, "no window made for it")
	}

	func testWithThePageFocusedTheMenusKeysReachTheMenusCommandNOpensAWindowCommandQQuits() throws {
		// A launch window the app opened itself through `openWindow` lost the menus' keys while its page had the focus
		// (measured, 2026-12-17): the launch window is SwiftUI's own.
		pageShown()
		XCTAssertTrue(piRoamPage(in: window).waitForExistence(timeout: 10), "Pi Roam's page shown")
		app.typeKey("n", modifierFlags: .command)
		let opened = app.windows.element(boundBy: 1)
		XCTAssertTrue(opened.waitForExistence(timeout: 10), "⌘N opened a second window")
		// Back to the launch window, its page focused again.
		app.windows.firstMatch.buttons[XCUIIdentifierCloseWindow].click()
		wait(until: "the new window closed") { [app] in app!.windows.count == 1 }
		// The question answered by the user defaults (`launch()`: stopped, no answer kept): the app quits.
		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "⌘Q quit")
	}

	func testTheSwitcherSwitchesTheWindowsPiAndWithOptionOpensANewWindow() throws {
		// The window's Pi is the switcher's; ⌥ opens the pick in a new window.
		pageShown()
		XCTAssertEqual(window.title, "default")
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(switcher.waitForExistence(timeout: 10), "no switcher")
		// Its value says the Pi's state with its name (a starting Pi's dot is as green as a running one's).
		wait(until: "the switcher says the default Pi runs") { switcher.value as? String == "default, Running" }
		switcher.click()
		// The switcher's own menu: the menu bar item's, closed, lists the Pis too.
		let dev = switcher.menuItems["dev"].firstMatch
		XCTAssertTrue(dev.waitForExistence(timeout: 30), "dev not listed")
		dev.click()
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "the window switched to dev")
		XCTAssertEqual(app.windows.count, 1)
		wait(until: "the switcher says dev runs") { switcher.value as? String == "dev, Running" }
		pageShown()
		XCTAssertTrue(piRoamPage(in: window).waitForExistence(timeout: 10), "dev's page")
		switcher.click()
		let pi = switcher.menuItems["default"].firstMatch
		XCTAssertTrue(pi.waitForExistence(timeout: 10), "default not listed")
		XCUIElement.perform(withKeyModifiers: .option) { pi.click() }
		XCTAssertTrue(app.windows["default"].waitForExistence(timeout: 10), "a new window on the default Pi")
		XCTAssertEqual(app.windows.count, 2)
		XCTAssertTrue(app.windows["dev"].exists, "the window on dev stays")
		XCTAssertTrue(
			app.windows["default"].groups["loading"].waitForNonExistence(timeout: 60), "the new window shows its page")
	}

	/// Makes a Pi of the home named `name` that started once and is stopped: its data directory with the `server/`
	/// folder a start makes (Pi Roam lists a stopped Pi only once it started, apps/roam/src/bin.ts `asked`) and its
	/// config, as Pi Roam left them; removed when the test ends.
	private func stoppedPi(_ name: String) throws {
		let files = FileManager.default
		let data = root.appending(path: "Library/Application Support/Pi/pis/\(name)", directoryHint: .isDirectory)
		let config = root.appending(path: ".config/pi/server/\(name)", directoryHint: .isDirectory)
		addTeardownBlock { for folder in [data, config] { try? files.removeItem(at: folder) } }
		for folder in [data, data.appending(path: "server", directoryHint: .isDirectory), config] {
			try files.createDirectory(
				at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		}
		XCTAssertTrue(
			files.createFile(
				atPath: config.appending(path: "pi.json").path, contents: Data(#"{"port":1}"#.utf8),
				attributes: [.posixPermissions: 0o600]))
	}

	func testAStoppedNamedPisCoverSaysSoWithTheCommandThatStartsItAndCopy() throws {
		// A Debug build carries no runtime: a stopped named Pi's cover shows `pi-roam --pi`.
		app.terminate()
		try stoppedPi("idle")
		launch()
		pageShown()
		let switcher = window.descendants(matching: .any)["Switch Pi"].firstMatch
		XCTAssertTrue(switcher.waitForExistence(timeout: 10), "no switcher")
		switcher.click()
		let idle = switcher.menuItems["idle"].firstMatch
		XCTAssertTrue(idle.waitForExistence(timeout: 30), "idle not listed")
		idle.click()
		let cover = app.windows["idle"].groups["loading"]
		XCTAssertTrue(cover.staticTexts["idle isn't running."].waitForExistence(timeout: 30), "the cover says so")
		XCTAssertTrue(cover.staticTexts["pi-roam --pi idle"].exists, "the command that starts it")
		// Not pressed: it would write the person's clipboard.
		XCTAssertTrue(cover.buttons["Copy"].exists, "Copy")
	}

	/// Opens the menu bar item's menu: a click on the item, which it gives.
	@discardableResult
	private func openMenuBarItem() -> XCUIElement {
		let item = app.statusItems.firstMatch
		XCTAssertTrue(item.waitForExistence(timeout: 10), "no menu bar item")
		item.click()
		return item
	}

	/// Picks `title` in the menu bar item's menu.
	private func pickInMenuBarItem(_ title: String) {
		let menu = openMenuBarItem()
		// The item's own menu: the switcher's, closed, lists the Pis too.
		let item = menu.menuItems[title].firstMatch
		XCTAssertTrue(item.waitForExistence(timeout: 30), "\(title) not listed")
		item.click()
	}

	/// The app under test as the system runs it: its activation policy says whether it is in the Dock.
	///
	/// The app launched last of its bundle id: XCUIAutomation ends any other at launch.
	private var running: NSRunningApplication? {
		NSRunningApplication.runningApplications(withBundleIdentifier: "com.earendil.pi-roam.dev")
			.max { ($0.launchDate ?? .distantPast) < ($1.launchDate ?? .distantPast) }
	}

	func testTheMenuBarItemBringsForwardTheWindowShowingAPiElseOpensOne() throws {
		pageShown()
		pickInMenuBarItem("dev")
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "a window on dev")
		XCTAssertEqual(app.windows.count, 2)
		pickInMenuBarItem("default")
		wait(until: "the default Pi's window in front") { [app] in app!.windows.firstMatch.title == "default" }
		XCTAssertEqual(app.windows.count, 2, "brought forward, none opened")
		XCTAssertTrue(
			app.windows["dev"].groups["loading"].waitForNonExistence(timeout: 60), "dev's window shows its page")
	}

	func testTheMenuBarItemsRowsHaveThisMacsSwitchesAndReturnOpensAPi() throws {
		pageShown()
		let menu = openMenuBarItem()
		let dev = menu.menuItems["dev"].firstMatch
		XCTAssertTrue(dev.waitForExistence(timeout: 30), "dev not listed")
		XCTAssertTrue(menu.menuItems["This Mac"].exists, "its section's header")
		// A switch to accessibility too (`AXSwitch`), named after its Pi.
		let toggle = dev.switches["dev"]
		XCTAssertTrue(toggle.exists, "dev's switch")
		XCTAssertEqual(toggle.value as? Int, 1, "on: dev runs")
		XCTAssertFalse(toggle.isEnabled, "a Debug build starts and stops no Pi")
		XCTAssertTrue(menu.menuItems["Quit Pi Roam Dev"].exists, "the dev app names itself")
		// The arrow keys move AppKit's highlight onto the row, Return opens its Pi.
		dev.hover()
		app.typeKey(.downArrow, modifierFlags: [])
		app.typeKey(.upArrow, modifierFlags: [])
		app.typeKey(.return, modifierFlags: [])
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "a window on dev")
		// A closed menu's items stay in the accessibility tree, with no size.
		wait(until: "the menu closed") { dev.frame.isEmpty }
	}

	func testAClickOnAPisSwitchOpensNoWindowInTheBackgroundNorWithAnotherPiInFrontAndLeavesTheMenuOpen() throws {
		// A Debug build's switches are disabled: the clicks show that the switch's area is none of the row's click.
		pageShown()
		window.buttons[XCUIIdentifierCloseWindow].click()
		wait(until: "no window") { [app] in app!.windows.count == 0 }
		wait(until: "out of the Dock") { [self] in running?.activationPolicy == .accessory }
		var dev = clickSwitch("dev")
		XCTAssertEqual(app.windows.count, 0, "no window opened")
		XCTAssertEqual(running?.activationPolicy, .accessory, "still out of the Dock")
		app.typeKey(.escape, modifierFlags: [])
		wait(until: "the menu closed") { dev.frame.isEmpty }
		pickInMenuBarItem("default")
		XCTAssertTrue(app.windows["default"].waitForExistence(timeout: 10), "a window on the default Pi")
		dev = clickSwitch("dev")
		XCTAssertEqual(app.windows.count, 1, "no window opened")
		XCTAssertEqual(app.windows.firstMatch.title, "default", "the default Pi's window still in front")
		// A click on the row's name, beside the switch, opens its Pi and closes the menu.
		dev.buttons["dev"].click()
		wait(until: "the menu closed") { dev.frame.isEmpty }
		XCTAssertTrue(app.windows["dev"].waitForExistence(timeout: 10), "a window on dev")
	}

	/// Clicks the switch of the Pi `name` in the menu bar item's menu and waits long enough for a window a click would
	/// open to show; returns the Pi's row, whose menu the click left open.
	private func clickSwitch(_ name: String) -> XCUIElement {
		let row = openMenuBarItem().menuItems[name].firstMatch
		XCTAssertTrue(row.waitForExistence(timeout: 30), "\(name) not listed")
		row.switches[name].click()
		RunLoop.current.run(until: Date().addingTimeInterval(2))
		XCTAssertFalse(row.frame.isEmpty, "the menu stays open")
		return row
	}

	func testAStoppedPiPickedInTheMenuBarItemOpensItsWindowAtOnce() throws {
		// A Debug build starts no Pi: the cover says how to start it. A packaged app starts it (AppTests).
		app.terminate()
		try stoppedPi("idle")
		launch()
		pageShown()
		pickInMenuBarItem("idle")
		let cover = app.windows["idle"].groups["loading"]
		XCTAssertTrue(cover.staticTexts["idle isn't running."].waitForExistence(timeout: 30), "the cover says so")
		XCTAssertTrue(cover.staticTexts["pi-roam --pi idle"].exists, "the command that starts it")
	}

	func testClosingTheLastWindowKeepsPiInTheMenuBarAndAPickThereBringsItBack() throws {
		// This class's Pis run, the question stopped with no answer kept (`launch()`): the app stays, without its Dock
		// icon.
		pageShown()
		XCTAssertEqual(running?.activationPolicy, .regular)
		window.buttons[XCUIIdentifierCloseWindow].click()
		wait(until: "no window") { [app] in app!.windows.count == 0 }
		wait(until: "out of the Dock") { [self] in running?.activationPolicy == .accessory }
		pickInMenuBarItem("default")
		XCTAssertTrue(app.windows["default"].waitForExistence(timeout: 10), "a window on the default Pi")
		XCTAssertEqual(running?.activationPolicy, .regular, "back in the Dock")
		// In front, its menus in the menu bar: not the menus of the app active before.
		wait(until: "the app's menus in the menu bar") { [app] in app!.menuBars.menuBarItems["File"].isHittable }
		pageShown()
	}

	func testClosingTheLastWindowAsksUnlessStoppedAndStopQuitsTheAnswerKept() throws {
		// The answer goes into the dev app's user defaults, which `tearDown` puts back. A Debug build stops no Pi: this
		// class's Pi Roam server runs on.
		app.terminate()
		// Asked, whatever a person answered before (the arguments domain wins over theirs).
		launch(["-askToKeepPiRunning", "YES"])
		pageShown()
		window.buttons[XCUIIdentifierCloseWindow].click()
		let words = "Keep Pi servers running?"
		let question = app.staticTexts.matching(NSPredicate(format: "value == %@ OR label == %@", words, words))
			.firstMatch
		XCTAssertTrue(question.waitForExistence(timeout: 10), "the question")
		XCTAssertTrue(app.buttons["Keep Running"].exists)
		let dontAsk = app.checkBoxes["Don't ask again"]
		XCTAssertTrue(dontAsk.exists, "its checkbox")
		dontAsk.click()
		// Not Keep Running: it registers the app to open at login.
		app.buttons["Stop"].click()
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "Stop quits")
		XCTAssertEqual(KeptDefaults.value("askToKeepPiRunning") as? Bool, false, "asked no more")
		XCTAssertEqual(KeptDefaults.value("keepPiServersRunning") as? Bool, false, "the answer kept")
	}

	func testWithTabsPreferredANewWindowIsAWindowOfItsOwn() throws {
		// Opus, review rounds 25 and 26: windows were tabbed together, and the tab bar grew the page's titlebar area.
		// The window's own setting is enough for a new one; the app's, off at launch, is for windows restored together.
		app.terminate()
		// System Settings' "Prefer tabs when opening documents: Always".
		launch(["-AppleWindowTabbingMode", "always", "-askToKeepPiRunning", "NO"])
		pageShown()
		app.menuBars.menuBarItems["File"].click()
		app.menuBars.menuItems["New Window"].click()
		XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 10), "a window of its own, not a tab")
		// Tabbed, the two would be one window to accessibility (measured with tabbing left on).
		XCTAssertEqual(app.windows.count, 2)
	}

	func testFullScreenBarPassesClicksInItsRowToThePage() throws {
		pageShown()
		fullScreen { menu, barHeight in
			XCTAssertLessThan(menu.frame.minY - window.frame.minY, barHeight, "the page's top bar is in the bar's row")
		} revealed: { menu, barTop, barHeight in
			// The bar's row is the page's: a click there reaches the page's control under it.
			XCTAssertGreaterThan(
				menu.frame.maxY - window.frame.minY, barTop + barHeight / 2, "the page's control is in the bar's row")
			click(menu, atWindowY: barTop + barHeight / 2)
			XCTAssertTrue(settingsOpened(), "a click in the bar's row reaches the page")
		}
	}

	/// The bar's height, measured in the window: AppKit centres the window buttons in it.
	///
	/// The same bar shows over a full-screen window, where its buttons are not in the accessibility tree.
	private var barHeight: CGFloat {
		2 * (window.buttons[XCUIIdentifierCloseWindow].frame.midY - window.frame.minY)
	}

	/// Puts the window in full screen, runs `away` with the page's account and the bar's height (measured before)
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
		let appMenu = app.menuBars.menuBarItems["Pi Roam Dev"]
		// The pointer in the middle: the menu bar away, the window buttons hidden.
		window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).hover()
		wait(until: "the menu bar away") { !appMenu.isHittable }
		let menu = account()
		away(menu, bar)
		click(menu, atWindowY: menu.frame.midY - window.frame.minY)
		XCTAssertTrue(settingsOpened(), "a click on the page's top bar reaches the page with the menu bar away")
		showBar(appMenu)
		addScreenshot("full-screen-bar-shown")
		revealed(account(), app.menuBars.firstMatch.frame.maxY - window.frame.minY, bar)
		// `revealed` may have moved the pointer away (its click): the menu bar may be hidden again.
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

	private func addScreenshot(_ name: String) {
		let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
		shot.name = name
		shot.lifetime = .keepAlways
		add(shot)
	}
}
