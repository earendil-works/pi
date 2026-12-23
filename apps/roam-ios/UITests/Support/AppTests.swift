// macOS shares the clipboard with a running simulator, and the simulator's keyboard may offer what the person copied.
// So no test copies, pastes, or takes a screenshot, and `TestPlans/UITests.xctestplan` keeps none of Xcode's own.

import Foundation
import Testing
import XCUIAutomation

/// The app's UI tests, which run one at a time because they share a simulator and its app.
@Suite(.serialized, .endsTheApp) @MainActor
enum AppTests {}

/// Ends the app after each test, and turns the device upright before it.
///
/// Without the end, `waitForExistence` returns at once in a Swift Testing test that starts while the app of the test
/// before still runs (Xcode 27.3).
struct EndsTheApp: SuiteTrait, TestTrait, TestScoping {
	let isRecursive = true

	func provideScope(
		for test: Test, testCase: Test.Case?, performing function: @concurrent @Sendable () async throws -> Void
	) async throws {
		await MainActor.run { XCUIDevice.shared.orientation = .portrait }
		do {
			try await function()
		} catch {
			await end()
			throw error
		}
		await end()
	}

	@MainActor private func end() { XCUIApplication().terminate() }
}

extension Trait where Self == EndsTheApp {
	static var endsTheApp: Self { Self() }
}
