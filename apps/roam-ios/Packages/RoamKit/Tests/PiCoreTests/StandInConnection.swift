// A Pi's connection the test answers (PiConnection.swift): the origin it gives (none: no Pi answers) and a fresh owner
// link for each ask, counted; the asks for either can be held until the test lets them go. How the window waits before
// it asks again is the test's (every second by default, as for a Pi of this Mac); what keeps the Pi's access up runs
// until it is cancelled, counted (`keepingUp`); a navigation to a URL the test names (`lostAt`) loses the Pi at the
// route its `path` names.

import Foundation

@testable import PiCore

/// A Pi's connection the test answers.
@MainActor
final class StandInConnection: PiConnection {
	/// The origin it gives; none: no Pi answers.
	var answer: URL?
	/// How many times it was asked for the origin.
	private(set) var asks = 0
	/// How many owner links it was asked for, and how many it gave.
	private(set) var linkAsks = 0
	private(set) var links = 0
	/// Whether asks for the origin wait for the test (`release`).
	var holdsAsks = false
	/// Whether asks for a link wait for the test (`release`).
	var holdsLinks = false
	/// The asks waiting for the test.
	private var held: [CheckedContinuation<Void, Never>] = []
	/// How the window waits before it asks again.
	var waiting = PiWait.every(.seconds(1))
	/// How many `keepUp` run now, and how many started.
	private(set) var keepingUp = 0
	private(set) var keptUp = 0
	/// The path of a navigation that loses the Pi, if any.
	var lostAt: String?

	/// Gives no origin until the test says.
	init(answer: URL? = nil) {
		self.answer = answer
	}

	@MainActor func origin() async throws -> URL {
		asks += 1
		if holdsAsks { await withCheckedContinuation { held.append($0) } }
		guard let answer else { throw NoPi() }
		return answer
	}

	/// The owner link it gives: `origin` with a fresh token, as Pi Roam's (`/_pi-roam/sign-in/owner/#token-N`).
	@MainActor func signInLink(for origin: URL) async throws -> URL {
		linkAsks += 1
		if holdsLinks { await withCheckedContinuation { held.append($0) } }
		links += 1
		return URL(string: origin.absoluteString + "/_pi-roam/sign-in/owner/#token-\(links)")!
	}

	/// Runs until the task is cancelled, counted.
	@MainActor func keepUp() async {
		keepingUp += 1
		keptUp += 1
		defer { keepingUp -= 1 }
		while (try? await Task.sleep(for: .seconds(3600))) != nil {}
	}

	/// A loss for a navigation to `lostAt` on another origin than `origin`, at the route its `path` names.
	@MainActor func loss(at url: URL, from origin: URL) -> PiLoss? {
		guard let lostAt, url.path() == lostAt, !PageRoute.sameOrigin(url, origin) else { return nil }
		return PiLoss(route: URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value)
	}

	/// Lets every ask waiting go on, and holds none from now on.
	func release() {
		holdsAsks = false
		holdsLinks = false
		for ask in held { ask.resume() }
		held = []
	}

	/// No Pi answers.
	struct NoPi: Error {}
}
