// The move to Applications at launch (owner, 2026-12-05, ERNDL-1198): the app's own step, before its Pi's first
// start, since where the app runs is the app's, whichever Pis it shows. Run from a read-only volume (its mounted disk
// image, or a path macOS translocated it to), the app asks the person; Move copies it to Applications
// (AppLocation.swift), has the moved app start once this one quit, and quits; Not Now, or a move that failed (said in
// an alert), goes on with the start from where the app is. One value, the move's phase, says where it is; while the
// app moves, the windows' covers say so.

import AppKit
import OSLog

/// The app's move to Applications at launch.
@MainActor
@Observable
public final class AppMove {
	/// Where the move is.
	enum Phase: Equatable {
		/// Not decided yet: the app has not finished launching.
		case idle
		/// The person is asked whether to move the app, which runs from a read-only volume.
		case offering
		/// The app stays where it is, unasked: it runs from a writable volume.
		case notNeeded
		/// The person said Not Now: the app stays where it is.
		case declined
		/// The app is copied to Applications.
		case moving
		/// The moved app is to start once this one quit, which it does next.
		case relaunching
		/// The move failed, for `reason` as the person reads it: the app stays where it is.
		case failed(reason: String)

		/// Whether the app is on its way to Applications, which the windows' covers say.
		var isMoving: Bool {
			switch self {
			case .moving, .relaunching: true
			case .idle, .offering, .notNeeded, .declined, .failed: false
			}
		}
	}

	/// Where the move is.
	private(set) var phase = Phase.idle

	@ObservationIgnored private let actions: Actions

	@ObservationIgnored private let folder: @Sendable () throws -> URL

	/// What the move asks and tells the person, and does to the app, apart for the tests.
	struct Actions {
		/// Whether to move the app to Applications.
		var offer: @MainActor () -> Bool
		/// That the move failed, and why.
		var tellFailed: @MainActor (String) -> Void
		/// Has the moved app at the first URL start once this one quit, the disk image at the second (if any) ejected.
		var relaunch: @MainActor (URL, URL?) async throws -> Void
		/// Quits this app.
		var quit: @MainActor () -> Void
	}

	/// The move, through `actions`, into what `folder` gives (Applications: `/Applications`, else `~/Applications`).
	init(
		actions: Actions = .app, folder: @escaping @Sendable () throws -> URL = { try AppLocation.applicationsFolder() }
	) {
		self.actions = actions
		self.folder = folder
	}

	/// The move as the app makes it: its alerts, relaunch and quit, into Applications.
	public convenience init() {
		self.init(actions: .app)
	}

	/// At launch: from a read-only volume (`readOnly`), the offer to move the app at `bundle`, and the move; then,
	/// unless the app moved and quits, `start`.
	func atLaunch(_ bundle: URL, readOnly: Bool, then start: @escaping @MainActor () -> Void) {
		guard readOnly else {
			phase = .notNeeded
			return start()
		}
		phase = .offering
		guard actions.offer() else {
			phase = .declined
			return start()
		}
		phase = .moving
		Task {
			do {
				let (moved, diskImage) = try await Self.move(bundle, into: folder)
				phase = .relaunching
				try await actions.relaunch(moved, diskImage)
				actions.quit()
			} catch {
				Logger.move.error("move: \(String(describing: error), privacy: .public)")
				let reason = error.localizedDescription
				phase = .failed(reason: reason)
				actions.tellFailed(reason)
				start()
			}
		}
	}

	/// Moves the app at `bundle` into what `folder` gives; the moved app and the disk image to eject, if any.
	///
	/// Off the main actor (`@concurrent`): the folder's check and making, the copy and the volume's lookup
	/// block their thread.
	@concurrent private static func move(
		_ bundle: URL, into folder: @Sendable () throws -> URL
	) async throws -> (moved: URL, diskImage: URL?) {
		let moved = try await AppLocation.move(bundle, into: try folder())
		return (moved, AppLocation.diskImage(of: bundle))
	}
}

extension AppMove.Actions {
	/// The app's alerts, its relaunch from where it was moved, and its quit.
	static let app = AppMove.Actions(
		offer: {
			let alert = NSAlert()
			alert.messageText = String(localized: "Move Pi to Applications?", bundle: .module)
			// Over 120 columns: the literal is the string catalog's key, kept whole.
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
		relaunch: { app, diskImage in try await AppLocation.relaunch(app, ejecting: diskImage) },
		quit: { NSApp.terminate(nil) })
}
