// The model that gets one Pi of this Mac running: it runs the effects of the start's table (LocalPiState.swift) and
// tells their results as its events. One per Pi of This Mac, the app's starts (LocalPis.swift) making each when first
// needed: the windows showing the Pi share it, their covers showing its state while they wait for the Pi
// (WindowCover.swift); the directory of Pis refreshes once it started (PiDirectory.swift).
//
// The effects:
// - `ask`: the Pi's command channel (CommandChannel.swift): only a running Pi is used as it is;
// - `compare`: whether the running Pi is one the app started from an older build than the bundle's: its process runs
//   from a copy of the runtime, whose build says when it was made (RuntimeCopies.swift);
// - `copy`: the copy of the bundle's payload in the runtime root, made once per run and shared with the pi-roam that
//   lists this Mac's Pis (RuntimeCopies.swift: a start runs the copy of the app's own payload; `Current`, backups and
//   pruning are the updater's, ERNDL-1385), and meanwhile the login shell's environment (LoginEnvironment.swift: about
//   a second, measured);
// - `warm`: the copy's `node --version`;
// - `start`: the copy's `pi-roam [--pi <name>] start`, bounded, in that environment with the app's home folder as
//   `HOME`, from there (PiRoamCommand.swift's `piRoamEnvironment`). Its output carries an owner link: never read. A
//   failure shows Pi Roam's last line and the log it names: the app hardcodes no path of the Pi's files;
// - `restart`: the copy's `pi-roam restart`, run as the start is: it stops the Pi that runs and starts the copy's;
// - `stop`: the copy's `pi-roam [--pi <name>] stop`, bounded, in the app's own environment, when the person switches
//   the Pi off or answers Stop when asked whether to keep the Pis running (LocalPis.swift); `stop()` returns once
//   it ended, for the quit that waits for it.
// Each step's failure of the app's own is logged with its details; the cover says it in its words.

import Darwin
import Foundation
import OSLog

/// The app's start of one Pi of this Mac.
@MainActor
@Observable
final class LocalPi {
	/// The Pi's name, as Pi Roam names it (`default` for the default Pi).
	@ObservationIgnored let name: String
	/// The start's table.
	private(set) var machine: LocalPiMachine

	/// Where the start is.
	var state: LocalPiState { machine.state }

	/// The Pi's command channel; the default Pi's is the one the Radius source asks too (the same Pi by construction).
	@ObservationIgnored let channel: CommandChannel
	/// The runtime's copies, which the pi-roam that lists this Mac's Pis shares.
	@ObservationIgnored private let copies: RuntimeCopies
	@ObservationIgnored private let environment: @Sendable () async -> [String: String]
	/// How long `pi-roam start` may take.
	@ObservationIgnored private let startDeadline: Duration
	/// The stop under way, if any: `stop()` waits for it.
	@ObservationIgnored private var stopping: Task<Void, Never>?
	/// Who follows the state, in the order they began.
	@ObservationIgnored private var followers: [(id: UUID, handler: @MainActor (LocalPiState) -> Void)] = []

	/// How long the copy's first `node --version` may take: 1.6 s on a new copy, 0.03 s after.
	static let warmDeadline = Duration.seconds(30)

	/// How long `pi-roam start` may take by default: Pi Roam gives its server 30 s itself.
	static let defaultStartDeadline = Duration.seconds(60)

	/// How long `pi-roam stop` may take: Pi Roam gives the server 10 s, kills what is left and waits for it again.
	static let stopDeadline = Duration.seconds(30)

	/// The start of the Pi `name` (the default Pi's unless given), its data directory `dataDirectory`.
	///
	/// From the bundle's payload `payload` (nil: none), its copies `copies`; `pi-roam start` runs in what `environment`
	/// gives, at most `startDeadline`.
	init(
		name: String = Pi.defaultName, dataDirectory: URL, payload: URL?, copies: RuntimeCopies,
		startDeadline: Duration = LocalPi.defaultStartDeadline,
		environment: @escaping @Sendable () async -> [String: String] = { await LoginEnvironment.read() }
	) {
		self.name = name
		channel = CommandChannel(dataDirectory: piDataDirectory(dataDirectory))
		self.copies = copies
		self.startDeadline = startDeadline
		self.environment = environment
		machine = LocalPiMachine(payload: payload)
	}

	/// Whether the app can start the Pi: it carries a runtime (a Debug build does not).
	var canStart: Bool { machine.payload != nil }

	/// A start, unless a start or a stop runs: at the app's launch, and at the person's pick of the Pi in a menu, its
	/// switch, Start Pi or Try Again.
	func startAsked() {
		apply(.startAsked)
	}

	/// The app launched with the Pi left switched off: it is not started, and its cover offers Start Pi.
	func leftOff() {
		apply(.leftOff)
	}

	/// The directory of Pis listed the Pi, `running` or stopped: a running one is compared with the app's build.
	func seen(running: Bool) {
		apply(.seen(running: running))
	}

	/// A restart of the outdated Pi from the app's own build: the person's Restart Now.
	func restartAsked() {
		apply(.restartAsked)
	}

	/// A stop, unless a start or a stop runs: the person's switch.
	func stopAsked() {
		apply(.stopAsked)
	}

	/// A stop: the person's Stop answer; returns once it ended, or the one under way before it.
	///
	/// A start or restart under way ends first: the app quits after this, and would leave the Pi it starts running.
	func stop() async {
		while state.isStarting { await changed() }
		apply(.stopAsked)
		await stopping?.value
	}

	/// Returns at the next change of state.
	private func changed() async {
		await withCheckedContinuation { continuation in
			var follower: UUID?
			follower = follow { [weak self] _ in
				if let follower { self?.unfollow(follower) }
				continuation.resume()
			}
		}
	}

	/// Calls `handler` at each change of state, on the main actor as it happens, after the followers before it, until
	/// `unfollow` with the answer.
	func follow(_ handler: @escaping @MainActor (LocalPiState) -> Void) -> UUID {
		let id = UUID()
		followers.append((id, handler))
		return id
	}

	func unfollow(_ id: UUID) {
		followers.removeAll { $0.id == id }
	}

	/// Moves the table with `event` and runs what it asks for.
	private func apply(_ event: LocalPiMachine.Event) {
		let before = state
		var next = machine
		let effects = next.take(event)
		machine = next
		if state != before {
			// The state first: AppTests' LaunchTests reads each by its line's start.
			Logger.localPi.info(
				"local Pi: \(self.state.description, privacy: .public) (\(self.name, privacy: .public))")
			for follower in followers { follower.handler(state) }
		}
		for effect in effects { run(effect) }
	}

	private func run(_ effect: LocalPiMachine.Effect) {
		switch effect {
		case .ask:
			let channel = channel
			Task {
				// Only a running Pi is used as it is. Anything else is `pi-roam start`'s: it waits for a Pi that is
				// starting (its server, or its supervisor between two starts) and names one that does not answer, or a
				// directory that is not the owner's.
				apply(.asked(answered: (try? await channel.origin()) != nil))
			}
		case .compare(let payload):
			let (channel, copies) = (channel, copies)
			Task {
				guard let pid = try? await channel.serverPid() else { return }
				apply(.compared(older: await copies.runsOlder(pid, than: payload)))
			}
		case .copy(let payload):
			let environment = environment
			Task {
				async let read = environment()
				do {
					let copy = try await copies.copy(of: payload)
					apply(.copied(copy, environment: await read))
				} catch {
					Logger.localPi.error(
						"local Pi: the runtime was not copied: \(String(describing: error), privacy: .public)")
					apply(.failed(.copy))
				}
			}
		case .warm(let copy):
			Task {
				let ended = (try? await ChildProcess.run(copy.node, ["--version"], deadline: Self.warmDeadline))?.end
				if ended == .exited(0) { return apply(.warmed) }
				Logger.localPi.error(
					"local Pi: Node did not run: \(ended.map { "\($0)" } ?? "no start", privacy: .public)")
				apply(.failed(.node))
			}
		case .start(let copy, let environment):
			Task { apply(await started(copy, by: "start", [], environment, deadline: startDeadline)) }
		case .restart(let copy, let environment):
			Task { apply(await restarted(copy, environment)) }
		case .stop(let payload):
			stopping = Task {
				await runStop(payload)
				stopping = nil
				apply(.stopEnded)
			}
		}
	}

	/// Runs the copy's `pi-roam restart` in `environment` unless there is no older build's Pi left to replace.
	///
	/// The person may have answered long after the question. The server is named to `pi-roam restart`, which replaces no
	/// other that took its place since; one that does not answer may be anyone's and is left as it is.
	private func restarted(_ copy: RuntimeCopy, _ environment: [String: String]) async -> LocalPiMachine.Event {
		let pid: pid_t
		do {
			pid = try await channel.serverPid()
			guard let payload = machine.payload, await copies.runsOlder(pid, than: payload) else { return .startEnded }
		} catch CommandChannelError.noPi {
			return .gone
		} catch {
			Logger.localPi.error(
				"local Pi: not restarted, it does not say who it is: \(String(describing: error), privacy: .public)")
			return .failed(.notAnswering)
		}
		// The stop's time on top of the start's.
		return await started(
			copy, by: "restart", ["--replacing", "\(pid)"], environment, deadline: Self.stopDeadline + startDeadline)
	}

	/// Runs the copy's `pi-roam <command>` (`start` or `restart`) with `flags` in `environment`, at most `deadline`:
	/// `startEnded`, or `failed`.
	private func started(
		_ copy: RuntimeCopy, by command: String, _ flags: [String], _ environment: [String: String], deadline: Duration
	) async -> LocalPiMachine.Event {
		let outcome: ChildOutcome
		do {
			outcome = try await ChildProcess.run(
				copy.node, Self.arguments(copy, name, command) + flags, environment: piRoamEnvironment(environment),
				directory: .homeDirectory, deadline: deadline)
		} catch {
			Logger.localPi.error("local Pi: pi-roam did not start: \(String(describing: error), privacy: .public)")
			return .failed(.notSpawned)
		}
		switch outcome.end {
		case .exited(0):
			return .startEnded
		case .timedOut:
			return .failed(.timedOut)
		case .exited, .signalled:
			let line = outcome.lastErrorLine
			let end = String(describing: outcome.end)
			Logger.localPi.error(
				"local Pi: pi-roam \(command, privacy: .public) ended \(end, privacy: .public)")
			return .failed(.roam(line: line, log: line.flatMap(Self.logNamed(in:))))
		}
	}

	/// Runs the copy's `pi-roam stop`, at most `stopDeadline`; returns once it ended, also when it failed (logged).
	private func runStop(_ payload: URL) async {
		let name = name
		do {
			let copy = try await copies.copy(of: payload)
			let outcome = try await ChildProcess.run(
				copy.node, Self.arguments(copy, name, "stop"),
				environment: piRoamEnvironment(ProcessInfo.processInfo.environment), directory: .homeDirectory,
				deadline: Self.stopDeadline)
			Logger.localPi.info(
				"local Pi \(name, privacy: .public): pi-roam stop ended \(String(describing: outcome.end), privacy: .public)"
			)
		} catch {
			let why = String(describing: error)
			Logger.localPi.error(
				"local Pi \(name, privacy: .public): pi-roam stop did not run: \(why, privacy: .public)")
		}
	}

	/// The arguments of the copy's pi-roam running `command` on the Pi `name`: plain for the default Pi, as a person's
	/// `pi-roam` runs it; with `--pi <name>` for another.
	nonisolated static func arguments(_ copy: RuntimeCopy, _ name: String, _ command: String) -> [String] {
		let pi = name == Pi.defaultName ? [] : ["--pi", name]
		return [copy.roam.path(percentEncoded: false)] + pi + [command]
	}

	/// The log a line of Pi Roam's names: an absolute path after its last `; see` and the space after it.
	nonisolated static func logNamed(in line: String) -> URL? {
		guard let range = line.range(of: "; see ", options: .backwards) else { return nil }
		let path = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
		return path.hasPrefix("/") ? URL(filePath: path, directoryHint: .notDirectory) : nil
	}
}
