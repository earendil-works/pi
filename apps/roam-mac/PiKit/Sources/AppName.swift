// The app's name as people read it in its own menus and alerts: its display name, the variant's (`Pi Roam`, the dev
// app's `Pi Roam Dev`; `Config/App.xcconfig`), which the strings that name the app format in (`%@` in the string
// catalog), so each variant names itself as the Finder, the Dock and the menu bar's app menu do.

import Foundation

enum AppName {
	/// The running app's display name, read once.
	static let display = display(in: .main)

	/// The display name of `bundle` (`CFBundleDisplayName`), else its name (`CFBundleName`), else `Pi Roam`.
	static func display(in bundle: Bundle) -> String {
		for key in ["CFBundleDisplayName", "CFBundleName"] {
			if let name = bundle.object(forInfoDictionaryKey: key) as? String, !name.isEmpty { return name }
		}
		return "Pi Roam"
	}
}
