// swift-tools-version: 6.2
// Everything of the macOS app but its app target: the window, the command channel to the running p4, the host bridge,
// the safe areas and the strings. The Xcode project (../Pi.xcodeproj) has only the app and UI-test targets and depends
// on this package's library. `swift build` and `swift test` work here without the project.
import PackageDescription

let package = Package(
	name: "PiKit",
	defaultLocalization: "en",
	platforms: [.macOS("26.2")],
	products: [
		.library(name: "PiKit", targets: ["PiKit"]),
	],
	dependencies: [
		// The app's updates (Updater.swift). Pinned exactly: it installs code on people's Macs.
		.package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.1"),
	],
	targets: [
		.target(
			name: "PiKit",
			dependencies: [.product(name: "Sparkle", package: "Sparkle")],
			resources: [.process("Resources/Localizable.xcstrings")],
			swiftSettings: [.swiftLanguageMode(.v6)]
		),
		.testTarget(
			name: "PiKitTests",
			dependencies: ["PiKit", .product(name: "Sparkle", package: "Sparkle")],
			swiftSettings: [.swiftLanguageMode(.v6)]
		),
	]
)
