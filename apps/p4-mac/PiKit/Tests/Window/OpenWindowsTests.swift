// The app's open windows (OpenWindows.swift), by their values: a window shown is held once, by its window, latest last,
// its Pi updated by a switch; a closed one is gone; the window showing a Pi is the one that showed it latest, none for
// a Pi no open window shows; a Pi opens in a new window, or with `existingOrNew` in the one showing it, else a new one.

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
}
