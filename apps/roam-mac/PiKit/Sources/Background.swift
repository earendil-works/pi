// The model that runs the background's table (BackgroundState.swift): whether the app goes on once its windows are
// gone, what becomes of the Pis it leaves running, and what that means for the Dock icon, the login item, the launch
// window, the question and the quit. The app's delegate tells it AppKit's moments (PiAppDelegate.swift: the launch, the
// last window closed, a reopen), the menus the person's Quit, the menu bar item a window opening; it runs the effects
// through its actions, which the tests give their own, and asks them whether any Pi of This Mac is on. Whether to ask,
// and the answer the person gave when they stopped the question, are kept in the user defaults (`askToKeepPiRunning`,
// `keepPiServersRunning`): what a person sets, and what the tests set as a person can (in the arguments domain at
// launch, `-askToKeepPiRunning NO`; with no answer kept, the Pis keep running).
//
// The question is an alert of its own, not a sheet on the closing window: SwiftUI gives a window no say over its close
// (its `NSWindow`'s delegate is SwiftUI's), so the window is gone when the app asks, and the alert offers no Cancel. It
// is a window with no modal session, answering through its buttons (AlertWindow.swift), so the app's work goes on while
// it is open. Its checkbox is AppKit's suppression button.
//
// The login item is the app itself (`SMAppService.mainApp`): at login macOS opens the app with the launch's Apple event
// saying so (`keyAELaunchedAsLogInItem`, read in the delegate). While it is registered, macOS does not also reopen the
// app as one that ran at logout (`disableRelaunchOnLogin`): that launch would say no login, and open the default
// window. When the item waits for the person's approval (turned off in System Settings › Login Items), the menus offer
// to open those settings.

import AppKit
import OSLog
import Observation
import ServiceManagement

/// Whether the app goes on in the background, and what becomes of the Pis it leaves running.
@MainActor
@Observable
public final class Background {
	/// The background's table.
	private(set) var machine: BackgroundMachine
	/// Whether the login item waits for the person's approval in System Settings: read as a menu opens.
	private(set) var loginItemNeedsApproval = false

	/// What the model does.
	struct Actions {
		/// Closes the windows SwiftUI opened at launch.
		var closeWindows: @MainActor () -> Void
		/// Shows the app in the Dock (`true`), or not.
		var dock: @MainActor (Bool) -> Void
		/// Brings the app forward: a click in the menu bar does not.
		var activate: @MainActor () -> Void
		/// Asks whether to keep the Pis running; the answer: keep running, ask again.
		var ask: @MainActor (_ answered: @escaping @MainActor (Bool, Bool) -> Void) -> Void
		/// Quits the app.
		var terminate: @MainActor () -> Void
		/// Whether any Pi of This Mac is on.
		var pisOn: @MainActor () -> Bool
		/// Stops every Pi of This Mac that runs; returns once they stopped.
		var stopPis: @MainActor () async -> Void
		/// The app's login item.
		var loginItem: any LoginItem
	}

	@ObservationIgnored private let actions: Actions
	@ObservationIgnored private let defaults: UserDefaults
	/// The menus' tracking, followed for the model's life.
	@ObservationIgnored private var observers: Observers<Background>?

	/// The user default of whether to ask: off once the person checked the question's checkbox.
	static let askKey = "askToKeepPiRunning"
	/// The user default of the answer the person gave as they checked it: keep the Pis running or not.
	static let answerKey = "keepPiServersRunning"

	/// The model running `actions`, whether to ask kept in `defaults` (asking unless set there; with the question
	/// stopped and no answer kept, the Pis keep running).
	init(actions: Actions, defaults: UserDefaults = .standard) {
		self.actions = actions
		self.defaults = defaults
		// `bool(forKey:)`: a value of the arguments domain is a string ("NO"), which it reads as a person means it.
		let asks = defaults.object(forKey: Self.askKey) == nil || defaults.bool(forKey: Self.askKey)
		let keep = defaults.object(forKey: Self.answerKey) == nil || defaults.bool(forKey: Self.answerKey)
		machine = BackgroundMachine(question: asks ? .ask : .answered(keepRunning: keep))
		let observers = Observers(self)
		observers.observe(.menuDidBeginTracking) { $0.menuOpened() }
		self.observers = observers
	}

	/// The app finished launching, SwiftUI's launch window open: at login (`login`) or not, with any Pi left switched
	/// on (`pisSwitchedOn`) or none.
	func launched(login: Bool, pisSwitchedOn: Bool) {
		actions.loginItem.launched()
		apply(.launched(login: login, pisSwitchedOn: pisSwitchedOn))
	}

	/// The app's last window closed: whether the app quits now (AppKit's
	/// `applicationShouldTerminateAfterLastWindowClosed`).
	func lastWindowClosed() -> Bool {
		let effects = take(.lastWindowClosed(pisOn: actions.pisOn()))
		for effect in effects where effect != .terminate { run(effect) }
		return effects.contains(.terminate)
	}

	/// The person chose to quit (Quit, ⌘Q): asked first while a Pi is on, unless they stopped the question.
	public func quitChosen() {
		apply(.quitChosen(pisOn: actions.pisOn()))
	}

	/// A Pi window is about to open from the menu bar item: the app comes back to the Dock and forward.
	public func windowOpening() {
		apply(.windowOpening)
		actions.activate()
	}

	/// The app was opened again while it runs: back in the Dock from the background, before SwiftUI's own reopen
	/// opens the default window where none is open.
	func reopened() {
		apply(.reopened)
	}

	/// Opens System Settings › Login Items, where the person approves the login item.
	public func openLoginItemsSettings() {
		SMAppService.openSystemSettingsLoginItems()
	}

	/// A menu opens: whether the login item waits for approval is read anew.
	func menuOpened() {
		loginItemNeedsApproval = actions.loginItem.status == .requiresApproval
	}

	/// Moves the table with `event` and runs what it asks for.
	private func apply(_ event: BackgroundMachine.Event) {
		for effect in take(event) { run(effect) }
	}

	/// Moves the table with `event`, keeps whether to ask and the answer, and gives the effects to run.
	private func take(_ event: BackgroundMachine.Event) -> [BackgroundMachine.Effect] {
		let before = machine
		let effects = machine.take(event)
		if machine.phase != before.phase {
			Logger.app.info("background: \(String(describing: self.machine.phase), privacy: .public)")
		}
		if machine.question != before.question {
			switch machine.question {
			case .ask: defaults.set(true, forKey: Self.askKey)
			case .answered(let keepRunning):
				defaults.set(false, forKey: Self.askKey)
				defaults.set(keepRunning, forKey: Self.answerKey)
			}
		}
		return effects
	}

	private func run(_ effect: BackgroundMachine.Effect) {
		switch effect {
		case .closeWindows: actions.closeWindows()
		case .dock(let shown): actions.dock(shown)
		case .ask:
			actions.ask { [weak self] keep, askAgain in self?.apply(.answered(keepRunning: keep, askAgain: askAgain)) }
		case .loginItem(let registered):
			actions.loginItem.set(registered: registered)
			menuOpened()
		case .terminate: actions.terminate()
		case .stopPis:
			Task {
				await actions.stopPis()
				apply(.pisStopped)
			}
		}
	}
}

extension Background.Actions {
	/// The app's own: AppKit's windows, Dock, activation and quit, the alert, the Pis of This Mac that `directory`
	/// lists, stopped through `localPis`, the app's login item.
	static func app(directory: PiDirectory, localPis: LocalPis) -> Self {
		Self(
			// The windows a person uses: the menu bar item's and the alerts' cannot become main.
			closeWindows: { for window in NSApp.windows where window.canBecomeMain { window.close() } },
			dock: { NSApp.setActivationPolicy($0 ? .regular : .accessory) },
			activate: { NSApp.activate() },
			ask: { BackgroundAlert.ask($0) },
			terminate: { NSApp.terminate(nil) },
			pisOn: { !directory.onHere.isEmpty },
			stopPis: { await localPis.stop(directory.onHere) },
			loginItem: MainAppLoginItem())
	}
}

/// `SMAppService.Status`, for the login item and the app's pi-env service (PiEnv/PiEnvService.swift).
enum ServiceStatus: Equatable, Sendable {
	case notRegistered
	case enabled
	/// Turned off by the person in System Settings.
	case requiresApproval
	/// Also an agent before its first registration.
	case notFound

	init(_ status: SMAppService.Status) {
		switch status {
		case .notRegistered: self = .notRegistered
		case .enabled: self = .enabled
		case .requiresApproval: self = .requiresApproval
		case .notFound: self = .notFound
		@unknown default: self = .notFound
		}
	}
}

/// The app's login item, which the tests replace: no test registers the app.
@MainActor
protocol LoginItem {
	/// Where it stands.
	var status: ServiceStatus { get }
	/// Registers it (`registered`) or unregisters it; a failure is logged.
	func set(registered: Bool)
	/// The app launched: while registered, macOS does not reopen the app at login as one that ran at logout.
	func launched()
}

/// The app itself as its login item (`SMAppService.mainApp`).
///
/// AppKit's relaunch at login is turned off while the item is registered and on again once it is not; AppKit throws on
/// an `enableRelaunchOnLogin` without a `disableRelaunchOnLogin` before it (measured), so the item keeps whether it
/// turned it off.
@MainActor
final class MainAppLoginItem: LoginItem {
	/// Whether it turned AppKit's relaunch at login off.
	private var relaunchOff = false

	var status: ServiceStatus { ServiceStatus(SMAppService.mainApp.status) }

	func set(registered: Bool) {
		do {
			if registered {
				if SMAppService.mainApp.status != .enabled { try SMAppService.mainApp.register() }
				turnRelaunchOff()
			} else {
				// Only one that is registered: unregistering any other fails (`notFound`: measured).
				if [.enabled, .requiresApproval].contains(SMAppService.mainApp.status) {
					try SMAppService.mainApp.unregister()
				}
				if relaunchOff {
					NSApp.enableRelaunchOnLogin()
					relaunchOff = false
				}
			}
		} catch {
			let why = String(describing: error)
			let done = registered ? "registered" : "unregistered"
			Logger.app.error(
				"background: the login item was not \(done, privacy: .public): \(why, privacy: .public)")
		}
	}

	func launched() {
		if SMAppService.mainApp.status == .enabled { turnRelaunchOff() }
	}

	/// Turns AppKit's relaunch at login off, once.
	private func turnRelaunchOff() {
		guard !relaunchOff else { return }
		NSApp.disableRelaunchOnLogin()
		relaunchOff = true
	}
}

/// The question as an alert of its own: "Keep Pi servers running?", Keep Running (Return) or Stop, and the checkbox
/// that stops the asking.
@MainActor
enum BackgroundAlert {
	/// The app's one window for the question.
	private static let window = AlertWindow()

	/// The question's alert: Keep Running first (Return, as NSAlert gives its first button), Stop second, and the
	/// checkbox.
	static func alert() -> NSAlert {
		let alert = NSAlert()
		alert.messageText = String(localized: "Keep Pi servers running?", bundle: .module)
		alert.informativeText = String(
			localized: "Your agents keep working, and you can reach your Pis from your other devices.", bundle: .module)
		alert.addButton(withTitle: String(localized: "Keep Running", bundle: .module))
		alert.addButton(withTitle: String(localized: "Stop", bundle: .module))
		alert.showsSuppressionButton = true
		alert.suppressionButton?.title = String(localized: "Don't ask again", bundle: .module)
		return alert
	}

	/// Asks; `answered` gets keep running and ask again the moment the person answers.
	///
	/// A question asked while one is shown is that one.
	static func ask(_ answered: @escaping @MainActor (Bool, Bool) -> Void) {
		window.show(alert()) { response, suppressed in answered(response == .alertFirstButtonReturn, !suppressed) }
	}
}
