// Keeps the app's LaunchAgent for This Mac's pi-env agent as the rule decides, at launch and when agent.json changes.

import Foundation
import OSLog
import ServiceManagement

@MainActor
final class AgentService {
	/// None in a Debug build: it checks nothing.
	private let payload: URL?
	private let copies: RuntimeCopies
	private let appID: String
	private let registration: any AgentRegistration
	private var checking: Task<Void, Never>?
	private var again = false
	private var watch: FileWatch?
	/// A restore that did not take is not run again until a check decides otherwise: the install writes agent.json,
	/// whose watch would loop.
	private var restored = false

	static let statusDeadline = Duration.seconds(30)

	/// The install stops the agent and waits out launchd's throttle (10 s since the job's last start).
	static let installDeadline = Duration.seconds(120)

	init(payload: URL?, copies: RuntimeCopies, appID: String, registration: any AgentRegistration) {
		self.payload = payload
		self.copies = copies
		self.registration = registration
		self.appID = appID
	}

	static func forApp(payload: URL?, copies: RuntimeCopies, bundle: Bundle) -> AgentService? {
		guard let appID = bundle.bundleIdentifier else { return nil }
		return AgentService(
			payload: payload, copies: copies, appID: appID,
			registration: BundleAgent(plistName: "\(AgentUpkeep.label(of: appID)).plist"))
	}

	/// Called once the app stays where it is: from a disk image it would register the image's copy.
	func check() {
		guard checking == nil else {
			again = true
			return
		}
		checking = Task {
			await runCheck()
			checking = nil
			if again {
				again = false
				check()
			}
		}
	}

	private func runCheck() async {
		guard let payload else { return }
		let piEnv: URL
		do {
			piEnv = try await copies.copy(of: payload).piEnv
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("service: the runtime was not copied: \(why, privacy: .public)")
			return
		}
		guard let status = await Self.status(of: piEnv) else { return }
		if watch == nil, let folder = status.dataFolder {
			watch = FileWatch("agent.json", in: folder, queue: .main) { [weak self] in
				MainActor.assumeIsolated { self?.check() }
			}
		}
		let upkeep = await Self.decide(status, appID: appID, registration: registration)
		guard upkeep == .restore else {
			restored = false
			return await Self.keep(registration, upkeep)
		}
		guard !restored else {
			Logger.piEnv.error("service: the restore did not take; not again until pi-env's status changes")
			return
		}
		restored = true
		await Self.restore(appID, with: piEnv)
		// The install may leave the app's job not loaded: the next check reloads it.
		again = true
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
			case .unregister:
				try registration.unregister()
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

	// Not a take-over: the enrollment's manager is the app already. The install keeps the enrollment and removes
	// pi-env's own service.
	@concurrent private static func restore(_ appID: String, with piEnv: URL) async {
		Logger.piEnv.notice("service: pi-env records another service of the app's enrollment: restoring the app's")
		let arguments = [
			"install", "--managed-by", AgentUpkeep.manager(of: appID), "--service-name", AgentUpkeep.label(of: appID),
		]
		do {
			let outcome = try await ChildProcess.run(
				piEnv, arguments, environment: piRoamEnvironment(ProcessInfo.processInfo.environment),
				directory: .homeDirectory, deadline: installDeadline)
			let end = String(describing: outcome.end)
			let line = outcome.lastErrorLine ?? ""
			Logger.piEnv.notice("service: pi-env install ended \(end, privacy: .public): \(line, privacy: .public)")
		} catch {
			let why = String(describing: error)
			Logger.piEnv.error("service: pi-env install did not run: \(why, privacy: .public)")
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
