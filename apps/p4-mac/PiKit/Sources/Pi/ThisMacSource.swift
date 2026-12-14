// The source "This Mac" (ERNDL-1693, step B1): the Pis of this Mac, as `p4 list --json` gives them (decision B1-a: p4
// owns what a Pi is), run through P4Command.swift. Its answer is wire input, a trust boundary: version 1 only, a state
// p4 has no code for is `unknown` (the codes, not the text's words), a Pi without its data directory or with a name p4
// does not take (`Pi.isPiName`: the name goes into the cover's command) is left out and logged; a bad answer, or a run
// that failed, keeps the Pis before in the listing `failed` and is logged.  The default Pi is always listed, first: the
// app starts it (ERNDL-1198), and no other (decision A2). Its data directory is the one the app's start asks
// (`Pi.ID.presumedRoute`, LocalPi.swift), whatever p4 says, so its windows and its start reach the same Pi; its state
// is as p4 lists it, else `unknown`. Named Pis are listed, never started (decision A2).

import Foundation
import OSLog

/// This Mac's Pis.
@MainActor
@Observable
final class ThisMacSource: PiSource {
	/// "This Mac".
	var title: String { String(localized: "This Mac", bundle: .module) }

	private(set) var listing = PiListing.loading

	@ObservationIgnored private let p4: P4Command
	/// The app's home folder, whose Pis folder holds the default Pi.
	@ObservationIgnored private let home: URL

	/// How long `p4 list` may take: it asks each Pi's sockets, at most a few seconds each when one does not answer.
	static let deadline = Duration.seconds(10)

	/// This Mac's Pis as `p4` lists them, the default Pi in the home folder `home` (the app's) always among them.
	init(p4: P4Command, home: URL = .homeDirectory) {
		self.p4 = p4
		self.home = home
	}

	func refresh() async {
		do {
			let outcome = try await p4.run(["list", "--json"], deadline: Self.deadline)
			guard outcome.end == .exited(0) else {
				throw ListFailure.ended(outcome.end, line: outcome.lastErrorLine)
			}
			let listed = try await Self.read(outcome.output)
			listing = .loaded(Self.pis(listed, home: home))
			Logger.pis.info("This Mac: \(listed.count, privacy: .public) Pis listed")
		} catch {
			let why = String(describing: error)
			Logger.pis.error("This Mac: p4 list failed: \(why, privacy: .public)")
			let before = listing.pis
			listing = .failed(why: why, before.isEmpty ? Self.pis([], home: home) : before)
		}
	}

	/// A Pi as `p4 list --json` gives it.
	struct Listed: Equatable {
		let name: String
		let state: Pi.State
		let dataDirectory: URL
	}

	/// Why a list was not taken.
	enum ListFailure: Error, Equatable {
		/// p4 ended otherwise than with 0: how, and its last line on standard error.
		case ended(ChildEnd, line: String?)
		/// The answer is no JSON object of version 1 with its `pis`.
		case badAnswer
		/// The answer is of another version.
		case version(Int)
	}

	/// The Pis `p4 list --json` printed as `output`.
	///
	/// Its shape: `{ "v": 1, "pis": [{ "name", "state", "port", "dataDir", "error"? }] }`.
	///
	/// A trust boundary: another version or a malformed answer throws; a state p4 has no code for is `unknown`; a Pi
	/// without a name p4 takes, or without a data directory as an absolute path with no NUL, is left out (logged). Off
	/// the caller's actor (`@concurrent`): it parses up to `ChildProcess.outputLimit`.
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
					"This Mac: p4 listed \(name, privacy: .public) with no absolute data directory: left out")
				return nil
			}
			guard Pi.isPiName(name) else {
				Logger.pis.error("This Mac: p4 listed a Pi named \(name, privacy: .public), no Pi's name: left out")
				return nil
			}
			return Listed(
				name: name, state: pi.state.flatMap { states[$0] } ?? .unknown,
				dataDirectory: URL(filePath: path, directoryHint: .isDirectory))
		}
	}

	/// The states `p4 list --json` gives, by their codes (stable, unlike the text's words).
	///
	/// Something holding the Pi's channel that cannot be used leaves the Pi not answering: its server or its supervisor
	/// that does not answer, or a process that could not prove it is the Pi's (its server's socket, or its supervisor's
	/// pipe).
	nonisolated private static let states: [String: Pi.State] = [
		"running": .running, "starting": .starting, "stopped": .stopped, "notAnswering": .notAnswering,
		"supervisorNotAnswering": .notAnswering, "unproven": .notAnswering, "supervisorUnproven": .notAnswering,
		"unknown": .unknown,
	]

	/// The Pis of `listed`: the default Pi first, in the home folder `home`, its state as listed, else `unknown`; then
	/// the other Pis as listed, a name listed twice once.
	private static func pis(_ listed: [Listed], home: URL) -> [Pi] {
		var pis = [
			Pi(
				id: .defaultPi, name: Pi.defaultName,
				state: listed.first { $0.name == Pi.defaultName }?.state ?? .unknown,
				routes: [Pi.ID.defaultPi.presumedRoute(home: home)])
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
