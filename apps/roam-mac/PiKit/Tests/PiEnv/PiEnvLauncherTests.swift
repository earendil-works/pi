// The launcher over a stand-in bundled pi-env whose `status` the test gives.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct PiEnvLauncherTests {
	enum Status: CaseIterable {
		case apps, otherApps, piRoams, unmanaged, notEnrolled, unreadable, noBundledPiEnv

		var json: String {
			switch self {
			case .apps: #"{"enrolled":true,"managedBy":"app:com.earendil.pi-roam.dev","dataDir":"/data"}"#
			case .otherApps: #"{"enrolled":true,"managedBy":"app:com.earendil.pi-roam","dataDir":"/data"}"#
			case .piRoams: #"{"enrolled":true,"managedBy":"pi-roam","dataDir":"/data"}"#
			case .unmanaged: #"{"enrolled":true,"managedBy":null,"dataDir":"/data"}"#
			case .notEnrolled: #"{"enrolled":false,"managedBy":"app:com.earendil.pi-roam.dev","dataDir":"/data"}"#
			case .unreadable, .noBundledPiEnv: "x"
			}
		}

		/// Only the app's enrollment runs: an older installed pi-env (another manager's or none) exits 2 on
		/// `--managed-by`, which launchd would restart forever (review). 1 where launchd should try again.
		var command: PiEnvLauncher.Command {
			switch self {
			case .apps:
				.exec(
					path: "/data/bin/pi-env",
					arguments: ["pi-env", "agent", "--managed-by", "app:com.earendil.pi-roam.dev"])
			case .otherApps, .piRoams, .unmanaged, .notEnrolled, .noBundledPiEnv: .exit(0)
			case .unreadable: .exit(1)
			}
		}
	}

	@Test(arguments: Status.allCases)
	func `the launcher execs the installed pi-env only for the app's enrollment`(status: Status) async throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let bundled = folder.appending(path: "pi-env")
		try Data("#!/bin/sh\n[ \"$*\" = status ] && echo '\(status.json)'\n".utf8).write(to: bundled)
		try #require(chmod(bundled.path(percentEncoded: false), 0o755) == 0)
		let command = await PiEnvLauncher.command(
			bundled: status == .noBundledPiEnv ? nil : bundled, appID: "com.earendil.pi-roam.dev")
		#expect(command == status.command)
	}
}
