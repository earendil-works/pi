// This Mac's Pis (ThisMacSource.swift). `p4 list --json`'s answer read as wire input: version 1 only, every state p4
// gives by its code, one it has no code for (the text's words too) as unknown, a Pi without a name p4 takes or an
// absolute data directory (one with a NUL too) left out, an answer that is no JSON object or lacks its Pis refused. The
// source, on a payload the test makes (Support/StandInRuntime.swift) whose Node acts as `p4 list --json`: loading until
// its first answer; the default Pi always first, in the data directory the app's start asks, its state as listed, else
// unknown; the other Pis as listed, a name once; a failed run and a bad answer keep the Pis before in a failed listing,
// a good answer after loads; no p4 fails it with the default Pi listed. And the real p4 of this checkout, on a
// temporary home.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct ThisMacSourceTests {
	/// The listed Pis of `answer`.
	private static func read(_ answer: String) async throws -> [ThisMacSource.Listed] {
		try await ThisMacSource.read(Data(answer.utf8))
	}

	/// The answer listing `pis` (JSON objects), version 1.
	private static func answer(_ pis: String...) -> String {
		#"{"v":1,"pis":["# + pis.joined(separator: ",") + "]}"
	}

	/// A listed Pi named `name` in `/pis/<name>`, in `state`.
	private static func listed(_ name: String, _ state: Pi.State) -> ThisMacSource.Listed {
		.init(name: name, state: state, dataDirectory: URL(filePath: "/pis/\(name)", directoryHint: .isDirectory))
	}

	@Test func onlyVersion1IsRead() async throws {
		await #expect(throws: ThisMacSource.ListFailure.version(2)) { try await Self.read(#"{"v":2,"pis":[]}"#) }
		for answer in [#"{"pis":[]}"#, #"{"v":"1","pis":[]}"#, #"{"v":true,"pis":[]}"#] {
			await #expect(throws: ThisMacSource.ListFailure.badAnswer, "\(answer)") { try await Self.read(answer) }
		}
		#expect(try await Self.read(#"{"v":1,"pis":[]}"#) == [])
	}

	@Test(arguments: [
		("running", Pi.State.running), ("starting", .starting), ("stopped", .stopped), ("notAnswering", .notAnswering),
		("supervisorNotAnswering", .notAnswering), ("unproven", .notAnswering), ("supervisorUnproven", .notAnswering),
		("unknown", .unknown),
	])
	func everyStateP4GivesIsReadByItsCode(_ code: String, _ state: Pi.State) async throws {
		let answer = Self.answer(#"{"name":"dev","state":"\#(code)","port":null,"dataDir":"/pis/dev"}"#)
		#expect(try await Self.read(answer) == [Self.listed("dev", state)])
	}

	@Test func aStateP4HasNoCodeForIsUnknownItsTextsWordsToo() async throws {
		let answer = Self.answer(
			#"{"name":"dev","state":"sleeping","port":1,"dataDir":"/pis/dev"}"#,
			#"{"name":"test","port":null,"dataDir":"/pis/test","error":"p4: it failed"}"#,
			#"{"name":"words","state":"not answering","port":1,"dataDir":"/pis/words"}"#)
		#expect(
			try await Self.read(answer) == [
				Self.listed("dev", .unknown), Self.listed("test", .unknown), Self.listed("words", .unknown),
			])
	}

	@Test func aPiWithoutANameP4TakesOrAnAbsoluteDataDirectoryIsLeftOut() async throws {
		// A name p4 does not take would go into the cover's command.
		let answer = Self.answer(
			#"{"name":"dev","state":"running","port":1}"#,
			#"{"name":"rel","state":"running","port":1,"dataDir":"pis/rel"}"#,
			#"{"state":"running","port":1,"dataDir":"/pis/anon"}"#,
			#"{"name":"","state":"running","port":1,"dataDir":"/pis/empty"}"#,
			#"{"name":"_x","state":"running","port":1,"dataDir":"/pis/_x"}"#,
			#"{"name":"x; rm -rf ~","state":"running","port":1,"dataDir":"/pis/x"}"#,
			#"{"name":"\#(String(repeating: "a", count: 33))","state":"running","port":1,"dataDir":"/pis/long"}"#,
			#"{"name":"test","state":"stopped","port":null,"dataDir":"/pis/test"}"#)
		#expect(try await Self.read(answer) == [Self.listed("test", .stopped)])
	}

	@Test func aPiWhoseDataDirectoryHoldsANulIsLeftOut() async throws {
		// The file system's calls end a path at a NUL: `/tmp\0/other` is `/tmp`.
		let answer = Self.answer(
			#"{"name":"dev","state":"running","port":1,"dataDir":"/tmp\u0000/other"}"#,
			#"{"name":"test","state":"stopped","port":null,"dataDir":"/pis/test"}"#)
		#expect(try await Self.read(answer) == [Self.listed("test", .stopped)])
	}

	@Test func anAnswerThatIsNoJSONObjectOrLacksItsPisIsRefused() async throws {
		for answer in ["", "p4: no", "[]", #"{"v":1}"#, #"{"v":1,"pis":{}}"#, #"{"v":1,"pis":[1]}"#] {
			await #expect(throws: ThisMacSource.ListFailure.badAnswer, "\(answer)") { try await Self.read(answer) }
		}
	}

	/// The home folder the tests give the source: its default Pi is in `/home/Library/Application Support/Pi/Pis`.
	private static let home = URL(filePath: "/home", directoryHint: .isDirectory)

	/// The source on the payload of `fixture`.
	private static func source(_ fixture: StandInRuntime) -> ThisMacSource {
		ThisMacSource(
			p4: P4Command(.runtime(payload: fixture.payload, copies: RuntimeCopies(root: fixture.root))), home: home)
	}

	/// The default Pi in `state`, in the test's home folder.
	private static func defaultPi(_ state: Pi.State) -> Pi {
		Pi(
			id: .defaultPi, name: "default", state: state,
			routes: [
				.socket(
					dataDirectory: URL(
						filePath: "/home/Library/Application Support/Pi/Pis/default", directoryHint: .isDirectory))
			])
	}

	/// Has the stand-in p4 list `pis`.
	private static func list(_ fixture: StandInRuntime, _ pis: String...) throws {
		try Data((#"{"v":1,"pis":["# + pis.joined(separator: ",") + "]}").utf8).write(to: fixture.listing)
	}

	@Test func itIsLoadingUntilItsFirstAnswer() {
		let source = ThisMacSource(p4: P4Command(.none), home: Self.home)
		#expect(source.listing == .loading)
		#expect(source.title == "This Mac")
	}

	@Test func theDefaultPiComesFirstInItsStateThenTheOthersAsListedANameOnce() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		try Self.list(
			fixture, #"{"name":"dev","state":"running","port":5,"dataDir":"/pis/dev"}"#,
			#"{"name":"default","state":"stopped","port":8799,"dataDir":"/elsewhere/default"}"#,
			#"{"name":"test","state":"stopped","port":null,"dataDir":"/pis/test"}"#,
			#"{"name":"dev","state":"stopped","port":null,"dataDir":"/pis/dev2"}"#)
		let source = Self.source(fixture)
		await source.refresh()
		#expect(
			source.listing
				== .loaded([Self.defaultPi(.stopped), .standIn("dev", .running), .standIn("test", .stopped)]))
	}

	@Test func theDefaultPiIsListedAlsoWhenP4DoesNot() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		try Self.list(fixture, #"{"name":"dev","state":"running","port":5,"dataDir":"/pis/dev"}"#)
		let source = Self.source(fixture)
		await source.refresh()
		#expect(source.listing == .loaded([Self.defaultPi(.unknown), .standIn("dev", .running)]))
	}

	@Test func aFailedRunKeepsThePisBeforeInAFailedListingAGoodAnswerLoads() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		try Self.list(fixture, #"{"name":"dev","state":"running","port":5,"dataDir":"/pis/dev"}"#)
		let source = Self.source(fixture)
		await source.refresh()
		let before = source.listing.pis
		fixture.touch(fixture.fail)
		try Self.list(fixture)
		await source.refresh()
		guard case .failed(_, let kept) = source.listing else {
			Issue.record("a failed run fails the listing, not \(source.listing)")
			return
		}
		#expect(kept == before)
		try FileManager.default.removeItem(at: fixture.fail)
		await source.refresh()
		#expect(source.listing == .loaded([Self.defaultPi(.unknown)]))
	}

	@Test func aBadAnswerKeepsThePisBeforeInAFailedListing() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		try Self.list(fixture, #"{"name":"dev","state":"running","port":5,"dataDir":"/pis/dev"}"#)
		let source = Self.source(fixture)
		await source.refresh()
		let before = source.listing.pis
		try Data(#"{"v":2,"pis":[]}"#.utf8).write(to: fixture.listing)
		await source.refresh()
		#expect(source.listing == .failed(why: "\(ThisMacSource.ListFailure.version(2))", before))
	}

	@Test func withNoP4TheListingFailsWithTheDefaultPiListed() async {
		let source = ThisMacSource(p4: P4Command(.none), home: Self.home)
		await source.refresh()
		#expect(source.listing == .failed(why: "\(P4CommandError.noP4)", [Self.defaultPi(.unknown)]))
	}
}

/// The real p4 of this checkout, from source with `P4_NODE`, else the login shell's Node, on a temporary home: a Pi
/// that started once and stopped (its data folder holds `server/`, as p4 lists it), one running, and a folder of one
/// never started (left out).
@Suite(.timeLimit(.minutes(2))) @MainActor struct ThisMacSourceRealP4Tests {
	/// The environment p4 runs in, with the folder of `P4_NODE` first on its `PATH` when that is set.
	///
	/// CI sets `P4_NODE` to its pinned Node, which p4 accepts, as the UI tests take theirs; without it, the login
	/// shell's environment, as a Debug build reads it.
	private static let environment: @Sendable () async -> [String: String] = {
		var environment = ProcessInfo.processInfo.environment
		guard let node = environment["P4_NODE"] else { return await LoginEnvironment.read() }
		let folder = URL(filePath: node).deletingLastPathComponent().path
		environment["PATH"] = [folder, environment["PATH"]].compactMap(\.self).joined(separator: ":")
		return environment
	}

	@Test func theCheckoutsP4ListsTheHomesPis() async throws {
		let home = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: home) }
		let pis = Pi.pisFolder(home: home)
		/// The data directory of the Pi `name`, made private as p4 makes it.
		func data(_ name: String) throws -> URL {
			let folder = pis.appending(path: name, directoryHint: .isDirectory)
			try FileManager.default.createDirectory(
				at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
			return folder
		}
		let config = home.appending(path: ".config/pi/server/dev", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: config, withIntermediateDirectories: true)
		try Data(#"{"port":51234}"#.utf8).write(to: config.appending(path: "pi.json"))
		let dev = try data("dev")
		try FileManager.default.createDirectory(
			at: dev.appending(path: "server", directoryHint: .isDirectory), withIntermediateDirectories: false)
		_ = try data("never")
		let held = try HeldSocket(
			status: #"{"kind":"running","pid":4242,"workers":[],"port":51235,"version":"0.0.1","startedAt":1}"#,
			command: nil, in: try data("live"))
		defer { held.close() }
		let p4 = P4Command(.checkout(Checkout.root), home: home, environment: Self.environment)
		// p4's first start from source reads its whole module graph from a cold disk: on a CI runner that alone can
		// outlast the list's deadline (`ThisMacSource.deadline`, the app's). One start first, unbounded by it, so the
		// list's own run is what that deadline bounds.
		let warm = try await p4.run(["--version"], deadline: .seconds(90))
		#expect(warm.end == .exited(0), "p4 --version: \(warm.end), \(warm.lastErrorLine ?? "")")
		let source = ThisMacSource(p4: p4, home: home)
		await source.refresh()
		guard case .loaded(let listed) = source.listing else {
			Issue.record("p4 list --json answered: \(source.listing)")
			return
		}
		#expect(listed.map(\.id) == [.defaultPi, .local(name: "dev"), .local(name: "live")])
		#expect(listed.map(\.state) == [.unknown, .stopped, .running])
		#expect(
			listed.dropFirst().map(\.routes)
				== [dev, held.directory].map { [.socket(dataDirectory: piDataDirectory($0))] })
	}
}
