// A bundle the updater can be made of, as the app's (UpdaterTests.swift, PiAppDelegateTests.swift).

import Foundation
import Testing

/// What makes a bundle's updater start: a feed and a key it takes.
enum UpdaterInfo {
	/// A key Sparkle takes: 32 bytes in base64, the size of an EdDSA public key.
	static let key = Data(repeating: 7, count: 32).base64EncodedString()
	/// A feed nothing answers: a check fails at once, with no network.
	static let feed = "http://127.0.0.1:9/appcast.xml"
	/// The feed and the key, as Info.plist keys.
	static var startable: [String: Any] { ["SUFeedURL": feed, "SUPublicEDKey": key] }
}

/// A bundle with `info` added to an Info.plist as the app's (an identifier of its own, a version), given to `body`.
///
/// Sparkle keeps its defaults for it in the bundle's own folder (`SUDefaultsDomain`, a plist's path), not in the
/// person's preferences, and probes its installer by the bundle's identifier: so no two fixtures share either, also
/// across test processes. After `body`, also after a failure, the updater's start is let finish (it writes its
/// defaults on the main queue's next turn, SPUUpdater.m, `startUpdater:`) and the defaults are written out before the
/// folder is removed: no write comes after to make it again (`UpdaterTests.aFixtureLeavesNothingBehind`).
@MainActor func withUpdaterBundle(_ info: [String: Any], _ body: (Bundle) async throws -> Void) async throws {
	let id = UUID().uuidString
	let folder = FileManager.default.temporaryDirectory.appending(
		path: "updater-test-\(id)", directoryHint: .isDirectory)
	let contents = folder.appending(path: "Pi.app/Contents", directoryHint: .isDirectory)
	let defaults = folder.appending(path: "defaults").path
	try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
	defer { try? FileManager.default.removeItem(at: folder) }
	let plist: [String: Any] = [
		"CFBundleIdentifier": "com.earendil.pi.dev.updater-test.\(id)", "CFBundleName": "Pi",
		"CFBundlePackageType": "APPL",
		"CFBundleVersion": "1", "CFBundleShortVersionString": "0.1", "SUDefaultsDomain": defaults,
		// No scheduled check while the test runs: each check is the test's.
		"SUEnableAutomaticChecks": false,
	].merging(info) { $1 }
	try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
		.write(to: contents.appending(path: "Info.plist"))
	var failure: (any Error)?
	do { try await body(try #require(Bundle(url: contents.deletingLastPathComponent()))) } catch { failure = error }
	await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } }
	CFPreferencesAppSynchronize(defaults as CFString)
	if let failure { throw failure }
}
