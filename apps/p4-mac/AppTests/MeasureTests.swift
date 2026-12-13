// The packaged app's launch time and memory, measured as a person runs it (S10), on the app under test of
// `Support/PackagedApp.swift`: a first launch, not measured, starts the Pi in the test's root and shows its page; then
// each measured launch starts in a new empty home (no WebKit data, no saved windows) and attaches to that running Pi.
// Each runs until the page is shown, and quits after the measurement. XCTest prints each metric's average, relative
// standard deviation and values: `XCTApplicationLaunchMetric` from the launch until the app answers events,
// `XCTMemoryMetric` of the app's process alone at the page (its web processes' memory is p4's page's, measured in p4).
// XCTest's default 5 measured launches, after one more it discards: their deviation stays within a few percent (3 to 7 %
// for the launch, under 3 % for memory) and the run within a minute. The `Measure` test plan, run by hand and never in
// CI; it takes the screen, and the Mac should be otherwise idle.

import XCTest

@MainActor
final class MeasureTests: XCTestCase {
	private var packaged: PackagedApp?

	// A failure recorded in an async method while `continueAfterFailure` is off hangs the run (Xcode 27.2): it is
	// turned off only for the test, which is not async.
	override func setUp() async throws {
		packaged = try PackagedApp.make()
		continueAfterFailure = false
	}

	override func tearDown() async throws {
		continueAfterFailure = true
		if let left = packaged?.end() { XCTFail(left) }
	}

	func testLaunchTimeAndMemoryOnTheRunningPi() throws {
		let packaged = try XCTUnwrap(packaged)
		let app = packaged.application()
		_ = try packaged.launch(app)
		// A new Pi builds its page at its first request: up to minutes on a loaded machine.
		XCTAssertTrue(app.showsPage(within: 300), "the first launch showed no page")
		let server = try packaged.server()
		app.terminate()

		let options = XCTMeasureOptions()
		options.invocationOptions = .manuallyStop
		let metrics: [any XCTMetric] = [
			XCTApplicationLaunchMetric(waitUntilResponsive: true), XCTMemoryMetric(application: app),
		]
		measure(metrics: metrics, options: options) {
			do {
				try packaged.moveToNewHome(app)
				_ = try packaged.launch(app)
			} catch {
				return XCTFail("\(error)")
			}
			XCTAssertTrue(app.showsPage(within: 120), "a measured launch showed no page")
			stopMeasuring()
			app.terminate()
		}
		XCTAssertEqual(try packaged.server(), server, "the measured launches attached to the running Pi")
	}
}
