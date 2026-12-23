import PiCore
import SwiftUI
import UIKit

final class KeyRowView: UIInputView, UIInputViewAudioFeedback {
	var items: [PageKey] {
		get { model.items }
		set { if newValue != model.items { model.items = newValue } }
	}

	var enableInputClicksWhenVisible: Bool { true }

	private let model = KeyRowModel()

	init(onKey: @escaping (String) -> Void, onDismiss: @escaping () -> Void) {
		super.init(frame: CGRect(x: 0, y: 0, width: 320, height: Self.height), inputViewStyle: .default)
		backgroundColor = .clear
		autoresizingMask = .flexibleWidth
		let row = KeyRow(
			model: model,
			onKey: { id in
				UIDevice.current.playInputClick()
				onKey(id)
			}, onDismiss: onDismiss)
		let host = UIHostingController(rootView: row)
		host.view.backgroundColor = .clear
		host.safeAreaRegions = []
		host.view.frame = bounds
		host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
		addSubview(host.view)
		hosted = host
	}

	private var hosted: UIViewController?

	@available(*, unavailable)
	required init?(coder: NSCoder) { fatalError("made in code only") }

	static let height: CGFloat = 56
}

@MainActor @Observable
private final class KeyRowModel {
	var items: [PageKey] = []
}

private struct KeyRow: View {
	let model: KeyRowModel
	let onKey: (String) -> Void
	let onDismiss: () -> Void

	var body: some View {
		GlassEffectContainer(spacing: 8) {
			HStack(spacing: 8) {
				ScrollView(.horizontal) {
					HStack(spacing: 2) {
						ForEach(model.items) { item in Key(item: item) { onKey(item.id) } }
					}
					.padding(.horizontal, 4)
				}
				.scrollIndicators(.hidden)
				.scrollBounceBehavior(.basedOnSize)
				.frame(maxWidth: .infinity)
				.clipShape(.capsule)
				.glassEffect(.regular.interactive(), in: .capsule)
				Button("Hide Keyboard", systemImage: "keyboard.chevron.compact.down", action: onDismiss)
					.labelStyle(.iconOnly)
					.font(.system(size: 17, weight: .medium))
					.foregroundStyle(.primary)
					.frame(width: 44, height: 44)
					.contentShape(.circle)
					.buttonStyle(.plain)
					.glassEffect(.regular.interactive(), in: .circle)
			}
			.frame(height: 44)
		}
		.padding(.horizontal, 10)
		.padding(.bottom, 8)
		.frame(maxHeight: .infinity, alignment: .bottom)
		.dynamicTypeSize(...DynamicTypeSize.xxLarge)
	}
}

private struct Key: View {
	let item: PageKey
	let action: () -> Void
	@State private var hasRepeated = false

	var body: some View {
		Button {
			if !hasRepeated { action() }
			hasRepeated = false
		} label: {
			Group {
				if let symbol = item.symbol, UIImage(systemName: symbol) != nil {
					Image(systemName: symbol)
				} else {
					Text(item.label).lineLimit(1).fixedSize()
				}
			}
			.font(.system(size: 17, weight: .medium))
			.padding(.horizontal, 10)
			.frame(minWidth: 44, minHeight: 36)
		}
		.buttonStyle(KeyStyle(isOn: item.pressed) { if item.repeats { await held() } })
		.accessibilityLabel(item.label)
		.accessibilityAddTraits(item.pressed ? .isSelected : [])
	}

	/// Sends the key again until the finger lifts.
	///
	/// SwiftUI's own repeat is made for steppers and is much slower.
	private func held() async {
		hasRepeated = false
		try? await Task.sleep(for: .milliseconds(400))
		while !Task.isCancelled {
			hasRepeated = true
			action()
			try? await Task.sleep(for: .milliseconds(70))
		}
	}
}

private struct KeyStyle: ButtonStyle {
	let isOn: Bool
	let onHold: @MainActor () async -> Void

	func makeBody(configuration: Configuration) -> some View {
		configuration.label
			// On glass, SwiftUI fades the hierarchical styles, so these colors are plain.
			.foregroundStyle(isOn ? Color(uiColor: .systemBackground) : Color(uiColor: .label))
			.background(Color(uiColor: .label).opacity(isOn ? 0.85 : configuration.isPressed ? 0.16 : 0), in: .capsule)
			.frame(height: 44)
			.contentShape(.rect)
			.animation(.snappy(duration: 0.12), value: configuration.isPressed)
			.task(id: configuration.isPressed) { if configuration.isPressed { await onHold() } }
	}
}
