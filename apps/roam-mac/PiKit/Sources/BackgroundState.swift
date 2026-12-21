// Whether the app goes on in the background once its windows are gone, and what becomes of the Pis it leaves running
// (ERNDL-1220), as one explicit state machine: a pure function from a state and an event to the next state and its
// effects, as the start's (LocalPiState.swift). The model (Background.swift) runs the effects and tells their results
// as events.
//
// The Pis run while the person leaves them switched on (LocalPis.swift): the app's windows closing and its quit leave
// them running. What the app does at those moments follows from whether any Pi of This Mac is on (runs, starts, or
// does not answer: `pisOn`):
//
// - **None on**: closing the last window quits the app (`terminate`), and a quit just quits.
// - **Some on**: the app asks "Keep Pi servers running?" (`ask`) when the last window closes and when the person quits
//   (Quit, ⌘Q, in the app menu and in the menu bar item's menu: `quitChosen`; a quit the person did not choose there,
//   as the system's at logout, an update's restart or the move to Applications, is never asked and leaves the Pis
//   running). Keep Running leaves them on: a closed last window leaves the app running with no Dock icon
//   (`dock(false)`, the menu bar item stays), a quit quits. Stop stops every Pi of This Mac that runs (`stopPis`), then
//   the app quits (`terminate`) once they stopped (`pisStopped`). The question's checkbox, Don't ask again, remembers
//   the answer (`question`), which then applies without asking.
//
// In the background, a window opening from the menu bar item, or the app opened again (Finder, Spotlight: `reopened`),
// brings the Dock icon back first (`dock(true)`).
//
// The login item (the app opening at login, starting the Pis left switched on) follows the person's answers only:
// registered when they answer Keep Running, unregistered when they answer Stop (`loginItem`). The question is the
// consent: the app never registers it unasked (owner, 2026-12-17). A launch at login with no Pi left switched on has
// nothing to keep running: it quits.
//
// The app's launch is a step of this table too (`launched`): SwiftUI opens the launch window (the default one, or the
// windows it restored); a launch at login closes them at once and stays in the background (`closeWindows`), any other
// keeps them. SwiftUI's own launch window, not one the app opens: a window the delegate opened at launch through
// `openWindow` lost the menus' keys (⌘Q, ⌘N) while its page had the focus (measured, 2026-12-17). The app opened again
// with no window (`reopened`) is SwiftUI's to answer with the default window, the app back in the Dock first.

/// Where the app is.
enum BackgroundPhase: Equatable {
	/// The app has not finished launching.
	case launching
	/// The app is in the Dock; its windows may be open.
	case windows
	/// The question is asked; what follows the answer is `then`'s.
	case asking(then: AfterAnswer)
	/// The app runs with no Pi window and no Dock icon: the menu bar item is its face.
	case background
	/// The Pis are stopped, the app quits once they stopped.
	case stopping
	/// The app quits itself (`terminate`): it asks nothing more while AppKit ends it, whose quit closes what windows
	/// are left, the question's own too, and so may tell the last window closed again (measured).
	case ending
}

/// What follows the question's answer.
enum AfterAnswer: Equatable {
	/// The last window closed: the app goes on in the background (Keep Running), or stops the Pis and quits (Stop).
	case background
	/// The last window closed, then a window opened from the menu bar item while the question was asked: the app stays
	/// in the Dock with it, the Pis stopped on Stop.
	case windows
	/// The person chose to quit: the app quits, the Pis kept running (Keep Running) or stopped first (Stop).
	case quit
}

/// Whether the app asks before it leaves Pis running.
enum BackgroundQuestion: Equatable {
	/// It asks.
	case ask
	/// The person checked Don't ask again: their answer, keep the Pis running or not, applies without asking.
	case answered(keepRunning: Bool)
}

/// The background's table: where the app is and whether it asks.
struct BackgroundMachine: Equatable {
	/// Where the app is.
	private(set) var phase = BackgroundPhase.launching
	/// Whether the app asks before it leaves Pis running.
	private(set) var question: BackgroundQuestion

	/// The table asking as `question` says.
	init(question: BackgroundQuestion) {
		self.question = question
	}

	/// What happened, as the model tells it.
	enum Event: Equatable {
		/// The app finished launching, SwiftUI's launch window open: at login or not (`login`), with any Pi left
		/// switched on or none (`pisSwitchedOn`).
		case launched(login: Bool, pisSwitchedOn: Bool)
		/// The app's last window closed, with any Pi of This Mac on or none (`pisOn`).
		case lastWindowClosed(pisOn: Bool)
		/// The person chose to quit the app, with any Pi of This Mac on or none (`pisOn`).
		case quitChosen(pisOn: Bool)
		/// The person answered the question: keep the Pis running or not, and whether to be asked again (the checkbox
		/// not checked).
		case answered(keepRunning: Bool, askAgain: Bool)
		/// A Pi window is about to open from the menu bar item.
		case windowOpening
		/// The app was opened again while it runs (the Dock, Finder, Spotlight).
		case reopened
		/// The Pis stopped.
		case pisStopped
	}

	/// What the model does for a transition.
	enum Effect: Equatable {
		/// Close the windows SwiftUI opened at launch.
		case closeWindows
		/// Show the app in the Dock (`true`: a regular app), or not (an accessory app).
		case dock(Bool)
		/// Ask whether to keep the Pis running: `answered`.
		case ask
		/// Register the app to open at login (`true`), or unregister it.
		case loginItem(Bool)
		/// Stop every Pi of This Mac that runs: `pisStopped`.
		case stopPis
		/// Quit the app.
		case terminate
	}

	/// Takes `event`: the state it leads to, and what the model does for it.
	///
	/// An event the phase does not wait for changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (phase, event) {
		case (.launching, .launched(let login, let pisSwitchedOn)):
			guard login else {
				phase = .windows
				return []
			}
			// At login: no window, and an app with nothing to keep running ends.
			return pisSwitchedOn ? background() + [.closeWindows] : end()
		case (.windows, .lastWindowClosed(let pisOn)):
			guard pisOn else { return end() }
			switch question {
			case .ask:
				phase = .asking(then: .background)
				return [.ask]
			case .answered(let keepRunning): return keepRunning ? background() : stop()
			}
		case (.windows, .quitChosen(let pisOn)), (.background, .quitChosen(let pisOn)):
			guard pisOn else { return end() }
			switch question {
			case .ask:
				phase = .asking(then: .quit)
				return [.ask]
			case .answered(let keepRunning): return keepRunning ? end() : stop()
			}
		case (.asking(let then), .answered(let keep, let askAgain)):
			question = askAgain ? .ask : .answered(keepRunning: keep)
			phase = .windows
			switch (then, keep) {
			case (.background, true): return [.loginItem(true)] + background()
			case (.quit, true): return [.loginItem(true)] + end()
			case (.windows, true): return [.loginItem(true)]
			case (.background, false), (.quit, false): return [.loginItem(false)] + stop()
			// The app stays with the window opened meanwhile: the Pis stop, the app does not quit.
			case (.windows, false): return [.loginItem(false), .stopPis]
			}
		case (.asking(then: .background), .windowOpening):
			// Still in the Dock: it leaves only once the answer says so.
			phase = .asking(then: .windows)
			return []
		case (.background, .windowOpening):
			phase = .windows
			return [.dock(true)]
		case (.background, .reopened):
			phase = .windows
			return [.dock(true)]
		case (.stopping, .pisStopped):
			return end()
		default:
			return []
		}
	}

	/// The app quits itself.
	private mutating func end() -> [Effect] {
		phase = .ending
		return [.terminate]
	}

	/// The app goes on in the background, without its Dock icon.
	private mutating func background() -> [Effect] {
		phase = .background
		return [.dock(false)]
	}

	/// The app stops the Pis, then quits.
	private mutating func stop() -> [Effect] {
		phase = .stopping
		return [.stopPis]
	}
}
