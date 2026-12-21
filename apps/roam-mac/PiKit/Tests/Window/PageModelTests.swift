// The window's page model (PageModel.swift) over a stand-in page and Pi (WindowUnderTest.swift), with no WebKit and no
// window: the app signs the page in itself and opens the window's route (the root when it has none), a sign-in again
// checks the kept sign-in and reuses it, and redeems a fresh link only when the Pi refuses it, an owner link used up
// before the app redeemed it is replaced by a fresh one at once; a page that says `signedOut` with the latest `hello`'s
// number signs the window out until the person signs in; the page is covered until it said `ready` to the latest
// `hello` the app sent, also after a new document and a page `hello`, and a `bye` covers until a `ready` answers a
// later `hello`; a document being navigated away from shows only once that navigation ended without a commit; the
// pointer is given again after the app's `hello` (after it on the wire), at a `bye`, and only the current document's
// answers about it are passed on; a Pi that went away is waited for a second and signed in to again, once, then the
// fallback, whose Reload signs in with the kept sign-in, and its document is trusted no more; a document cut off
// mid-load is the Pi lost, one stopped or garbled is not; a page whose process ended reloads in place, its route loaded
// when its document had not committed, and ended again before it was shown it gets the fallback; a covered page whose
// scripts fail is said one fresh `hello`, then gets the fallback, but a script failing with the page's process is that
// end's; the 8 s offer Show anyway once, counted from the entry into `loading`; a `hello` or commit before the window
// is measured is answered once it is; a hello on its way as the bridge falls silent, and a hello the app does not say,
// leave no retry asking; a run given up changes nothing in the next run's window, a run started again picks the window
// up where it is (a load or a navigation under way, a crash with no run, a sign-in waiting for its own post); the
// directory of Pis is asked once each time the Pi stops answering, and the wait between two asks is the connection's:
// one that backs off waits twice as long each time up to its cap, from its first again once the Pi answered or the
// person turned to the window (asked at once then), and pauses while no one sees the window, asking at once when
// someone does again; one that waits every interval neither pauses nor asks at once;
// what keeps the Pi's access up runs for each run's life; a navigation the connection says lost the Pi is the Pi lost,
// at the route it names, else the page's; Home asks a shown page for the root; the person's
// Reload reloads a page shown in place, signs in again from the fallback and asks a Pi waited for at once.

import CoreGraphics
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct PageModelTests {
	/// Runs `body` with a window just opened on a Pi of its own (running unless `running` is false), and ends it after.
	private func window(
		route: String? = nil, measured: Bool = true, running: Bool = true,
		_ body: (WindowUnderTest) async throws -> Void
	) async throws {
		let window = WindowUnderTest(StandInPi(), route: route, measured: measured)
		if running { window.run() }
		var failure: (any Error)?
		do { try await body(window) } catch { failure = error }
		await window.end()
		if let failure { throw failure }
	}

	/// The window's fallback, if it shows one.
	private func fallback(_ window: WindowUnderTest) -> WindowState.Fallback? {
		if case .fallback(let fallback) = window.state { fallback } else { nil }
	}

	/// How many times the window asked for the sign-in's document: once per sign-in.
	private func signIns(_ window: WindowUnderTest) -> Int {
		window.view.loads.count { $0 == "open /_pi-roam/signed-in" }
	}

	// MARK: - Signing in

	@Test func `the app signs in itself, the root shows once ready, and the next sign-in reuses the kept one`()
		async throws
	{
		try await window { window in
			try await window.signIn()
			#expect(window.view.loads == ["open /_pi-roam/signed-in", "load /"])
			#expect(window.pi.checks.isEmpty, "nothing kept: nothing to ask about")
			let token = StandInPi.signIn(for: "token-1")
			#expect(window.pi.stored == token)
			try await until("the app said hello") { window.asked != nil }
			#expect(!window.state.isShown)
			try window.ready()
			#expect(window.state.isShown)
			// The page moves inside its document.
			window.view.address = URL(string: "\(window.pi.origin)/w/pi?tab=2#end")
			window.model.addressChanged()
			// A run started again picks the window up as it is: nothing asked, nothing loaded.
			let (shown, asks, loads) = (window.state, window.pi.connection.asks, window.view.loads)
			window.runs[0].cancel()
			await window.runs[0].value
			window.run()
			try await until("the second run started") { window.model.runs == 2 }
			#expect(window.state == shown && window.pi.connection.asks == asks && window.view.loads == loads)
			// The person's Reload: the kept sign-in, checked, and the page's route.
			window.model.signIn()
			try await window.signIn()
			#expect(window.view.loads.suffix(2) == ["open /_pi-roam/signed-in", "load /w/pi?tab=2#end"])
			#expect(window.pi.checks == [token])
			#expect(window.pi.connection.links == 1 && window.pi.redeemed.count == 1, "no link asked, none redeemed")
		}
	}

	@Test func `the sign-in's document loads within the command channel's time`() async throws {
		try await window { window in
			try await until("the sign-in's document asked for") { !window.view.loads.isEmpty }
			#expect(window.view.loads == ["open /_pi-roam/signed-in"])
			#expect(window.view.openTimeout == CommandChannel.timeout / .seconds(1))
		}
	}

	@Test func `a sign-in document that never comes is a Pi to wait for, spending no link`() async throws {
		try await window { window in
			try await until("the sign-in's document asked for") { !window.view.loads.isEmpty }
			window.start()
			window.fail(.timedOut)
			#expect(window.state == .waitingForPi)
			#expect(window.pi.connection.linkAsks == 0)
			try await until("asked for again after the wait") { signIns(window) == 2 }
		}
	}

	@Test func `an owner link used up before the app redeemed it is replaced by a fresh one at once`() async throws {
		try await window { window in
			window.pi.refusals = 1
			try await window.signIn()
			#expect(window.pi.connection.links == 2 && window.pi.posts == 2 && window.pi.redeemed.count == 1)
			#expect(!window.view.shown.contains(.waitingForPi), "a fresh link at once, not after the wait for a Pi")
		}
	}

	@Test func `a kept sign-in the Pi refuses has the app redeem a fresh link`() async throws {
		try await window { window in
			try await window.show()
			let revoked = StandInPi.signIn(for: "token-1")
			window.pi.accepted.remove(revoked)
			window.model.signIn()
			try await window.signIn()
			// The refused one is never removed by a check: the turn asks about it once more.
			#expect(window.pi.checks == [revoked, revoked])
			#expect(window.pi.redeemed.count == 2)
			#expect(window.pi.stored == StandInPi.signIn(for: "token-2"))
		}
	}

	@Test func `a page that says signed out with the latest hello's number signs the window out until Sign in`()
		async throws
	{
		try await window { window in
			try await window.show()
			let before = try #require(window.asked)
			window.navigate(to: "/w/next")
			try await until("the app said hello to the next document") { window.asked.map { $0 > before } ?? false }
			try window.ready()
			window.say(.signedOut(sequence: before))
			#expect(window.state.isShown, "the document before's: \(window.state)")
			// Signed out elsewhere: the page's document has no sign-in any more.
			window.pi.stored = nil
			window.say(.signedOut(sequence: try #require(window.asked)))
			#expect(window.state == .signedOut(origin: window.pi.origin))
			#expect(!window.state.isLoading, "the cover offers Sign in, no indicator")
			window.readyForAny()
			#expect(window.state == .signedOut(origin: window.pi.origin), "its ready leaves the cover up")
			window.model.signIn()
			try await window.show()
			#expect(window.view.loads.last == "load /w/next")
			#expect(window.pi.redeemed.count == 2)
		}
	}

	@Test func `a Pi starting answers no origin: the window waits, asks every second, and at once when asked`()
		async throws
	{
		try await window { window in
			window.pi.connection.answer = nil
			try await until("waiting for the Pi") { window.state == .waitingForPi }
			let asks = window.pi.connection.asks
			window.model.askAgain()
			#expect(window.state == .connecting, "asking at once, not at the end of the wait's second")
			try await until("asked") { window.pi.connection.asks > asks }
			// The wait it ended counts no more: one wait between two asks, so four more take three seconds at least.
			let since = ContinuousClock.now
			try await until("four more asks") { window.pi.connection.asks >= asks + 5 }
			#expect(ContinuousClock.now - since >= .milliseconds(2900), "one wait for the Pi at a time")
		}
	}

	@Test func `the wait between two asks is the connection's`() async throws {
		try await window { window in
			window.pi.connection.waiting = .every(.seconds(2))
			window.pi.connection.answer = nil
			try await until("waiting for the Pi") { window.state == .waitingForPi }
			let asks = window.pi.connection.asks
			let since = ContinuousClock.now
			try await until("two more asks") { window.pi.connection.asks >= asks + 2 }
			#expect(ContinuousClock.now - since >= .milliseconds(3900), "two waits of the connection's 2 s")
		}
	}

	/// Runs `body` with a window on a Pi that gives no origin, whose connection backs off from 5 s to a minute, its waits
	/// on `clock`, once the window waits for it; ends it after.
	private func backingOff(_ body: (WindowUnderTest, ManualClock) async throws -> Void) async throws {
		let clock = ManualClock()
		let window = WindowUnderTest(StandInPi(), clock: clock)
		window.pi.connection.waiting = .backingOff(first: .seconds(5), cap: .seconds(60))
		window.pi.connection.answer = nil
		window.run()
		var failure: (any Error)?
		do {
			try await until("waiting for the Pi") { window.state == .waitingForPi && clock.sleeping == 1 }
			try await body(window, clock)
		} catch {
			failure = error
		}
		await window.end()
		if let failure { throw failure }
	}

	/// Lets the wait under way on `clock` run `wait` out: no ask a second before its end, one at its end, and the next
	/// wait under way, `sleeping` waits on the clock then (a wait an ask at once replaced sleeps on, ending in nothing).
	private func waitsOut(
		_ wait: Duration, _ window: WindowUnderTest, _ clock: ManualClock, sleeping: Int = 1
	) async throws {
		let asks = window.pi.connection.asks
		clock.advance(by: wait - .seconds(1))
		try await Task.sleep(for: .milliseconds(50))
		#expect(window.pi.connection.asks == asks, "not before \(wait)")
		clock.advance(by: .seconds(1))
		try await until("asked after \(wait)") {
			window.pi.connection.asks == asks + 1 && clock.sleeping == sleeping
		}
	}

	@Test func `a connection that backs off waits twice as long each time, up to its cap`() async throws {
		try await backingOff { window, clock in
			for wait in [5, 10, 20, 40, 60, 60] { try await waitsOut(.seconds(wait), window, clock) }
		}
	}

	@Test func `a Pi that answered is waited for from the first wait again`() async throws {
		try await backingOff { window, clock in
			try await waitsOut(.seconds(5), window, clock)
			try await waitsOut(.seconds(10), window, clock)
			window.pi.connection.answer = window.pi.origin
			clock.advance(by: .seconds(20))
			try await window.signIn()
			window.pi.connection.answer = nil
			window.start()
			window.fail(.cannotConnectToHost)
			#expect(window.state == .waitingForPi)
			try await until("waiting") { clock.sleeping == 1 }
			try await waitsOut(.seconds(5), window, clock)
		}
	}

	@Test func `the person turning to the window asks at once and starts from the first wait again`() async throws {
		try await backingOff { window, clock in
			try await waitsOut(.seconds(5), window, clock)
			try await waitsOut(.seconds(10), window, clock)
			let asks = window.pi.connection.asks
			window.model.attended()
			// The 20 s wait under way sleeps on, its end asking nothing (within the 20 s wait after it).
			try await until("asked at once") { window.pi.connection.asks == asks + 1 && clock.sleeping == 2 }
			try await waitsOut(.seconds(5), window, clock, sleeping: 2)
			try await waitsOut(.seconds(10), window, clock, sleeping: 2)
			try await waitsOut(.seconds(20), window, clock)
		}
	}

	@Test func `no one seeing the window pauses the waits, and seeing it again asks at once`() async throws {
		try await backingOff { window, clock in
			let asks = window.pi.connection.asks
			window.model.follow(watched: false)
			clock.advance(by: .seconds(5))
			try await Task.sleep(for: .milliseconds(50))
			#expect(window.pi.connection.asks == asks, "the wait under way asks nothing")
			clock.advance(by: .seconds(3600))
			try await Task.sleep(for: .milliseconds(50))
			#expect(window.pi.connection.asks == asks && clock.sleeping == 0, "no wait while no one sees it")
			window.model.follow(watched: true)
			try await until("asked at once") { window.pi.connection.asks == asks + 1 && clock.sleeping == 1 }
			try await waitsOut(.seconds(5), window, clock)
			window.model.follow(watched: false)
			clock.advance(by: .seconds(10))
			try await Task.sleep(for: .milliseconds(50))
			#expect(window.pi.connection.asks == asks + 2 && clock.sleeping == 0, "paused again")
		}
	}

	@Test func `a connection that waits every interval neither pauses nor asks at once`() async throws {
		let clock = ManualClock()
		let window = WindowUnderTest(StandInPi(), clock: clock)
		window.pi.connection.answer = nil
		window.run()
		var failure: (any Error)?
		do {
			try await until("waiting for the Pi") { window.state == .waitingForPi && clock.sleeping == 1 }
			window.model.follow(watched: false)
			let asks = window.pi.connection.asks
			window.model.attended()
			try await Task.sleep(for: .milliseconds(50))
			#expect(window.pi.connection.asks == asks, "no ask at once")
			clock.advance(by: .seconds(1))
			try await until("asked after a second, unseen") { window.pi.connection.asks == asks + 1 }
		} catch {
			failure = error
		}
		await window.end()
		if let failure { throw failure }
	}

	@Test func `what keeps the Pi's access up runs for each run's life and ends with it`() async throws {
		try await window { window in
			try await until("kept up") { window.pi.connection.keepingUp == 1 }
			window.run()
			try await until("the second run's alone") {
				window.pi.connection.keptUp == 2 && window.pi.connection.keepingUp == 1
			}
			window.runs[1].cancel()
			await window.runs[1].value
			#expect(window.pi.connection.keepingUp == 0)
		}
	}

	@Test func `a navigation the connection says lost the Pi is the Pi lost, at the route it names`() async throws {
		try await window { window in
			try await window.show()
			window.pi.connection.lostAt = "/pi/forward"
			let forward = { (query: String) in URL(string: "https://radius.example/pi/forward\(query)")! }
			#expect(!window.model.losesThePi(at: URL(string: "https://radius.example/other")!))
			#expect(window.state.isShown, "any other navigation is the page's")
			#expect(window.model.losesThePi(at: forward("?path=/w/next")))
			#expect(window.state == .waitingForPi)
			try await window.signIn()
			#expect(window.view.loads.last == "load /w/next", "the route it named")
			try window.ready()
			window.view.address = URL(string: "\(window.pi.origin)/w/here")
			window.model.addressChanged()
			// A second loss before a page was shown again would be the fallback: one shown since, it is a wait again.
			#expect(window.model.losesThePi(at: forward("")))
			try await window.signIn()
			#expect(window.view.loads.last == "load /w/here", "none named: the page's")
		}
	}

	@Test func `each time the Pi stops answering the directory is asked once, not at each second's wait`()
		async throws
	{
		try await window { window in
			window.pi.connection.answer = nil
			try await until("asked once") { window.view.stoppedAnswering == 1 }
			let asks = window.pi.connection.asks
			try await until("two more waits") { window.pi.connection.asks >= asks + 2 }
			#expect(window.view.stoppedAnswering == 1)
			window.pi.connection.answer = window.pi.origin
			try await window.show()
			window.start()
			window.fail(.cannotConnectToHost)
			#expect(window.state == .waitingForPi)
			#expect(window.view.stoppedAnswering == 2, "asked again once the Pi answered and went")
		}
	}

	// MARK: - Covered until ready

	@Test func `a document is shown only on ready to the latest hello`() async throws {
		try await window { window in
			try await window.signIn()
			try await until("the app said hello after the commit") { window.asked != nil }
			let number = try #require(window.asked)
			window.say(.ready(sequence: number - 1))
			#expect(!window.state.isShown, "an older number: the document before's")
			// The page's bridge says hello: answered with a new number, which the window waits for now.
			window.say(.hello(.system))
			#expect(try #require(window.asked) > number)
			window.say(.ready(sequence: number))
			#expect(!window.state.isShown, "a ready to the hello before")
			try window.ready()
			#expect(window.state.isShown)
			window.say(.hello(.system))
			#expect(!window.state.isShown, "a hello covers a shown page until its ready")
			try window.ready()
			window.say(.foreignHello)
			#expect(!window.state.isShown, "a bridge of another version")
			window.readyForAny()
			#expect(!window.state.isShown, "no hello awaited")
		}
	}

	@Test func `a bye covers until a ready answers a later hello`() async throws {
		try await window { window in
			try await window.show()
			window.say(.bye)
			#expect(!window.state.isShown)
			window.readyForAny()
			#expect(!window.state.isShown, "the leaving document's ready counts for nothing")
			window.say(.hello(.system))
			try window.ready()
			#expect(window.state.isShown)
		}
	}

	@Test func `the page is covered again by a new document until that one says ready`() async throws {
		try await window { window in
			try await window.show()
			let before = try #require(window.asked)
			window.navigate(to: "/")
			#expect(!window.state.isShown)
			window.say(.ready(sequence: before))
			#expect(!window.state.isShown, "the number of the document before")
			try window.ready()
			#expect(window.state.isShown)
		}
	}

	@Test func `a document of no origin committed is no document of the Pi`() async throws {
		try await window { window in
			try await window.show()
			window.start()
			window.commit(url: URL(string: "about:blank")!)
			#expect(window.state.page?.document == false)
		}
	}

	@Test func `a document being navigated away from shows only once the navigation ends without a commit`()
		async throws
	{
		try await window { window in
			try await window.signIn()
			try await until("the app said hello") { window.asked != nil }
			window.start()
			window.readyForAny()
			#expect(!window.state.isShown, "the outgoing document's ready shows nothing")
			// Cancelled while another navigation is under way: still covered; cancelled too: shown.
			window.fail(.cancelled, loading: true)
			#expect(!window.state.isShown, "another navigation is under way")
			window.fail(.cancelled)
			#expect(window.state.isShown)
			// A navigation that commits: the next document asks anew.
			window.start()
			window.readyForAny()
			window.commit("/w/next")
			window.finish()
			#expect(!window.state.isShown)
			try window.ready()
			#expect(window.state.isShown)
		}
	}

	@Test func `a load the Pi answered that ended without a document ends only that navigation`() async throws {
		try await window { window in
			try await window.show()
			window.start()
			window.fail(.httpTooManyRedirects)
			#expect(window.state.isShown && signIns(window) == 1)
		}
	}

	// MARK: - The bridge

	@Test func `the app's hello reaches the page before the pointer given again after it`() async throws {
		try await window { window in
			try await window.show()
			let given = window.view.givenAgain
			window.say(.hello(.system))
			let hello = try #require(window.asked)
			#expect(window.view.givenAgain == given + 1)
			let (said, pointer) = ("hello \(hello)", "pointer \(given + 1)")
			try await until("the hello and the pointer came") {
				window.page.runs.contains(said) && window.page.runs.contains(pointer)
			}
			#expect(try #require(window.page.runs.firstIndex(of: said)) < window.page.runs.firstIndex(of: pointer)!)
		}
	}

	@Test func `a bye and a new document give the pointer again`() async throws {
		try await window { window in
			try await window.show()
			var given = window.view.givenAgain
			window.say(.bye)
			#expect(window.view.givenAgain == given + 1)
			given = window.view.givenAgain
			// A page restored from the back-forward cache is a new document: covered, asked, the pointer given again.
			window.navigate(to: "/w/restored")
			#expect(window.view.givenAgain == given + 1)
		}
	}

	@Test func `only the current document's answers about the pointer are passed on`() async throws {
		try await window { window in
			try await window.show()
			let number = try #require(window.asked)
			let box = CGRect(x: 900, y: 10, width: 40, height: 30)
			window.say(.pointer(sequence: number - 1, ask: 1, control: box))
			#expect(window.view.answers.isEmpty, "the document before's")
			window.say(.pointer(sequence: number, ask: 1, control: box))
			#expect(window.view.answers == [PointerAnswer(ask: 1, control: box)])
			window.navigate(to: "/")
			window.say(.pointer(sequence: number, ask: 2, control: nil))
			#expect(window.view.answers.count == 1, "the new document's number is a later one")
		}
	}

	@Test func `the page's preference, its drag of files and its route go to the window`() async throws {
		try await window { window in
			try await window.signIn()
			window.say(.hello(.dark))
			window.say(.appearance(.light))
			#expect(window.view.appearances == [.dark, .light])
			let file = DraggedFile(file: "1", name: "a.txt")
			window.say(.drag(files: [file]))
			#expect(!window.view.fileDrag.contains("offer 1"), "a covered page offers nothing")
			try window.ready()
			window.say(.drag(files: [file]))
			window.say(.download(ask: 3, url: nil))
			window.say(.bye)
			#expect(window.view.fileDrag == ["reset", "offer 1", "download 3", "reset"])
			let moves = window.view.historyMoves
			window.say(.route)
			#expect(window.view.historyMoves == moves + 1)
		}
	}

	@Test func `Home asks a shown page for the Pi's root, a covered one for nothing`() async throws {
		try await window { window in
			try await window.signIn()
			window.model.goHome()
			try window.ready()
			window.model.goHome()
			try await until("the page asked for the root") { window.page.runs.contains("navigate /") }
			#expect(window.page.runs.count { $0 == "navigate /" } == 1)
		}
	}

	@Test func `a hello on its way as the bridge falls silent leaves no retry asking`() async throws {
		// Show anyway between a retry's hello and its outcome: the hello can no longer fail, so it is delivered.
		try await window { window in
			try await window.show()
			// Lost once: signed in again, the route's document covered and recovered.
			window.start()
			window.fail(.cannotConnectToHost)
			try await window.signIn()
			try await window.heard()
			// The page breaks the app's scripts: its fresh hello is held on its way, the retry asking.
			window.page.holdsHellos = true
			window.say(.hello(.system))
			try await until("the hello runs") { window.page.messages.count { $0.isHello } >= 3 }
			window.page.failRun()
			try await until("the retry's hello runs") { window.page.messages.count { $0.isHello } >= 4 }
			// Cut off again: the fallback, over the document, the retry asking.
			window.fail(.networkConnectionLost, afterCommit: true)
			let before = try #require(fallback(window))
			#expect(before.retry == .asking && before.document)
			window.model.showAnyway()
			guard case .shown(let shown) = window.state else {
				Issue.record("not shown: \(window.state)")
				return
			}
			#expect(shown.retry == .clear, "delivered as it fell silent")
			// The held hello fails after all: its outcome is dropped. The page's next hello is answered, and its run
			// comes after the failed one's, so the failure was taken by then.
			window.page.failRun()
			window.page.holdsHellos = false
			window.say(.hello(.system))
			let answer = "hello \(try #require(window.asked))"
			try await until("the answer to the page's hello ran") { window.page.runs.contains(answer) }
			#expect(window.page.messages.count { $0.isHello } == 5, "the page got no fresh hello for the failure")
			guard case .loading(let loading) = window.state else {
				Issue.record("not covered: \(window.state)")
				return
			}
			#expect(loading.retry == .clear, "the dropped failure asks no retry")
		}
	}

	/// Why the app says no `hello` the table asked for.
	enum Unsaid: CaseIterable {
		/// It is silent: shown anyway.
		case silent
		/// The window has no values yet.
		case unmeasured
	}

	@Test(arguments: Unsaid.allCases)
	func `a hello the app does not say is delivered and leaves no retry asking`(_ unsaid: Unsaid) async throws {
		// A navigation under way and a retry owed: its end asks the retry, which the app does not say.
		let pi = StandInPi()
		let state: WindowState =
			switch unsaid {
			case .silent:
				.shown(
					WindowState.Shown(
						origin: pi.origin, bridge: .silent(latestHello: 4), navigation: WindowState.Navigation(),
						retry: .owed))
			case .unmeasured:
				.loading(
					WindowState.Loading(
						origin: pi.origin, document: true, navigation: WindowState.Navigation(), retry: .owed))
			}
		let window = WindowUnderTest(pi, machine: WindowMachine(state, recovered: false), measured: unsaid == .silent)
		#expect(window.model.apply(.navigationEnded(settled: true)).contains(.hello), "the retry is asked")
		switch window.state {
		case .shown(let shown): #expect(shown.retry == .clear && shown.navigation == nil)
		case .loading(let loading): #expect(loading.retry == .clear && loading.navigation == nil)
		default: Issue.record("\(window.state)")
		}
		// Nothing went to the page: no hello was numbered (the first values carry none), and none ran.
		#expect(window.outbox.sequence == 0 && window.page.messages.isEmpty)
		await window.end()
	}

	@Test func `the page receives the app's hello after each commit, the pointer after it, and each change of values`()
		async throws
	{
		try await window { window in
			try await window.signIn()
			try await until("the hello and the pointer ran") { window.page.runs.count == 2 }
			// The pointer given again as the sign-in started went nowhere: no Pi was trusted yet.
			#expect(window.page.runs == ["hello 1", "pointer 2"])
			try window.ready()
			var values = SafeAreas()
			values.insets.top = 52
			window.model.measured(values)
			window.navigate(to: "/w/next")
			try await until("the next hello and pointer ran") { window.page.runs.count == 5 }
			#expect(window.page.runs == ["hello 1", "pointer 2", "values 2", "hello 3", "pointer 3"])
			#expect(window.page.messages[2] == .values(sequence: 2, values: values))
			#expect(window.page.messages[3] == .hello(sequence: 3, values: values))
		}
	}

	@Test func `what the page tells after the window's view went changes nothing`() async throws {
		let pi = StandInPi()
		let shown = WindowState.shown(WindowState.Shown(origin: pi.origin, bridge: .asked(4)))
		let model = PageModel(
			WindowMachine(shown, recovered: false), connection: pi.connection, storeID: pi.store,
			outbox: BridgeOutbox())
		do { model.attach(StandInView(pi)) }
		model.navigationStarted()
		model.take(.bye)
		model.failed(.processEnded)
		#expect(model.state == shown)
	}

	@Test func `a script that ends after the window's view went reaches no table`() async throws {
		let pi = StandInPi()
		let page = StandInPage()
		page.holdsHellos = true
		defer { page.release() }
		let outbox = BridgeOutbox()
		outbox.page = page
		outbox.update(SafeAreas())
		let covered = WindowState.loading(WindowState.Loading(origin: pi.origin, document: true))
		let model = PageModel(
			WindowMachine(covered, recovered: false), connection: pi.connection, storeID: pi.store, outbox: outbox)
		weak var gone: StandInView?
		do {
			let view = StandInView(pi)
			gone = view
			model.attach(view)
			model.take(.hello(.system))
			try await until("the app's hello runs") { page.messages.contains { $0.isHello } }
		}
		#expect(gone == nil, "the view released")
		let before = model.state
		// A fresh hello the failure might ask for would run at once.
		page.holdsHellos = false
		page.failRun()
		// Values sent now run after the failed hello's outcome was taken.
		var values = SafeAreas()
		values.insets.top = 1
		outbox.update(values)
		try await until("the values after it ran") { page.runs.contains { $0.hasPrefix("values") } }
		#expect(model.state == before, "no retry asked for a page no window shows")
		#expect(page.messages.count { $0.isHello } == 1)
	}

	// MARK: - Reload

	@Test func `Reload on a page shown reloads it in place, still shown, with no sign-in`()
		async throws
	{
		try await window { window in
			try await window.show()
			window.model.reload()
			#expect(window.view.loads.last == "reload")
			#expect(window.state.isShown)
			#expect(signIns(window) == 1)
		}
	}

	@Test func `Reload on the fallback signs in again`() async throws {
		try await window { window in
			try await window.show()
			window.crash()
			window.navigate(to: "/")
			window.crash()
			try #require(window.state.trouble == .crashed)
			window.model.reload()
			#expect(window.state == .connecting)
		}
	}

	@Test func `Reload while the window waits for the Pi asks it at once`() async throws {
		try await window { window in
			window.pi.connection.answer = nil
			try await until("waiting for the Pi") { window.state == .waitingForPi }
			window.model.reload()
			#expect(window.state == .connecting)
		}
	}

	// MARK: - Recovery

	@Test func `a Pi whose page never comes is waited for once, then the fallback, whose Reload shows it`()
		async throws
	{
		try await window { window in
			for _ in 0..<2 {
				try await window.openSignIn()
				try await until("the route asked for") { window.view.loads.last?.hasPrefix("load ") == true }
				window.start()
				window.fail(.cannotConnectToHost)
			}
			#expect(window.state == .fallback(.init(origin: window.pi.origin, reason: .unreachable, document: false)))
			#expect(signIns(window) == 2, "one sign-in, then one again after the wait")
			window.model.signIn()
			try await window.show()
			#expect(window.state.isShown && !window.model.machine.recovered)
			#expect(window.pi.redeemed.count == 1, "the kept sign-in each time")
			// Gone once its page showed: waited for a second, then signed in to again.
			let gone = ContinuousClock.now
			window.start()
			window.fail(.cannotConnectToHost)
			#expect(window.state == .waitingForPi)
			try await window.openSignIn()
			#expect(ContinuousClock.now - gone > .milliseconds(900))
		}
	}

	@Test func `a Pi that went away is asked for again and its document is trusted no more`() async throws {
		try await window { window in
			try await window.show()
			window.start()
			window.fail(.cannotConnectToHost)
			#expect(window.state == .waitingForPi)
			#expect(window.outbox.origin == nil, "the bridge trusts no document")
			window.readyForAny()
			#expect(!window.state.isShown, "the document of a Pi that went away is not shown")
		}
	}

	@Test func `the document of the sign-in before is not shown once the app signed in again on the same origin`()
		async throws
	{
		try await window { window in
			try await window.show()
			let before = try #require(window.asked)
			window.start()
			window.fail(.timedOut)
			try await window.openSignIn()
			try await until("the root asked for again") { window.view.loads.last == "load /" }
			window.start()
			window.readyForAny()
			// Its bridge starts again: answered, and it says ready.
			window.say(.hello(.system))
			window.readyForAny()
			window.fail(.cancelled)
			window.readyForAny()
			#expect(!window.state.isShown, "the document before the new sign-in is trusted no more")
			#expect(window.outbox.sequence > before, "the numbers grow across a new sign-in")
		}
	}

	@Test func `a route recorded as a sign-in starts is the one shown, not the one the page left before`()
		async throws
	{
		try await window { window in
			try await window.show()
			window.navigate(to: "/a")
			window.model.addressChanged()
			// The page moves on, and the person signs in before the move's address change is told (WebKit tells it
			// on a later turn).
			window.view.address = URL(string: "\(window.pi.origin)/b")
			window.model.signIn()
			#expect(window.model.shownRoute == "/b")
		}
	}

	@Test(arguments: [false, true])
	func `a document cut off mid-load is waited for and its route signed in to again, also after a bye`(bye: Bool)
		async throws
	{
		try await window { window in
			try await window.show()
			window.start()
			window.commit("/cut-once")
			if bye { window.say(.bye) }
			window.fail(.networkConnectionLost, afterCommit: true)
			#expect(window.state == .waitingForPi)
			try await window.signIn()
			#expect(window.view.loads.last == "load /cut-once", "the route, not the root")
			try window.ready()
			#expect(window.state.isShown)
		}
	}

	@Test func `a document cut off again after the wait is the fallback, whose Show anyway shows it`() async throws {
		try await window { window in
			try await window.show()
			let answered = try #require(window.asked)
			for _ in 0..<2 {
				window.start()
				window.commit("/cut")
				window.fail(.networkConnectionLost, afterCommit: true)
				if window.state == .waitingForPi { try await window.openSignIn() }
				try await until("the route asked for") {
					window.view.loads.last == "load /cut" || fallback(window) != nil
				}
			}
			let fallback = try #require(fallback(window))
			#expect(fallback.reason == .unreachable && fallback.document && fallback.navigation == nil)
			#expect(fallback.latestHello.map { $0 > answered } == true, "\(fallback)")
			#expect(window.state.offersShowAnyway)
			window.model.showAnyway()
			#expect(window.state.isShown && !window.model.machine.recovered)
		}
	}

	@Test(arguments: [URLError.Code.cancelled, .cannotParseResponse])
	func `a document whose load is stopped or garbled after its commit does not sign in again`(code: URLError.Code)
		async throws
	{
		try await window { window in
			try await window.show()
			window.start()
			window.commit("/stall")
			window.fail(code, afterCommit: true)
			window.navigate(to: "/")
			try window.ready()
			#expect(window.state.isShown && signIns(window) == 1)
		}
	}

	@Test func `the end of the page's process reloads it in place, never a sign-in`() async throws {
		try await window { window in
			try await window.show()
			window.view.address = URL(string: "\(window.pi.origin)/w/pi?tab=2")
			window.crash()
			#expect(window.view.loads.last == "reload")
			#expect(window.model.machine.recovered)
			window.navigate(to: "/w/pi?tab=2")
			try window.ready()
			#expect(window.state.isShown && !window.model.machine.recovered, "a page shown gives the recovery back")
			#expect(signIns(window) == 1)
		}
	}

	@Test func `a second end of the page's process before it is shown is the fallback, whose Reload signs in`()
		async throws
	{
		try await window { window in
			try await window.show()
			window.crash()
			window.navigate(to: "/")
			window.crash()
			#expect(window.state == .fallback(.init(origin: window.pi.origin, reason: .crashed, document: false)))
			#expect(!window.state.offersShowAnyway)
			window.model.signIn()
			try await window.show()
			#expect(window.pi.redeemed.count == 1, "the kept sign-in")
		}
	}

	@Test
	func `a document ready during a navigation whose process ends is not shown, and a second end is the fallback`()
		async throws
	{
		try await window { window in
			try await window.show()
			window.crash()
			window.navigate(to: "/")
			window.start()
			try window.ready()
			guard case .loading(let loading) = window.state, case .answered = loading.bridge else {
				Issue.record("not ready during the navigation: \(window.state)")
				return
			}
			window.crash()
			#expect(window.state.trouble == .crashed)
		}
	}

	@Test func `an end of the page's process before the route's document committed loads the route`() async throws {
		try await window { window in
			try await window.show()
			window.view.address = URL(string: "\(window.pi.origin)/w/pi?tab=2")
			window.model.signIn()
			try await window.openSignIn()
			try await until("the route asked for") { window.view.loads.last == "load /w/pi?tab=2" }
			window.crash()
			#expect(window.view.loads.last == "load /w/pi?tab=2", "not a reload of the sign-in's document")
			#expect(window.view.loads.count { $0 == "load /w/pi?tab=2" } == 2)
		}
	}

	@Test func `a script failing while the web view has no address is the end of the page's process`() async throws {
		try await window { window in
			try await window.signIn()
			try await window.heard()
			window.page.holdsHellos = true
			window.say(.hello(.system))
			try await until("the hello runs") { window.page.messages.count { $0.isHello } >= 2 }
			window.view.hasAddress = false
			window.page.failRun()
			// Values sent now run after the failure was taken.
			var values = SafeAreas()
			values.insets.top = 1
			window.outbox.update(values)
			try await until("the values after it ran") { window.page.runs.last?.hasPrefix("values") == true }
			#expect(window.page.messages.count { $0.isHello } == 2, "no fresh hello")
			guard case .loading(let loading) = window.state else {
				Issue.record("not covered: \(window.state)")
				return
			}
			#expect(loading.retry == .clear, "no fresh hello to a page whose process ended")
		}
	}

	@Test
	func `a covered page whose scripts fail is said one fresh hello, then the fallback, whose Show anyway shows it`()
		async throws
	{
		try await window { window in
			try await window.show()
			let answered = try #require(window.asked)
			window.page.holdsHellos = true
			window.say(.hello(.system))
			try await until("the hello runs") { window.page.messages.count { $0.isHello } >= 2 }
			window.page.failRun()
			try await until("the retry's hello runs") { window.page.messages.count { $0.isHello } >= 3 }
			window.page.failRun()
			try await until("the fallback") { window.state.trouble == .notReady }
			let fallback = try #require(fallback(window))
			#expect(fallback.document && fallback.navigation == nil && fallback.retry == .clear, "\(fallback)")
			#expect(fallback.latestHello.map { $0 > answered } == true, "\(fallback)")
			#expect(!window.model.machine.recovered, "no recovery spent")
			window.model.showAnyway()
			#expect(
				window.state
					== .shown(.init(origin: window.pi.origin, bridge: .silent(latestHello: fallback.latestHello))))
		}
	}

	@Test func `a page that never says ready offers Show anyway after 8 s in loading, not before`() async throws {
		try await window { window in
			try await window.signIn()
			try await Task.sleep(for: .seconds(4))
			try await until("the app said hello") { window.asked != nil }
			try window.ready()
			window.navigate(to: "/")
			// The first entry's 8 s pass meanwhile.
			try await Task.sleep(for: .seconds(6))
			#expect(window.state.trouble == nil, "not before 8 s in loading")
			try await until("slow") { window.state.trouble == .notReady }
			#expect(PageModel.slowAfter == .seconds(8), "as Radius")
			#expect(window.state.offersShowAnyway && !window.state.isShown)
			window.model.showAnyway()
			#expect(window.state.isShown)
		}
	}

	@Test(arguments: [
		(URLError.Code.cannotConnectToHost, true), (.networkConnectionLost, true), (.notConnectedToInternet, true),
		(.cannotFindHost, true), (.dnsLookupFailed, true), (.timedOut, true), (.cancelled, false),
		(.httpTooManyRedirects, false), (.cannotParseResponse, false), (.badServerResponse, false),
	])
	func `a failed load means the Pi is gone only when it could not be reached`(code: URLError.Code, gone: Bool)
		async throws
	{
		try await window { window in
			try await window.show()
			window.start()
			window.fail(code)
			#expect((window.state == .waitingForPi) == gone, "\(window.state)")
		}
	}

	// MARK: - Measuring

	@Test func `a hello heard while measuring is answered once the window is measured`() async throws {
		try await window(measured: false) { window in
			try await window.openSignIn()
			try await until("signed in, waiting for a window") {
				window.state == .measuring(origin: window.pi.origin)
			}
			window.say(.hello(.system))
			#expect(window.state == .measuring(origin: window.pi.origin, helloOwed: true))
			window.measure()
			try await until("the hello answered once measured") { window.page.messages.contains { $0.isHello } }
			#expect(window.view.loads.last == "load /")
		}
	}

	@Test func `a commit before the window is measured has the app say hello once it is`() async throws {
		try await window(measured: false) { window in
			try await window.openSignIn()
			try await until("signed in, waiting for a window") {
				window.state == .measuring(origin: window.pi.origin)
			}
			window.navigate(to: "/before-measurement")
			#expect(window.state == .measuring(origin: window.pi.origin, helloOwed: true))
			window.measure()
			try await until("the app said hello once measured") { window.page.messages.contains { $0.isHello } }
		}
	}

	@Test func `a measurement while no run goes on loads nothing, the next run loads the route`() async throws {
		try await window(measured: false) { window in
			try await window.openSignIn()
			try await until("signed in, waiting for a window") {
				window.state == .measuring(origin: window.pi.origin)
			}
			window.runs[0].cancel()
			await window.runs[0].value
			window.measure()
			#expect(window.view.loads == ["open /_pi-roam/signed-in"], "measured with no run: no route")
			#expect(window.state == .measuring(origin: window.pi.origin), "the next run takes the measurement")
			window.run()
			try await until("the route asked for") { window.view.loads.last == "load /" }
			#expect(signIns(window) == 1, "no sign-in again")
		}
	}

	// MARK: - Runs

	/// A window whose first run asked the Pi a question left unanswered and was given up, and whose second run
	/// started: `body` gets the window, its question answered "no Pi" once `body` lets it go (`answerGivenUp`).
	private func runGivenUp(
		measured: Bool = true, _ body: (WindowUnderTest, _ answerGivenUp: () async -> Void) async throws -> Void
	) async throws {
		try await window(measured: measured, running: false) { window in
			window.pi.connection.holdsAsks = true
			let first = window.run()
			try await until("the first run asked") { window.pi.connection.asks == 1 }
			first.cancel()
			window.pi.connection.holdsAsks = false
			window.run()
			try await body(window) {
				window.pi.connection.answer = nil
				window.pi.connection.release()
				await first.value
				window.pi.connection.answer = window.pi.origin
			}
		}
	}

	@Test func `a run given up cannot cover the page the next run showed`() async throws {
		try await runGivenUp { window, answerGivenUp in
			try await window.show()
			await answerGivenUp()
			#expect(window.state.isShown, "the run given up does not cover the page")
		}
	}

	@Test func `a run given up leaves the root the next run signed in to`() async throws {
		try await runGivenUp(measured: false) { window, answerGivenUp in
			try await window.openSignIn()
			try await until("the second run signed in") { window.state == .measuring(origin: window.pi.origin) }
			await answerGivenUp()
			#expect(window.state == .measuring(origin: window.pi.origin), "the run given up drops no root")
			window.measure()
			try await until("the route asked for") { window.view.loads.last == "load /" }
		}
	}

	@Test func `a run started again while unmeasured stays measuring, and loads the route once measured`()
		async throws
	{
		try await window(measured: false) { window in
			try await window.openSignIn()
			try await until("signed in, waiting for a window") {
				window.state == .measuring(origin: window.pi.origin)
			}
			window.runs[0].cancel()
			window.run()
			try await until("the second run started") { window.model.runs == 2 }
			#expect(window.state == .measuring(origin: window.pi.origin) && signIns(window) == 1)
			window.measure()
			try await until("the route asked for") { window.view.loads.last == "load /" }
		}
	}

	@Test func `a load under way at a restart is still followed, and its failure is the Pi lost`() async throws {
		try await window { window in
			try await window.show()
			window.start()
			let asks = window.pi.connection.asks
			window.runs[0].cancel()
			await window.runs[0].value
			window.run()
			try await until("the second run started") { window.model.runs == 2 }
			#expect(window.pi.connection.asks == asks, "no sign-in at the restart")
			window.fail(.timedOut)
			#expect(window.state == .waitingForPi)
			try await window.show()
		}
	}

	@Test func `a navigation ending between two runs is seen, and the run after it leaves the cover`() async throws {
		try await window { window in
			try await window.show()
			window.start()
			window.say(.signedOut(sequence: try #require(window.asked)))
			window.runs[0].cancel()
			await window.runs[0].value
			window.fail(.cancelled)
			#expect(window.state == .signedOut(origin: window.pi.origin), "its end applied the signedOut, with no run")
			let loads = window.view.loads
			window.run()
			try await until("the second run started") { window.model.runs == 2 }
			#expect(window.state == .signedOut(origin: window.pi.origin) && window.view.loads == loads)
		}
	}

	@Test func `a run started again keeps what is left of the 8 s`() async throws {
		try await window { window in
			try await window.signIn()
			let entered = ContinuousClock.now
			try await Task.sleep(for: .seconds(5))
			window.runs[0].cancel()
			window.run()
			try await until("slow") { window.state.trouble == .notReady }
			#expect(ContinuousClock.now - entered < .seconds(11), "not 8 s after the restart")
		}
	}

	@Test func `a replaced run's timer marks nothing once no run goes on`() async throws {
		try await window { window in
			try await window.signIn()
			let replacing = window.run()
			try await until("the replacing run started") { window.model.runs == 2 }
			replacing.cancel()
			await replacing.value
			try await Task.sleep(for: .seconds(9))
			#expect(window.state.trouble == nil, "slow with no run: \(window.state)")
			let restarted = ContinuousClock.now
			window.run()
			try await until("slow") { window.state.trouble == .notReady }
			#expect(ContinuousClock.now - restarted < .seconds(2), "at once, not after 8 s of a timer of its own")
		}
	}

	@Test func `a run given up while it waits for its post starts nothing, and a replaced one applies nothing`()
		async throws
	{
		for cancelled in [true, false] {
			try await window { window in
				window.pi.holdsPosts = true
				try await window.openSignIn()
				try await until("the link posted, held") { window.pi.posts == 1 }
				let asks = window.pi.connection.asks
				if cancelled { window.runs[0].cancel() }
				let second = window.run()
				try await until("the second run started") { window.model.runs == 2 }
				second.cancel()
				window.pi.release()
				await window.runs[0].value
				await second.value
				#expect(window.state == .redeeming(origin: window.pi.origin, refusedOnce: false), "\(window.state)")
				#expect(window.pi.connection.asks == asks, "nothing asked")
				#expect(window.view.loads == ["open /_pi-roam/signed-in"], "no route loaded")
			}
		}
	}

	@Test func `runs started again during the window's own post wait for it and sign in once with its sign-in`()
		async throws
	{
		try await window { window in
			window.pi.holdsPosts = true
			try await window.openSignIn()
			try await until("the link posted, held") { window.pi.posts == 1 }
			let asks = window.pi.connection.asks
			window.runs[0].cancel()
			let second = window.run()
			try await until("the second run started") { window.model.runs == 2 }
			second.cancel()
			window.run()
			try await until("the third run started") { window.model.runs == 3 }
			#expect(signIns(window) == 1, "the new sign-in waits for the post")
			window.pi.release()
			try await window.show()
			#expect(window.pi.connection.asks == asks + 1, "one origin asked, by the latest run")
			#expect(window.pi.connection.links == 1 && window.pi.redeemed.count == 1)
			#expect(window.pi.checks == [StandInPi.signIn(for: "token-1")], "the post's sign-in, checked and reused")
		}
	}

	@Test func `a run started again while its link is asked for posts no stale link`() async throws {
		try await window { window in
			window.pi.connection.holdsLinks = true
			try await window.openSignIn()
			try await until("its link asked for") { window.pi.connection.linkAsks == 1 }
			window.runs[0].cancel()
			window.run()
			try await until("the second run started") { window.model.runs == 2 }
			window.pi.connection.release()
			try await window.signIn()
			#expect(window.pi.connection.links == 2 && window.pi.posts == 1, "the second link only posted")
		}
	}

	/// Runs `body` on a window shown at `/w/pi?tab=2#end`, its run given up and its page's process ended: a reload waits
	/// for the next run.
	private func crashedWithNoRun(_ body: (WindowUnderTest) async throws -> Void) async throws {
		try await window { window in
			try await window.show()
			window.view.address = URL(string: "\(window.pi.origin)/w/pi?tab=2#end")
			window.model.addressChanged()
			window.runs[0].cancel()
			await window.runs[0].value
			let loads = window.view.loads
			window.crash()
			guard case .loading(let loading) = window.state, !loading.document, window.model.machine.recovered else {
				Issue.record("not crashed: \(window.state)")
				return
			}
			#expect(window.view.loads == loads, "no load with no run")
			try await body(window)
		}
	}

	@Test func `a crash while no run goes on reloads at the next run`() async throws {
		try await crashedWithNoRun { window in
			window.run()
			try await until("reloaded by the next run") { window.view.loads.last == "reload" }
		}
	}

	@Test func `a deferred reload is dropped by a document committed before the next run`() async throws {
		try await crashedWithNoRun { window in
			window.navigate(to: "/w/other")
			let loads = window.view.loads
			window.run()
			try await until("the next run started") { window.model.runs == 2 }
			#expect(window.view.loads == loads, "no reload of it")
		}
	}

	@Test func `a navigation under way at the next run is let finish, and its commit drops the reload`() async throws {
		try await crashedWithNoRun { window in
			window.start()
			let loads = window.view.loads
			window.run()
			try await until("the next run started") { window.model.runs == 2 }
			#expect(window.view.loads == loads, "no reload while it is under way")
			window.commit("/w/other")
			window.finish()
			#expect(window.view.loads == loads, "no reload over it")
		}
	}

	@Test func `a navigation under way at the next run that fails, or stopped before it, leaves the crashed route`()
		async throws
	{
		for stoppedBefore in [false, true] {
			try await crashedWithNoRun { window in
				window.start()
				if stoppedBefore { window.fail(.cancelled) }
				window.run()
				try await until("the next run started") { window.model.runs == 2 }
				if !stoppedBefore { window.fail(.cancelled) }
				// The crashed document's route, with its query and fragment, not a reload.
				try await until("the crashed route loads") { window.view.loads.last == "load /w/pi?tab=2#end" }
			}
		}
	}

	@Test func `a navigation under way at the next run after a crash before the route's commit is let finish`()
		async throws
	{
		try await window { window in
			try await window.openSignIn()
			try await until("the route asked for") { window.view.loads.last == "load /" }
			window.start()
			window.runs[0].cancel()
			await window.runs[0].value
			window.crash()
			#expect(window.model.machine.recovered)
			window.start()
			let loads = window.view.loads
			window.run()
			try await until("the next run started") { window.model.runs == 2 }
			window.commit("/w/other")
			window.finish()
			#expect(window.view.loads == loads, "no load over it")
		}
	}
}

extension HostMessage {
	/// Whether it is the app's `hello`.
	var isHello: Bool {
		if case .hello = self { true } else { false }
	}
}
