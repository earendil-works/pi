// swift-tools-version: 6.2

import PackageDescription

/// The Mac app's Swift settings (`apps/roam-mac/PiKit/Package.swift`).
let swiftSettings: [SwiftSetting] = [
	.enableUpcomingFeature("NonisolatedNonsendingByDefault"),
	.enableUpcomingFeature("InferIsolatedConformances"),
	.enableUpcomingFeature("MemberImportVisibility"),
]

let package = Package(
	name: "RoamShell",
	defaultLocalization: "en",
	platforms: [.iOS("26.2")],
	products: [
		.library(name: "RoamShell", targets: ["RoamShell"])
	],
	dependencies: [
		.package(path: "../RoamKit")
	],
	targets: [
		.target(
			name: "RoamShell",
			dependencies: [.product(name: "PiCore", package: "RoamKit")],
			path: "Sources",
			resources: [.process("Resources/Localizable.xcstrings"), .process("Resources/Assets.xcassets")],
			swiftSettings: swiftSettings
		)
	]
)
