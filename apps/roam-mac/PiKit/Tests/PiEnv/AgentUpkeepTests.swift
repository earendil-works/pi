// The rule of the app's service for This Mac's pi-env agent, and what it reads of `pi-env status`.

import Foundation
import Testing

@testable import PiKit

@Suite struct AgentUpkeepTests {
	private static let appID = "com.earendil.pi-roam.dev"
	private static let label = "com.earendil.pi-roam.dev.pi-env-agent"

	enum Enrollment: CaseIterable {
		case app, notRead, notEnrolled, unmanaged, piRoam, otherApp

		var status: (enrolled: Bool, managedBy: String?)? {
			switch self {
			case .app: (true, "app:com.earendil.pi-roam.dev")
			case .notRead: nil
			case .notEnrolled: (false, "app:com.earendil.pi-roam.dev")
			case .unmanaged: (true, nil)
			case .piRoam: (true, "pi-roam")
			case .otherApp: (true, "app:com.earendil.pi-roam")
			}
		}
	}

	enum Recorded: CaseIterable {
		case appsLoaded, appsNotLoaded, olderPiEnvsOwn, otherApps, none

		var services: [PiEnvStatus.Service?] {
			let label = AgentUpkeepTests.label
			return switch self {
			case .appsLoaded: ["running", "stopped"].map { .init(kind: "app", name: label, state: $0) }
			case .appsNotLoaded: ["not_installed", "unknown"].map { .init(kind: "app", name: label, state: $0) }
			// An older pi-env leaves its own launchd service, by its own name or by the app's label.
			case .olderPiEnvsOwn: ["dev.pi.env", label].map { .init(kind: "launchd", name: $0, state: "running") }
			case .otherApps: [.init(kind: "app", name: "com.earendil.pi-roam.pi-env-agent", state: "running")]
			case .none: [nil]
			}
		}
	}

	@Test(arguments: Enrollment.allCases, [ServiceStatus.notRegistered, .enabled, .requiresApproval, .notFound])
	func `the service is always registered, never over the person's choice, and repaired for the app's enrollment`(
		enrollment: Enrollment, registration: ServiceStatus
	) {
		for recorded in Recorded.allCases {
			let expected: AgentUpkeep =
				switch (enrollment, recorded, registration) {
				case (_, _, .requiresApproval): .awaitApproval
				case (.app, .olderPiEnvsOwn, _), (.app, .otherApps, _), (.app, .none, _): .restore
				case (.app, .appsNotLoaded, .enabled): .reload
				case (_, _, .enabled): .none
				case (_, _, .notRegistered), (_, _, .notFound): .register
				}
			for service in recorded.services {
				let status = enrollment.status.map {
					PiEnvStatus(enrolled: $0.enrolled, managedBy: $0.managedBy, service: service)
				}
				#expect(
					AgentUpkeep.decide(status, appID: Self.appID, registration: registration) == expected,
					"\(recorded): \(String(describing: service))")
			}
		}
	}

	@Test func `pi-env's status is read`() {
		let json =
			#"{"enrolled":true,"dataDir":"/Users/x/Library/Application Support/Pi/env","managedBy":"pi-roam","#
			+ #""service":{"kind":"launchd","name":"dev.pi.env","state":"running"},"version":null}"#
		#expect(
			PiEnvStatus(json: Data(json.utf8))
				== PiEnvStatus(
					enrolled: true, managedBy: "pi-roam",
					service: .init(kind: "launchd", name: "dev.pi.env", state: "running")))
		#expect(
			PiEnvStatus(json: Data(#"{"enrolled":false,"managedBy":null,"service":null}"#.utf8))
				== PiEnvStatus(enrolled: false, managedBy: nil))
	}

	@Test(arguments: [
		"", #"{"managedBy":"pi-roam"}"#, #"{"enrolled":"yes"}"#, #"{"enrolled":true,"service":{"kind":"app"}}"#,
		#"{"enrolled":true,"service":{"kind":"app","name":"com.earendil.pi-roam.dev.pi-env-agent"}}"#,
	])
	func `a status that is not pi-env's is none`(json: String) {
		#expect(PiEnvStatus(json: Data(json.utf8)) == nil)
	}
}
