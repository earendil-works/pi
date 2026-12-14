// The packaged app's launch time and memory, as a person runs it (S10): a first launch, not measured, starts the Pi in
// the test's root (`Support/PackagedApp.swift`); each measured launch starts in a new empty home and attaches to that Pi.
// XCTest's default 5 measured launches, after one it discards: on an idle Mac their deviation stays within a few
// percent. The `Measure` test plan, run by hand, never in CI; it takes the screen.
// The window's saved frame is not reset: user defaults stay in the real `com.earendil.pi.dev` domain, not the home.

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
		// Each launch starts with no instance running: the one before quit after its measure stopped. The quit comes
		// after `stopMeasuring()` because the memory metric reads the app's process then, as the page is first shown.
		options.invocationOptions = .manuallyStop
		let metrics: [any XCTMetric] = [
			XCTApplicationLaunchMetric(waitUntilResponsive: true), XCTMemoryMetric(application: app),
		]
		measure(metrics: metrics, options: options) {
			// Not `XCTAssertNoThrow`: a `try` in its autoclosure makes this closure throwing, which `measure` refuses.
			let home: URL
			do {
				home = try packaged.newHome(for: app)
				_ = try packaged.launch(app)
			} catch {
				return XCTFail("\(error)")
			}
			XCTAssertTrue(app.showsPage(within: 120), "a measured launch showed no page")
			stopMeasuring()
			// No runtime copy in its home: the launch attached to the running Pi, it started none.
			let runtime = home.appending(path: "Library/Application Support/Pi/Runtime").path
			XCTAssertFalse(FileManager.default.fileExists(atPath: runtime), "a measured launch copied the runtime")
			app.terminate()
		}
		XCTAssertEqual(try packaged.server(), server, "the measured launches kept the Pi's server")
	}
}
