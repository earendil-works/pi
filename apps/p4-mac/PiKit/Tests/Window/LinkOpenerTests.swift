// What a deep link naming a Pi's id and a route does (LinkOpener.swift), with the default Pi a stand-in (TestPi.swift,
// or a socket the test holds) answering `pi-look-up` and the app's side recorded (StandInLinkActions.swift): nothing
// acts before the launch's steps ran, a URL that is no deep link neither, which then opens nothing for its reason,
// asking nothing; a link waits for the launch's end, then the default Pi is asked about its id and route and its Pi's
// page opens at the link's route, at once on the answer: a Radius identity that a Pi of This Mac registered as, as the
// directory knows it, opens that Pi of This Mac; every other answer opens nothing, for its reason: another relay's (its
// Pi, reach or sign-in) as that relay's, not claimed, Radius out of reach, signed out, a default Pi without the command
// as one to update, an answer the app does not read (a kind the app does not know, as `noAccess`) with why. A burst of
// links is handled one at a time in arrival order, the latest given last, and a link that failed once a later one had
// come is superseded; an opener no one holds while it waits for links goes. The link waits while the app's start of the
// default Pi runs, asks once it started, and opens nothing once it failed; a start that has nothing to start (a Debug
// build), a default Pi left switched off, and one the app attached to whose socket went or fell silent, are a default
// Pi not running, the socket deciding, not the start's end: one started in Terminal afterwards answers the next link; a
// default Pi that answers it still starts is that. Each wait follows the state it waits for.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct LinkOpenerTests {
	/// A Radius server id.
	nonisolated private static let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
	/// The Radius identity of the links' Pi.
	private static let named = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org-1", server: server)
	/// The answer naming `named`.
	nonisolated private static let found =
		#"{"kind":"pi","relay":"pi.radius","pi":{"gateway":"https://radius.pi.dev","organization":"org-1","#
		+ #""server":"\#(server)"}}"#

	/// The page a link naming `named` at `/w/one?tab=2` opens.
	private static let page = LinkedPage(pi: named, route: "/w/one?tab=2")

	/// The deep link naming the Pi `server` at `route`.
	nonisolated private static func url(_ route: String = "/w/one?tab=2") -> URL {
		URL(string: "\(StandInLinkActions.scheme)://open/\(server)\(route)")!
	}

	/// A deep link with an id that is no Pi id.
	nonisolated private static let malformed = URL(string: "\(StandInLinkActions.scheme)://open/pi~1/w")!

	/// A link opener and what it works with.
	@MainActor struct Fixture {
		let opener: LinkOpener
		/// The default Pi's start.
		let defaultPi: LocalPi
		/// The directory of Pis.
		let directory: PiDirectory
		/// What the links did.
		let links = StandInLinkActions()

		/// An opener asking the default Pi in `dataDirectory` (started from the payload of `runtime`, none: it starts
		/// none), finding the Pis in `directory` (none: an empty one, launched).
		init(asking dataDirectory: URL, runtime: StandInRuntime? = nil, directory: PiDirectory? = nil) {
			// Without a payload no copy is made.
			defaultPi = LocalPi(
				dataDirectory: dataDirectory, payload: runtime?.payload,
				copies: RuntimeCopies(root: runtime?.root ?? dataDirectory.appending(path: "copies")),
				environment: { ["PATH": "/usr/bin:/bin"] })
			self.directory =
				directory
				?? {
					let empty = PiDirectory(sources: [])
					empty.launched()
					return empty
				}()
			opener = LinkOpener(
				defaultPi: defaultPi, directory: self.directory, scheme: StandInLinkActions.scheme,
				actions: links.actions)
		}

		/// What the deep link `url` (by default the one naming `server` at `/w/one?tab=2`) does, once it did it.
		func outcome(of url: URL = url()) async throws -> StandInLinkActions.Did? {
			let before = links.did.count
			opener.receive([url])
			try await until("the link handled") { links.did.count > before }
			return links.did.last
		}
	}

	/// The `pi-look-up` requests the default Pi `pi` read.
	private static func lookUps(_ pi: TestPi) -> [String] {
		pi.channel.requests.filter { $0.contains(#""name":"pi-look-up""#) }
	}

	@Test func `nothing acts before the launch's steps ran, a URL that is no deep link neither`() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("pi-look-up", with: TestPi.answered(Self.found))
		let fixture = Fixture(asking: pi.dataDirectory, directory: PiDirectory(sources: []))
		fixture.opener.receive([Self.malformed])
		// The link's task runs as far as it goes before the launch's end: a refusal would be told now.
		for _ in 0..<10 { await Task.yield() }
		#expect(fixture.links.did.isEmpty)
		fixture.defaultPi.startAsked()
		fixture.directory.launched()
		try await until("handled") { fixture.links.did == [.openedNothing(.refused("not a Pi id"))] }
		// Then a link of a Pi: its page opens, asked about by its id and route.
		#expect(try await fixture.outcome() == .opened(Self.page))
		#expect(
			Self.lookUps(pi).count == 1
				&& Self.lookUps(pi)[0].contains(#""pi":"\#(Self.server)","route":"/w/one?tab=2""#))
	}

	@Test func `a URL that is no deep link opens nothing for its reason, asking nothing`() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let fixture = Fixture(asking: pi.dataDirectory)
		fixture.defaultPi.startAsked()
		#expect(
			try await fixture.outcome(of: Self.malformed)
				== .openedNothing(.refused("not a Pi id")))
		#expect(Self.lookUps(pi).isEmpty)
	}

	@Test func `a Radius identity a Pi of This Mac registered as opens that Pi of This Mac, as the directory knows it`()
		async throws
	{
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("pi-look-up", with: TestPi.answered(Self.found))
		var studio = Pi.standIn("studio")
		studio.radiusServer = Self.server
		let own = Pi(id: Self.named, name: "studio", state: .running, routes: [Self.named.presumedRoute()])
		let directory = PiDirectory(sources: [StandInSource(.loaded([studio, own]))])
		directory.launched()
		let fixture = Fixture(asking: pi.dataDirectory, directory: directory)
		fixture.defaultPi.startAsked()
		#expect(try await fixture.outcome() == .opened(LinkedPage(pi: .local(name: "studio"), route: "/w/one?tab=2")))
	}

	/// An answer of the default Pi's (none: it has no `pi-look-up`) and the reason the link then opens nothing.
	struct Failed: Sendable, CustomTestStringConvertible {
		let answer: String?
		let reason: LinkFailure

		var testDescription: String { answer ?? "no command" }
	}

	@Test(arguments: [
		Failed(answer: #"{"kind":"pi","relay":"pi.example","pi":{}}"#, reason: .otherRelay("pi.example")),
		// Another relay's sign-in or reach is never Radius's.
		Failed(answer: #"{"kind":"signedOut","relay":"pi.example"}"#, reason: .otherRelay("pi.example")),
		Failed(answer: #"{"kind":"unreachable","relay":"pi.example"}"#, reason: .otherRelay("pi.example")),
		Failed(answer: #"{"kind":"notClaimed"}"#, reason: .notClaimed),
		Failed(answer: #"{"kind":"unreachable","relay":"pi.radius"}"#, reason: .unreachable),
		Failed(answer: #"{"kind":"signedOut","relay":"pi.radius"}"#, reason: .signedOut),
		Failed(
			answer: #"{"kind":"noAccess","relay":"pi.radius"}"#,
			reason: .unreadable(#"unexpected("pi-look-up answered noAccess")"#)),
		Failed(
			answer: #"{"kind":"pi","relay":"pi.radius"}"#,
			reason: .unreadable(#"unexpected("pi-look-up named no Radius Pi")"#)),
		Failed(answer: nil, reason: .outdated),
	])
	func `every other answer opens nothing, for its reason`(_ case: Failed) async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("pi-look-up", with: `case`.answer.map(TestPi.answered))
		let fixture = Fixture(asking: pi.dataDirectory)
		fixture.defaultPi.startAsked()
		#expect(try await fixture.outcome() == .openedNothing(`case`.reason))
	}

	/// A default Pi that answers each link's look-up for its route: `/last` names the links' Pi, any other none; its
	/// status is a running Pi's.
	private static func routedPi() throws -> HeldSocket {
		let running = #"{"kind":"running","pid":1,"workers":[],"port":1,"version":"0","startedAt":1,"failing":[]}"#
		let found = TestPi.answered(Self.found)
		let notClaimed = TestPi.answered(#"{"kind":"notClaimed"}"#)
		return try HeldSocket { request in
			guard request.contains("pi-look-up") else { return running }
			return request.contains(#""route":"/last""#) ? found : notClaimed
		}
	}

	@Test func `a burst of links is handled in arrival order, and one that failed once a later one came is superseded`()
		async throws
	{
		let pi = try Self.routedPi()
		defer { pi.close() }
		let fixture = Fixture(asking: pi.directory)
		fixture.defaultPi.startAsked()
		let routes = (1...20).map { "/w/\($0)" } + ["/last"]
		fixture.opener.receive(routes.map { Self.url($0) })
		let last = LinkedPage(pi: Self.named, route: "/last")
		try await until("the last opened") { fixture.links.did.contains(.opened(last)) }
		#expect(fixture.links.did == Array(repeating: .openedNothing(.superseded), count: 20) + [.opened(last)])
		// One at a time, in their order: each asked once the one before was handled.
		#expect(
			pi.requests.filter { $0.contains("pi-look-up") }
				== routes.map {
					#"{"args":{"pi":"\#(Self.server)","route":"\#($0)"},"kind":"command","name":"pi-look-up"}"#
				})
	}

	@Test func `an opener no one holds while it waits for links goes`() async throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		weak var gone: LinkOpener?
		do {
			let fixture = Fixture(asking: folder)
			gone = fixture.opener
		}
		#expect(gone == nil)
	}

	@Test func `a link waits while the start of the default Pi runs, and asks once it started`() async throws {
		let runtime = try StandInRuntime()
		defer { runtime.done() }
		runtime.touch(runtime.hold)
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let fixture = Fixture(asking: folder, runtime: runtime)
		fixture.defaultPi.startAsked()
		try await until("pi-roam start runs") { fixture.defaultPi.state == .starting }
		fixture.opener.receive([Self.url()])
		// The default Pi comes while the start runs, as `pi-roam start` would bring it.
		let answer = TestPi.answered(Self.found)
		let held = try HeldSocket(in: folder) { _ in answer }
		defer { held.close() }
		#expect(held.requests.isEmpty, "not asked while the start runs")
		try FileManager.default.removeItem(at: runtime.hold)
		try await until("opened") { fixture.links.did == [.opened(Self.page)] }
		#expect(fixture.defaultPi.state == .started)
	}

	@Test func `a link waiting for a start that fails opens nothing, the default Pi not running`() async throws {
		let runtime = try StandInRuntime()
		defer { runtime.done() }
		runtime.touch(runtime.hold)
		runtime.touch(runtime.fail)
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		let fixture = Fixture(asking: folder, runtime: runtime)
		fixture.defaultPi.startAsked()
		try await until("pi-roam start runs") { fixture.defaultPi.state == .starting }
		fixture.opener.receive([Self.url()])
		try FileManager.default.removeItem(at: runtime.hold)
		try await until("handled") { fixture.links.did == [.openedNothing(.notRunning)] }
		guard case .failed = fixture.defaultPi.state else {
			Issue.record("the start did not fail: \(fixture.defaultPi.state)")
			return
		}
	}

	@Test func `a default Pi the app does not start opens nothing at once, not running`() async throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		// A build without a runtime: nothing answers, nothing starts.
		let debug = Fixture(asking: folder)
		debug.defaultPi.startAsked()
		#expect(try await debug.outcome() == .openedNothing(.notRunning))
		#expect(debug.defaultPi.state == .unavailable)
		// A default Pi left switched off, in a build that starts Pis.
		let runtime = try StandInRuntime()
		defer { runtime.done() }
		let switchedOff = Fixture(asking: folder, runtime: runtime)
		switchedOff.defaultPi.leftOff()
		#expect(try await switchedOff.outcome() == .openedNothing(.notRunning))
	}

	@Test func `a default Pi started in Terminal after the app's start ended answers the next link`() async throws {
		let folder = try temporaryDirectory()
		defer { try? FileManager.default.removeItem(at: folder) }
		// A build without a runtime: nothing answers, nothing starts.
		let fixture = Fixture(asking: folder)
		fixture.defaultPi.startAsked()
		#expect(try await fixture.outcome() == .openedNothing(.notRunning))
		// The person starts it in Terminal and opens the link again.
		let answer = TestPi.answered(Self.found)
		let held = try HeldSocket(in: folder) { _ in answer }
		defer { held.close() }
		#expect(try await fixture.outcome() == .opened(Self.page))
		#expect(fixture.defaultPi.state == .unavailable, "nothing started")
	}

	@Test func `a default Pi the app attached to whose socket fell silent or went does not run`() async throws {
		let pi = try TestPi()
		let fixture = Fixture(asking: pi.dataDirectory)
		fixture.defaultPi.startAsked()
		try await until("attached") { fixture.defaultPi.state == .attached }
		pi.silenceNextChannelRequest()
		#expect(try await fixture.outcome() == .openedNothing(.notRunning), "silent")
		pi.close()
		#expect(try await fixture.outcome() == .openedNothing(.notRunning), "gone")
	}

	@Test func `a default Pi answering it still starts opens nothing`() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer("pi-look-up", with: TestPi.answered(Self.found))
		let fixture = Fixture(asking: pi.dataDirectory)
		fixture.defaultPi.startAsked()
		try await until("attached") { fixture.defaultPi.state == .attached }
		// Started elsewhere (Terminal), its plugins loading: the app cannot know when they are.
		pi.answerStarting(true)
		#expect(try await fixture.outcome() == .openedNothing(.starting))
	}
}
