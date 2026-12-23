import Foundation
import Testing
import XCUIAutomation

extension AppTests {
	@MainActor
	struct Bridge {
		@Test func `The page is told the bar and the phone's capabilities`() throws {
			let roam = try RoamApp.launch()
			try roam.waitForLine("capabilities: signIn route haptic share keys compose")
			try roam.waitForLine("size: env 0px scroll 0")
		}

		@Test func `Dialogs answer the page`() throws {
			let roam = try RoamApp.launch()
			roam.press("Alert")
			try #require(roam.app.alerts["An alert of the page"].waitForExistence(timeout: 5))
			roam.app.alerts.buttons["OK"].tap()
			roam.press("Confirm")
			roam.app.alerts.buttons["OK"].tap()
			try roam.waitForLine("answer: true")
			roam.press("Prompt")
			roam.app.alerts.textFields.firstMatch.typeText(" Lovelace")
			roam.app.alerts.buttons["OK"].tap()
			try roam.waitForLine("answer: Ada Lovelace")
		}

		@Test func `The file picker is the system's`() throws {
			let roam = try RoamApp.launch()
			roam.app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Choose'")).firstMatch.tap()
			#expect(roam.app.buttons["Photo Library"].waitForExistence(timeout: 10))
			#expect(roam.app.buttons["Choose Files"].firstMatch.exists)
		}

		@Test func `A download opens in a preview and is listed`() throws {
			let roam = try RoamApp.launch()
			roam.app.webViews.links["Download"].tap()
			try #require(roam.app.navigationBars.firstMatch.waitForExistence(timeout: 10), "the preview")
			try #require(roam.app.buttons["Share"].firstMatch.waitForExistence(timeout: 5))
			try closePreview(roam)
			roam.press("Blob")
			try #require(roam.app.navigationBars.firstMatch.waitForExistence(timeout: 10), "a file made in the page")
			try closePreview(roam)
			roam.switcher.tap()
			roam.app.buttons["Downloads"].tap()
			let listed = roam.app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'notes'")).firstMatch
			#expect(listed.waitForExistence(timeout: 5))
		}

		@Test func `A file of the Pi opens in a preview, not in the page's place`() throws {
			let roam = try RoamApp.launch()
			roam.app.webViews.links["PDF"].tap()
			try #require(roam.app.navigationBars.firstMatch.waitForExistence(timeout: 10), "the preview")
			try closePreview(roam)
			try roam.waitForLine("route: /")
		}

		@Test func `Back and Forward follow moves inside the page`() throws {
			let roam = try RoamApp.launch()
			try #require(!roam.back.isEnabled)
			roam.press("Push")
			try #require(roam.back.wait(for: \.isEnabled, toEqual: true, timeout: 5))
			roam.back.tap()
			try roam.waitForLine("route: /")
			try #require(roam.back.wait(for: \.isEnabled, toEqual: false, timeout: 5))
			// An iPad's bar has room for it.
			if !RoamApp.isPad { roam.switcher.tap() }
			roam.app.buttons["Forward"].tap()
			try roam.waitForPushedRoute()
		}

		@Test func `A swipe from the edge goes back`() throws {
			let roam = try RoamApp.launch()
			let swipe = {
				roam.app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.7)).press(
					forDuration: 0.05,
					thenDragTo: roam.app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.7)),
					withVelocity: 500, thenHoldForDuration: 0.1)
			}
			swipe()
			try roam.waitForLine("route: /")
			try roam.push()
			try #require(roam.back.wait(for: \.isEnabled, toEqual: true, timeout: 5))
			swipe()
			#expect(roam.back.wait(for: \.isEnabled, toEqual: false, timeout: 10))
		}

		@Test func `Share opens the system's sheet`() throws {
			let roam = try RoamApp.launch()
			roam.press("Share")
			#expect(roam.app.otherElements["ActivityListView"].waitForExistence(timeout: 10))
		}

		@Test func `The list of Pis opens over the page`() throws {
			let roam = try RoamApp.launch()
			roam.switcher.tap()
			roam.app.buttons["Manage Pis…"].tap()
			try #require(roam.app.navigationBars.firstMatch.waitForExistence(timeout: 5))
			#expect(roam.app.staticTexts["Online"].firstMatch.waitForExistence(timeout: 10) || roam.app.cells.count > 0)
		}

		@Test func `Another site opens outside and a script cannot leave`() throws {
			let roam = try RoamApp.launch()
			roam.press("Leave")
			try roam.waitForLine("route: /")
			try #require(roam.app.state == .runningForeground)
			roam.app.webViews.links["Elsewhere"].tap()
			let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
			#expect(safari.wait(for: .runningForeground, timeout: 10))
			safari.terminate()
		}

		@Test func `A page that never says ready gets a way out`() throws {
			let roam = try RoamApp.launch()
			roam.press("Silent")
			try #require(roam.app.buttons["Show Anyway"].waitForExistence(timeout: 20))
			roam.app.buttons["Show Anyway"].tap()
			try #require(roam.text(containing: "A page without a bridge").waitForExistence(timeout: 10))
			roam.back.tap()
			try roam.waitForPage()
			try roam.waitForLine("route: /")
		}

		@Test func `A relaunch comes back to the Pi and its page`() throws {
			var roam = try RoamApp.launch()
			try roam.push()
			XCUIDevice.shared.press(.home)
			let left = roam.app.wait(for: .runningBackground, timeout: 10)
			try #require(left || roam.app.state == .runningBackgroundSuspended)
			roam = RoamApp.relaunch()
			try roam.waitForPage()
			try roam.waitForPushedRoute()
		}

		@Test func `A link to the app opens its page`() throws {
			let roam = try RoamApp.launch()
			let id = try roam.sharedPi()
			let link = try #require(URL(string: "pi-roam-ios-prototype://open/\(id)/deep/link?a=1"))
			XCUIDevice.shared.system.open(link)
			try roam.waitForLine("route: /deep/link?a=1")
			#expect(roam.back.isEnabled, "the page moved in place")
		}

		@Test func `A link to a share that isn't there changes nothing`() throws {
			let roam = try RoamApp.launch()
			try roam.push()
			XCUIDevice.shared.system.open(
				try #require(URL(string: "pi-roam-ios-prototype://share/\(UUID().uuidString)")))
			try #require(roam.app.wait(for: .runningForeground, timeout: 10))
			try roam.waitForPushedRoute()
			#expect(!roam.app.alerts.firstMatch.exists)
		}

		private func closePreview(_ roam: RoamApp) throws {
			let close = roam.app.buttons.matching(
				NSPredicate(format: "identifier CONTAINS 'DoneButton' OR label IN {'Done', 'Close'}")
			).firstMatch
			try #require(close.waitForExistence(timeout: 5))
			close.tap()
			// The preview ignores a tap while it still opens.
			if !close.waitForNonExistence(timeout: 3) { close.tap() }
			try #require(close.waitForNonExistence(timeout: 5), "the preview closes")
		}
	}
}
