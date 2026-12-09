// scripts/ui-tests ends a run whole when its caller goes away, and holds one run at a time
// (scripts/test-ui-tests-interrupts.sh, with stand-ins: no screen, no Xcode, no p4): the caller killed, or its process
// group, also with the output's reader; an xcodebuild deaf to SIGINT; the script interrupted, terminated or killed; a
// run over the limit; a second run while one holds the lock; an xcodebuild that ended by itself; a run whose supervisor
// was killed; a testmanagerd that does not answer, killed only while no other test process runs.
import Foundation
import Testing

@Suite struct UITestsScriptTests {
	/// The check, from this file's place in the checkout.
	private let check = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/test-ui-tests-interrupts.sh").standardized

	// The check takes about 20 s and bounds its own waits (scripts/bounded, its `within`); the limit reports a test that
	// ran past it, which cannot interrupt the blocking read below.
	@Test(.timeLimit(.minutes(2))) func aRunNeverOutlivesItsCallerAndOneRunAtATimeHoldsTheLock() throws {
		let shell = Process()
		shell.executableURL = URL(filePath: "/bin/sh")
		shell.arguments = [check.path]
		let output = Pipe()
		shell.standardOutput = output
		shell.standardError = output
		try shell.run()
		let printed = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		shell.waitUntilExit()
		#expect(shell.terminationStatus == 0, "\(printed)")
	}
}
