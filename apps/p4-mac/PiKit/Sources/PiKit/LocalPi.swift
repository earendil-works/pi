// The model that gets this Mac's Pi running (ERNDL-1198, part A): it runs the effects of the start's table
// (LocalPiState.swift) and tells their results as its events. One per Pi the app shows, made with the app: the windows
// showing that Pi share it, and their covers show its state while they wait for the Pi (PiWindow.swift).
//
// The effects:
// - the move to Applications: the person is asked in an alert; the move is `AppLocation.move`, then a waiter that
//   starts the moved app once this one quit; then the app quits (a move that fails goes on with the start);
// - `ask`: the Pi's command channel (CommandChannel.swift): a running Pi is used as it is;
// - `copy`: `copyRuntime` of the bundle's payload into the runtime root, off the main actor (decision 3, owner
//   2026-12-09: a start runs the copy of the app's own payload; `Current`, backups and pruning are the updater's,
//   ERNDL-1385);
// - `warm`: the copy's `node --version`;
// - `start`: the copy's `p4 start` in the login shell's environment (LoginEnvironment.swift, decision 2; read while the
//   runtime is copied), from the home folder; the default Pi without `--dir`, as a person's `p4` starts it (ERNDL-1538
//   may lay its files out apart from a `--dir` Pi's), a chosen data directory with it. Its standard output carries an
//   owner link: never read. A failure shows p4's last line, and the log it names (`… see <path>`): the app hardcodes
//   no path of the Pi's files.
// The person's Try Again or Start Pi starts anew; an ask while a start runs is that start.
import AppKit
import Foundation
import OSLog

/// The Pi the app shows, as p4 names it.
enum PiChoice: Equatable {
	/// The default Pi: `p4` with no `--dir`.
	case defaultPi
	/// The Pi in a chosen data directory: `p4 --dir <path>`.
	case directory(URL)
}

@MainActor
@Observable
public final class LocalPi {
	/// The start's table.
	private(set) var machine: LocalPiMachine

	/// Where the start is.
	var state: LocalPiState { machine.state }

	@ObservationIgnored private let choice: PiChoice
	@ObservationIgnored private let channel: CommandChannel
	/// The bundle's payload (`Contents/Resources/runtime/`), if it carries one.
	@ObservationIgnored private let payload: URL?
	/// Where the runtime's copies live.
	@ObservationIgnored private let root: URL
	@ObservationIgnored private let bundle: URL
	@ObservationIgnored private let person: Person
	@ObservationIgnored private let environment: @Sendable () async -> [String: String]
	/// How long `p4 start` may take here.
	@ObservationIgnored private let startLimit: Duration
	/// Who follows the state, in the order they began.
	@ObservationIgnored private var followers: [(id: UUID, handler: @MainActor (LocalPiState) -> Void)] = []

	private static let log = Logger(subsystem: "com.earendil.pi", category: "local-pi")

	/// How long the copy's first `node --version` may take: 1.6 s on a new copy, 0.03 s after.
	static let warmDeadline = Duration.seconds(30)

	/// How long `p4 start` may take: p4 gives its server 30 s itself.
	static let startDeadline = Duration.seconds(60)

	/// What the app asks and tells the person, apart for the tests.
	struct Person {
		/// Whether to move the app to Applications.
		var offerMove: @MainActor () -> Bool
		/// That the move failed, and why.
		var tellMoveFailed: @MainActor (String) -> Void
		/// Has the moved app at the first URL start once this one quit, the disk image at the second (if any) ejected.
		var relaunch: @MainActor (URL, URL?) throws -> Void
		/// Quits this app.
		var quit: @MainActor () -> Void
	}

	/// The login shell's environment for the start under way, read while the runtime is copied.
	@ObservationIgnored private var loginEnvironment: Task<[String: String], Never>?

	/// The start of the Pi `choice` names (its data directory `dataDirectory`), from the app at `bundle`, whose payload
	/// is `payload` (nil: none), its copies in `root`.
	init(
		choice: PiChoice, dataDirectory: URL, bundle: URL, payload: URL?, root: URL,
		person: Person = .alerts, startDeadline: Duration = LocalPi.startDeadline,
		environment: @escaping @Sendable () async -> [String: String] = { await LoginEnvironment.read() }
	) {
		startLimit = startDeadline
		self.choice = choice
		channel = CommandChannel(dataDirectory: piDataDirectory(dataDirectory))
		self.bundle = bundle
		self.payload = payload
		self.root = root
		self.person = person
		self.environment = environment
		machine = LocalPiMachine(hasRuntime: payload != nil)
	}

	/// The start of the Pi the app shows, from this app's bundle, its copies in `~/Library/Application Support/Pi/Runtime/`
	/// (ERNDL-1375, decision 3).
	public static func forApp() -> LocalPi {
		let runtime = Bundle.main.resourceURL?.appending(path: "runtime", directoryHint: .isDirectory)
		let payload = runtime.flatMap {
			FileManager.default.fileExists(atPath: $0.appending(path: "MANIFEST").path(percentEncoded: false)) ? $0 : nil
		}
		let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		return LocalPi(
			choice: PiWindowModel.choice, dataDirectory: PiWindowModel.dataDirectory, bundle: Bundle.main.bundleURL,
			payload: payload, root: support.appending(path: "Pi/Runtime", directoryHint: .isDirectory))
	}

	/// The app launched: the move's offer from a read-only volume, then the start.
	public func launched() {
		apply(.launched(readOnly: AppLocation.isReadOnly(bundle)))
	}

	/// The person's Start Pi or Try Again: a start, unless one runs.
	func startAsked() {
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
			Self.log.info("local Pi: \(self.state.description, privacy: .public)")
			for follower in followers { follower.handler(state) }
		}
		for effect in effects { run(effect) }
	}

	private func run(_ effect: LocalPiMachine.Effect) {
		switch effect {
		case .offerMove:
			apply(.moveAnswered(accepted: person.offerMove()))
		case .move:
			let bundle = bundle
			Task {
				do {
					let moved = try await AppLocation.move(bundle, into: try AppLocation.applicationsFolder())
					try person.relaunch(moved, AppLocation.diskImage(of: bundle))
					apply(.moved)
				} catch {
					apply(.moveFailed(reason: Self.reason(of: error)))
				}
			}
		case .quit:
			person.quit()
		case .tellMoveFailed(let reason):
			person.tellMoveFailed(reason)
		case .ask:
			let channel = channel
			Task {
				// Only a running Pi is used as it is. Anything else is `p4 start`'s: it waits for a Pi that is starting (its
				// server, or its supervisor between two starts) and names one that does not answer, or a directory that is
				// not the owner's.
				let answered = (try? await channel.origin()) != nil
				apply(.asked(answered: answered))
			}
		case .copy:
			guard let payload else { return }
			let root = root
			// Read meanwhile: the login shell takes about a second (measured), the copy and Node's first run three.
			let environment = environment
			loginEnvironment = Task { await environment() }
			Task {
				do {
					let copy = try await Task.detached { try copyRuntime(from: payload, into: root) }.value
					apply(.copied(copy))
				} catch {
					apply(.failed(reason: "The runtime could not be copied: \(Self.reason(of: error))", log: nil))
				}
			}
		case .warm(let copy):
			Task {
				let outcome = try? await ChildProcess.run(copy.node, ["--version"], deadline: Self.warmDeadline)
				if outcome?.end == .exited(0) {
					apply(.warmed)
				} else {
					apply(.failed(reason: "Node did not run: \(outcome.map { "\($0.end)" } ?? "it could not start")", log: nil))
				}
			}
		case .start(let copy):
			let arguments = Self.startArguments(copy, choice)
			let environment = environment
			let reading = loginEnvironment
			loginEnvironment = nil
			Task {
				let read = if let reading { await reading.value } else { await environment() }
				let outcome: ChildOutcome
				do {
					outcome = try await ChildProcess.run(
						copy.node, arguments, environment: read, directory: .homeDirectory, deadline: startLimit)
				} catch {
					return apply(.failed(reason: "p4 could not start: \(Self.reason(of: error))", log: nil))
				}
				if outcome.end == .exited(0) { return apply(.startEnded) }
				let line = outcome.lastErrorLine ?? "p4 start ended: \(outcome.end)"
				apply(.failed(reason: line, log: Self.logNamed(in: line)))
			}
		}
	}

	/// `p4 start`'s arguments: the copy's p4, the command, and the Pi as `choice` names it.
	nonisolated static func startArguments(_ copy: RuntimeCopy, _ choice: PiChoice) -> [String] {
		let command = [copy.p4.path(percentEncoded: false), "start"]
		switch choice {
		case .defaultPi: return command
		case .directory(let directory):
			// As given, without a folder's trailing slash: p4 resolves it as `p4 --dir` does.
			var path = directory.path(percentEncoded: false)
			while path.count > 1, path.hasSuffix("/") { path.removeLast() }
			return command + ["--dir", path]
		}
	}

	/// The log a line of p4's names: an absolute path after its last "; see ".
	nonisolated static func logNamed(in line: String) -> URL? {
		guard let range = line.range(of: "; see ", options: .backwards) else { return nil }
		let path = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
		return path.hasPrefix("/") ? URL(filePath: path, directoryHint: .notDirectory) : nil
	}

	/// An error as one line for the cover.
	private nonisolated static func reason(of error: any Error) -> String {
		switch error {
		case AppMoveError.running(let app): "\(app.path(percentEncoded: false)) is open"
		case AppMoveError.copyFailed(let line): line
		case let error as RuntimeCopyError: String(describing: error)
		default: error.localizedDescription
		}
	}
}

extension LocalPi.Person {
	/// The app's alerts, and its relaunch from where it was moved.
	static let alerts = LocalPi.Person(
		offerMove: {
			let alert = NSAlert()
			alert.messageText = String(localized: "Move Pi to Applications?", bundle: .module)
			alert.informativeText = String(
				localized: "Pi is running from its disk image. In Applications it starts in seconds and stays when the disk image is ejected.",
				bundle: .module)
			alert.addButton(withTitle: String(localized: "Move to Applications", bundle: .module))
			alert.addButton(withTitle: String(localized: "Not Now", bundle: .module))
			return alert.runModal() == .alertFirstButtonReturn
		},
		tellMoveFailed: { reason in
			let alert = NSAlert()
			alert.alertStyle = .warning
			alert.messageText = String(localized: "Pi couldn't be moved to Applications.", bundle: .module)
			alert.informativeText = reason
			alert.runModal()
		},
		relaunch: { app, diskImage in try AppLocation.relaunch(app, ejecting: diskImage) },
		quit: { NSApp.terminate(nil) })
}
