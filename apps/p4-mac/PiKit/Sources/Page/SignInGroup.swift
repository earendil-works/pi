// The windows of one Pi signing in (ERNDL-1474, the window's states: the `redeem` effect). A window's turn signs its
// page's document of `/_p4/signed-in` in: with the sign-in its document keeps, else the one the Pi's windows kept, while
// the Pi accepts it (a refused one is never written over the document's); else with the one a post of a fresh owner link
// gives. Its result counts only in the sign-in and the run that asked (`Ticket`), and a turn holds its window only while
// it does a step.
//
// Several windows of one Pi signing in at the same time share one sign-in
// in flight per Pi, which its windows share ("single flight"). Each new owner link uses up the one before, so two
// windows redeeming at once would spend each other's links, and one would be refused twice. So the first window of a Pi
// (by its data store) that needs a sign-in asks for a link and posts it; the windows that need one meanwhile wait for
// that same post and keep the sign-in it gave in their own documents; once the one they waited for failed, they share
// one more (the first of them starts it), each window retrying once. A window waiting holds nothing in the flight: one
// switched away goes at once, its model and page with it, no cancellation needed; the window that starts one holds only
// the Pi's connection while it asks for the link, and itself, its page with it, only once it posts it; a post sent
// finishes, with the page that posted it. A Pi's flights run one at a time, also to another origin (the Pi started
// again on another port): a link asked for uses up the one before; a window waits for the one under way holding
// nothing, then asks again.
//
// The sign-in a flight gave last, or a window found valid, is kept for the Pi's windows signing in meanwhile: a
// window's copy of the origin's storage may not have it yet (WebKit hands a change to the other web content processes
// later); a window checks it with the Pi before it uses it. It is kept while a window of the Pi signs in or a flight
// runs (a post under way ends even if its window went), no longer: a window signing in later, after a sign-out say,
// finds none.

import Foundation

/// The windows of each Pi signing in: their turns, the sign-in in flight per Pi, and the sign-in each Pi gave last.
@MainActor
enum SignInGroup {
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
	/// Pi started again on another port has the same data store, not the same sign-in.
	static var kept: [UUID: (origin: URL, token: String)] = [:]

	/// What a window needing a sign-in gets of its Pi's flights.
	enum Taken {
		/// The flight under way to the same origin, joined.
		case joined(Task<Redemption, Never>)
		/// A new flight, running the window's post.
		case started(Task<Redemption, Never>)
		/// A flight under way to another origin: the window waits for its end, holding nothing, then asks again.
		case busy(Task<Redemption, Never>)
	}

	/// The flight of the Pi with data store `id` to `origin`: the one under way, joined; one to another origin is
	/// waited for (one post at a time per data store: a link asked for uses up the one before); else a new one running
	/// `post`.
	///
	/// A flight is gone once it ended, before those waiting for it go on: one that failed is never joined again. A
	/// sign-in it gave is `kept`.
	static func flight(_ id: UUID, to origin: URL, post: @escaping @MainActor () async -> Redemption) -> Taken {
		if let flight = flights[id] {
			guard flight.origin == origin else { return .busy(flight.outcome) }
			return .joined(flight.outcome)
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
		return .started(outcome)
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

	// MARK: - A window's turn

	/// A window signing in, as its turn reads it.
	@MainActor
	protocol Member: AnyObject {
		/// The identifier of the Pi's data store: its windows sign in together.
		var storeID: UUID { get }
		/// How the window reaches its Pi, which gives the owner links.
		var connection: any PiConnection { get }
		/// The page whose document of `/_p4/signed-in` the turn signs in.
		var signInPage: any PageSignIn.Evaluator { get }
		/// The window's own post under way: a run started again waits for it, so the sign-in the Pi gives is kept in
		/// its document, not for another window's.
		var post: Task<Redemption, Never>? { get set }
		/// Whether the sign-in `ticket` names still counts.
		func counts(_ ticket: Ticket) -> Bool
		/// Takes how the sign-in `ticket` names redeemed, if it still counts.
		func redeemed(_ outcome: Outcome, _ ticket: Ticket)
	}

	/// A window's sign-in: its number, and the number of the run that asked for it.
	struct Ticket: Equatable {
		var signIn: Int
		var run: Int
	}

	/// How a window's sign-in redeemed.
	enum Outcome {
		case kept, refused, failed
	}

	/// Signs the page of `member` in to `origin` (its document of `/_p4/signed-in`) for the sign-in `ticket` names,
	/// and tells `member` how.
	///
	/// With the sign-in its document keeps, else the one the Pi's windows kept, while the Pi accepts it; else with the
	/// one a post of a fresh owner link gives, the Pi's one sign-in in flight, this window's own or another window's it
	/// waits for; once the one it waited for failed, the next one, shared too (each window retries once).
	///
	/// In a task of its own, which holds `member` only while it does a step: while it waits for a flight, a window
	/// switched away goes at once, with its page.
	static func takeTurn(_ member: some Member, to origin: URL, _ ticket: Ticket) {
		Task { [weak member] in
			/// Whether this window retried once another window's flight it waited for failed.
			var retried = false
			while true {
				// Each step holds the window only while it runs (a binding would hold it to the loop's end).
				let found: Found?
				do {
					guard let member else { return }
					found = await lookUp(member, origin, ticket)
				}
				guard let found else { return }
				guard case .needed(let held) = found else {
					if case .done(let outcome) = found { member?.redeemed(outcome, ticket) }
					return
				}
				let taken: Taken?
				do {
					guard let member else { return }
					taken = flight(member, to: origin, ticket)
				}
				guard let taken else { return }
				let (outcome, started): (Task<Redemption, Never>, Bool)
				switch taken {
				case .busy(let other):
					// Nothing of the window held while another origin's flight goes on; then it asks again.
					_ = await other.value
					continue
				case .started(let own): (outcome, started) = (own, true)
				case .joined(let other): (outcome, started) = (other, false)
				}
				// Nothing of the window held while the post goes on.
				let redemption = await outcome.value
				guard let member else { return }
				if member.post == outcome { member.post = nil }
				guard member.counts(ticket) else { return }
				switch (redemption, started) {
				case (.kept, true): return member.redeemed(.kept, ticket)
				case (.refused, true): return member.redeemed(.refused, ticket)
				case (.failed, true): return member.redeemed(.failed, ticket)
				case (.kept(let token), false):
					return member.redeemed(await reuse(token, over: held, member, origin, ticket), ticket)
				case (.refused, false), (.failed, false):
					// Another window's flight failed (it is gone by now): the next one, once.
					guard !retried else { return member.redeemed(.failed, ticket) }
					retried = true
				}
			}
		}
	}

	/// What a window found of a sign-in before it posts a link: done, or one needed over the one its document holds
	/// (`held`, refused), if any.
	private enum Found {
		case done(Outcome)
		case needed(held: String?)
	}

	/// The sign-in the document of `member` keeps, or the one the Pi's windows kept, or that one is needed.
	///
	/// The document's while the Pi accepts it; else the Pi's windows', once the Pi accepts it (a refused one is never
	/// written over this document's); else one is needed. None if the sign-in no longer counts, also after a check: a
	/// late check touches no kept sign-in of the Pi's windows. A failed check fails it. What it finds valid is the Pi's
	/// windows' (`kept`).
	private static func lookUp(_ member: some Member, _ origin: URL, _ ticket: Ticket) async -> Found? {
		guard member.counts(ticket) else { return nil }
		let held: String?
		let own = await PageSignIn.checkKept(on: origin, in: member.signInPage)
		guard member.counts(ticket) else { return nil }
		switch own {
		case .valid(let token):
			keep(token, of: origin, for: member, ticket)
			return .done(.kept)
		case .failed: return .done(.failed)
		case .none: held = nil
		case .refused(let token): held = token
		}
		if let kept = kept[member.storeID], kept.origin == origin {
			let checked = await PageSignIn.check(kept.token, on: origin, in: member.signInPage)
			guard member.counts(ticket) else { return nil }
			switch checked {
			case .valid: return .done(await reuse(kept.token, over: held, member, origin, ticket))
			case .failed: return .done(.failed)
			case .none, .refused: forget(kept.token, for: member, ticket)
			}
		}
		return .needed(held: held)
	}

	/// Keeps `token`, a sign-in of `origin` `member` found valid, for the Pi's windows, while the sign-in `ticket` names
	/// still counts: a late check keeps nothing once its window went.
	static func keep(_ token: String, of origin: URL, for member: some Member, _ ticket: Ticket) {
		guard member.counts(ticket) else { return }
		kept[member.storeID] = (origin, token)
	}

	/// Forgets `token`, a sign-in the Pi no longer accepts, for the Pi's windows, if they still keep it, while the
	/// sign-in `ticket` names still counts.
	private static func forget(_ token: String, for member: some Member, _ ticket: Ticket) {
		guard member.counts(ticket), kept[member.storeID]?.token == token else { return }
		kept[member.storeID] = nil
	}

	/// The Pi's sign-in in flight to `origin` for `member` (`flight(_:to:post:)`): one under way, else the window's own,
	/// which asks for a fresh owner link and posts it in the window's document; none if the sign-in no longer counts.
	///
	/// Its own holds only the connection while it asks for the link: a window switched away meanwhile goes, and posts
	/// nothing. Once its post starts, it holds the window, its page with it, to the post's end, deliberately (a sign-in
	/// already sent finishes, with its window; bounded by the post): a window switched away meanwhile still gives the
	/// Pi's windows the sign-in the Pi gave, and goes with the post's end.
	private static func flight(_ member: some Member, to origin: URL, _ ticket: Ticket) -> Taken? {
		guard member.counts(ticket) else { return nil }
		let connection = member.connection
		let taken = flight(member.storeID, to: origin) { [weak member] () -> Redemption in
			guard let link = try? await connection.signInLink(for: origin) else { return .failed }
			// From here the window, its page with it, is held to its post's end, deliberately. The post alone needs
			// only the page: it finishes without the window held too.
			guard let member, member.counts(ticket) else { return .failed }
			let redemption = await PageSignIn.redeem(link, on: origin, in: member.signInPage)
			extendLifetime(member)
			return redemption
		}
		// A run started again waits for this window's own post.
		if case .started(let outcome) = taken { member.post = outcome }
		return taken
	}

	/// Keeps `token`, a sign-in of the Pi's windows the Pi accepted, in the document of `member` over what it held
	/// (`over`), while the sign-in still counts: one given up meanwhile writes nothing.
	///
	/// Another one there by then is checked: a valid one is kept; else `token` is kept over it, at most a few times
	/// (another page may remove or refuse what it holds meanwhile).
	private static func reuse(
		_ token: String, over: String?, _ member: some Member, _ origin: URL, _ ticket: Ticket
	) async -> Outcome {
		var over = over
		for _ in 0..<keepTries {
			guard member.counts(ticket) else { return .failed }
			switch await PageSignIn.keep(token, over: over, on: origin, in: member.signInPage) {
			case .kept: return .kept
			case .failed: return .failed
			case .other: break
			}
			guard member.counts(ticket) else { return .failed }
			let checked = await PageSignIn.checkKept(on: origin, in: member.signInPage)
			// A late check touches no kept sign-in of the Pi's windows.
			guard member.counts(ticket) else { return .failed }
			switch checked {
			case .valid(let found):
				keep(found, of: origin, for: member, ticket)
				return .kept
			case .failed: return .failed
			case .none: over = nil
			case .refused(let refused): over = refused
			}
		}
		return .failed
	}

	/// How many times a sign-in is kept over a document's storage that changed under it.
	private static let keepTries = 3
}
