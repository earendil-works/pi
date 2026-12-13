// The packaged app's launches, end to end (ERNDL-1198, part A), driven by XCUIAutomation in a home of its own with no Pi
// (`Support/PackagedApp.swift`): the first launch copies the runtime there, starts p4 from the copy (the server and its
// supervisor run the copy's Node) and shows the page; quitting the app (⌘Q) leaves the Pi running (Q5b); the next
// launch uses that Pi as it is: its log says `attached`, never `starting`, and the server is the same. Prints how long
// the start's steps took. A window off screen (another app in full screen) shows no page, as WebKit draws nothing
// there: the wait then fails, and a failed test attaches the app's log, the Pi's server log and a screenshot. Run by
// scripts/package-app.sh (`xcodebuild test -testPlan PackagedApp`); it takes the screen, as the UI tests do, and
// refuses to run while another app with its bundle id runs.
//
// XCTest, not Swift Testing: Xcode builds a UI testing bundle with `Testing` aliased to `_Testing_Unavailable`.

import XCTest

@MainActor
final class LaunchTests: XCTestCase {
	private var packaged: PackagedApp?
	private var log: AppLog?
	/// The instances this test launched, whose log lines a failure attaches.
	private var launched: Set<pid_t> = []

	// A failure recorded in an async method while `continueAfterFailure` is off hangs the run (Xcode 27.2): it is
	// turned off only for the test, which is not async.
	override func setUp() async throws {
		packaged = try PackagedApp.make()
		log = try AppLog()
		continueAfterFailure = false
	}

	override func tearDown() async throws {
		continueAfterFailure = true
		if testRun?.hasSucceeded == false {
			add(XCTAttachment(string: log?.text(of: launched) ?? ""))
			if let server = packaged?.serverLog { add(XCTAttachment(string: server)) }
			add(XCTAttachment(screenshot: XCUIScreen.main.screenshot()))
		}
		log?.stop()
		if let left = packaged?.end() { XCTFail(left) }
	}

	func testTheFirstLaunchStartsThePiAQuitKeepsItARelaunchAttaches() throws {
		let packaged = try XCTUnwrap(packaged)
		let log = try XCTUnwrap(log)
		let app = packaged.application()

		let firstLaunch = Date()
		let first = try packaged.launch(app)
		launched.insert(first)
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		let firstShown = try pageShown(in: app, by: first, within: 300, log)
		// The server's pid, once it and its supervisor are found running the Node of the copy in the root.
		let server = try packaged.server()
		print(
			"launch: the app copied its runtime, started p4 from it (server \(server)) and showed the page "
				+ "\(seconds(firstShown.timeIntervalSince(firstLaunch))) after the launch")
		printSteps(of: first, log)

		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "the app quit")
		XCTAssertEqual(try packaged.server(), server, "the Pi outlived the app's quit")

		let secondLaunch = Date()
		let second = try packaged.launch(app)
		launched.insert(second)
		let secondShown = try pageShown(in: app, by: second, within: 120, log)
		// `p4 start` on a running Pi keeps its server too: the app's own log says it attached and started nothing.
		XCTAssertTrue(log.logged("local Pi: attached", by: second), "the second launch attached")
		XCTAssertFalse(log.logged("local Pi: starting", by: second), "the second launch started no Pi")
		XCTAssertEqual(try packaged.server(), server, "the second launch used the running Pi")
		print(
			"launch: the second launch used the running Pi, the page shown "
				+ "\(seconds(secondShown.timeIntervalSince(secondLaunch))) after it")
	}

	/// Waits until the instance `pid` shows the page, and returns when it logged that it did (`window: shown`).
	///
	/// p4's page is in the accessibility tree only once the cover went; the log line comes after every other line of
	/// the start.
	///
	/// - Throws: when the line's time does not parse.
	private func pageShown(
		in app: XCUIApplication, by pid: pid_t, within seconds: TimeInterval, _ log: AppLog
	) throws -> Date {
		let logged = XCTNSPredicateExpectation(
			predicate: NSPredicate { _, _ in log.logged("window: shown", by: pid) }, object: nil)
		let shown =
			app.windows.firstMatch.webViews["Pi"].waitForExistence(timeout: seconds)
			&& XCTWaiter.wait(for: [logged], timeout: 10) == .completed
		XCTAssertTrue(shown, "the page was never shown")
		return try XCTUnwrap(log.time(of: "window: shown", by: pid), "the time of `window: shown`")
	}

	/// Prints how long the start's steps took, from the log of the instance `pid`: the copy, Node's first run,
	/// `p4 start`, and the page from its load to `ready`.
	private func printSteps(of pid: pid_t, _ log: AppLog) {
		let steps = [
			"local Pi: copying", "local Pi: warming", "local Pi: starting", "local Pi: started", "window: loading",
			"window: shown",
		]
		let times = steps.compactMap { log.time(of: $0, by: pid) }
		guard times.count == steps.count else { return }
		let took = { (from: Int, to: Int) in seconds(times[to].timeIntervalSince(times[from])) }
		print(
			"launch: copy \(took(0, 1)), Node's first run \(took(1, 2)), p4 start \(took(2, 3)); the page from its load "
				+ "to ready \(took(4, 5))")
	}
}

/// `interval` in seconds, to a tenth.
private func seconds(_ interval: TimeInterval) -> String {
	String(format: "%.1f s", interval)
}
