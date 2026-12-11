// The app's own updates, through Sparkle 2 (ERNDL-1383; the macOS part of the Updater, ERNDL-1218). Sparkle reads the
// channel's appcast at `SUFeedURL` every 4 hours and at launch when the last check is older, checks the feed's and the
// update's EdDSA signatures against `SUPublicEDKey`, downloads in the background and installs once the app quits
// (without opening it again), or at once with Restart to Update (opening it again). Its settings are in the app's
// Info.plist (App/Info.plist, values from Config/App.xcconfig); a build with no feed (Debug, a local package) has no
// updater.
//
// The updater is built as `SPUStandardUpdaterController` builds it (Sparkle 2.10.1,
// Sparkle/SPUStandardUpdaterController.m, `_initUpdater`): an `SPUStandardUserDriver` for the host bundle and an
// `SPUUpdater` for the same bundle as host and application, with one object as both delegates. The controller always
// takes the main bundle; here the bundle is given (the app gives `.main`), so the tests can start one from a bundle of
// their own. Where the controller shows a modal alert when its updater fails to start, a feed that is no http(s) URL
// with a host, or a failed start, is logged with the reason and shown as `UpdateState.unavailable`. The feed is always
// the bundle's: a feed left in the user defaults (Sparkle's deprecated override) is never read.
//
// Sparkle's standard windows cover a check started by hand, its progress and errors. A downloaded update opens no
// window over the person's work: it waits as `UpdateState.ready`, offered as Restart to Update, which runs the install
// block Sparkle gave with it (as often as asked: a termination cancelled, by a document that is not saved for example,
// may be tried again). Sparkle then checks no more until the app quits, and never shows the update itself; so once an
// update has waited a week (Sparkle's impatient interval), the app asks, once Pi is the active app, "An update is
// ready. Restart Pi to update?", with Restart to Update and Later (UpdateReminder.swift), and again a week after each
// answer (owner, 2026-12-08). The week counts in this process only: Sparkle's installer installs the update when the
// app ends, however it ends, so no update waits across a launch. Updates Sparkle shows itself on schedule (one that
// needs attention before downloading) come as gentle reminders, in front only when the app was just launched or the Mac
// was idle.
import AppKit
import Observation
import OSLog
import Sparkle
import SwiftUI

/// What the updater has for the person now.
public enum UpdateState: Equatable, Sendable {
	/// No update waits: Sparkle checks on its schedule.
	case noUpdate
	/// An update is downloaded and installs on Quit, or now with Restart to Update.
	case ready
	/// The updater could not start (a broken feed or key in the build): no updates; the reason is in the log.
	case unavailable
}

/// The app's updater: Sparkle's, and what it has for the menus.
@MainActor
@Observable
public final class Updater {
	/// What the updater has for the person now.
	public private(set) var state = UpdateState.noUpdate
	/// Whether Check for Updates… can start a check now: not while a check, a download or a waiting update runs.
	public private(set) var canCheckForUpdates = false

	/// The bundle's feed, the one Sparkle reads (`UpdaterDelegate.feedURLString(for:)`).
	@ObservationIgnored let feed: String
	/// Sparkle's updater.
	@ObservationIgnored let sparkle: SPUUpdater
	/// Kept as the controller keeps it (its `userDriver`), though the updater holds it too.
	@ObservationIgnored private let userDriver: SPUStandardUserDriver
	/// Sparkle's delegates, held here: Sparkle holds them weakly.
	@ObservationIgnored let delegate: UpdaterDelegate
	/// Follows Sparkle's `canCheckForUpdates` into `canCheckForUpdates`.
	@ObservationIgnored private var canCheckObservation: NSKeyValueObservation?
	/// The version of the update that waits (its `CFBundleVersion`), none while none waits.
	@ObservationIgnored private var waiting: String?
	/// What Restart to Update runs: the install block of the update that waits.
	@ObservationIgnored private var install: (() -> Void)?
	/// How long an update waits before the person is asked, and again after each answer: Sparkle's impatient interval.
	@ObservationIgnored private let patience: Duration
	/// What the reminder's waits are measured on: a continuous clock, so a week asleep counts.
	@ObservationIgnored private let clock: any Clock<Duration>
	/// Asks the person whether to restart now (UpdateReminder.swift).
	@ObservationIgnored private let question: any ReminderQuestion
	/// Whether Pi is the active app: the question waits for it.
	@ObservationIgnored private let activation: any Activation
	/// Asks each `patience` while an update waits.
	@ObservationIgnored private(set) var reminder: Task<Void, Never>?

	private static let log = Logger(subsystem: "com.earendil.pi", category: "updater")

	isolated deinit {
		reminder?.cancel()
		question.withdraw()
	}

	/// The updater of `bundle` (the app gives `.main`), not started yet (`start()`): `nil` when its Info.plist has no
	/// feed.
	public convenience init?(bundle: Bundle) {
		self.init(bundle: bundle, clock: ContinuousClock(), question: ReminderAlert(), activation: AppActivation())
	}

	/// The updater of `bundle`, its reminder timed by `clock` and asked through `question` once `activation` says Pi is
	/// the active app.
	init?(bundle: Bundle, clock: any Clock<Duration>, question: any ReminderQuestion, activation: any Activation) {
		guard let feed = bundle.object(forInfoDictionaryKey: "SUFeedURL") as? String, !feed.isEmpty else { return nil }
		self.feed = feed
		self.clock = clock
		self.question = question
		self.activation = activation
		patience = .seconds(SPUUpdaterSettings(hostBundle: bundle).impatientUpdateCheckInterval)
		delegate = UpdaterDelegate()
		userDriver = SPUStandardUserDriver(hostBundle: bundle, delegate: delegate)
		sparkle = SPUUpdater(hostBundle: bundle, applicationBundle: bundle, userDriver: userDriver, delegate: delegate)
		delegate.owner = self
		canCheckObservation = sparkle.observe(\.canCheckForUpdates, options: [.initial, .new]) { [weak self] sparkle, _ in
			// Sparkle changes it on the main thread (SPUUpdater.m: every update cycle runs there).
			MainActor.assumeIsolated { self?.canCheckForUpdates = sparkle.canCheckForUpdates }
		}
	}

	/// Starts Sparkle's updater: its scheduled checks, and Check for Updates…. The app starts it once it knows it stays
	/// where it is (PiAppDelegate.swift): a check from the disk image fails, yet counts as Sparkle's last one (Opus,
	/// review round 15).
	public func start() {
		// Sparkle takes any feed it can make a URL of, and then stops scheduling checks for good: a feed it cannot use
		// would look like an updater with nothing to do.
		guard let url = URL(string: feed), ["http", "https"].contains(url.scheme?.lowercased()), url.host?.isEmpty == false
		else {
			Self.log.error("the updater did not start: the feed \(self.feed, privacy: .public) is no http(s) URL with a host")
			state = .unavailable
			return
		}
		do {
			try sparkle.start()
		} catch {
			Self.log.error("the updater did not start: \(String(describing: error), privacy: .public)")
			state = .unavailable
		}
	}

	/// Checks for updates now, in Sparkle's window.
	public func checkForUpdates() {
		sparkle.checkForUpdates()
	}

	/// Installs the update that waits and opens the app again.
	public func restartToUpdate() {
		install?()
	}

	/// The update `item` is downloaded and waits: Restart to Update runs `install`. The same update again keeps its
	/// week; another one replaces it, its reminder and any question asked for it, and gets its own week (owner,
	/// 2026-12-08). Sparkle does not tell of another while the app takes over the waiting update (it checks no more
	/// until the app quits), but the rule holds without that (Astra and Opus, review round 3).
	fileprivate func waits(_ item: SUAppcastItem, install: @escaping () -> Void) {
		self.install = install
		guard item.versionString != waiting else { return }
		if waiting != nil {
			reminder?.cancel()
			question.withdraw()
		}
		waiting = item.versionString
		state = .ready
		// A local: Swift does not open the stored existential for the generic call.
		let clock = clock
		reminder = remind(on: clock)
	}

	/// Asks `patience` after now, the moment the update became ready (taken here, not when the task first runs: a Mac
	/// asleep in between counts, Astra, review round 2), while Pi is the active app (owner, 2026-12-08), then again
	/// `patience` after each answer, counted from the moment it was given (Astra, review round 3), until cancelled.
	/// Restart to Update asks again too: a quit cancelled (none is today) leaves the update waiting.
	private func remind(on clock: some Clock<Duration>) -> Task<Void, Never> {
		let first = clock.now.advanced(by: patience)
		return Task { [weak self, patience, question, activation] in
			var deadline = first
			while true {
				do {
					try await clock.sleep(until: deadline, tolerance: nil)
					// Checked on the turn that asks: Pi may have become active and left again before this task ran
					// (Astra, review round 3).
					while !activation.isActive { try await activation.activated() }
				} catch {
					return
				}
				// The update may have gone since the clock or the activation woke this task.
				guard !Task.isCancelled else { return }
				let (answer, answeredAt) = await withCheckedContinuation { answered in
					question.ask { answered.resume(returning: ($0, clock.now)) }
				}
				// Gone while asked, the question was withdrawn: its answer is no one's, and must not install an
				// update that came after.
				guard let self, !Task.isCancelled else { return }
				if answer == .restart { restartToUpdate() }
				deadline = answeredAt.advanced(by: patience)
			}
		}
	}

	/// The update driver ended with an error: an update that waited is gone with it (its install block does nothing
	/// any more), and so is its reminder. Other ends (no update found, a failed check) are Sparkle's to log.
	fileprivate func aborted(_ error: any Error) {
		guard state == .ready else { return }
		Self.log.error("the update that waited ended: \(String(describing: error), privacy: .public)")
		install = nil
		waiting = nil
		reminder?.cancel()
		reminder = nil
		question.withdraw()
		state = .noUpdate
	}
}

/// Sparkle's two delegates in one object, as the controller is given them, passing the updater's events to its owner.
@MainActor
final class UpdaterDelegate: NSObject, SPUUpdaterDelegate, SPUStandardUserDriverDelegate {
	weak var owner: Updater?

	/// The bundle's feed, never one left in the user defaults.
	func feedURLString(for updater: SPUUpdater) -> String? {
		owner?.feed
	}

	/// A downloaded update waits for Quit: the app takes over offering it (Restart to Update), with no window.
	func updater(
		_ updater: SPUUpdater, willInstallUpdateOnQuit item: SUAppcastItem,
		immediateInstallationBlock immediateInstallHandler: @escaping () -> Void
	) -> Bool {
		owner?.waits(item, install: immediateInstallHandler)
		// Yes: the install block works only then, and Sparkle pauses its checks until the app quits.
		return true
	}

	/// The update driver ended with an error.
	func updater(_ updater: SPUUpdater, didAbortWithError error: any Error) {
		owner?.aborted(error)
	}

	/// Updates Sparkle shows on schedule come gently: in front only when the app was just launched or the Mac was idle,
	/// else once the person comes back to the app. Nonisolated: unlike `SPUUpdaterDelegate`, Sparkle's user driver
	/// delegate is not bound to the main actor, so its members may not be either.
	nonisolated var supportsGentleScheduledUpdateReminders: Bool { true }
}

/// Check for Updates… after About Pi in the app menu, and Restart to Update while an update waits. Restart to Update is
/// here until the menu bar item offers it (ERNDL-1220).
public struct UpdateCommands: Commands {
	private let updater: Updater?

	/// The app menu's items for `updater`; none without one.
	public init(updater: Updater?) {
		self.updater = updater
	}

	public var body: some Commands {
		CommandGroup(after: .appInfo) {
			if let updater { UpdateMenuItems(updater: updater) }
		}
	}
}

/// The items, a view so they follow the updater's state.
private struct UpdateMenuItems: View {
	let updater: Updater

	var body: some View {
		Button(String(localized: "Check for Updates…", bundle: .module)) { updater.checkForUpdates() }
			.disabled(!updater.canCheckForUpdates)
		if updater.state == .ready {
			Button(String(localized: "Restart to Update", bundle: .module)) { updater.restartToUpdate() }
		}
	}
}
