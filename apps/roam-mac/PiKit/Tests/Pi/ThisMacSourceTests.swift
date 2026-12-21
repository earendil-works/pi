// This Mac's Pis (ThisMacSource.swift). `pi-roam list --json`'s answer read as wire input: version 1 only, every state
// Pi Roam gives by its code, one it has no code for (the text's words too) as unknown, a Pi without a name Pi Roam
// takes or an absolute data directory (one with a NUL too) left out, an answer that is no JSON object or lacks its Pis
// refused. The source, on a payload the test makes (Support/StandInRuntime.swift) whose Node acts as `pi-roam list
// --json`: loading until its first answer; the default Pi always first, in the data directory the app's start asks, its
// state as listed, else unknown; the other Pis as listed, a name once; a failed run and a bad answer keep the Pis
// before in a failed listing, a good answer after loads; no pi-roam fails it with the default Pi listed. Each Pi's
// Radius server id: a running Pi's as it says it (`radius-status`, a stand-in Pi, TestPi.swift), kept per data
// directory in the user defaults for it once stopped; one that says it has none forgotten, one that could not say
// keeping what was kept. A running Pi named by the name its owner gave it at Radius, from the same answer: its local
// name once it says it has none, kept while it could not say, its local name once it stopped and after. In a folder
// (the dev app's), a Pi's state read from `pi-roam status`'s exit and first line. And the real Pi Roam of this
// checkout, on a temporary home, in Pi Roam's own place and in a folder.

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
	func everyStatePiRoamGivesIsReadByItsCode(_ code: String, _ state: Pi.State) async throws {
		let answer = Self.answer(#"{"name":"dev","state":"\#(code)","port":null,"dataDir":"/pis/dev"}"#)
		#expect(try await Self.read(answer) == [Self.listed("dev", state)])
	}

	@Test func aStatePiRoamHasNoCodeForIsUnknownItsTextsWordsToo() async throws {
		let answer = Self.answer(
			#"{"name":"dev","state":"sleeping","port":1,"dataDir":"/pis/dev"}"#,
			#"{"name":"test","port":null,"dataDir":"/pis/test","error":"pi-roam: it failed"}"#,
			#"{"name":"words","state":"not answering","port":1,"dataDir":"/pis/words"}"#)
		#expect(
			try await Self.read(answer) == [
				Self.listed("dev", .unknown), Self.listed("test", .unknown), Self.listed("words", .unknown),
			])
	}

	@Test func aPiWithoutANamePiRoamTakesOrAnAbsoluteDataDirectoryIsLeftOut() async throws {
		// A name Pi Roam does not take would go into the cover's command.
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
		for answer in ["", "pi-roam: no", "[]", #"{"v":1}"#, #"{"v":1,"pis":{}}"#, #"{"v":1,"pis":[1]}"#] {
			await #expect(throws: ThisMacSource.ListFailure.badAnswer, "\(answer)") { try await Self.read(answer) }
		}
	}

	/// The place the tests give the source: Pi Roam's own in `/home`, its default Pi in
	/// `/home/Library/Application Support/Pi/pis`.
	private static let place = Pi.Place.of(folder: "Pi", home: URL(filePath: "/home", directoryHint: .isDirectory))

	/// The pi-roam of the payload of `fixture`.
	private static func roam(_ fixture: StandInRuntime) -> PiRoamCommand {
		PiRoamCommand(.runtime(payload: fixture.payload, copies: RuntimeCopies(root: fixture.root)))
	}

	/// The source on the payload of `fixture`.
	private static func source(_ fixture: StandInRuntime) -> ThisMacSource {
		ThisMacSource(roam: roam(fixture), place: place)
	}

	/// The default Pi in `state`, in the test's home folder.
	private static func defaultPi(_ state: Pi.State) -> Pi {
		Pi(
			id: .defaultPi, name: "default", state: state,
			routes: [
				.socket(
					dataDirectory: URL(
						filePath: "/home/Library/Application Support/Pi/pis/default", directoryHint: .isDirectory))
			])
	}

	/// Has the stand-in pi-roam list `pis`.
	private static func list(_ fixture: StandInRuntime, _ pis: String...) throws {
		try Data((#"{"v":1,"pis":["# + pis.joined(separator: ",") + "]}").utf8).write(to: fixture.listing)
	}

	@Test func itIsLoadingUntilItsFirstAnswer() {
		let source = ThisMacSource(roam: PiRoamCommand(.none), place: Self.place)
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

	@Test func theDefaultPiIsListedAlsoWhenPiRoamDoesNot() async throws {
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

	/// The answer of `radius-status` naming `server` and `name` (JSON: a string or null).
	private static func status(_ server: String, name: String = "null") -> String {
		TestPi.answered(#"{"status":"signedOut","problem":null,"server":\#(server),"name":\#(name),"settings":"/s"}"#)
	}

	@Test func aRunningPisRadiusServerIdIsAskedAndKeptForItOnceStopped() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let defaults = TestDefaults()
		defer { defaults.done() }
		let pi = try TestPi()
		defer { pi.close() }
		let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
		pi.answer("radius-status", with: Self.status(#""\#(server)""#))
		let directory = pi.dataDirectory.path(percentEncoded: false)
		/// The listing's `dev` once Pi Roam lists it in `state`.
		func dev(_ state: String) async throws -> Pi? {
			try Self.list(fixture, #"{"name":"dev","state":"\#(state)","port":5,"dataDir":"\#(directory)"}"#)
			let source = ThisMacSource(roam: Self.roam(fixture), place: Self.place, defaults: defaults.defaults)
			await source.refresh()
			return source.listing.pis.first { $0.name == "dev" }
		}
		#expect(try await dev("running")?.radiusServer == server)
		#expect(pi.channel.requests == [#"{"kind":"command","name":"radius-status"}"#])
		#expect(try await dev("stopped")?.radiusServer == server, "kept for it once stopped, in a new source too")
		#expect(pi.channel.requests.count == 1, "a stopped Pi is not asked")
		pi.stop()
		#expect(try await dev("running")?.radiusServer == server, "one that could not say keeps what was kept")
	}

	@Test func aPiThatSaysItHasNoRadiusServerIdIsForgotten() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let defaults = TestDefaults()
		defer { defaults.done() }
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("radius-status", with: Self.status(#""0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5""#))
		let directory = pi.dataDirectory.path(percentEncoded: false)
		try Self.list(fixture, #"{"name":"dev","state":"running","port":5,"dataDir":"\#(directory)"}"#)
		let source = ThisMacSource(roam: Self.roam(fixture), place: Self.place, defaults: defaults.defaults)
		await source.refresh()
		#expect(source.listing.pis.last?.radiusServer != nil)
		pi.answer("radius-status", with: Self.status("null"))
		await source.refresh()
		#expect(source.listing.pis.last?.radiusServer == nil)
		pi.answer("radius-status", with: nil)
		await source.refresh()
		#expect(source.listing.pis.last?.radiusServer == nil, "nothing kept to keep")
	}

	@Test func aRunningPiIsNamedByTheNameItsOwnerGaveItAtRadiusAPiThatDoesNotRunByPiRoams() async throws {
		let fixture = try StandInRuntime()
		defer { fixture.done() }
		let defaults = TestDefaults()
		defer { defaults.done() }
		let pi = try TestPi()
		defer { pi.close() }
		let directory = pi.dataDirectory.path(percentEncoded: false)
		let source = ThisMacSource(roam: Self.roam(fixture), place: Self.place, defaults: defaults.defaults)
		/// The name of the listing's `dev` once Pi Roam lists it in `state`.
		func dev(_ state: String) async throws -> String? {
			try Self.list(fixture, #"{"name":"dev","state":"\#(state)","port":5,"dataDir":"\#(directory)"}"#)
			await source.refresh()
			return source.listing.pis.first { $0.id == .local(name: "dev") }?.name
		}
		pi.answer("radius-status", with: Self.status("null", name: #""Studio""#))
		#expect(try await dev("running") == "Studio")
		pi.answer("radius-status", with: Self.status("null"))
		#expect(try await dev("running") == "dev", "one that says it has none: its local name")
		pi.answer("radius-status", with: Self.status("null", name: #""Desk""#))
		#expect(try await dev("running") == "Desk")
		pi.answer("radius-status", with: nil)
		#expect(try await dev("running") == "Desk", "one that could not say keeps its name")
		#expect(try await dev("stopped") == "dev", "a Pi that does not run: its local name")
		#expect(try await dev("running") == "dev", "dropped once it stopped")
	}

	@Test func withNoPiRoamTheListingFailsWithTheDefaultPiListed() async {
		let source = ThisMacSource(roam: PiRoamCommand(.none), place: Self.place)
		await source.refresh()
		#expect(source.listing == .failed(why: "\(PiRoamCommandError.noPiRoam)", [Self.defaultPi(.unknown)]))
	}

	@Test func inAFolderAPisStateIsWhatPiRoamStatusSays() {
		func state(_ end: ChildEnd, _ output: String) -> Pi.State {
			ThisMacSource.state(ofStatus: ChildOutcome(end: end, output: Data(output.utf8), errors: Data()))
		}
		#expect(state(.exited(0), "running\n  data directory  /d\n") == .running)
		#expect(state(.exited(1), "not running\n  data directory  /d\n") == .stopped)
		#expect(state(.exited(1), "starting\n  data directory  /d\n") == .starting)
		#expect(state(.exited(1), "not answering\n  data directory  /d\n") == .notAnswering)
		#expect(state(.exited(1), "supervisor not answering\n") == .notAnswering)
		#expect(state(.exited(1), "") == .unknown, "a refusal, on standard error")
		#expect(state(.exited(2), "running\n") == .unknown)
		#expect(state(.timedOut, "") == .unknown)
	}
}

/// The real Pi Roam of this checkout, from source with `PI_ROAM_NODE`, else the login shell's Node, on a temporary
/// home: a Pi that started once and stopped (its data folder holds `server/`, as Pi Roam lists it), one running, and a
/// folder of one never started (left out).
///
/// One test at a time, each run of pi-roam given `deadline`: a pi-roam from source on a loaded CI runner (Node's start,
/// its TypeScript stripped as it loads) outlasts the app's 10 s, more so with several at once (the folder's statuses;
/// CI saw `list` time out while the other test ran).
@Suite(.serialized, .timeLimit(.minutes(3))) @MainActor struct ThisMacSourceRealPiRoamTests {
	/// How long each run of pi-roam may take here: the app's runtime copy is built, this one runs from source.
	private static let deadline = Duration.seconds(60)

	/// The environment Pi Roam runs in, with the folder of `PI_ROAM_NODE` first on its `PATH` when that is set.
	///
	/// CI sets `PI_ROAM_NODE` to its pinned Node, which Pi Roam accepts, as the UI tests take theirs; without it, the
	/// login shell's environment, as a Debug build reads it.
	private static let environment: @Sendable () async -> [String: String] = {
		var environment = ProcessInfo.processInfo.environment
		guard let node = environment["PI_ROAM_NODE"] else { return await LoginEnvironment.read() }
		let folder = URL(filePath: node).deletingLastPathComponent().path
		environment["PATH"] = [folder, environment["PATH"]].compactMap(\.self).joined(separator: ":")
		return environment
	}

	@Test func theCheckoutsPiRoamListsTheHomesPis() async throws {
		let home = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: home) }
		let pis = Pi.pisFolder(home: home)
		/// The data directory of the Pi `name`, made private as Pi Roam makes it.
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
			status:
				#"{"kind":"running","pid":4242,"workers":[],"port":51235,"version":"0.0.1","startedAt":1,"failing":[]}"#,
			command: nil, in: try data("live"))
		defer { held.close() }
		let roam = try await Self.roam(home: home)
		let source = ThisMacSource(roam: roam, place: .of(folder: "Pi", home: home), deadline: Self.deadline)
		await source.refresh()
		guard case .loaded(let listed) = source.listing else {
			Issue.record("pi-roam list --json answered: \(source.listing)")
			return
		}
		#expect(listed.map(\.id) == [.defaultPi, .local(name: "dev"), .local(name: "live")])
		#expect(listed.map(\.state) == [.unknown, .stopped, .running])
		#expect(
			listed.dropFirst().map(\.routes)
				== [dev, held.directory].map { [.socket(dataDirectory: piDataDirectory($0))] })
	}

	@Test func inAFolderEachPiIsAskedItsStatusByItsDirectory() async throws {
		let home = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: home) }
		let place = Pi.Place.of(folder: "Pi Dev", home: home)
		/// The data directory of the Pi `name`, made private as Pi Roam makes it.
		func data(_ name: String) throws -> URL {
			let folder = place.dataDirectory(of: name)
			try FileManager.default.createDirectory(
				at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
			return folder
		}
		let dev = try data("dev")
		try FileManager.default.createDirectory(
			at: dev.appending(path: "server", directoryHint: .isDirectory), withIntermediateDirectories: false)
		_ = try data("never")
		_ = try data("Not-A-Name")
		let held = try HeldSocket(
			status:
				#"{"kind":"running","pid":4242,"workers":[],"port":51235,"version":"0.0.1","startedAt":1,"failing":[]}"#,
			command: nil, in: try data("live"))
		defer { held.close() }
		let source = ThisMacSource(roam: try await Self.roam(home: home), place: place, deadline: Self.deadline)
		await source.refresh()
		guard case .loaded(let listed) = source.listing else {
			Issue.record("pi-roam status answered: \(source.listing)")
			return
		}
		#expect(listed.map(\.id) == [.defaultPi, .local(name: "dev"), .local(name: "live")])
		#expect(listed.map(\.state) == [.unknown, .stopped, .running])
		#expect(
			listed.map(\.routes)
				== [place.dataDirectory(of: "default"), dev, held.directory].map { [.socket(dataDirectory: $0)] })
	}

	/// The checkout's pi-roam on the home folder `home`, run once first.
	///
	/// Pi Roam's first start from source reads its whole module graph from a cold disk: on a CI runner that alone can
	/// outlast the list's deadline (`deadline`). One start first, unbounded by it, so the list's own runs are what that
	/// deadline bounds.
	private static func roam(home: URL) async throws -> PiRoamCommand {
		let roam = PiRoamCommand(.checkout(Checkout.root), home: home, environment: Self.environment)
		let warm = try await roam.run(["--version"], deadline: .seconds(90))
		#expect(warm.end == .exited(0), "pi-roam --version: \(warm.end), \(warm.lastErrorLine ?? "")")
		return roam
	}
}
