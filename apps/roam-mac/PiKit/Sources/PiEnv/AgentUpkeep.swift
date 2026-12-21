// The rule that keeps the app's LaunchAgent for This Mac's pi-env agent registered while the enrollment is the app's.

import Foundation

enum AgentUpkeep: Equatable, Sendable {
	case none
	case register
	/// Only logged: the person turned the service off in System Settings.
	case awaitApproval
	case unregister
	/// Unregister and register again: registered, but launchd has not loaded the job.
	case reload
	/// Run `pi-env install` with the app as manager: pi-env records another service for the app's enrollment.
	case restore

	/// The app runs the service only while the enrollment names it (README, "This Mac's agent").
	static func decide(_ status: PiEnvStatus, appID: String, registration: ServiceStatus) -> Self {
		guard status.enrolled, status.managedBy == manager(of: appID) else {
			switch registration {
			case .enabled, .requiresApproval: return .unregister
			case .notRegistered, .notFound: return .none
			}
		}
		// A pi-env older than the app's service kind (an older Pi Roam's update rule) records its own launchd service
		// here and boots out the app's job, while macOS still says the app's service is enabled.
		guard let service = status.service, service.kind == "app", service.name == label(of: appID) else {
			return .restore
		}
		switch registration {
		case .enabled: return ["running", "stopped"].contains(service.state) ? .none : .reload
		case .requiresApproval: return .awaitApproval
		case .notRegistered, .notFound: return .register
		}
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
	let dataFolder: URL?

	/// `state` is `running`, `stopped`, `not_installed` (launchd has no such job) or `unknown`.
	struct Service: Equatable, Sendable, Decodable {
		let kind: String
		let name: String
		let state: String?
	}

	/// Wire input: nil unless it decodes; a relative `dataDir` names no folder.
	init?(json: Data) {
		guard let wire = try? JSONDecoder().decode(Wire.self, from: json) else { return nil }
		self.init(
			enrolled: wire.enrolled, managedBy: wire.managedBy, service: wire.service,
			dataFolder: wire.dataDir.flatMap {
				$0.hasPrefix("/") ? URL(filePath: $0, directoryHint: .isDirectory) : nil
			})
	}

	init(enrolled: Bool, managedBy: String?, service: Service? = nil, dataFolder: URL? = nil) {
		self.enrolled = enrolled
		self.managedBy = managedBy
		self.service = service
		self.dataFolder = dataFolder
	}

	private struct Wire: Decodable {
		let enrolled: Bool
		let managedBy: String?
		let service: Service?
		let dataDir: String?
	}
}
