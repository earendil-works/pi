import Foundation
import Testing
import UIKit
import XCUIAutomation

@MainActor
struct RoamApp {
	let app: XCUIApplication

	/// The app's bundle id, which the id of this test bundle starts with (`Config/UITests.xcconfig`).
	static let bundleID = (Bundle(for: StandInPi.self).bundleIdentifier ?? "").replacing(/\.uitests$/, with: "")

	static let isPad = UIDevice.current.userInterfaceIdiom == .pad

	/// Launches the app on `pi`, and waits until its page is on screen.
	///
	/// iOS sometimes starts a newly installed app by itself, without the launch arguments. The app is then launched
	/// once more.
	static func launch(on pi: Result<StandInPi, any Error> = StandInPi.first) throws -> RoamApp {
		let pi = try pi.get()
		let roam = RoamApp(app: XCUIApplication())
		roam.app.launchArguments = ["-RoamOpenLink", pi.link]
		roam.app.launch()
		if !roam.shows(pi) { roam.app.launch() }
		try #require(roam.shows(pi), "the page of the stand-in Pi")
		return roam
	}

	static func relaunch(arguments: [String] = []) -> RoamApp {
		let roam = RoamApp(app: XCUIApplication())
		roam.app.launchArguments = arguments
		roam.app.launch()
		return roam
	}

	// MARK: - The page

	private var cover: XCUIElement { app.descendants(matching: .any)["cover"] }

	func waitForPage() throws {
		try #require(app.webViews.firstMatch.waitForExistence(timeout: 90), "no page")
		try #require(cover.waitForNonExistence(timeout: 60), "the cover stays")
	}

	func shows(_ pi: StandInPi) -> Bool {
		told("pi: \(pi.origin)").waitForExistence(timeout: 30) && cover.waitForNonExistence(timeout: 30)
	}

	func waitForLine(_ line: String) throws {
		try #require(told(line).waitForExistence(timeout: 10), "the page never tells \(line)")
	}

	private func told(_ line: String) -> XCUIElement { text(containing: line + ";") }

	func text(containing words: String) -> XCUIElement {
		app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
	}

	func press(_ name: String) { app.webViews.buttons[name].firstMatch.tap() }

	func push() throws {
		press("Push")
		try waitForPushedRoute()
	}

	func waitForPushedRoute() throws {
		try #require(text(containing: "route: /deep/").waitForExistence(timeout: 10))
	}

	var composer: XCUIElement { app.webViews.textViews["Composer"] }

	func startWriting() throws {
		composer.tap()
		try #require(app.keyboards.firstMatch.waitForExistence(timeout: 10))
		// The keyboard of a new simulator first shows a tip in place of its keys.
		let tip = app.buttons["Continue"].firstMatch
		if !keyboardKey("b").waitForExistence(timeout: 3), tip.exists { tip.tap() }
		try #require(key("Esc").waitForExistence(timeout: 10), "the row of keys")
	}

	func key(_ label: String) -> XCUIElement { app.buttons[label].firstMatch }

	/// Types `letters` with the keys of the on-screen keyboard.
	///
	/// `typeText` acts as a hardware keyboard. iOS hides the on-screen one for it, and the next touch brings it back
	/// under the finger. A tap on the row of keys is then lost.
	func tapKeys(_ letters: String) {
		for letter in letters { keyboardKey(String(letter)).tap() }
	}

	func keyboardKey(_ letter: String) -> XCUIElement {
		app.keyboards.keys.matching(NSPredicate(format: "label ==[c] %@", letter)).firstMatch
	}

	var back: XCUIElement { app.buttons["back"] }
	var switcher: XCUIElement { app.buttons["pi-switcher"] }

	// MARK: - The phone

	func turn(_ orientation: UIDeviceOrientation) throws {
		XCUIDevice.shared.orientation = orientation
		try #require(app.wait(for: \.isWide, toEqual: orientation.isLandscape, timeout: 10))
	}

	/// The id that the app's links use for its Pi.
	///
	/// The Simulator lets this process read the app group's folder on the Mac's disk.
	func sharedPi() throws -> String {
		struct File: Decodable { let selected: String? }
		let device = try #require(ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"])
		let groups = URL(filePath: device).appending(path: "Containers/Shared/AppGroup")
		let files = try FileManager.default.contentsOfDirectory(at: groups, includingPropertiesForKeys: nil)
			.compactMap { try? Data(contentsOf: $0.appending(path: "pis.json")) }
		try #require(files.count == 1, "one app keeps its Pis here")
		return try #require(JSONDecoder().decode(File.self, from: files[0]).selected)
	}
}

extension XCUIApplication {
	func shareWithPi() throws -> XCUIElement {
		let target = cells["Pi Roam Dev"].firstMatch
		try #require(target.waitForExistence(timeout: 15))
		target.tap()
		let open = navigationBars["New Session"].buttons["Open"].firstMatch
		try #require(open.waitForExistence(timeout: 15))
		try #require(open.wait(for: \.isEnabled, toEqual: true, timeout: 10))
		return open
	}

	func finishShare(_ open: XCUIElement) throws {
		open.tap()
		try #require(open.waitForNonExistence(timeout: 10))
		#expect(!staticTexts["Saved. Open Pi to continue."].exists, "the app took the share")
	}
}

extension XCUIElement {
	@objc var isWide: Bool { frame.width > frame.height }
	@objc var textValue: String { (value as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
}
