// Where the tests find the checkout's files, from this file's place in it.

import Foundation

/// The checkout's folders.
enum Checkout {
	/// The iOS app's folder, `apps/roam-ios`.
	static let appFolder = URL(filePath: #filePath)
		.deletingLastPathComponent()  // PiCoreTests
		.deletingLastPathComponent()  // Tests
		.deletingLastPathComponent()  // RoamKit
		.deletingLastPathComponent()  // Packages
		.deletingLastPathComponent()  // roam-ios
		.standardizedFileURL

	/// The repository's root.
	static let root = appFolder.appending(path: "../..", directoryHint: .isDirectory).standardizedFileURL
}
