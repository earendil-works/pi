// A program run to its end within a deadline (ChildProcess.swift): its exit status, or the signal that ended it, and its
// last line on standard error; its standard output only when asked for, else on `/dev/null`; in the environment and
// folder given, with the signals a fresh process has; past its deadline it is ended, by SIGKILL when it ignores
// SIGTERM, with what it started in its group, but not what left the group (as p4's supervisor does); a descendant that
// keeps its output open delays the result by the grace at most; a program that cannot start throws.
import Foundation
import Testing
@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct ChildProcessTests {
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
		// The effect is that the run returns at all: a program left running after SIGTERM would hold it past the suite's
		// time limit. No bound of its own on how long that takes: a loaded CI runner stalls the whole test process.
		let outcome = try await ChildProcess.run(
			shell, ["-c", "trap '' TERM; while :; do /bin/sleep 0.05; done"], deadline: .milliseconds(200))
		#expect(outcome.end == .timedOut)
	}

	@Test func pastItsDeadlineWhatItStartedInItsGroupEndsToo() async throws {
		let folder = FileManager.default.temporaryDirectory.appending(path: "child-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: folder) }
		let inGroup = folder.appending(path: "in-group").path(percentEncoded: false)
		let leftGroup = folder.appending(path: "left-group").path(percentEncoded: false)
		// A command the shell waits for, as a login profile's, and a daemon in a session of its own, as p4's supervisor.
		let script = """
			/bin/sleep 60 & echo $! > '\(inGroup)'
			/usr/bin/perl -MPOSIX -e 'POSIX::setsid(); sleep 60' & echo $! > '\(leftGroup)'
			wait
			"""
		let outcome = try await ChildProcess.run(shell, ["-c", script], deadline: .milliseconds(500))
		#expect(outcome.end == .timedOut)
		let sleeper = try #require(pid_t(try String(contentsOfFile: inGroup, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)))
		let daemon = try #require(pid_t(try String(contentsOfFile: leftGroup, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)))
		defer { kill(daemon, SIGKILL) }
		try await until("the command in its group ended") { kill(sleeper, 0) != 0 }
		#expect(kill(daemon, 0) == 0, "the daemon that left the group runs on")
	}

	@Test func pastItsDeadlineItsGroupHasTheGraceAlsoWhenItsLeaderExitsAtOnce() async throws {
		// Astra, review round 1, recheck: the 2 s ended with the leader, and its members were killed in their handlers.
		let folder = FileManager.default.temporaryDirectory.appending(path: "child-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: folder) }
		let done = folder.appending(path: "done").path(percentEncoded: false)
		let ready = folder.appending(path: "ready").path(percentEncoded: false)
		let script = """
			/usr/bin/perl -e '$SIG{TERM} = sub { select undef, undef, undef, 0.4; open my $f, ">", "\(done)"; close $f; exit 0 };
				open my $r, ">", "\(ready)"; close $r; while (1) { sleep 1 }' &
			wait
			"""
		// Long enough for the member to set its handler first, on a loaded machine too.
		let outcome = try await ChildProcess.run(shell, ["-c", script], deadline: .seconds(3))
		#expect(outcome.end == .timedOut)
		#expect(FileManager.default.fileExists(atPath: ready), "the member was there")
		#expect(FileManager.default.fileExists(atPath: done), "the member finished its handler")
	}

	@Test func aCallerThatGivesUpEndsTheGroupWithItsGraceAndWaitsForItWithoutSpinning() async throws {
		// Astra, review round 2: the grace's waits spun once the caller was cancelled. Measured in a process of its own
		// (ChildProcess.swift compiled with a small program that runs, cancels and says its CPU time): this process's
		// other tests would count too.
		let folder = FileManager.default.temporaryDirectory.appending(path: "child-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: folder) }
		let done = folder.appending(path: "done").path(percentEncoded: false)
		let ready = folder.appending(path: "ready").path(percentEncoded: false)
		let script = """
			/usr/bin/perl -e '$SIG{TERM} = sub { select undef, undef, undef, 1.5; open my $f, ">", "\(done)"; close $f; exit 0 };
				open my $r, ">", "\(ready)"; close $r; while (1) { sleep 1 }' &
			wait
			"""
		let main = folder.appending(path: "main.swift")
		try Data(#"""
			import Foundation
			let ready = CommandLine.arguments[1], script = CommandLine.arguments[2]
			let running = Task.detached {
				try await ChildProcess.run(URL(filePath: "/bin/sh"), ["-c", script], deadline: .seconds(60))
			}
			while !FileManager.default.fileExists(atPath: ready) { try await Task.sleep(for: .milliseconds(10)) }
			var before = rusage()
			getrusage(RUSAGE_SELF, &before)
			running.cancel()
			let outcome = try await running.value
			var after = rusage()
			getrusage(RUSAGE_SELF, &after)
			let cpu = Double(after.ru_utime.tv_sec - before.ru_utime.tv_sec + after.ru_stime.tv_sec - before.ru_stime.tv_sec)
				+ Double(after.ru_utime.tv_usec - before.ru_utime.tv_usec + after.ru_stime.tv_usec - before.ru_stime.tv_usec) / 1e6
			print(outcome.end == .timedOut ? "timedOut" : "\(outcome.end)", cpu)
			"""#.utf8).write(to: main)
		let program = folder.appending(path: "program")
		let source = URL(filePath: #filePath).deletingLastPathComponent()
			.appending(path: "../../Sources/PiKit/ChildProcess.swift").standardized
		let swiftc = try await ChildProcess.run(
			URL(filePath: "/usr/bin/xcrun"),
			["swiftc", main.path(percentEncoded: false), source.path(percentEncoded: false), "-o", program.path(percentEncoded: false)],
			deadline: .seconds(45))
		try #require(swiftc.end == .exited(0), "compiled: \(swiftc.lastErrorLine ?? "")")
		let run = try await ChildProcess.run(program, [ready, script], keepOutput: true, deadline: .seconds(60))
		let said = String(decoding: run.output, as: UTF8.self).split(separator: " ")
		#expect(said.first == "timedOut")
		#expect(FileManager.default.fileExists(atPath: done), "the member finished its handler")
		// A spin through the grace costs its whole 1.5 s in CPU; a wait, almost nothing.
		let cpu = said.count == 2 ? Double(said[1].trimmingCharacters(in: .whitespacesAndNewlines)) : nil
		#expect((cpu ?? 9) < 0.5, "no spin while the group has its grace: \(cpu.map { "\($0)" } ?? "no answer") s of CPU")
	}

	@Test func itRunsWithTheSignalsAFreshProcessHas() async throws {
		// The test process, as the app, ignores SIGPIPE; a program must not inherit that.
		let ignored = signal(SIGPIPE, SIG_IGN)
		defer { signal(SIGPIPE, ignored) }
		let outcome = try await ChildProcess.run(shell, ["-c", "kill -PIPE $$; exit 0"], deadline: .seconds(30))
		#expect(outcome.end == .signalled(SIGPIPE))
	}

	@Test func aDescendantKeepingItsOutputOpenDelaysTheResultByTheGraceAtMost() async throws {
		// The descendant outlives the suite's time limit: a result that waited for it would fail the test. No bound of
		// its own on how long the grace takes: a loaded CI runner stalls the whole test process.
		let outcome = try await ChildProcess.run(
			shell, ["-c", "echo said >&2; (/bin/sleep 120 &) ; exit 0"], deadline: .seconds(30))
		#expect(outcome.end == .exited(0))
		#expect(outcome.lastErrorLine == "said")
	}

	@Test func aProgramThatCannotStartThrows() async throws {
		await #expect(throws: (any Error).self) {
			try await ChildProcess.run(URL(filePath: "/nonexistent/program"), [], deadline: .seconds(30))
		}
	}
}
