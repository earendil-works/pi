// The host bridge's shared fixture (ERNDL-1474, section 8), in the page side's folder of this checkout: the stand-in
// page every host loads (`stand-in.html` with `stand-in.js`: TestPi.swift serves them) and the conformance cases every
// host runs (`conformance.json`: ConformanceTests.swift).
import Foundation

/// The fixture's folder: `apps/p4/plugins/host-bridge/test/fixture`.
let hostBridgeFixture = URL(filePath: #filePath)
	.deletingLastPathComponent()  // PiKitTests
	.deletingLastPathComponent()  // Tests
	.deletingLastPathComponent()  // PiKit
	.deletingLastPathComponent()  // p4-mac
	.appending(path: "../p4/plugins/host-bridge/test/fixture", directoryHint: .isDirectory)
	.standardizedFileURL
