// The window's model (PiWindowModel.swift) with its real WebPage against a stand-in Pi (TestPi.swift): the app signs
// the web view in itself and opens the Pi's root with that sign-in's cookie, never the link's page; an owner link used
// up before the app redeemed it is replaced by a fresh one at once; each Pi has a data store of its own, persistent: a
// cookie one Pi on 127.0.0.1 set is never sent to another Pi on another port, either way; the page stays covered after
// its document committed and finished loading, until it said `ready` in the app's version with the number of the values
// the app sent it after its commit (or a later one), and again for each new document (a reload, a page restored from
// the back-forward cache, which gets the current values again); `hello` alone, an older number or another version show
// nothing; a page that says `hello` and `ready` as its document starts, whether or not the app has taken the commit by
// then, is shown once it answers the values sent after it, and starts with values numbered 0, which count for no
// document; the window takes only the current document's answers about the pointer, in its version; a `hello` in
// another version covers a shown page; a document that is being navigated away from cannot show itself, but is shown
// once that navigation is cancelled if it said `ready` meanwhile, not while another navigation replaced it, and once
// that one ends without a commit too; a document cut off mid-load signs in again, and so does a page whose process
// ended; a load the Pi answered but that ended without a document (a redirect loop) ends only that navigation, and one
// the Pi garbled after its commit does not sign in again; a run given up changes nothing in the next run's window, and
// a load of its failing while the next run signs in starts no second sign-in; a Pi that went away is asked for again
// (after a pause when the page it signed in to never came: its page unreachable though its channel answers), and the
// document it showed is trusted no more, also once the app signed in again on the same origin: its `ready` does not
// show it; a window that hosts the page anew counts nothing free until the page answers, and a closed window's
// measurement loads no root of the next run, and its drag, forwarder and keyboard are gone with it, a page dialog open
// on it is answered with cancel and none comes to it any more, as is one whose document another replaced or whose
// process ended, and none comes while no document of the signed-in Pi is current (signing in, its Pi gone, its root
// loading), one of the current document does also before its `ready`; a window has no tabs; two windows on one Pi are
// both shown, each signed in on its own; a link to another site opens outside, a script going there opens nothing, and
// the window stays; the pointer goes to the page, the latest once the one before came, is taken back while a new
// document loads covered (the window drags as any then), goes to it once it is shown, and again with a new number, also
// when away (`nil`), to a document restored from the back-forward cache and to a new bridge in it; a bridge that stops
// (`bye`) has it given again, its free answer counting no more.
import AppKit
import Foundation
import SwiftUI
import Testing
import WebKit
@testable import PiKit

@Suite(.serialized) @MainActor struct PiWindowModelTests {
	/// A model for `pi`, given to `body` with what holds it (`Held`; another window's model of the same Pi too). Their
	/// runs and windows end with `body`, also after
	/// a failure (Astra, review round 18): its loads stopped first (a held or slow load would keep the store in use past
	/// its removal: Astra, review round 21), every run cancelled and awaited, every window closed. Then the Pi's data
	/// store, persistent and made for this test (each TestPi has a new directory), is removed and `body`'s failure
	/// thrown again. Links to other sites go to `open`; none is expected by default.
	private func holding(
		_ pi: TestPi, open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
		_ body: (Held) async throws -> Void
	) async throws {
		_ = NSApplication.shared
		var failure: (any Error)?
		// The model, its runs and its windows end with this block: nothing holds the page and its store after it.
		do {
			let held = Held(PiWindowModel(dataDirectory: pi.dataDirectory, open: open))
			do { try await body(held) } catch { failure = error }
			let all = [held] + held.others
			for held in all { held.model.page.stopLoading() }
			// Every run cancelled before any is awaited: meanwhile another would start a load (Astra, review round 23).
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
			let other = Held(PiWindowModel(dataDirectory: pi.dataDirectory, open: { Issue.record("opened \($0)") }))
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
		_ pi: TestPi, open: @escaping @MainActor (URL) -> Void = { Issue.record("opened \($0)") },
		_ body: (PiWindowModel, NSWindow) async throws -> Void
	) async throws {
		try await holding(pi, open: open) { held in
			let window = testWindow()
			held.attach(window)
			held.run()
			try await body(held.model, window)
			let id = piDataStoreID(for: piDataDirectory(pi.dataDirectory))
			#expect(await WKWebsiteDataStore.allDataStoreIdentifiers.contains(id), "the model used the Pi's own persistent store")
		}
	}

	/// A window for a model, as the app's: titled with its window buttons, its content under the title bar.
	private func testWindow() -> NSWindow {
		NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400),
			styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
	}

	/**
	 A model for `pi` whose first run asked the command channel a question left unanswered and was given up (a view's task
	 ended), and whose second run started; `window` is attached first, if any. `body` gets the model and the first run,
	 which ends once its question timed out. Both runs end with `body` (`holding`).
	 */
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

	/// The width of the titlebar area in the safe areas the current page has.
	private func titlebarWidth(_ model: PiWindowModel) async throws -> Double? {
		try await model.page.callJavaScript("return window.piHost.safeAreas.titlebarArea.width") as? Double
	}

	/// The number the current document's messages must reach (the values sent to it again after its commit), if any.
	private func documentNumber(_ model: PiWindowModel) -> Int? {
		switch model.state {
		case .loading(let loading): loading.document
		case .shown(let shown): shown.document
		case .signingIn, .waitingForPi, .measuring: nil
		}
	}

	/// What p3's page does once the values the app sent after its document's commit are on screen: `ready` with their
	/// number, in `version`.
	private func ready(_ model: PiWindowModel, version: Int = 1) async throws {
		try await until("the page has the values sent after its commit") {
			guard let number = documentNumber(model) else { return false }
			return try await model.page.callJavaScript("return window.piHost.sequence") as? Int ?? 0 >= number
		}
		try await pageReady(model, version: version)
	}

	/// The page says `ready` in `version` with the number of the values it has now, whatever the app waits for.
	private func pageReady(_ model: PiWindowModel, version: Int = 1) async throws {
		try await post(model, "{ kind: 'ready', version: \(version), sequence: window.piHost.sequence }")
	}

	/// Posts `messages` (JavaScript objects) from the page to the app, in order.
	private func post(_ model: PiWindowModel, _ messages: String...) async throws {
		_ = try await model.page.callJavaScript(
			messages.map { "window.webkit.messageHandlers.piHost.postMessage(\($0));" }.joined())
	}

	/// Waits until the Pi's page loaded.
	private func loaded(_ model: PiWindowModel, _ pi: TestPi) async throws {
		try await until("the Pi's page loaded") { !model.page.isLoading && model.page.url?.port == pi.port }
	}

	@Test func theAppSignsInItselfAndOpensThePisRootSignedIn() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			#expect(pi.redeemed.count == 1)
			let token = try #require(pi.redeemed.first)
			#expect(pi.pages.map(\.path) == ["/"])
			#expect(pi.pages.map(\.cookies) == [[pi.cookieName: token]], "the page was asked for with this sign-in's cookie")
		}
	}

	@Test func twoWindowsOnOnePiAreBothShownEachSignedInOnItsOwnBothOnItsOneStore() async throws {
		// Owner, 2026-12-02: Pi is a multi-window app; windows may show one Pi, each with a web view of its own on the
		// Pi's one data store.
		let pi = try TestPi()
		defer { pi.close() }
		try await holding(pi) { held in
			let other = held.another(pi)
			for window in [held, other] {
				window.attach(testWindow())
				window.run()
			}
			for model in [held.model, other.model] {
				try await loaded(model, pi)
				try await ready(model)
			}
			#expect(held.model.state.isShown && other.model.state.isShown)
			#expect(Set(pi.redeemed).count == 2, "an owner link of its own for each window")
			#expect(held.model.page !== other.model.page)
			// One data store: what one window's page keeps, the other's reads (Astra, review round 24).
			_ = try await held.model.page.callJavaScript("localStorage.setItem('shared', 'yes')")
			try await until("the other window's page reads it") {
				try await other.model.page.callJavaScript("return localStorage.getItem('shared')") as? String == "yes"
			}
		}
	}

	@Test func eachPiHasADataStoreOfItsOwnAndGetsOnlyItsOwnCookie() async throws {
		let first = try TestPi()
		defer { first.close() }
		let second = try TestPi()
		defer { second.close() }
		// Both on 127.0.0.1: one store would send each Pi the other's cookie (cookies are per host, not per port).
		try await running(first) { one, _ in
			try await loaded(one, first)
			try await running(second) { other, _ in
				try await loaded(other, second)
				let firstToken = try #require(first.redeemed.first)
				let secondToken = try #require(second.redeemed.first)
				#expect(second.pages.map(\.cookies) == [[second.cookieName: secondToken]], "not the first Pi's cookie")
				for try await _ in one.page.reload() {}
				#expect(first.pages.map(\.cookies) == [[first.cookieName: firstToken], [first.cookieName: firstToken]], "not the second Pi's")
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
				return !model.page.isLoading && model.page.url?.port == pi.port
			}
			#expect(!waited, "a fresh link at once, not after the wait for a Pi")
			#expect(pi.counts.signIns == 1)
			#expect(pi.counts.links == 3, "the app's first link, the one that used it up, and the app's second")
		}
	}

	@Test func aDocumentIsShownOnlyOnReadyInTheAppsVersionWithItsNumber() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await until("the commit taken") { documentNumber(model) != nil }
			let number = try #require(documentNumber(model))
			try await post(model, "{ kind: 'hello', version: 1 }")
			#expect(!model.state.isShown, "hello alone does not uncover the page")
			try await post(model, "{ kind: 'ready', version: 1, sequence: \(number - 1) }")
			#expect(!model.state.isShown, "an older number: the document before's")
			try await ready(model, version: 2)
			#expect(!model.state.isShown, "a bridge of another version")
			try await ready(model)
			#expect(model.state.isShown)
			try await post(model, "{ kind: 'hello', version: 2 }")
			#expect(!model.state.isShown, "an apply of the plugin brought a bridge of another version")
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
			let before = try #require(documentNumber(model))
			for try await _ in model.page.reload() {}
			try await until("the reload committed") { !model.state.isShown }
			try await post(model, "{ kind: 'ready', version: 1, sequence: \(before) }")
			#expect(!model.state.isShown, "the number of the document before")
			try await ready(model)
			#expect(model.state.isShown)
		}
	}

	@Test func aPageThatSaysReadyAsItsDocumentStartsIsShownOnceItAnswersTheValuesSentAfterTheCommit() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			// The page's script says hello and ready at once, maybe before the app has taken the commit, and answers
			// each `show` with ready and its number (TestPi's `/early`).
			for try await _ in model.page.load(pi.origin.appending(path: "early")) {}
			try await until("the page is shown") { model.state.isShown }
			// It started with values numbered 0, which count for no document: its early ready could not show the one
			// before, whose number the app might still wait for.
			#expect(try await model.page.callJavaScript("return window.started") as? Int == 0)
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
				try await until("the load reached the Pi") { pi.pages.contains { $0.path == "/w/next" } }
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
		// Opus, review round 25: the window group allowed the system's tabs, whose bar grew the titlebar area. The app
		// also turns automatic tabbing off at launch (PiApp.swift), for windows restored together: checked by hand.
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
			#expect(model.drag != nil && model.forwarder != nil && model.keyboard != nil)
			NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: window)
			#expect(model.drag == nil && model.forwarder == nil && model.keyboard == nil)
		}
	}

	/// A window that counts the sheets begun on it, showing none.
	private final class SheetWindow: NSWindow {
		var begun = 0
		override func beginSheet(_ sheet: NSWindow, completionHandler handler: ((NSApplication.ModalResponse) -> Void)? = nil) {
			begun += 1
			handler?(.cancel)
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
					"alert('open'); window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 2 }); return true;"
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
		// Astra, review round 25: the old document's file chooser stayed over the new one. A file chooser leaves the
		// page's script running (its next navigation commits), but ending its sheet ends the test process: a dialog
		// that holds no script stands in for it.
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
			let before = try #require(documentNumber(model))
			_ = model.page.load(pi.origin.appending(path: "next"))
			try await until("the next document committed") { documentNumber(model).map { $0 > before } ?? false }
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
			let script = Task { _ = try? await model.page.callJavaScript("return confirm('the old page')") }
			defer { script.cancel() }
			try await until("the dialog open") { window.attachedSheet != nil }
			let web = try #require(host.anyWebView)
			let process = try #require(web.value(forKey: "_webProcessIdentifier") as? pid_t)
			try #require(process > 1 && kill(process, SIGKILL) == 0)
			try await until("signing in again") { pi.redeemed.count == 2 }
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
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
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
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
				backing: .buffered, defer: false)
			window.isReleasedWhenClosed = false
			window.contentView = NSHostingView(rootView: WebView(model.page))
			defer { window.contentView = nil }
			held.attach(window)
			held.run()
			try await loaded(model, pi)
			try await until("the document committed, not ready") { documentNumber(model) != nil && !model.state.isShown }
			_ = try await model.page.callJavaScript("alert('current, not ready'); return true")
			#expect(window.begun == 1, "the current document's, before its `ready`")
			try await ready(model)
			// Its Pi unreachable, then answering late: a sign-in, then the root held.
			pi.silenceNextChannelRequest()
			pi.hold(true)
			defer { pi.hold(false) }
			pi.resetPages(true)
			_ = model.page.reload()
			try await until("signing in") { model.state == .signingIn }
			pi.resetPages(false)
			_ = try await model.page.callJavaScript("alert('while signing in'); return true")
			#expect(window.begun == 1, "none from the document before, while signing in")
			try await until("the root loads") {
				if case .loading(let loading) = model.state { return loading.document == nil }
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
				contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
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
			try await until("the request reached the Pi") { pi.pages.contains { $0.path == "/pending" } }
			window.close()
			pi.hold(false)
			try await until("the page's alert answered") {
				try await model.page.callJavaScript("return window.answered === true") as? Bool == true
			}
			#expect(window.begun == 1, "none on the closed window")
		}
	}

	@Test func aFailedStepsCleanupLetsNoRunStartALoad() async throws {
		// Astra, review round 23: while the cleanup awaited the first run, the second signed in and asked for the root.
		struct Failed: Error {}
		let pi = try TestPi()
		defer { pi.close() }
		pi.hold(true)
		defer { pi.hold(false) }
		await #expect(throws: Failed.self) {
			try await runGivenUp(pi, window: testWindow()) { _, _ in throw Failed() }
		}
		#expect(pi.pages.isEmpty)
	}

	@Test func aPiWhosePageNeverCameIsSignedInToAgainOnlyAfterAPauseOneGoneAfterItsPageAtOnce() async throws {
		// The Windows app's review round 3: each unreachable root signed in again at once, an owner link a try.
		let pi = try TestPi()
		defer { pi.close() }
		pi.resetPages(true)
		try await running(pi) { model, _ in
			try await until("the first root asked for") { !pi.pages.isEmpty }
			try await Task.sleep(for: .seconds(2.5))
			#expect(pi.redeemed.count <= 4, "\(pi.redeemed.count) sign-ins in 2.5 s")
			pi.resetPages(false)
			try await loaded(model, pi)
			try await ready(model)
			// Gone once its page showed: asked again at once.
			let signIns = pi.redeemed.count
			let gone = ContinuousClock.now
			pi.resetPages(true)
			_ = model.page.load(pi.origin)
			try await until("signed in again") { pi.redeemed.count > signIns }
			#expect(ContinuousClock.now - gone < .milliseconds(800))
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
			// The model's own record of it, not only WebKit's (review round 28: `isLoading` came first, 3 runs in 8).
			try await until("the navigation started") {
				if case .loading(let loading) = model.state { return loading.navigation != nil }
				return false
			}
			try await ready(model)
			#expect(!model.state.isShown, "the outgoing document's ready shows nothing")
			pi.hold(false)
			try await next.value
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
			try await until("the navigation reached the Pi") { pi.pages.contains { $0.path == "/w/next" } }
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
			try await until("the first navigation reached the Pi") { pi.pages.contains { $0.path == "/one" } }
			try await ready(model)
			let two = Task { for try await _ in model.page.load(pi.origin.appending(path: "two")) {} }
			_ = try? await one.value
			try await until("the second navigation reached the Pi") { pi.pages.contains { $0.path == "/two" } }
			#expect(!model.state.isShown, "the first navigation was cancelled, but the second is under way")
			// The second navigation is cancelled too: the document that said ready stays, and is shown (it says it
			// once).
			model.page.stopLoading()
			_ = try? await two.value
			try await until("the document that stayed is shown") { model.state.isShown }
		}
	}

	@Test func aPageRestoredFromTheBackForwardCacheGetsTheCurrentValuesAgainAndIsShownOnceItSaidReadyWithThem() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, window in
			try await loaded(model, pi)
			// What p3's bridge does in a restored page: ready with the number of the app's current values once they
			// came, in the `show` the app sends when the restored page commits. The page keeps what it got.
			_ = try await model.page.callJavaScript("""
				addEventListener('pageshow', (event) => { window.restored = event.persisted });
				addEventListener('pi-host', (event) => {
					if (!window.restored || event.detail.kind !== 'show') return;
					window.received = event.detail.safeAreas.titlebarArea.width;
					window.webkit.messageHandlers.piHost.postMessage({ kind: 'ready', version: 1, sequence: event.detail.sequence });
				});
				""")
			try await ready(model)
			let first = try #require(model.page.backForwardList.currentItem)
			for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {}
			try await ready(model)
			// While the first page is in the cache, the window changes: its values change with it.
			let before = try #require(try await titlebarWidth(model))
			window.setContentSize(NSSize(width: 800, height: 400))
			var current = before
			try await until("the next page got the new values") {
				current = try await titlebarWidth(model) ?? before
				return current != before
			}
			for try await _ in model.page.load(first) {}
			#expect(try await model.page.callJavaScript("return window.restored") as? Bool == true, "from the cache")
			try await until("the restored page is shown") { model.state.isShown }
			#expect(try await model.page.callJavaScript("return window.received") as? Double == current, "the current values")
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
			try await pageReady(model)
			#expect(!model.state.isShown, "the document of a Pi that went away is not shown")
		}
	}

	@Test func theNumbersGrowAcrossANewSignInToTheSamePi() async throws {
		// A number of the document before must never count for the next (astra, ready review).
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let before = try #require(documentNumber(model))
			pi.hold(true)
			var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
			timedOut.timeoutInterval = 0.25
			do { for try await _ in model.page.load(timedOut) {} } catch {}
			try await until("signed in again, the root asked for") { pi.pages.filter { $0.path == "/" }.count == 2 }
			pi.hold(false)
			try await until("the new root committed") { documentNumber(model) != nil }
			#expect(try #require(documentNumber(model)) > before)
		}
	}

	@Test func theAppsValuesOlderThanThePagesDoNotReplaceThemButALateShowStillAsks() async throws {
		// One send runs late (each is a task of its own): a bridge started later reads `window.piHost` (astra, ready
		// review); the page answers a late `show` with the values it has.
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let number = try #require(try await model.page.callJavaScript("return window.piHost.sequence") as? Int)
			_ = try await model.page.callJavaScript("addEventListener('pi-host', (event) => { window.asked = event.detail.kind })")
			_ = try await model.page.callJavaScript(
				HostBridge.message, arguments: ["kind": "show", "version": 1, "json": #"{"late":true}"#, "sequence": number - 1])
			#expect(try await model.page.callJavaScript("return window.piHost.sequence") as? Int == number)
			#expect(try await model.page.callJavaScript("return window.piHost.safeAreas.late === undefined") as? Bool == true)
			#expect(try await model.page.callJavaScript("return window.asked") as? String == "show")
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
			let number = try #require(documentNumber(model))
			let answer = { (sequence: Int, version: Int) in
				"{ kind: 'pointer', version: \(version), sequence: \(sequence), ask: \(drag.pointer.asked ?? 0), control: { x: 900, y: 10, width: 40, height: 30 } }"
			}
			try await post(model, answer(number - 1, 1))
			#expect(drag.pointer.answer == nil, "the document before's")
			try await post(model, answer(number, 2))
			#expect(drag.pointer.answer == nil, "a bridge of another version")
			try await post(model, answer(number, 1))
			#expect(drag.pointer.answer?.control == CGRect(x: 900, y: 10, width: 40, height: 30))
			for try await _ in model.page.reload() {}
			try await until("the reload committed") { documentNumber(model) != number }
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
				addEventListener('pi-host', (event) => { if (event.detail.kind === 'pointer') window.pointers.push(event.detail.at); });
				"""
			let drag = try #require(model.drag)
			// The pointer is the test's alone: the real one's moves (other windows', other tests') no longer reach it.
			drag.stop()
			let resting = CGPoint(x: 300, y: 10)
			drag.pointerNow = { resting }
			// The test's window on top wherever the pointer is.
			drag.topmost = { [window] _ in window.windowNumber }
			_ = try await model.page.callJavaScript(record)
			for x in 500..<550 { drag.pointer.give(CGPoint(x: x, y: 16)) }
			try await until("the last pointer came") {
				try await model.page.callJavaScript("return window.pointers.at(-1)?.x === 549 && window.pointers.at(-1).y === 16") as? Bool == true
			}
			#expect(try await model.page.callJavaScript("return window.pointers.length") as? Int == 2, "the first, then the latest")
			// While a new document loads the page is covered: no titlebar area, the window drags as any, the pointer is
			// taken back; once it is shown the new document gets the resting pointer.
			let number = try #require(documentNumber(model))
			for try await _ in model.page.reload() {}
			try await until("the reload committed") { documentNumber(model).map { $0 > number } ?? false }
			#expect(drag.area == .zero)
			_ = try await model.page.callJavaScript(record)
			try await ready(model)
			#expect(drag.area.height > 0)
			try await until("the resting pointer came") {
				try await model.page.callJavaScript("return window.pointers.at(-1)?.x === 300 && window.pointers.at(-1).y === 10") as? Bool == true
			}
			// A new bridge in the document (an apply of the plugin) says hello: it gets the resting pointer again, with
			// a new number (opus and astra, review round 5).
			let asks = try #require(try await model.page.callJavaScript("return window.pointers.length") as? Int)
			try await post(model, "{ kind: 'hello', version: 1 }")
			try await until("the pointer came again") {
				try await model.page.callJavaScript("return window.pointers.length === \(asks + 1) && window.pointers.at(-1)?.x === 300") as? Bool == true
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
			_ = try await model.page.callJavaScript("""
				window.received = [];
				addEventListener('pi-host', (event) => { if (event.detail.kind === 'pointer') received.push(event.detail) });
				addEventListener('pageshow', (event) => { window.restored = event.persisted });
				""")
			let last = { (what: String) in try await model.page.callJavaScript("return received.at(-1)?.\(what)") }
			drag.giveAgain()
			try await until("the page has the point") { try await last("at?.x") as? Double == 300.5 }
			let first = try #require(try await last("ask") as? Int)
			let item = try #require(model.page.backForwardList.currentItem)
			let number = try #require(documentNumber(model))
			for try await _ in model.page.load(pi.origin.appending(path: "w/next")) {}
			try await until("the next document committed") { documentNumber(model).map { $0 > number } ?? false }
			now = nil
			try await ready(model)
			for try await _ in model.page.load(item) {}
			#expect(try await model.page.callJavaScript("return window.restored") as? Bool == true, "from the cache")
			try await until("the restored page got nil") { try await last("at") is NSNull }
			let restored = try #require(try await last("ask") as? Int)
			#expect(restored > first)
			try await ready(model)
			let count = try #require(try await model.page.callJavaScript("return received.length") as? Int)
			try await post(model, "{ kind: 'hello', version: 1 }")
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
			let ask = try #require(drag.pointer.asked)
			let number = try #require(documentNumber(model))
			try await post(model, "{ kind: 'pointer', version: 1, sequence: \(number), ask: \(ask), control: null }")
			#expect(drag.pointer.isFree(at: resting))
			try await post(model, "{ kind: 'bye', version: 1 }")
			#expect(!drag.pointer.isFree(at: resting))
			#expect(try #require(drag.pointer.asked) > ask)
		}
	}

	@Test func aDocumentCutOffMidLoadSignsInAgainAndTheRootIsShown() async throws {
		// The connection lost after the commit: the document may never say ready (the Windows app's review).
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let before = try #require(documentNumber(model))
			let load = Task { for try await _ in model.page.load(pi.origin.appending(path: "cut")) {} }
			try await until("the document committed") { documentNumber(model).map { $0 > before } ?? false }
			_ = try? await load.value
			try await until("signed in again, the root loaded") {
				pi.redeemed.count == 2 && !model.page.isLoading && model.page.url?.path() == "/"
			}
			try await ready(model)
			#expect(model.state.isShown)
		}
	}

	@Test func aDocumentWhoseLoadIsStoppedAfterItsCommitDoesNotSignInAgain() async throws {
		// Stopped (the page's `window.stop()`, Escape): no sign of a Pi gone.
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let before = try #require(documentNumber(model))
			let load = Task { for try await _ in model.page.load(pi.origin.appending(path: "stall")) {} }
			try await until("the stalled document committed") { documentNumber(model).map { $0 > before } ?? false }
			model.page.stopLoading()
			_ = try? await load.value
			// The model takes the stopped load before the next navigation's events: a sign-in would cover the next
			// page.
			_ = model.page.load(pi.origin)
			try await until("the root loaded") { !model.page.isLoading && model.page.url?.path() == "/" }
			try await ready(model)
			#expect(model.state.isShown)
			#expect(pi.redeemed.count == 1)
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
			try await until("the second run signed in") { model.state == .measuring(root: pi.origin) }
			await first.value
			#expect(model.state == .measuring(root: pi.origin), "the run given up drops no root of the next run's")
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
			// A load that times out: the Pi counts as gone, and the app signs in again on the same origin, whose root
			// is held.
			pi.hold(true)
			var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
			timedOut.timeoutInterval = 0.25
			do { for try await _ in model.page.load(timedOut) {} } catch {}
			try await until("signed in again, the root asked for") { pi.pages.filter { $0.path == "/" }.count == 2 }
			try await pageReady(model)
			model.page.stopLoading()
			try await until("the root's load stopped") { !model.page.isLoading }
			try await pageReady(model)
			#expect(!model.state.isShown, "the document before the new sign-in is trusted no more")
		}
	}

	@Test func aLoadOfARunGivenUpFailingWhileTheNextRunSignsInStartsNoSecondSignIn() async throws {
		// A second sign-in in one run would load the root again over the page the first showed (astra, review round 1).
		let pi = try TestPi()
		defer { pi.close() }
		try await holding(pi) { held in
			let model = held.model
			held.attach(testWindow())
			let first = held.run()
			defer { pi.hold(false) }
			try await loaded(model, pi)
			try await ready(model)
			// The first run starts a load the Pi holds, which times out once the next run asks for the Pi.
			pi.hold(true)
			var timedOut = URLRequest(url: pi.origin.appending(path: "slow"))
			timedOut.timeoutInterval = 1
			let load = Task { for try await _ in model.page.load(timedOut) {} }
			try await until("the load reached the Pi") { pi.pages.contains { $0.path == "/slow" } }
			first.cancel()
			await first.value
			pi.silenceNextChannelRequest()
			held.run()
			try await until("the next run asked for the Pi, unanswered") { pi.channel.isWaitedOn }
			_ = try? await load.value
			pi.hold(false)
			try await until("the next run loaded the root") { pi.pages.filter { $0.path == "/" }.count == 2 }
			try await loaded(model, pi)
			try await ready(model)
			#expect(model.state.isShown)
			#expect(!pi.channel.isWaitedOn, "no other sign-in of this run still asks for the Pi")
			#expect(pi.redeemed.count == 2, "one sign-in per run")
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
				return !shown.navigating
			}
			#expect(model.state.isShown, "the page the Pi still shows")
			#expect(pi.redeemed.count == 1, "no new sign-in")
		}
	}

	@Test func theEndOfThePagesProcessSignsInAgainAndTheRootIsShown() async throws {
		// Ends this web view's content process only (astra, review round 1).
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, window in
			let view = NSHostingView(rootView: WebView(model.page))
			window.contentView = view
			defer { window.contentView = nil }
			try await loaded(model, pi)
			try await ready(model)
			let web = try #require(view.anyWebView)
			// WebKit's own key for the process (no public API names it): this test's process only, no other web view's.
			let process = try #require(web.value(forKey: "_webProcessIdentifier") as? pid_t)
			try #require(process > 1 && kill(process, SIGKILL) == 0)
			try await until("signed in again, the root asked for") {
				pi.redeemed.count == 2 && pi.pages.filter { $0.path == "/" }.count == 2
			}
			try await loaded(model, pi)
			try await ready(model)
			#expect(model.state.isShown)
		}
	}

	@Test func aWindowThatHostsThePageAnewCountsNothingFreeUntilThePageAnswers() async throws {
		// An answer from the window before was for its pointer, maybe at another size (opus, review round 4).
		let pi = try TestPi()
		defer { pi.close() }
		try await running(pi) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let number = try #require(documentNumber(model))
			let ask = try #require(model.drag?.pointer.asked)
			try await post(model, "{ kind: 'pointer', version: 1, sequence: \(number), ask: \(ask), control: null }")
			#expect(model.drag?.pointer.answer == PointerAnswer(ask: ask, control: nil))
			let replacement = testWindow()
			model.attach(to: replacement)
			defer { NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: replacement) }
			#expect(model.drag?.pointer.answer == nil)
		}
	}

	@Test func aLinkToAnotherSiteOpensOutsideAScriptGoingThereOpensNothingAndTheWindowStays() async throws {
		// A script's navigation: ERNDL-1085's review (opus), as the Windows app.
		let pi = try TestPi()
		defer { pi.close() }
		let other = try TestPi()
		defer { other.close() }
		var opened: [URL] = []
		try await running(pi, open: { opened.append($0) }) { model, _ in
			try await loaded(model, pi)
			try await ready(model)
			let target = "\(other.origin.absoluteString)/w/x"
			_ = try await model.page.callJavaScript("location.href = '\(target)/script'")
			_ = try await model.page.callJavaScript("""
				const link = Object.assign(document.createElement('a'), { href: '\(target)' });
				document.body.append(link);
				link.click();
				""")
			try await until("the link opened outside") { !opened.isEmpty }
			#expect(opened.map(\.absoluteString) == [target], "the link's, not the script's")
			#expect(other.pages.isEmpty, "the other site got no request")
			#expect(model.state == .shown(.init(document: try #require(documentNumber(model)))), "the window stays")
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
			let before = try #require(documentNumber(model))
			do {
				for try await _ in model.page.load(pi.origin.appending(path: "garbled")) {}
				Issue.record("the garbled load finished")
			} catch {
				#expect((error as NSError).code == NSURLErrorCannotParseResponse)
			}
			#expect(try #require(documentNumber(model)) > before, "it committed")
			try await ready(model)
			#expect(model.state.isShown)
			#expect(pi.redeemed.count == 1)
		}
	}

	@Test func aClosedWindowsMeasurementLoadsNoRootOfTheNextRun() async throws {
		// The next run waits for its own window's measurement (astra, review round 3).
		let pi = try TestPi()
		defer { pi.close() }
		try await holding(pi) { held in
			let model = held.model
			let first = testWindow()
			held.attach(first)
			let run = held.run()
			try await loaded(model, pi)
			try await ready(model)
			run.cancel()
			await run.value
			NotificationCenter.default.post(name: NSWindow.willCloseNotification, object: first)
			held.run()
			try await until("the next run signed in") { pi.redeemed.count == 2 }
			try await until("it waits for a window") { model.state == .measuring(root: pi.origin) }
			#expect(pi.pages.map(\.path) == ["/"])
			held.attach(testWindow())
			try await until("the root loaded") { pi.pages.count == 2 && !model.page.isLoading }
		}
	}
}
