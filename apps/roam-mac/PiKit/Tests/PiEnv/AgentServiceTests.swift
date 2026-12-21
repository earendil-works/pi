// The upkeep over a stand-in pi-env and a stand-in registration: no test registers a LaunchAgent.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct AgentServiceTests {
	nonisolated private static let manager = "app:com.earendil.pi-roam.dev"

	nonisolated private static func appService(_ state: String) -> String {
		#"{"kind":"app","name":"com.earendil.pi-roam.dev.pi-env-agent","state":"\#(state)"}"#
	}

	/// As an older pi-env leaves it.
	nonisolated private static let olderPiEnvsService = #"{"kind":"launchd","name":"dev.pi.env","state":"running"}"#

	/// Its pi-env prints `status.json` and records each run with `$HOME`; its `install` moves `installed.json` over
	/// `status.json`, if there is one.
	private struct Fixture {
		let runtime: StandInRuntime
		var runs: URL { runtime.folder.appending(path: "pi-env-runs") }
		var status: URL { runtime.folder.appending(path: "status.json") }
		var installed: URL { runtime.folder.appending(path: "installed.json") }

		init() throws {
			runtime = try StandInRuntime { folder in
				let status = folder.appending(path: "status.json").path
				let installed = folder.appending(path: "installed.json").path
				return """
					#!/bin/sh
					echo "$HOME $*" >> '\(folder.appending(path: "pi-env-runs").path)'
					if [ "$1" = install ]; then [ ! -e '\(installed)' ] || /bin/mv '\(installed)' '\(status)'; exit 0; fi
					exec /bin/cat '\(status)'
					"""
			}
		}

		static func statusJSON(managedBy: String, service: String) -> Data {
			Data(#"{"enrolled":true,"managedBy":"\#(managedBy)","service":\#(service)}"#.utf8)
		}

		func say(managedBy: String, service: String) throws {
			try Self.statusJSON(managedBy: managedBy, service: service).write(to: status)
		}

		var ran: [String] {
			((try? String(contentsOf: runs, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
		}

		@MainActor func service(_ registration: StandInRegistration) -> AgentService {
			AgentService(
				payload: runtime.payload, copies: RuntimeCopies(root: runtime.root), appID: "com.earendil.pi-roam.dev",
				appName: "Pi Roam Dev", registration: registration)
		}
	}

	/// pi-env's runs, with the app's home as `HOME`.
	private static func runs(_ arguments: [String]) -> [String] {
		arguments.map { "\(PiRoamCommandTests.home) \($0)" }
	}

	nonisolated private static let install =
		"install --managed-by app:com.earendil.pi-roam.dev --service-name com.earendil.pi-roam.dev.pi-env-agent"

	nonisolated static let launches: [(ServiceStatus, calls: [String], identity: Bool)] = [
		(.notFound, ["register"], true), (.notRegistered, ["register"], true), (.enabled, [], true),
		(.requiresApproval, [], false),
	]

	@Test(arguments: launches)
	func `the servers get the app's identity only while its service is registered`(
		registration: ServiceStatus, calls: [String], identity: Bool
	) async throws {
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		let registered = StandInRegistration(registration)
		let service = fixture.service(registered)
		await service.register()
		#expect(registered.calls == calls)
		#expect(
			service.serverEnvironment
				== (identity ? ["PI_ROAM_APP_ID": "com.earendil.pi-roam.dev", "PI_ROAM_APP_NAME": "Pi Roam Dev"] : [:]))
	}

	// Found with Pi Roam Dev beside an older Pi Roam, whose pi-env replaced the app's service by its own. No
	// `--take-over`: pi-env refuses should someone else have taken the enrollment over since the status.
	@Test(
		arguments: [
			("not_installed", ["unregister", "register"], ["status", install, "status"]),
			// An install that did not take is run once per launch.
			(nil, [], ["status", install, "status"]),
		] as [(String?, [String], [String])])
	func `an older pi-env's service is restored and its job loaded again, once per launch`(
		installLeaves state: String?, calls: [String], ran: [String]
	) async throws {
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		try fixture.say(managedBy: Self.manager, service: Self.olderPiEnvsService)
		if let state {
			try Fixture.statusJSON(managedBy: Self.manager, service: Self.appService(state)).write(
				to: fixture.installed)
		}
		let registration = StandInRegistration(.enabled)
		await fixture.service(registration).repair()
		#expect(registration.calls == calls)
		#expect(fixture.ran == Self.runs(ran))
	}
}

/// Records what the upkeep did and stands as it left it.
final class StandInRegistration: AgentRegistration {
	private struct State {
		var status: ServiceStatus
		var calls: [String] = []
	}

	private let state: Mutex<State>

	init(_ status: ServiceStatus) {
		state = Mutex(State(status: status))
	}

	var calls: [String] { state.withLock { $0.calls } }

	var status: ServiceStatus {
		state.withLock { $0.status }
	}

	func register() throws {
		state.withLock { state in
			state.calls.append("register")
			state.status = .enabled
		}
	}

	func unregister() throws {
		state.withLock { state in
			state.calls.append("unregister")
			state.status = .notRegistered
		}
	}
}
