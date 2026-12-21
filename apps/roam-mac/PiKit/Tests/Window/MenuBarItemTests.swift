// The menu bar item's menu (MenuBarItem.swift), built as AppKit asks for it as the menu opens, from a directory of
// stand-in sources and the Radius account of a stand-in default Pi (TestPi.swift): each source of Pis a section, its
// title the header, its Pis rows (items with SwiftUI views, their titles the Pis' names for VoiceOver, a Pi the app
// cannot show and a Radius Pi offline disabled, highlighted and opened by no one), a separator only between sections;
// the Radius account's section offers Sign In to Radius… alone while signed out (the default Pi's sign-in, in the
// browser), and while signed in says the organization, lists the account's Pis, then those shared with it under "Shared
// with you" (offline ones disabled too), and offers Sign Out; then Quit Pi Roam, ⌘Q. A row is the same item each time
// the menu is built; a change while the menu is open builds it again. Return on a row opens its Pi where the window
// showing it is, else a new one, and starts it if it does not run; AppKit's highlight of a row reaches the row; a row
// and its switch say the Pi's listed name (a Radius Pi's, a Pi of This Mac's given at Radius), never its id's. The menu
// bar item is a status item: these suites put it in the menu bar.

import AppKit
import Foundation
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct MenuBarItemTests {
		/// A source titled `title` listing `listing`.
		private static func source(_ title: String, _ listing: PiListing) -> StandInSource {
			let source = StandInSource(listing)
			source.title = title
			return source
		}

		/// The menu's items as their titles, a separator as an em dash.
		private static func titles(_ menu: NSMenu) -> [String] {
			menu.items.map { $0.isSeparatorItem ? "—" : $0.title }
		}

		/// A Pi of the Radius account named `name` in `state`, which the app can show (`showable`) or not, and another
		/// person shares with the account (`shared`) or not.
		private static func radiusPi(
			_ name: String, _ state: Pi.State = .running, showable: Bool = true, shared: Bool = false
		) -> Pi {
			let id = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: name)
			return Pi(
				id: id, name: name, state: state, routes: [id.presumedRoute()], showable: showable, shared: shared)
		}

		/// What the item opened, in order: each Pi with its placement.
		private final class Opened {
			var pis: [(Pi.ID, OpenPiAction.Placement)] = []
			/// The sign-ins it started.
			var signIns: [RadiusSignIn] = []
		}

		/// The item of the Pis `thisMac` and the account `account`, the default Pi `pi` (its Radius sign-in), its
		/// starts from `fixture`, the background's choices in `defaults`, recording what it opens in `opened`.
		private func item(
			thisMac: StandInSource, account: StandInSource, pi: TestPi, fixture: StandInRuntime, opened: Opened,
			defaults: TestDefaults
		) -> MenuBarItem {
			let localPis = fixture.localPis()
			let radius = RadiusAccountSignIn(
				channel: CommandChannel(dataDirectory: pi.dataDirectory), confirmSignOut: { $0(false) })
			let background = Background(actions: StandInBackground().actions, defaults: defaults.defaults)
			let models = MenuBarItem.Models(
				directory: PiDirectory(sources: [thisMac, account], localPis: localPis), localPis: localPis,
				background: background, radius: radius, account: account, updater: nil)
			return MenuBarItem(
				models: models, open: { opened.pis.append(($0, $1)) }, signIn: { opened.signIns.append($0) })
		}

		@Test func signedOutTheRadiusSectionOffersSignInAloneThenQuit() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			pi.actAsRadiusPi()
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let thisMac = Self.source("This Mac", .loaded([.standIn("default"), .standIn("dev", .stopped)]))
			let channel = CommandChannel(dataDirectory: pi.dataDirectory)
			let account = Self.source("Radius", .signedOut(signIn: RadiusSignIn(channel: channel)))
			let opened = Opened()
			let item = item(
				thisMac: thisMac, account: account, pi: pi, fixture: fixture, opened: opened, defaults: defaults)
			let menu = item.menu
			// A menu opening reads the account (RadiusAccountSignIn.swift).
			postNotification(NSMenu.didBeginTrackingNotification, object: menu).end()
			try await until("the sign-in enabled") {
				item.menuNeedsUpdate(menu)
				return menu.items.first { $0.title == "Sign In to Radius…" }?.isEnabled == true
			}
			#expect(
				Self.titles(menu) == [
					"This Mac", "default", "dev", "—", "Radius", "Sign In to Radius…", "—", "Quit \(AppName.display)",
				])
			#expect(menu.items[0].isSectionHeader)
			#expect(menu.items[1].view != nil && menu.items[2].view != nil, "the Pis are rows")
			let quit = try #require(menu.items.last)
			#expect(quit.keyEquivalent == "q" && quit.keyEquivalentModifierMask == .command)
			menu.performActionForItem(at: try #require(menu.items.firstIndex { $0.title == "Sign In to Radius…" }))
			#expect(opened.signIns == [RadiusSignIn(channel: channel)], "the default Pi's, in the browser")
		}

		@Test func signedInTheRadiusSectionSaysTheOrganizationListsTheAccountsPisThoseSharedWithItAndOffersSignOut()
			async throws
		{
			let pi = try TestPi()
			defer { pi.close() }
			pi.actAsRadiusPi()
			pi.approveRadiusSignIn(organization: "Earendil")
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let thisMac = Self.source("This Mac", .loaded([.standIn("default")]))
			let account = Self.source(
				"Radius",
				.loaded([
					Self.radiusPi("saratoga · Beta", shared: true), Self.radiusPi("studio"),
					Self.radiusPi("away", .stopped), Self.radiusPi("old", showable: false),
					Self.radiusPi("far · Beta", .stopped, shared: true),
				]))
			let opened = Opened()
			let item = item(
				thisMac: thisMac, account: account, pi: pi, fixture: fixture, opened: opened, defaults: defaults)
			let menu = item.menu
			// A menu opening reads the account (RadiusAccountSignIn.swift).
			postNotification(NSMenu.didBeginTrackingNotification, object: menu).end()
			try await until("signed in") {
				item.menuNeedsUpdate(menu)
				return menu.items.contains { $0.title == "Signed in to Radius · Earendil" }
			}
			#expect(
				Self.titles(menu) == [
					"This Mac", "default", "—", "Radius", "Signed in to Radius · Earendil", "studio", "away", "old",
					"Shared with you", "saratoga · Beta", "far · Beta", "Sign Out of Radius", "—",
					"Quit \(AppName.display)",
				])
			#expect(menu.items.first { $0.title == "Shared with you" }?.isSectionHeader == true)
			#expect(menu.items.first { $0.title == "saratoga · Beta" }?.isEnabled == true)
			#expect(menu.items.first { $0.title == "far · Beta" }?.isEnabled == false, "offline, as an own one")
			#expect(menu.items.first { $0.title == "Signed in to Radius · Earendil" }?.isEnabled == false)
			#expect(menu.items.first { $0.title == "studio" }?.isEnabled == true)
			#expect(menu.items.first { $0.title == "old" }?.isEnabled == false, "the app cannot show it")
			// Offline: it opens nowhere, highlighted by no one.
			let away = try #require(menu.items.firstIndex { $0.title == "away" })
			#expect(!menu.items[away].isEnabled)
			item.menu(menu, willHighlight: menu.items[away])
			#expect(item.highlight.pi == nil)
			menu.performActionForItem(at: away)
			#expect(opened.pis.isEmpty)
		}

		@Test func aRowIsTheSameItemEachTimeAndAChangeWhileOpenBuildsTheMenuAgain() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let thisMac = Self.source("This Mac", .loaded([.standIn("default"), .standIn("dev")]))
			let item = item(
				thisMac: thisMac, account: Self.source("Radius", .notEnabled), pi: pi, fixture: fixture,
				opened: Opened(), defaults: defaults)
			let menu = item.menu
			item.menuNeedsUpdate(menu)
			let dev = try #require(menu.items.first { $0.title == "dev" })
			item.menuWillOpen(menu)
			thisMac.listing = .loaded([.standIn("default"), .standIn("dev"), .standIn("new")])
			try await until("built again") { menu.items.contains { $0.title == "new" } }
			#expect(menu.items.first { $0.title == "dev" } === dev, "the same row")
			item.menuDidClose(menu)
		}

		@Test func returnOnARowOpensItsPiAndStartsItIfItDoesNotRunAndItsHighlightReachesTheRow() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let opened = Opened()
			let thisMac = Self.source("This Mac", .loaded([.standIn("default"), .standIn("dev", .stopped)]))
			let item = item(
				thisMac: thisMac, account: Self.source("Radius", .notEnabled), pi: pi, fixture: fixture,
				opened: opened, defaults: defaults)
			let menu = item.menu
			item.menuNeedsUpdate(menu)
			let index = try #require(menu.items.firstIndex { $0.title == "dev" })
			item.menu(menu, willHighlight: menu.items[index])
			#expect(item.highlight.pi == .local(name: "dev"))
			menu.performActionForItem(at: index)
			#expect(opened.pis.map(\.0) == [.local(name: "dev")])
			#expect(opened.pis.map(\.1) == [.existingOrNew])
			#expect(fixture.defaults.dictionary(forKey: LocalPis.switchedOnKey)?["dev"] as? Bool == true, "switched on")
			item.menu(menu, willHighlight: nil)
			#expect(item.highlight.pi == nil)
		}

		@Test func aClickOnARowsSwitchSwitchesItsPiAndItsAreaOpensNothingAClickOnTheNameOpensThePi() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let opened = Opened()
			let thisMac = Self.source("This Mac", .loaded([.standIn("default"), .standIn("dev", .stopped)]))
			let item = item(
				thisMac: thisMac, account: Self.source("Radius", .notEnabled), pi: pi, fixture: fixture,
				opened: opened, defaults: defaults)
			item.menuNeedsUpdate(item.menu)
			let row = try #require(item.menu.items.first { $0.title == "dev" }?.view)
			// The clicks are the window's events.
			let window = Self.shown(row)
			defer { window.close() }
			// The switch at the trailing side, its centre where it is drawn: 16 pt from the edge, 38 pt wide.
			try Self.click(at: CGPoint(x: row.frame.width - 16 - 19, y: row.frame.height / 2), in: window)
			try await until("switched on") {
				fixture.defaults.dictionary(forKey: LocalPis.switchedOnKey)?["dev"] as? Bool == true
			}
			#expect(opened.pis.isEmpty, "the switch opens nothing")
			// Beside the switch, between it and the row's edge: the switch's area, which opens nothing either.
			try Self.click(at: CGPoint(x: row.frame.width - 10, y: row.frame.height / 2), in: window)
			#expect(opened.pis.isEmpty, "the switch's area opens nothing")
			try Self.click(at: CGPoint(x: 30, y: row.frame.height / 2), in: window)
			try await until("opened") { !opened.pis.isEmpty }
			#expect(opened.pis.map(\.0) == [.local(name: "dev")])
		}

		@Test func aRowSaysItsPisListedNameARadiusPisAndAPiOfThisMacsGivenAtRadius() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			pi.actAsRadiusPi()
			pi.approveRadiusSignIn(organization: "Earendil")
			let fixture = try StandInRuntime()
			defer { fixture.done() }
			let defaults = TestDefaults()
			defer { defaults.done() }
			let server = "01a27dfb-bc79-7167-abde-65baaf6a6e4f"
			// `dev`, named by the name its owner gave it at Radius (ThisMacSource.swift), registered as `server`.
			var studio = Pi(id: .local(name: "dev"), name: "Studio", state: .running, routes: Pi.standIn("dev").routes)
			studio.radiusServer = server
			let radius = { (server: String, name: String) in
				let id = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
				return Pi(id: id, name: name, state: .running, routes: [id.presumedRoute()])
			}
			let item = item(
				thisMac: Self.source("This Mac", .loaded([.standIn("default"), studio])),
				account: Self.source(
					"Radius",
					.loaded([
						radius(server, "ck-mba.local"),
						radius("61b8414f-a900-4521-8c44-6d68aac007c8", "Christian’s MacBook Air"),
					])), pi: pi, fixture: fixture, opened: Opened(), defaults: defaults)
			let menu = item.menu
			// A menu opening reads the account (RadiusAccountSignIn.swift): signed in, it lists the account's Pis.
			postNotification(NSMenu.didBeginTrackingNotification, object: menu).end()
			try await until("signed in") {
				item.menuNeedsUpdate(menu)
				return menu.items.contains { $0.title == "Signed in to Radius · Earendil" }
			}
			let rows = [("Studio", ["Studio", "Studio"]), ("Christian’s MacBook Air", ["Christian’s MacBook Air"])]
			for (title, said) in rows {
				let row = try #require(menu.items.first { $0.title == title }?.view, "\(title)")
				let window = Self.shown(row)
				defer { window.close() }
				try await withAccessibilityTree {
					try await until("\(title)'s row read") { row.accessibilityLabels.count == said.count }
					#expect(row.accessibilityLabels == said, "the row (and its switch) say the listed name")
				}
			}
		}

		/// `row` in a window of its own, as AppKit puts it in the menu's, laid out; the caller closes the window.
		private static func shown(_ row: NSView) -> NSWindow {
			let window = NSWindow(contentRect: row.frame, styleMask: .borderless, backing: .buffered, defer: false)
			window.isReleasedWhenClosed = false
			window.contentView = row
			window.orderFrontRegardless()
			row.layoutSubtreeIfNeeded()
			return window
		}

		/// Clicks at `point` of `window`: the press and the release, each sent to the window.
		private static func click(at point: CGPoint, in window: NSWindow) throws {
			// Sent, not posted: a release posted to the app's queue ended the tests' process (measured).
			func event(_ type: NSEvent.EventType) throws -> NSEvent {
				try #require(
					NSEvent.mouseEvent(
						with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
						windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
			}
			window.sendEvent(try event(.leftMouseDown))
			window.sendEvent(try event(.leftMouseUp))
		}
	}
}
