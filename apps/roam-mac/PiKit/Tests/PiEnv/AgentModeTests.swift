// The agent mode over stand-in pi-envs: the bundled one names the data folder, whose bin/pi-env the mode execs.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct AgentModeTests {
	private struct Fixture {
		let folder: URL
		var bundled: URL { folder.appending(path: "bundled/pi-env") }
		var data: URL { folder.appending(path: "data", directoryHint: .isDirectory) }
		var installed: URL { data.appending(path: "bin/pi-env") }

		init(paths: String? = nil, installed: Bool = true) throws {
			folder = try temporaryDirectory()
			let named = paths ?? #"{"data":"\#(data.path(percentEncoded: false))","state":"/x","tools":"/y"}"#
			try Self.write("#!/bin/sh\n[ \"$*\" = 'paths --json' ] && echo '\(named)'\n", to: bundled)
			if installed { try Self.write("#!/bin/sh\n", to: self.installed) }
		}

		private static func write(_ script: String, to url: URL) throws {
			try FileManager.default.createDirectory(
				at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
			try Data(script.utf8).write(to: url)
			try #require(chmod(url.path(percentEncoded: false), 0o755) == 0)
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func `the mode becomes the installed pi-env's agent, managed by the app`() async throws {
		let fixture = try Fixture()
		defer { fixture.done() }
		#expect(
			await AgentMode.command(bundled: fixture.bundled, appID: "com.earendil.pi-roam.dev")
				== .exec(
					path: fixture.installed.path(percentEncoded: false),
					arguments: ["pi-env", "agent", "--managed-by", "app:com.earendil.pi-roam.dev"]))
	}

	// 0 where launchd's KeepAlive must not restart the job, 1 where it should try again.
	enum Missing: CaseIterable {
		case bundledPiEnv, installedPiEnv, relativeDataFolder, unreadablePaths
	}

	@Test(arguments: Missing.allCases)
	func `without something to run the mode exits`(missing: Missing) async throws {
		let fixture = try Fixture(
			paths: missing == .relativeDataFolder ? #"{"data":"relative"}"# : missing == .unreadablePaths ? "x" : nil,
			installed: missing != .installedPiEnv)
		defer { fixture.done() }
		let command = await AgentMode.command(
			bundled: missing == .bundledPiEnv ? nil : fixture.bundled, appID: "com.earendil.pi-roam.dev")
		#expect(command == .exit([.bundledPiEnv, .installedPiEnv].contains(missing) ? 0 : 1))
	}
}
