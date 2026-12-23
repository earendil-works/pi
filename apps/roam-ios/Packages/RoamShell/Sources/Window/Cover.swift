import PiCore
import SwiftUI

struct Cover: View {
	let page: RoamPage
	let name: String
	let remedy: (PiTrouble.Remedy) -> Void
	@State private var isLong = false

	var body: some View {
		ZStack {
			Color(uiColor: .piPage).ignoresSafeArea()
			content.padding(.horizontal, 32).frame(maxWidth: 460)
			#if DEBUG
				VStack {
					Spacer()
					Text(verbatim: page.state.description).font(.caption2.monospaced()).foregroundStyle(.tertiary)
						.accessibilityIdentifier("cover-state")
				}
			#endif
		}
		.accessibilityElement(children: .contain)
		.accessibilityIdentifier("cover")
		.task {
			try? await Task.sleep(for: .milliseconds(700))
			withAnimation { isLong = true }
		}
	}

	@ViewBuilder private var content: some View {
		let state = page.state
		if case .signedOut = state {
			Notice(
				symbol: "person.crop.circle.badge.xmark",
				title: String(localized: "Signed out of \(name)", bundle: .module),
				message: String(localized: "Sign in again to see your sessions.", bundle: .module)
			) {
				Button {
					page.model.signIn()
				} label: {
					Text("Sign In", bundle: .module)
				}.buttonStyle(.glassProminent)
			}
		} else if state.isSigningIn || state.trouble == .unreachable, let trouble = page.trouble {
			Notice(symbol: "wifi.exclamationmark", title: trouble.title, message: trouble.message) {
				switch trouble.remedy {
				case .none: tryAgain.buttonStyle(.glassProminent)
				case .signIn:
					Button {
						remedy(.signIn)
					} label: {
						Text("Sign In", bundle: .module)
					}.buttonStyle(.glassProminent)
					tryAgain.buttonStyle(.glass).tint(.primary)
				case .newLink:
					Button {
						remedy(.newLink)
					} label: {
						Text("Add a New Link", bundle: .module)
					}
					.buttonStyle(.glassProminent)
					tryAgain.buttonStyle(.glass).tint(.primary)
				}
			}
		} else if let trouble = state.trouble {
			Notice(
				symbol: Self.symbol(for: trouble), title: Self.title(for: trouble, name),
				message: Self.message(for: trouble)
			) {
				tryAgain.buttonStyle(.glassProminent)
				if state.offersShowAnyway {
					Button {
						page.model.showAnyway()
					} label: {
						Text("Show Anyway", bundle: .module)
					}.buttonStyle(.glass).tint(.primary)
				}
			}
		} else {
			VStack(spacing: 20) {
				Image("pi.logo", bundle: .module).font(.system(size: 44, weight: .medium)).foregroundStyle(.secondary)
				if isLong {
					ProgressView()
					Text("Opening \(name)…", bundle: .module).font(.subheadline).foregroundStyle(.secondary)
				}
			}
			.transition(.opacity)
		}
	}

	private var tryAgain: some View {
		Button {
			page.tryAgain()
		} label: {
			Text("Try Again", bundle: .module)
		}
		.accessibilityIdentifier("try-again")
	}

	private static func symbol(for trouble: WindowState.Reason) -> String {
		switch trouble {
		case .crashed: "exclamationmark.arrow.trianglehead.2.clockwise.rotate.90"
		case .unreachable: "wifi.exclamationmark"
		case .signInRefused: "lock.slash"
		case .notReady: "hourglass"
		}
	}

	private static func title(for trouble: WindowState.Reason, _ name: String) -> String {
		switch trouble {
		case .crashed: String(localized: "The page stopped working", bundle: .module)
		case .unreachable: String(localized: "Can't reach \(name)", bundle: .module)
		case .signInRefused: String(localized: "Couldn't sign in to \(name)", bundle: .module)
		case .notReady: String(localized: "\(name) isn't responding", bundle: .module)
		}
	}

	private static func message(for trouble: WindowState.Reason) -> String {
		switch trouble {
		case .crashed: String(localized: "Your sessions keep running on the Pi.", bundle: .module)
		case .unreachable: String(localized: "Check that the Pi is running and that you're online.", bundle: .module)
		case .signInRefused: String(localized: "The Pi refused this device's sign-in.", bundle: .module)
		case .notReady: String(localized: "The page is taking longer than usual.", bundle: .module)
		}
	}
}

private struct Notice<Actions: View>: View {
	let symbol: String
	let title: String
	let message: String
	@ViewBuilder let actions: Actions

	var body: some View {
		VStack(spacing: 12) {
			Image(systemName: symbol).font(.system(size: 40)).foregroundStyle(.secondary).padding(.bottom, 4)
				.accessibilityHidden(true)
			Text(verbatim: title).font(.title3.weight(.semibold)).accessibilityIdentifier("notice-title")
			Text(verbatim: message).font(.subheadline).foregroundStyle(.secondary)
			HStack(spacing: 12) { actions }
				.controlSize(.large)
				// Pi's design token `--semantic-color-background-fill-primary`, the same in both schemes.
				.tint(Color(red: 0x2A / 255, green: 0x65 / 255, blue: 0x81 / 255))
				.padding(.top, 12)
		}
		.multilineTextAlignment(.center)
	}
}
