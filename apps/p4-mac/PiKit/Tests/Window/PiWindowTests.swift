// A window of the app (PiWindow.swift). Its value comes back as it was stored (restoration), a route it opened at not
// stored, and two windows of one Pi stay apart. In a real window on two stand-in Pis (TestPi.swift) listed by a
// stand-in source: the window's title is its Pi's name; switching makes a new page on the other Pi, its own data store
// and command channel, and frees the one before with its page, also when it was still connecting or loading, once its
// requests end; switching back loads the route the window last showed of that Pi, also after the page left the Pi's
// documents; the app's open windows hold the window's value while it is open, its new Pi once it switched, and none
// once it closed; a window on the Radius identity of a Pi This Mac lists takes the local identity and reaches it
// through its socket.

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

	@Test func aWindowOpenedAtAPlaceKeepsItsRouteOutOfTheStoredValue() throws {
		let value = PiWindow.Value(at: PiLocation(pi: .defaultPi, route: "/at/w/p/t/radius/settings"))
		#expect(value.route == "/at/w/p/t/radius/settings")
		let stored = try JSONEncoder().encode(value)
		let object = try JSONSerialization.jsonObject(with: stored) as? [String: Any]
		#expect(object.map { Set($0.keys) } == ["window", "pi"])
		let restored = try JSONDecoder().decode(PiWindow.Value.self, from: stored)
		#expect(restored.route == nil)
		#expect(restored.window == value.window && restored.pi == value.pi)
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

		/// A window on `pi`, by default `one` (the Pi `one` of a directory that also lists `two`, which registered with
		/// Radius as `twosServer`) until `body` returns.
		///
		/// `body` gets the window, the scene's value and the app's open windows. Then the window closes, its page goes
		/// and both data stores are removed.
		private func showing(
			_ one: TestPi, _ two: TestPi, on pi: Pi.ID = .local(name: "one"),
			_ body: (NSWindow, Scene, OpenWindows) async throws -> Void
		) async throws {
			_ = NSApplication.shared
			var listedTwo = listed("two", two)
			listedTwo.radiusServer = Self.twosServer
			let directory = PiDirectory(sources: [StandInSource(.loaded([listed("one", one), listedTwo]))])
			let windows = OpenWindows()
			let scene = Scene(PiWindow.Value(pi: pi))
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
			let restored = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: Self.twosServer)
			try await showing(one, two, on: restored) { window, scene, open in
				try await until("its value rewritten") { scene.value.pi == .local(name: "two") }
				_ = try await page(of: two, in: window)
				try await until("the open windows hold the local one") { open.values == [scene.value] }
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
