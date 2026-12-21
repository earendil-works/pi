// The upkeep over a stand-in pi-env and a stand-in registration: no test registers a LaunchAgent.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct AgentServiceTests {
	nonisolated private static let appID = "com.earendil.pi-roam.dev"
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
		/// Under `/tmp`, a link: the watch must resolve it.
		let data: URL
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
			data = runtime.folder.appending(path: "env", directoryHint: .isDirectory)
			try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
		}

		func statusJSON(enrolled: Bool, managedBy: String?, service: String) -> Data {
			let manager = managedBy.map { "\"\($0)\"" } ?? "null"
			let folder = data.path(percentEncoded: false)
			return Data(
				#"{"enrolled":\#(enrolled),"dataDir":"\#(folder)","managedBy":\#(manager),"service":\#(service)}"#.utf8)
		}

		func say(enrolled: Bool = true, managedBy: String?, service: String) throws {
			try statusJSON(enrolled: enrolled, managedBy: managedBy, service: service).write(to: status)
		}

		func install(leaving state: String) throws {
			try statusJSON(enrolled: true, managedBy: manager, service: AgentServiceTests.appService(state))
				.write(to: installed)
		}

		var ran: [String] {
			((try? String(contentsOf: runs, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
		}

		@MainActor func service(_ registration: StandInRegistration) -> AgentService {
			AgentService(
				payload: runtime.payload, copies: RuntimeCopies(root: runtime.root), appID: appID,
				registration: registration)
		}
	}

	private static let home = PiRoamCommandTests.home
	private static let install =
		"\(home) install --managed-by app:com.earendil.pi-roam.dev --service-name com.earendil.pi-roam.dev.pi-env-agent"

	@Test func `a check registers the service while the enrollment is the app's and unregisters it after`() async throws
	{
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		try fixture.say(managedBy: Self.manager, service: Self.appService("not_installed"))
		let registration = StandInRegistration(.notFound)
		let service = fixture.service(registration)
		service.check()
		try await until("registered") { registration.calls == ["register"] }
		#expect(fixture.ran == ["\(Self.home) status"], "the app's home as HOME")
		try fixture.say(managedBy: "pi-roam", service: Self.appService("running"))
		service.check()
		try await until("unregistered") { registration.calls == ["register", "unregister"] }
	}

	// Found with Pi Roam Dev beside an older Pi Roam, whose pi-env replaced the app's service by its own.
	@Test func `an older pi-env's service is replaced by the app's and its job loaded again`() async throws {
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		try fixture.say(managedBy: Self.manager, service: Self.olderPiEnvsService)
		try fixture.install(leaving: "not_installed")
		let registration = StandInRegistration(.enabled)
		fixture.service(registration).check()
		try await until("registered again") { registration.calls == ["unregister", "register"] }
		#expect(fixture.ran == ["\(Self.home) status", Self.install, "\(Self.home) status"])
	}

	@Test func `a restore that did not take is not run again at once`() async throws {
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		try fixture.say(managedBy: Self.manager, service: Self.olderPiEnvsService)
		let registration = StandInRegistration(.enabled)
		let service = fixture.service(registration)
		service.check()
		try await until("the install's effect checked") { fixture.ran.count >= 3 }
		service.check()
		try await until("checked once more") { fixture.ran.count >= 4 }
		#expect(fixture.ran == ["\(Self.home) status", Self.install, "\(Self.home) status", "\(Self.home) status"])
		#expect(registration.calls.isEmpty)
	}

	// Found in validation: `pi-env uninstall` removes the data folder whole, and the service stayed registered.
	@Test func `pi-env's uninstall, which removes its data folder, unregisters the service`() async throws {
		let fixture = try Fixture()
		defer { fixture.runtime.done() }
		try fixture.say(managedBy: Self.manager, service: Self.appService("running"))
		try Data("{}".utf8).write(to: fixture.data.appending(path: "agent.json"))
		let registration = StandInRegistration(.enabled)
		// Held, as the app's delegate holds it: its watch goes with it.
		let service = fixture.service(registration)
		service.check()
		try await until("the first check read the status") { registration.reads == 1 }
		try fixture.say(enrolled: false, managedBy: nil, service: "null")
		try FileManager.default.removeItem(at: fixture.data)
		try await until("unregistered") { registration.calls == ["unregister"] }
		withExtendedLifetime(service) {}
	}
}

/// Records what the upkeep did and stands as it left it.
final class StandInRegistration: AgentRegistration {
	private struct State {
		var status: ServiceStatus
		var calls: [String] = []
		var reads = 0
	}

	private let state: Mutex<State>

	init(_ status: ServiceStatus) {
		state = Mutex(State(status: status))
	}

	var calls: [String] { state.withLock { $0.calls } }
	var reads: Int { state.withLock { $0.reads } }

	var status: ServiceStatus {
		state.withLock { state in
			state.reads += 1
			return state.status
		}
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
