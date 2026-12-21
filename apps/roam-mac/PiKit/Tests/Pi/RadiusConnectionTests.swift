// How a window reaches a Pi of the Radius account (RadiusConnection.swift), through a stand-in default Pi
// (TestPi.swift) listing it (`radius-pis`) and answering `radius-open` with a grant on a stand-in Radius origin
// (StandInRadiusOrigin.swift): only a Pi the account lists online is granted, the grant exchanged without its path, as
// a tab's own load, for the origin's view cookie, which goes into the Pi's store, and the grant's origin is the Pi's; a
// Pi offline or unknown, one the account (or another account) does not list, no grant (signed out, not enabled, not
// found, a default Pi without the commands or not running) and a refused exchange give no origin and no cookie; its
// sign-in is Pi Roam's `radius` sign-in on that origin; `radius-open`, for a grant and for each renewal, names the Pi's
// organization unless the account lists it as its own, also for a connection made from its identity alone; a Pi that
// gave none is waited for backing off from 5 s to a minute; the view cookie is renewed every 6 hours, 5 minutes after a
// failure, until the page's task ends; a navigation to the gateway's `/pi/forward` off the Pi's origin is the Pi lost,
// at the route its `path` names if it is one of the Pi's pages.

import Foundation
import Synchronization
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct RadiusConnectionTests {
	/// The Pi's Radius server id.
	private static let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"

	/// The cookies a connection put into the Pi's store, as `name=value`.
	private final class Jar: ViewCookieJar {
		private let cookies = Mutex<[String]>([])

		var all: [String] { cookies.withLock { $0 } }

		func set(_ cookie: HTTPCookie) async {
			let set = "\(cookie.name)=\(cookie.value) for \(cookie.domain)"
			cookies.withLock { $0.append(set) }
		}
	}

	/// The connection to the Pi of the account `org` at `https://radius.example` through `pi`, its cookies going into
	/// `jar`, renewed on `clock`; `pi` lists the Pi online.
	private static func connection(
		_ pi: TestPi, _ jar: Jar, clock: any Clock<Duration> = ContinuousClock()
	) -> RadiusConnection {
		pi.answer("radius-pis", with: StandInRadiusOrigin.listing([(server, "online")]))
		return RadiusConnection(
			channel: CommandChannel(dataDirectory: pi.dataDirectory), gateway: "https://radius.example",
			organization: "org", server: server, cookies: jar, clock: clock)
	}

	@Test func aGrantExchangedWithoutItsPathPutsTheViewCookieIntoThePisStoreItsOriginThePis() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let origin = try StandInRadiusOrigin()
		defer { origin.close() }
		pi.answer("radius-open", with: origin.grantAnswer)
		let jar = Jar()
		#expect(try await Self.connection(pi, jar).origin() == origin.origin)
		#expect(
			pi.channel.requests == [
				#"{"kind":"command","name":"radius-pis"}"#,
				#"{"args":{"path":"/","server":"\#(Self.server)"},"kind":"command","name":"radius-open"}"#,
			])
		#expect(origin.grants == ["/__grant?token=g navigate document none"], "without its path, as a tab's own load")
		#expect(jar.all == ["rdtun_view=view-1 for 127.0.0.1"])
	}

	@Test func radiusOpenNamesThePisOrganizationUnlessTheAccountListsItAsItsOwn() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let origin = try StandInRadiusOrigin()
		defer { origin.close() }
		pi.answer("radius-open", with: origin.grantAnswer)
		// Radius keeps a server id unique only within an organization: the account's own Pi and one shared with it
		// from another organization have the same.
		let shared = #"{"server":"\#(Self.server)","status":"online","hostBridge":true,"shared":true,"#
		pi.answer(
			"radius-pis",
			with: TestPi.answered(
				#"{"kind":"pis","gateway":"https://radius.example","organization":{"id":"org","name":"Org"},"#
					+ #""pis":[{"server":"\#(Self.server)","status":"online","hostBridge":true},"#
					+ #"\#(shared)"organization":{"id":"org-2","name":"Beta"}}]}"#))
		let open = { (organization: String?) in
			let named = organization.map { #""organization":"\#($0)","# } ?? ""
			return #"{"args":{\#(named)"path":"/","server":"\#(Self.server)"},"kind":"command","name":"radius-open"}"#
		}
		let jar = Jar()
		let clock = ManualClock()
		// As a window restored on its identity before the directory listed it makes it: its identity alone.
		let connection = { (organization: String) in
			RadiusConnection(
				channel: CommandChannel(dataDirectory: pi.dataDirectory), gateway: "https://radius.example",
				organization: organization, server: Self.server, cookies: jar, clock: clock)
		}
		#expect(try await connection("org-2").origin() == origin.origin)
		#expect(pi.channel.requests.last == open("org-2"), "the shared Pi in its organization")
		#expect(try await connection("org").origin() == origin.origin)
		#expect(pi.channel.requests.last == open(nil), "the account's own without, as older default Pis take none")
		let keeping = Task { await connection("org-2").keepUp() }
		try await until("it waits") { clock.sleeping == 1 }
		clock.advance(by: ViewCookie.renewEvery)
		try await until("renewed") { origin.grants.count == 3 && clock.sleeping == 1 }
		#expect(pi.channel.requests.last == open("org-2"), "its renewal in its organization too")
		keeping.cancel()
		await keeping.value
	}

	@Test func onlyAPiTheAccountListsOnlineIsGranted() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let origin = try StandInRadiusOrigin()
		defer { origin.close() }
		pi.answer("radius-open", with: origin.grantAnswer)
		let jar = Jar()
		let connection = Self.connection(pi, jar)
		for (status, refusal) in [("offline", RadiusConnection.Refusal.offline), ("unknown", .unknown)] {
			pi.answer("radius-pis", with: StandInRadiusOrigin.listing([(Self.server, status)]))
			await #expect(throws: refusal, "\(status)") { try await connection.origin() }
		}
		pi.answer("radius-pis", with: StandInRadiusOrigin.listing([("1c6a3d4f-2b3c-4d4e-9fa0-b1c2d3e4f5a6", "online")]))
		await #expect(throws: RadiusConnection.Refusal.notListed) { try await connection.origin() }
		let otherAccount = RadiusConnection(
			channel: connection.channel, gateway: "https://radius.example", organization: "other", server: Self.server,
			cookies: jar)
		pi.answer("radius-pis", with: StandInRadiusOrigin.listing([(Self.server, "online")]))
		await #expect(throws: RadiusConnection.Refusal.notListed, "another account signed in now") {
			try await otherAccount.origin()
		}
		for (answer, refusal) in [("signedOut", RadiusConnection.Refusal.signedOut), ("notEnabled", .notEnabled)] {
			pi.answer("radius-pis", with: TestPi.answered(#"{"kind":"\#(answer)"}"#))
			await #expect(throws: refusal) { try await connection.origin() }
		}
		#expect(origin.grants.isEmpty && jar.all.isEmpty, "no grant asked for")
		#expect(!pi.channel.requests.contains { $0.contains("radius-open") })
	}

	@Test func noGrantGivesNoOriginAndNoCookie() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let jar = Jar()
		let connection = Self.connection(pi, jar)
		for (answer, refusal) in [
			("signedOut", RadiusConnection.Refusal.signedOut), ("notEnabled", .notEnabled), ("notFound", .notFound),
		] {
			pi.answer("radius-open", with: TestPi.answered(#"{"kind":"\#(answer)"}"#))
			await #expect(throws: refusal) { try await connection.origin() }
		}
		pi.answer("radius-pis", with: nil)
		await #expect(throws: CommandChannelError.unknownCommand("radius-pis"), "an older default Pi") {
			try await connection.origin()
		}
		pi.stop()
		await #expect(throws: CommandChannelError.noPi, "the default Pi not running") { try await connection.origin() }
		#expect(jar.all.isEmpty)
	}

	@Test func aRefusedExchangeGivesNoOriginAndNoCookie() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let origin = try StandInRadiusOrigin()
		defer { origin.close() }
		pi.answer("radius-open", with: origin.grantAnswer)
		origin.refuseGrants(true)
		let jar = Jar()
		await #expect(throws: ViewCookie.Failure.refused(500)) { try await Self.connection(pi, jar).origin() }
		#expect(jar.all.isEmpty)
	}

	@Test func itsSignInIsPiRoamsRadiusSignInOnThePisOriginAndAPiThatGaveNoneIsWaitedForBackingOff() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let connection = Self.connection(pi, Jar())
		let origin = URL(string: "https://abc.rdtun.com")!
		#expect(
			try await connection.signInLink(for: origin)
				== URL(string: "https://abc.rdtun.com/_pi-roam/sign-in/radius/"))
		#expect(connection.waiting == .backingOff(first: .seconds(5), cap: .seconds(60)))
	}

	@Test func theViewCookieIsRenewedEvery6Hours5MinutesAfterAFailureUntilThePagesTaskEnds() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let origin = try StandInRadiusOrigin()
		defer { origin.close() }
		pi.answer("radius-open", with: origin.grantAnswer)
		let jar = Jar()
		let clock = ManualClock()
		let keeping = Task { await Self.connection(pi, jar, clock: clock).keepUp() }
		try await until("it waits") { clock.sleeping == 1 }
		clock.advance(by: .seconds(6 * 60 * 60 - 1))
		try await Task.sleep(for: .milliseconds(100))
		#expect(origin.grants.isEmpty, "not before 6 hours")
		clock.advance(by: .seconds(1))
		try await until("renewed") { jar.all == ["rdtun_view=view-1 for 127.0.0.1"] && clock.sleeping == 1 }
		origin.refuseGrants(true)
		clock.advance(by: .seconds(6 * 60 * 60))
		try await until("its renewal failed") { origin.grants.count == 2 && clock.sleeping == 1 }
		origin.refuseGrants(false)
		clock.advance(by: .seconds(5 * 60 - 1))
		try await Task.sleep(for: .milliseconds(100))
		#expect(origin.grants.count == 2, "not before 5 minutes")
		clock.advance(by: .seconds(1))
		try await until("renewed again") { jar.all.count == 2 && clock.sleeping == 1 }
		#expect(pi.pages.isEmpty, "no page loaded")
		keeping.cancel()
		await keeping.value
		#expect(clock.sleeping == 0, "it ended with the page's task")
	}

	@Test func aNavigationToTheGatewaysForwardOffThePisOriginIsThePiLostAtTheRouteItNames() throws {
		let pi = try TestPi()
		defer { pi.close() }
		let connection = Self.connection(pi, Jar())
		let origin = URL(string: "https://abc.rdtun.com")!
		let loss = { (url: String) in connection.loss(at: URL(string: url)!, from: origin) }
		#expect(loss("https://radius.pi.dev/pi/forward?path=%2Fw%2Fpi%3Ftab%3D2") == PiLoss(route: "/w/pi?tab=2"))
		#expect(loss("https://radius.pi.dev/pi/forward") == PiLoss(route: nil))
		#expect(loss("https://radius.pi.dev/pi/forward?path=%2F_pi-roam%2Fsigned-in") == PiLoss(route: nil), "no page")
		#expect(loss("https://radius.pi.dev/pi/forward?path=https%3A%2F%2Felsewhere") == PiLoss(route: nil), "no route")
		#expect(loss("https://abc.rdtun.com/pi/forward?path=%2F") == nil, "the Pi's own page")
		#expect(loss("https://radius.pi.dev/pi/other") == nil)
	}
}
