// Keeps the app's LaunchAgent for This Mac's pi-env agent as the rule decides, at launch.

import Foundation
import OSLog
import ServiceManagement

@MainActor
final class AgentService {
	/// None in a Debug build, which has no launch file: it does nothing.
	private let payload: URL?
	private let copies: RuntimeCopies
	private let appID: String
	private let appName: String
	private let registration: any AgentRegistration
	private var enabled = false

	static let statusDeadline = Duration.seconds(30)

	/// The install stops the agent and waits out launchd's throttle (10 s since the job's last start).
	static let installDeadline = Duration.seconds(120)

	init(payload: URL?, copies: RuntimeCopies, appID: String, appName: String, registration: any AgentRegistration) {
		self.payload = payload
		self.copies = copies
		self.appID = appID
		self.appName = appName
		self.registration = registration
	}

	static func forApp(payload: URL?, copies: RuntimeCopies, bundle: Bundle) -> AgentService? {
		guard let appID = bundle.bundleIdentifier else { return nil }
		return AgentService(
			payload: payload, copies: copies, appID: appID, appName: AppName.display(in: bundle),
			registration: BundleAgent(plistName: "\(AgentUpkeep.label(of: appID)).plist"))
	}

	/// For the servers the app starts: they enroll This Mac for the app only while its service is registered, as
	/// `register()` last found it.
	var serverEnvironment: [String: String] {
		enabled ? ["PI_ROAM_APP_ID": appID, "PI_ROAM_APP_NAME": appName] : [:]
	}

	/// At launch, before the Pis start; once the app stays where it is: from a disk image it would register the
	/// image's copy.
	func register() async {
		guard payload != nil else { return }
		enabled = await Self.register(registration, appID: appID)
	}

	/// After `register()`, in the background: a restore runs `pi-env install` (up to `installDeadline`).
	func repair() async {
		guard let payload else { return }
		let piEnv: URL
		do {
			piEnv = try await copies.copy(of: payload).piEnv
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("service: the runtime was not copied: \(why, privacy: .public)")
			return
		}
		guard let first = await decide(piEnv) else { return }
		var upkeep = first
		if first == .restore {
			await Self.restore(appID, with: piEnv)
			guard let after = await decide(piEnv) else { return }
			// Once per launch: the next launch tries again.
			guard after != .restore else {
				return Logger.piEnv.error("service: the restore did not take")
			}
			upkeep = after
		}
		await Self.keep(registration, upkeep)
	}

	private func decide(_ piEnv: URL) async -> AgentUpkeep? {
		guard let status = await Self.status(of: piEnv) else { return nil }
		return await Self.decide(status, appID: appID, registration: registration)
	}

	/// `@concurrent`: SMAppService's calls wait for launchd.
	@concurrent private static func register(_ registration: any AgentRegistration, appID: String) async -> Bool {
		await keep(registration, AgentUpkeep.decide(nil, appID: appID, registration: registration.status))
		return registration.status == .enabled
	}

	/// With the app's home as `HOME`, as for pi-roam (`piRoamEnvironment`).
	@concurrent private static func status(of piEnv: URL) async -> PiEnvStatus? {
		let outcome: ChildOutcome
		do {
			outcome = try await ChildProcess.run(
				piEnv, ["status"], environment: piRoamEnvironment(ProcessInfo.processInfo.environment),
				directory: .homeDirectory, keepOutput: true, deadline: statusDeadline)
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("service: pi-env status did not run: \(why, privacy: .public)")
			return nil
		}
		guard outcome.end == .exited(0), let status = PiEnvStatus(json: outcome.output) else {
			let end = String(describing: outcome.end)
			let line = outcome.lastErrorLine ?? ""
			Logger.piEnv.error(
				"service: pi-env status ended \(end, privacy: .public) unread: \(line, privacy: .public)")
			return nil
		}
		return status
	}

	/// `@concurrent`: SMAppService's status asks launchd.
	@concurrent private static func decide(
		_ status: PiEnvStatus, appID: String, registration: any AgentRegistration
	) async -> AgentUpkeep {
		AgentUpkeep.decide(status, appID: appID, registration: registration.status)
	}

	// Not a take-over (no `--take-over`): pi-env refuses under its lock should someone else have taken the enrollment
	// over since the status. The install keeps the enrollment and removes pi-env's own service.
	@concurrent private static func restore(_ appID: String, with piEnv: URL) async {
		Logger.piEnv.notice("service: pi-env records another service of the app's enrollment: restoring the app's")
		let arguments = [
			"install", "--managed-by", AgentUpkeep.manager(of: appID), "--service-name", AgentUpkeep.label(of: appID),
		]
		do {
			let outcome = try await ChildProcess.run(
				piEnv, arguments, environment: piRoamEnvironment(ProcessInfo.processInfo.environment),
				directory: .homeDirectory, deadline: installDeadline)
			let line = outcome.lastErrorLine ?? ""
			if outcome.end == .exited(0) {
				Logger.piEnv.notice("service: restored")
			} else {
				let end = String(describing: outcome.end)
				Logger.piEnv.error(
					"service: pi-env refused the restore (\(end, privacy: .public)): \(line, privacy: .public)")
			}
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("service: pi-env install did not run: \(why, privacy: .public)")
		}
	}

	/// `@concurrent`: SMAppService's calls wait for launchd.
	@concurrent private static func keep(_ registration: any AgentRegistration, _ upkeep: AgentUpkeep) async {
		do {
			switch upkeep {
			case .none, .restore:
				return
			case .awaitApproval:
				Logger.piEnv.notice("service: registered, waiting for the person's approval in System Settings")
				return
			case .register:
				try registration.register()
			case .reload:
				Logger.piEnv.notice("service: registered, but launchd has not loaded its job: registering it again")
				try registration.unregister()
				try registration.register()
			}
			Logger.piEnv.info("service: \(String(describing: upkeep), privacy: .public) done")
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error(
				"service: \(String(describing: upkeep), privacy: .public) failed: \(why, privacy: .public)")
		}
	}
}

/// The tests give their own: no test registers a LaunchAgent.
protocol AgentRegistration: Sendable {
	var status: ServiceStatus { get }
	func register() throws
	func unregister() throws
}

struct BundleAgent: AgentRegistration {
	let plistName: String

	var status: ServiceStatus { ServiceStatus(SMAppService.agent(plistName: plistName).status) }

	func register() throws {
		try SMAppService.agent(plistName: plistName).register()
	}

	func unregister() throws {
		try SMAppService.agent(plistName: plistName).unregister()
	}
}
