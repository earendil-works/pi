// The model that gets this Mac's Pi running (ERNDL-1198, part A): it runs the effects of the start's table
// (LocalPiState.swift) and tells their results as its events. One per Pi the app shows, made with the app: the windows
// showing that Pi share it, and their covers show its state while they wait for the Pi (WindowCover.swift).
//
// The effects:
// - `ask`: the Pi's command channel (CommandChannel.swift): only a running Pi is used as it is;
// - `copy`: `copyRuntime` of the bundle's payload into the runtime root, off the main actor (decision 3, owner
//   2026-12-09: a start runs the copy of the app's own payload; `Current`, backups and pruning are the updater's,
//   ERNDL-1385), and meanwhile the login shell's environment (LoginEnvironment.swift, decision 2: about a second,
//   measured);
// - `warm`: the copy's `node --version`;
// - `start`: the copy's `p4 start` in that environment, from the home folder; the default Pi without `--dir`, as a
//   person's `p4` starts it (ERNDL-1538 may lay its files out apart from a `--dir` Pi's), a chosen data directory with
//   it, as given. Its standard output carries an owner link: never read. A failure shows p4's last line, and the log
//   it names (`… see <path>`): the app hardcodes no path of the Pi's files.
// Each step's failure of the app's own is logged with its details; the cover says it in its words.

import Foundation
import OSLog

/// The app's start of the Pi it shows.
@MainActor
@Observable
public final class LocalPi {
	/// The start's table.
	private(set) var machine: LocalPiMachine

	/// Where the start is.
	var state: LocalPiState { machine.state }

	@ObservationIgnored private let choice: PiChoice
	@ObservationIgnored private let channel: CommandChannel
	/// Where the runtime's copies live.
	@ObservationIgnored private let root: URL
	@ObservationIgnored private let environment: @Sendable () async -> [String: String]
	/// How long `p4 start` may take.
	@ObservationIgnored private let startDeadline: Duration
	/// Who follows the state, in the order they began.
	@ObservationIgnored private var followers: [(id: UUID, handler: @MainActor (LocalPiState) -> Void)] = []

	/// How long the copy's first `node --version` may take: 1.6 s on a new copy, 0.03 s after.
	static let warmDeadline = Duration.seconds(30)

	/// How long `p4 start` may take by default: p4 gives its server 30 s itself.
	static let defaultStartDeadline = Duration.seconds(60)

	/// The start of the Pi `choice` names (its data directory `dataDirectory`), from the bundle's payload `payload`
	/// (nil: none), its copies in `root`; `p4 start` runs in what `environment` gives, at most `startDeadline`.
	init(
		choice: PiChoice, dataDirectory: URL, payload: URL?, root: URL,
		startDeadline: Duration = LocalPi.defaultStartDeadline,
		environment: @escaping @Sendable () async -> [String: String] = { await LoginEnvironment.read() }
	) {
		self.choice = choice
		channel = CommandChannel(dataDirectory: piDataDirectory(dataDirectory))
		self.root = root
		self.startDeadline = startDeadline
		self.environment = environment
		machine = LocalPiMachine(payload: payload)
	}

	/// The start of the Pi the app shows, from this app's bundle, its copies in
	/// `~/Library/Application Support/Pi/Runtime/` (ERNDL-1375, decision 3).
	public static func forApp() -> LocalPi {
		let runtime = Bundle.main.resourceURL?.appending(path: "runtime", directoryHint: .isDirectory)
		let payload = runtime.flatMap {
			FileManager.default.fileExists(atPath: $0.appending(path: "MANIFEST").path(percentEncoded: false))
				? $0 : nil
		}
		let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		return LocalPi(
			choice: PiWindowModel.choice, dataDirectory: PiWindowModel.dataDirectory, payload: payload,
			root: support.appending(path: "Pi/Runtime", directoryHint: .isDirectory))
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
			let root = root
			let environment = environment
			Task {
				async let read = environment()
				do {
					let copy = try await Self.copy(payload, into: root)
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
			let arguments = Self.startArguments(copy, choice)
			let startDeadline = startDeadline
			Task {
				let outcome: ChildOutcome
				do {
					outcome = try await ChildProcess.run(
						copy.node, arguments, environment: environment, directory: .homeDirectory,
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

	/// `copyRuntime` of `payload` into `root`, off the main actor (`@concurrent`): it takes the lock, clones and hashes
	/// every file, blocking its thread.
	@concurrent private static func copy(_ payload: URL, into root: URL) async throws -> RuntimeCopy {
		try copyRuntime(from: payload, into: root)
	}

	/// The arguments of `p4 start`: the copy's p4, the command, and the Pi as `choice` names it, its directory as given
	/// (p4 resolves it as `p4 --dir` does).
	nonisolated static func startArguments(_ copy: RuntimeCopy, _ choice: PiChoice) -> [String] {
		let command = [copy.p4.path(percentEncoded: false), "start"]
		switch choice {
		case .defaultPi: return command
		case .directory(let directory): return command + ["--dir", directory.path(percentEncoded: false)]
		}
	}

	/// The log a line of p4's names: an absolute path after its last `; see` and the space after it.
	nonisolated static func logNamed(in line: String) -> URL? {
		guard let range = line.range(of: "; see ", options: .backwards) else { return nil }
		let path = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
		return path.hasPrefix("/") ? URL(filePath: path, directoryHint: .notDirectory) : nil
	}
}
