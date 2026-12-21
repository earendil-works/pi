// The app's name in its own menus and alerts (AppName.swift): its bundle's display name, the variant's (the dev app's
// `Pi Roam Dev`), else its name, else `Pi Roam`. The strings that say it are checked where they are used (AppMoveTests,
// AppLocationTests, UpdateReminderTests, MenuBarItemTests; the UI tests' Quit Pi Roam Dev).

import Foundation
import Testing

@testable import PiKit

@Suite struct AppNameTests {
	/// A bundle in a folder of its own whose Info.plist holds `info`.
	private static func bundle(_ info: [String: String]) throws -> (Bundle, URL) {
		let folder = FileManager.default.temporaryDirectory.appending(path: "app-name-\(UUID().uuidString)")
		let contents = folder.appending(path: "App.app/Contents", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
		let plist = try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
		try plist.write(to: contents.appending(path: "Info.plist"))
		return (try #require(Bundle(url: folder.appending(path: "App.app"))), folder)
	}

	@Test(arguments: [
		(["CFBundleDisplayName": "Pi Roam Dev", "CFBundleName": "Other"], "Pi Roam Dev"),
		(["CFBundleName": "Pi Roam Dev"], "Pi Roam Dev"),
		([:], "Pi Roam"),
	])
	func theAppIsNamedByItsDisplayNameElseItsName(_ info: [String: String], _ name: String) throws {
		let (bundle, folder) = try Self.bundle(info)
		defer { try? FileManager.default.removeItem(at: folder) }
		#expect(AppName.display(in: bundle) == name)
	}
}
