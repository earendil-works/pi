// The start's model (LocalPi.swift) with a payload the test makes, whose Node is a stand-in script: it records how it
// is run and acts as `node --version` and as `p4 start` (holding, failing or succeeding as the test says). A running Pi
// is used as it is, nothing copied or run; with none, the copy's Node runs once, then `p4 start` with the copy's p4:
// the default Pi without `--dir`, a chosen data directory with it as given, in the login environment the model is
// given, from the home folder, its standard output (an owner link) never read; the copy's Node, never the payload's; a
// Pi that is only starting is left to `p4 start`; a `p4 start` that cannot be spawned fails as not spawned; a failed
// start keeps p4's last line and the log it names, and Try Again starts anew; a start past its deadline is ended and
// fails; an ask while a start runs is that start; a payload that differs from its manifest starts nothing; a bundle
// without a payload starts nothing; followers are told each change in the order they began.

import CryptoKit
import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct LocalPiTests {
	/// How the stand-in records the copy's Node: its `--version`, and its `p4 start` of the copy's p4 with `arguments`,
	/// from the home folder, in the login environment, its standard output on `/dev/null`.
	private func runs(_ fixture: StandInRuntime, starting arguments: String) throws -> [String] {
		let copy = fixture.root.appending(path: try #require(fixture.copies.first), directoryHint: .isDirectory)
		let node = copy.appending(path: "node/bin/node").path(percentEncoded: false)
		let p4 = copy.appending(path: StandInRuntime.p4).path(percentEncoded: false)
		let home = URL.homeDirectory.path(percentEncoded: false)
		let cwd = home.hasSuffix("/") ? String(home.dropLast()) : home
		return ["\(node) --version", "\(node) \(p4) start\(arguments)|cwd=\(cwd)|mark=login|out=Character Device"]
	}

	/// Waits until `pi` settled: no start under way.
	private func settled(_ pi: LocalPi) async throws {
		try await until("the start settled") { pi.state != .idle && !pi.state.isStarting }
	}

	@Test func aRunningPiIsUsedAsItIsNothingCopiedOrRun() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let held = try HeldSocket(
			status: #"{"kind":"running","pid":4242,"workers":[],"port":8789,"version":"0.0.1","startedAt":1}"#,
			command: nil)
		defer { held.close() }
		let pi = fixture.localPi(.directory(held.directory))
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .attached)
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func withNoPiTheCopysNodeRunsOnceThenP4StartsTheDefaultPiWithoutDir() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.copies.count == 1, "the payload's copy, under its key")
		let expected = try runs(fixture, starting: "")
		#expect(fixture.runs == expected, "the copy's Node, never the payload's")
	}

	@Test func aChosenDataDirectoryIsStartedWithDir() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let chosen = fixture.folder.appending(path: "chosen pi", directoryHint: .isDirectory)
		let pi = fixture.localPi(.directory(chosen))
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		let expected = try runs(fixture, starting: " --dir \(chosen.path(percentEncoded: false))")
		#expect(fixture.runs == expected)
	}

	@Test func aPiThatIsOnlyStartingIsLeftToP4Start() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let held = try HeldSocket(status: #"{"kind":"starting","pid":4242,"workers":[]}"#, command: nil)
		defer { held.close() }
		let pi = fixture.localPi(.directory(held.directory))
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.runs.count == 2, "p4 start ran: it waits for a starting Pi itself")
	}

	@Test func aFailedStartShowsP4sLineAndTheLogItNamesAndTryAgainStartsAnew() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.fail)
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(
			pi.state
				== .failed(
					.p4(
						line: "p4: the server did not start: it exited; see /tmp/p4 test/logs/server.log",
						log: URL(filePath: "/tmp/p4 test/logs/server.log"))))
		try FileManager.default.removeItem(at: fixture.fail)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.copies.count == 1, "the copy reused")
		#expect(fixture.runs.filter { $0.contains(" start|") }.count == 2)
	}

	@Test func aStartPastItsDeadlineIsEndedAndFails() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.hold)
		let pi = fixture.localPi(startDeadline: .milliseconds(300))
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.timedOut))
	}

	@Test func aP4StartThatCannotBeSpawnedFailsAsNotSpawned() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		// A login environment over `ARG_MAX` (the most for arguments and environment together), with a margin:
		// `posix_spawn` of the start fails with E2BIG, while the warm, in the app's own environment, runs.
		let size = Int(sysconf(_SC_ARG_MAX)) + 4096
		let oversized = ["PATH": "/usr/bin:/bin", "PI_TEST_OVERSIZED": String(repeating: "x", count: size)]
		let pi = fixture.localPi(environment: oversized)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.notSpawned))
		#expect(fixture.runs.count == 1, "Node ran once, p4 start never")
	}

	@Test func anAskWhileAStartRunsIsThatStart() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		fixture.touch(fixture.hold)
		let pi = fixture.localPi()
		pi.startAsked()
		pi.startAsked()
		try await until("p4 start runs") { fixture.runs.count == 2 }
		pi.startAsked()
		#expect(pi.state == .starting)
		try FileManager.default.removeItem(at: fixture.hold)
		try await settled(pi)
		#expect(pi.state == .started)
		#expect(fixture.runs.filter { $0.contains(" start|") }.count == 1)
	}

	@Test func aPayloadThatDiffersFromItsManifestStartsNothing() async throws {
		let fixture = try StandInRuntime(differing: true)
		defer { fixture.done() }
		let pi = fixture.localPi()
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .failed(.copy))
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func aBundleWithoutAPayloadStartsNothing() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi(payload: false)
		pi.startAsked()
		try await settled(pi)
		#expect(pi.state == .unavailable)
		#expect(fixture.copies == [])
		#expect(fixture.runs == [])
	}

	@Test func followersAreToldEachChangeInTheOrderTheyBegan() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let pi = fixture.localPi(payload: false)
		var told: [String] = []
		let first = pi.follow { told.append("first \($0)") }
		_ = pi.follow { told.append("second \($0)") }
		pi.startAsked()
		try await settled(pi)
		pi.unfollow(first)
		pi.startAsked()
		try await settled(pi)
		#expect(
			told == [
				"first checking", "second checking", "first unavailable", "second unavailable", "second checking",
				"second unavailable",
			])
	}
}

/// A payload with a stand-in Node, a root for its copies and a data directory with no Pi, in a temporary folder removed
/// by `done`.
struct StandInRuntime {
	let folder: URL
	var payload: URL { folder.appending(path: "payload", directoryHint: .isDirectory) }
	var root: URL { folder.appending(path: "copies", directoryHint: .isDirectory) }
	var data: URL { folder.appending(path: "pi", directoryHint: .isDirectory) }
	/// What the stand-in Node recorded, one line per run.
	var record: URL { folder.appending(path: "record") }
	/// While it exists, the stand-in `p4 start` waits.
	var hold: URL { folder.appending(path: "hold") }
	/// While it exists, the stand-in `p4 start` fails.
	var fail: URL { folder.appending(path: "fail") }

	/// The p4 command's path in a payload.
	static let p4 = "p4/node_modules/@earendil-works/p4/dist/p4.js"

	init(differing: Bool = false) throws {
		folder = URL(filePath: "/tmp", directoryHint: .isDirectory)
			.appending(path: "local-pi-\(UUID().uuidString.prefix(8))", directoryHint: .isDirectory)
		let node = """
			#!/bin/sh
			exec 3>&1
			if [ "$1" = --version ]; then echo "$0 --version" >> '\(record.path)'; echo v26.13.1; exit 0; fi
			line="$0 $*"
			printf '%s|cwd=%s|mark=%s|out=%s\\n' "$line" "$(pwd)" "$PI_TEST_MARK" "$(/usr/bin/stat -f %HT /dev/fd/3)" \\
				>> '\(record.path)'
			while [ -e '\(hold.path)' ]; do /bin/sleep 0.02; done
			if [ -e '\(fail.path)' ]; then
				echo "p4: the server did not start: it exited; see /tmp/p4 test/logs/server.log" >&2
				exit 1
			fi
			echo "p4 on x, port 1. Open http://127.0.0.1:1/_p4/sign-in/owner/#secret"
			"""
		let files = [
			"build.json": #"{ "commit": "abc123", "committedAt": "2026-12-01T15:04:05Z", "node": "v26.13.1" }"#,
			"node/bin/node": node,
			Self.p4: "the command",
		]
		var manifest = ""
		for path in files.keys.sorted() {
			let data = Data(files[path]!.utf8)
			let url = payload.appending(path: path)
			try FileManager.default.createDirectory(
				at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
			try data.write(to: url)
			let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
			manifest += "\(hash) \(differing && path == "build.json" ? data.count + 1 : data.count) \(path)\n"
		}
		try #require(chmod(payload.appending(path: "node/bin/node").path(percentEncoded: false), 0o755) == 0)
		try Data(manifest.utf8).write(to: payload.appending(path: "MANIFEST"))
	}

	/// The start of the Pi `choice` names (this fixture's data directory without one), with `payload`, `p4 start` in
	/// `environment` as the login shell's.
	@MainActor func localPi(
		_ choice: PiChoice = .defaultPi, payload: Bool = true, startDeadline: Duration = LocalPi.defaultStartDeadline,
		environment: [String: String] = ["PATH": "/usr/bin:/bin", "PI_TEST_MARK": "login"]
	) -> LocalPi {
		let data = if case .directory(let directory) = choice { directory } else { self.data }
		return LocalPi(
			choice: choice, dataDirectory: data, payload: payload ? self.payload : nil, root: root,
			startDeadline: startDeadline,
			environment: { environment })
	}

	/// The stand-in Node's runs, one line each.
	var runs: [String] {
		((try? String(contentsOf: record, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
	}

	/// The copies in the root, the lock aside.
	var copies: [String] {
		((try? FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false))) ?? [])
			.filter { $0 != ".lock" }
	}

	func touch(_ file: URL) {
		FileManager.default.createFile(atPath: file.path(percentEncoded: false), contents: nil)
	}

	func done() {
		try? FileManager.default.removeItem(at: folder)
	}
}
