import PiCore
import SwiftUI

/// A Pi as the bar shows it.
public struct PiBadge: Equatable, Sendable {
	/// Whether the Pi answers.
	public enum Presence: Equatable, Sendable { case online, offline, unknown }

	/// The Pi's name.
	public let name: String
	/// Whether the Pi answers.
	public let presence: Presence

	/// A badge for the Pi called `name`.
	public init(name: String, presence: Presence) {
		self.name = name
		self.presence = presence
	}
}

struct RoamBar<PiMenu: View>: View {
	let page: RoamPage
	let badge: PiBadge
	@ViewBuilder let menu: PiMenu
	@Environment(\.horizontalSizeClass) private var width
	@Environment(\.verticalSizeClass) private var height

	private var isCompact: Bool { width == .compact || height == .compact }

	private var metrics: BarMetrics {
		BarMetrics(isShort: height == .compact, isPad: UIDevice.current.userInterfaceIdiom == .pad)
	}

	var body: some View {
		GlassEffectContainer(spacing: 8) {
			HStack(spacing: BarMetrics.gap) {
				if isCompact {
					history(.back).glassEffect(.regular.interactive(), in: .circle).placed(.backForward, in: page)
				} else {
					HStack(spacing: 0) {
						history(.back)
						history(.forward)
					}
					.glassEffect(.regular.interactive(), in: .capsule)
					.placed(.backForward, in: page)
					home.glassEffect(.regular.interactive(), in: .circle).placed(.home, in: page)
				}
				switcher.placed(.piSwitcher, in: page)
			}
		}
		.padding(.top, metrics.above)
		.padding(.leading, metrics.leading)
		.tint(.primary)
	}

	private var presence: PiBadge.Presence { page.isShown ? .online : badge.presence }

	private enum Step { case back, forward }

	private func history(_ step: Step) -> some View {
		let goes = step == .back ? page.canGoBack : page.canGoForward
		return Button {
			if step == .back { page.goBack() } else { page.goForward() }
		} label: {
			Label {
				step == .back ? Text("Back", bundle: .module) : Text("Forward", bundle: .module)
			} icon: {
				Image(systemName: step == .back ? "chevron.backward" : "chevron.forward")
					.font(.system(size: 18, weight: .medium))
			}
			.labelStyle(.iconOnly)
			.foregroundStyle(goes ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
			.frame(width: BarMetrics.side, height: BarMetrics.side)
			.contentShape(.rect)
		}
		.buttonStyle(.plain)
		.disabled(!goes)
		.accessibilityIdentifier(step == .back ? "back" : "forward")
	}

	private var home: some View {
		Button {
			page.goHome()
		} label: {
			Label {
				Text("Home", bundle: .module)
			} icon: {
				PiMark()
			}
			.labelStyle(.iconOnly)
			.frame(width: BarMetrics.side, height: BarMetrics.side)
			.contentShape(.rect)
		}
		.buttonStyle(.plain)
		.disabled(!page.isShown)
		.accessibilityIdentifier("home")
	}

	private var switcher: some View {
		Menu {
			menu
		} label: {
			Group {
				if isCompact {
					PiMark()
						.overlay(alignment: .bottomTrailing) {
							if presence == .offline { PresenceDot(presence).offset(x: 5, y: 4) }
						}
						.frame(width: BarMetrics.side, height: BarMetrics.side)
				} else {
					HStack(spacing: 8) {
						PresenceDot(presence)
						Text(verbatim: badge.name).lineLimit(1).truncationMode(.middle)
						Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
					}
					.font(.subheadline.weight(.medium))
					.padding(.horizontal, 14)
					.frame(maxWidth: 240)
					.frame(height: BarMetrics.side)
					.fixedSize(horizontal: true, vertical: false)
				}
			}
			.contentShape(.rect)
		}
		.buttonStyle(.plain)
		.glassEffect(.regular.interactive(), in: .capsule)
		.accessibilityLabel(Text("Pi", bundle: .module))
		.accessibilityValue(Text(verbatim: badge.name))
		.accessibilityIdentifier("pi-switcher")
	}
}

/// The Pi logo in the color of the text around it.
public struct PiMark: View {
	/// The logo.
	public init() {}

	/// The logo at the bar's size.
	public var body: some View {
		Image("pi.logo", bundle: .module).font(.system(size: 17, weight: .medium))
	}
}

/// A dot that shows whether a Pi answers.
public struct PresenceDot: View {
	private let presence: PiBadge.Presence

	/// The dot for `presence`.
	public init(_ presence: PiBadge.Presence) { self.presence = presence }

	/// A dot of 8 points.
	public var body: some View {
		Circle()
			.fill(presence == .online ? AnyShapeStyle(.green) : AnyShapeStyle(.gray))
			.frame(width: 8, height: 8)
	}
}

extension View {
	fileprivate func placed(_ control: PageLayout.Control, in page: RoamPage) -> some View {
		onGeometryChange(for: CGRect.self) {
			$0.frame(in: .global)
		} action: {
			page.place(control, at: $0)
		}
		.onDisappear { page.place(control, at: nil) }
	}
}
