// The rule for the app's LaunchAgent for This Mac's pi-env agent: always registered, repaired where the enrollment is the
// app's.

import Foundation

enum AgentUpkeep: Equatable, Sendable {
	case none
	case register
	/// Only logged: the person turned the service off in System Settings, which the app never overrides.
	case awaitApproval
	/// Unregister and register again: registered, but launchd has not loaded the job.
	case reload
	/// Run `pi-env install` with the app as manager: pi-env records another service for the app's enrollment.
	case restore

	// `status` nil: not read yet. The service stays registered whoever the enrollment names: `pi-env agent
	// --managed-by` exits 0 unless it is the app.
	static func decide(_ status: PiEnvStatus?, appID: String, registration: ServiceStatus) -> Self {
		if registration == .requiresApproval { return .awaitApproval }
		guard let status, status.enrolled, status.managedBy == manager(of: appID) else {
			return registration == .enabled ? .none : .register
		}
		// A pi-env older than the app's service kind (an older Pi Roam's update rule) records its own launchd service
		// here and boots out the app's job, while macOS still says the app's service is enabled.
		guard let service = status.service, service.kind == "app", service.name == label(of: appID) else {
			return .restore
		}
		guard registration == .enabled else { return .register }
		return ["running", "stopped"].contains(service.state) ? .none : .reload
	}

	static func manager(of appID: String) -> String {
		"app:\(appID)"
	}

	/// Also the launch file's name in `Contents/Library/LaunchAgents/`, with `.plist` (scripts/launch-agent.sh).
	static func label(of appID: String) -> String {
		"\(appID).pi-env-agent"
	}
}

/// What the upkeep reads of `pi-env status`.
struct PiEnvStatus: Equatable, Sendable {
	let enrolled: Bool
	let managedBy: String?
	let service: Service?

	/// `state` is `running`, `stopped`, `not_installed` (launchd has no such job) or `unknown`.
	struct Service: Equatable, Sendable, Decodable {
		let kind: String
		let name: String
		let state: String
	}

	/// Wire input: nil unless it decodes.
	init?(json: Data) {
		guard let wire = try? JSONDecoder().decode(Wire.self, from: json) else { return nil }
		self.init(enrolled: wire.enrolled, managedBy: wire.managedBy, service: wire.service)
	}

	init(enrolled: Bool, managedBy: String?, service: Service? = nil) {
		self.enrolled = enrolled
		self.managedBy = managedBy
		self.service = service
	}

	private struct Wire: Decodable {
		let enrolled: Bool
		let managedBy: String?
		let service: Service?
	}
}
