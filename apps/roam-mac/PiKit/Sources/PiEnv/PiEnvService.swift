// Registers the app's LaunchAgent for This Mac's pi-env at launch, and gives the servers the app starts its identity.

import Foundation
import OSLog
import ServiceManagement

@MainActor
final class PiEnvService {
	private let appID: String
	private let appName: String
	private let registration: any PiEnvRegistration
	private var registered = false

	init(appID: String, appName: String, registration: any PiEnvRegistration) {
		self.appID = appID
		self.appName = appName
		self.registration = registration
	}

	/// None in a Debug build, which has no payload and no launch file.
	static func forApp(payload: URL?, bundle: Bundle) -> PiEnvService? {
		guard payload != nil, let appID = bundle.bundleIdentifier else { return nil }
		return PiEnvService(
			appID: appID, appName: AppName.display(in: bundle),
			registration: BundleLaunchAgent(plistName: "\(label(of: appID)).plist"))
	}

	// At launch, before the Pis start; once the app stays where it is: from a disk image it would register the image's
	// copy. Registered whoever the enrollment names: the launcher runs pi-env only for the app's enrollment.
	func register() async {
		registered = await Self.register(registration)
	}

	/// The servers enroll This Mac for the app only while its service is registered; values inherited from the login
	/// shell never pass.
	func serverEnvironment(_ environment: [String: String]) -> [String: String] {
		var environment = environment
		environment["PI_ROAM_APP_ID"] = registered ? appID : nil
		environment["PI_ROAM_APP_NAME"] = registered ? appName : nil
		return environment
	}

	nonisolated static func manager(of appID: String) -> String {
		"app:\(appID)"
	}

	/// Also the launch file's name in `Contents/Library/LaunchAgents/`, with `.plist` (scripts/launch-agent.sh).
	nonisolated static func label(of appID: String) -> String {
		"\(appID).pi-env-agent"
	}

	// Switched off by the person (`requiresApproval`) still counts as registered: the servers keep the app's identity,
	// so This device's row can point to Login Items. The app never registers over that choice.
	@concurrent private static func register(_ registration: any PiEnvRegistration) async -> Bool {
		switch registration.status {
		case .enabled:
			break
		case .requiresApproval:
			Logger.piEnv.notice("service: switched off in System Settings › Login Items")
		case .notRegistered, .notFound:
			do {
				try registration.register()
				Logger.piEnv.info("service: registered")
			} catch {
				let why = String(describing: error)
				Logger.piEnv.error("service: not registered: \(why, privacy: .public)")
			}
		}
		return [.enabled, .requiresApproval].contains(registration.status)
	}
}

/// The tests give their own: no test registers a LaunchAgent.
protocol PiEnvRegistration: Sendable {
	var status: ServiceStatus { get }
	func register() throws
}

struct BundleLaunchAgent: PiEnvRegistration {
	let plistName: String

	var status: ServiceStatus { ServiceStatus(SMAppService.agent(plistName: plistName).status) }

	func register() throws {
		try SMAppService.agent(plistName: plistName).register()
	}
}
