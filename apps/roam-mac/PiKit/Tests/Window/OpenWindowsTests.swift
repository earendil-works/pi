// The app's open windows (OpenWindows.swift), by their values: a window shown is held once, by its window, latest last,
// its Pi updated by a switch; a closed one is gone; the window showing a Pi is the one that showed it latest, none for
// a Pi no open window shows; a Pi opens in a new window, or with `existingOrNew` in the one showing it, else a new one;
// a link's page waits for its window, which takes it once, the latest ask replacing one not taken, only while it shows
// that Pi (also as the local identity a Radius identity resolves to, either way), dropping one for another Pi, and goes
// with a window that closed before taking it.

import Foundation
import Testing

@testable import PiKit

@Suite @MainActor struct OpenWindowsTests {
	@Test func aWindowShownIsHeldOnceByItsWindowLatestLastItsPiUpdatedByASwitch() {
		let windows = OpenWindows()
		var first = PiWindow.Value(pi: .defaultPi)
		let second = PiWindow.Value(pi: .local(name: "dev"))
		windows.show(first)
		windows.show(second)
		first.pi = .local(name: "test")
		windows.show(first)
		#expect(windows.values == [second, first])
	}

	@Test func aClosedWindowIsGone() {
		let windows = OpenWindows()
		let value = PiWindow.Value(pi: .defaultPi)
		windows.show(value)
		windows.close(value)
		#expect(windows.values.isEmpty)
	}

	@Test func aLinksPageGoesWithAWindowThatClosedBeforeTakingIt() {
		let windows = OpenWindows()
		let value = PiWindow.Value(pi: .defaultPi)
		windows.show(value)
		windows.link(of: value.window).ask(LinkedPage(pi: .defaultPi, route: "/w/a"))
		windows.close(value)
		#expect(windows.links.isEmpty)
	}

	@Test func theWindowShowingAPiIsTheOneThatShowedItLatestNoneForAPiNoWindowShows() {
		let windows = OpenWindows()
		let (back, front) = (PiWindow.Value(pi: .local(name: "dev")), PiWindow.Value(pi: .local(name: "dev")))
		windows.show(back)
		windows.show(front)
		windows.show(PiWindow.Value(pi: .defaultPi))
		#expect(windows.showing(.local(name: "dev")) == front)
		#expect(windows.showing(.local(name: "test")) == nil)
	}

	@Test func aPiOpensInANewWindowOrInTheOneShowingItElseANewOne() {
		let windows = OpenWindows()
		let dev = PiWindow.Value(pi: .local(name: "dev"))
		windows.show(dev)
		let new = windows.window(for: .local(name: "dev"), .newWindow)
		#expect(new.pi == .local(name: "dev") && new.window != dev.window)
		#expect(windows.window(for: .local(name: "dev"), .existingOrNew) == dev)
		let other = windows.window(for: .defaultPi, .existingOrNew)
		#expect(other.pi == .defaultPi && other.window != dev.window)
	}

	@Test func aLinksPageWaitsForItsWindowWhichTakesItOnceTheLatestAskReplacingOneNotTaken() {
		let windows = OpenWindows()
		let (one, two) = (windows.link(of: UUID()), windows.link(of: UUID()))
		let (b, c) = (LinkedPage(pi: .defaultPi, route: "/w/b"), LinkedPage(pi: .defaultPi, route: "/w/c"))
		one.ask(LinkedPage(pi: .defaultPi, route: "/w/a"))
		one.ask(b)
		two.ask(c)
		#expect(one.take(showing: .defaultPi, in: nil) == b)
		#expect(one.take(showing: .defaultPi, in: nil) == nil)
		#expect(two.take(showing: .defaultPi, in: nil) == c)
	}

	@Test func aLinksPageForAnotherPiIsDroppedByAWindowThatSwitchedBeforeTakingIt() {
		let link = OpenWindows().link(of: UUID())
		link.ask(LinkedPage(pi: .local(name: "one"), route: "/w/a"))
		#expect(link.take(showing: .local(name: "two"), in: nil) == nil)
		#expect(link.waiting == nil, "dropped")
	}

	@Test func aLinksPageIsTakenByAWindowOnTheSamePiUnderItsRadiusOrItsLocalIdentity() {
		let server = "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"
		let radius = Pi.ID.radius(gateway: "https://radius.pi.dev", organization: "org", server: server)
		var two = Pi.standIn("two")
		two.radiusServer = server
		let own = Pi(id: radius, name: "two", state: .stopped, routes: [radius.presumedRoute()])
		let directory = PiDirectory(sources: [StandInSource(.loaded([two])), StandInSource(.loaded([own]))])
		let link = OpenWindows().link(of: UUID())
		let (forRadius, forLocal) = (LinkedPage(pi: radius, route: "/w/a"), LinkedPage(pi: two.id, route: "/w/b"))
		link.ask(forRadius)
		#expect(link.take(showing: two.id, in: directory) == forRadius)
		link.ask(forLocal)
		#expect(link.take(showing: radius, in: directory) == forLocal)
	}
}
