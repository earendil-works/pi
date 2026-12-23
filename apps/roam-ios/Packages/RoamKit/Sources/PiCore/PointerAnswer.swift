// The page's answer about the app's pointer in the titlebar area (the bridge's `pointer`), which the shared page model
// passes on. This app names no such capability, so no page answers.

import CoreGraphics

/// The page's answer about the pointer: at the point of the pointer numbered `ask`, the control whose box is `control`,
/// or none.
public struct PointerAnswer: Equatable {
	var ask: Int
	var control: CGRect?
}
