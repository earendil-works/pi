// A program run to its end within a deadline (ChildProcess.swift): its exit status, or the signal that ended it, and its
// last line on standard error; its standard output only when asked for, else on `/dev/null`; in the environment and
// folder given; past its deadline it is ended, by SIGKILL when it ignores SIGTERM; a descendant that keeps its output
// open delays the result by the grace at most; a program that cannot start throws.
import Foundation
import Testing
@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct ChildProcessTests {
	private let shell = URL(filePath: "/bin/sh")

	@Test func itsExitStatusAndLastErrorLine() async throws {
		let outcome = try await ChildProcess.run(
			shell, ["-c", "echo first >&2; echo '  last  ' >&2; echo >&2; exit 3"], deadline: .seconds(30))
		#expect(outcome.end == .exited(3))
		#expect(outcome.lastErrorLine == "last")
	}

	@Test func aSignalThatEndedIt() async throws {
		let outcome = try await ChildProcess.run(shell, ["-c", "kill -SEGV $$"], deadline: .seconds(30))
		#expect(outcome.end == .signalled(SIGSEGV))
	}

	@Test func itsOutputOnlyWhenAskedForElseDevNull() async throws {
		// Its own standard output, kept as 3: in `$(…)` or with `>&2` the 1 would be another.
		let script = "exec 3>&1; echo out; /usr/bin/stat -f %HT /dev/fd/3 >&2"
		let kept = try await ChildProcess.run(shell, ["-c", script], keepOutput: true, deadline: .seconds(30))
		#expect(String(decoding: kept.output, as: UTF8.self) == "out\n")
		let dropped = try await ChildProcess.run(shell, ["-c", script], deadline: .seconds(30))
		#expect(dropped.output.isEmpty)
		#expect(dropped.lastErrorLine == "Character Device", "standard output on /dev/null")
	}

	@Test func theEnvironmentAndFolderGiven() async throws {
		let folder = URL(filePath: "/private/tmp", directoryHint: .isDirectory)
		let outcome = try await ChildProcess.run(
			shell, ["-c", #"echo "$MARK $(pwd)""#], environment: ["MARK": "given"], directory: folder, keepOutput: true,
			deadline: .seconds(30))
		let path = folder.path(percentEncoded: false)
		#expect(String(decoding: outcome.output, as: UTF8.self) == "given \(path.hasSuffix("/") ? String(path.dropLast()) : path)\n")
	}

	@Test func pastItsDeadlineItIsEndedAlsoWhenItIgnoresSIGTERM() async throws {
		let started = ContinuousClock.now
		let outcome = try await ChildProcess.run(
			shell, ["-c", "trap '' TERM; while :; do /bin/sleep 0.05; done"], deadline: .milliseconds(200))
		#expect(outcome.end == .timedOut)
		#expect(ContinuousClock.now - started < .seconds(10))
	}

	@Test func aDescendantKeepingItsOutputOpenDelaysTheResultByTheGraceAtMost() async throws {
		let started = ContinuousClock.now
		let outcome = try await ChildProcess.run(
			shell, ["-c", "echo said >&2; (/bin/sleep 20 &) ; exit 0"], deadline: .seconds(30))
		#expect(outcome.end == .exited(0))
		#expect(outcome.lastErrorLine == "said")
		#expect(ContinuousClock.now - started < .seconds(10))
	}

	@Test func aProgramThatCannotStartThrows() async throws {
		await #expect(throws: (any Error).self) {
			try await ChildProcess.run(URL(filePath: "/nonexistent/program"), [], deadline: .seconds(30))
		}
	}
}
