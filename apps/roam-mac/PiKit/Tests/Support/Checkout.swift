// Where the tests find the checkout's files (the scripts, the app's Info.plist, Pi Roam's shared fixtures, the sources
// some compile on their own): from this file's place in it, so the tests' own folders can move.

import Foundation

/// The checkout's folders.
enum Checkout {
	/// The macOS app's folder, `apps/roam-mac`.
	static let appFolder = URL(filePath: #filePath)
		.deletingLastPathComponent()  // Support
		.deletingLastPathComponent()  // Tests
		.deletingLastPathComponent()  // PiKit
		.deletingLastPathComponent()  // roam-mac
		.standardizedFileURL

	/// The repository's root.
	static let root = appFolder.appending(path: "../..", directoryHint: .isDirectory).standardizedFileURL
}
