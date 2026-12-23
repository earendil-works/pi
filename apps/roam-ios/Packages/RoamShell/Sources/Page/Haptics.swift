import UIKit

@MainActor
enum Haptics {
	enum Style: String, Sendable {
		case selection, light, medium, heavy, success, warning, error
	}

	private static let selection = UISelectionFeedbackGenerator()
	private static let notice = UINotificationFeedbackGenerator()
	private static let light = UIImpactFeedbackGenerator(style: .light)
	private static let medium = UIImpactFeedbackGenerator(style: .medium)
	private static let heavy = UIImpactFeedbackGenerator(style: .heavy)

	/// Plays nothing for a style that this app does not know, which a newer page may send.
	static func play(_ style: String) {
		if let style = Style(rawValue: style) { play(style) }
	}

	/// Plays `style`.
	static func play(_ style: Style) {
		switch style {
		case .selection: selection.selectionChanged()
		case .light: light.impactOccurred()
		case .medium: medium.impactOccurred()
		case .heavy: heavy.impactOccurred()
		case .success: notice.notificationOccurred(.success)
		case .warning: notice.notificationOccurred(.warning)
		case .error: notice.notificationOccurred(.error)
		}
	}
}
