// The source "This Mac": the Pis of this Mac, as `pi-roam list --json` gives them (Pi Roam owns what a Pi is), run
// through PiRoamCommand.swift. Its answer is wire input, a trust boundary: version 1 only, a state Pi Roam has no code
// for is `unknown` (the codes, not the text's words), a Pi without its data directory or with a name Pi Roam does not
// take (`Pi.isPiName`: the name goes into the cover's command) is left out and logged; a bad answer, or a run that
// failed, keeps the Pis before in the listing `failed` and is logged.
//
// The dev app keeps its Pis in a folder of its own (`Pi.Place.folder`), which `pi-roam list` does not know: there each
// folder with a Pi's name is asked `pi-roam --dir <it> status`, all at once, and listed as Pi Roam lists a Pi, once it
// started (its `server/` folder) or while something runs it. `status` has no JSON: its exit code says whether the
// server runs, and else its first line says what holds the Pi (`stateOf` in `apps/roam/src/bin.ts`: "not running",
// "starting", else one that does not answer); no line, Pi Roam's refusal on standard error, is `unknown`.
//
// The default Pi is always listed, first: the app starts it, and no other. Its data directory is the one the app's
// start asks (`Pi.ID.presumedRoute`, LocalPi.swift), whatever Pi Roam says, so its windows and its start reach the same
// Pi; its state is as Pi Roam lists it, else `unknown`.
//
// Each Pi says the Radius server id it registered as (`radiusServer`), so the directory makes one Pi of it and the Pi
// the Radius account lists as its own with that id, This Mac's (PiDirectory.swift). This source finds it, as it alone
// knows each Pi's data directory and state: a running Pi is asked (`radius-status`, RadiusCommands.swift; all at once,
// after `pi-roam list`), and its answer kept per data directory in the user defaults (`radiusServers`), for the Pi once
// it stopped. A Pi that says it has none (never linked) is forgotten; one that could not say (an older Pi, a Pi that
// stopped meanwhile) keeps what was kept. A stale id at worst shows a Pi twice until it runs again.
//
// A running Pi is named by the name an owner gave it at Radius, from the same answer (never by Radius's copy, which
// can't tell it from the device's name); one that has none, an older one that does not say, and a Pi that does not
// run are named by their local name. The name is kept in memory for a running Pi that could not say, and dropped once
// it stops: a stopped Pi can't be asked whether it was renamed.

import Foundation
import OSLog

/// This Mac's Pis.
@MainActor
@Observable
final class ThisMacSource: PiSource {
	/// "This Mac".
	var title: String { String(localized: "This Mac", bundle: .module) }

	private(set) var listing = PiListing.loading

	@ObservationIgnored private let roam: PiRoamCommand
	/// Where the app keeps its Pis: the default Pi's data directory, and how they are listed.
	@ObservationIgnored private let place: Pi.Place
	/// Where the Pis' Radius server ids are kept.
	@ObservationIgnored private let defaults: UserDefaults
	/// The names owners gave the running Pis at Radius, by their data directories' paths.
	@ObservationIgnored private var radiusNames: [String: String] = [:]

	/// How long a run of `pi-roam list` or `status` may take.
	@ObservationIgnored private let deadline: Duration

	/// How long a run of `pi-roam list` or `status` may take by default: `list` asks each Pi's sockets, at most a few
	/// seconds each when one does not answer.
	static let deadline = Duration.seconds(10)

	/// This Mac's Pis in `place` (the app's) as `pi-roam` lists them, the default Pi always among them, their Radius
	/// server ids kept in `defaults`; each run of pi-roam at most `deadline`.
	init(
		roam: PiRoamCommand, place: Pi.Place = Pi.place, defaults: UserDefaults = .standard,
		deadline: Duration = ThisMacSource.deadline
	) {
		self.roam = roam
		self.place = place
		self.defaults = defaults
		self.deadline = deadline
	}

	/// This Mac's Pis, by their names.
	func lists(_ id: Pi.ID) -> Bool {
		if case .local = id { true } else { false }
	}

	func refresh() async {
		do {
			let listed: [Listed]
			switch place {
			case .standard: listed = try await listedByPiRoam()
			case .folder(let pis): listed = try await listedByStatus(in: pis)
			}
			let pis = Self.pis(listed, place: place)
			await askRadius(of: pis)
			listing = .loaded(withRadius(pis))
			Logger.pis.info("This Mac: \(listed.count, privacy: .public) Pis listed")
		} catch {
			let why = String(describing: error)
			Logger.pis.error("This Mac: pi-roam list failed: \(why, privacy: .public)")
			let before = listing.pis
			listing = .failed(why: why, before.isEmpty ? withRadius(Self.pis([], place: place)) : before)
		}
	}

	/// Pi Roam's own Pis, as `pi-roam list --json` gives them.
	private func listedByPiRoam() async throws -> [Listed] {
		let outcome = try await roam.run(["list", "--json"], deadline: deadline)
		guard outcome.end == .exited(0) else { throw ListFailure.ended(outcome.end, line: outcome.lastErrorLine) }
		return try await Self.read(outcome.output)
	}

	/// The Pis in the folder `pis`, each asked `pi-roam --dir <its data directory> status`, all at once; one that never
	/// started and that nothing runs is left out, as `pi-roam list` leaves it out.
	private func listedByStatus(in pis: URL) async throws -> [Listed] {
		let found = try await Self.folders(in: pis)
		let roam = roam
		let place = place
		let deadline = deadline
		let asked = try await withThrowingTaskGroup(of: (Int, Listed?).self) { group in
			for index in found.indices {
				let folder = found[index]
				group.addTask {
					let outcome = try await roam.run(
						place.arguments(naming: folder.name) + ["status"], deadline: deadline)
					let state = Self.state(ofStatus: outcome)
					guard folder.started || state != .stopped else { return (index, nil) }
					return (index, Listed(name: folder.name, state: state, dataDirectory: folder.url))
				}
			}
			var asked = [Listed?](repeating: nil, count: found.count)
			for try await answer in group { asked[answer.0] = answer.1 }
			return asked
		}
		return asked.compactMap(\.self)
	}

	/// The folders with a Pi's name in `pis` (`Pi.isPiName`), by name, with whether each started once.
	///
	/// A Pi started once has its `server/` folder. None when `pis` is not there. Off the caller's actor
	/// (`@concurrent`), as every probe of the file system.
	@concurrent private static func folders(in pis: URL) async throws -> [Folder] {
		let files = FileManager.default
		let names: [String]
		do {
			names = try files.contentsOfDirectory(atPath: pis.path(percentEncoded: false))
		} catch CocoaError.fileReadNoSuchFile {
			return []
		}
		return names.filter(Pi.isPiName).sorted().compactMap { name in
			let url = pis.appending(path: name, directoryHint: .isDirectory)
			var isDirectory: ObjCBool = false
			guard files.fileExists(atPath: url.path(percentEncoded: false), isDirectory: &isDirectory),
				isDirectory.boolValue
			else { return nil }
			let server = url.appending(path: "server", directoryHint: .isDirectory).path(percentEncoded: false)
			return Folder(name: name, url: url, started: files.fileExists(atPath: server))
		}
	}

	/// A folder of a Pi in a folder of Pis.
	private struct Folder: Sendable {
		/// The Pi's name.
		let name: String
		/// The folder, its data directory.
		let url: URL
		/// Whether it started once: it holds `server/`.
		let started: Bool
	}

	/// The state `pi-roam status` says in `outcome`: running when it exits 0; else by its first line, "not running"
	/// stopped, "starting" starting, another a Pi something holds that does not answer; `unknown` without one (a
	/// refusal, on standard error) or when it ended otherwise.
	///
	/// A trust boundary: Pi Roam's output.
	nonisolated static func state(ofStatus outcome: ChildOutcome) -> Pi.State {
		switch outcome.end {
		case .exited(0): return .running
		case .exited(1):
			let first = String(decoding: outcome.output, as: UTF8.self).split(whereSeparator: \.isNewline).first
			switch first.map(String.init) {
			case "not running": return .stopped
			case "starting": return .starting
			case nil, "": return .unknown
			case .some: return .notAnswering
			}
		case .exited, .signalled, .timedOut: return .unknown
		}
	}

	/// The user default that keeps the Pis' Radius server ids, by their data directories' paths.
	static let radiusServersKey = "radiusServers"

	/// Asks each running Pi of `pis` its Radius server id and name, all at once, and keeps the answers: an id kept,
	/// none forgotten, a Pi that could not say keeping what was kept; the names of the running Pis alone.
	private func askRadius(of pis: [Pi]) async {
		let asked = await withTaskGroup(of: (String, RadiusStatus?).self) { group in
			for pi in pis where pi.state == .running {
				guard let directory = Self.dataDirectory(of: pi) else { continue }
				group.addTask {
					do {
						return (
							directory.path(percentEncoded: false),
							try await CommandChannel(dataDirectory: directory).radiusStatus()
						)
					} catch {
						let why = String(describing: error)
						Logger.pis.info(
							"This Mac: \(pi.name, privacy: .public) said no server id: \(why, privacy: .public)")
						return (directory.path(percentEncoded: false), nil)
					}
				}
			}
			var said: [String: RadiusStatus] = [:]
			for await case (let path, let status?) in group { said[path] = status }
			return said
		}
		let before = defaults.dictionary(forKey: Self.radiusServersKey) as? [String: String] ?? [:]
		var kept = before
		for (path, status) in asked { kept[path] = status.server }
		if kept != before { defaults.set(kept, forKey: Self.radiusServersKey) }
		var names: [String: String] = [:]
		for pi in pis where pi.state == .running {
			guard let path = Self.dataDirectory(of: pi)?.path(percentEncoded: false) else { continue }
			// A Pi that said it has none has none; one that could not say keeps its name.
			names[path] = asked[path].map(\.name) ?? radiusNames[path]
		}
		radiusNames = names
	}

	/// `pis`, each with the Radius server id kept for its data directory, and named by the name its owner gave it at
	/// Radius while it runs.
	private func withRadius(_ pis: [Pi]) -> [Pi] {
		let kept = defaults.dictionary(forKey: Self.radiusServersKey) as? [String: String] ?? [:]
		return pis.map { pi in
			let path = Self.dataDirectory(of: pi)?.path(percentEncoded: false)
			return Pi(
				id: pi.id, name: path.flatMap { radiusNames[$0] } ?? pi.name, state: pi.state, routes: pi.routes,
				radiusServer: path.flatMap { kept[$0] })
		}
	}

	/// The data directory of `pi`, a Pi of this Mac, as the app knows it (`piDataDirectory`): the key of its kept id.
	nonisolated private static func dataDirectory(of pi: Pi) -> URL? {
		switch pi.routes.first {
		case .socket(let dataDirectory): piDataDirectory(dataDirectory)
		case .radius, nil: nil
		}
	}

	/// A Pi as `pi-roam list --json` gives it.
	struct Listed: Equatable {
		let name: String
		let state: Pi.State
		let dataDirectory: URL
	}

	/// Why a list was not taken.
	enum ListFailure: Error, Equatable {
		/// Pi Roam ended otherwise than with 0: how, and its last line on standard error.
		case ended(ChildEnd, line: String?)
		/// The answer is no JSON object of version 1 with its `pis`.
		case badAnswer
		/// The answer is of another version.
		case version(Int)
	}

	/// The Pis `pi-roam list --json` printed as `output`.
	///
	/// Its shape: `{ "v": 1, "pis": [{ "name", "state", "port", "dataDir", "error"? }] }`.
	///
	/// A trust boundary: another version or a malformed answer throws; a state Pi Roam has no code for is `unknown`; a
	/// Pi without a name Pi Roam takes, or without a data directory as an absolute path with no NUL, is left out
	/// (logged). Off the caller's actor (`@concurrent`): it parses up to `ChildProcess.outputLimit`.
	@concurrent static func read(_ output: Data) async throws -> [Listed] {
		struct Version: Decodable { let v: Int }
		struct Answer: Decodable {
			struct Pi: Decodable {
				let name: String?
				let state: String?
				let dataDir: String?
			}
			let pis: [Pi]
		}
		let decoder = JSONDecoder()
		guard let version = try? decoder.decode(Version.self, from: output) else { throw ListFailure.badAnswer }
		guard version.v == 1 else { throw ListFailure.version(version.v) }
		guard let answer = try? decoder.decode(Answer.self, from: output) else { throw ListFailure.badAnswer }
		return answer.pis.compactMap { pi in
			guard let name = pi.name else { return nil }
			// No NUL: the file system's calls end a path at it (`/tmp\0/other` is `/tmp`).
			guard let path = pi.dataDir, path.hasPrefix("/"), !path.contains("\0") else {
				Logger.pis.error(
					"This Mac: pi-roam listed \(name, privacy: .public) with no absolute data directory: left out")
				return nil
			}
			guard Pi.isPiName(name) else {
				Logger.pis.error(
					"This Mac: pi-roam listed a Pi named \(name, privacy: .public), no Pi's name: left out")
				return nil
			}
			return Listed(
				name: name, state: pi.state.flatMap { states[$0] } ?? .unknown,
				dataDirectory: URL(filePath: path, directoryHint: .isDirectory))
		}
	}

	/// The states `pi-roam list --json` gives, by their codes (stable, unlike the text's words).
	///
	/// Something holding the Pi's channel that cannot be used leaves the Pi not answering: its server or its supervisor
	/// that does not answer, or a process that could not prove it is the Pi's (its server's socket, or its supervisor's
	/// pipe).
	nonisolated private static let states: [String: Pi.State] = [
		"running": .running, "starting": .starting, "stopped": .stopped, "notAnswering": .notAnswering,
		"supervisorNotAnswering": .notAnswering, "unproven": .notAnswering, "supervisorUnproven": .notAnswering,
		"unknown": .unknown,
	]

	/// The Pis of `listed`: the default Pi first, in `place`, its state as listed, else `unknown`; then the other Pis as
	/// listed, a name listed twice once.
	private static func pis(_ listed: [Listed], place: Pi.Place) -> [Pi] {
		var pis = [
			Pi(
				id: .defaultPi, name: Pi.defaultName,
				state: listed.first { $0.name == Pi.defaultName }?.state ?? .unknown,
				routes: [Pi.ID.defaultPi.presumedRoute(place: place)])
		]
		var names: Set = [Pi.defaultName]
		for pi in listed where names.insert(pi.name).inserted {
			pis.append(
				Pi(
					id: .local(name: pi.name), name: pi.name, state: pi.state,
					routes: [.socket(dataDirectory: pi.dataDirectory)]))
		}
		return pis
	}
}
