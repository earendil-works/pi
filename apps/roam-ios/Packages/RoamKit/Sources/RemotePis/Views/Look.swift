// The colors are Pi's design tokens (`@earendil-works/design-tokens`, `dist/pi/tokens.css`).

#if os(iOS)
	import CoreText
	import SwiftUI
	import UIKit

	extension Color {
		/// `--semantic-color-background-canvas`.
		static let canvas = token(0xFCFCFC, dark: 0x1B1B1B)
		/// `--semantic-color-background-fill-secondary`.
		static let fill = token(0xEEEEEE, dark: 0x2E2E2E)
		/// `--semantic-color-background-fill-primary`.
		static let primaryFill = token(0x2A6581, dark: 0x2A6581)
		/// `--semantic-color-text-link`.
		static let link = token(0x2A6581, dark: 0x78B5D4)
		/// `--semantic-color-text-secondary`.
		static let quiet = token(0x5E5E5E, dark: 0xABABAB)
		/// `--semantic-color-background-fill-secondary-negative`.
		static let negativeFill = token(0xF2ECEC, dark: 0x442321)
		static let onNegativeFill = token(0xA42C2D, dark: 0xE5BBB7)

		private static func token(_ light: Int, dark: Int) -> Color {
			Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? color(dark) : color(light) })
		}

		private static func color(_ hex: Int) -> UIColor {
			UIColor(
				red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255,
				blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
		}
	}

	extension Font {
		static func heading(_ size: CGFloat, relativeTo style: TextStyle) -> Font {
			_ = registered
			return .custom("Niphra Serif", size: size, relativeTo: style).weight(.medium)
		}

		private static let registered: Bool = {
			guard let file = Bundle.module.url(forResource: "NiphraSerif", withExtension: "woff2") else { return false }
			return CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
		}()
	}

	struct PageButton: ButtonStyle {
		enum Kind {
			case primary
			case secondary
		}

		private static let radius: CGFloat = 26

		let kind: Kind
		@Environment(\.isEnabled) private var isEnabled

		init(_ kind: Kind) {
			self.kind = kind
		}

		func makeBody(configuration: Configuration) -> some View {
			configuration.label
				.font(.headline)
				.multilineTextAlignment(.center)
				.frame(maxWidth: .infinity, minHeight: 28)
				.padding(.vertical, 12)
				.padding(.horizontal, 16)
				.foregroundStyle(kind == .primary ? Color(white: 0.965) : .link)
				.background(kind == .primary ? Color.primaryFill : .fill, in: .rect(cornerRadius: Self.radius))
				.opacity(configuration.isPressed ? 0.75 : isEnabled ? 1 : 0.45)
				.contentShape(.rect(cornerRadius: Self.radius))
		}
	}

	extension View {
		func pageList() -> some View {
			scrollContentBackground(.hidden).background(Color.canvas)
		}
	}

	struct Note: View {
		let title: String
		let message: String

		init(_ failure: RemoteFailure) {
			self.init(title: failure.title, message: failure.message)
		}

		init(title: String, message: String) {
			self.title = title
			self.message = message
		}

		var body: some View {
			VStack(alignment: .leading, spacing: 4) {
				Label {
					Text(verbatim: title).font(.headline)
				} icon: {
					Image(systemName: "exclamationmark.circle.fill")
				}
				Text(verbatim: message).font(.subheadline)
			}
			.foregroundStyle(Color.onNegativeFill)
			.frame(maxWidth: .infinity, alignment: .leading)
			.padding(14)
			.background(Color.negativeFill, in: .rect(cornerRadius: 20))
			.accessibilityElement(children: .combine)
			.onAppear {
				AccessibilityNotification.Announcement("\(title). \(message)").post()
			}
		}
	}
#endif
