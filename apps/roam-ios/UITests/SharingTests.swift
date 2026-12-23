import Foundation
import Testing
import XCUIAutomation

extension AppTests {
	@MainActor
	struct Sharing {
		@Test func `What is shared goes to the Pi on screen`() throws {
			let roam = try RoamApp.launch()
			roam.press("Share")
			let open = try roam.app.shareWithPi()
			try roam.app.finishShare(open)
			try roam.waitForLine("shared: https://pi.example/at/w/1")
		}

		@Test func `A shared text goes to the other Pi when that is chosen`() throws {
			_ = try RoamApp.launch(on: StandInPi.second)
			let roam = try RoamApp.launch()
			roam.press("Share text")
			let open = try roam.app.shareWithPi()
			// The row of the sheet's form. On an iPad the bar behind it names the Pi too.
			let picker = roam.app.collectionViews.buttons.matching(
				NSPredicate(format: "label CONTAINS 'Pi on this device'")
			).firstMatch
			try #require(picker.waitForExistence(timeout: 10))
			picker.tap()
			let choices = roam.app.buttons.matching(NSPredicate(format: "label == 'Pi on this device'"))
			try #require(choices.firstMatch.waitForExistence(timeout: 5))
			choices.allElementsBoundByIndex.first { !$0.isSelected && $0.isHittable }?.tap()
			try roam.app.finishShare(open)
			try #require(roam.shows(StandInPi.second.get()), "the Pi chosen")
			try roam.waitForLine("shared: Shared words")
		}

		@Test func `A picture shared from Photos reaches the composer`() throws {
			let roam = try RoamApp.launch()
			let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
			photos.launch()
			// An app left running breaks the next test's waits (EndsTheApp).
			defer { photos.terminate() }
			for title in ["Continue", "Not Now"] {
				let button = photos.buttons[title].firstMatch
				if button.waitForExistence(timeout: 3) { button.tap() }
			}
			let picture = photos.images.matching(NSPredicate(format: "label CONTAINS 'Photo'")).firstMatch
			try #require(picture.waitForExistence(timeout: 20), "a simulator has pictures of its own")
			let share = photos.buttons["Share"].firstMatch
			photos.buttons["Select"].firstMatch.tap()
			for _ in 0..<3 where !share.exists || !share.isEnabled {
				// Photos ignores a press of the picture's element, but takes one in its middle.
				picture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
				_ = share.waitForExistence(timeout: 5)
			}
			share.tap()
			let open = try photos.shareWithPi()
			open.tap()
			try #require(roam.app.wait(for: .runningForeground, timeout: 20), "the share opens the app")
			let shared = roam.text(containing: "shared: ")
			try #require(shared.waitForExistence(timeout: 30))
			#expect(shared.label.contains(/shared: .*\.(jpe?g|heic|png);/.ignoresCase()), "\(shared.label)")
		}
	}
}
