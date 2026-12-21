// The packaged app's launches, driven by XCUIAutomation in a home of its own with no Pi (`Support/PackagedApp.swift`).
// Both tests take the screen, as the UI tests do, and refuse to run while another app with its bundle id runs. A window
// off screen (another app in full screen) shows no page, as WebKit draws nothing there: the wait then fails, and a
// failed test attaches the Pi's server log and a screenshot.
//
// The start test, `testTheFirstLaunchStartsThePiAQuitKeepsItARelaunchAttaches()` (ERNDL-1198, part A): the first
// launch copies the runtime there, starts Pi Roam from the copy (the server and its supervisor run the copy's Node) and
// shows the page; quitting the app (⌘Q) leaves the Pi running (Q5b); the next launch uses that Pi as it is: its log
// says `attached`, never `starting`, and the server is the same. Prints how long the start's steps took; a failure
// also attaches the app's log. The `PackagedApp` test plan, run by scripts/package-app.sh.
//
// The named start, `testAStoppedPiPickedInTheMenuBarItemStartsAndShowsItsPage()` (ERNDL-1220): with a Pi `dev` of the
// home that started once and is stopped, a pick of it in the menu bar item's menu opens its window at once, starts it
// from the runtime copy (`pi-roam --pi dev start`, the dev app's `pi-roam --dir <its directory> start`) and shows its
// page. In the `PackagedApp` plan too: only the packaged app carries a runtime that starts Pis.
//
// `testLaunchPerformance()` measures the launch time and memory, as a person runs the app (S10): a first launch, not
// measured, starts the Pi; each measured launch starts in the same home with no web data of the launches before, and
// the Pi's server runs throughout: no launch restarted it (that a launch on a running Pi attaches is the start test's
// check). No `log stream` runs meanwhile, as none does for a person. XCTest's default 5 measured launches, after one it
// discards: on an idle Mac their deviation stays within a few percent. The `Performance` test plan, run by hand, never
// in CI. The window's saved frame is not reset: user defaults stay in the app's real user defaults domain, not the
// home.
//
// XCTest, not Swift Testing: Xcode builds a UI testing bundle with `Testing` aliased to `_Testing_Unavailable`.

import XCTest

@MainActor
final class LaunchTests: XCTestCase {
	private var packaged: PackagedApp?
	/// The app's log, which only the start test reads.
	private var log: AppLog?
	/// The instances the start test launched, whose log lines a failure attaches.
	private var launched: Set<pid_t> = []

	// A failure recorded in an async method while `continueAfterFailure` is off hangs the run (Xcode 27.2): it is
	// turned off only for the test, which is not async.
	override func setUp() async throws {
		packaged = try PackagedApp.make()
		continueAfterFailure = false
	}

	override func tearDown() async throws {
		continueAfterFailure = true
		if testRun?.hasSucceeded == false {
			if let log { add(XCTAttachment(string: log.text(of: launched))) }
			if let server = packaged?.serverLog { add(XCTAttachment(string: server)) }
			add(XCTAttachment(screenshot: XCUIScreen.main.screenshot()))
		}
		log?.stop()
		if let left = packaged?.end() { XCTFail(left) }
	}

	func testTheFirstLaunchStartsThePiAQuitKeepsItARelaunchAttaches() throws {
		let packaged = try XCTUnwrap(packaged)
		let log = try AppLog()
		self.log = log
		let app = packaged.application()

		let firstLaunch = Date()
		let first = try packaged.launch(app)
		launched.insert(first)
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		let firstShown = try pageShown(in: app, by: first, within: 300, log)
		// The server's pid, once it and its supervisor are found running the Node of the copy in the root.
		let server = try packaged.server()
		print(
			"launch: the app copied its runtime, started Pi Roam from it (server \(server)) and showed the page "
				+ "\(seconds(firstShown.timeIntervalSince(firstLaunch))) after the launch")
		printSteps(of: first, log)

		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "the app quit")
		XCTAssertEqual(try packaged.server(), server, "the Pi outlived the app's quit")

		let secondLaunch = Date()
		let second = try packaged.launch(app)
		launched.insert(second)
		let secondShown = try pageShown(in: app, by: second, within: 120, log)
		// `pi-roam start` on a running Pi keeps its server too: the app's own log says it attached and started nothing.
		XCTAssertTrue(log.logged("local Pi: attached", by: second), "the second launch attached")
		XCTAssertFalse(log.logged("local Pi: starting", by: second), "the second launch started no Pi")
		XCTAssertEqual(try packaged.server(), server, "the second launch used the running Pi")
		print(
			"launch: the second launch used the running Pi, the page shown "
				+ "\(seconds(secondShown.timeIntervalSince(secondLaunch))) after it")
	}

	func testAStoppedPiPickedInTheMenuBarItemStartsAndShowsItsPage() throws {
		let packaged = try XCTUnwrap(packaged)
		try packaged.stoppedPi("dev")
		let log = try AppLog()
		self.log = log
		let app = packaged.application()
		let pid = try packaged.launch(app)
		launched.insert(pid)
		// The launch starts the default Pi first: up to minutes on a loaded machine, as the start test says.
		_ = try pageShown(in: app, by: pid, within: 300, log)
		let item = app.statusItems.firstMatch
		XCTAssertTrue(item.waitForExistence(timeout: 10), "the menu bar item")
		item.click()
		// The item's own menu: the switcher's, closed, lists the Pis too.
		let dev = item.menuItems["dev"].firstMatch
		XCTAssertTrue(dev.waitForExistence(timeout: 30), "dev listed")
		let picked = Date()
		dev.click()
		let window = app.windows["dev"]
		XCTAssertTrue(window.waitForExistence(timeout: 10), "its window opened at once")
		// A new Pi builds its page at its first request.
		XCTAssertTrue(window.webViews["Pi Roam"].waitForExistence(timeout: 300), "dev started and its page shown")
		print(
			"launch: dev started from the menu bar, its page shown \(seconds(Date().timeIntervalSince(picked))) after")
		_ = try packaged.server(of: "dev")
	}

	func testLaunchPerformance() throws {
		let packaged = try XCTUnwrap(packaged)
		let app = packaged.application()
		_ = try packaged.launch(app)
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		XCTAssertTrue(app.showsPage(within: 300), "the first launch showed no page")
		let server = try packaged.server()
		app.terminate()

		let options = XCTMeasureOptions()
		// Each launch starts with no instance running: the one before quit after its measure stopped. The quit comes
		// after `stopMeasuring()` because the memory metric reads the app's process then, as the page is first shown.
		options.invocationOptions = .manuallyStop
		let metrics: [any XCTMetric] = [
			XCTApplicationLaunchMetric(waitUntilResponsive: true), XCTMemoryMetric(application: app),
		]
		measure(metrics: metrics, options: options) {
			do {
				try packaged.removeWebData()
				_ = try packaged.launch(app)
			} catch {
				return XCTFail("\(error)")
			}
			XCTAssertTrue(app.showsPage(within: 120), "a measured launch showed no page")
			stopMeasuring()
			app.terminate()
		}
		XCTAssertEqual(try packaged.server(), server, "the measured launches kept the Pi's server")
	}

	/// Waits until the instance `pid` shows the page, and returns when it logged that it did (`window: shown`), the
	/// line after every other line of the start.
	///
	/// - Throws: when the line's time does not parse.
	private func pageShown(
		in app: XCUIApplication, by pid: pid_t, within seconds: TimeInterval, _ log: AppLog
	) throws -> Date {
		let logged = XCTNSPredicateExpectation(
			predicate: NSPredicate { _, _ in log.logged("window: shown", by: pid) }, object: nil)
		let shown =
			app.showsPage(within: seconds)
			&& XCTWaiter.wait(for: [logged], timeout: 10) == .completed
		XCTAssertTrue(shown, "the page was never shown")
		return try XCTUnwrap(log.time(of: "window: shown", by: pid), "the time of `window: shown`")
	}

	/// Prints how long the start's steps took, from the log of the instance `pid`: the copy, Node's first run,
	/// `pi-roam start`, and the page from its load to `ready`.
	private func printSteps(of pid: pid_t, _ log: AppLog) {
		let steps = [
			"local Pi: copying", "local Pi: warming", "local Pi: starting", "local Pi: started", "window: loading",
			"window: shown",
		]
		let times = steps.compactMap { log.time(of: $0, by: pid) }
		guard times.count == steps.count else { return }
		let took = { (from: Int, to: Int) in seconds(times[to].timeIntervalSince(times[from])) }
		print(
			"launch: copy \(took(0, 1)), Node's first run \(took(1, 2)), pi-roam start \(took(2, 3)); the page from its load "
				+ "to ready \(took(4, 5))")
	}
}

/// `interval` in seconds, to a tenth.
private func seconds(_ interval: TimeInterval) -> String {
	String(format: "%.1f s", interval)
}
