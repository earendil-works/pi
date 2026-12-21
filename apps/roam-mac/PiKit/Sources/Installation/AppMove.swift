// The move to Applications at launch (owner, 2026-12-05, ERNDL-1198): the app's own step, before its Pi's first start,
// since where the app runs is the app's, whichever Pis it shows. Run from a read-only volume (its mounted disk image,
// or a path macOS translocated it to), the app asks the person; Move copies it to Applications (AppLocation.swift), has
// the moved app start once this one quit (Relaunch.swift), and quits; Not Now, or a move that failed (said in an
// alert), stays where the app is. One value, the move's phase, says where it is; while the app moves, the windows'
// covers say so. Once the app stays, what the launch does next is the app delegate's (PiAppDelegate.swift).

import AppKit
import OSLog

/// The app's move to Applications at launch.
@MainActor
@Observable
public final class AppMove {
	/// Where the move is.
	enum Phase: Equatable {
		/// Not decided yet: the app has not finished launching, or the person is asked whether to move it.
		case idle
		/// The app is copied to Applications.
		case moving
		/// The moved app is to start once this one quit, which it does next.
		case relaunching
		/// The app stays where it is, for `stay`.
		case staying(Stay)

		/// Whether the app is on its way to Applications, which the windows' covers say.
		var isMoving: Bool {
			switch self {
			case .moving, .relaunching: true
			case .idle, .staying: false
			}
		}
	}

	/// Why the app stays where it is.
	enum Stay: Equatable {
		/// Unasked: it runs from a writable volume.
		case notNeeded
		/// The person said Not Now.
		case declined
		/// The move failed, as `failure` says.
		case failed(Failure)
	}

	/// How the move failed.
	enum Failure: Equatable {
		/// The app could not be copied to Applications, for `reason` as the person reads it.
		case move(reason: String)
		/// The app is in Applications now, but its start from there once this one quit could not be arranged.
		case relaunch
	}

	/// Where the move is.
	private(set) var phase = Phase.idle

	@ObservationIgnored private let actions: Actions

	@ObservationIgnored private let folder: @Sendable () throws -> URL

	/// What the move asks and tells the person, and does to the app, apart for the tests.
	struct Actions {
		/// Whether to move the app to Applications.
		var offer: @MainActor () -> Bool
		/// That the move failed, and how.
		var tellFailed: @MainActor (Failure) -> Void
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

	/// At launch: from a read-only volume (`readOnly`), the offer to move the app at `bundle`, and the move; then,
	/// unless the app moved and quits, `goOn` with why the app stays where it is.
	func atLaunch(_ bundle: URL, readOnly: Bool, then goOn: @escaping @MainActor (Stay) -> Void) {
		guard readOnly else { return stay(.notNeeded, then: goOn) }
		guard actions.offer() else { return stay(.declined, then: goOn) }
		phase = .moving
		Task {
			let copy: (moved: URL, diskImage: URL?)
			do {
				copy = try await Self.move(bundle, into: folder)
			} catch {
				Logger.app.error("move: \(String(describing: error), privacy: .public)")
				return stay(.failed(.move(reason: error.localizedDescription)), then: goOn)
			}
			phase = .relaunching
			do {
				try await actions.relaunch(copy.moved, copy.diskImage)
			} catch {
				Logger.app.error("relaunch: \(String(describing: error), privacy: .public)")
				return stay(.failed(.relaunch), then: goOn)
			}
			actions.quit()
		}
	}

	/// The app stays where it is, for `stay`: a failed move is told, then the launch goes on (`goOn`).
	private func stay(_ stay: Stay, then goOn: @MainActor (Stay) -> Void) {
		phase = .staying(stay)
		if case .failed(let failure) = stay { actions.tellFailed(failure) }
		goOn(stay)
	}

	/// Moves the app at `bundle` into what `folder` gives; the moved app and the disk image to eject, if any.
	///
	/// Off the main actor (`@concurrent`): the folder's check and making, the copy and the volume's lookup
	/// block their thread.
	@concurrent private static func move(
		_ bundle: URL, into folder: @Sendable () throws -> URL
	) async throws -> (moved: URL, diskImage: URL?) {
		let moved = try await AppLocation.move(bundle, into: try folder(), isRunning: isRunning)
		return (moved, AppLocation.diskImage(of: bundle))
	}

	/// Whether an app runs from `app`.
	///
	/// It reads `NSWorkspace.runningApplications` off the main thread, which the SDK documents as thread-safe.
	nonisolated private static func isRunning(_ app: URL) -> Bool {
		let path = app.standardizedFileURL.path
		return NSWorkspace.shared.runningApplications.contains { $0.bundleURL?.standardizedFileURL.path == path }
	}
}

extension AppMove.Failure {
	/// The heading of the alert that says the failure.
	var title: String {
		switch self {
		case .move: String(localized: "\(AppName.display) couldn't be moved to Applications.", bundle: .module)
		case .relaunch:
			String(
				localized: "\(AppName.display) was moved to Applications, but couldn't reopen automatically.",
				bundle: .module)
		}
	}

	/// What the alert says below its heading: why the move failed, or what the person does next.
	var detail: String {
		switch self {
		case .move(let reason): reason
		case .relaunch:
			String(
				localized:
					"\(AppName.display) keeps running from where it is now. Next time, open \(AppName.display) from Applications.",
				bundle: .module)
		}
	}
}

extension AppMove.Actions {
	/// The app's alerts, its relaunch from where it was moved, and its quit.
	static let app = AppMove.Actions(
		offer: {
			let alert = NSAlert()
			alert.messageText = String(localized: "Move \(AppName.display) to Applications?", bundle: .module)
			// Over 120 columns: the literal is the string catalog's key, kept whole.
			alert.informativeText = String(
				localized:
					"\(AppName.display) is running from its disk image. In Applications it starts in seconds and stays when the disk image is ejected.",
				bundle: .module)
			alert.addButton(withTitle: String(localized: "Move to Applications", bundle: .module))
			alert.addButton(withTitle: String(localized: "Not Now", bundle: .module))
			return alert.runModal() == .alertFirstButtonReturn
		},
		tellFailed: { failure in
			let alert = NSAlert()
			alert.alertStyle = .warning
			alert.messageText = failure.title
			alert.informativeText = failure.detail
			alert.runModal()
		},
		relaunch: { app, diskImage in try await Relaunch.arrange(app, ejecting: diskImage) },
		quit: { NSApp.terminate(nil) })
}
