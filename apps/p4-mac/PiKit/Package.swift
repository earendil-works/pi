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
	targets: [
		.target(
			name: "PiKit",
			resources: [.process("Resources/Localizable.xcstrings")],
			swiftSettings: [.swiftLanguageMode(.v6)]
		),
		.testTarget(name: "PiKitTests", dependencies: ["PiKit"], swiftSettings: [.swiftLanguageMode(.v6)]),
	]
)
