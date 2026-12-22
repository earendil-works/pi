// The app's starts of the Pis of this Mac (ERNDL-1220; owner-approved, reversing "the app starts only the default Pi"):
// one start (LocalPi.swift) per Pi of This Mac, keyed by its identity, made when first needed and kept for the app's
// run, all from one copy of the runtime (RuntimeCopies.swift, shared with the pi-roam that lists this Mac's Pis). The
// default Pi's start is made with them: the app starts it at launch, and the Radius source and the menu bar's Radius
// sign-in ask its command channel. Another Pi starts only when the person asks (a pick of a Pi that does not run in a
// menu of Pis, `picked`: the switcher, File › New Window for Pi, the Dock's menu, the menu bar item; its switch; its
// window's Start Pi or Try Again), or at a launch at login once they switched it on. A Pi of the Radius account is
// never started by the app, and a build without a runtime (Debug) starts and stops none: its covers keep the command
// that starts a named Pi.
//
// The person switches each Pi of This Mac on and off (ERNDL-1220, the switches of the menu bar item's menu): on starts
// it, as a pick of a Pi that does not run does (`switchOn`, also the cover's Start Pi and Try Again); off stops it
// (`switchOff`: `pi-roam [--pi <name>] stop`). The app remembers each choice in the user defaults (`pisSwitchedOn`, by
// name): a launch starts the default Pi unless the person left it switched off, and a launch at login every Pi left
// switched on (`launched`). The default Pi is on until the person switches it off; another Pi is off until they switch
// it on. The Stop answer to the question whether to keep the Pis running stops every Pi of This Mac that runs (`stop`),
// for now: it changes no choice, so the next launch starts the default Pi again.
//
// The directory of Pis follows every start and stop through `follow` (it refreshes once one ended).

import Foundation

/// The app's starts of this Mac's Pis, one per Pi.
///
/// Observable only so the windows read it from the environment, as the app's other models: nothing of it changes that a
/// view shows (each start is observable itself).
@MainActor
@Observable
public final class LocalPis {
	/// The default Pi's start.
	@ObservationIgnored let defaultPi: LocalPi
	/// Each Pi's start made so far, the default Pi's among them.
	@ObservationIgnored private var starts: [Pi.ID: LocalPi]
	/// Who follows every start's state, in the order they began.
	@ObservationIgnored private var followers: [(id: UUID, handler: @MainActor (Pi.ID, LocalPiState) -> Void)] = []

	/// Makes the start of the Pi `name`.
	@ObservationIgnored private let make: @MainActor (String) -> LocalPi
	/// Where the person's choices are kept.
	@ObservationIgnored private let defaults: UserDefaults

	/// The user default of the person's choices: whether each Pi is switched on, by name.
	static let switchedOnKey = "pisSwitchedOn"

	/// The starts `make` makes for a Pi's name, the default Pi's made now; the person's choices kept in `defaults`.
	init(defaults: UserDefaults, make: @escaping @MainActor (String) -> LocalPi) {
		self.make = make
		self.defaults = defaults
		defaultPi = make(Pi.defaultName)
		starts = [.defaultPi: defaultPi]
		followStart(of: .defaultPi, defaultPi)
	}

	/// The starts of the Pis where Pi Roam keeps them in the app's home folder, from the bundle's payload `payload`,
	/// its copies `copies` (the ones This Mac's pi-roam shares).
	static func forApp(
		payload: URL?, copies: RuntimeCopies,
		serverEnvironment: @escaping @MainActor ([String: String]) -> [String: String]
	) -> LocalPis {
		LocalPis(defaults: .standard) { name in
			LocalPi(
				name: name, dataDirectory: Pi.dataDirectory(of: name, home: .homeDirectory), payload: payload,
				copies: copies, serverEnvironment: serverEnvironment)
		}
	}

	/// Whether the app can start Pis: it carries a runtime (a Debug build does not).
	var canStart: Bool { defaultPi.canStart }

	/// The start of the Pi `id` names, made now if it was not.
	///
	/// One for a Pi of this Mac with a name Pi Roam takes; none for a Radius Pi, which the app never starts.
	func start(of id: Pi.ID) -> LocalPi? {
		if let start = starts[id] { return start }
		guard case .local(let name) = id, Pi.isPiName(name) else { return nil }
		let start = make(name)
		starts[id] = start
		followStart(of: id, start)
		return start
	}

	/// The person picked `pi` in a menu of Pis to show it: a Pi of this Mac that does not run or start is switched on.
	///
	/// As the directory last saw it, and in a build that carries a runtime only. The start asks the Pi's socket first,
	/// so a Pi that runs by now is used as it is.
	func picked(_ pi: Pi) {
		switch pi.state {
		case .running, .starting: return
		case .stopped, .notAnswering, .unknown: switchOn(pi.id)
		}
	}

	/// The person switched the Pi `id` on: remembered, and started, in a build that carries a runtime.
	func switchOn(_ id: Pi.ID) {
		guard canStart, let start = start(of: id) else { return }
		remember(start.name, on: true)
		start.startAsked()
	}

	/// The person switched the Pi `id` off: remembered, and stopped, in a build that carries a runtime.
	func switchOff(_ id: Pi.ID) {
		guard canStart, let start = start(of: id) else { return }
		remember(start.name, on: false)
		start.stopAsked()
	}

	/// Whether the person left the Pi `name` switched on: the default Pi until they switch it off, another once they
	/// switched it on.
	func isSwitchedOn(_ name: String) -> Bool {
		choices[name] ?? (name == Pi.defaultName)
	}

	/// Whether the person left any Pi switched on.
	var anySwitchedOn: Bool { isSwitchedOn(Pi.defaultName) || choices.values.contains(true) }

	/// The app launched, at login (`login`) or not: starts the Pis the person left switched on, at login, else the
	/// default Pi if they did; a default Pi left switched off is stopped.
	func launched(login: Bool) {
		if isSwitchedOn(Pi.defaultName) { defaultPi.startAsked() } else { defaultPi.leftOff() }
		guard login else { return }
		for (name, on) in choices where on && name != Pi.defaultName {
			start(of: .local(name: name))?.startAsked()
		}
	}

	/// Stops each of `pis` that is a Pi of this Mac, all at once, its choice kept: the person's Stop answer; returns
	/// once each stop ended.
	func stop(_ pis: [Pi]) async {
		let stops = pis.compactMap { start(of: $0.id) }
		await withTaskGroup { group in
			for start in stops { group.addTask { await start.stop() } }
		}
	}

	/// The person's choices so far, by name.
	///
	/// A trust boundary: the user defaults may hold anything under the key.
	private var choices: [String: Bool] {
		(defaults.dictionary(forKey: Self.switchedOnKey) ?? [:]).compactMapValues { $0 as? Bool }
	}

	/// Remembers that the person switched the Pi `name` on (`on`) or off.
	private func remember(_ name: String, on: Bool) {
		var choices = choices
		choices[name] = on
		defaults.set(choices, forKey: Self.switchedOnKey)
	}

	/// Calls `handler` with the Pi and its state at each change of state of any start or stop, on the main actor as it
	/// happens, until `unfollow` with the answer.
	func follow(_ handler: @escaping @MainActor (Pi.ID, LocalPiState) -> Void) -> UUID {
		let id = UUID()
		followers.append((id, handler))
		return id
	}

	func unfollow(_ id: UUID) {
		followers.removeAll { $0.id == id }
	}

	/// Passes each change of the state of `start`, the start of the Pi `id`, on to the followers.
	private func followStart(of id: Pi.ID, _ start: LocalPi) {
		_ = start.follow { [weak self] state in
			guard let self else { return }
			for follower in followers { follower.handler(id, state) }
		}
	}
}
