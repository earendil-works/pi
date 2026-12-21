// The model of the menu bar item's Radius account: it runs the account's table (RadiusAccountSignInState.swift) over
// the default Pi's command channel (`radius-status`, `radius-logout`, RadiusCommands.swift) and tells the answers as
// its events. The menu bar item's menu (MenuBarItem.swift) reads it and tells it what the person does; it follows the
// app becoming active and every menu's opening itself, as the directory of Pis does (AppKit tells no more than that a
// menu began tracking), and the default Pi's coming up, which the delegate tells it. Its sign-in is the browser's
// (`signIn`, BrowserSignIn.swift). The sign-out asks the person first, through `confirmSignOut` (an alert,
// SignOutAlert.swift: it disconnects the default Pi's Radius models, machines and remote access).

import Foundation
import OSLog

/// The default Pi's Radius account, for the menu bar item.
@MainActor
@Observable
public final class RadiusAccountSignIn {
	/// The account's table.
	private(set) var machine = RadiusAccountSignInMachine()

	/// The default Pi's account as the menu shows it.
	var account: RadiusAccountSignInMachine.Account { machine.account }

	/// The default Pi's command channel.
	@ObservationIgnored private let channel: CommandChannel
	/// Asks the person whether to sign out; the answer: sign out.
	@ObservationIgnored private let confirmSignOut: @MainActor (_ answered: @escaping @MainActor (Bool) -> Void) -> Void
	/// The app's activation and the menus' tracking, followed for the model's life.
	@ObservationIgnored private var observers: Observers<RadiusAccountSignIn>?

	/// The account of the default Pi whose channel is `channel`, the sign-out confirmed through `confirmSignOut`.
	init(
		channel: CommandChannel,
		confirmSignOut: @escaping @MainActor (_ answered: @escaping @MainActor (Bool) -> Void) -> Void
	) {
		self.channel = channel
		self.confirmSignOut = confirmSignOut
		let observers = Observers(self)
		observers.observe(.didBecomeActive) { $0.apply(.statusAsked) }
		observers.observe(.menuDidBeginTracking) { $0.apply(.statusAsked) }
		self.observers = observers
	}

	/// The default Pi's sign-in in the person's browser: Sign In to Radius….
	var signIn: RadiusSignIn { RadiusSignIn(channel: channel) }

	/// The default Pi came up (the app attached to it or started it): its sign-in is read, so the menus have it before
	/// the first opens (a menu whose items change while a person, or XCUIAutomation, finds one loses track of it).
	func defaultPiCameUp() {
		apply(.statusAsked)
	}

	/// Sign Out of Radius: once the person confirmed it.
	func signOut() {
		confirmSignOut { [weak self] confirmed in
			if confirmed { self?.apply(.signOutConfirmed) }
		}
	}

	/// Moves the table with `event` and runs what it asks for.
	private func apply(_ event: RadiusAccountSignInMachine.Event) {
		for effect in machine.take(event) { run(effect) }
	}

	private func run(_ effect: RadiusAccountSignInMachine.Effect) {
		switch effect {
		case .read: ask("radius-status") { .read($0) }
		case .logout: ask("radius-logout") { .logoutAnswered($0) }
		}
	}

	/// Runs the sign-in command `name` and tells its answer as the event `answered` makes of it.
	private func ask(_ name: String, _ answered: @escaping (RadiusAccountAnswer) -> RadiusAccountSignInMachine.Event) {
		let channel = channel
		Task {
			let answer: RadiusAccountAnswer
			do {
				answer = .state(try await channel.radiusAccount(name))
			} catch {
				Logger.radius.error(
					"radius: \(name, privacy: .public) failed: \(String(describing: error), privacy: .public)")
				answer = .failed
			}
			apply(answered(answer))
		}
	}
}
