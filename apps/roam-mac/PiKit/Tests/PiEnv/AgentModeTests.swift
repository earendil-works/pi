// The agent mode over stand-in pi-envs: the bundled one names the data folder, whose bin/pi-env is the installed agent.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct AgentModeTests {
	private static let appID = "com.earendil.pi-roam.dev"

	/// The installed agent is a shell script; its `record` is the fixture's.
	private struct Fixture {
		let folder: URL
		var bundled: URL { folder.appending(path: "bundled/pi-env") }
		var data: URL { folder.appending(path: "data", directoryHint: .isDirectory) }
		var record: URL { folder.appending(path: "record") }

		init(installed: String?, paths: String? = nil) throws {
			folder = try temporaryDirectory()
			let named = paths ?? #"{"data":"\#(data.path(percentEncoded: false))","state":"/x","tools":"/y"}"#
			try Self.write("#!/bin/sh\n[ \"$*\" = 'paths --json' ] && echo '\(named)'\n", to: bundled)
			let record = "record=\"$(dirname \"$0\")/../../record\"\n"
			if let installed {
				try Self.write("#!/bin/sh\n\(record)\(installed)\n", to: data.appending(path: "bin/pi-env"))
			}
		}

		private static func write(_ script: String, to url: URL) throws {
			try FileManager.default.createDirectory(
				at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data(script.utf8).write(to: url)
			try #require(chmod(url.path(percentEncoded: false), 0o755) == 0)
		}

		var recorded: String { (try? String(contentsOf: record, encoding: .utf8)) ?? "" }

		func run() async -> Int32 {
			await AgentMode.run(bundled: bundled, appID: AgentModeTests.appID)
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	// 0 must stay 0: launchd's KeepAlive restarts the job only after a failed exit.
	@Test(arguments: [("exit 0", 0), ("exit 3", 3), ("kill -TERM $$", 128 + SIGTERM)] as [(String, Int32)])
	func `the installed agent runs as the app's and the mode exits with its status`(
		ending: String, status: Int32
	) async throws {
		let fixture = try Fixture(installed: "echo \"$*\" > \"$record\"; \(ending)")
		defer { fixture.done() }
		#expect(await fixture.run() == status)
		#expect(fixture.recorded == "agent --managed-by app:com.earendil.pi-roam.dev\n")
	}

	@Test func `a SIGHUP sent to the mode goes on to the agent`() async throws {
		let fixture = try Fixture(
			installed: """
				trap 'echo hup > "$record"; exit 7' HUP
				echo ready > "$record"
				while :; do /bin/sleep 0.05; done
				""")
		defer { fixture.done() }
		async let status = fixture.run()
		try await until("the agent runs") { fixture.recorded == "ready\n" }
		kill(getpid(), SIGHUP)
		#expect(await status == 7)
		#expect(fixture.recorded == "hup\n")
	}

	@Test func `with nothing to run the mode exits 0`() async throws {
		let fixture = try Fixture(installed: nil)
		defer { fixture.done() }
		#expect(await AgentMode.run(bundled: nil, appID: Self.appID) == 0, "no bundled pi-env (Debug)")
		#expect(await fixture.run() == 0, "no installed pi-env")
	}

	// 1, so launchd tries again.
	@Test(arguments: [#"{"data":"relative"}"#, "not json"])
	func `a data folder the bundled pi-env does not name exits 1`(paths: String) async throws {
		let fixture = try Fixture(installed: "exit 0", paths: paths)
		defer { fixture.done() }
		#expect(await fixture.run() == 1)
	}
}
