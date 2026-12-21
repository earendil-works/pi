// The host bridge's shared fixture (ERNDL-1474, section 8), in the page side's folder of this checkout: the conformance
// cases every host runs (`conformance.json`: ConformanceTests.swift). Its stand-in page (Pi Roam's real page bridge,
// which says `ready` once a frame is on screen) is the page side's to test; the app's own rendering is the UI tests'
// (README "Test"): no unit test here waits for WebKit to paint.

import Foundation

/// The fixture's folder: `apps/roam/plugins/host-bridge/spec/fixture`.
let hostBridgeFixture = Checkout.root.appending(
	path: "apps/roam/plugins/host-bridge/spec/fixture", directoryHint: .isDirectory)
