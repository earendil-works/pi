// The window's model (PiWindowModel.swift) with its real WebPage against a stand-in Pi (TestPi.swift): what the page
// model's own tests (PageModelTests.swift, SignInGroupTests.swift) cannot show without WebKit and a window. The app
// signs the web view in itself in Pi Roam's `/_pi-roam/signed-in` with the real scripts and opens the Pi's root, which
// starts with the sign-in, and a second sign-in reuses it; two windows on one Pi share its one store and sign-in; each
// Pi has a data store of its own; a start of the Pi that ended ends the window's wait at once. WebKit's navigations as
// the model derives the table's events from them: a provisional navigation away keeps the document covered, a
// navigation replacing a stalled load commits and is shown, a document still loading whose load another navigation
// replaced cannot show itself, a document cut off mid-load is the Pi lost, the end of the page's process reloads it in
// place, scripts that fail with the page's process are its end, a page restored from the back-forward cache gets the
// current values with the app's `hello` after its commit. The navigation decider: Back from the first root to the
// sign-in's document is cancelled, the document before a sign-in cannot navigate while the window connects or opens it,
// a link a person follows to another site (or for a new window, or a mail) opens outside, a script going elsewhere or a
// link to another app opens nothing. Back and Forward go through WebKit's list over the Pi's pages, also to an entry at
// the same address once the page tells its route. The bridge's script runs only in a document on the Pi's origin. The
// window: its look follows the page's preference, it has no tabs, its helpers go with it, a window hosting the page
// anew counts nothing free until the page answers, one released without closing ends its attachment at the next; the
// pointer goes to the page, the latest once the one before came, taken back while a new document loads covered, and
// given again with a new number, `nil` too, to a restored document and a new bridge; a bridge that stops has it given
// again, its free answer counting no more. The page's dialogs come to the window only from the current document of the
// signed-in Pi, ready or not; one open as the window closes, or whose document another replaced or whose process ended,
// is answered with cancel; a dialog of a frame from another site says whose it is. The page's downloads, once the web
// view is in the window: a link with `download` the page made (to a `blob:` or `data:` address, never put in its
// document) and a navigation to a file the Pi answers (an attachment, bytes WebKit cannot show) are saved under their
// names, the page staying, the app's taker in front of `WebPage`'s own delegate; one a frame of another site asks for
// is none, and with the web view in no window, a file the Pi answers is none, the page staying. No test needs WebKit to
// paint: the tests answer for the page's bridge (`ready`) themselves. The tests name Pi Roam's path and key as Pi Roam
// does (`/_pi-roam/signed-in`, `pi.sign-in`), not by the app's constants.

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
			downloads: Downloads? = nil, open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
			_ body: (Held) async throws -> Void
		) async throws {
			_ = NSApplication.shared
			var failure: (any Error)?
			// The model, its runs and its windows end with this block: nothing holds the page and its store after it.
			do {
				let held = Held(
					PiWindowModel(
						route: .socket(dataDirectory: pi.dataDirectory), localPi: localPi, refreshPis: refreshPis,
						downloads: downloads, open: open))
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
				let run = Task { [model] in await model.pageModel.run() }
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
			downloads: Downloads? = nil, open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
			_ body: (PiWindowModel, NSWindow) async throws -> Void
		) async throws {
			try await holding(pi, localPi: localPi, refreshPis: refreshPis, downloads: downloads, open: open) { held in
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

		/// The number of the latest `hello` the app sent, while the window waits for its `ready` or shows its answer.
		private func asked(_ model: PiWindowModel) -> Int? {
			model.state.awaitedNumber
		}

		/// What Pi Roam's page does once the values of the app's latest `hello` are on screen: `ready` with their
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

		/// The sign-in the page's document reads, as Pi Roam's page does.
		private func signIn(of model: PiWindowModel) async throws -> String? {
			try await model.page.callJavaScript("return localStorage.getItem('pi.sign-in')") as? String
		}

		/// The sign-in the Pi's empty document read at its start, as Pi Roam's page head reads it.
		private func signInAtStart(of model: PiWindowModel) async throws -> String? {
			try await model.page.callJavaScript("return window.signInAtStart") as? String
		}

		/// The number of times the Pi was asked for its root.
		private func roots(_ pi: TestPi) -> Int {
			pi.pages.filter { $0 == "/" }.count
		}

		/// How many times the window opened `/_pi-roam/signed-in`: once per sign-in.
		private func signInDocuments(_ pi: TestPi) -> Int {
			pi.pages.filter { $0 == TestPi.signedIn }.count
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
				#expect(pi.pages == ["/_pi-roam/signed-in", "/"])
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
				model.pageModel.signIn()
				try await until("the route loaded again") { pi.pages.count == 4 && !model.page.isLoading }
				#expect(pi.pages == ["/_pi-roam/signed-in", "/", "/_pi-roam/signed-in", "/w/pi?tab=2"])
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

		@Test func eachPiHasADataStoreOfItsOwnAndItsPageReadsItsOwnSignIn() async throws {
			// Owner, 2026-11-28: a store per Pi. The reason given then, cookies (a browser shares them between the
			// ports of one host), is p3's: Pi Roam keeps its sign-in in local storage, which is the origin's, port
			// included. The decision stands: cookies any page sets are still shared per host, and each Pi's data goes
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

		@Test func aStartOfThePiThatEndedEndsTheWindowsWaitForItAtOnce() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let runtime = try StandInRuntime()
			defer { runtime.done() }
			// A Pi that is starting is no Pi to the window, and left to `pi-roam start`, which waits here until told.
			pi.answerStarting(true)
			runtime.touch(runtime.hold)
			let localPi = runtime.localPi(pi.dataDirectory)
			try await running(pi, localPi: localPi) { model, _ in
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				localPi.startAsked()
				try await until("pi-roam start runs") { localPi.state == .starting }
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
				// A traversal is told by the page's `route`, as Pi Roam's page tells it.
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
				model.pageModel.signIn()
				try await until("the route loaded again") { signInDocuments(pi) == 2 && !model.page.isLoading }
				try await ready(model)
				#expect(model.page.backForwardList.backList.last?.url.path() == TestPi.signedIn)
				#expect(model.step(.back) == nil)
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

		/// Waits until the page's history is at `key`, then tells its route, as Pi Roam's page does after a traversal.
		private func told(_ model: PiWindowModel, _ key: String) async throws {
			try await until("at \(key)") { model.page.backForwardList.currentItem?.url.path() == key }
			try await post(model, Self.route(key))
		}

		/// The page's `route` at `key`, as its bridge tells a move of its history.
		private static func route(_ key: String) -> String {
			"{ kind: 'route', version: 1, key: '\(key)', title: 'Pi', entry: 'push' }"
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
					model.drag != nil && model.forwarder != nil && model.keyboard != nil && model.sideButtons != nil)
				NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
				#expect(
					model.drag == nil && model.forwarder == nil && model.keyboard == nil && model.sideButtons == nil)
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
				model.pageModel.signIn()
				#expect(model.state == .connecting)
				_ = try await model.page.callJavaScript("location.assign('/while-connecting')")
				try await until("opening the sign-in, its document held") {
					if case .opening = model.state { return pi.pages.filter { $0 == "/_pi-roam/signed-in" }.count == 2 }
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
			// A restore is a commit: the app's hello after it carries the window's values as they are now.
			let pi = try TestPi()
			defer { pi.close() }
			try await running(pi) { model, window in
				try await loaded(model, pi)
				try await ready(model)
				_ = try await model.page.callJavaScript(
					"""
					addEventListener('pageshow', (event) => { window.restored = event.persisted });
					addEventListener('pi-host', (event) => {
						if (event.detail.kind === 'hello') window.helloWidth = event.detail.values.titlebarArea.width;
					});
					""")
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
				let nextAsked = try #require(asked(model))
				for try await _ in model.page.load(first) {}
				#expect(
					try await model.page.callJavaScript("return window.restored") as? Bool == true, "from the cache")
				try await until("the restored page committed") { asked(model).map { $0 > nextAsked } ?? false }
				#expect(!model.state.isShown)
				try await until("the restored page got the app's hello") {
					try await model.page.callJavaScript("return window.helloWidth") as? Double == current
				}
				try await ready(model)
				#expect(model.state.isShown)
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
				#expect(model.pageModel.machine.recovered)
				try await ready(model)
				#expect(
					model.state.isShown && !model.pageModel.machine.recovered, "a page shown gives the recovery back")
				#expect(signInDocuments(pi) == 1 && roots(pi) == 1, "\(pi.pages)")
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
						&& model.pageModel.machine.recovered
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
			case toSystemSettings

			/// The link's `target`, `nil` for none.
			var target: String? { [.toAnotherSite, .toSystemSettings].contains(self) ? nil : "_blank" }

			/// Where the link goes, for the Pi at `pi` and another site at `other`.
			func href(pi: URL, other: URL) -> String {
				switch self {
				case .toAnotherSite, .toAnotherSiteInANewWindow: "\(other.absoluteString)/w/x"
				case .toThePisOwnPageInANewWindow: "\(pi.absoluteString)/w/x"
				case .toAMailInANewWindow: "mailto:ann@example.com"
				case .toSystemSettings: "x-apple.systempreferences:com.apple.LoginItems-Settings.extension"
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

		// MARK: - A Pi of the Radius account

		/// A model of a window showing the account's Pi on `origin` (a server id of its own, so a data store of its own),
		/// reached through `pi` as the default Pi, in a window of its own (`body` gets both), running until `body` returns;
		/// then the Pi's store is removed.
		private func runningRadius(
			_ pi: TestPi, _ origin: StandInRadiusOrigin, status: String = "online",
			_ body: (PiWindowModel, NSWindow) async throws -> Void
		) async throws {
			_ = NSApplication.shared
			pi.answer("radius-open", with: origin.grantAnswer)
			let server = UUID().uuidString.lowercased()
			pi.answer("radius-pis", with: StandInRadiusOrigin.listing([(server, status)]))
			let route = Pi.Route.radius(
				gateway: "https://radius.example", organization: "org", server: server,
				via: pi.dataDirectory)
			var failure: (any Error)?
			do {
				let held = Held(PiWindowModel(route: route, open: { Issue.record("opened \($0)") }))
				let window = testWindow()
				held.attach(window)
				// Seen, as a window the person looks at: the test's runner is no active app.
				held.model.pageModel.follow(watched: true)
				let run = held.run()
				do { try await body(held.model, window) } catch { failure = error }
				held.model.page.stopLoading()
				run.cancel()
				await run.value
				NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
			}
			let id = piDataStoreID(gateway: "https://radius.example", organization: "org", server: server)
			while true {
				do {
					try await WKWebsiteDataStore.remove(forIdentifier: id)
					break
				} catch let error as NSError where error.domain == "WKWebSiteDataStore" && error.code == 1 {
					try await Task.sleep(for: .milliseconds(50))
				}
			}
			if let failure { throw failure }
		}

		/// Waits until the Radius Pi's page at `path` loaded.
		private func loaded(_ model: PiWindowModel, _ origin: StandInRadiusOrigin, at path: String) async throws {
			try await until("the Pi's page loaded") {
				!model.page.isLoading && model.page.url?.port == origin.port && model.page.url?.path() == path
					&& model.state.page?.document == true
			}
		}

		@Test func aRadiusPiSignsInThroughItsGrantsViewCookieAndItsRadiusSignInAndShowsItsPage() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let origin = try StandInRadiusOrigin()
			defer { origin.close() }
			try await runningRadius(pi, origin) { model, _ in
				try await loaded(model, origin, at: "/")
				#expect(origin.grants.count == 1 && origin.cookies == 1)
				// Every request carried the view cookie the app put into the Pi's store: none was sent to the forward.
				#expect(origin.pages == ["/_pi-roam/signed-in", "/_pi-roam/sign-in/radius/", "/"])
				#expect(origin.forwards.isEmpty)
				#expect(
					try await signInAtStart(of: model) == "radius-sign-in-1", "the root read the sign-in at its start")
				try await ready(model)
				#expect(model.state.isShown)
				#expect(pi.counts.links == 0, "no owner link of the default Pi asked for")
			}
		}

		@Test func aPageWhoseViewCookieExpiredIsThePiLostAndSignedInAgainThroughANewGrantAtItsRoute() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let origin = try StandInRadiusOrigin()
			defer { origin.close() }
			try await runningRadius(pi, origin) { model, _ in
				try await loaded(model, origin, at: "/")
				try await ready(model)
				origin.expire()
				_ = try await model.page.callJavaScript("location.href = '/w/next?tab=2'")
				// The origin sends the load to the gateway's `/pi/forward`: the window asks for a new grant (after its
				// wait) and signs in again with the kept sign-in, then loads the route the forward named.
				try await loaded(model, origin, at: "/w/next")
				#expect(origin.forwards.isEmpty, "the forward cancelled, never loaded")
				#expect(origin.grants.count == 2)
				#expect(origin.pages.suffix(2) == ["/_pi-roam/signed-in", "/w/next?tab=2"])
				#expect(origin.signIns == 1, "the kept sign-in reused")
			}
		}

		@Test func theRenewalOfARadiusPisViewCookieGoesIntoThePagesOwnStore() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let origin = try StandInRadiusOrigin()
			defer { origin.close() }
			try await runningRadius(pi, origin) { model, _ in
				try await loaded(model, origin, at: "/")
				let connection = try #require(model.pageModel.connection as? RadiusConnection)
				// A renewal's step, as `keepUp` takes it after 6 hours.
				origin.expire()
				_ = try await connection.origin()
				_ = try await model.page.callJavaScript("location.href = '/w/renewed'")
				try await loaded(model, origin, at: "/w/renewed")
				#expect(origin.forwards.isEmpty && origin.grants.count == 2, "the renewed cookie let the page in")
			}
		}

		@Test func aWindowWaitingForAnOfflineRadiusPiAsksAtOnceAsItBecomesKey() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let origin = try StandInRadiusOrigin()
			defer { origin.close() }
			try await runningRadius(pi, origin, status: "offline") { model, window in
				try await until("waiting for the Pi") { model.state == .waitingForPi }
				#expect(origin.grants.isEmpty, "no grant for a Pi offline")
				let asks = pi.channel.requests.count
				let since = ContinuousClock.now
				// The next wait is 5 s: an ask before it is the key window's.
				NotificationCenter.default.post(name: NSWindow.didBecomeKeyNotification, object: window)
				try await until("asked at once") { pi.channel.requests.count > asks }
				#expect(ContinuousClock.now - since < .seconds(3), "not at the end of the wait")
			}
		}

		/// The app's downloads into a folder of the test's own, removed once `body` ended.
		private func downloading(_ body: (Downloads, URL) async throws -> Void) async throws {
			let folder = FileManager.default.temporaryDirectory.appending(path: "downloads-\(UUID().uuidString)")
			defer { try? FileManager.default.removeItem(at: folder) }
			try await body(Downloads(folder: folder, finished: { _ in }), folder)
		}

		/// The names of the downloads that finished, newest first.
		private func finished(_ downloads: Downloads) -> [String] {
			downloads.items.compactMap { if case .finished = $0.state { $0.name } else { nil } }
		}

		@Test func `the page's downloads are saved under their names, the page staying`() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			try await downloading { downloads, folder in
				try await running(pi, downloads: downloads) { model, window in
					window.contentView = NSHostingView(rootView: WebView(model.page))
					try await loaded(model, pi)
					try await ready(model)
					let shown = model.state
					// Links the page made and never put in its document, as Pi Roam's picture viewers and its keys'
					// export do, each clicked once the one before was saved: a navigation asked for meanwhile replaces
					// a download's that WebKit has not decided yet, as it replaces any navigation's.
					_ = try await model.page.callJavaScript(
						"""
						Object.assign(document.createElement('a'), {
							href: URL.createObjectURL(new Blob(['a picture'], { type: 'image/png' })), download: 'picture.png'
						}).click();
						""")
					try await until("the picture saved") { finished(downloads).count == 1 }
					_ = try await model.page.callJavaScript(
						"""
						Object.assign(document.createElement('a'), {
							href: 'data:application/json,%7B%7D', download: 'pi-keys.json'
						}).click();
						""")
					try await until("the keys saved") { finished(downloads).count == 2 }
					#expect(Set(finished(downloads)) == ["picture.png", "pi-keys.json"])
					#expect(
						try String(contentsOf: folder.appending(path: "picture.png"), encoding: .utf8) == "a picture")
					// Navigations to files the Pi answers: an attachment, then bytes WebKit cannot show.
					_ = try await model.page.callJavaScript("location.href = '/attachment'")
					try await until("the attachment saved") { finished(downloads).count == 3 }
					_ = try await model.page.callJavaScript("location.href = '/binary'")
					try await until("the bytes saved") { finished(downloads).count == 4 }
					#expect(finished(downloads).dropLast(2) == ["binary", "report.txt"])
					#expect(
						try String(contentsOf: folder.appending(path: "report.txt"), encoding: .utf8) == "the report")
					#expect(model.state == shown, "the page stays")
					#expect(model.page.url?.path() == "/")
					let view = try #require(window.contentView?.anyWebView)
					#expect(view.navigationDelegate is Downloads.Taker, "the app's taker in front of WebPage's own")
				}
			}
		}

		@Test
		func `a download a frame of another site asks for is none, and with the web view in no window one is none`()
			async throws
		{
			let pi = try TestPi()
			defer { pi.close() }
			let other = try TestPi()
			defer { other.close() }
			try await downloading { downloads, _ in
				try await running(pi, downloads: downloads) { model, window in
					try await loaded(model, pi)
					try await ready(model)
					let shown = model.state
					// The web view is in no window: the page's file is none, and the page stays.
					_ = try await model.page.callJavaScript("location.href = '/attachment'")
					try await until("the Pi answered the file") {
						pi.pages.contains("/attachment") && !model.page.isLoading
					}
					#expect(downloads.items.isEmpty)
					#expect(model.state == shown && model.page.url?.path() == "/", "the page stays")
					// A frame of another site clicks a link to its own file with `download`, then the page saves one.
					window.contentView = NSHostingView(rootView: WebView(model.page))
					_ = try await model.page.callJavaScript(
						"""
						const frame = document.createElement('iframe');
						frame.src = '\(other.origin.absoluteString)/download-link';
						document.body.append(frame);
						""")
					try await until("the frame's document loaded") { other.pages.contains("/download-link") }
					_ = try await model.page.callJavaScript(
						"""
						Object.assign(document.createElement('a'), { href: 'data:text/plain,x', download: 'mine.txt' }).click();
						""")
					try await until("the page's own saved") { finished(downloads) == ["mine.txt"] }
					#expect(!other.pages.contains("/attachment"), "the frame's download never asked for")
					#expect(downloads.items.count == 1)
				}
			}
		}
	}
}
