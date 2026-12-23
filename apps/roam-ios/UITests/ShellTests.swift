import Foundation
import Testing
import XCUIAutomation

extension AppTests {
	@MainActor
	struct Shell {
		/// iOS's own navigation bar has these distances.
		@Test func `The bar and the page's own items are one row, with room below`() throws {
			let roam = try RoamApp.launch()
			let control = roam.app.webViews.buttons["Control"].firstMatch
			#expect(roam.back.frame.minX >= (RoamApp.isPad ? 10 : 16))
			#expect(abs(roam.back.frame.midY - control.frame.midY) <= 1, "one row")
			#expect(control.frame.minX >= roam.switcher.frame.maxX)
			#expect(roam.app.webViews.buttons["Alert"].firstMatch.frame.minY >= roam.back.frame.maxY + 10)
		}

		@Test func `The bar stays small and clear of the notch in landscape`() throws {
			let roam = try RoamApp.launch()
			try roam.turn(.landscapeLeft)
			#expect(roam.switcher.wait(for: \.isHittable, toEqual: true, timeout: 5))
			if !RoamApp.isPad { #expect(roam.back.frame.maxY <= 52) }
		}

		@Test func `The menu of the Pi reloads the page and leads home`() throws {
			let roam = try RoamApp.launch()
			try roam.push()
			roam.switcher.tap()
			try #require(roam.app.buttons["Reload"].waitForExistence(timeout: 5))
			roam.app.buttons["Reload"].tap()
			try roam.waitForLine("load: 2")
			try roam.waitForPage()
			try roam.waitForPushedRoute()
			if RoamApp.isPad {
				roam.app.buttons["home"].tap()
			} else {
				roam.switcher.tap()
				roam.app.buttons["Home"].tap()
			}
			try roam.waitForLine("route: /")
		}

		@Test func `Every Pi opened stays in the menu`() throws {
			_ = try RoamApp.launch(on: StandInPi.second)
			let roam = try RoamApp.launch()
			roam.switcher.tap()
			let others = roam.app.buttons.matching(
				NSPredicate(format: "label BEGINSWITH 'Pi on this device' AND value != '1'"))
			#expect(others.firstMatch.waitForExistence(timeout: 5))
		}

		@Test func `The keyboard and its row keep the bar and the composer on screen`() throws {
			let roam = try RoamApp.launch()
			try roam.startWriting()
			#expect(roam.composer.frame.maxY <= roam.key("Esc").frame.minY)
			#expect(roam.switcher.isHittable)
			try roam.waitForLine("size: env 0px scroll 0")
			roam.key("Esc").tap()
			try roam.waitForLine("order: esc")
			#expect(roam.app.keyboards.firstMatch.exists, "a tap keeps the keyboard")
		}

		/// The page takes longer for a key than the key takes to repeat.
		///
		/// WebKit must still deliver the letter after every repeat.
		@Test func `A letter typed after a held key stays after it`() throws {
			let roam = try RoamApp.launch()
			try roam.startWriting()
			roam.key("Slow").press(forDuration: 2)
			roam.tapKeys("b")
			roam.key("Esc").tap()
			let order = roam.text(containing: " esc;")
			try #require(order.waitForExistence(timeout: 30))
			#expect(order.label.contains(/order: slow (slow )+b esc;/), "\(order.label)")
		}

		@Test func `Turning keeps what is written, the focus, and the bar and the composer on screen`() throws {
			let roam = try RoamApp.launch()
			try roam.startWriting()
			roam.composer.typeText("Turned ")
			try roam.turn(.landscapeLeft)
			// A tap would give the field the focus again and hide its loss.
			roam.app.typeText("over ")
			try #require(roam.composer.wait(for: \.textValue, toEqual: "Turned over", timeout: 5))
			try #require(roam.key("Esc").waitForExistence(timeout: 5))
			#expect(roam.switcher.isHittable)
			#expect(roam.composer.frame.minY >= roam.back.frame.maxY, "below the bar")
			#expect(roam.composer.frame.maxY <= roam.key("Esc").frame.minY, "above the row of keys")
			try roam.turn(.portrait)
			roam.app.typeText("and back")
			#expect(roam.composer.wait(for: \.textValue, toEqual: "Turned over and back", timeout: 5))
		}
	}
}
