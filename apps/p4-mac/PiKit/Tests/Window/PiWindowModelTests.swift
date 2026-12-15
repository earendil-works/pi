// The window's model (PiWindowModel.swift) with its real WebPage against a stand-in Pi (TestPi.swift): the app signs
// the web view in itself in p4's `/_p4/signed-in` and opens the Pi's root, which starts with the sign-in, never the
// link's page; a sign-in again (the person's, which loads the page's route, a second window on the Pi) checks the kept
// sign-in and reuses it, and redeems a fresh link only when the Pi refuses it; an owner link used up before the app
// redeemed it is replaced by a fresh one at once; a sign-in document that never comes times out and the window waits,
// spending no link; a page that says `signedOut` (with no sign-in, the signed-out page's real script) signs the window
// out, its `ready` after it changing nothing, until the person signs in; Back from the first root to the sign-in's
// document is cancelled, and the document before a sign-in cannot navigate while the window connects; each Pi has a
// data store of its own, persistent, and its page reads its own sign-in; the page stays covered after its document
// committed and finished loading, until it said `ready` in the app's version to the latest `hello` the app sent (after
// its commit, or answering the page's own `hello`), and again for each new document (a reload, a page restored from the
// back-forward cache, which gets the current values again) and each page `hello`; an older number or another version
// show nothing; a `bye` covers until a `ready` answers a later `hello`; the app's `hello` reaches the page before the
// pointer given again after it; the shared stand-in page (p4's real page bridge) is shown by its own bridge with the
// window's values, and answers the pointer: its control a box, its bar free; the app's messages reach only a document
// on the Pi's origin; the window and its cover follow the page's light or dark preference; the window takes only the
// current document's answers about the pointer, in its version; a `hello` in another version covers a shown page; a
// document that is being navigated away from cannot show itself (also one still loading whose load the navigation
// replaced), but is shown once that navigation is cancelled if it said `ready` meanwhile, not while another navigation
// replaced it, and once that one ends without a commit too; the document of a navigation that replaced a stalled load
// is shown once it said `ready`; a page `hello` or a commit before the window is measured has the app say `hello` once
// it is; a document cut off mid-load is waited for and its route signed in to again, also once its bridge said `bye`,
// and cut off again it gets the fallback, whose Show anyway shows it; a page whose process ended is reloaded in place,
// never signed in to again, its route loaded when its document had not committed yet, and ended again before it was
// shown it gets the fallback (also when its document said `ready` during a navigation), whose Reload signs in with the
// kept sign-in; a covered page whose scripts fail is said one fresh `hello`, then gets the fallback, but scripts that
// fail with the page's process are its end, which reloads it in place or gives the fallback for a crash, and no `hello`
// goes to the dead page; a page that never says `ready` offers Show anyway after 8 s in `loading`, not after 8 s since
// an entry before; a document of no origin is no document of the Pi; a load the Pi answered but that ended without a
// document (a redirect loop) ends only that navigation, and one the Pi garbled after its commit does not sign in again;
// a run given up changes nothing in the next run's window; a run started again picks the window up where it is (the
// page stays, a load under way at the restart is followed, a sign-in step starts over once the window's owner link post
// ended, a navigation between two runs is seen, the 8 s count on); a Pi that went away is waited for a second and
// signed in to again, one whose page never comes (its channel and its sign-in answering) gets the fallback after the
// second try, whose Reload shows it, and the document it showed is trusted no more, also once the app signed in again
// on the same origin: its `ready` does not show it, also after its `hello` was answered; a window that hosts the page
// anew counts nothing free until the page answers, and a measurement while no run goes on loads no route, the next run
// loads it, and its drag, forwarder and keyboard are gone with it, a page dialog open on it is answered with cancel and
// none comes to it any more, as is one whose document another replaced or whose process ended, and none comes while no
// document of the signed-in Pi is current (signing in, its Pi gone, its root loading), one of the current document does
// also before its `ready`; a dialog of a frame from another site says whose it is; a window has no tabs; two windows on
// one Pi are both shown, sharing its one sign-in, also when they open at once with nothing kept (one link redeemed,
// also when one closes while it waits for its turn); a link a person follows to another site, in the window or a new
// one, and one for a new window to the Pi's own pages or a mail opens outside, a script going elsewhere or a link to
// another app's scheme opens nothing, and the window stays; the pointer goes to the page, the latest once the one
// before came, is taken back while a new document loads covered (the window drags as any then), goes to it once it is
// shown, and again with a new number, also when away (`nil`), to a document restored from the back-forward cache and to
// a new bridge in it; a bridge that stops (`bye`) has it given again, its free answer counting no more. The tests name
// p4's path and key as p4 does (`/_p4/signed-in`, `pi.sign-in`), not by the app's constants.

import AppKit
import Foundation
import SwiftUI
import Synchronization
import Testing
import WebKit

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct PiWindowModelTests {
		/// A model for `pi`, given to `body` with what holds it (`Held`; another window's model of the same Pi too).
		///
		/// Their runs and windows end with `body`, also after a failure (Astra, review round 18): its loads stopped
		/// first (a held or slow load would keep the store in use past its removal: Astra, review round 21), every run
		/// cancelled and awaited, every window closed. Then the Pi's data store, persistent and made for this test
		/// (each TestPi has a new directory), is removed and `body`'s failure thrown again. Links to other sites go to
		/// `open`; none is expected by default.
		private func holding(
			_ pi: TestPi, localPi: LocalPi? = nil, refreshPis: RefreshPisAction = RefreshPisAction(directory: nil),
			open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
			_ body: (Held) async throws -> Void
		) async throws {
			_ = NSApplication.shared
			var failure: (any Error)?
			// The model, its runs and its windows end with this block: nothing holds the page and its store after it.
			do {
				let held = Held(
					PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), localPi: localPi, refreshPis: refreshPis,
						open: open))
				do { try await body(held) } catch { failure = error }
				let all = [held] + held.others
				for held in all { held.model.page.stopLoading() }
				// Every run cancelled before any is awaited: meanwhile another would start a load (Astra,
				// review round 23).
				for run in all.flatMap(\.runs) { run.cancel() }
				for run in all.flatMap(\.runs) { await run.value }
				for window in all.flatMap(\.windows) {
					NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
				}
			}
			try await pi.removeStore()
			if let failure { throw failure }
		}

		/// A test's model with the runs it started and the windows it was attached to, all ended with the test.
		@MainActor private final class Held {
			let model: PiWindowModel
			private(set) var runs: [Task<Void, Never>] = []
			private(set) var windows: [NSWindow] = []
			/// The models of other windows on the same Pi.
			private(set) var others: [Held] = []

			init(_ model: PiWindowModel) {
				self.model = model
			}

			/// Another window's model of the same Pi, ended with this one.
			func another(_ pi: TestPi) -> Held {
				let other = Held(
					PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), open: { Issue.record("opened \($0)") }))
				others.append(other)
				return other
			}

			/// Starts a run of the model.
			@discardableResult func run() -> Task<Void, Never> {
				let run = Task { [model] in await model.run() }
				runs.append(run)
				return run
			}

			/// Attaches the model to `window`.
			func attach(_ window: NSWindow) {
				windows.append(window)
				model.attach(to: window)
			}
		}

		/// A model showing `pi` in a window of its own (`body` gets both), running until `body` returns (`holding`).
		private func running(
			_ pi: TestPi, localPi: LocalPi? = nil, refreshPis: RefreshPisAction = RefreshPisAction(directory: nil),
			open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
			_ body: (PiWindowModel, NSWindow) async throws -> Void
		) async throws {
			try await holding(pi, localPi: localPi, refreshPis: refreshPis, open: open) { held in
				let window = testWindow()
				held.attach(window)
				held.run()
				try await body(held.model, window)
				let id = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
				#expect(
					await WKWebsiteDataStore.allDataStoreIdentifiers.contains(id),
					"the model used the Pi's own persistent store")
			}
		}

		/// A window for a model, as the app's: titled with its window buttons, its content under the title bar.
		private func testWindow() -> NSWindow {
			NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
		}

		/// A model for `pi` whose first run asked the command channel a question left unanswered and was given up (a
		/// view's task ended), and whose second run started; `window` is attached first, if any.
		///
		/// `body` gets the model and the first run, which ends once its question timed out. Both runs end
		/// with `body` (`holding`).
		private func runGivenUp(
			_ pi: TestPi, window: NSWindow?, _ body: (PiWindowModel, Task<Void, Never>) async throws -> Void
		) async throws {
			try await holding(pi) { held in
				pi.silenceNextChannelRequest()
				if let window { held.attach(window) }
				let first = held.run()
				try await until("the first run asked") { pi.channel.requests.count == 1 }
				first.cancel()
				held.run()
				try await body(held.model, first)
			}
		}

		/// The number of the latest `hello` the app sent, while the window waits for its `ready` or shows its answer.
		private func asked(_ model: PiWindowModel) -> Int? {
			model.state.awaitedNumber
		}

		/// The window's fallback, if it shows one.
		private func theFallback(_ model: PiWindowModel) -> WindowState.Fallback? {
			if case .fallback(let fallback) = model.state { fallback } else { nil }
		}

		/// What p4's page does once the values of the app's latest `hello` are on screen: `ready` with their
		/// number, in `version`.
		///
		/// The test's empty document has no bridge: the test answers for it.
		private func ready(_ model: PiWindowModel, version: Int = 1) async throws {
			try await until("the app said hello") { asked(model) != nil }
			try await post(model, "{ kind: 'ready', version: \(version), sequence: \(try #require(asked(model))) }")
		}

		/// The page says `ready` with the largest number there is: it counts for any `hello` the window waits for.
		private func readyForAny(_ model: PiWindowModel) async throws {
			try await post(model, "{ kind: 'ready', version: 1, sequence: \((1 << 53) - 1) }")
		}

		/// The page's bridge says `hello` in `version`, following the system's scheme.
		private func hello(_ model: PiWindowModel, version: Int = 1) async throws {
			let message =
				version == 1
				? "{ kind: 'hello', version: 1, appearance: 'system' }" : "{ kind: 'hello', version: \(version) }"
			try await post(model, message)
		}

		/// Posts `messages` (JavaScript objects) from the page to the app, in order.
		private func post(_ model: PiWindowModel, _ messages: String...) async throws {
			_ = try await model.page.callJavaScript(
				messages.map { "window.webkit.messageHandlers.piHost.postMessage(\($0));" }.joined())
		}

		/// The sign-in the page's document reads, as p4's page does.
		private func signIn(of model: PiWindowModel) async throws -> String? {
			try await model.page.callJavaScript("return localStorage.getItem('pi.sign-in')") as? String
		}

		/// The sign-in the Pi's empty document read at its start, as p4's page head reads it.
		private func signInAtStart(of model: PiWindowModel) async throws -> String? {
			try await model.page.callJavaScript("return window.signInAtStart") as? String
		}

		/// How many times the window opened `/_p4/signed-in`: once per sign-in.
		private func signInDocuments(_ pi: TestPi) -> Int {
			pi.pages.filter { $0 == TestPi.signedIn }.count
		}

		/// The number of times the Pi was asked for its root.
		private func roots(_ pi: TestPi) -> Int {
			pi.pages.filter { $0 == "/" }.count
		}

		/// Ends the page's web content process: only the one of the web view in `view`, by WebKit's own key for it (no
		/// public API names it; astra, review round 1).
		///
		/// The process ended.
		@discardableResult private func endProcess(_ view: NSView) throws -> pid_t {
			let process = try #require(self.process(of: view))
			try #require(kill(process, SIGKILL) == 0)
			return process
		}

		/// The web content process of the web view in `view`, if it has one.
		private func process(of view: NSView) -> pid_t? {
			(view.anyWebView?.value(forKey: "_webProcessIdentifier") as? pid_t).flatMap { $0 > 1 ? $0 : nil }
		}

		/// Has the covered page hold the app's next script and say `hello`, then ends the page's process (the one of
		/// `view`) while the app's `hello` answering it is under way, held: the process ended.
		@discardableResult private func holdingTheAppsHello(_ model: PiWindowModel, _ view: NSView) async throws
			-> pid_t
		{
			try await until("the app said hello") { asked(model) != nil }
			let before = try #require(asked(model))
			// In one script: one of the app's still on its way would hold the page before a second ran.
			_ = try await model.page.callJavaScript(
				"""
				window.addEventListener('pi-host', () => { for (;;); });
				window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1, appearance: 'system' });
				""")
			try await until("the app's hello under way") { asked(model).map { $0 > before } ?? false }
			return try endProcess(view)
		}

		/// Waits until the Pi's page loaded.
		private func loaded(_ model: PiWindowModel, _ pi: TestPi) async throws {
			// The model's committed document too: WebKit names a load's address, and may say it loads nothing, before
			// the load starts (a test went on before the root committed, under load).
			try await until("the Pi's page loaded") {
				!model.page.isLoading && model.page.url?.port == pi.port && model.page.url?.path() != TestPi.signedIn
					&& model.state.page?.document == true
			}
		}

		@Test func theAppSignsInItselfAndTheRootStartsSignedInAndTheNextSignInReusesIt() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await loaded(model, pi)
				let token = try #require(pi.redeemed.first)
				#expect(pi.pages == ["/_p4/signed-in", "/"])
				#expect(pi.checks.isEmpty, "nothing kept: nothing to ask about")
				#expect(
					try await signInAtStart(of: model) == TestPi.signIn(for: token),
					"the root read the sign-in at its start")
				// A run started again (SwiftUI's task) picks the window up as it is: the page stays, nothing is asked
				// (owner, 2026-12-05).
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/pi?tab=2#end')")
				try await ready(model)
				let shown = model.state
				let asked = pi.channel.requests.count
				first.cancel()
				await first.value
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				#expect(
					model.state == shown && pi.channel.requests.count == asked && pi.pages.count == 2, "\(pi.pages)")
				// The next sign-in (the person's Reload or Sign in) checks the kept sign-in and reuses it, and loads
				// the page's route, a move inside the document too (Astra, review round 37).
				model.signIn()
				try await until("the route loaded again") { pi.pages.count == 4 && !model.page.isLoading }
				#expect(pi.pages == ["/_p4/signed-in", "/", "/_p4/signed-in", "/w/pi?tab=2"])
				#expect(model.page.url?.fragment() == "end")
				#expect(pi.checks == [TestPi.signIn(for: token)])
				#expect(pi.counts.links == 1 && pi.counts.signIns == 1, "no link asked for, none redeemed")
				#expect(try await signInAtStart(of: model) == TestPi.signIn(for: token))
			}
		}

		@Test func twoWindowsOnOnePiAreBothShownSharingItsOneSignInOnItsOneStore() async throws {
			// Owner, 2026-12-02: Pi is a multi-window app; windows may show one Pi, each with a web view of its own on
			// the Pi's one data store. Owner, 2026-12-04: they share its one sign-in, as a browser's tabs.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let other = held.another(pi)
				held.attach(testWindow())
				held.run()
				try await loaded(held.model, pi)
				other.attach(testWindow())
				other.run()
				try await loaded(other.model, pi)
				for model in [held.model, other.model] { try await ready(model) }
				#expect(held.model.state.isShown && other.model.state.isShown)
				#expect(held.model.page !== other.model.page)
				let token = TestPi.signIn(for: try #require(pi.redeemed.first))
				#expect(pi.redeemed.count == 1, "one owner link for both")
				#expect(pi.checks == [token], "the second window checked the first's sign-in")
				#expect(try await signInAtStart(of: other.model) == token)
			}
		}

		@Test(arguments: [0, 1])
		func windowsOfOnePiOpeningAtOnceWithNothingKeptRedeemOneLinkAlsoWhenOneOfThemCloses(_ closing: Int) async throws
		{
			// Opus, review rounds 37 and 38, Astra, round 39: each new link uses up the one before, so two windows
			// redeeming at once spent each other's and one ended on the fallback. One redeems at a time; the next
			// reuses the sign-in kept, also before its own document's storage has it (it did not in 7 of 8 tries), also
			// when the window that kept it closed (`closing` 0: the one posting; its post ends all the same) or one
			// waiting for its turn did (1). The first post is held until the others wait.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let windows = [held, held.another(pi), held.another(pi)]
				/// Whether `window` waits for a turn or redeems.
				@MainActor func redeeming(_ window: Held) -> Bool {
					if case .redeeming = window.model.state { return true }
					return false
				}
				windows[0].attach(testWindow())
				windows[0].run()
				try await until("the first link posted") { pi.posts == 1 }
				for window in windows.dropFirst() {
					window.attach(testWindow())
					window.run()
					try await until("waiting for its turn") { redeeming(window) }
				}
				for run in windows[closing].runs { run.cancel() }
				pi.holdRedeems(false)
				let open = windows.indices.filter { $0 != closing }.map { windows[$0] }
				for window in open { try await loaded(window.model, pi) }
				let token = try #require(pi.redeemed.first)
				for window in open {
					#expect(
						try await signInAtStart(of: window.model) == TestPi.signIn(for: token),
						"the root read the one sign-in")
				}
				#expect(pi.counts.links == 1 && pi.counts.signIns == 1, "\(pi.counts)")
			}
		}

		@Test func windowsWaitingForAnotherWindowsPostShareItAndOneSwitchedAwayGoesAtOnce() async throws {
			// One sign-in in flight per Pi; a window waiting for it holds nothing of its own.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let windows = [held, held.another(pi)]
				/// Whether `model` waits for the post or posts.
				@MainActor func redeeming(_ model: PiWindowModel) -> Bool {
					if case .redeeming = model.state { return true }
					return false
				}
				windows[0].attach(testWindow())
				windows[0].run()
				try await until("the first link posted, held") { pi.posts == 1 }
				windows[1].attach(testWindow())
				windows[1].run()
				try await until("the second waits for it") { redeeming(windows[1].model) }
				// The third, switched away while it waits: its run given up, nothing else holding it.
				weak var model: PiWindowModel?
				weak var page: WebPage?
				var run: Task<Void, Never>?
				do {
					let third = PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), open: { Issue.record("opened \($0)") })
					model = third
					page = third.page
					run = Task { await third.run() }
					try await until("the third waits for it") { redeeming(third) }
				}
				run?.cancel()
				try await until("the third's model and page gone") { model == nil && page == nil }
				#expect(pi.posts == 1 && pi.redeemed.isEmpty, "the first post still held")
				pi.holdRedeems(false)
				for window in windows { try await loaded(window.model, pi) }
				#expect(pi.counts.links == 1 && pi.counts.signIns == 1, "one owner link for all: \(pi.counts)")
			}
		}

		@Test func aWindowWhoseSharedSignInWasRefusedSignsInWithAFlightOfItsOwn() async throws {
			// A new flight only once the one a window waited for failed, without spending the table's one recovery.
			let pi = try TestPi()
			defer { pi.close() }
			pi.useUpNextLink()
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let windows = [held, held.another(pi)]
				windows[0].attach(testWindow())
				windows[0].run()
				try await until("the first link posted, held") { pi.posts == 1 }
				windows[1].attach(testWindow())
				windows[1].run()
				try await until("the second waits for it") {
					if case .redeeming = windows[1].model.state { return true }
					return false
				}
				// The first post is refused: its link was used up.
				pi.holdRedeems(false)
				for window in windows { try await loaded(window.model, pi) }
				#expect(!windows[1].model.machine.recovered, "signed in, not recovered from a failure")
			}
		}

		@Test func windowsThatSawTheirSharedSignInFailShareTheNextOne() async throws {
			// The windows that waited for a flight that failed share one more flight, not one each (a link each). (A
			// window waiting for a flight goes at once when switched away:
			// windowsWaitingForAnotherWindowsPostShareItAndOneSwitchedAwayGoesAtOnce.)
			let pi = try TestPi()
			defer { pi.close() }
			pi.useUpNextLink()
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let windows = [held, held.another(pi), held.another(pi)]
				windows[0].attach(testWindow())
				windows[0].run()
				try await until("the first link posted, held") { pi.posts == 1 }
				for window in windows.dropFirst() {
					window.attach(testWindow())
					window.run()
					try await until("waiting for it") {
						if case .redeeming = window.model.state { return true }
						return false
					}
				}
				// The first post is refused (its link used up); the next flight's post is held.
				pi.letRedeemsThrough(1)
				try await until("the next flight's link posted, held") { pi.posts == 2 }
				pi.holdRedeems(false)
				for window in windows { try await loaded(window.model, pi) }
				// The app's two links, and the one that used the first up.
				#expect(pi.counts.links == 3 && pi.posts == 2, "one more flight for all: \(pi.counts), \(pi.posts)")
			}
		}

		@Test func aWindowSwitchedAwayWhileItsPostIsUnderWayStillGivesTheOthersItsSignIn() async throws {
			// A post sent finishes, with the window that posted it, which goes after. The window is held to the post's
			// end deliberately: the post needs only its page, and this passes either way.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				weak var model: PiWindowModel?
				var run: Task<Void, Never>?
				do {
					let first = PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), open: { Issue.record("opened \($0)") })
					model = first
					run = Task { await first.run() }
					try await until("its link posted, held") { pi.posts == 1 }
				}
				held.attach(testWindow())
				held.run()
				try await until("the other waits for it") {
					if case .redeeming = held.model.state { return true }
					return false
				}
				run?.cancel()
				pi.holdRedeems(false)
				try await loaded(held.model, pi)
				#expect(pi.counts.links == 1 && pi.posts == 1, "its post kept, for the other: \(pi.counts)")
				try await until("the window that posted it gone after") { model == nil }
			}
		}

		@Test func aWindowSwitchedAwayWhileItsLinkIsAskedForGoesBeforeTheAnswerAndPostsNothing() async throws {
			// While its link is asked for, a flight holds the Pi's connection, not the window's page.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdOwnerLinks(true)
			defer { pi.holdOwnerLinks(false) }
			/// How many owner links were asked for.
			@MainActor func asked() -> Int {
				pi.channel.requests.count { $0 == #"{"kind":"command","name":"owner-link"}"# }
			}
			try await holding(pi) { _ in
				weak var model: PiWindowModel?
				weak var page: WebPage?
				var run: Task<Void, Never>?
				do {
					let window = PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), open: { Issue.record("opened \($0)") })
					model = window
					page = window.page
					run = Task { await window.run() }
					try await until("its link asked for") { asked() == 1 }
				}
				run?.cancel()
				let cancelled = ContinuousClock.now
				try await until("its model and page gone") { model == nil && page == nil }
				// Well before the ask's own end (CommandChannel.timeout, 5 s), which would free the page anyway.
				#expect(ContinuousClock.now - cancelled < .seconds(2), "gone at once")
				#expect(pi.counts.links == 0, "before the ask answered")
				pi.holdOwnerLinks(false)
				try await until("the link handed out") { pi.counts.links == 1 }
				try await Task.sleep(for: .milliseconds(300))
				#expect(pi.posts == 0, "nothing posted for a window gone")
			}
		}

		@Test func aRunStartedAgainWhileItsLinkIsAskedForPostsNoStaleLink() async throws {
			// The link that comes after its run was given up is not posted: the run started again waits for that
			// flight's end, then asks a link of its own.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdOwnerLinks(true)
			defer { pi.holdOwnerLinks(false) }
			try await holding(pi) { held in
				held.attach(testWindow())
				let first = held.run()
				try await until("its link asked for") {
					pi.channel.requests.contains(#"{"kind":"command","name":"owner-link"}"#)
				}
				first.cancel()
				held.run()
				// `run()` counts before it waits for the flight under way.
				try await until("the second run started") { held.model.pageModel.runs == 2 }
				pi.holdOwnerLinks(false)
				try await loaded(held.model, pi)
				#expect(pi.counts.links == 2 && pi.posts == 1, "the second link only posted: \(pi.counts), \(pi.posts)")
			}
		}

		@Test func aSignInFoundOnceTheWindowsSignInNoLongerCountsIsNotKeptForThePisWindows() async throws {
			// A check answered after the last window left keeps nothing for the Pi's windows. A test of the guard
			// itself (`keepForWindows` internal for it): the late check could not be staged, the windows of one Pi
			// sharing one store's storage.
			let pi = try TestPi()
			defer { pi.close() }
			let store = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
			try await holding(pi) { held in
				// No run going on: no sign-in of it counts.
				SignInGroup.keep(
					"late", of: pi.origin, for: held.model.pageModel, SignInGroup.Ticket(signIn: 0, run: 0))
				#expect(SignInGroup.kept[store] == nil)
			}
		}

		@Test func aSignInKeptOnAnotherOriginOfTheSameStoreIsNotUsed() async throws {
			// Opus and Astra, review round 39: a Pi started again on another port has the same data store, not the same
			// sign-in; its token must not go to the other origin.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				held.attach(testWindow())
				held.run()
				try await until("the first link posted") { pi.posts == 1 }
				let moved = try pi.listenOnAnotherPort()
				let other = held.another(pi)
				other.attach(testWindow())
				other.run()
				try await until("the other window waits for its turn") {
					if case .redeeming(let origin, _) = other.model.state { return origin == moved }
					return false
				}
				pi.holdRedeems(false)
				try await until("both loaded") {
					[held.model, other.model].allSatisfy { !$0.page.isLoading && $0.state.page?.document == true }
				}
				#expect(pi.counts.links == 2, "a link of its own: \(pi.counts)")
				let tokens = pi.redeemed
				try #require(tokens.count == 2)
				#expect(try await signInAtStart(of: other.model) == TestPi.signIn(for: tokens[1]))
				#expect(
					!pi.checks.contains(TestPi.signIn(for: tokens[0])),
					"the first origin's sign-in never checked: \(pi.checks)")
			}
		}

		@Test func eachPiHasADataStoreOfItsOwnAndItsPageReadsItsOwnSignIn() async throws {
			// Owner, 2026-11-28: a store per Pi. The reason given then, cookies (a browser shares them between the
			// ports of one host), is p3's: p4 keeps its sign-in in local storage, which is the origin's, port included.
			// The decision stands: cookies any page sets are still shared per host, and each Pi's data goes
			// with its store.
			let first = try TestPi()
			defer { first.close() }
			let second = try TestPi()
			defer { second.close() }
			try await running(first) { one, _ in
				try await loaded(one, first)
				try await running(second) { other, _ in
					try await loaded(other, second)
					// Each model used its Pi's own store (`running`), and the two are not one.
					let stores = [first, second].map { piDataStoreID(for: piDataDirectory($0.dataDirectory)) }
					#expect(stores[0] != stores[1])
					let firstToken = try #require(first.redeemed.first)
					let secondToken = try #require(second.redeemed.first)
					#expect(try await signIn(of: other) == TestPi.signIn(for: secondToken))
					for try await _ in one.page.reload() {}
					#expect(try await signIn(of: one) == TestPi.signIn(for: firstToken), "not the second Pi's")
				}
			}
		}

		@Test func anOwnerLinkUsedUpBeforeTheAppRedeemedItIsReplacedByAFreshOne() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			pi.useUpNextLink()
			try await running(pi) { model, _ in
				var waited = false
				try await until("the Pi's page loaded") {
					waited = waited || model.state == .waitingForPi
					return !model.page.isLoading && model.page.url?.path() == "/"
				}
				#expect(!waited, "a fresh link at once, not after the wait for a Pi")
				#expect(pi.counts.signIns == 1)
				#expect(pi.counts.links == 3, "the app's first link, the one that used it up, and the app's second")
			}
		}

		@Test func aKeptSignInThePiRefusesHasTheAppRedeemAFreshLink() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				held.run()
				try await loaded(model, pi)
				let revoked = TestPi.signIn(for: try #require(pi.redeemed.first))
				pi.revoke(revoked)
				try await ready(model)
				model.signIn()
				try await until("signed in again") { pi.redeemed.count == 2 }
				try await until("the root loaded again") { pi.pages.count == 4 && !model.page.isLoading }
				let token = TestPi.signIn(for: pi.redeemed[1])
				// The refused one is never removed by a check (Astra, review round 40): the turn asks about
				// it once more.
				#expect(pi.checks == [revoked, revoked])
				#expect(try await signInAtStart(of: model) == token)
			}
		}

		@Test func aStartOfThePiThatEndedEndsTheWindowsWaitForItAtOnce() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let runtime = try StandInRuntime()
			defer { runtime.done() }
			// A Pi that is starting is no Pi to the window, and left to `p4 start`, which waits here until told.
			pi.answerStarting(true)
			runtime.touch(runtime.hold)
			let localPi = runtime.localPi(pi.dataDirectory)
			try await running(pi, localPi: localPi) { model, _ in
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				localPi.startAsked()
				try await until("p4 start runs") { localPi.state == .starting }
				// Told after the window's model, in the same turn.
				var atTheEnd: WindowState?
				let follower = localPi.follow { if case .started = $0 { atTheEnd = model.state } }
				defer { localPi.unfollow(follower) }
				pi.answerStarting(false)
				try FileManager.default.removeItem(at: runtime.hold)
				try await until("the start ended") { localPi.state == .started }
				#expect(atTheEnd == .connecting, "the window asks at once, not after its second's wait")
				try await until("the Pi's page loaded") { !model.page.isLoading && model.page.url?.path() == "/" }
			}
		}

		@Test func theWaitAStartEndedEarlyCountsNoMore() async throws {
			// Astra, review round 1: the ended wait's second ended the next wait too, and two asked in turn
			// from then on.
			let pi = try TestPi()
			defer { pi.close() }
			let runtime = try StandInRuntime()
			defer { runtime.done() }
			// The Pi stays "starting" after the start ended: the window asks, finds none, and waits again.
			pi.answerStarting(true)
			let localPi = runtime.localPi(pi.dataDirectory)
			try await running(pi, localPi: localPi) { model, _ in
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				localPi.startAsked()
				try await until("the start ended") { localPi.state == .started }
				let asked = pi.channel.requests.count
				let since = ContinuousClock.now
				// One wait between two asks: four more asks take three seconds at least; two waits in turn, half that.
				try await until("four more asks") { pi.channel.requests.count >= asked + 4 }
				#expect(ContinuousClock.now - since >= .milliseconds(2900), "one wait for the Pi at a time")
			}
		}

		@Test func aSignInDocumentThatNeverComesTimesOutAndTheWindowWaitsSpendingNoLink() async throws {
			// Opus, review round 36: the document's load was not bounded.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdSignInDocument(true)
			defer { pi.holdSignInDocument(false) }
			try await running(pi) { model, _ in
				try await until("the sign-in's document asked for") { !pi.pages.isEmpty }
				let asked = ContinuousClock.now
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				#expect(ContinuousClock.now - asked > .seconds(4), "the request's own time, 5 s")
				#expect(pi.counts.links == 0)
				pi.holdSignInDocument(false)
				try await loaded(model, pi)
			}
		}

		@Test func aSignedOutWithTheNumberOfTheDocumentBeforeLeavesTheNextOneShown() async throws {
			// ERNDL-1474, section 6 (owner, 2026-12-05), through the page's messages (Astra, review round 58): told by
			// number, the document before's late one counts for nothing; the shown document's own signs the window out.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				_ = model.page.load(pi.origin.appending(path: "w/next"))
				try await until("the next document committed") { asked(model).map { $0 > before } ?? false }
				try await ready(model)
				#expect(model.state.isShown)
				// An appearance right after it: once that is taken, so is the signedOut before it (Astra,
				// review round 59).
				try await post(
					model, "{ kind: 'signedOut', version: 1, sequence: \(before) }",
					"{ kind: 'appearance', version: 1, preference: 'dark' }")
				try await until("the message after it taken") { model.appearance == .dark }
				#expect(model.state.isShown, "the document before's: \(model.state)")
				try await post(model, "{ kind: 'signedOut', version: 1, sequence: \(try #require(asked(model))) }")
				try await until("signed out") { model.state == .signedOut(origin: pi.origin) }
			}
		}

		@Test func aPageThatSaysSignedOutSignsTheWindowOutUntilThePersonSignsInAndItsRouteIsLoadedAgain() async throws {
			// ERNDL-1474, section 6: the page with no sign-in runs the signed-out page's real script, which says
			// `signedOut` to the app's `hello` naming `signIn`, then `ready` once its frame is on screen (the page
			// drawn in a window: Opus and Astra, review round 46).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				window.isReleasedWhenClosed = false
				let host = NSHostingView(rootView: WebView(model.page))
				window.contentView = host
				window.orderBack(nil)
				defer {
					window.orderOut(nil)
					window.contentView = nil
				}
				try await until("the page's web view is in the window") { host.anyWebView != nil }
				try #require(host.anyWebView).drawWhileOccluded()
				try await loaded(model, pi)
				try await ready(model)
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/pi?tab=2#end')")
				// Signed out elsewhere (p4's Sign out removes the kept sign-in and reloads).
				_ = try await model.page.callJavaScript("localStorage.removeItem('pi.sign-in')")
				_ = model.page.reload()
				try await until("signed out") { model.state == .signedOut(origin: pi.origin) }
				#expect(!model.state.isLoading, "the cover offers Sign in, no indicator")
				try await until("the script's own ready came after its signedOut") {
					let posted = try await model.page.callJavaScript("return window.posted") as? [String] ?? []
					return posted.firstIndex(of: "signedOut").map { posted[$0...].contains("ready") } ?? false
				}
				#expect(model.state == .signedOut(origin: pi.origin), "its ready leaves the cover up")
				model.signIn()
				try await until("signed in again") { pi.redeemed.count == 2 }
				try await until("the route committed") {
					if case .loading(let loading) = model.state { return loading.document && asked(model) != nil }
					return false
				}
				// The route signed in to again (a cached load may ask the Pi nothing: Astra, review round 47).
				let url = try #require(model.page.url)
				#expect(url.path() == "/w/pi" && url.query() == "tab=2" && url.fragment() == "end", "\(url)")
				try await ready(model)
				#expect(model.state.isShown)
				#expect(try await signInAtStart(of: model) == TestPi.signIn(for: pi.redeemed[1]))
			}
		}

		@Test func backFromTheFirstRootToTheSignInsDocumentIsCancelled() async throws {
			// Its document never says `ready`: the window would stay covered.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.page.backForwardList.backList.count == 1, "the sign-in's document is the one before")
				_ = try await model.page.callJavaScript("history.back()")
				// A navigation allowed would start at once.
				try await Task.sleep(for: .milliseconds(500))
				#expect(model.state.isShown)
				#expect(model.page.url?.path() == "/")
				#expect(signInDocuments(pi) == 1)
			}
		}

		@Test func `Back and Forward go through the Pi's pages, also across documents, and stop at a sign-in`()
			async throws
		{
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.page.backForwardList.backList.count == 1, "the sign-in's document is the one before")
				#expect(model.step(.back) == nil)
				#expect(model.step(.forward) == nil)
				// A move the page makes changes its address, which is followed.
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/a')")
				try await until("Back to the root") { model.step(.back)?.path() == "/" }
				// A traversal is told by the page's `route`, as p4's page tells it.
				model.go(.back)
				try await told(model, "/")
				#expect(model.step(.forward)?.path() == "/w/a")
				#expect(model.step(.back) == nil)
				model.go(.forward)
				try await told(model, "/w/a")
				#expect(model.step(.back)?.path() == "/")
				#expect(model.step(.forward) == nil)
				// Another document: Back goes back to the one before, covered until it says `ready`.
				for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {}
				try await ready(model)
				#expect(model.step(.back)?.path() == "/w/a")
				let shownAsked = try #require(asked(model))
				model.go(.back)
				try await until("the document before committed") { asked(model).map { $0 > shownAsked } ?? false }
				#expect(model.page.backForwardList.currentItem?.url.path() == "/w/a")
				#expect(!model.state.isShown)
				#expect(model.step(.back) == nil)
				#expect(model.step(.forward) == nil)
				try await ready(model)
				#expect(model.step(.forward)?.path() == "/w/next")
				#expect(model.step(.back)?.path() == "/")
				// A sign-in anew leaves its document behind the route loaded again: Back stops there.
				model.signIn()
				try await until("the route loaded again") { signInDocuments(pi) == 2 && !model.page.isLoading }
				try await ready(model)
				#expect(model.page.backForwardList.backList.last?.url.path() == TestPi.signedIn)
				#expect(model.step(.back) == nil)
			}
		}

		@Test func `Home asks the shown page for the Pi's root, a covered one for nothing`() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				// Covered: the page has not said `ready`.
				#expect(!model.canGoHome)
				_ = try await model.page.callJavaScript(
					"""
					window.routes = [];
					addEventListener('pi-host', (event) => {
						if (event.detail.kind === 'navigate') window.routes.push(event.detail.key + ' ' + event.detail.entry);
					});
					""")
				model.goHome()
				try await ready(model)
				#expect(model.canGoHome)
				model.goHome()
				try await until("the page asked for the root") {
					try await model.page.callJavaScript("return window.routes") as? [String] == ["/ push"]
				}
			}
		}

		@Test func `a move to an entry at the same address is followed once the page tells its route`() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let changed = Mutex(false)
				withObservationTracking {
					_ = model.step(.back)
				} onChange: {
					changed.withLock { $0 = true }
				}
				// A sheet's entry: the same address, so WebKit's list moved but the page's address did not.
				_ = try await model.page.callJavaScript("history.pushState({ sheet: 1 }, '')")
				#expect(model.page.backForwardList.backList.last?.url.path() == "/")
				#expect(model.step(.back) == nil)
				try await post(model, Self.route("/"))
				try await until("Back's step observed to change") { changed.withLock { $0 } }
				#expect(model.step(.back)?.path() == "/")
			}
		}

		/// Waits until the page's history is at `key`, then tells its route, as p4's page does after a traversal.
		private func told(_ model: PiWindowModel, _ key: String) async throws {
			try await until("at \(key)") { model.page.backForwardList.currentItem?.url.path() == key }
			try await post(model, Self.route(key))
		}

		/// The page's `route` at `key`, as its bridge tells a move of its history.
		private static func route(_ key: String) -> String {
			"{ kind: 'route', version: 1, key: '\(key)', title: 'Pi', entry: 'push' }"
		}

		@Test func aDocumentIsShownOnlyOnReadyInTheAppsVersionToTheLatestHello() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await until("the app said hello after the commit") { asked(model) != nil }
				let number = try #require(asked(model))
				try await post(model, "{ kind: 'ready', version: 1, sequence: \(number - 1) }")
				#expect(!model.state.isShown, "an older number: the document before's")
				try await ready(model, version: 2)
				#expect(!model.state.isShown, "a bridge of another version")
				// The page's bridge says hello (its document's start, or an apply of the plugin): answered with a new
				// number, which the window waits for now (ERNDL-1474, section 4).
				try await hello(model)
				#expect(try #require(asked(model)) > number)
				try await post(model, "{ kind: 'ready', version: 1, sequence: \(number) }")
				#expect(!model.state.isShown, "a ready to the hello before")
				try await ready(model)
				#expect(model.state.isShown)
				try await hello(model)
				#expect(!model.state.isShown, "a hello covers a shown page until its ready")
				try await ready(model)
				try await hello(model, version: 2)
				#expect(!model.state.isShown, "an apply of the plugin brought a bridge of another version")
				try await readyForAny(model)
				#expect(!model.state.isShown, "no hello awaited")
			}
		}

		@Test func aByeCoversUntilAReadyAnswersALaterHello() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				try await post(model, "{ kind: 'bye', version: 1 }")
				#expect(!model.state.isShown)
				try await readyForAny(model)
				#expect(!model.state.isShown, "the leaving document's ready counts for nothing")
				try await hello(model)
				try await ready(model)
				#expect(model.state.isShown)
			}
		}

		@Test func thePageStaysCoveredUntilItsDocumentSaysItIsReadyAndAgainAfterAReload() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				#expect(!model.state.isShown, "a loaded document that has not said ready stays covered")
				try await ready(model)
				#expect(model.state.isShown)
				let before = try #require(asked(model))
				for try await _ in model.page.reload() {}
				try await until("the reload committed") { !model.state.isShown }
				try await post(model, "{ kind: 'ready', version: 1, sequence: \(before) }")
				#expect(!model.state.isShown, "the number of the document before")
				try await ready(model)
				#expect(model.state.isShown)
			}
		}

		/// Loads the shared stand-in page in the page of `model`, hosted in `window` and drawn (`drawWhileOccluded`),
		/// until it is shown.
		///
		/// `body` runs with it; the window is taken off screen after it.
		private func standIn(
			_ model: PiWindowModel, _ window: NSWindow, _ pi: TestPi, _ body: () async throws -> Void
		) async throws {
			window.isReleasedWhenClosed = false
			let host = NSHostingView(rootView: WebView(model.page))
			window.contentView = host
			window.orderBack(nil)
			defer {
				window.orderOut(nil)
				window.contentView = nil
			}
			try await until("the page's web view is in the window") { host.anyWebView != nil }
			try #require(host.anyWebView).drawWhileOccluded()
			try await loaded(model, pi)
			for try await _ in model.page.load(pi.origin.appending(path: "stand-in.html")) {}
			try await until("the stand-in is shown") { model.state.isShown }
			try await body()
		}

		/// The values the stand-in page has applied, as it shows them (`[data-stand-in-values]`): CSS lengths by name.
		private func standInValues(_ model: PiWindowModel) async throws -> [String: String] {
			let json = try #require(
				try await model.page.callJavaScript(
					"return document.querySelector('[data-stand-in-values]').textContent") as? String)
			return try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: String])
		}

		@Test func theStandInPageIsShownByItsOwnBridgeWithTheWindowsValues() async throws {
			// p4's real page bridge (the shared stand-in, ERNDL-1474, section 8): its hello, maybe before the app took
			// the commit, and the app's hello after the commit, each answered; the page renders under
			// the cover meanwhile.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await standIn(model, window, pi) {
					let values = try await standInValues(model)
					#expect(values["insetTop"]?.hasSuffix("px") == true && values["insetTop"] != "0px", "\(values)")
					// The app gives the area's right inset: the width follows the viewport (safe-areas.ts).
					#expect(values["titlebarWidth"]?.hasPrefix("calc(100vw - ") == true, "\(values)")
				}
			}
		}

		@Test func theStandInsBridgeAnswersThePointerItsControlABoxItsBarFree() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await standIn(model, window, pi) {
					let drag = try #require(model.drag)
					// The pointer is the test's alone, its window on top wherever it is.
					drag.stop()
					var now: CGPoint?
					drag.pointerNow = { now }
					drag.topmost = { [window] _ in window.windowNumber }
					let box = try #require(
						try await model.page.callJavaScript(
							"""
							const box = document.querySelector('[data-stand-in-control]').getBoundingClientRect();
							return [box.x, box.y, box.width, box.height];
							""") as? [Double])
					let control = CGRect(x: box[0], y: box[1], width: box[2], height: box[3])
					now = CGPoint(x: control.midX, y: control.midY)
					drag.giveAgain()
					try await until("the page answered the control") { drag.pointer.answer != nil }
					// Its box, edges rounded outwards.
					#expect(
						drag.pointer.answer?.control.map {
							$0.contains(control) && $0.insetBy(dx: 1, dy: 1).width < control.width
						} == true)
					let bar = CGPoint(x: control.maxX + 200, y: control.midY)
					now = bar
					drag.giveAgain()
					try await until("the page answered the bar") { drag.pointer.answer != nil }
					#expect(drag.pointer.answer?.control == nil)
					#expect(drag.pointer.isFree(at: bar))
				}
			}
		}

		@Test func theAppsMessagesReachOnlyADocumentOnThePisOrigin() async throws {
			// ERNDL-1474, section 7: the script runs in whatever document the web view holds.
			let pi = try TestPi()
			defer { pi.close() }
			let other = try TestPi()
			defer { other.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				// The test's message only, not the app's own.
				let listen =
					"window.got = 0; "
					+ "addEventListener('pi-host', (event) => { if (event.detail.ask === 424242) window.got += 1 }); "
					+ "return true"
				let message = HostMessage.pointer(ask: 424242, at: nil).json
				let dispatched = { (origin: URL) in
					let serialized = try #require(Origin(origin)).serialized
					_ = try await model.page.callJavaScript(
						HostBridge.script, arguments: ["origin": serialized, "json": message])
					return try await model.page.callJavaScript("return window.got") as? Int
				}
				_ = try await model.page.callJavaScript(listen)
				// A page's own `URL` decides nothing (Astra, review round 29).
				_ = try await model.page.callJavaScript(
					"window.URL = function () { return { origin: location.origin } }; return true")
				#expect(try await dispatched(other.origin) == 0, "another origin than the document's")
				#expect(try await dispatched(pi.origin) == 1, "the Pi's")
				for try await _ in model.page.load(URL(string: "about:blank")!) {}
				_ = try await model.page.callJavaScript(listen)
				#expect(try await dispatched(pi.origin) == 0, "a document on no origin")
			}
		}

		@Test func theWindowAndItsCoverFollowThePagesPreference() async throws {
			// ERNDL-1474, section 4, the host's rule 6: the preference, not the scheme it resolves to. The cover drawn
			// in it: PiWindowTests.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				#expect(window.appearance == nil)
				try await post(model, "{ kind: 'hello', version: 1, appearance: 'dark' }")
				#expect(window.appearance?.name == .darkAqua)
				try await post(model, "{ kind: 'appearance', version: 1, preference: 'light' }")
				#expect(window.appearance?.name == .aqua)
				let replacement = testWindow()
				model.attach(to: replacement)
				defer { NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: replacement) }
				#expect(replacement.appearance?.name == .aqua, "a window that hosts the page anew")
				try await post(model, "{ kind: 'appearance', version: 1, preference: 'system' }")
				#expect(replacement.appearance == nil, "the system's scheme: macOS's")
			}
		}

		@Test func aFailedStepLeavesNoStoreBehindAlsoWithALoadHeld() async throws {
			// Astra, review round 21: the store stayed in use, and its removal's error replaced the test's.
			struct Failed: Error {}
			let pi = try TestPi()
			defer { pi.close() }
			await #expect(throws: Failed.self) {
				try await running(pi) { model, _ in
					try await loaded(model, pi)
					pi.hold(true)
					_ = Task { for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {} }
					try await until("the load reached the Pi") { pi.pages.contains("/w/next") }
					throw Failed()
				}
			}
			pi.hold(false)
			let id = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
			let left = await WKWebsiteDataStore.allDataStoreIdentifiers.contains(id)
			#expect(!left)
			// Not left to the next run, also when the fixture failed.
			if left { try await pi.removeStore() }
		}

		@Test func aWindowHasNoTabs() async throws {
			// Opus, review round 25: the window group allowed the system's tabs, whose bar grew the titlebar area. The
			// app also turns automatic tabbing off at launch (PiApp.swift), for windows restored together:
			// checked by hand.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { _, window in
				#expect(window.tabbingMode == .disallowed)
			}
		}

		@Test func aClosedWindowsHelpersAreGoneWithIt() async throws {
			// Opus, review rounds 21 and 22: a stopped drag still took the page's answers until the run ended.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				#expect(
					model.drag != nil && model.forwarder != nil && model.keyboard != nil && model.shortcuts != nil)
				NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
				#expect(
					model.drag == nil && model.forwarder == nil && model.keyboard == nil && model.shortcuts == nil)
			}
		}

		/// A window that counts the sheets begun on it, showing none.
		private final class SheetWindow: NSWindow {
			var begun = 0
			/// The texts of each sheet begun, top to bottom (its buttons' titles not among them), in order.
			var texts: [[String]] = []
			override func beginSheet(
				_ sheet: NSWindow, completionHandler handler: ((NSApplication.ModalResponse) -> Void)? = nil
			) {
				begun += 1
				texts.append(sheet.contentView.map(Self.texts) ?? [])
				handler?(.cancel)
			}

			private static func texts(in view: NSView) -> [String] {
				let own = (view as? NSTextField).map { [$0.stringValue] } ?? []
				return (own + view.subviews.flatMap(texts)).filter { !$0.isEmpty }
			}
		}

		@Test func aDialogOfAFrameFromAnotherSiteSaysWhoseItIs() async throws {
			// Owner, 2026-12-03: as a browser names the page a dialog comes from; the Pi's own say their message only.
			let pi = try TestPi()
			defer { pi.close() }
			let other = try TestPi()
			defer { other.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = SheetWindow(
					contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
					styleMask: [.titled, .fullSizeContentView],
					backing: .buffered, defer: false)
				window.isReleasedWhenClosed = false
				window.contentView = NSHostingView(rootView: WebView(model.page))
				defer { window.contentView = nil }
				held.attach(window)
				held.run()
				try await loaded(model, pi)
				try await ready(model)
				let frame = { (attributes: String) in
					_ = try await model.page.callJavaScript(
						"""
						const frame = document.createElement('iframe');
						\(attributes)
						document.body.append(frame);
						return true;
						""")
				}
				_ = try await model.page.callJavaScript("alert('the page'); return true")
				try await frame("frame.srcdoc = '<script>alert(\"its frame\")</script>';")
				try await frame("frame.src = '\(other.origin.absoluteString)/alert';")
				try await frame(
					"frame.sandbox = 'allow-scripts allow-modals'; "
						+ "frame.srcdoc = '<script>alert(\"a sandboxed frame\")</script>';"
				)
				// The Pi's own page in a sandbox is opaque, a `data:` frame too (Opus, review round 34).
				try await frame("frame.sandbox = 'allow-scripts allow-modals'; frame.src = '/alert';")
				try await frame("frame.src = 'data:text/html,<script>alert(\"a data frame\")</script>';")
				try await until("the six dialogs came") { window.texts.count == 6 }
				let site = try #require(Origin(other.origin)).serialized
				// The heading above the message (Astra, review round 34); the frames' dialogs in any order,
				// as they load.
				let sorted = { (texts: [[String]]) in Set(texts.map { $0.joined(separator: " | ") }) }
				#expect(window.texts.prefix(2) == [["the page"], ["its frame"]])
				#expect(
					sorted(window.texts)
						== sorted([
							["the page"], ["its frame"], ["An embedded page at \(site) says:", "from the frame"],
							["An embedded page says:", "a sandboxed frame"],
							["An embedded page says:", "from the frame"],
							["An embedded page says:", "a data frame"],
						]))
			}
		}

		@Test func aDialogOpenAsTheWindowClosesIsAnsweredWithCancel() async throws {
			// Astra, review round 23: the closed window kept the sheet, and the page's script waited for good.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = testWindow()
				window.isReleasedWhenClosed = false
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				held.attach(window)
				window.orderBack(nil)
				held.run()
				try await loaded(model, pi)
				try await ready(model)
				// A `hello` in another version after the alert: the page went on past it.
				let script = Task {
					try await model.page.callJavaScript(
						"alert('open'); "
							+ "window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); "
							+ "return true;"
					) as? Bool
				}
				try await until("the dialog open") { window.attachedSheet != nil }
				let sheet = try #require(window.attachedSheet)
				defer { if window.attachedSheet === sheet { window.endSheet(sheet, returnCode: .cancel) } }
				window.close()
				// The page hosted anew, as SwiftUI does: its script runs in a window again.
				let replacement = testWindow()
				replacement.contentView = view
				defer { replacement.contentView = nil }
				held.attach(replacement)
				try await until("the page went on past its dialog") { !model.state.isShown }
				#expect(window.attachedSheet == nil)
				#expect(try await script.value == true)
			}
		}

		@Test func aNewDocumentInTheWindowEndsTheOldOnesDialog() async throws {
			// Astra, review round 25: the old document's file chooser stayed over the new one. A file chooser leaves
			// the page's script running (its next navigation commits), but ending its sheet ends the test process: a
			// dialog that holds no script stands in for it.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				window.isReleasedWhenClosed = false
				window.orderBack(nil)
				defer {
					for left in window.sheets { window.endSheet(left, returnCode: .abort) }
					window.orderOut(nil)
				}
				try await loaded(model, pi)
				try await ready(model)
				var answer: NSApplication.ModalResponse?
				Task { answer = await model.dialogs.sheet(NSAlert()) }
				try await until("the dialog open") { window.attachedSheet != nil }
				let before = try #require(asked(model))
				_ = model.page.load(pi.origin.appending(path: "next"))
				try await until("the next document committed") { asked(model).map { $0 > before } ?? false }
				try await until("the old document's dialog answered") { answer != nil }
				#expect(answer == .cancel)
				#expect(window.sheets.isEmpty)
			}
		}

		@Test func aPageWhoseProcessEndedLeavesNoDialog() async throws {
			// Astra, review round 25: the dead page's dialog stayed over the page signed in to again.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				window.isReleasedWhenClosed = false
				let host = NSHostingView(rootView: WebView(model.page))
				window.contentView = host
				window.orderBack(nil)
				defer {
					for left in window.sheets { window.endSheet(left, returnCode: .abort) }
					window.contentView = nil
					window.orderOut(nil)
				}
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let script = Task { _ = try? await model.page.callJavaScript("return confirm('the old page')") }
				defer { script.cancel() }
				try await until("the dialog open") { window.attachedSheet != nil }
				try endProcess(host)
				// The reload may come from WebKit's cache: the Pi is not asked again.
				try await until("reloaded in place") { asked(model).map { $0 > before } ?? false }
				#expect(window.sheets.isEmpty)
			}
		}

		@Test func aDocumentOfAPiThatWentAwayShowsNoMoreDialogs() async throws {
			// Astra, review round 26: the document left by a Pi that went away opened a dialog over the waiting cover.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = SheetWindow(
					contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
					styleMask: [.titled, .fullSizeContentView],
					backing: .buffered, defer: false)
				window.isReleasedWhenClosed = false
				window.contentView = NSHostingView(rootView: WebView(model.page))
				defer { window.contentView = nil }
				held.attach(window)
				held.run()
				try await loaded(model, pi)
				try await ready(model)
				_ = try await model.page.callJavaScript("alert('the current document'); return true")
				try #require(window.begun == 1, "the current document's dialog comes to the window")
				pi.stop()
				do { for try await _ in model.page.reload() {} } catch {}
				try await until("the Pi is gone") { model.state == .waitingForPi }
				_ = try await model.page.callJavaScript("alert('connection lost'); return true")
				#expect(window.begun == 1, "none over the cover from the document left behind")
			}
		}

		@Test func aDialogComesFromTheCurrentDocumentReadyOrNotNeverFromTheOneBeforeASignIn() async throws {
			// Opus and Astra, review round 27: the loading and signing-in cases of the rule were not pinned.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = SheetWindow(
					contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
					styleMask: [.titled, .fullSizeContentView],
					backing: .buffered, defer: false)
				window.isReleasedWhenClosed = false
				window.contentView = NSHostingView(rootView: WebView(model.page))
				defer { window.contentView = nil }
				held.attach(window)
				held.run()
				try await loaded(model, pi)
				try await until("the document committed, not ready") { asked(model) != nil && !model.state.isShown }
				_ = try await model.page.callJavaScript("alert('current, not ready'); return true")
				#expect(window.begun == 1, "the current document's, before its `ready`")
				try await ready(model)
				// Its Pi unreachable, then answering late: a sign-in, then the root held.
				pi.silenceNextChannelRequest()
				pi.hold(true)
				defer { pi.hold(false) }
				pi.resetPages(true)
				_ = model.page.reload()
				try await until("signing in") { model.state == .connecting }
				pi.resetPages(false)
				_ = try await model.page.callJavaScript("alert('while signing in'); return true")
				#expect(window.begun == 1, "none from the document before, while signing in")
				try await until("the root loads") {
					if case .loading(let loading) = model.state { return !loading.document }
					return false
				}
				_ = try await model.page.callJavaScript("alert('while the root loads'); return true")
				#expect(window.begun == 1, "none from the document before, while the root loads")
			}
		}

		@Test func aClosedWindowGetsNoMorePageDialogs() async throws {
			// Astra, review round 22: a fetch's `alert` after the window closed began a sheet on it.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = SheetWindow(
					contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
					styleMask: [.titled, .fullSizeContentView],
					backing: .buffered, defer: false)
				window.isReleasedWhenClosed = false
				window.contentView = NSHostingView(rootView: WebView(model.page))
				defer { window.contentView = nil }
				held.attach(window)
				held.run()
				try await loaded(model, pi)
				try await ready(model)
				_ = try await model.page.callJavaScript("alert('before'); return true;")
				try #require(window.begun == 1, "the page's dialog comes to its window")
				pi.hold(true)
				defer { pi.hold(false) }
				_ = try await model.page.callJavaScript(
					"void fetch('/pending').then(() => { alert('after'); window.answered = true; }); return true;")
				try await until("the request reached the Pi") { pi.pages.contains("/pending") }
				window.close()
				pi.hold(false)
				try await until("the page's alert answered") {
					try await model.page.callJavaScript("return window.answered === true") as? Bool == true
				}
				#expect(window.begun == 1, "none on the closed window")
			}
		}

		@Test func aFailedStepsCleanupLetsNoRunStartALoad() async throws {
			// Astra, review round 23: while the cleanup awaited the first run, the second signed in and asked
			// for the root.
			struct Failed: Error {}
			let pi = try TestPi()
			defer { pi.close() }
			pi.hold(true)
			defer { pi.hold(false) }
			await #expect(throws: Failed.self) {
				try await runGivenUp(pi, window: testWindow()) { _, _ in throw Failed() }
			}
			#expect(pi.pages.isEmpty, "\(pi.pages), the channel asked \(pi.channel.requests.count) times")
		}

		@Test func theDocumentBeforeASignInCannotNavigateWhileTheWindowConnectsOrOpensTheSignIn() async throws {
			// ERNDL-1474, "The window's states": the navigation decider follows the state.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				pi.silenceNextChannelRequest()
				pi.holdSignInDocument(true)
				defer { pi.holdSignInDocument(false) }
				model.signIn()
				#expect(model.state == .connecting)
				_ = try await model.page.callJavaScript("location.assign('/while-connecting')")
				try await until("opening the sign-in, its document held") {
					if case .opening = model.state { return pi.pages.filter { $0 == "/_p4/signed-in" }.count == 2 }
					return false
				}
				// While opening, WebKit itself drops a script's navigation of the document before: the app's load is
				// pending (mutation-checked: allowing any navigation while opening keeps this test passing).
				_ = try await model.page.callJavaScript("location.assign('/while-opening')")
				// A navigation allowed would reach the Pi at once.
				try await Task.sleep(for: .milliseconds(500))
				#expect(!pi.pages.contains("/while-connecting") && !pi.pages.contains("/while-opening"), "\(pi.pages)")
				pi.holdSignInDocument(false)
				try await until("the root loaded again") {
					pi.pages.filter { $0 == "/" }.count == 2 && !model.page.isLoading
				}
			}
		}

		@Test func aPiWhosePageNeverComesIsWaitedForOnceThenTheFallbackWhoseReloadShowsIt() async throws {
			// ERNDL-1185, rule 2: its sign-in answers, its root does not (the Windows app's review round 3: each
			// unreachable root signed in again at once, an owner link a try).
			let pi = try TestPi()
			defer { pi.close() }
			pi.resetPages(true)
			try await running(pi) { model, _ in
				try await until("the fallback") { model.state.trouble == .unreachable }
				#expect(model.state == .fallback(.init(origin: pi.origin, reason: .unreachable, document: false)))
				#expect(signInDocuments(pi) == 2, "one sign-in, then one again after the wait: \(pi.pages)")
				try await Task.sleep(for: .seconds(1.5))
				#expect(signInDocuments(pi) == 2, "none after the fallback")
				pi.resetPages(false)
				model.signIn()
				try await until("the root loaded") {
					roots(pi) > 0 && !model.page.isLoading && model.state.page?.document == true
				}
				try await ready(model)
				#expect(model.state.isShown && !model.machine.recovered)
				#expect(pi.redeemed.count == 1, "the kept sign-in each time")
				// Gone once its page showed: waited for a second, then signed in to again.
				let signIns = signInDocuments(pi)
				let gone = ContinuousClock.now
				pi.resetPages(true)
				_ = model.page.load(pi.origin)
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				try await until("signed in again") { signInDocuments(pi) > signIns }
				#expect(ContinuousClock.now - gone > .milliseconds(900))
			}
		}

		@Test func aDocumentBeingNavigatedAwayFromCannotShowItself() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				// The page goes elsewhere on the Pi; the answer is held, so the navigation stays provisional.
				pi.hold(true)
				let next = Task { for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {} }
				// The model's own record of it, not only WebKit's (review round 28: `isLoading` came first, 3
				// runs in 8).
				try await until("the navigation started") {
					if case .loading(let loading) = model.state { return loading.navigation != nil }
					return false
				}
				try await ready(model)
				#expect(!model.state.isShown, "the outgoing document's ready shows nothing")
				let outgoing = try #require(asked(model))
				pi.hold(false)
				try await next.value
				// The model's commit of the next document, not the load's own end (Astra, review round 54).
				try await until("the next document committed") { asked(model).map { $0 > outgoing } ?? false }
				try await ready(model)
				#expect(model.state.isShown)
			}
		}

		@Test func aDocumentThatWasReadyWhileANavigationAwayFromItWasCancelledIsShown() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				pi.hold(true)
				let next = Task { for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {} }
				try await until("the navigation reached the Pi") { pi.pages.contains("/w/next") }
				try await ready(model)
				#expect(!model.state.isShown)
				model.page.stopLoading()
				_ = try? await next.value
				try await until("the document that stayed is shown") { model.state.isShown }
				#expect(model.page.url?.path() == "/")
			}
		}

		@Test func aDocumentStaysCoveredWhileANavigationReplacesACancelledOneAndIsShownOnceThatEndsToo() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				pi.hold(true)
				let one = Task { for try await _ in model.page.load(pi.origin.appending(path: "one")) {} }
				try await until("the first navigation reached the Pi") { pi.pages.contains("/one") }
				try await ready(model)
				let two = Task { for try await _ in model.page.load(pi.origin.appending(path: "two")) {} }
				_ = try? await one.value
				try await until("the second navigation reached the Pi") { pi.pages.contains("/two") }
				#expect(!model.state.isShown, "the first navigation was cancelled, but the second is under way")
				// The second navigation is cancelled too: the document that said ready stays, and is shown (it says it
				// once).
				model.page.stopLoading()
				_ = try? await two.value
				try await until("the document that stayed is shown") { model.state.isShown }
			}
		}

		@Test func theNavigationReplacingAStalledLoadCommitsAndItsDocumentIsShown() async throws {
			// Opus, review round 31: a navigation counted as under way at the end of the one it replaced is
			// seen to end.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let stalled = Task { for try await _ in model.page.load(pi.origin.appending(path: "stall")) {} }
				try await until("the stalled document committed") { asked(model).map { $0 > before } ?? false }
				let stalledAsked = try #require(asked(model))
				pi.hold(true)
				defer { pi.hold(false) }
				let away = Task { for try await _ in model.page.load(pi.origin.appending(path: "away")) {} }
				try await until("the navigation away reached the Pi") { pi.pages.contains("/away") }
				_ = try? await stalled.value
				pi.hold(false)
				_ = try? await away.value
				// The model's commit of the document away, by its newer number, before its hello (Astra,
				// review round 54).
				try await until("the document away committed") {
					!model.page.isLoading && model.page.url?.path() == "/away"
						&& asked(model).map { $0 > stalledAsked } ?? false
				}
				try await hello(model)
				try await ready(model)
				try await until("the document away is shown") { model.state.isShown }
			}
		}

		@Test func aDocumentStillLoadingCannotShowItselfWhileANavigationReplacingItsLoadIsUnderWay() async throws {
			// Astra, review round 30: WebPage's navigation events of the load that failed (`/stall`'s, cancelled by the
			// next) ended with it, the next one's start went unseen, and the outgoing document's ready showed it.
			// Whether the start goes unseen is WebKit's timing (about 1 run in 3 here): the rule is
			// pinned in WindowStateTests.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let stalled = Task { for try await _ in model.page.load(pi.origin.appending(path: "stall")) {} }
				try await until("the stalled document committed") { asked(model).map { $0 > before } ?? false }
				let number = try #require(asked(model))
				pi.hold(true)
				defer { pi.hold(false) }
				let away = Task { for try await _ in model.page.load(pi.origin.appending(path: "away")) {} }
				try await until("the navigation away reached the Pi") { pi.pages.contains("/away") }
				_ = try? await stalled.value
				try #require(model.page.isLoading)
				try await post(model, "{ kind: 'ready', version: 1, sequence: \(number) }")
				#expect(!model.state.isShown, "the Pi still holds the navigation away")
				model.page.stopLoading()
				_ = try? await away.value
				try await until("the document that stayed is shown") { model.state.isShown }
			}
		}

		@Test func aPageRestoredFromTheBackForwardCacheGetsTheCurrentValuesAndIsShownOnceItSaidReadyWithThem()
			async throws
		{
			// The stand-in's bridge says bye as it is hidden and hello as it is restored (ERNDL-1474, section 4).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await standIn(model, window, pi) {
					_ = try await model.page.callJavaScript(
						"addEventListener('pageshow', (event) => { window.restored = event.persisted })")
					let first = try #require(model.page.backForwardList.currentItem)
					let shownAsked = try #require(asked(model))
					for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {}
					try await until("the next document committed") { asked(model).map { $0 > shownAsked } ?? false }
					try await ready(model)
					// While the first page is in the cache, the window changes: its values change with it.
					_ = try await model.page.callJavaScript(
						"""
						addEventListener('pi-host', (event) => {
							if (event.detail.kind === 'values') window.width = event.detail.values.titlebarArea.width;
						});
						""")
					window.setContentSize(NSSize(width: 800, height: 400))
					var current: Double?
					try await until("the next page got the new values") {
						current = try await model.page.callJavaScript("return window.width") as? Double
						return current != nil
					}
					for try await _ in model.page.load(first) {}
					#expect(
						try await model.page.callJavaScript("return window.restored") as? Bool == true, "from the cache"
					)
					try await until("the restored page is shown") { model.state.isShown }
					let width = try #require(current)
					// The stand-in's bar is the titlebar area's width (its `--titlebar-area-width`).
					#expect(
						try await model.page.callJavaScript(
							"return document.querySelector('.bar').getBoundingClientRect().width") as? Double == width)
				}
			}
		}

		@Test func aPiThatWentAwayIsAskedForAgainAndItsDocumentIsTrustedNoMore() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.state.isShown)
				pi.stop()
				// The reload fails: nobody answers at the Pi's port.
				await #expect(throws: WebPage.NavigationError.self) { for try await _ in model.page.reload() {} }
				try await until("asking for the Pi again") { model.state == .waitingForPi }
				#expect(!model.state.isShown)
				try await readyForAny(model)
				#expect(!model.state.isShown, "the document of a Pi that went away is not shown")
			}
		}

		@Test func eachTimeThePiStopsAnsweringTheDirectoryIsAskedOnceNotAtEachSecondsWait() async throws {
			// Told at the transition itself: from the states a view rendered, a loss could go unseen.
			let pi = try TestPi()
			defer { pi.close() }
			let source = StandInSource()
			let directory = PiDirectory(sources: [source])
			directory.launched()
			try await until("the directory ready") { directory.machine.phase == .ready && source.ended == 1 }
			// Starting: no origin yet, the window waits.
			pi.answerStarting(true)
			try await running(pi, refreshPis: RefreshPisAction(directory: directory)) { model, _ in
				try await until("asked once") { source.started == 2 }
				// Two of the window's waits later.
				try await Task.sleep(for: .seconds(2.5))
				#expect(source.started == 2, "once for the wait")
				pi.answerStarting(false)
				try await loaded(model, pi)
				try await ready(model)
				pi.stop()
				await #expect(throws: WebPage.NavigationError.self) { for try await _ in model.page.reload() {} }
				try await until("asked again once the Pi answered and went") { source.started == 3 }
			}
		}

		@Test func theCoversReloadWhileTheWindowWaitsAsksThePiAtOnce() async throws {
			// A named Pi not answering gets a Reload that asks at once; the table takes no sign-in while it waits.
			let pi = try TestPi()
			defer { pi.close() }
			pi.answerStarting(true)
			try await running(pi) { model, _ in
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				let asked = pi.channel.requests.count
				model.askAgain()
				#expect(model.state == .connecting, "asking at once, not at the end of the wait's second")
				try await until("asked") { pi.channel.requests.count > asked }
			}
		}

		@Test func aRouteRecordedAsASignInStartsIsTheOneShownNotTheOneThePageLeftBefore() async throws {
			// /a, then /b, then Sign in while the Pi is away: the window keeps /b, the route the table recorded last.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				// A navigation: the page leaves its root's document for /a's.
				_ = try? await model.page.callJavaScript("location.href = '/a'")
				try await until("/a committed") { model.page.backForwardList.currentItem?.url.path() == "/a" }
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/b')")
				try await until("at /b") { model.page.backForwardList.currentItem?.url.path() == "/b" }
				pi.stop()
				model.signIn()
				#expect(model.shownRoute == "/b")
			}
		}

		@Test func theNumbersGrowAcrossANewSignInToTheSamePi() async throws {
			// A number of the document before must never count for the next (astra, ready review).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				pi.hold(true)
				var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
				timedOut.timeoutInterval = 0.25
				do { for try await _ in model.page.load(timedOut) {} } catch {}
				try await until("signed in again, the root asked for") { pi.pages.filter { $0 == "/" }.count == 2 }
				pi.hold(false)
				try await until("the new root committed") { asked(model) != nil }
				#expect(try #require(asked(model)) > before)
			}
		}

		@Test func theWindowTakesOnlyTheCurrentDocumentsAnswersAboutThePointerInItsVersion() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let drag = try #require(model.drag)
				// The pointer is the test's alone, and away.
				drag.stop()
				drag.pointerNow = { nil }
				let number = try #require(asked(model))
				let answer = { (sequence: Int, version: Int) in
					"{ kind: 'pointer', version: \(version), sequence: \(sequence), ask: \(drag.pointer.lastAsk ?? 0), "
						+ "control: { x: 900, y: 10, width: 40, height: 30 } }"
				}
				try await post(model, answer(number - 1, 1))
				#expect(drag.pointer.answer == nil, "the document before's")
				try await post(model, answer(number, 2))
				#expect(drag.pointer.answer == nil, "a bridge of another version")
				try await post(model, answer(number, 1))
				#expect(drag.pointer.answer?.control == CGRect(x: 900, y: 10, width: 40, height: 30))
				for try await _ in model.page.reload() {}
				try await until("the reload committed") { asked(model) != number }
				try await post(model, answer(number, 1))
				#expect(drag.pointer.answer == nil, "the reloaded document's number is a later one")
			}
		}

		@Test func thePointerGoesToThePageTheLatestOnceTheOneBeforeCameAndToANewDocumentOnceItIsShown() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				try await ready(model)
				let record = """
					window.pointers = [];
					addEventListener('pi-host', (event) => { \
					if (event.detail.kind === 'pointer') window.pointers.push(event.detail.at); });
					"""
				let drag = try #require(model.drag)
				// The pointer is the test's alone: the real one's moves (other windows', other tests') no
				// longer reach it.
				drag.stop()
				let resting = CGPoint(x: 300, y: 10)
				drag.pointerNow = { resting }
				// The test's window on top wherever the pointer is.
				drag.topmost = { [window] _ in window.windowNumber }
				_ = try await model.page.callJavaScript(record)
				for x in 500..<550 { drag.pointer.give(CGPoint(x: x, y: 16)) }
				try await until("the last pointer came") {
					try await model.page.callJavaScript(
						"return window.pointers.at(-1)?.x === 549 && window.pointers.at(-1).y === 16") as? Bool == true
				}
				#expect(
					try await model.page.callJavaScript("return window.pointers.length") as? Int == 2,
					"the first, then the latest")
				// While a new document loads the page is covered: no titlebar area, the window drags as any, the
				// pointer is taken back; once it is shown the new document gets the resting pointer.
				let number = try #require(asked(model))
				for try await _ in model.page.reload() {}
				try await until("the reload committed") { asked(model).map { $0 > number } ?? false }
				#expect(drag.area == .zero)
				_ = try await model.page.callJavaScript(record)
				try await ready(model)
				#expect(drag.area.height > 0)
				try await until("the resting pointer came") {
					try await model.page.callJavaScript(
						"return window.pointers.at(-1)?.x === 300 && window.pointers.at(-1).y === 10") as? Bool == true
				}
				// A new bridge in the document (an apply of the plugin) says hello: covered, it gets the pointer taken
				// back, then the resting pointer again once it is shown, each with a new number (opus and astra, review
				// round 5).
				let asks = try #require(try await model.page.callJavaScript("return window.pointers.length") as? Int)
				try await hello(model)
				#expect(drag.area == .zero)
				try await ready(model)
				try await until("the pointer came again") {
					try await model.page.callJavaScript(
						"return window.pointers.length > \(asks) && window.pointers.at(-1)?.x === 300") as? Bool == true
				}
				drag.pointer.give(nil)
				try await until("the pointer left") {
					try await model.page.callJavaScript("return window.pointers.at(-1) === null") as? Bool == true
				}
			}
		}

		@Test func aRestoredDocumentAndANewBridgeGetThePointerAgainNilTooEachWithANewNumber() async throws {
			// Astra, review round 6: the pointer away, given again as `nil`, numbered on the wire; else a page restored
			// from the back-forward cache, or a new bridge, keeps the point it had and answers a number that counts.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				try await ready(model)
				let drag = try #require(model.drag)
				drag.stop()
				var now: CGPoint? = CGPoint(x: 300.5, y: 10.25)
				drag.pointerNow = { now }
				// The test's window on top wherever the pointer is.
				drag.topmost = { [window] _ in window.windowNumber }
				_ = try await model.page.callJavaScript(
					"""
					window.received = [];
					addEventListener('pi-host', (event) => { \
					if (event.detail.kind === 'pointer') received.push(event.detail) });
					addEventListener('pageshow', (event) => { window.restored = event.persisted });
					""")
				let last = { (what: String) in try await model.page.callJavaScript("return received.at(-1)?.\(what)") }
				drag.giveAgain()
				try await until("the page has the point") { try await last("at?.x") as? Double == 300.5 }
				let first = try #require(try await last("ask") as? Int)
				let item = try #require(model.page.backForwardList.currentItem)
				let number = try #require(asked(model))
				for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {}
				try await until("the next document committed") { asked(model).map { $0 > number } ?? false }
				now = nil
				try await ready(model)
				for try await _ in model.page.load(item) {}
				#expect(
					try await model.page.callJavaScript("return window.restored") as? Bool == true, "from the cache")
				try await until("the restored page got nil") { try await last("at") is NSNull }
				let restored = try #require(try await last("ask") as? Int)
				#expect(restored > first)
				try await ready(model)
				let count = try #require(try await model.page.callJavaScript("return received.length") as? Int)
				try await hello(model)
				try await until("the new bridge got nil, though the pointer did not move") {
					try await model.page.callJavaScript("return received.length") as? Int == count + 1
				}
				#expect(try await last("at") is NSNull)
				#expect(try #require(try await last("ask") as? Int) > restored)
			}
		}

		@Test func theAppsHelloReachesThePageBeforeThePointerGivenAgainAfterIt() async throws {
			// Opus and Astra, review round 29: ERNDL-1474, section 4, the host's rule 4 (the page takes no pointer
			// before its first hello).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				_ = try await model.page.callJavaScript(
					"window.messages = []; addEventListener('pi-host', (e) => messages.push(e.detail))")
				let drag = try #require(model.drag)
				drag.stop()
				drag.pointerNow = { nil }
				// A pointer before the handshake has come, so nothing of the start races the order below.
				drag.giveAgain()
				let first = try #require(drag.pointer.lastAsk)
				try await until("the pointer before came") {
					try await model.page.callJavaScript(
						"return messages.some((m) => m.kind === 'pointer' && m.ask === \(first))") as? Bool == true
				}
				_ = try await model.page.callJavaScript("messages.length = 0")
				try await hello(model)
				let ask = try #require(drag.pointer.lastAsk)
				let number = try #require(asked(model))
				let hello = "messages.findIndex((m) => m.kind === 'hello' && m.sequence === \(number))"
				let pointer = "messages.findIndex((m) => m.kind === 'pointer' && m.ask === \(ask))"
				try await until("the hello and the pointer after it came") {
					try await model.page.callJavaScript("return \(hello) >= 0 && \(pointer) >= 0") as? Bool == true
				}
				#expect(
					try await model.page.callJavaScript("return \(hello) === 0 && \(hello) < \(pointer)") as? Bool
						== true)
			}
		}

		@Test func aBridgeThatStopsHasThePointerGivenAgainAndItsFreeAnswerCountsNoMore() async throws {
			// Astra, review round 6: a bridge removed by an apply of its plugin answers no more; its last free answer
			// stood.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				try await ready(model)
				let drag = try #require(model.drag)
				drag.stop()
				let resting = CGPoint(x: 300.5, y: 10.25)
				drag.pointerNow = { resting }
				// The test's window on top wherever the pointer is.
				drag.topmost = { [window] _ in window.windowNumber }
				drag.giveAgain()
				let ask = try #require(drag.pointer.lastAsk)
				let number = try #require(asked(model))
				try await post(
					model, "{ kind: 'pointer', version: 1, sequence: \(number), ask: \(ask), control: null }")
				#expect(drag.pointer.isFree(at: resting))
				try await post(model, "{ kind: 'bye', version: 1 }")
				#expect(!drag.pointer.isFree(at: resting))
				#expect(try #require(drag.pointer.lastAsk) > ask)
			}
		}

		@Test func aDocumentCutOffMidLoadIsWaitedForAndItsRouteSignedInToAgainAndShown() async throws {
			// The connection lost after the commit: the document may never say ready (the Windows app's review).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let load = Task { for try await _ in model.page.load(pi.origin.appending(path: "cut-once")) {} }
				try await until("the document committed") { asked(model).map { $0 > before } ?? false }
				_ = try? await load.value
				try await until("signed in again, its route loaded") {
					signInDocuments(pi) == 2 && !model.page.isLoading && model.page.url?.path() == "/cut-once"
						&& model.state.page?.document == true
				}
				#expect(pi.pages.filter { $0 == "/cut-once" }.count == 2 && roots(pi) == 1, "the route, not the root")
				try await ready(model)
				#expect(model.state.isShown)
			}
		}

		@Test func aDocumentCutOffMidLoadSignsInAgainAlsoAfterItsBridgeSaidBye() async throws {
			// Astra, review round 29: the cut-off was the document's last handshake, which its bridge's
			// bye had dropped.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let load = Task { for try await _ in model.page.load(pi.origin.appending(path: "cut-once")) {} }
				try await until("the document committed") { asked(model).map { $0 > before } ?? false }
				try await post(model, "{ kind: 'bye', version: 1 }")
				_ = try? await load.value
				try await until("signed in again, its route loaded") {
					signInDocuments(pi) == 2 && !model.page.isLoading && model.page.url?.path() == "/cut-once"
						&& model.state.page?.document == true
				}
			}
		}

		@Test func aDocumentCutOffAgainAfterTheWaitIsTheFallbackWhoseShowAnywayShowsIt() async throws {
			// ERNDL-1185: the sign-in's load failing again gives up; the document of the Pi is there.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let answered = try #require(asked(model))
				_ = model.page.load(pi.origin.appending(path: "cut"))
				try await until("the fallback") { model.state.trouble == .unreachable }
				let fallback = try #require(theFallback(model))
				#expect(
					fallback.origin == pi.origin && fallback.document && fallback.navigation == nil
						&& fallback.retry == .clear, "\(fallback)")
				// Its number is the commit's `hello` to the cut document, after the one the page shown answered; which
				// one depends on when the cut came, so only that it is later is known.
				#expect(fallback.latestHello.map { $0 > answered } == true, "\(fallback)")
				#expect(signInDocuments(pi) == 2 && pi.pages.filter { $0 == "/cut" }.count == 2, "\(pi.pages)")
				#expect(model.state.offersShowAnyway)
				model.showAnyway()
				#expect(model.state.isShown && !model.machine.recovered)
				#expect(model.page.url?.path() == "/cut")
			}
		}

		@Test func aDocumentWhoseLoadIsStoppedAfterItsCommitDoesNotSignInAgain() async throws {
			// Stopped (the page's `window.stop()`, Escape): no sign of a Pi gone.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				let load = Task { for try await _ in model.page.load(pi.origin.appending(path: "stall")) {} }
				try await until("the stalled document committed") { asked(model).map { $0 > before } ?? false }
				model.page.stopLoading()
				_ = try? await load.value
				// The model takes the stopped load before the next navigation's events: a sign-in would cover the next
				// page.
				let stalled = try #require(asked(model))
				_ = model.page.load(pi.origin)
				// The root's own commit, by its newer number: WebKit names the load's address, and may say it loads
				// nothing, before the load starts (Opus and Astra, review round 53).
				try await until("the root committed and loaded") {
					!model.page.isLoading && model.page.url?.path() == "/" && asked(model).map { $0 > stalled } ?? false
				}
				try await ready(model)
				#expect(model.state.isShown)
				#expect(signInDocuments(pi) == 1)
			}
		}

		@Test func aRunGivenUpCannotCoverThePageTheNextRunShowed() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await runGivenUp(pi, window: testWindow()) { model, first in
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.state.isShown)
				// The first run's question times out: what it found ("no Pi") is no window's any more.
				await first.value
				#expect(model.state.isShown, "the run given up does not cover the page")
			}
		}

		@Test func aRunGivenUpLeavesTheRootTheNextRunSignedInTo() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			// No window yet: the second run signs in and waits for the window's first safe areas.
			try await runGivenUp(pi, window: nil) { model, first in
				try await until("the second run signed in") { model.state == .measuring(origin: pi.origin) }
				await first.value
				#expect(
					model.state == .measuring(origin: pi.origin), "the run given up drops no root of the next run's")
				let window = testWindow()
				model.attach(to: window)
				defer { NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window) }
				try await loaded(model, pi)
			}
		}

		@Test func theDocumentOfTheSignInBeforeIsNotShownOnceTheAppSignedInAgainOnTheSameOrigin() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				// A load that times out: the Pi counts as gone, and the app signs in again on the same origin, whose
				// root is held.
				pi.hold(true)
				var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
				timedOut.timeoutInterval = 0.25
				do { for try await _ in model.page.load(timedOut) {} } catch {}
				try await until("signed in again, the root asked for") { pi.pages.filter { $0 == "/" }.count == 2 }
				try await readyForAny(model)
				// Its bridge starts again (an apply of the plugin), is answered and says ready (Opus and Astra, review
				// round 29).
				try await hello(model)
				try await ready(model)
				model.page.stopLoading()
				try await until("the root's load stopped") { !model.page.isLoading }
				try await readyForAny(model)
				#expect(!model.state.isShown, "the document before the new sign-in is trusted no more")
			}
		}

		@Test func aLoadUnderWayAtARestartIsStillFollowed() async throws {
			// The window picks up where it is (owner, 2026-12-05): a load under way at the restart is still followed
			// (for the model's life); failing, the Pi is waited for once and signed in to again, as with no restart.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				defer { pi.hold(false) }
				try await loaded(model, pi)
				try await ready(model)
				pi.hold(true)
				var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
				timedOut.timeoutInterval = 1
				let load = Task { for try await _ in model.page.load(timedOut) {} }
				try await until("the load reached the Pi") { pi.pages.contains("/slow") }
				let asked = pi.channel.requests.count
				first.cancel()
				await first.value
				held.run()
				_ = try? await load.value
				try await until("the Pi lost: waited for") { model.state == .waitingForPi }
				// Checked once the new run surely went on (Astra, review round 52): it asked nothing at the restart.
				#expect(pi.channel.requests.count == asked, "no sign-in at the restart")
				pi.hold(false)
				try await until("signed in again, its route loaded") {
					signInDocuments(pi) == 2 && !model.page.isLoading
				}
				try await ready(model)
				#expect(model.state.isShown)
			}
		}

		@Test func aNavigationEndingBetweenTwoRunsIsSeen() async throws {
			// Astra, review round 52: the page's navigations are followed for the model's life, not a run's. A shown
			// page says signedOut during a navigation away; that navigation is cancelled while no run goes on.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await loaded(model, pi)
				try await ready(model)
				pi.hold(true)
				defer { pi.hold(false) }
				_ = model.page.load(pi.origin.appending(path: "w/next"))
				try await until("the navigation under way") {
					if case .shown(let shown) = model.state { return shown.navigation != nil }
					return false
				}
				let latest = try #require(asked(model))
				try await post(model, "{ kind: 'signedOut', version: 1, sequence: \(latest) }")
				first.cancel()
				await first.value
				model.page.stopLoading()
				try await until("its end without a commit applied the signedOut, with no run") {
					model.state == .signedOut(origin: pi.origin)
				}
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				#expect(model.state == .signedOut(origin: pi.origin), "the run after it leaves the cover")
			}
		}

		@Test func aRunStartedAgainKeepsWhatIsLeftOfThe8Seconds() async throws {
			// Astra, review round 52: the 8 s belong to the entry into `loading`, not to a run: a restart 5 s in offers
			// Reload and Show anyway about 3 s later, not 8.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await loaded(model, pi)
				let entered = ContinuousClock.now
				try await Task.sleep(for: .seconds(5))
				first.cancel()
				held.run()
				try await until("slow") { model.state.trouble == .notReady }
				#expect(ContinuousClock.now - entered < .seconds(11), "not 8 s after the restart")
			}
		}

		@Test func aReplacedRunsTimerMarksNothingOnceNoRunGoesOn() async throws {
			// Astra, review round 54: a run replaced without being cancelled keeps its sleeping timer; once the run
			// that replaced it ended, the 8 s passing mark nothing, and the next run finds them passed.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				held.run()
				try await loaded(model, pi)
				let replacing = held.run()
				try await until("the replacing run started") { model.pageModel.runs == 2 }
				replacing.cancel()
				await replacing.value
				try await Task.sleep(for: .seconds(9))
				#expect(model.state.trouble == nil, "slow with no run: \(model.state)")
				let restarted = ContinuousClock.now
				held.run()
				try await until("slow") { model.state.trouble == .notReady }
				// At once, not after 8 s of a timer of its own (Astra, review round 55).
				#expect(ContinuousClock.now - restarted < .seconds(2))
			}
		}

		@Test func aRunStartedAgainWhileUnmeasuredStaysMeasuring() async throws {
			// Astra, review round 52: still measuring at the restart, the window signs in no more; once measured, the
			// route loads.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let first = held.run()
				try await until("signed in, waiting for a window") { model.state == .measuring(origin: pi.origin) }
				first.cancel()
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				#expect(model.state == .measuring(origin: pi.origin) && signInDocuments(pi) == 1)
				held.attach(testWindow())
				try await until("the route loaded") { pi.pages == [TestPi.signedIn, "/"] && !model.page.isLoading }
			}
		}

		@Test func aRunGivenUpWhileItWaitsForThePostStartsNothing() async throws {
			// Astra, review round 53: without a run after it (no third run to mask it), the window stays where the run
			// before left it.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await until("the link posted, held") { pi.posts == 1 }
				let asked = pi.channel.requests.count
				first.cancel()
				let second = held.run()
				try await Task.sleep(for: .milliseconds(100))
				second.cancel()
				pi.holdRedeems(false)
				await first.value
				await second.value
				#expect(model.state == .redeeming(origin: pi.origin, refusedOnce: false), "\(model.state)")
				#expect(pi.channel.requests.count == asked, "nothing asked")
			}
		}

		@Test func aRunReplacedWithoutBeingCancelledAppliesNothing() async throws {
			// Astra, review round 53: one current run; a run replaced (not cancelled) keeps doing its effects, but
			// their results count for the run that replaced it only.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let replaced = held.run()
				try await until("the link posted, held") { pi.posts == 1 }
				let replacing = held.run()
				try await until("the replacing run started") { model.pageModel.runs == 2 }
				replacing.cancel()
				pi.holdRedeems(false)
				// The replaced run ends once its post answered and its result was taken, or dropped (Astra, review
				// round 54: awaited, not slept on).
				await replaced.value
				await replacing.value
				#expect(model.state == .redeeming(origin: pi.origin, refusedOnce: false), "\(model.state)")
				#expect(!pi.pages.contains("/"), "no route loaded by the run replaced: \(pi.pages)")
			}
		}

		@Test func aCrashWhileNoRunGoesOnReloadsAtTheNextRun() async throws {
			// Astra, review round 53: the window gone, its model still held, a crash starts no load; the next run does.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = testWindow()
				held.attach(window)
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				let first = held.run()
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				first.cancel()
				await first.value
				try endProcess(view)
				try await until("crashed, a reload asked") {
					if case .loading(let loading) = model.state { return !loading.document && model.machine.recovered }
					return false
				}
				try await Task.sleep(for: .milliseconds(500))
				#expect(asked(model) == nil && model.page.url == nil, "no load with no run: \(model.state)")
				held.run()
				try await until("reloaded by the next run") {
					asked(model).map { $0 > before } ?? false && !model.page.isLoading
				}
			}
		}

		@Test func aDeferredReloadIsDroppedByADocumentCommittedBeforeTheNextRun() async throws {
			// Astra, review round 54: a crash with no run waits to reload; another document of the Pi committing
			// meanwhile is the page now, and the next run does not reload it.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = testWindow()
				held.attach(window)
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				let first = held.run()
				try await loaded(model, pi)
				try await ready(model)
				first.cancel()
				await first.value
				try endProcess(view)
				try await until("crashed, a reload asked") {
					if case .loading(let loading) = model.state { return !loading.document && model.machine.recovered }
					return false
				}
				_ = model.page.load(pi.origin.appending(path: "w/other"))
				try await until("another document committed") {
					if case .loading(let loading) = model.state {
						return loading.document && model.page.url?.path() == "/w/other"
					}
					return false
				}
				let requests = pi.pages.count
				held.run()
				try await Task.sleep(for: .milliseconds(500))
				#expect(pi.pages.count == requests, "no reload of it: \(pi.pages)")
				#expect(model.page.url?.path() == "/w/other")
			}
		}

		@Test func aNavigationUnderWayAtTheNextRunIsLetFinish() async throws {
			// Astra, review round 55: a crash with no run waits to reload; another document of the Pi asked for
			// meanwhile and still loading at the next run is let finish: its commit drops the reload.
			let pi = try TestPi()
			defer { pi.close() }
			try await crashedWithNoRun(pi) { held, model in
				pi.hold(true)
				defer { pi.hold(false) }
				_ = model.page.load(pi.origin.appending(path: "w/other"))
				try await until("the other document asked for, held") { pi.pages.contains("/w/other") }
				let requests = pi.pages.count
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				pi.hold(false)
				try await until("the other document committed") {
					if case .loading(let loading) = model.state {
						return loading.document && model.page.url?.path() == "/w/other"
					}
					return false
				}
				try await Task.sleep(for: .milliseconds(500))
				#expect(pi.pages.count == requests, "no reload over it: \(pi.pages)")
			}
		}

		@Test func aNavigationUnderWayAtTheNextRunIsLetFinishAlsoAfterACrashBeforeTheRoutesCommit() async throws {
			// Astra, review round 55: a crash before the route's document committed asks for the route's load (the
			// address is still the sign-in's); waiting, it loads nothing over another document under way.
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let window = testWindow()
				held.attach(window)
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				pi.hold(true)
				defer { pi.hold(false) }
				let first = held.run()
				try await until("the route asked for, held") { roots(pi) == 1 }
				first.cancel()
				await first.value
				try endProcess(view)
				try await until("crashed, a load asked") { model.machine.recovered && !model.page.isLoading }
				_ = model.page.load(pi.origin.appending(path: "w/other"))
				try await until("the other document asked for, held") { pi.pages.contains("/w/other") }
				let requests = pi.pages.count
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				pi.hold(false)
				try await until("the other document committed") {
					if case .loading(let loading) = model.state {
						return loading.document && model.page.url?.path() == "/w/other"
					}
					return false
				}
				try await Task.sleep(for: .milliseconds(500))
				#expect(pi.pages.count == requests, "no load over it: \(pi.pages)")
			}
		}

		@Test func aNavigationUnderWayAtTheNextRunThatFailsLeavesTheReloadToRun() async throws {
			// Astra, review round 55: the navigation let finish commits nothing; the crashed document's route loads
			// then (round 56: its own, reached by `pushState`, not the root).
			let pi = try TestPi()
			defer { pi.close() }
			try await crashedWithNoRun(pi) { held, model in
				pi.hold(true)
				defer { pi.hold(false) }
				_ = model.page.load(pi.origin.appending(path: "w/other"))
				try await until("the other document asked for, held") { pi.pages.contains("/w/other") }
				let before = pi.pages.count
				held.run()
				// Stopped once the run started (Astra, review round 57).
				try await until("the next run started") { model.pageModel.runs == 2 }
				#expect(
					pi.pages.count == before && model.page.url?.path() == "/w/other", "no reload while it is under way")
				model.page.stopLoading()
				pi.hold(false)
				try await recoveredTheCrashedRoute(model, pi, after: before)
			}
		}

		@Test func aNavigationStoppedBeforeTheNextRunLeavesTheCrashedRouteToLoad() async throws {
			// Astra, review round 56: stopped with no run, the waiting reload is the crashed route's load all the same
			// (WebKit starts no reload after a stopped navigation); the next run loads it, and its document commits.
			let pi = try TestPi()
			defer { pi.close() }
			try await crashedWithNoRun(pi) { held, model in
				pi.hold(true)
				defer { pi.hold(false) }
				_ = model.page.load(pi.origin.appending(path: "w/other"))
				try await until("the other document asked for, held") { pi.pages.contains("/w/other") }
				let before = pi.pages.count
				model.page.stopLoading()
				// The model took the stop before the next run (Astra, review round 57).
				try await until("stopped") {
					if case .loading(let loading) = model.state {
						return loading.navigation == nil && !model.page.isLoading
					}
					return false
				}
				pi.hold(false)
				held.run()
				try await recoveredTheCrashedRoute(model, pi, after: before)
			}
		}

		/// Waits for the crashed document's route (the one of `crashedWithNoRun`) to load once more after `before`
		/// requests, and its document to commit.
		private func recoveredTheCrashedRoute(_ model: PiWindowModel, _ pi: TestPi, after before: Int) async throws {
			try await until("the crashed route loaded, its document committed: \(pi.pages)") {
				model.state.page?.document == true && !model.page.isLoading && pi.pages.count == before + 1
					&& pi.pages.last == "/w/pi?tab=2" && model.page.url?.fragment() == "end"
			}
		}

		/// Runs `body` on a window shown at a route reached by `pushState` (`/w/pi?tab=2#end`), then its run given up
		/// and its page's process ended: a reload waits for the next run.
		private func crashedWithNoRun(_ pi: TestPi, _ body: (Held, PiWindowModel) async throws -> Void) async throws {
			try await holding(pi) { held in
				let model = held.model
				let window = testWindow()
				held.attach(window)
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				let first = held.run()
				try await loaded(model, pi)
				try await ready(model)
				// A route of its own, with a query and a fragment, reached in the document (Astra, review round 56).
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/pi?tab=2#end'); return true")
				try await until("its route") { model.page.backForwardList.currentItem?.url.path() == "/w/pi" }
				first.cancel()
				await first.value
				try endProcess(view)
				try await until("crashed, a reload asked") {
					if case .loading(let loading) = model.state { return !loading.document && model.machine.recovered }
					return false
				}
				try await body(held, model)
			}
		}

		@Test func aQueuedWindowStartedAgainAsksAtOnceNotAfterAnotherWindowsPost() async throws {
			// Astra, review round 53: a run started again waits for its own window's post only.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let other = held.another(pi)
				held.attach(testWindow())
				held.run()
				try await until("the first window's link posted, held") { pi.posts == 1 }
				other.attach(testWindow())
				let queued = other.run()
				try await until("the other window waits for its turn") {
					if case .redeeming = other.model.state { return true }
					return false
				}
				// The other window's new sign-in held at its document: seen opening while the first window is still in
				// its original step, its post pending (Astra, review round 55).
				pi.holdSignInDocument(true)
				defer { pi.holdSignInDocument(false) }
				let first = held.model.state
				queued.cancel()
				other.run()
				try await until("the other window opening, the first one's post pending") {
					if case .opening = other.model.state { return held.model.state == first }
					return false
				}
				#expect(held.model.state == .redeeming(origin: pi.origin, refusedOnce: false), "\(held.model.state)")
			}
		}

		@Test func twoRunsStartedAgainDuringOneOwnerLinkPostSignInOnce() async throws {
			// Astra, review round 52: the run given up while it waited starts nothing after the post; the latest signs
			// in once, reusing the sign-in the post kept.
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await until("the link posted, held") { pi.posts == 1 }
				let asked = pi.channel.requests.count
				first.cancel()
				let second = held.run()
				try await Task.sleep(for: .milliseconds(100))
				second.cancel()
				held.run()
				pi.holdRedeems(false)
				try await loaded(model, pi)
				try await ready(model)
				#expect(
					pi.channel.requests.count == asked + 1,
					"one origin asked, by the latest run: \(pi.channel.requests)")
				#expect(pi.counts.links == 1 && pi.counts.signIns == 1, "\(pi.counts)")
			}
		}

		@Test func aRunStartedAgainDuringItsOwnerLinksPostKeepsThatSignIn() async throws {
			// Owner, 2026-12-05: the run started again waits for the post under way in its document, so the sign-in the
			// Pi gave is kept there and reused, not spent (Astra, review round 40: a new sign-in document replaced it).
			let pi = try TestPi()
			defer { pi.close() }
			pi.holdRedeems(true)
			defer { pi.holdRedeems(false) }
			try await holding(pi) { held in
				let model = held.model
				held.attach(testWindow())
				let first = held.run()
				try await until("the link posted, held") { pi.posts == 1 }
				// As SwiftUI does: the task before cancelled, the next started at once (the post's answer is held here;
				// its own 5 s would end it).
				first.cancel()
				held.run()
				try await Task.sleep(for: .milliseconds(300))
				#expect(signInDocuments(pi) == 1, "the new sign-in waits for the post")
				pi.holdRedeems(false)
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.state.isShown)
				#expect(pi.counts.links == 1 && pi.counts.signIns == 1, "one link: \(pi.counts)")
				#expect(try await signInAtStart(of: model) == TestPi.signIn(for: try #require(pi.redeemed.first)))
			}
		}

		@Test func aLoadThePiAnsweredThatEndedWithoutADocumentEndsOnlyThatNavigation() async throws {
			// A redirect loop on one route: the Pi answered every hop (astra, review round 1).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				do {
					for try await _ in model.page.load(pi.origin.appending(path: "redirect-loop")) {}
					Issue.record("the loop loaded")
				} catch WebPage.NavigationError.failedProvisionalNavigation(let cause) {
					#expect((cause as NSError).code == NSURLErrorHTTPTooManyRedirects)
				}
				try await until("the navigation ended") {
					guard case .shown(let shown) = model.state else { return true }
					return shown.navigation == nil
				}
				#expect(model.state.isShown, "the page the Pi still shows")
				#expect(signInDocuments(pi) == 1, "no new sign-in")
			}
		}

		@Test func theEndOfThePagesProcessReloadsItInPlaceNeverASignIn() async throws {
			// ERNDL-1185, rule 3: the sign-in and the route kept.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				try await loaded(model, pi)
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/pi?tab=2')")
				try await ready(model)
				try endProcess(view)
				try await until("reloaded in place") { pi.pages.contains("/w/pi?tab=2") && !model.page.isLoading }
				#expect(model.machine.recovered)
				try await ready(model)
				#expect(model.state.isShown && !model.machine.recovered, "a page shown gives the recovery back")
				#expect(signInDocuments(pi) == 1 && roots(pi) == 1, "\(pi.pages)")
			}
		}

		@Test func aWindowKeepsThePisSignInAlsoWhenItsDocumentsStorageChangesUnderIt() async throws {
			// Opus and Astra, review rounds 42 and 43: a change under the turn (another page of the Pi writing or
			// removing the sign-in) is no unreachable Pi. The Pi's windows' sign-in, as another window kept it, is
			// checked while the document's storage changes; the window keeps it over what is there then.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				pi.revoke(TestPi.signIn(for: try #require(pi.redeemed.first)))
				let elsewhere = pi.signInElsewhere()
				let store = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
				SignInGroup.kept[store] = (pi.origin, elsewhere)
				defer { SignInGroup.kept[store] = nil }
				pi.holdChecks(of: elsewhere)
				defer { pi.holdChecks(of: nil) }
				let links = pi.counts.links
				model.signIn()
				try await until("the windows' sign-in asked about, held") { pi.checks.contains(elsewhere) }
				_ = try await model.page.callJavaScript("localStorage.setItem('pi.sign-in', 'stranger')")
				pi.holdChecks(of: nil)
				try await until("signed in with it, the root loaded") {
					model.state.page?.document == true && !model.page.isLoading && model.page.url?.path() == "/"
				}
				#expect(try await signInAtStart(of: model) == elsewhere)
				#expect(pi.counts.links == links && !model.machine.recovered, "no link, no recovery")
			}
		}

		@Test func aSecondEndOfThePagesProcessBeforeItIsShownIsTheFallbackWhoseReloadSignsInWithTheKeptSignIn()
			async throws
		{
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				try await loaded(model, pi)
				try await ready(model)
				let ended = try endProcess(view)
				// The reload may come from WebKit's cache: the Pi is not asked again. Its document in a new process,
				// recovered (Astra, review round 43: a newer hello alone could be a failed script's).
				do {
					try await until("reloaded in place, covered") {
						process(of: view).map { $0 != ended } == true && model.state.page?.document == true
							&& model.machine.recovered
							&& !model.page.isLoading
					}
				} catch {
					// What stayed behind, at the timeout (Astra, review round 54).
					Issue.record(
						"""
						process \(process(of: view).map(String.init) ?? "none") after \(ended), \(model.state), \
						recovered \(model.machine.recovered), loading \(model.page.isLoading)
						"""
					)
					throw error
				}
				let second = try endProcess(view)
				do {
					try await until("the fallback") { model.state.trouble == .crashed }
				} catch {
					Issue.record(
						"""
						process \(process(of: view).map(String.init) ?? "none") after \(second), \(model.state), \
						recovered \(model.machine.recovered), loading \(model.page.isLoading)
						"""
					)
					throw error
				}
				guard case .fallback(let fallback) = model.state else {
					Issue.record("no fallback: \(model.state)")
					return
				}
				#expect(fallback.reason == .crashed && !fallback.document && !model.state.offersShowAnyway)
				model.signIn()
				try await until("signed in again") { signInDocuments(pi) == 2 }
				try await until("the root loaded") { model.state.page?.document == true && !model.page.isLoading }
				try await ready(model)
				#expect(model.state.isShown)
				#expect(pi.redeemed.count == 1, "the kept sign-in")
			}
		}

		@Test func aCoveredPagesScriptsThatFailWithItsProcessAreItsEndAReloadInPlaceThenTheFallbackCrashed()
			async throws
		{
			// CI run 48207555135: WebKit fails the scripts under way as the page's process ends, and the fresh `hello`
			// sent then, before WebPage reports the end: two `scriptFailed` gave a covered page the fallback
			// `notReady`, and the crash no reload in place. Here a script is under way at each end: the page holds
			// the app's `hello`.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				try await loaded(model, pi)
				let first = try await holdingTheAppsHello(model, view)
				try await until("reloaded in place, covered") {
					process(of: view).map { $0 != first } == true && model.state.page?.document == true
						&& model.machine.recovered
						&& !model.page.isLoading
				}
				#expect(model.state.trouble == nil, "\(model.state)")
				try await holdingTheAppsHello(model, view)
				try await until("the fallback") { model.state.trouble != nil }
				#expect(model.state == .fallback(.init(origin: pi.origin, reason: .crashed, document: false)))
				// Whichever comes first, the end or the failures: the failures asked the dead page fresh `hello`s, also
				// under the fallback.
				#expect(model.state.latestHello == nil, "no hello to a page whose process ended")
			}
		}

		@Test func aDocumentReadyDuringANavigationWhoseProcessEndsIsNotShownAndASecondEndIsTheFallback() async throws {
			// Opus, review round 38: ending its navigation first showed the dead document and gave the recovery back,
			// so a crash loop through such a state never reached the fallback.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				try await loaded(model, pi)
				try await ready(model)
				let ended = try endProcess(view)
				// Its document in a new process, recovered (Astra, review round 44: a newer hello alone could be
				// a failed script's).
				try await until("reloaded in place, covered") {
					process(of: view).map { $0 != ended } == true && model.state.page?.document == true
						&& model.machine.recovered
						&& !model.page.isLoading
				}
				// A navigation away held under way, and the document says ready meanwhile.
				pi.hold(true)
				defer { pi.hold(false) }
				_ = model.page.load(pi.origin.appending(path: "next"))
				try await until("the navigation under way") {
					if case .loading(let loading) = model.state { return loading.navigation != nil }
					return false
				}
				try await ready(model)
				guard case .loading(let loading) = model.state, case .answered = loading.bridge else {
					Issue.record("not ready during the navigation: \(model.state)")
					return
				}
				try endProcess(view)
				try await until("the fallback") { model.state.trouble == .crashed }
			}
		}

		@Test func anEndOfThePagesProcessBeforeTheRoutesDocumentCommittedLoadsTheRoute() async throws {
			// The web view's address is still the sign-in's document, which the decider cancels now: no reload of it.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				let view = NSHostingView(rootView: WebView(model.page))
				window.contentView = view
				defer { window.contentView = nil }
				try await loaded(model, pi)
				_ = try await model.page.callJavaScript("history.pushState(null, '', '/w/pi?tab=2')")
				try await ready(model)
				pi.hold(true)
				defer { pi.hold(false) }
				model.signIn()
				try await until("the route asked for, held") { pi.pages.filter { $0 == "/w/pi?tab=2" }.count == 1 }
				try endProcess(view)
				try await until("the route asked for again") { pi.pages.filter { $0 == "/w/pi?tab=2" }.count == 2 }
				pi.hold(false)
				try await loaded(model, pi)
				try await ready(model)
				#expect(model.state.isShown)
				#expect(signInDocuments(pi) == 2 && roots(pi) == 1, "\(pi.pages)")
			}
		}

		@Test func aCoveredPageWhoseScriptsFailIsSaidOneFreshHelloThenTheFallbackWhoseShowAnywayShowsIt() async throws {
			// ERNDL-1185, D1: the page broke what the app's script uses.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let answered = try #require(asked(model))
				_ = try await model.page.callJavaScript("JSON.parse = () => { throw new Error('broken') }")
				try await hello(model)
				try await until("the fallback") { model.state.trouble == .notReady }
				let fallback = try #require(theFallback(model))
				#expect(
					fallback.origin == pi.origin && fallback.document && fallback.navigation == nil
						&& fallback.retry == .clear, "\(fallback)")
				// The retry's `hello`, said after the one the page shown answered: the latest, kept for Show anyway (how
				// many the failed scripts said before it depends on their timing).
				#expect(fallback.latestHello.map { $0 > answered } == true, "\(fallback)")
				#expect(model.machine.recovered == false, "no recovery spent")
				model.showAnyway()
				#expect(
					model.state == .shown(.init(origin: pi.origin, bridge: .silent(latestHello: fallback.latestHello))))
			}
		}

		@Test func aPageThatNeverSaysReadyOffersShowAnywayAfter8SecondsInLoadingNotBefore() async throws {
			// ERNDL-1185, rule 5: the one timer offers; it decides nothing. The 8 s count from the window's entry into
			// `loading`, and an entry before counts for nothing (Opus and Astra, review round 37).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await until("loading") {
					if case .loading = model.state { return true }
					return false
				}
				try await loaded(model, pi)
				try await Task.sleep(for: .seconds(4))
				try await ready(model)
				let before = try #require(asked(model))
				_ = model.page.reload()
				try await until("the reload committed") { asked(model).map { $0 > before } ?? false }
				// The first entry's 8 s pass meanwhile.
				try await Task.sleep(for: .seconds(6))
				#expect(model.state.trouble == nil, "not before 8 s in loading")
				try await until("slow") { model.state.trouble == .notReady }
				#expect(PageModel.slowAfter == .seconds(8), "as Radius")
				#expect(model.state.offersShowAnyway && !model.state.isShown)
				model.showAnyway()
				#expect(model.state.isShown)
			}
		}

		@Test func aDocumentOfNoOriginCommittedIsNoDocumentOfThePi() async throws {
			// No document of the Pi committed: Show anyway is not offered over it (Opus, review round 37).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				for try await _ in model.page.load(URL(string: "about:blank")!) {}
				// The model's follower takes the commit on its own (Astra, review round 54).
				try await until("about:blank committed: no document of the Pi") { model.state.page?.document == false }
			}
		}

		@Test func aWindowThatHostsThePageAnewCountsNothingFreeUntilThePageAnswers() async throws {
			// An answer from the window before was for its pointer, maybe at another size.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				try await ready(model)
				let resting = CGPoint(x: 300.5, y: 10.25)
				let before = try #require(model.drag)
				before.pointerNow = { resting }
				before.topmost = { [window] _ in window.windowNumber }
				before.giveAgain()
				let ask = try #require(before.pointer.lastAsk)
				let number = try #require(asked(model))
				try await post(
					model, "{ kind: 'pointer', version: 1, sequence: \(number), ask: \(ask), control: null }")
				#expect(before.pointer.isFree(at: resting))
				let replacement = testWindow()
				model.attach(to: replacement)
				defer { NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: replacement) }
				let drag = try #require(model.drag)
				#expect(!drag.pointer.isFree(at: resting))
				// The numbers go on across windows: an answer to the window before's pointer counts for none here.
				drag.pointer.give(resting)
				#expect(try #require(drag.pointer.lastAsk) > ask)
				#expect(!drag.pointer.isFree(at: resting), "not answered yet")
			}
		}

		@Test func aWindowReleasedWithoutClosingEndsItsAttachmentAtTheNextAttach() async throws {
			// The model holds its window weakly: one gone without `willClose` still had its drag, tracker and observers
			// installed. Ended, the next window's first measurement is a change, also at the same size, and goes to
			// the page as `values`.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				_ = try await model.page.callJavaScript(
					"window.seen = []; addEventListener('pi-host', (e) => seen.push(e.detail))")
				weak var released: NSWindow?
				do {
					let first = testWindow()
					released = first
					model.attach(to: first)
				}
				// Whatever the first attach sent came before the app's next `hello`: the list starts after it.
				try await helloAnswered(model)
				_ = try await model.page.callJavaScript("window.seen = []")
				try await until("the window released, never closed") { released == nil }
				let replacement = testWindow()
				model.attach(to: replacement)
				defer { NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: replacement) }
				try await helloAnswered(model)
				let kinds = try #require(
					try await model.page.callJavaScript("return seen.map((m) => m.kind)") as? [String])
				#expect(kinds.first == "values", "\(kinds)")
			}
		}

		/// Has the page say `hello` and waits until the app's own, after anything the app sent before, reached it
		/// (recorded in the page's `seen`).
		private func helloAnswered(_ model: PiWindowModel) async throws {
			let before = asked(model)
			try await post(model, "{ kind: 'hello', version: 1, appearance: 'light' }")
			try await until("the app said hello") { asked(model).map { $0 != before } ?? false }
			let hello = try #require(asked(model))
			try await until("the app's hello came") {
				try await model.page.callJavaScript(
					"return seen.some((m) => m.kind === 'hello' && m.sequence === \(hello))") as? Bool == true
			}
		}

		/// A link a person follows in the Pi's page: in the window (no `target`) or for a new one (`_blank`, which
		/// reaches the navigation decider with no target frame), and where it goes.
		enum FollowedLink: String, CaseIterable, Sendable {
			case toAnotherSite, toAnotherSiteInANewWindow, toThePisOwnPageInANewWindow, toAMailInANewWindow

			/// The link's `target`, `nil` for none.
			var target: String? { self == .toAnotherSite ? nil : "_blank" }

			/// Where the link goes, for the Pi at `pi` and another site at `other`.
			func href(pi: URL, other: URL) -> String {
				switch self {
				case .toAnotherSite, .toAnotherSiteInANewWindow: "\(other.absoluteString)/w/x"
				case .toThePisOwnPageInANewWindow: "\(pi.absoluteString)/w/x"
				case .toAMailInANewWindow: "mailto:ann@example.com"
				}
			}
		}

		@Test(arguments: FollowedLink.allCases)
		func aFollowedLinkOpensOutsideAScriptGoingElsewhereOrALinkToAnotherAppOpensNothingAndTheWindowStays(
			_ link: FollowedLink
		) async throws {
			// A script's navigation: ERNDL-1085's review (opus), as the Windows app. A `_blank` link to the Pi's own
			// pages opens outside too, until the app opens those in a window of its own (ERNDL-1207).
			let pi = try TestPi()
			defer { pi.close() }
			let other = try TestPi()
			defer { other.close() }
			var opened: [URL] = []
			let open: @MainActor (URL) -> Void = { opened.append($0) }
			try await running(pi, open: open) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let href = link.href(pi: pi.origin, other: other.origin)
				let target = link.target.map { "'\($0)'" } ?? "''"
				_ = try await model.page.callJavaScript("location.href = '\(other.origin.absoluteString)/script'")
				_ = try await model.page.callJavaScript(
					"""
					for (const href of ['x-another-app://open', '\(href)']) {
						const link = Object.assign(document.createElement('a'), { href, target: \(target) });
						document.body.append(link);
						link.click();
					}
					""")
				try await until("the link opened outside") { !opened.isEmpty }
				#expect(opened.map(\.absoluteString) == [href], "the link's, not the script's or another app's")
				#expect(other.pages.isEmpty, "the other site got no request")
				#expect(
					asked(model).map { model.state == .shown(.init(origin: pi.origin, bridge: .asked($0))) } == true,
					"the window stays")
				#expect(model.page.url?.port == pi.port)
			}
		}

		@Test func aDocumentWhoseLoadFailsAfterItsCommitWithThePiAnsweringDoesNotSignInAgain() async throws {
			// A response the Pi garbled after the commit is no Pi gone (astra, review round 2).
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, _ in
				try await loaded(model, pi)
				try await ready(model)
				let before = try #require(asked(model))
				do {
					for try await _ in model.page.load(pi.origin.appending(path: "garbled")) {}
					Issue.record("the garbled load finished")
				} catch {
					#expect((error as NSError).code == NSURLErrorCannotParseResponse)
				}
				#expect(try #require(asked(model)) > before, "it committed")
				try await ready(model)
				#expect(model.state.isShown)
				#expect(signInDocuments(pi) == 1)
			}
		}

		@Test func aHelloHeardWhileMeasuringIsAnsweredOnceTheWindowIsMeasured() async throws {
			// Astra, review round 31: ERNDL-1474, section 4, the host's rule 2 (a host with no values yet answers once
			// it has them).
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				// No window yet: signed in, the route waits for the window's first measurement.
				held.run()
				try await until("signed in, waiting for a window") { model.state == .measuring(origin: pi.origin) }
				// The document of the Pi in the web view (the sign-in's) says hello, with no commit since (Astra,
				// review round 33: a commit alone owed the hello too).
				_ = try await model.page.callJavaScript(
					"window.received = []; addEventListener('pi-host', (e) => received.push(e.detail.kind))")
				try await hello(model)
				#expect(model.state == .measuring(origin: pi.origin, helloOwed: true))
				pi.hold(true)
				defer { pi.hold(false) }
				held.attach(testWindow())
				try await until("the hello answered once measured") {
					try await model.page.callJavaScript("return received.includes('hello')") as? Bool == true
				}
				#expect(!model.state.isShown, "the root has not committed")
			}
		}

		@Test func aCommitBeforeTheWindowIsMeasuredHasTheAppSayHelloOnceItIs() async throws {
			// Astra, review round 32: ERNDL-1474, section 4, the host's rule 2 (the apps say hello after each commit).
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				// No window yet: signed in, the route waits for the window's first measurement.
				held.run()
				try await until("signed in, waiting for a window") { model.state == .measuring(origin: pi.origin) }
				// A document of the Pi commits meanwhile (the page went elsewhere on its own), and says no hello.
				_ = try await model.page.callJavaScript("location.assign('/before-measurement'); return true")
				// The model's own record of the commit, not WebKit's address alone (review round 53).
				try await until("its document committed") {
					model.state == .measuring(origin: pi.origin, helloOwed: true)
						&& model.page.url?.path() == "/before-measurement"
						&& !model.page.isLoading
				}
				_ = try await model.page.callJavaScript(
					"window.received = []; addEventListener('pi-host', (e) => received.push(e.detail.kind))")
				pi.hold(true)
				defer { pi.hold(false) }
				held.attach(testWindow())
				try await until("the app said hello once measured") {
					try await model.page.callJavaScript("return received.includes('hello')") as? Bool == true
				}
				#expect(!model.state.isShown, "the root has not committed")
			}
		}

		@Test func aMeasurementWhileNoRunGoesOnLoadsNothingTheNextRunLoadsTheRoute() async throws {
			// A closed window's late measurement loads no route (astra, review round 3); a run started again picks the
			// window up where it is, measured meanwhile (owner, 2026-12-05).
			let pi = try TestPi()
			defer { pi.close() }
			try await holding(pi) { held in
				let model = held.model
				let run = held.run()
				try await until("signed in, waiting for a window") { model.state == .measuring(origin: pi.origin) }
				run.cancel()
				await run.value
				held.attach(testWindow())
				try await Task.sleep(for: .milliseconds(300))
				#expect(pi.pages == [TestPi.signedIn], "measured with no run: no route")
				held.run()
				try await until("the route loaded") { pi.pages == [TestPi.signedIn, "/"] && !model.page.isLoading }
				#expect(signInDocuments(pi) == 1, "no sign-in again")
			}
		}
	}
}
