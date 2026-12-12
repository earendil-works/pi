// scripts/channel.sh: how a commit stands to an update channel, against a stand-in of dl's channel JSON (StandInDl)
// and of GitHub's command-line tool (its commit and compare answers). Newer when the channel is empty or the commit is
// ahead of its commit with a higher version; published when this run (in any attempt) published, whichever commit;
// older when another run published the commit, it is behind, on another line of history, ahead in the same minute, or
// a later run published the channel's commit. Each answer names the channel's version. It fails closed on a channel dl
// does not know, a committer time not in UTC, or a comparison it cannot read.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct ChannelTests {
	/// The commit asked about, and another.
	static let sha = String(repeating: "a", count: 40)
	static let other = String(repeating: "c", count: 40)

	/// What dl and GitHub give the script for `sha` in run 200, and what it must say.
	struct Given: Sendable, CustomTestStringConvertible {
		let testDescription: String
		/// The channel's JSON, and the status dl answers it with.
		let channel: String
		var status = 200
		/// The commit's committer time, as GitHub gives it.
		var committed = "2026-12-10T03:14:59Z"
		/// GitHub's comparison of the channel's commit with `sha`; empty: the comparison fails.
		var compare = "ahead"
		/// The start of what it prints (exit 0), or what its failure says (exit 1).
		let says: String
	}

	/// The channel's JSON: commit `sha` at `version`, published by run `run`.
	static func at(_ sha: String, _ version: String, run: Int) -> String {
		#"{"sha": "\#(sha)", "version": "\#(version)", "run": \#(run)}"#
	}

	static let answers = [
		Given(
			testDescription: "an empty channel", channel: #"{"error": "pi-mac-dev has no nightly build yet"}"#,
			status: 404, says: "newer none: "),
		Given(
			testDescription: "ahead with a higher version", channel: at(other, "202612100213", run: 100),
			says: "newer 202612100213: \(sha) (202612100314) is ahead"),
		Given(
			testDescription: "this run published it", channel: at(sha, "202612100314", run: 200),
			says: "published 202612100314: this run"),
		// A re-run of all jobs picks the newest green commit again, which may be newer than the one it published.
		Given(
			testDescription: "this run published another", channel: at(other, "202612100213", run: 200),
			says: "published 202612100213: this run published \(other)"),
		Given(
			testDescription: "another run published it", channel: at(sha, "202612100314", run: 150),
			says: "older 202612100314: run 150 published \(sha)"),
		Given(
			testDescription: "a later run overtook it", channel: at(other, "202612100213", run: 300),
			says: "older 202612100213: a later run, 300, published"),
		Given(
			testDescription: "behind", channel: at(other, "202612100314", run: 100), compare: "behind",
			says: "older 202612100314: \(sha) is behind"),
		Given(
			testDescription: "diverged", channel: at(other, "202612100314", run: 100), compare: "diverged",
			says: "older 202612100314: \(sha) is diverged"),
		Given(
			testDescription: "ahead in the same minute", channel: at(other, "202612100314", run: 100),
			says: "older 202612100314: \(sha) is ahead"),
	]

	@Test(arguments: answers)
	func `it says how the commit stands, naming the channel's version`(_ given: Given) async throws {
		let outcome = try await channel(given)
		#expect(outcome.end == .exited(0), "\(outcome.lastErrorLine ?? "")")
		let said = String(decoding: outcome.output, as: UTF8.self)
		#expect(said.hasPrefix(given.says), "said: \(said)")
	}

	static let failures = [
		Given(
			testDescription: "a channel dl does not know", channel: #"{"error": "Not found"}"#, status: 404,
			says: "is no channel of dl's"),
		Given(
			testDescription: "a committer time with an offset", channel: at(other, "202612100213", run: 100),
			committed: "2026-12-10T03:14:59+01:00", says: "not in UTC"),
		Given(
			testDescription: "no committer time", channel: at(other, "202612100213", run: 100), committed: "",
			says: "not in UTC"),
		Given(
			testDescription: "a comparison it does not know", channel: at(other, "202612100213", run: 100),
			compare: "identical", says: "as identical"),
		Given(
			testDescription: "a failed comparison", channel: at(other, "202612100213", run: 100), compare: "",
			says: "cannot compare"),
	]

	@Test(arguments: failures)
	func `what it cannot read fails, saying why`(_ given: Given) async throws {
		let outcome = try await channel(given)
		#expect(outcome.end == .exited(1))
		let said = String(decoding: outcome.errors, as: UTF8.self)
		#expect(said.contains(given.says), "said: \(said)")
	}

	/// Runs channel.sh for `sha` in run 200 on the stand-in's channel `pi-mac-dev/nightly`, answered as `given` says,
	/// with a `gh` that answers the commit's committer time and the comparison as `given` says.
	private func channel(_ given: Given) async throws -> ChildOutcome {
		let dl = try StandInDl()
		defer { await dl.stop() }
		dl.answer("/pi-mac-dev/nightly", status: given.status, body: given.channel)
		let bin = FileManager.default.temporaryDirectory.appending(
			path: "channel-test-\(UUID())", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: bin) }
		let gh = bin.appending(path: "gh")
		try Data(
			"""
			#!/bin/bash
			case "$2" in
				*/commits/*) echo "$STUB_COMMITTED" ;;
				*/compare/*) [ -n "$STUB_COMPARE" ] || exit 1; echo "$STUB_COMPARE" ;;
			esac

			""".utf8
		).write(to: gh)
		try #require(chmod(gh.path(percentEncoded: false), 0o755) == 0)
		return try await ChildProcess.run(
			Checkout.appFolder.appending(path: "scripts/channel.sh"), ["\(dl.origin)/pi-mac-dev/nightly", Self.sha],
			environment: [
				"PATH": "\(bin.path(percentEncoded: false)):/usr/bin:/bin", "GH_TOKEN": "token",
				"GITHUB_REPOSITORY": "earendil-works/pi", "GITHUB_RUN_ID": "200", "STUB_COMMITTED": given.committed,
				"STUB_COMPARE": given.compare,
			],
			keepOutput: true, deadline: .seconds(30))
	}
}
