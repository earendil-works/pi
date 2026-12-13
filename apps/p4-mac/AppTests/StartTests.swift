// The packaged app starts its own Pi, end to end (ERNDL-1198, part A), launched by XCUIAutomation in a home of its own
// with no Pi (`Support/PackagedApp.swift`): it copies its runtime there, starts p4 from the copy (the server and its
// supervisor run the copy's Node) and shows the page; quitting it (⌘Q) leaves the Pi running (Q5b); launched again it
// uses that Pi as it is: its log says `attached`, never `starting`, and the server is the same. Prints how long the
// start's steps took. A window off screen (another app in full screen) shows no page, as WebKit draws nothing there:
// the wait then fails with the app's log and a screenshot attached. Run by scripts/package-app.sh (`xcodebuild test
// -testPlan PackagedApp`); it takes the screen, as the UI tests do.

import XCTest

@MainActor
final class StartTests: XCTestCase {
	private var packaged: PackagedApp?
	private var log: AppLog?

	override func setUp() async throws {
		continueAfterFailure = false
		try await PackagedApp.removeAbandoned()
		packaged = try PackagedApp.make()
		log = try await AppLog()
	}

	override func tearDown() async throws {
		log?.stop()
		try await packaged?.end()
	}

	// Not async: an async test that fails with `continueAfterFailure` off never reaches its tearDown (Xcode 27.2).
	func testTheAppStartsItsPiWhichOutlivesItsQuitAndServesItsNextLaunch() throws {
		let packaged = try XCTUnwrap(packaged)
		let log = try XCTUnwrap(log)
		let app = packaged.application()

		var launched = ContinuousClock.now
		app.launch()
		let first = try packaged.instance()
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		pageShown(in: app, by: first, within: 300, log)
		let firstTook = launched.duration(to: .now)
		// The server's pid, once it and its supervisor are found running the Node of the copy in the root.
		let server = try packaged.server()
		print(
			"start: the app copied its runtime, started p4 from it (server \(server)) and showed the page "
				+ "\(seconds(firstTook)) after the launch")
		printSteps(of: first, log)

		app.typeKey("q", modifierFlags: .command)
		XCTAssertTrue(app.wait(for: .notRunning, timeout: 30), "the app quit")
		XCTAssertEqual(try packaged.server(), server, "the Pi outlived the app's quit")

		launched = .now
		app.launch()
		let second = try packaged.instance()
		pageShown(in: app, by: second, within: 120, log)
		// `p4 start` on a running Pi keeps its server too: the app's own log says it attached and started nothing.
		XCTAssertNotNil(log.time(of: "local Pi: attached", by: second), "the second launch attached")
		XCTAssertNil(log.time(of: "local Pi: starting", by: second), "the second launch started no Pi")
		XCTAssertEqual(try packaged.server(), server, "the second launch used the running Pi")
		let secondTook = launched.duration(to: .now)
		print("start: the second launch used the running Pi, the page shown \(seconds(secondTook)) after it")
	}

	/// Waits until the instance `pid` shows the page: the cover went, p4's page is there, and its log says so.
	///
	/// The log says it after every other line of the start. A failed wait attaches the app's log and a screenshot.
	private func pageShown(in app: XCUIElement, by pid: pid_t, within seconds: TimeInterval, _ log: AppLog) {
		let window = app.windows.firstMatch
		let logged = XCTNSPredicateExpectation(
			predicate: NSPredicate { _, _ in log.time(of: "window: shown", by: pid) != nil }, object: nil)
		let shown =
			window.waitForExistence(timeout: 30) && window.groups["loading"].waitForNonExistence(timeout: seconds)
			&& window.webViews["Pi"].waitForExistence(timeout: 10)
		if shown, XCTWaiter.wait(for: [logged], timeout: 10) == .completed { return }
		add(XCTAttachment(string: log.text))
		add(XCTAttachment(screenshot: app.screenshot()))
		XCTFail("the page was never shown")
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
		let took = { (from: Int, to: Int) in seconds(.seconds(times[to].timeIntervalSince(times[from]))) }
		print(
			"start: copy \(took(0, 1)), Node's first run \(took(1, 2)), p4 start \(took(2, 3)); the page from its load "
				+ "to ready \(took(4, 5))")
	}
}

/// `duration` in seconds, to a tenth.
private func seconds(_ duration: Duration) -> String {
	duration.formatted(.units(allowed: [.seconds], width: .narrow, fractionalPart: .show(length: 1)))
}
