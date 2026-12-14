// The model that gets this Mac's default Pi running (ERNDL-1198, part A): it runs the effects of the start's table
// (LocalPiState.swift) and tells their results as its events. One, made with the app: the app starts only the default
// Pi (ERNDL-1693, decision A2: named Pis are listed, never started), and the windows showing it share it, their covers
// showing its state while they wait for the Pi (WindowCover.swift); the directory of Pis refreshes once it started
// (PiDirectory.swift).
//
// The effects:
// - `ask`: the Pi's command channel (CommandChannel.swift): only a running Pi is used as it is;
// - `copy`: the copy of the bundle's payload in the runtime root, made once per run and shared with the p4 that lists
//   this Mac's Pis (RuntimeCopies.swift; decision 3, owner 2026-12-09: a start runs the copy of the app's own payload;
//   `Current`, backups and pruning are the updater's, ERNDL-1385), and meanwhile the login shell's environment
//   (LoginEnvironment.swift, decision 2: about a second, measured);
// - `warm`: the copy's `node --version`;
// - `start`: the copy's `p4 start` in that environment with the app's home folder as `HOME` (P4Command.swift's
//   `p4Environment`), from the home folder: the default Pi, as a person's `p4` starts it. Its standard output carries
//   an owner link: never read. A failure shows p4's last line, and the log it names (`… see <path>`): the app
//   hardcodes no path of the Pi's files.
// Each step's failure of the app's own is logged with its details; the cover says it in its words.

import Foundation
import OSLog

/// The app's start of the default Pi.
@MainActor
@Observable
public final class LocalPi {
	/// The start's table.
	private(set) var machine: LocalPiMachine

	/// Where the start is.
	var state: LocalPiState { machine.state }

	@ObservationIgnored private let channel: CommandChannel
	/// The runtime's copies, which the p4 that lists this Mac's Pis shares.
	@ObservationIgnored private let copies: RuntimeCopies
	@ObservationIgnored private let environment: @Sendable () async -> [String: String]
	/// How long `p4 start` may take.
	@ObservationIgnored private let startDeadline: Duration
	/// Who follows the state, in the order they began.
	@ObservationIgnored private var followers: [(id: UUID, handler: @MainActor (LocalPiState) -> Void)] = []

	/// How long the copy's first `node --version` may take: 1.6 s on a new copy, 0.03 s after.
	static let warmDeadline = Duration.seconds(30)

	/// How long `p4 start` may take by default: p4 gives its server 30 s itself.
	static let defaultStartDeadline = Duration.seconds(60)

	/// The start of the default Pi, its data directory `dataDirectory`, from the bundle's payload `payload` (nil:
	/// none), its copies `copies`; `p4 start` runs in what `environment` gives, at most `startDeadline`.
	init(
		dataDirectory: URL, payload: URL?, copies: RuntimeCopies,
		startDeadline: Duration = LocalPi.defaultStartDeadline,
		environment: @escaping @Sendable () async -> [String: String] = { await LoginEnvironment.read() }
	) {
		channel = CommandChannel(dataDirectory: piDataDirectory(dataDirectory))
		self.copies = copies
		self.startDeadline = startDeadline
		self.environment = environment
		machine = LocalPiMachine(payload: payload)
	}

	/// The start of the default Pi where p4 keeps it in the app's home folder, from the bundle's payload `payload`, its
	/// copies `copies` (the ones This Mac's p4 shares).
	static func forApp(payload: URL?, copies: RuntimeCopies) -> LocalPi {
		switch Pi.ID.defaultPi.presumedRoute() {
		case .socket(let dataDirectory): LocalPi(dataDirectory: dataDirectory, payload: payload, copies: copies)
		}
	}

	/// A start, unless one runs: at the app's launch, and at the person's Start Pi or Try Again.
	public func startAsked() {
		apply(.startAsked)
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
			Logger.localPi.info("local Pi: \(self.state.description, privacy: .public)")
			for follower in followers { follower.handler(state) }
		}
		for effect in effects { run(effect) }
	}

	private func run(_ effect: LocalPiMachine.Effect) {
		switch effect {
		case .ask:
			let channel = channel
			Task {
				// Only a running Pi is used as it is. Anything else is `p4 start`'s: it waits for a Pi that is starting
				// (its server, or its supervisor between two starts) and names one that does not answer, or a directory
				// that is not the owner's.
				apply(.asked(answered: (try? await channel.origin()) != nil))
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
			let arguments = Self.startArguments(copy)
			let startDeadline = startDeadline
			Task {
				let outcome: ChildOutcome
				do {
					outcome = try await ChildProcess.run(
						copy.node, arguments, environment: p4Environment(environment), directory: .homeDirectory,
						deadline: startDeadline)
				} catch {
					Logger.localPi.error("local Pi: p4 did not start: \(String(describing: error), privacy: .public)")
					return apply(.failed(.notSpawned))
				}
				switch outcome.end {
				case .exited(0):
					apply(.startEnded)
				case .timedOut:
					apply(.failed(.timedOut))
				case .exited, .signalled:
					let line = outcome.lastErrorLine
					Logger.localPi.error(
						"local Pi: p4 start ended \(String(describing: outcome.end), privacy: .public)")
					apply(.failed(.p4(line: line, log: line.flatMap(Self.logNamed(in:)))))
				}
			}
		}
	}

	/// The arguments of `p4 start`: the copy's p4 and the command, for the default Pi.
	nonisolated static func startArguments(_ copy: RuntimeCopy) -> [String] {
		[copy.p4.path(percentEncoded: false), "start"]
	}

	/// The log a line of p4's names: an absolute path after its last `; see` and the space after it.
	nonisolated static func logNamed(in line: String) -> URL? {
		guard let range = line.range(of: "; see ", options: .backwards) else { return nil }
		let path = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
		return path.hasPrefix("/") ? URL(filePath: path, directoryHint: .notDirectory) : nil
	}
}
