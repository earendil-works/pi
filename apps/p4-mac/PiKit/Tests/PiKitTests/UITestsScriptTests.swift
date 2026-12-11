// scripts/ui-tests ends a run whole when its caller goes away, and holds one run at a time
// (scripts/test-ui-tests-interrupts.sh, with stand-ins: no screen, no Xcode, no p4): the caller killed, or its process
// group, also with the output's reader; an xcodebuild deaf to SIGINT; the script interrupted, terminated or killed; a
// run over the limit; a second run while one holds the lock; an xcodebuild that ended by itself; a run whose supervisor
// was killed; a testmanagerd that does not answer, killed only while no other test process runs.
import Foundation
import Testing
@testable import PiKit

@Suite struct UITestsScriptTests {
	/// The check, from this file's place in the checkout.
	private let check = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/test-ui-tests-interrupts.sh").standardized

	// The check takes about 25 s; its own hang guard (GUARD) fails it after 600 s, the deadline a minute later (README,
	// "How the tests are written").
	@Test func aRunNeverOutlivesItsCallerAndOneRunAtATimeHoldsTheLock() async throws {
		let outcome = try await ChildProcess.run(
			URL(filePath: "/bin/sh"), [check.path], keepOutput: true, deadline: .seconds(660))
		#expect(
			outcome.end == .exited(0),
			"\(String(decoding: outcome.output, as: UTF8.self))\(String(decoding: outcome.errors, as: UTF8.self))")
	}
}
