// The Pi's sign-in in flight (SignInFlight.swift): a window needing one while one is under way joins it, the post run
// once; one that ended is gone before those waiting for it go on, so the next starts anew, also after a failure; a new
// one need not join one under way; another origin of the same data store has its own once the one under way ended,
// another Pi at once; the sign-in a flight gave is kept for the Pi's windows while one of them signs in or a flight
// runs, and forgotten after.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct SignInFlightTests {
	/// A data store of the test's own: the flights are the app's.
	private let pi = UUID()
	private let origin = URL(string: "http://127.0.0.1:8789")!

	/// A post that waits until `release` yields, counted in `posts`, then gives `redemption`.
	@MainActor private final class HeldPost {
		var posts = 0
		let (gate, open) = AsyncStream.makeStream(of: Void.self)

		func post(_ redemption: Redemption) -> @MainActor () async -> Redemption {
			{ [self] in
				posts += 1
				for await _ in gate { break }
				return redemption
			}
		}
	}

	@Test func aWindowNeedingASignInWhileOneIsUnderWayJoinsItThePostRunOnce() async {
		SignInFlights.join(pi)
		defer { SignInFlights.leave(pi) }
		let held = HeldPost()
		let first = SignInFlights.flight(pi, to: origin, post: held.post(.kept("token")))
		let second = SignInFlights.flight(pi, to: origin, post: held.post(.kept("other")))
		#expect(first.started && !second.started)
		held.open.yield()
		#expect(await first.outcome.value == .kept("token"))
		#expect(await second.outcome.value == .kept("token"))
		#expect(held.posts == 1)
		#expect(SignInFlights.kept[pi]?.token == "token" && SignInFlights.kept[pi]?.origin == origin)
	}

	@Test func aFlightThatEndedIsGoneBeforeItsWaitersGoOnAlsoAFailedOne() async {
		let failed = SignInFlights.flight(pi, to: origin) { .failed }
		#expect(await failed.outcome.value == .failed)
		let next = SignInFlights.flight(pi, to: origin) { .kept("token") }
		#expect(next.started, "a new flight, not the failed one")
		#expect(await next.outcome.value == .kept("token"))
	}

	@Test func aNewFlightNeedNotJoinTheOneUnderWay() async {
		let held = HeldPost()
		let first = SignInFlights.flight(pi, to: origin, post: held.post(.failed))
		let own = SignInFlights.flight(pi, to: origin, joining: false) { .kept("own") }
		#expect(first.started && own.started)
		held.open.yield()
		#expect(await first.outcome.value == .failed)
		#expect(await own.outcome.value == .kept("own"))
	}

	@Test func anotherOriginOfTheSameStoreHasAFlightOfItsOwnAfterTheOneUnderWayAnotherPiAtOnce() async {
		let held = HeldPost()
		var ran: [String] = []
		let first = SignInFlights.flight(pi, to: origin, post: held.post(.kept("token")))
		let restarted = SignInFlights.flight(pi, to: URL(string: "http://127.0.0.1:8790")!) {
			ran.append("restarted")
			return .kept("restarted")
		}
		let other = SignInFlights.flight(UUID(), to: origin) { .kept("other") }
		#expect(first.started && restarted.started && other.started)
		#expect(await other.outcome.value == .kept("other"), "another Pi's at once")
		#expect(ran.isEmpty, "a link asked for uses up the one before: after the post under way")
		held.open.yield()
		#expect(await first.outcome.value == .kept("token"))
		#expect(await restarted.outcome.value == .kept("restarted"))
	}

	@Test func theSignInAFlightGaveIsKeptWhileAWindowSignsInOrAFlightRunsAndForgottenAfter() async {
		SignInFlights.join(pi)
		let held = HeldPost()
		let flight = SignInFlights.flight(pi, to: origin, post: held.post(.kept("token")))
		// The window goes while its post runs: the post still gives the Pi's windows its sign-in.
		SignInFlights.leave(pi)
		SignInFlights.join(pi)
		held.open.yield()
		_ = await flight.outcome.value
		#expect(SignInFlights.kept[pi]?.token == "token", "a window still signs in")
		SignInFlights.leave(pi)
		#expect(SignInFlights.kept[pi] == nil, "no window signs in, no flight runs")
		let alone = SignInFlights.flight(pi, to: origin) { .kept("alone") }
		_ = await alone.outcome.value
		#expect(SignInFlights.kept[pi] == nil, "a flight with no window signing in keeps nothing after it")
	}
}
