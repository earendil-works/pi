// The cover over the page while it is not on screen (PiWindow.swift): the page's background colour, the window's
// state and what the person can do about it.

import AppKit
import SwiftUI

/// What the window shows while the page is not on screen: the page's background colour, so nothing flashes, with the
/// window's state as a plain debug line and a loading indicator while it is on its way to the page.
///
/// Signed out, it says so and offers Sign in (owner, 2026-12-04). The fallback, and a page slow to say `ready`, say
/// what happened and offer Reload, plus Show anyway where a document of the Pi is there (ERNDL-1185, "Recovery"; the
/// words proposed there). While the window waits for the Pi, it says where the app's start of it is (ERNDL-1198,
/// decision 4, owner 2026-12-09; the words proposals until ERNDL-1213): the app's move to Applications, the runtime's
/// copy, the start, and a failed start with its reason, Try Again and Show Log; a Pi that does not answer after a start
/// or with none under way gets Start Pi; a build that carries no runtime says how to start one.
struct Cover: View {
	let state: WindowState
	/// Whether the app is moving itself to Applications.
	let moving: Bool
	/// Where the app's start of the Pi is, if the app starts it.
	let local: LocalPiState?
	/// Signs in again: the cover's Sign in and Reload.
	let signIn: () -> Void
	/// Shows the page as it is: the cover's Show anyway.
	let showAnyway: () -> Void
	/// Starts the Pi: the cover's Start Pi and Try Again.
	let start: () -> Void

	var body: some View {
		ZStack {
			Color(nsColor: .piPageBackground)
			VStack(spacing: 12) {
				if state.isLoading { ProgressView().controlSize(.small) }
				if case .signedOut = state {
					Text("Signed out of Pi", bundle: .module)
					Button(String(localized: "Sign In", bundle: .module), action: signIn)
				}
				if case .waitingForPi = state {
					if moving {
						ProgressView().controlSize(.small)
						Text("Moving Pi to Applications…", bundle: .module)
					} else if let local {
						LocalPiLine(state: local, start: start)
					}
				}
				if let trouble = state.trouble {
					Text(Self.words(for: trouble))
					HStack {
						Button(String(localized: "Reload", bundle: .module), action: signIn)
						if state.offersShowAnyway {
							Button(String(localized: "Show Anyway", bundle: .module), action: showAnyway)
						}
					}
				}
				Text(verbatim: state.description)
					.font(.caption.monospaced())
					.foregroundStyle(.secondary)
			}
		}
		.accessibilityElement(children: .contain)
		.accessibilityIdentifier("loading")
	}

	/// What the cover says happened.
	private static func words(for trouble: WindowState.Reason) -> String {
		switch trouble {
		case .crashed: String(localized: "The page stopped working.", bundle: .module)
		case .unreachable: String(localized: "Pi isn't reachable.", bundle: .module)
		case .signInRefused: String(localized: "Couldn't sign in.", bundle: .module)
		case .notReady: String(localized: "The page isn't responding.", bundle: .module)
		}
	}
}

/// The cover's line about the app's start of the Pi.
private struct LocalPiLine: View {
	let state: LocalPiState
	let start: () -> Void

	var body: some View {
		switch state {
		case .idle, .checking:
			EmptyView()
		case .copying:
			ProgressView().controlSize(.small)
			Text("Setting up Pi…", bundle: .module)
		case .warming, .starting:
			ProgressView().controlSize(.small)
			Text("Starting Pi…", bundle: .module)
		case .attached, .started:
			Text("Pi isn't answering.", bundle: .module)
			Button(String(localized: "Start Pi", bundle: .module), action: start)
		case .failed(let failure):
			Text("Pi didn't start.", bundle: .module)
			Text(verbatim: Self.reason(failure))
				.font(.caption)
				.foregroundStyle(.secondary)
				.textSelection(.enabled)
				.multilineTextAlignment(.center)
				.frame(maxWidth: 480)
			HStack {
				Button(String(localized: "Try Again", bundle: .module), action: start)
				if case .p4(_, let log?) = failure {
					Button(String(localized: "Show Log", bundle: .module)) { Self.show(log) }
				}
			}
		case .unavailable:
			Text("Start a Pi with p4 to see it here.", bundle: .module)
		}
	}

	/// Why the start failed, as the cover says it: the app's own reasons in its words, p4's as p4 said it.
	private static func reason(_ failure: LocalPiFailure) -> String {
		switch failure {
		case .copy: String(localized: "Pi's files couldn't be set up.", bundle: .module)
		case .node: String(localized: "Pi's Node couldn't run.", bundle: .module)
		case .timedOut: String(localized: "Pi took too long to start.", bundle: .module)
		case .p4(let line?, _): line
		case .p4(nil, _): String(localized: "Pi stopped while starting, without saying why.", bundle: .module)
		}
	}

	/// Opens `log` in Console.
	private static func show(_ log: URL) {
		NSWorkspace.shared.open(
			[log], withApplicationAt: URL(filePath: "/System/Applications/Utilities/Console.app"),
			configuration: NSWorkspace.OpenConfiguration())
	}
}

extension NSColor {
	/// The page's background (p4's `--semantic-color-background-canvas`: `pi` tokens, graphite 25 light, graphite 900
	/// dark), behind the page while it loads.
	static let piPageBackground = NSColor(name: "piPageBackground") { appearance in
		appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
			? NSColor(srgbRed: 0.087, green: 0.087, blue: 0.087, alpha: 1)
			: NSColor(srgbRed: 0.9717, green: 0.9717, blue: 0.9717, alpha: 1)
	}
}
