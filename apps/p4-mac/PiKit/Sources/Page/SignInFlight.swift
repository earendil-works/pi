// The windows of one Pi signing in at the same time (ERNDL-1474, the `redeem` effect; ERNDL-1693, decision D4b): one
// sign-in in flight per Pi, which its windows share ("single flight"). Each new owner link uses up the one before, so
// two windows redeeming at once would spend each other's links, and one would be refused twice (Opus, review round 37).
// So the first window of a Pi (by its data store) that needs a sign-in asks for a link and posts it; the windows that
// need one meanwhile wait for that same post and keep the sign-in it gave in their own documents; once the one they
// waited for failed, they share one more (the first of them starts it), each window retrying once. A window waiting
// holds nothing in the flight: one switched away goes at once, its model and page with it, no cancellation needed; the
// window that starts one holds only the Pi's connection while it asks for the link, and itself, its page with it, only
// once it posts it; a post sent finishes, with the page that posted it. A Pi's flights run one at a time, also to
// another origin (the Pi started again on another port): a link asked for uses up the one before; a window waits for
// the one under way holding nothing, then asks again.
//
// The sign-in a flight gave last, or a window found valid, is kept for the Pi's windows signing in meanwhile: a
// window's copy of the origin's storage may not have it yet (WebKit hands a change to the other web content processes
// later; Astra, review round 39); a window checks it with the Pi before it uses it. It is kept while a window of the Pi
// signs in or a flight runs (a post under way ends even if its window went: Astra, review round 40), no longer: a
// window signing in later, after a sign-out say, finds none.

import Foundation

/// The sign-ins in flight, one per Pi, and the sign-in each Pi gave last.
@MainActor
enum SignInFlights {
	/// A Pi's sign-in in flight: the origin it signs in to, its number and its post's outcome.
	private struct Flight {
		let origin: URL
		let number: Int
		let outcome: Task<Redemption, Never>
	}

	/// The flights under way, by data store.
	private static var flights: [UUID: Flight] = [:]
	/// How many flights started, which numbers each: a flight ends only its own entry.
	private static var numbered = 0
	/// How many windows of each Pi sign in.
	private static var signing: [UUID: Int] = [:]

	/// The sign-in the Pi with each data store last gave or a window found valid, and the origin it is a sign-in of: a
	/// Pi started again on another port has the same data store, not the same sign-in (Astra, review round 38).
	static var kept: [UUID: (origin: URL, token: String)] = [:]

	/// What a window needing a sign-in gets of its Pi's flights.
	enum Taken {
		/// The flight under way to the same origin, joined, and its number.
		case joined(Task<Redemption, Never>, number: Int)
		/// A new flight, running the window's post, and its number.
		case started(Task<Redemption, Never>, number: Int)
		/// A flight under way the window may not join (to another origin, or the one it saw fail): it waits for its
		/// end, holding nothing, then asks again.
		case busy(Task<Redemption, Never>)
	}

	/// The flight of the Pi with data store `id` to `origin`: the one under way, joined, unless it is the one numbered
	/// `failed` (which the window waited for and saw fail) or goes to another origin, which the window waits for
	/// instead (one post at a time per data store: a link asked for uses up the one before); else a new one running
	/// `post`.
	///
	/// A flight is gone once it ended, before those waiting for it go on. A sign-in it gave is `kept`.
	static func flight(
		_ id: UUID, to origin: URL, excluding failed: Int? = nil, post: @escaping @MainActor () async -> Redemption
	) -> Taken {
		if let flight = flights[id] {
			guard flight.origin == origin, flight.number != failed else { return .busy(flight.outcome) }
			return .joined(flight.outcome, number: flight.number)
		}
		numbered += 1
		let number = numbered
		let outcome = Task { () -> Redemption in
			let redemption = await post()
			if flights[id]?.number == number { flights[id] = nil }
			if case .kept(let token) = redemption { kept[id] = (origin, token) }
			endIfIdle(id)
			return redemption
		}
		flights[id] = Flight(origin: origin, number: number, outcome: outcome)
		return .started(outcome, number: number)
	}

	/// A window of the Pi with data store `id` starts signing in.
	static func join(_ id: UUID) {
		signing[id, default: 0] += 1
	}

	/// A window of the Pi with data store `id` stops signing in.
	static func leave(_ id: UUID) {
		let left = (signing[id] ?? 1) - 1
		signing[id] = left > 0 ? left : nil
		endIfIdle(id)
	}

	/// Forgets the Pi's kept sign-in once no window of it signs in and no flight of it runs.
	private static func endIfIdle(_ id: UUID) {
		guard signing[id] == nil, flights[id] == nil else { return }
		kept[id] = nil
	}
}
