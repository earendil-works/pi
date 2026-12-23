// The Pi's sign-in in flight (SignInGroup.swift): a window needing one while one is under way joins it, the post run
// once; one that ended is gone before those waiting for it go on, so the next starts anew, also after a failure; a
// window that saw a flight fail shares the next one; another origin of the same data store waits for the one under way,
// then has its own; another Pi starts at once; the sign-in a flight gave is kept for the Pi's windows while one of them
// signs in or a flight runs, and forgotten after. `Turns`: windows' page models taking their turns over stand-in views
// (each window signed in once with one link, a waiting window holding nothing, a refused flight shared once more, the
// Pi's kept sign-in checked, reused and kept per document). `Members`: a turn with a member of the test's own (one
// switched away while it waits is released at once; a joined flight's failure is retried once).

import Foundation
import Testing

@testable import PiCore

@Suite(.timeLimit(.minutes(1))) @MainActor struct SignInGroupTests {
	/// A data store of the test's own: the flights are the app's.
	private let pi = UUID()
	private let origin = URL(string: "http://127.0.0.1:8789")!

	/// The outcome of what `taken` gives: its flight's, none for one the window may not join.
	private static func outcome(_ taken: SignInGroup.Taken) async -> Redemption? {
		switch taken {
		case .joined(let outcome), .started(let outcome): await outcome.value
		case .busy: nil
		}
	}

	/// Whether `taken` started a flight.
	private static func started(_ taken: SignInGroup.Taken) -> Bool {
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
		SignInGroup.join(pi)
		defer { SignInGroup.leave(pi) }
		let held = HeldPost()
		let first = SignInGroup.flight(pi, to: origin, post: held.post(.kept("token")))
		let second = SignInGroup.flight(pi, to: origin, post: held.post(.kept("other")))
		guard case .started(let flight) = first, case .joined(flight) = second else {
			Issue.record("the second joins the first: \(first), \(second)")
			return
		}
		held.open.yield()
		#expect(await Self.outcome(first) == .kept("token"))
		#expect(await Self.outcome(second) == .kept("token"))
		#expect(held.posts == 1)
		#expect(SignInGroup.kept[pi]?.token == "token" && SignInGroup.kept[pi]?.origin == origin)
	}

	@Test func aFlightThatEndedIsGoneBeforeItsWaitersGoOnAlsoAFailedOne() async {
		let failed = SignInGroup.flight(pi, to: origin) { .failed }
		#expect(await Self.outcome(failed) == .failed)
		let next = SignInGroup.flight(pi, to: origin) { .kept("token") }
		#expect(Self.started(next), "a new flight, not the failed one")
		#expect(await Self.outcome(next) == .kept("token"))
	}

	@Test func theWindowsThatSawAFlightFailShareTheNextOne() async {
		let held = HeldPost()
		let failed = SignInGroup.flight(pi, to: origin) { .failed }
		_ = await Self.outcome(failed)
		let next = SignInGroup.flight(pi, to: origin, post: held.post(.kept("next")))
		let also = SignInGroup.flight(pi, to: origin) { .kept("own") }
		guard case .started(let flight) = next, case .joined(flight) = also else {
			Issue.record("one next flight, shared: \(next), \(also)")
			return
		}
		held.open.yield()
		#expect(await Self.outcome(also) == .kept("next"))
	}

	@Test func anotherOriginOfTheSameStoreWaitsForTheFlightUnderWayAnotherPiStartsAtOnce() async {
		let held = HeldPost()
		let first = SignInGroup.flight(pi, to: origin, post: held.post(.kept("token")))
		let restarted = SignInGroup.flight(pi, to: URL(string: "http://127.0.0.1:8790")!) { .kept("restarted") }
		let other = SignInGroup.flight(UUID(), to: origin) { .kept("other") }
		#expect(Self.started(first) && Self.started(other))
		guard case .busy(let before) = restarted else {
			Issue.record("waits: \(restarted)")
			return
		}
		#expect(await Self.outcome(other) == .kept("other"), "another Pi's at once")
		held.open.yield()
		#expect(await before.value == .kept("token"))
		let after = SignInGroup.flight(pi, to: URL(string: "http://127.0.0.1:8790")!) { .kept("restarted") }
		#expect(Self.started(after), "its own, once the one under way ended")
		#expect(await Self.outcome(after) == .kept("restarted"))
	}

	@Test func theSignInAFlightGaveIsKeptWhileAWindowSignsInOrAFlightRunsAndForgottenAfter() async {
		SignInGroup.join(pi)
		let held = HeldPost()
		let flight = SignInGroup.flight(pi, to: origin, post: held.post(.kept("token")))
		// The window goes while its post runs: the post still gives the Pi's windows its sign-in.
		SignInGroup.leave(pi)
		SignInGroup.join(pi)
		held.open.yield()
		_ = await Self.outcome(flight)
		#expect(SignInGroup.kept[pi]?.token == "token", "a window still signs in")
		SignInGroup.leave(pi)
		#expect(SignInGroup.kept[pi] == nil, "no window signs in, no flight runs")
		let alone = SignInGroup.flight(pi, to: origin) { .kept("alone") }
		_ = await Self.outcome(alone)
		#expect(SignInGroup.kept[pi] == nil, "a flight with no window signing in keeps nothing after it")
	}

	// MARK: - The windows' turns

	/// Windows on one Pi taking their turns (WindowUnderTest.swift), with no WebKit and no window.
	@Suite(.timeLimit(.minutes(1))) @MainActor struct Turns {
		/// Runs `body` with `count` windows just opened on one Pi, none running yet, its posts held; ends them after.
		private func windows(_ count: Int, _ body: ([WindowUnderTest]) async throws -> Void) async throws {
			let pi = StandInPi()
			pi.holdsPosts = true
			let windows = (0..<count).map { _ in WindowUnderTest(pi) }
			var failure: (any Error)?
			do { try await body(windows) } catch { failure = error }
			for window in windows { await window.end() }
			if let failure { throw failure }
		}

		/// Starts `window` and has it reach its turn's flight: posting (the first) or waiting for another's.
		private func redeeming(_ window: WindowUnderTest) async throws {
			window.run()
			try await window.openSignIn()
			try await until("redeeming") {
				if case .redeeming = window.state { return true }
				return false
			}
		}

		@Test(arguments: [0, 1])
		func `windows opening at once with nothing kept redeem one link, also when one of them goes`(going: Int)
			async throws
		{
			try await windows(3) { windows in
				let pi = windows[0].pi
				// Each document's storage its own: the one sign-in must be written in each, as WebKit hands it to
				// the other web content processes only later.
				for window in windows { window.view.hasOwnStorage = true }
				try await redeeming(windows[0])
				try await until("the first link posted") { pi.posts == 1 }
				for window in windows.dropFirst() { try await redeeming(window) }
				// The one posting (its post ends all the same), or one waiting for its turn.
				windows[going].runs[0].cancel()
				pi.release()
				let open = windows.indices.filter { $0 != going }.map { windows[$0] }
				for window in open {
					try await until("the route asked for") { window.view.loads.contains("load /") }
					#expect(window.view.stored == StandInPi.signIn(for: "token-1"), "kept before the route loads")
				}
				#expect(pi.connection.links == 1 && pi.redeemed.count == 1)
			}
		}

		@Test func `a window waiting for another's post holds nothing of its own and goes at once when switched away`()
			async throws
		{
			try await windows(1) { windows in
				let pi = windows[0].pi
				try await redeeming(windows[0])
				try await until("the first link posted") { pi.posts == 1 }
				weak var model: PageModel?
				weak var view: StandInView?
				do {
					let third = WindowUnderTest(pi)
					model = third.model
					view = third.view
					try await redeeming(third)
					third.runs[0].cancel()
					await third.runs[0].value
				}
				try await until("its model and page gone") { model == nil && view == nil }
				#expect(pi.posts == 1 && pi.redeemed.isEmpty, "the first post still held")
				pi.release()
				try await windows[0].loadRoute()
			}
		}

		@Test func `a window whose shared sign-in was refused signs in with a flight of its own, not a recovery`()
			async throws
		{
			try await windows(2) { windows in
				let pi = windows[0].pi
				pi.refusals = 1
				try await redeeming(windows[0])
				try await until("the first link posted") { pi.posts == 1 }
				try await redeeming(windows[1])
				pi.release()
				for window in windows { try await window.loadRoute() }
				#expect(!windows[1].model.machine.recovered, "signed in, not recovered from a failure")
			}
		}

		@Test func `windows that saw their shared sign-in fail share the next one`() async throws {
			try await windows(3) { windows in
				let pi = windows[0].pi
				pi.refusals = 1
				try await redeeming(windows[0])
				try await until("the first link posted") { pi.posts == 1 }
				for window in windows.dropFirst() { try await redeeming(window) }
				// The first post is refused; the next flight's post is held.
				pi.letOneThrough()
				try await until("the next flight's link posted") { pi.posts == 2 }
				pi.release()
				for window in windows { try await window.loadRoute() }
				#expect(pi.connection.links == 2 && pi.posts == 2, "one more flight for all")
			}
		}

		@Test func `a window switched away while its post is under way still gives the others its sign-in`()
			async throws
		{
			try await windows(1) { windows in
				let pi = windows[0].pi
				weak var model: PageModel?
				var first: WindowUnderTest? = WindowUnderTest(pi)
				model = first?.model
				try await redeeming(try #require(first))
				try await until("its link posted") { pi.posts == 1 }
				try await redeeming(windows[0])
				// Its run given up, nothing of the test holding it: its post holds it to the post's end.
				first?.runs[0].cancel()
				first = nil
				pi.release()
				try await windows[0].loadRoute()
				#expect(pi.connection.links == 1 && pi.posts == 1, "its post kept, for the other")
				try await until("the window that posted it gone after") { model == nil }
			}
		}

		@Test func `a window switched away while its link is asked for goes before the answer and posts nothing`()
			async throws
		{
			// While its link is asked for, a flight holds the Pi's connection, not the window.
			try await windows(1) { windows in
				let pi = windows[0].pi
				pi.connection.holdsLinks = true
				weak var model: PageModel?
				weak var view: StandInView?
				do {
					let window = WindowUnderTest(pi)
					model = window.model
					view = window.view
					try await redeeming(window)
					try await until("its link asked for") { pi.connection.linkAsks == 1 }
					window.runs[0].cancel()
					await window.runs[0].value
				}
				try await until("its model and page gone") { model == nil && view == nil }
				#expect(pi.connection.links == 0, "before the ask answered")
				// The next window's sign-in comes after that flight's end: one post in all, its own.
				pi.release()
				pi.holdsPosts = false
				windows[0].run()
				try await windows[0].signIn()
				#expect(pi.connection.links == 2 && pi.posts == 1, "nothing posted for a window gone")
			}
		}

		@Test func `a sign-in found once the window's sign-in no longer counts is not kept for the Pi's windows`()
			async throws
		{
			try await windows(1) { windows in
				// No run going on: no sign-in of it counts.
				windows[0].model.keepForWindows("late", of: windows[0].pi.origin, SignInGroup.Ticket(signIn: 0, run: 0))
				#expect(SignInGroup.kept[windows[0].pi.store] == nil)
			}
		}

		@Test func `a sign-in kept on another origin of the same store is not used there`() async throws {
			try await windows(1) { windows in
				let pi = windows[0].pi
				try await redeeming(windows[0])
				try await until("the first link posted") { pi.posts == 1 }
				// The Pi started again on another port: the same data store, another origin.
				let moved = StandInPi(origin: URL(string: "http://127.0.0.1:8790")!, store: pi.store)
				let other = WindowUnderTest(moved)
				do {
					try await redeeming(other)
					pi.release()
					try await windows[0].loadRoute()
					try await other.loadRoute()
				} catch {
					await other.end()
					throw error
				}
				await other.end()
				#expect(moved.connection.links == 1, "a link of its own")
				#expect(
					!moved.checks.contains(StandInPi.signIn(for: "token-1")), "the first origin's sign-in never asked")
			}
		}

		@Test func `a second window checks the first one's sign-in and reuses it`() async throws {
			try await windows(2) { windows in
				let pi = windows[0].pi
				pi.holdsPosts = false
				windows[0].run()
				try await windows[0].signIn()
				windows[1].run()
				try await windows[1].signIn()
				let token = StandInPi.signIn(for: "token-1")
				#expect(pi.redeemed.count == 1, "one owner link for both")
				#expect(pi.checks == [token], "the second window checked the first's sign-in")
				#expect(windows[1].pi.stored == token)
			}
		}

		@Test func `a queued window started again asks at once, not after another window's post`() async throws {
			try await windows(2) { windows in
				let pi = windows[0].pi
				try await redeeming(windows[0])
				try await until("the first window's link posted") { pi.posts == 1 }
				try await redeeming(windows[1])
				windows[1].runs[0].cancel()
				windows[1].run()
				try await windows[1].openSignIn()
				#expect(
					windows[0].state == .redeeming(origin: pi.origin, refusedOnce: false), "its post still held")
			}
		}

		@Test func `a window keeps the Pi's sign-in also when its document's storage changes under it`() async throws {
			// A change under the turn (another page of the Pi writing or removing the sign-in) is no unreachable Pi.
			try await windows(1) { windows in
				let window = windows[0]
				let pi = window.pi
				pi.holdsPosts = false
				window.run()
				try await window.show()
				pi.accepted.remove(StandInPi.signIn(for: "token-1"))
				let elsewhere = "signed-in-elsewhere"
				pi.accepted.insert(elsewhere)
				SignInGroup.kept[pi.store] = (pi.origin, elsewhere)
				pi.holdsChecks = elsewhere
				window.model.signIn()
				try await window.openSignIn()
				try await until("the windows' sign-in asked about, held") { pi.checks.contains(elsewhere) }
				window.pi.stored = "stranger"
				pi.release()
				try await window.loadRoute()
				#expect(window.pi.stored == elsewhere)
				#expect(pi.connection.links == 1 && !window.model.machine.recovered, "no link, no recovery")
			}
		}
	}

	// MARK: - A member's turn

	/// A window as its turn reads it, with nothing else of a window: its page held weakly, as a window's model holds its
	/// view, and how its sign-ins ended.
	@MainActor final class Member: SignInGroup.Member {
		let storeID: UUID
		let connection: any PiConnection
		weak var page: StandInView?
		var signInPage: (any PageSignIn.Evaluator)? { page }
		var post: Task<Redemption, Never>?
		/// How its sign-ins ended, in order.
		private(set) var outcomes: [SignInGroup.Outcome] = []
		/// How many times its turn asked whether its sign-in still counts: before and after each step, so a test can
		/// tell where the turn waits.
		private(set) var asked = 0

		/// A window of `pi` whose page is `page`.
		init(_ pi: StandInPi, page: StandInView) {
			storeID = pi.store
			connection = pi.connection
			self.page = page
		}

		func counts(_ ticket: SignInGroup.Ticket) -> Bool {
			asked += 1
			return true
		}

		func redeemed(_ outcome: SignInGroup.Outcome, _ ticket: SignInGroup.Ticket) {
			outcomes.append(outcome)
		}

		/// Starts its turn to `origin`.
		func takeTurn(to origin: URL) {
			SignInGroup.takeTurn(self, to: origin, SignInGroup.Ticket(signIn: 1, run: 1))
		}
	}

	/// Members' turns, each with its own page on the sign-in's document.
	@Suite(.timeLimit(.minutes(1))) @MainActor struct Members {
		/// A page of `pi` showing the sign-in's document.
		private func signInDocument(_ pi: StandInPi) -> StandInView {
			let page = StandInView(pi)
			page.address = PageRoute.signInDocument(on: pi.origin)
			return page
		}

		@Test(arguments: [false, true])
		func `a member switched away while it waits for another's flight is released at once`(busy: Bool)
			async throws
		{
			// Joined: the flight under way to its origin; busy: one to another origin of the same store.
			let pi = StandInPi()
			pi.holdsPosts = true
			defer { pi.release() }
			let firstPage = signInDocument(pi)
			let first = Member(pi, page: firstPage)
			first.takeTurn(to: pi.origin)
			try await until("the first post held") { pi.posts == 1 }
			let other = StandInPi(origin: busy ? URL(string: "http://127.0.0.1:8790")! : pi.origin, store: pi.store)
			weak var gone: Member?
			do {
				let page = signInDocument(other)
				let member = Member(other, page: page)
				gone = member
				member.takeTurn(to: other.origin)
				// Its document keeps none: it goes on to the flight under way, and waits there.
				try await until("its document's sign-in read") { page.scripts == 1 }
				await Task.yield()
			}
			try await until("released while it waits") { gone == nil }
			#expect(other.connection.linkAsks == 0, "no link of its own while it waits")
			pi.release()
			try await until("the first one's sign-in kept") { first.outcomes == [.kept] }
		}

		@Test func `a member retries once after the flight it joined failed, then fails`() async throws {
			let pi = StandInPi()
			pi.holdsPosts = true
			pi.refusals = 2
			defer { pi.release() }
			let pages = (0..<3).map { _ in signInDocument(pi) }
			let members = pages.map { Member(pi, page: $0) }
			members[0].takeTurn(to: pi.origin)
			try await until("the first post held") { pi.posts == 1 }
			members[1].takeTurn(to: pi.origin)
			members[2].takeTurn(to: pi.origin)
			// Each waiter asks before and after its document's check and as it takes the flight: three asks, and it
			// waits for the first flight.
			try await until("both joined the first flight") { members.dropFirst().allSatisfy { $0.asked == 3 } }
			// The first post is refused; the others share the next flight: one posts, the other joins it (four asks
			// more: after the outcome, before and after the check, as it takes the flight).
			pi.letOneThrough()
			try await until("one posts the next flight, the other joined it") {
				pi.posts == 2 && members.dropFirst().allSatisfy { $0.asked >= 7 }
			}
			// That post is refused too.
			pi.letOneThrough()
			try await until("every turn ended") { members.allSatisfy { !$0.outcomes.isEmpty } }
			#expect(members[0].outcomes == [.refused])
			let outcomes = members.dropFirst().map(\.outcomes).sorted { "\($0)" < "\($1)" }
			#expect(outcomes == [[.failed], [.refused]], "the one that posted is refused, the one that joined fails")
			#expect(pi.posts == 2)
		}
	}
}
