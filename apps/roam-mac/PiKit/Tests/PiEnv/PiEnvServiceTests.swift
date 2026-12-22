// The app's service for This Mac's pi-env over a stand-in registration: no test registers a LaunchAgent.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite @MainActor struct PiEnvServiceTests {
	/// As the login shell may pass them on (review: they reached the servers while the service was not registered).
	private static let inherited = ["PATH": "/bin", "PI_ROAM_APP_ID": "x", "PI_ROAM_APP_NAME": "X"]
	private static let identity = [
		"PATH": "/bin", "PI_ROAM_APP_ID": "com.earendil.pi-roam.dev", "PI_ROAM_APP_NAME": "Pi Roam Dev",
	]

	nonisolated static let launches: [(ServiceStatus, registering: Bool, calls: [String], identity: Bool)] = [
		(.notFound, true, ["register"], true),
		(.notRegistered, true, ["register"], true),
		(.notRegistered, false, ["register"], false),
		(.enabled, true, [], true),
		// Review: switched off still gives the identity, so This device's row can point to Login Items.
		(.requiresApproval, true, [], true),
	]

	@Test(arguments: launches)
	func `the service is registered at launch, and the servers get the app's identity only while it is`(
		status: ServiceStatus, registering: Bool, calls: [String], identity: Bool
	) async {
		let registration = StandInRegistration(status, registering: registering)
		let service = PiEnvService(
			appID: "com.earendil.pi-roam.dev", appName: "Pi Roam Dev", registration: registration)
		await service.register()
		#expect(registration.calls == calls)
		#expect(service.serverEnvironment(Self.inherited) == (identity ? Self.identity : ["PATH": "/bin"]))
	}
}

/// Records what the service did and stands as it left it.
final class StandInRegistration: PiEnvRegistration {
	private struct State {
		var status: ServiceStatus
		var calls: [String] = []
	}

	private let state: Mutex<State>
	private let registering: Bool

	/// `registering` false: `register()` fails, as macOS's may.
	init(_ status: ServiceStatus, registering: Bool) {
		state = Mutex(State(status: status))
		self.registering = registering
	}

	var calls: [String] { state.withLock { $0.calls } }

	var status: ServiceStatus {
		state.withLock { $0.status }
	}

	func register() throws {
		try state.withLock { state in
			state.calls.append("register")
			guard registering else { throw CocoaError(.fileWriteUnknown) }
			state.status = .enabled
		}
	}
}
