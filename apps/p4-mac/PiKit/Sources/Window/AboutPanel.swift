// The About Pi Roam panel (About Pi Roam in the app menu, AppCommands.swift): AppKit's standard About panel with a
// License link to Pi's repository below the copyright (Info.plist's NSHumanReadableCopyright, "Earendil"). The standard
// panel draws its credits above its copyright line, so the copyright goes into the credits, the link below it, and the
// panel's own copyright line stays empty.

import AppKit

/// The standard About panel with the copyright and the License link as its credits.
enum AboutPanel {
	/// Pi's license, in its repository.
	static let licenseURL = URL(string: "https://github.com/earendil-works/pi/tree/main/LICENSE")!

	/// Brings the panel forward.
	@MainActor static func show() {
		let copyright = Bundle.main.object(forInfoDictionaryKey: "NSHumanReadableCopyright") as? String ?? ""
		NSApplication.shared.orderFrontStandardAboutPanel(options: [
			.credits: credits(copyright: copyright),
			// AppKit has no constant for the panel's copyright option, only its documented key.
			NSApplication.AboutPanelOptionKey(rawValue: "Copyright"): "",
		])
	}

	/// The copyright line, an empty line, then the License link, centred in the panel's small type.
	static func credits(copyright: String) -> NSAttributedString {
		let centred = NSMutableParagraphStyle()
		centred.alignment = .center
		let font = NSFont.systemFont(ofSize: NSFont.smallSystemFontSize)
		let credits = NSMutableAttributedString(
			string: copyright + "\n\n",
			attributes: [.font: font, .foregroundColor: NSColor.labelColor, .paragraphStyle: centred]
		)
		credits.append(
			NSAttributedString(
				string: String(localized: "License", bundle: .module),
				attributes: [.font: font, .link: licenseURL, .paragraphStyle: centred]
			)
		)
		return credits
	}
}
