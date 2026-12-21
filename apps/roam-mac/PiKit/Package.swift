// swift-tools-version: 6.2
// Everything of the macOS app but its app target: the window, the command channel to the running Pi Roam, the host
// bridge, the safe areas and the strings. The Xcode project (../Pi.xcodeproj) has only the app and UI-test targets and
// depends on this package's library. `swift build` and `swift test` work here without the project.

import PackageDescription

/// The Swift settings Xcode's app templates set (no package template does), for the library and its tests:
/// approachable concurrency (a nonisolated async function runs on its caller's actor, conformances inferred isolated)
/// and member import visibility (each file imports what it uses).
///
/// The language mode is Swift 6, this tools version's default.
let swiftSettings: [SwiftSetting] = [
	.enableUpcomingFeature("NonisolatedNonsendingByDefault"),
	.enableUpcomingFeature("InferIsolatedConformances"),
	.enableUpcomingFeature("MemberImportVisibility"),
]

let package = Package(
	name: "PiKit",
	defaultLocalization: "en",
	platforms: [.macOS("26.2")],
	products: [
		.library(name: "PiKit", targets: ["PiKit"])
	],
	dependencies: [
		// The app's updates (Updater.swift). Pinned exactly: it installs code on people's Macs.
		.package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.1")
	],
	targets: [
		// One target, its files in folders by area (Window, Page, Pi, Installation); the tests mirror them.
		.target(
			name: "PiKit",
			dependencies: [.product(name: "Sparkle", package: "Sparkle")],
			path: "Sources",
			// The asset catalog holds the bar's Pi logo, a custom symbol (Image's `.piLogo`, generated from it).
			resources: [.process("Resources/Localizable.xcstrings"), .process("Resources/Assets.xcassets")],
			swiftSettings: swiftSettings
		),
		.testTarget(
			name: "PiKitTests",
			dependencies: ["PiKit", .product(name: "Sparkle", package: "Sparkle")],
			path: "Tests",
			swiftSettings: swiftSettings
		),
	]
)
