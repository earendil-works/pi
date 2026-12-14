// A trait that starts AppKit's shared app before a suite runs (`.app`): the tests' process is no app until something
// makes it one, and alone `NSApp` is nil.

import AppKit
import Testing

/// Starts AppKit's shared app before the suite runs: windows, web views and `NSApp` need it.
struct AppTrait: SuiteTrait, TestScoping {
	func provideScope(
		for test: Test, testCase: Test.Case?, performing function: @concurrent @Sendable () async throws -> Void
	) async throws {
		await MainActor.run { _ = NSApplication.shared }
		try await function()
	}
}

extension Trait where Self == AppTrait {
	/// Starts AppKit's shared app before the suite runs.
	static var app: Self { Self() }
}
