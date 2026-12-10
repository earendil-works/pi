// The move to Applications at launch (owner, 2026-12-05, ERNDL-1198): the app's own step, before its Pi's first
// start, since where the app runs is the app's, whichever Pis it shows. Run from a read-only volume (its mounted disk
// image, or a path macOS translocated it to), the app asks the person; Move copies it to Applications
// (AppLocation.swift), has the moved app start once this one quit, and quits; Not Now, or a move that failed (said in
// an alert), goes on with the start from where the app is. While the app moves, the windows' covers say so.
import AppKit
import OSLog

@MainActor
@Observable
public final class AppMove {
	/// Whether the app is being copied to Applications.
	private(set) var moving = false

	@ObservationIgnored private let person: Person
	@ObservationIgnored private let folder: () throws -> URL

	/// What the app asks and tells the person, and how it relaunches, apart for the tests.
	struct Person {
		/// Whether to move the app to Applications.
		var offer: @MainActor () -> Bool
		/// That the move failed, and why.
		var tellFailed: @MainActor (String) -> Void
		/// Has the moved app at the first URL start once this one quit, the disk image at the second (if any) ejected.
		var relaunch: @MainActor (URL, URL?) throws -> Void
		/// Quits this app.
		var quit: @MainActor () -> Void
	}

	/// The move, asking `person`, into what `folder` gives (Applications: `/Applications`, else `~/Applications`).
	init(person: Person = .alerts, folder: @escaping () throws -> URL = { try AppLocation.applicationsFolder() }) {
		self.person = person
		self.folder = folder
	}

	public convenience init() {
		self.init(person: .alerts)
	}

	/// At launch: from a read-only volume (`readOnly`), the offer to move the app at `bundle`, and the move; then, unless
	/// the app moved and quits, `start`.
	public func atLaunch(_ bundle: URL, readOnly: Bool, then start: @escaping @MainActor () -> Void) {
		guard readOnly, person.offer() else { return start() }
		moving = true
		Task {
			do {
				let moved = try await AppLocation.move(bundle, into: try folder())
				try person.relaunch(moved, AppLocation.diskImage(of: bundle))
				person.quit()
			} catch {
				Logger(subsystem: "com.earendil.pi", category: "move").error("move: \(String(describing: error), privacy: .public)")
				moving = false
				person.tellFailed(Self.reason(of: error))
				start()
			}
		}
	}

	/// A move's failure as the alert says it.
	private static func reason(of error: any Error) -> String {
		switch error {
		case AppMoveError.running(let app):
			String(
				localized: "Quit the Pi in \(app.deletingLastPathComponent().path(percentEncoded: false)) first.",
				bundle: .module)
		case AppMoveError.copyFailed(let line), AppMoveError.quarantineKept(let line): line
		default: error.localizedDescription
		}
	}
}

extension AppMove.Person {
	/// The app's alerts, and its relaunch from where it was moved.
	static let alerts = AppMove.Person(
		offer: {
			let alert = NSAlert()
			alert.messageText = String(localized: "Move Pi to Applications?", bundle: .module)
			alert.informativeText = String(
				localized:
					"Pi is running from its disk image. In Applications it starts in seconds and stays when the disk image is ejected.",
				bundle: .module)
			alert.addButton(withTitle: String(localized: "Move to Applications", bundle: .module))
			alert.addButton(withTitle: String(localized: "Not Now", bundle: .module))
			return alert.runModal() == .alertFirstButtonReturn
		},
		tellFailed: { reason in
			let alert = NSAlert()
			alert.alertStyle = .warning
			alert.messageText = String(localized: "Pi couldn't be moved to Applications.", bundle: .module)
			alert.informativeText = reason
			alert.runModal()
		},
		relaunch: { app, diskImage in try AppLocation.relaunch(app, ejecting: diskImage) },
		quit: { NSApp.terminate(nil) })
}
