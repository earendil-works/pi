// The About panel's credits (AboutPanel.swift): the copyright line, an empty line, then the License link to Pi's
// repository.

import AppKit
import Testing

@testable import PiKit

@Suite struct AboutPanelTests {
	@Test func theCreditsAreTheCopyrightThenAnEmptyLineThenTheLicenseLink() {
		let credits = AboutPanel.credits(copyright: "Earendil")
		#expect(credits.string == "Earendil\n\nLicense")
		let license = (credits.string as NSString).range(of: "License")
		#expect(
			credits.attribute(.link, at: license.location, effectiveRange: nil) as? URL
				== URL(string: "https://github.com/earendil-works/pi/tree/main/LICENSE"))
		#expect(credits.attribute(.link, at: 0, effectiveRange: nil) == nil)
	}
}
