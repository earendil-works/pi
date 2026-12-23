// swift-tools-version: 6.2
// `PiCore` holds the copies of the Mac app's code (`../../SOURCES.tsv`). The share extension links `Sharing` alone, so
// `Sharing` uses no API that extensions lack.

import PackageDescription

/// The Mac app's Swift settings (`apps/roam-mac/PiKit/Package.swift`).
let swiftSettings: [SwiftSetting] = [
	.enableUpcomingFeature("NonisolatedNonsendingByDefault"),
	.enableUpcomingFeature("InferIsolatedConformances"),
	.enableUpcomingFeature("MemberImportVisibility"),
]

let package = Package(
	name: "RoamKit",
	defaultLocalization: "en",
	platforms: [.iOS("26.2"), .macOS("26.2")],
	products: [
		.library(name: "PiCore", targets: ["PiCore"]),
		.library(name: "Sharing", targets: ["Sharing"]),
		.library(name: "RemotePis", targets: ["RemotePis"]),
	],
	targets: [
		.target(name: "PiCore", swiftSettings: swiftSettings),
		.target(name: "Sharing", swiftSettings: swiftSettings),
		.target(
			name: "RemotePis",
			dependencies: ["PiCore"],
			resources: [
				.process("Resources/Localizable.xcstrings"), .process("Resources/Assets.xcassets"),
				.copy("Resources/NiphraSerif.woff2"), .copy("Resources/NiphraSerif-LICENSE.txt"),
			],
			swiftSettings: swiftSettings
		),
		.testTarget(name: "PiCoreTests", dependencies: ["PiCore"], swiftSettings: swiftSettings),
		.testTarget(name: "SharingTests", dependencies: ["Sharing"], swiftSettings: swiftSettings),
		.testTarget(name: "RemotePisTests", dependencies: ["PiCore", "RemotePis"], swiftSettings: swiftSettings),
	]
)
