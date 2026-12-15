// The Pi's sign-in in flight (SignInFlight.swift): a window needing one while one is under way joins it, the post run
// once; one that ended is gone before those waiting for it go on, so the next starts anew, also after a failure; a
// window that saw a flight fail shares the next one; another origin of the same data store waits for the one under way,
// then has its own; another Pi starts at once; the sign-in a flight gave is kept for the Pi's windows while one of them
// signs in or a flight runs, and forgotten after.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct SignInFlightTests {
	/// A data store of the test's own: the flights are the app's.
	private let pi = UUID()
	private let origin = URL(string: "http://127.0.0.1:8789")!

	/// The outcome of what `taken` gives: its flight's, none for one the window may not join.
	private static func outcome(_ taken: SignInFlights.Taken) async -> Redemption? {
		switch taken {
		case .joined(let outcome), .started(let outcome): await outcome.value
		case .busy: nil
		}
	}

	/// Whether `taken` started a flight.
	private static func started(_ taken: SignInFlights.Taken) -> Bool {
		if case .started = taken { true } else { false }
	}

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
		guard case .started(let flight) = first, case .joined(flight) = second else {
			Issue.record("the second joins the first: \(first), \(second)")
			return
		}
		held.open.yield()
		#expect(await Self.outcome(first) == .kept("token"))
		#expect(await Self.outcome(second) == .kept("token"))
		#expect(held.posts == 1)
		#expect(SignInFlights.kept[pi]?.token == "token" && SignInFlights.kept[pi]?.origin == origin)
	}

	@Test func aFlightThatEndedIsGoneBeforeItsWaitersGoOnAlsoAFailedOne() async {
		let failed = SignInFlights.flight(pi, to: origin) { .failed }
		#expect(await Self.outcome(failed) == .failed)
		let next = SignInFlights.flight(pi, to: origin) { .kept("token") }
		#expect(Self.started(next), "a new flight, not the failed one")
		#expect(await Self.outcome(next) == .kept("token"))
	}

	@Test func theWindowsThatSawAFlightFailShareTheNextOne() async {
		let held = HeldPost()
		let failed = SignInFlights.flight(pi, to: origin) { .failed }
		_ = await Self.outcome(failed)
		let next = SignInFlights.flight(pi, to: origin, post: held.post(.kept("next")))
		let also = SignInFlights.flight(pi, to: origin) { .kept("own") }
		guard case .started(let flight) = next, case .joined(flight) = also else {
			Issue.record("one next flight, shared: \(next), \(also)")
			return
		}
		held.open.yield()
		#expect(await Self.outcome(also) == .kept("next"))
	}

	@Test func anotherOriginOfTheSameStoreWaitsForTheFlightUnderWayAnotherPiStartsAtOnce() async {
		let held = HeldPost()
		let first = SignInFlights.flight(pi, to: origin, post: held.post(.kept("token")))
		let restarted = SignInFlights.flight(pi, to: URL(string: "http://127.0.0.1:8790")!) { .kept("restarted") }
		let other = SignInFlights.flight(UUID(), to: origin) { .kept("other") }
		#expect(Self.started(first) && Self.started(other))
		guard case .busy(let before) = restarted else {
			Issue.record("waits: \(restarted)")
			return
		}
		#expect(await Self.outcome(other) == .kept("other"), "another Pi's at once")
		held.open.yield()
		#expect(await before.value == .kept("token"))
		let after = SignInFlights.flight(pi, to: URL(string: "http://127.0.0.1:8790")!) { .kept("restarted") }
		#expect(Self.started(after), "its own, once the one under way ended")
		#expect(await Self.outcome(after) == .kept("restarted"))
	}

	@Test func theSignInAFlightGaveIsKeptWhileAWindowSignsInOrAFlightRunsAndForgottenAfter() async {
		SignInFlights.join(pi)
		let held = HeldPost()
		let flight = SignInFlights.flight(pi, to: origin, post: held.post(.kept("token")))
		// The window goes while its post runs: the post still gives the Pi's windows its sign-in.
		SignInFlights.leave(pi)
		SignInFlights.join(pi)
		held.open.yield()
		_ = await Self.outcome(flight)
		#expect(SignInFlights.kept[pi]?.token == "token", "a window still signs in")
		SignInFlights.leave(pi)
		#expect(SignInFlights.kept[pi] == nil, "no window signs in, no flight runs")
		let alone = SignInFlights.flight(pi, to: origin) { .kept("alone") }
		_ = await Self.outcome(alone)
		#expect(SignInFlights.kept[pi] == nil, "a flight with no window signing in keeps nothing after it")
	}
}
