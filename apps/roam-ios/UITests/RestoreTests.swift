import Foundation
import Testing
import XCUIAutomation

/// What an update finds: values that another build of the app stored, and that this one can't read.
extension AppTests {
	@MainActor
	struct Restore {
		/// SwiftUI crashes at every launch on a stored window value whose decoding throws.
		@Test(arguments: [
			#"{"window":"0B6E0E44-6A0B-4E0C-9A53-0D5E2A8C1F10","pi":{"radius":{"organization":"a","server":"b"}}}"#,
			#"{"window":7,"pi":"another shape"}"#, "[]", "no JSON",
		])
		func `The app starts on a window value of another build`(value: String) throws {
			let roam = try RoamApp.launch()
			// iOS stores the value as the app leaves the front.
			XCUIDevice.shared.press(.home)
			let left = roam.app.wait(for: .runningBackground, timeout: 10)
			try #require(left || roam.app.state == .runningBackgroundSuspended)
			roam.app.terminate()
			try storeWindowValue(value)
			try starts(RoamApp.relaunch())
		}

		@Test func `The app starts on a list of last pages that it can't read`() throws {
			_ = try RoamApp.launch()
			try starts(RoamApp.relaunch(arguments: ["-shown", "<6e6f204a 534f4e>"]))
		}

		private func starts(_ roam: RoamApp) throws {
			try #require(roam.app.buttons.firstMatch.waitForExistence(timeout: 20))
			#expect(roam.app.state == .runningForeground)
		}

		/// Puts `value` in the place of each window value that iOS keeps for the app.
		///
		/// The Simulator lets this process write the app's files on the Mac's disk. The file is a property list with an
		/// archive of the window's `NSUserActivity` in it.
		private func storeWindowValue(_ value: String) throws {
			let device = try #require(ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"])
			let containers = URL(filePath: device).appending(path: "Containers/Data/Application")
			let files = FileManager.default.enumerator(at: containers, includingPropertiesForKeys: nil)
			let archiveKey = "CanvasRestorationUserActivityUserInfoDataKey"
			let rootKey = "CanvasRestorationUserActivityUserInfoKey"
			let valueKey = "com.apple.SwiftUI.presentedSceneValue"
			var stored = 0
			for case let file as URL in files! where file.lastPathComponent == "data.data" {
				guard file.path.contains("/\(RoamApp.bundleID).savedState/") else { continue }
				guard
					var state = try PropertyListSerialization.propertyList(
						from: Data(contentsOf: file), format: nil) as? [String: Any],
					let archive = state[archiveKey] as? Data
				else { continue }
				let reader = try NSKeyedUnarchiver(forReadingFrom: archive)
				reader.requiresSecureCoding = false
				guard var info = reader.decodeObject(forKey: rootKey) as? [String: Any], info[valueKey] != nil
				else { continue }
				info[valueKey] = Data(value.utf8)
				let writer = NSKeyedArchiver(requiringSecureCoding: false)
				writer.encode(info, forKey: rootKey)
				state[archiveKey] = writer.encodedData
				try PropertyListSerialization.data(fromPropertyList: state, format: .xml, options: 0).write(to: file)
				stored += 1
			}
			try #require(stored > 0, "iOS keeps the window's value elsewhere now")
		}
	}
}
