// Sign In to Radius… (the menus of Pis, PiMenuContent.swift; a waiting window's cover, WindowCover.swift), as p2-mac's
// `signInToRadius`: no window of the app's. The default Pi starts the sign-in (`RadiusSignIn`, RadiusCommands.swift) and
// the app opens Radius's authorize address in the person's browser; Radius sends the browser back to the Pi's own
// callback, which finishes the sign-in. The switcher fills at the directory's next refresh: the app becoming active as
// the person comes back from the browser (PiDirectory.swift). A sign-in that could not start (the default Pi not
// running or not answering, one too old for the browser's way) says so in an alert. A second pick while one is under
// way starts another, as the item stays as it is.

import AppKit
import OSLog

/// Signs the default Pi in to Radius in the person's browser.
@MainActor
struct BrowserSignIn {
	/// Opens an address in the person's browser.
	let open: (URL) -> Void
	/// Shows an alert.
	let show: (NSAlert) -> Void

	/// The app's: the system's browser, the alert modal over the app made active.
	static let app = BrowserSignIn(
		open: { NSWorkspace.shared.open($0) },
		show: { alert in
			NSApp.activate()
			alert.runModal()
		})

	/// Starts the sign-in of `signIn` in the browser, in a task of its own.
	func callAsFunction(_ signIn: RadiusSignIn) {
		Task { await start(signIn) }
	}

	/// Starts the sign-in of `signIn`: its authorize address opened in the browser, else the alert saying why not.
	func start(_ signIn: RadiusSignIn) async {
		do {
			open(try await signIn.start())
		} catch {
			Logger.radius.error("Radius: no sign-in in the browser: \(String(describing: error), privacy: .public)")
			show(Self.alert(for: error))
		}
	}

	/// The alert for a sign-in that could not start with `error`.
	static func alert(for error: any Error) -> NSAlert {
		let alert = NSAlert()
		alert.messageText = String(localized: "Couldn't Sign In to Radius", bundle: .module)
		alert.informativeText = words(for: error)
		return alert
	}

	/// Why a sign-in could not start with `error`, in the person's words.
	static func words(for error: any Error) -> String {
		switch error {
		case CommandChannelError.noPi, CommandChannelError.silent:
			String(localized: "Pi isn't running. Start it, then try again.", bundle: .module)
		case CommandChannelError.starting:
			String(localized: "Pi is starting. Try again in a moment.", bundle: .module)
		default:
			String(
				localized: "This Pi can't sign in to Radius in the browser. Update it, then try again.", bundle: .module
			)
		}
	}
}
