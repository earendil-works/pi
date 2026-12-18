// A window of the app (PiWindow.swift). Its value comes back as it was stored (restoration), and two windows of one Pi
// stay apart. In a real window on two stand-in Pis (TestPi.swift) listed by a stand-in source: the window's title is
// its Pi's name; switching makes a new page on the other Pi, its own data store and command channel, and frees the one
// before with its page, also when it was still connecting or loading, once its requests end; switching back loads the
// route the window last showed of that Pi, also after the page left the Pi's documents; the app's open windows hold the
// window's value while it is open, its new Pi once it switched, and none once it closed; a window on the Radius
// identity of a Pi This Mac lists, which the account lists as its own, takes the local identity and reaches it through
// its socket, a switch to a Pi whose local identity the directory finds at once carrying no route of the Pi before but
// the one the window remembers of the local identity; a link's route asked of a window before it opens is the first its
// page loads, also once the window took its Pi's local identity late, one asked of a window whose page is shown makes
// its page anew, the route the first the new page loads (its fragment kept), the page before freed, switching back to
// that Pi later loading the route the window last showed, not the link's, and one for a Pi the window switched away
// from before taking it is dropped, loaded by neither Pi.

import AppKit
import Foundation
import Observation
import SwiftUI
import Testing
import WebKit

@testable import PiKit

@Suite struct PiWindowValueTests {
	@Test func aValueComesBackAsItWasStored() throws {
		let value = PiWindow.Value(pi: .local(name: "dev"))
		let stored = try JSONEncoder().encode(value)
		#expect(try JSONDecoder().decode(PiWindow.Value.self, from: stored) == value)
	}

	@Test func twoWindowsOfOnePiStayApart() {
		#expect(PiWindow.Value(pi: .defaultPi) != PiWindow.Value(pi: .defaultPi))
	}
}

extension OnScreen {
	/// Real windows showing stand-in Pis.
	@Suite @MainActor struct PiWindowTests {
		/// The scene value SwiftUI would keep, which the test changes as a pick does.
		@MainActor @Observable final class Scene {
			var value: PiWindow.Value

			init(_ value: PiWindow.Value) {
				self.value = value
			}
		}

		/// The window bound to `scene`.
		struct Host: View {
			let scene: Scene

			var body: some View {
				PiWindow(value: Binding(get: { scene.value }, set: { scene.value = $0 }))
			}
		}

		/// This Mac's Pi `name` in the data directory of `pi`, running.
		private func listed(_ name: String, _ pi: TestPi) -> Pi {
			Pi(
				id: .local(name: name), name: name, state: .running, routes: [.socket(dataDirectory: pi.dataDirectory)])
		}

		/// The Radius server id the Pi `two` registered as.
		private static let twosServer = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"

		/// The Radius identity of the Pi `two`, as the account lists it among its own.
		private static let twosRadius = Pi.ID.radius(
			gateway: "https://radius.pi.dev", organization: "org", server: twosServer)

		/// The Pi `two` as the account lists it among its own.
		private static let twosOwn = Pi(
			id: twosRadius, name: "two", state: .stopped, routes: [twosRadius.presumedRoute()])

		/// A window on `pi`, by default `one` (the Pi `one` of a directory that also lists `two`, which registered with
		/// Radius as `twosServer`, and `account`, by default an account that lists it as its own), asked by a link to
		/// show `linked` if given, until `body` returns.
		///
		/// `body` gets the window, the scene's value and the app's open windows. Then the window closes, its page goes
		/// and both data stores are removed.
		private func showing(
			_ one: TestPi, _ two: TestPi, on pi: Pi.ID = .local(name: "one"), linked: String? = nil,
			account: StandInSource? = nil, _ body: (NSWindow, Scene, OpenWindows) async throws -> Void
		) async throws {
			_ = NSApplication.shared
			var listedTwo = listed("two", two)
			listedTwo.radiusServer = Self.twosServer
			let account = account ?? StandInSource(.loaded([Self.twosOwn]))
			let directory = PiDirectory(sources: [StandInSource(.loaded([listed("one", one), listedTwo])), account])
			let windows = OpenWindows()
			let scene = Scene(PiWindow.Value(pi: pi))
			if let linked { windows.link(of: scene.value.window).ask(LinkedPage(pi: pi, route: linked)) }
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 800, height: 500),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			window.isReleasedWhenClosed = false
			weak var page: WKWebView?
			// Held by the window alone: its view graph, with the page's model, goes with it.
			do {
				let host = NSHostingController(
					rootView: Host(scene: scene).environment(directory).environment(windows))
				host.sceneBridgingOptions = [.toolbars, .title]
				window.contentViewController = host
			}
			window.orderBack(nil)
			var failure: (any Error)?
			do { try await body(window, scene, windows) } catch { failure = error }
			page = window.contentView?.anyWebView
			window.close()
			window.contentViewController = nil
			try await until("the window's page gone") { page == nil }
			for pi in [one, two] { try await pi.removeStore() }
			if let failure { throw failure }
		}

		/// The web view of the window's page, once it shows the committed root document of `pi`, loaded.
		private func page(of pi: TestPi, in window: NSWindow) async throws -> WKWebView {
			try await until("the Pi's root committed and loaded") {
				guard let page = window.contentView?.anyWebView else { return false }
				return page.url?.port == pi.port && page.url?.path == "/" && !page.isLoading && pi.pages.contains("/")
			}
			return try #require(window.contentView?.anyWebView)
		}

		@Test func switchingMakesAPageOnTheOtherPiAndFreesTheOneBefore() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two) { window, scene, _ in
				weak var before = try await page(of: one, in: window)
				#expect(window.title == "one")
				scene.value.pi = .local(name: "two")
				let after = try await page(of: two, in: window)
				#expect(window.title == "two")
				#expect(
					after.configuration.websiteDataStore.identifier
						== piDataStoreID(for: piDataDirectory(two.dataDirectory)), "the other Pi's own store")
				#expect(!two.channel.requests.isEmpty, "its command channel")
				#expect(after !== before)
				try await until("the page before freed") { before == nil }
			}
		}

		@Test func switchingBackLoadsTheRouteTheWindowLastShowedOfThatPi() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two) { window, scene, _ in
				let page = try await page(of: one, in: window)
				_ = try await page.evaluateJavaScript("history.pushState(null, '', '/w/one?tab=2'); true;")
				try await until("the page's address moved") { page.url?.path == "/w/one" }
				// The page leaves the Pi's documents before the switch (it must not come back at its root).
				_ = try await page.evaluateJavaScript("location.href = 'about:blank'; true;")
				// By the history's entry: `url` names a load's destination before it committed.
				try await until("the page left the Pi") {
					page.backForwardList.currentItem?.url.absoluteString == "about:blank"
				}
				scene.value.pi = .local(name: "two")
				let other = try await self.page(of: two, in: window)
				#expect(two.pages.last == "/", "the other Pi had none: its root")
				_ = try await other.evaluateJavaScript("history.pushState(null, '', '/w/two'); true;")
				try await until("the other page's address moved") { other.url?.path == "/w/two" }
				// By the new page's history entry: a load from the store's cache may ask the Pi nothing.
				@MainActor func shows(_ pi: TestPi, _ route: String) -> Bool {
					guard let url = window.contentView?.anyWebView?.backForwardList.currentItem?.url else {
						return false
					}
					return url.port == pi.port && PageRoute.route(of: url) == route
				}
				scene.value.pi = .local(name: "one")
				try await until("the route it showed before it left loaded again") { shows(one, "/w/one?tab=2") }
				scene.value.pi = .local(name: "two")
				try await until("the route it shows loaded again") { shows(two, "/w/two") }
			}
		}

		@Test func switchingWhileConnectingFreesThePageOnceItsQuestionEnds() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			one.silenceNextChannelRequest()
			try await showing(one, two) { window, scene, _ in
				try await until("asking the Pi") { one.channel.requests.count == 1 }
				weak var before = window.contentView?.anyWebView
				scene.value.pi = .local(name: "two")
				_ = try await page(of: two, in: window)
				// Its question ends within its 5 s, its page with it.
				try await until("the page before freed") { before == nil && window.contentView?.anyWebView != nil }
				#expect(one.pages.isEmpty, "nothing loaded of the Pi left")
			}
		}

		@Test func switchingWhileLoadingGivesTheLoadUp() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			// The sign-in's document comes, the route's is held.
			one.hold(true)
			defer { one.hold(false) }
			try await showing(one, two) { window, scene, _ in
				try await until("the route asked for") { one.pages.contains("/") }
				weak var before = window.contentView?.anyWebView
				scene.value.pi = .local(name: "two")
				_ = try await page(of: two, in: window)
				try await until("the page before freed") { before == nil }
			}
		}

		@Test func aWindowOnTheRadiusIdentityOfAPiThisMacListsTakesTheLocalOneAndReachesItsSocket() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two, on: Self.twosRadius) { window, scene, open in
				try await until("its value rewritten") { scene.value.pi == .local(name: "two") }
				_ = try await page(of: two, in: window)
				try await until("the open windows hold the local one") { open.values == [scene.value] }
			}
		}

		@Test func aSwitchToAPiWhoseLocalIdentityIsFoundAtOnceCarriesNoRouteOfThePiBefore() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			let account = StandInSource(.loading)
			try await showing(one, two, linked: "/w/one", account: account) { window, scene, _ in
				try await until("the link's page loaded") {
					guard let page = window.contentView?.anyWebView else { return false }
					return page.backForwardList.currentItem?.url.path == "/w/one" && !page.isLoading
				}
				// The switch and the directory finding the local identity, both before SwiftUI updates: the window's
				// model is still `one`'s as it takes the local identity.
				scene.value.pi = Self.twosRadius
				account.listing = .loaded([Self.twosOwn])
				try await until("its value rewritten") { scene.value.pi == .local(name: "two") }
				try await until("the other Pi asked") { two.pages.contains { $0 != TestPi.signedIn } }
				#expect(two.pages.first { $0 != TestPi.signedIn } == "/", "its root, not the Pi before's route")
			}
		}

		@Test func aSwitchToAPiWhoseLocalIdentityIsFoundAtOnceLoadsTheRouteTheWindowRemembersForTheLocalIdentity()
			async throws
		{
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			let account = StandInSource(.loading)
			try await showing(one, two, account: account) { window, scene, _ in
				_ = try await page(of: one, in: window)
				scene.value.pi = .local(name: "two")
				let other = try await page(of: two, in: window)
				_ = try await other.evaluateJavaScript("history.pushState(null, '', '/w/two'); true;")
				try await until("the page's address moved") { other.url?.path == "/w/two" }
				scene.value.pi = .local(name: "one")
				_ = try await page(of: one, in: window)
				scene.value.pi = Self.twosRadius
				account.listing = .loaded([Self.twosOwn])
				try await until("the route it showed of the local Pi loaded again") {
					guard let url = window.contentView?.anyWebView?.backForwardList.currentItem?.url else {
						return false
					}
					return url.port == two.port && url.path == "/w/two"
				}
			}
		}

		@Test func aWindowTakingItsPisLocalIdentityLateCarriesTheLinksRouteToItsNewPage() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			// The account lists `two` as its own only once the window took the link's route on its Radius identity.
			let account = StandInSource(.loading)
			try await showing(one, two, on: Self.twosRadius, linked: "/w/linked", account: account) {
				window, scene, open in
				try await until("the route taken") {
					open.link(of: scene.value.window).waiting == nil && window.contentView?.anyWebView != nil
				}
				#expect(scene.value.pi == Self.twosRadius)
				account.listing = .loaded([Self.twosOwn])
				try await until("its value rewritten") { scene.value.pi == .local(name: "two") }
				try await until("the route loaded on the local Pi") { two.pages.contains("/w/linked") }
				#expect(!two.pages.contains("/"), "never the root")
			}
		}

		@Test func aLinksRouteAskedBeforeTheWindowOpensIsTheFirstItsPageLoads() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two, linked: "/w/linked?tab=2") { _, scene, open in
				try await until("the route loaded") { one.pages.contains("/w/linked?tab=2") }
				#expect(one.pages.filter { $0 != TestPi.signedIn } == ["/w/linked?tab=2"], "never the root first")
				#expect(open.link(of: scene.value.window).waiting == nil, "taken")
			}
		}

		@Test func aLinksRouteAskedOfAWindowShowingThePageMakesItsPageAnewLoadingTheRouteFirst() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two) { window, scene, open in
				weak var before = try await page(of: one, in: window)
				let loaded = one.pages.count
				open.link(of: scene.value.window).ask(LinkedPage(pi: scene.value.pi, route: "/w/linked?x#top"))
				try await until("a new page at the route") {
					guard let page = window.contentView?.anyWebView, page !== before else { return false }
					return page.url?.path == "/w/linked" && !page.isLoading
				}
				// The page before tells its route as it goes; the new page loads the link's, handed to it.
				#expect(one.pages.dropFirst(loaded).filter { $0 != TestPi.signedIn } == ["/w/linked?x"])
				#expect(window.contentView?.anyWebView?.url?.fragment() == "top")
				try await until("the page before freed") { before == nil }
			}
		}

		@Test func switchingBackToAPiALinkMadeAPageOfLoadsTheRouteTheWindowLastShowedNotTheLinks() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two) { window, scene, open in
				_ = try await page(of: one, in: window)
				open.link(of: scene.value.window).ask(LinkedPage(pi: scene.value.pi, route: "/w/linked"))
				// Loaded: `url` names a load's destination before it committed.
				try await until("the link's page loaded") {
					guard let page = window.contentView?.anyWebView else { return false }
					return page.backForwardList.currentItem?.url.path == "/w/linked" && !page.isLoading
				}
				let linked = try #require(window.contentView?.anyWebView)
				_ = try await linked.evaluateJavaScript("history.pushState(null, '', '/w/moved'); true;")
				try await until("the page's address moved") { linked.url?.path == "/w/moved" }
				scene.value.pi = .local(name: "two")
				_ = try await page(of: two, in: window)
				scene.value.pi = .local(name: "one")
				try await until("the route it showed loaded again") {
					window.contentView?.anyWebView?.backForwardList.currentItem?.url.path == "/w/moved"
				}
				#expect(one.pages.filter { $0 == "/w/linked" }.count == 1, "the link's route loaded once")
			}
		}

		@Test func aLinksRouteIsDroppedByAWindowThatSwitchedToAnotherPiBeforeTakingIt() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			try await showing(one, two) { window, scene, open in
				_ = try await page(of: one, in: window)
				// The link asks the window showing `one`; the person switches it to `two` before it takes the route.
				open.link(of: scene.value.window).ask(LinkedPage(pi: scene.value.pi, route: "/w/linked"))
				scene.value.pi = .local(name: "two")
				_ = try await page(of: two, in: window)
				#expect(open.link(of: scene.value.window).waiting == nil, "dropped")
				#expect(!two.pages.contains("/w/linked") && !one.pages.contains("/w/linked"))
			}
		}

		@Test func theOpenWindowsHoldItsValueWhileOpenItsNewPiOnceSwitchedNoneOnceClosed() async throws {
			let one = try TestPi()
			defer { one.close() }
			let two = try TestPi()
			defer { two.close() }
			var windows: OpenWindows?
			var value: PiWindow.Value?
			try await showing(one, two) { _, scene, open in
				windows = open
				try await until("it appeared") { open.values == [scene.value] }
				scene.value.pi = .local(name: "two")
				try await until("its new Pi") { open.values == [scene.value] }
				#expect(open.showing(.local(name: "one")) == nil)
				value = scene.value
			}
			#expect(windows?.values.isEmpty == true, "closed: \(String(describing: value))")
		}
	}
}
