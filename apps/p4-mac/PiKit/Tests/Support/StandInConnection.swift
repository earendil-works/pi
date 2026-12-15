// A Pi's connection the test answers (PiConnection.swift): the origin it gives (none: no Pi answers) and a fresh owner
// link for each ask, counted; the asks for either can be held until the test lets them go.

import Foundation

@testable import PiKit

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
	private var waiting: [CheckedContinuation<Void, Never>] = []

	/// Gives no origin until the test says.
	init(answer: URL? = nil) {
		self.answer = answer
	}

	@MainActor func origin() async throws -> URL {
		asks += 1
		if holdsAsks { await withCheckedContinuation { waiting.append($0) } }
		guard let answer else { throw NoPi() }
		return answer
	}

	/// The owner link it gives: `origin` with a fresh token, as p4's (`/_p4/sign-in/owner/#token-N`).
	@MainActor func signInLink(for origin: URL) async throws -> URL {
		linkAsks += 1
		if holdsLinks { await withCheckedContinuation { waiting.append($0) } }
		links += 1
		return URL(string: origin.absoluteString + "/_p4/sign-in/owner/#token-\(links)")!
	}

	/// Lets every ask waiting go on, and holds none from now on.
	func release() {
		holdsAsks = false
		holdsLinks = false
		for ask in waiting { ask.resume() }
		waiting = []
	}

	/// No Pi answers.
	struct NoPi: Error {}
}
