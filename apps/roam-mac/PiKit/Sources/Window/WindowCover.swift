// The cover over the page while it is not on screen (PiPage.swift): the page's background colour, the window's state
// and what the person can do about it. While the window waits for its Pi, the cover says why: for a Pi of this Mac
// whose start the app runs (LocalPi.swift), where its start is; before any start of a named Pi, or in a build that
// starts none, what the directory of Pis says of it (a stopped Pi with Start Pi, or, in a build without a runtime, the
// command that starts it and Copy); for a Pi of the Radius account, that the Pi opening it is signed out of Radius,
// with its Sign In, that it is offline, that Radius does not know (waiting for it), or that it is not in the account.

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
/// or with none under way gets Start Pi, as does one the person stopped or left switched off (after "Stopping Pi…"
/// while its stop runs); a build that carries no runtime says how to start one. A named Pi before any start of it, or
/// in a build that starts none, says what the directory says of its state (`NamedPiLine`): stopped with Start Pi
/// (ERNDL-1220), or with the command that starts it and Copy in a build without a runtime; Reload, which asks it at
/// once, while it does not answer.
struct Cover: View {
	let state: WindowState
	/// Whether the app is moving itself to Applications.
	let moving: Bool
	/// Where the app's start of the Pi is, if the app starts it.
	let local: LocalPiState?
	/// Whether the app can start the Pi: a Pi of this Mac, in a build that carries a runtime.
	let canStart: Bool
	/// Signs in again: the cover's Sign in and Reload.
	let signIn: () -> Void
	/// Shows the page as it is: the cover's Show anyway.
	let showAnyway: () -> Void
	/// Starts the Pi: the cover's Start Pi and Try Again.
	let start: () -> Void
	/// Asks the Pi at once while the window waits for it: the cover's Reload of a Pi that does not answer.
	let askAgain: () -> Void
	/// What the cover says of a Pi the app does not start, if anything.
	var named: NamedPiLine?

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
						Text("Moving \(AppName.display) to Applications…", bundle: .module)
					} else if let local, named == nil || local.saysWhereTheStartIs {
						LocalPiLine(state: local, start: canStart ? start : nil)
					} else if let named {
						NamedLine(line: named, reload: askAgain, start: canStart ? start : nil)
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
	/// Starts the Pi, if the app can: none in a build without a runtime.
	let start: (() -> Void)?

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
		case .attached, .outdated, .started:
			Text("Pi isn't answering.", bundle: .module)
			if let start { Button(String(localized: "Start Pi", bundle: .module), action: start) }
		case .stopping:
			ProgressView().controlSize(.small)
			Text("Stopping Pi…", bundle: .module)
		case .stopped:
			if let start {
				Text("Pi isn't running.", bundle: .module)
				Button(String(localized: "Start Pi", bundle: .module), action: start)
			} else {
				Text("Start a Pi with pi-roam to see it here.", bundle: .module)
			}
		case .failed(let failure):
			Text("Pi didn't start.", bundle: .module)
			Text(verbatim: failure.reason)
				.font(.caption)
				.foregroundStyle(.secondary)
				.textSelection(.enabled)
				.multilineTextAlignment(.center)
				.frame(maxWidth: 480)
			HStack {
				if let start { Button(String(localized: "Try Again", bundle: .module), action: start) }
				if case .roam(_, let log?) = failure {
					Button(String(localized: "Show Log", bundle: .module)) { Self.show(log) }
				}
			}
		case .unavailable:
			Text("Start a Pi with pi-roam to see it here.", bundle: .module)
		}
	}

	/// Opens `log` in Console.
	private static func show(_ log: URL) {
		NSWorkspace.shared.open(
			[log], withApplicationAt: URL(filePath: "/System/Applications/Utilities/Console.app"),
			configuration: NSWorkspace.OpenConfiguration())
	}
}

extension LocalPiState {
	/// Whether the cover of a named Pi says where its start is, rather than what the directory says of the Pi: not
	/// before any start of it (`idle`), nor in a build that starts none (`unavailable`), nor once the person stopped it
	/// (the directory says it is stopped, with Start Pi).
	var saysWhereTheStartIs: Bool {
		switch self {
		case .idle, .unavailable, .stopped: false
		case .checking, .attached, .outdated, .copying, .warming, .starting, .started, .failed, .stopping: true
		}
	}
}

/// What the cover says of a Pi other than the default one while the window waits for it and no start of the app's
/// says where it is, from what the directory of Pis says of it (the words proposals until ERNDL-1213).
enum NamedPiLine: Equatable {
	/// "Starting dev…"
	case starting(name: String)
	/// "dev isn't running.", with Start Pi, or, in a build that starts no Pi, the command that starts it and Copy, if
	/// Pi Roam takes its name.
	case stopped(name: String, command: String?)
	/// "dev isn't answering."
	case notAnswering(name: String)
	/// "dev isn't on this Mac any more.": its source answered without it.
	case gone(name: String)
	/// "studio is offline.": a Pi of the Radius account that Radius lists offline.
	case offline(name: String)
	/// "Waiting for studio…": a Pi of the Radius account whose status Radius does not know (not offline).
	case waiting(name: String)
	/// "studio isn't in your Radius account.": the account answered without it, or no longer has Pi.
	case notInAccount(name: String)
	/// "Signed out of Radius.", with Sign In to Radius… through `signIn`: the account a source lists (`title`) is
	/// signed out.
	case signedOut(title: String, signIn: RadiusSignIn)

	/// What the line says.
	var words: String {
		switch self {
		case .starting(let name): String(localized: "Starting \(name)…", bundle: .module)
		case .stopped(let name, _): String(localized: "\(name) isn't running.", bundle: .module)
		case .notAnswering(let name): String(localized: "\(name) isn't answering.", bundle: .module)
		case .gone(let name): String(localized: "\(name) isn't on this Mac any more.", bundle: .module)
		case .offline(let name): String(localized: "\(name) is offline.", bundle: .module)
		case .waiting(let name): String(localized: "Waiting for \(name)…", bundle: .module)
		case .notInAccount(let name): String(localized: "\(name) isn't in your Radius account.", bundle: .module)
		case .signedOut(let title, _): String(localized: "Signed out of \(title).", bundle: .module)
		}
	}

	/// The cover's Copy: puts `command` on `pasteboard` (the general one, the person's clipboard), alone.
	static func copy(_ command: String, to pasteboard: NSPasteboard) {
		pasteboard.clearContents()
		pasteboard.setString(command, forType: .string)
	}

	/// The line for the Pi `id` names in `directory`.
	///
	/// For a Radius Pi This Mac does not list: its account signed out (a source lists that), offline or waiting for it
	/// (Radius lists it offline, or does not know its status), not in the account (its source answered without it, or
	/// its account no longer has Pi), else none.
	///
	/// For another: none while its state says nothing (running, unknown), or while no source answered without it (none
	/// answered yet, or the last answers failed).
	@MainActor init?(_ id: Pi.ID, in directory: PiDirectory) {
		let found = directory.pi(id)
		// An own Pi of the account that This Mac's Pi registered as is found as This Mac's.
		if case .radius = found?.id ?? id {
			self.init(radius: id, listed: found, in: directory)
			return
		}
		guard let pi = found else {
			let answered = directory.sources.contains { if case .loaded = $0.listing { true } else { false } }
			guard answered else { return nil }
			self = .gone(name: id.name)
			return
		}
		switch pi.state {
		case .starting: self = .starting(name: pi.name)
		case .stopped:
			// The asked Pi's own command; a Radius identity has none, This Mac's Pi it found has.
			self = .stopped(name: pi.name, command: id.command ?? pi.id.command)
		case .notAnswering: self = .notAnswering(name: pi.name)
		case .running, .unknown: return nil
		}
	}

	/// The line for the Radius Pi `id`, listed as `pi` (none: not listed) in `directory`: its account signed out, else
	/// offline or waiting for it (status unknown), else not in the account if its source answered without it, else
	/// none.
	@MainActor private init?(radius id: Pi.ID, listed pi: Pi?, in directory: PiDirectory) {
		let sources = directory.sources.filter { $0.lists(id) }
		for source in sources {
			if case .signedOut(let signIn) = source.listing {
				self = .signedOut(title: source.title, signIn: signIn)
				return
			}
		}
		if let pi {
			switch pi.state {
			case .stopped: self = .offline(name: pi.name)
			case .unknown: self = .waiting(name: pi.name)
			case .running, .starting, .notAnswering: return nil
			}
			return
		}
		let answeredWithout = sources.contains { source in
			switch source.listing {
			case .loaded, .notEnabled: true
			case .loading, .failed, .signedOut, .unavailable: false
			}
		}
		guard answeredWithout else { return nil }
		self = .notInAccount(name: id.name)
	}
}

/// The cover's line about a Pi from what the directory says of it.
private struct NamedLine: View {
	let line: NamedPiLine
	/// The Reload of a Pi that does not answer: the window asks it at once.
	let reload: () -> Void
	/// Starts the Pi, if the app can: the Start Pi of a stopped Pi.
	let start: (() -> Void)?

	var body: some View {
		if case .starting = line { ProgressView().controlSize(.small) }
		Text(line.words)
		if case .stopped = line, let start {
			Button(String(localized: "Start Pi", bundle: .module), action: start)
		} else if case .stopped(_, let command?) = line {
			HStack {
				Text(verbatim: command)
					.font(.body.monospaced())
					.textSelection(.enabled)
				Button(String(localized: "Copy", bundle: .module)) { NamedPiLine.copy(command, to: .general) }
			}
		}
		if case .notAnswering = line {
			Button(String(localized: "Reload", bundle: .module), action: reload)
		}
		if case .signedOut(let title, let signIn) = line {
			Button(String(localized: "Sign In to \(title)…", bundle: .module)) { BrowserSignIn.app(signIn) }
		}
	}
}

extension NSColor {
	/// The page's background (Pi Roam's `--semantic-color-background-canvas`: `pi` tokens, graphite 25 light, graphite
	/// 900 dark), behind the page while it loads.
	static let piPageBackground = NSColor(name: "piPageBackground") { appearance in
		appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
			? NSColor(srgbRed: 0.087, green: 0.087, blue: 0.087, alpha: 1)
			: NSColor(srgbRed: 0.9717, green: 0.9717, blue: 0.9717, alpha: 1)
	}
}
