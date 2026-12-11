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
// window over the person's work: it waits as `UpdateState.ready`, offered as Restart to Update in the app menu
// (UpdateCommands.swift). Sparkle then checks no more until the app quits, and never shows the update itself; so the
// app reminds the person of it once it has waited a week, while Pi is the active app (UpdateReminder.swift). When to
// ask, what an answer, another update or an abort does, is the updater's state machine (UpdateMachine.swift); here
// Sparkle's delegate calls become its events and its effects become Sparkle's install block, the reminder's schedule
// on the injected clock and the question. The week counts in this process only: Sparkle's installer installs the
// update when the app ends, however it ends, so no update waits across a launch. Updates Sparkle shows itself on
// schedule (one that needs attention before downloading) come as gentle reminders, in front only when the app was
// just launched or the Mac was idle.

import AppKit
import OSLog
import Observation
import Sparkle

/// The app's updater: Sparkle's, and what it has for the menus.
@MainActor
@Observable
public final class Updater {
	/// What the updater has for the person now.
	public var state: UpdateState { UpdateState(machine.state) }
	/// Whether Check for Updates… can start a check now: not while a check, a download or a waiting update runs.
	public private(set) var canCheckForUpdates = false

	/// What the updater decides: the update that waits and its reminder.
	private var machine: UpdateMachine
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
	/// What the reminder's waits are measured on: a continuous clock, so a week asleep counts.
	@ObservationIgnored private let clock: any Clock<Duration>
	/// Asks the person whether to restart now (UpdateReminder.swift).
	@ObservationIgnored private let question: any ReminderQuestion
	/// Whether Pi is the active app: the question waits for it.
	@ObservationIgnored private let activation: any Activation
	/// The reminder's schedule: waits for its time and for Pi to be the active app, then tells `reminderDue`.
	@ObservationIgnored private(set) var reminder: Task<Void, Never>?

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
		machine = UpdateMachine(
			patience: .seconds(SPUUpdaterSettings(hostBundle: bundle).impatientUpdateCheckInterval))
		delegate = UpdaterDelegate()
		userDriver = SPUStandardUserDriver(hostBundle: bundle, delegate: delegate)
		sparkle = SPUUpdater(hostBundle: bundle, applicationBundle: bundle, userDriver: userDriver, delegate: delegate)
		delegate.owner = self
		canCheckObservation = sparkle.observe(\.canCheckForUpdates, options: [.initial, .new]) {
			[weak self] sparkle, _ in
			// Sparkle changes it on the main thread (SPUUpdater.m: every update cycle runs there).
			MainActor.assumeIsolated { self?.canCheckForUpdates = sparkle.canCheckForUpdates }
		}
	}

	/// Starts Sparkle's updater: its scheduled checks, and Check for Updates….
	///
	/// The app starts it once it knows it stays where it is (PiAppDelegate.swift): a check from the disk image fails,
	/// yet counts as Sparkle's last one.
	public func start() {
		// Sparkle takes any feed it can make a URL of, and then stops scheduling checks for good: a feed it cannot use
		// would look like an updater with nothing to do.
		guard let url = URL(string: feed), ["http", "https"].contains(url.scheme?.lowercased()),
			url.host?.isEmpty == false
		else {
			Logger.updater.error(
				"the updater did not start: the feed \(self.feed, privacy: .public) is no http(s) URL with a host")
			apply(.startFailed)
			return
		}
		do {
			try sparkle.start()
		} catch {
			Logger.updater.error("the updater did not start: \(String(describing: error), privacy: .public)")
			apply(.startFailed)
		}
	}

	/// Checks for updates now, in Sparkle's window.
	public func checkForUpdates() {
		sparkle.checkForUpdates()
	}

	/// Installs the update that waits and opens the app again.
	public func restartToUpdate() {
		apply(.restartAsked)
	}

	/// The update `item` is downloaded and waits: Restart to Update runs `install`.
	fileprivate func waits(_ item: SUAppcastItem, install: @escaping () -> Void) {
		apply(.downloaded(version: item.versionString, install: UpdateInstall(install)))
	}

	/// The update driver ended with an error: an update that waited is gone with it (its install block does nothing
	/// any more), and so is its reminder.
	///
	/// Other ends (no update found, a failed check) are Sparkle's to log.
	fileprivate func aborted(_ error: any Error) {
		if case .ready = machine.state {
			Logger.updater.error("the update that waited ended: \(String(describing: error), privacy: .public)")
		}
		apply(.aborted)
	}

	/// Moves the machine with `event` and runs what it asks for.
	///
	/// An effect may bring an event back at once (a question taken back answers Later): the machine has moved on by
	/// then, so that event meets the new state.
	private func apply(_ event: UpdateMachine.Event) {
		for effect in machine.take(event) { run(effect) }
	}

	/// Runs what `effect` asks for.
	private func run(_ effect: UpdateMachine.Effect) {
		switch effect {
		case .remind(let wait):
			// The effect replaces any reminder: one schedule at a time.
			reminder?.cancel()
			// A local: Swift does not open the stored existential for the generic call.
			let clock = clock
			reminder = remind(after: wait, on: clock)
		case .ask(let number):
			question.ask { [weak self] answer in self?.apply(.answered(answer, question: number)) }
		case .withdraw:
			reminder?.cancel()
			reminder = nil
			question.withdraw()
		case .install(let install):
			install.run()
		}
	}

	/// Waits until `wait` after now (taken here, not when the task first runs: a Mac asleep in between counts), then
	/// until Pi is the active app, and tells `reminderDue`; nothing once cancelled.
	private func remind(after wait: Duration, on clock: some Clock<Duration>) -> Task<Void, Never> {
		let deadline = clock.now.advanced(by: wait)
		return Task { [weak self, activation] in
			do {
				try await clock.sleep(until: deadline, tolerance: nil)
				// Checked on the turn that asks: Pi may have become active and left again before this task ran.
				while !activation.isActive { try await activation.activated() }
			} catch {
				return
			}
			// The update may have gone since the clock or the activation woke this task.
			guard !Task.isCancelled else { return }
			self?.apply(.reminderDue)
		}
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
	/// else once the person comes back to the app.
	///
	/// Nonisolated: unlike `SPUUpdaterDelegate`, Sparkle's user driver delegate is not bound to the main actor, so its
	/// members may not be either.
	nonisolated var supportsGentleScheduledUpdateReminders: Bool { true }
}
