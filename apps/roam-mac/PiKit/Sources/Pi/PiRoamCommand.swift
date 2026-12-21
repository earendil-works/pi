// The pi-roam command the app runs to ask about this Mac's Pis (`pi-roam list --json`, ThisMacSource.swift: p4 owns
// what a Pi is). A Release app runs its runtime copy's p4 with the copy's Node: the copy the start of the Pi makes
// (RuntimeCopies.swift), made when first needed. A Debug build carries no payload: it runs its checkout's
// `apps/roam/src/bin.ts` from source with the first Node on the login shell's `PATH` (LoginEnvironment.swift: an
// interactive shell, so a Node nvm sets up in `.zshrc` too), else Homebrew's (a developer's Node without setup, from
// code the app has). It knows its checkout from its Info.plist's `PiCheckout`, which only a Debug build sets
// (Config/App.xcconfig): the build, not a mode, says where its sources are, and a Release app carries none.
//
// Every run is bounded (ChildProcess.swift), from the home folder. A Release app's p4 runs in the app's own
// environment: a list starts no program, and the login shell (a second, the person's profile) is not worth reading per
// refresh. A Debug build reads it once, for its Node, and keeps it for the run. Its probes of the file system (the
// checkout's p4, the Node on the `PATH`) run off the main actor.
//
// Every p4 the app runs, this one and the start's (LocalPi.swift), has `HOME` set to the app's home folder
// (`piRoamEnvironment`): the app finds the default Pi under `URL.homeDirectory`, which `CFFIXED_USER_HOME` moves, while p4
// reads `HOME`, which the app's and the login shell's environments keep at the real one. So both agree on where this
// Mac's Pis are, also for an app given a home of its own (the UI tests' temporary home).

import Darwin
import Foundation

/// Why p4 could not be run.
enum PiRoamCommandError: Error, Equatable {
	/// The app has neither a payload nor a checkout.
	case noPiRoam
	/// The checkout has no `apps/roam/src/bin.ts`.
	case noCheckout(URL)
	/// No Node: none on the login shell's `PATH`, none of Homebrew's.
	case noNode
}

/// The pi-roam command the app runs, other than the start's.
@MainActor
final class PiRoamCommand {
	/// Which p4 it is.
	enum Program {
		/// The runtime copy's p4 of the bundle's payload `payload`, its copies `copies`.
		case runtime(payload: URL, copies: RuntimeCopies)
		/// The p4 of the checkout at the folder given, from source.
		case checkout(URL)
		/// None.
		case none
	}

	/// Which p4 it is.
	let program: Program
	/// The home folder p4 runs with and from: the app's (`URL.homeDirectory`).
	private let home: URL
	/// The Node a checkout's p4 runs with when the login shell's `PATH` has none.
	private let fallbackNode: URL
	/// The login shell's environment, for a checkout's Node.
	private let environment: @Sendable () async -> [String: String]
	/// A checkout's Node and the environment it runs in, once found.
	private var node: (url: URL, environment: [String: String])?

	/// The p4 `program` names, run with `home` as its home folder (the app's; a test's own); a checkout's runs with the
	/// Node on the `PATH` of what `environment` gives, else `fallbackNode` (Homebrew's).
	init(
		_ program: Program, home: URL = .homeDirectory, fallbackNode: URL = PiRoamCommand.homebrewNode,
		environment: @escaping @Sendable () async -> [String: String] = { await LoginEnvironment.read() }
	) {
		self.program = program
		self.home = home
		self.fallbackNode = fallbackNode
		self.environment = environment
	}

	/// Homebrew's Node on Apple silicon, the Macs the app runs on.
	nonisolated static let homebrewNode = URL(filePath: "/opt/homebrew/bin/node")

	/// The app's p4: the runtime copy's of the bundle's payload `payload` (its copies `copies`), else the checkout
	/// the Info.plist of `bundle` names (`PiCheckout`, a Debug build's), else none.
	static func forApp(payload: URL?, copies: RuntimeCopies, bundle: Bundle) -> PiRoamCommand {
		if let payload { return PiRoamCommand(.runtime(payload: payload, copies: copies)) }
		// A trust boundary of a kind: the bundle's Info.plist, empty in a Release build.
		guard let path = bundle.object(forInfoDictionaryKey: "PiCheckout") as? String, !path.isEmpty else {
			return PiRoamCommand(.none)
		}
		return PiRoamCommand(.checkout(URL(filePath: path, directoryHint: .isDirectory).standardizedFileURL))
	}

	/// Runs p4 with `arguments` to its end, at most `deadline`, from its home folder, its output kept.
	///
	/// Throws when there is no p4 to run, its copy or Node cannot be had, or it cannot start.
	func run(_ arguments: [String], deadline: Duration) async throws -> ChildOutcome {
		let (executable, command, environment) = try await resolved()
		return try await ChildProcess.run(
			executable, command + arguments, environment: environment, directory: home, keepOutput: true,
			deadline: deadline)
	}

	/// The program to run, the arguments that name p4, and the environment.
	private func resolved() async throws -> (URL, [String], [String: String]) {
		switch program {
		case .runtime(let payload, let copies):
			let copy = try await copies.copy(of: payload)
			return (
				copy.node, [copy.roam.path(percentEncoded: false)],
				piRoamEnvironment(ProcessInfo.processInfo.environment, home: home)
			)
		case .checkout(let checkout):
			let bin = checkout.appending(path: "apps/roam/src/bin.ts", directoryHint: .notDirectory)
			guard await Self.exists(bin) else { throw PiRoamCommandError.noCheckout(checkout) }
			let node = try await checkoutNode()
			let flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"]
			return (node.url, flags + [bin.path(percentEncoded: false)], piRoamEnvironment(node.environment, home: home))
		case .none:
			throw PiRoamCommandError.noPiRoam
		}
	}

	/// The Node a Debug build runs p4 with (`node(in:)`) and the login shell's environment: found once, looked for
	/// again while there is none.
	private func checkoutNode() async throws -> (url: URL, environment: [String: String]) {
		if let node { return node }
		let environment = await environment()
		guard let url = await Self.node(in: environment, else: fallbackNode) else { throw PiRoamCommandError.noNode }
		node = (url, environment)
		return (url, environment)
	}

	/// Whether a file is at `url`: off the caller's actor (`@concurrent`), as every probe of the file system.
	@concurrent private static func exists(_ url: URL) async -> Bool {
		FileManager.default.fileExists(atPath: url.path(percentEncoded: false))
	}

	/// The first `node` in the folders of the `PATH` of the login shell's `environment`, else `fallback` (Homebrew's).
	///
	/// Only one that runs; no version is required. Off the caller's actor (`@concurrent`).
	@concurrent private static func node(in environment: [String: String], else fallback: URL) async -> URL? {
		let onPath = (environment["PATH"] ?? "").split(separator: ":").map {
			URL(filePath: String($0), directoryHint: .isDirectory).appending(path: "node")
		}
		return (onPath + [fallback]).first(where: isExecutable)
	}

	/// Whether `url` is a regular file this user may run, links followed: a folder named `node` (nvm's
	/// `versions/node`) or a socket with execute bits is none, as a shell's `command -v` skips them.
	nonisolated private static func isExecutable(_ url: URL) -> Bool {
		let path = url.path(percentEncoded: false)
		var info = stat()
		// `stat` follows links: the type is the file's at the end of them.
		guard stat(path, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { return false }
		return access(path, X_OK) == 0
	}
}

/// `environment` with `HOME` the home folder `home` (the app's, `URL.homeDirectory`), without its trailing slash, for
/// a p4 the app runs: p4 finds this Mac's Pis under `HOME`, the app under its home folder.
func piRoamEnvironment(_ environment: [String: String], home: URL = .homeDirectory) -> [String: String] {
	var path = home.path(percentEncoded: false)
	while path.count > 1, path.hasSuffix("/") { path.removeLast() }
	var environment = environment
	environment["HOME"] = path
	return environment
}
