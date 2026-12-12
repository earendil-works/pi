// A program run to its end within a deadline (ChildProcess.swift): its exit status, or the signal that ended it, and
// its last line on standard error; its standard output only when asked for, else on `/dev/null`; in the environment and
// folder given, with the signals a fresh process has; past its deadline it is ended; ended (a deadline or its caller
// giving up), it is killed and reaped when it ignores SIGTERM, with what it started in its group, but not what left the
// group (as p4's supervisor does), and the group has its grace also when the leader exits at once, without spinning; a
// descendant that keeps its output open does not hold the result; a program that cannot start throws its spawn error;
// each stream keeps its first MiB, and standard error with no line that is not empty has no last line. No case
// times anything: each waits for its program's own signs (files it writes) and asserts effects.

import Foundation
import Testing

@testable import PiKit

// The hang guard: a minute is generous for every case but the no-spin one, which compiles a program first.
@Suite(.timeLimit(.minutes(5))) @MainActor struct ChildProcessTests {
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
		#expect(
			String(decoding: outcome.output, as: UTF8.self)
				== "given \(path.hasSuffix("/") ? String(path.dropLast()) : path)\n")
	}

	@Test func pastItsDeadlineItIsEnded() async throws {
		// The deadline itself, whatever the program got to by then: it is ended and its end said so.
		let outcome = try await ChildProcess.run(shell, ["-c", "exec /bin/sleep 600"], deadline: .milliseconds(200))
		#expect(outcome.end == .timedOut)
	}

	@Test func aProgramThatIgnoresSIGTERMIsKilledAndReaped() async throws {
		let folder = try Self.folder()
		defer { try? FileManager.default.removeItem(at: folder) }
		let ready = folder.appending(path: "ready").path(percentEncoded: false)
		// It says its pid once SIGTERM is ignored: the end comes only then, as a test cannot time a
		// deadline under load.
		let script = "trap '' TERM; echo $$ > '\(ready)'; while :; do /bin/sleep 1; done"
		let outcome = try await ended(["-c", script], once: [ready])
		#expect(outcome.end == .timedOut)
		// It ignored SIGTERM: gone, it was killed; without SIGKILL `ended` never returns, and its wait says so.
		let pid = try Self.pid(in: ready)
		#expect(kill(pid, 0) != 0, "killed and reaped: no process \(pid) left, not even a zombie")
	}

	@Test func whatItStartedInItsGroupEndsWithItButNotWhatLeftTheGroup() async throws {
		let folder = try Self.folder()
		defer { try? FileManager.default.removeItem(at: folder) }
		let inGroup = folder.appending(path: "in-group").path(percentEncoded: false)
		let leftGroup = folder.appending(path: "left-group").path(percentEncoded: false)
		// A command the shell waits for, as a login profile's, and a daemon in a session of its own, as p4's supervisor
		// (it says its pid once it left the group). The daemon writes its pid before it leaves the group, and dies if
		// it cannot: in the group it ends with the group, out of it by that pid, so a test that fails at any
		// point ends it.
		let daemonPid = folder.appending(path: "daemon").path(percentEncoded: false)
		defer { if let daemon = Self.written(in: daemonPid) { kill(daemon, SIGKILL) } }
		let daemonScript = [
			#"open my $p, ">", "\#(daemonPid)" or die; print $p $$ or die; close $p or die;"#,
			"POSIX::setsid();",
			#"open my $f, ">", "\#(leftGroup)" or die; print $f $$; close $f; sleep 600"#,
		].joined(separator: " ")
		let script = """
			/bin/sleep 600 & echo $! > '\(inGroup)'
			/usr/bin/perl -MPOSIX -e '\(daemonScript)' &
			wait
			"""
		_ = try await ended(["-c", script], once: [inGroup, leftGroup])
		let sleeper = try Self.pid(in: inGroup)
		let daemon = try Self.pid(in: leftGroup)
		try await until("the command in its group ended") { kill(sleeper, 0) != 0 }
		#expect(kill(daemon, 0) == 0, "the daemon that left the group runs on")
	}

	@Test func itsGroupHasTheGraceAlsoWhenItsLeaderExitsAtOnce() async throws {
		// The 2 s are the group's: ended with the leader, they would kill its members in their handlers.
		let folder = try Self.folder()
		defer { try? FileManager.default.removeItem(at: folder) }
		let done = folder.appending(path: "done").path(percentEncoded: false)
		let ready = folder.appending(path: "ready").path(percentEncoded: false)
		let script = """
			/usr/bin/perl -e '$SIG{TERM} = sub { select undef, undef, undef, 0.4; \
			open my $f, ">", "\(done)"; close $f; exit 0 };
				open my $r, ">", "\(ready)"; close $r; while (1) { sleep 1 }' &
			wait
			"""
		let outcome = try await ended(["-c", script], once: [ready])
		#expect(outcome.end != .exited(0))
		#expect(FileManager.default.fileExists(atPath: done), "the member finished its handler")
	}

	/// Runs the shell with `arguments`, ends it once every file of `files` is there, and gives its outcome.
	///
	/// Ended as its caller giving up ends it, the same end as at a deadline. No timing: the end comes when the program
	/// is ready for it. Ended too when the wait throws (the suite's time limit); its deadline is only a last bound.
	private func ended(_ arguments: [String], once files: [String]) async throws -> ChildOutcome {
		let shell = self.shell
		let running = Task.detached { try await ChildProcess.run(shell, arguments, deadline: Self.lastBound) }
		defer { await Self.end(running) }
		try await until("the program ready: \(files)") {
			files.allSatisfy { FileManager.default.fileExists(atPath: $0) }
		}
		running.cancel()
		return try await awaited(running, "the program ended: SIGTERM, the group's grace, SIGKILL, reaped")
	}

	/// The outcome of `running`, waited for by name: the hang guard is the suite's time limit, and `until` says what it
	/// still waited for then.
	private func awaited(_ running: Task<ChildOutcome, any Error>, _ what: Comment) async throws -> ChildOutcome {
		let outcome = Latch<Result<ChildOutcome, any Error>>()
		Task.detached { outcome.set(await running.result) }
		try await until(what) { await outcome.value(within: .zero) != nil }
		return try await outcome.value(within: nil)!.get()
	}

	/// The deadline of a program a test ends itself: below the suite's time limit, so it ends also after a test that
	/// failed without ending it.
	private static let lastBound = Duration.seconds(240)

	/// Ends `running` (its caller gives up) and waits up to 10 s for it, also once the test was cancelled.
	///
	/// The group's SIGTERM, grace and SIGKILL take 2 s, and the test process may end right after the test, before them
	/// (a program that ignores SIGTERM then ran on). A run not over by then is an issue.
	private static func end(
		_ running: Task<ChildOutcome, any Error>, sourceLocation: SourceLocation = #_sourceLocation
	) async {
		running.cancel()
		// In a task of its own: the cancelled test's wait would end at once.
		let over = await Task.detached {
			let ended = Latch<Bool>()
			Task.detached {
				_ = await running.result
				ended.set(true)
			}
			return await ended.value(within: .seconds(10)) != nil
		}.value
		if !over { Issue.record("the run did not end within 10 s of its cancel", sourceLocation: sourceLocation) }
	}

	/// A temporary folder for a test's files.
	private static func folder() throws -> URL {
		let folder = FileManager.default.temporaryDirectory.appending(path: "child-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		return folder
	}

	/// The pid written in the file at `path`.
	private static func pid(in path: String) throws -> pid_t {
		try #require(written(in: path), "a pid in \(path)")
	}

	/// The pid written in the file at `path`, if it is there yet.
	///
	/// Never 0 or 1: as a pid or a group to kill, those would end this process's group or every process of this user's.
	private static func written(in path: String) -> pid_t? {
		(try? String(contentsOfFile: path, encoding: .utf8))
			.flatMap { pid_t($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
			.flatMap { $0 > 1 ? $0 : nil }
	}

	@Test func aCallerThatGivesUpEndsTheGroupWithItsGraceAndWaitsForItWithoutSpinning() async throws {
		// In the cancelled caller's task, the grace's waits would return at once and spin. Measured in a process of its
		// own (ChildProcess.swift compiled with a small program that runs, cancels and says its CPU time): this
		// process's other tests would count too.
		let folder = FileManager.default.temporaryDirectory.appending(path: "child-\(UUID().uuidString)")
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: folder) }
		let done = folder.appending(path: "done").path(percentEncoded: false)
		let ready = folder.appending(path: "ready").path(percentEncoded: false)
		// The program's own run is a group of its own, which the program's end does not end: it is ended here on every
		// way out, by the group its shell writes before it starts anything, and its Perl ends itself after two minutes
		// besides.
		let group = folder.appending(path: "group").path(percentEncoded: false)
		defer { if let group = Self.written(in: group) { kill(-group, SIGKILL) } }
		let script = """
			echo $$ > '\(group)' || exit 1
			/usr/bin/perl -e '$SIG{TERM} = sub { select undef, undef, undef, 1.5; \
			open my $f, ">", "\(done)"; close $f; exit 0 };
				open my $r, ">", "\(ready)"; close $r; for (1..120) { sleep 1 }' &
			wait
			"""
		let main = folder.appending(path: "main.swift")
		try Data(
			#"""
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
			let cpu =
				Double(after.ru_utime.tv_sec - before.ru_utime.tv_sec + after.ru_stime.tv_sec - before.ru_stime.tv_sec)
				+ Double(
					after.ru_utime.tv_usec - before.ru_utime.tv_usec + after.ru_stime.tv_usec - before.ru_stime.tv_usec
				) / 1e6
			print(outcome.end == .timedOut ? "timedOut" : "\(outcome.end)", cpu)
			"""#.utf8
		).write(to: main)
		let program = folder.appending(path: "program")
		let source = Checkout.appFolder.appending(path: "PiKit/Sources/Pi/ChildProcess.swift")
		let swiftc = try await ChildProcess.run(
			URL(filePath: "/usr/bin/xcrun"),
			[
				"swiftc", main.path(percentEncoded: false), source.path(percentEncoded: false), "-o",
				program.path(percentEncoded: false),
			],
			deadline: .seconds(240))
		try #require(swiftc.end == .exited(0), "compiled: \(swiftc.lastErrorLine ?? "")")
		let run = try await ChildProcess.run(program, [ready, script], keepOutput: true, deadline: .seconds(60))
		let said = String(decoding: run.output, as: UTF8.self).split(separator: " ")
		#expect(said.first == "timedOut")
		#expect(FileManager.default.fileExists(atPath: done), "the member finished its handler")
		// A spin through the grace costs its whole 1.5 s in CPU; a wait, almost nothing.
		let cpu = said.count == 2 ? Double(said[1].trimmingCharacters(in: .whitespacesAndNewlines)) : nil
		#expect(
			(cpu ?? 9) < 0.5, "no spin while the group has its grace: \(cpu.map { "\($0)" } ?? "no answer") s of CPU")
	}

	@Test func itRunsWithTheSignalsAFreshProcessHas() async throws {
		// A signal the parent ignores (the app ignores SIGPIPE) is at its default in the program. SIGUSR2 stands for
		// any such signal: nothing else in the test process uses it, so ignoring it meanwhile touches no suite
		// running in parallel.
		let ignored = signal(SIGUSR2, SIG_IGN)
		defer { signal(SIGUSR2, ignored) }
		let outcome = try await ChildProcess.run(shell, ["-c", "kill -USR2 $$; exit 0"], deadline: .seconds(30))
		#expect(outcome.end == .signalled(SIGUSR2))
	}

	@Test func aDescendantKeepingItsOutputOpenDoesNotHoldTheResult() async throws {
		let folder = try Self.folder()
		defer { try? FileManager.default.removeItem(at: folder) }
		let started = folder.appending(path: "descendant").path(percentEncoded: false)
		// Ended on every way out, also when the wait below throws: while the shell runs, the descendant is in its
		// group, which `end` ends; once the shell exited, it had written the descendant's pid.
		defer { if let descendant = Self.written(in: started) { kill(descendant, SIGKILL) } }
		// The descendant holds standard error for 10 minutes; the result comes while it still runs.
		let script = "/bin/sleep 600 & echo $! > '\(started)'; echo said >&2; exit 0"
		let shell = self.shell
		let running = Task.detached { try await ChildProcess.run(shell, ["-c", script], deadline: Self.lastBound) }
		defer { await Self.end(running) }
		let outcome = try await awaited(running, "the result, while the descendant still holds its output")
		let descendant = try Self.pid(in: started)
		#expect(outcome.end == .exited(0))
		#expect(outcome.lastErrorLine == "said")
		#expect(kill(descendant, 0) == 0, "the result came while the descendant still held its output")
	}

	@Test func aProgramThatCannotStartThrows() async throws {
		await #expect(throws: ChildStartError(code: ENOENT)) {
			try await ChildProcess.run(URL(filePath: "/nonexistent/program"), [], deadline: .seconds(30))
		}
	}

	@Test func `Each stream keeps its first MiB`() async throws {
		// 2 MiB on each stream after 3 bytes, so the limit falls inside a piece the pipe gives: read to its end (the
		// program exits), its first 1,048,576 bytes kept.
		let script =
			"printf abc; /usr/bin/head -c 2097152 /dev/zero; printf abc >&2; /usr/bin/head -c 2097152 /dev/zero >&2"
		let outcome = try await ChildProcess.run(shell, ["-c", script], keepOutput: true, deadline: .seconds(30))
		#expect(outcome.end == .exited(0))
		let kept = Data("abc".utf8) + Data(count: 1_048_576 - 3)
		#expect(outcome.output == kept)
		#expect(outcome.errors == kept)
	}

	@Test(arguments: ["exit 0", #"printf '\n  \n\t\n' >&2"#])
	func `Standard error with no line that is not empty has no last error line`(_ script: String) async throws {
		let outcome = try await ChildProcess.run(shell, ["-c", script], deadline: .seconds(30))
		#expect(outcome.end == .exited(0))
		#expect(outcome.lastErrorLine == nil)
	}
}
