// What the app's updater decides (Updater.swift runs it on Sparkle), as one state machine: a pure function from a state
// and an event to the next state and its effects, as the start's (LocalPiState.swift). Sparkle's delegate calls, the
// reminder's due time and the person's answers come in as events; the effects are the reminder's schedule, its
// question, taking both back, and the install.
//
// An update Sparkle downloaded waits for Quit, or for Restart to Update, which runs the install block Sparkle gave with
// it (as often as asked: a termination cancelled may be tried again). Once it has waited `patience` (Sparkle's
// impatient interval, a week), counted from the moment it became ready, the app asks whether to restart now, and again
// `patience` after each answer, counted from the moment it was given, so a question left open for days is not asked
// again at once. The same update again keeps its schedule and takes the new install block; another one replaces it, its
// schedule and its question, and gets its own. When the update driver ends with an error, the update that waited is
// gone, its schedule and its question too. Each question has a number, so the answer to one taken back never counts for
// a later one. An install runs last among a transition's effects: the next reminder's time is taken from the answer,
// and whatever the install sets off meets the machine with every other effect done.

/// What the updater has for the person now, as the menus show it.
public enum UpdateState: Equatable, Sendable {
	/// No update waits: Sparkle checks on its schedule.
	case noUpdate
	/// An update is downloaded and installs on Quit, or now with Restart to Update.
	case ready
	/// The updater could not start (a broken feed or key in the build): no updates; the reason is in the log.
	case unavailable

	/// What the menus show for `state`.
	init(_ state: UpdateMachine.State) {
		switch state {
		case .noUpdate: self = .noUpdate
		case .ready: self = .ready
		case .unavailable: self = .unavailable
		}
	}
}

/// The install block Sparkle gave with an update: runs the install and opens the app again.
///
/// A class so a block is told apart from another by identity: closures cannot be compared.
final class UpdateInstall: Equatable {
	/// Installs the update.
	let run: () -> Void

	/// The install block `run`.
	init(_ run: @escaping () -> Void) {
		self.run = run
	}

	static func == (lhs: UpdateInstall, rhs: UpdateInstall) -> Bool { lhs === rhs }
}

/// The person's answer to the reminder that an update waits.
enum ReminderAnswer: Equatable {
	/// Restart to Update: install the update now.
	case restart
	/// Later: ask again after another `patience`.
	case later
}

/// The updater's state, its reminder's patience and the number of the questions asked.
struct UpdateMachine: Equatable {
	/// Where the updater is.
	enum State: Equatable {
		/// No update waits.
		case noUpdate
		/// An update waits.
		case ready(WaitingUpdate)
		/// The updater could not start.
		case unavailable
	}

	/// An update that waits: its version (`CFBundleVersion`), its install block and where its reminder is.
	struct WaitingUpdate: Equatable {
		/// The update's version: the same one again keeps its reminder.
		let version: String
		/// The install block Sparkle gave with it last.
		var install: UpdateInstall
		/// Where its reminder is.
		var reminder: Reminder
	}

	/// Where the reminder of the update that waits is.
	enum Reminder: Equatable {
		/// The question is asked once its time came and Pi is the active app: the updater tells `reminderDue`.
		case scheduled
		/// The question `question` is asked: the updater tells its answer.
		case asking(question: Int)
	}

	/// What happened, as the updater tells it.
	enum Event: Equatable {
		/// The updater did not start.
		case startFailed
		/// Sparkle downloaded the update of `version`, which waits for Quit; `install` installs it now.
		case downloaded(version: String, install: UpdateInstall)
		/// The update driver ended with an error.
		case aborted
		/// The reminder's time came, and Pi is the active app.
		case reminderDue
		/// The person answered the question `question`.
		case answered(ReminderAnswer, question: Int)
		/// The person chose Restart to Update in the app menu.
		case restartAsked
	}

	/// What the updater does for a transition.
	enum Effect: Equatable {
		/// Replace the reminder's schedule with one `after` from now, then `reminderDue` once Pi is the active app.
		case remind(after: Duration)
		/// Ask the question `question`, then `answered` with its number.
		case ask(question: Int)
		/// Take back the reminder: its schedule, and its question if one is asked.
		case withdraw
		/// Run `install`.
		case install(UpdateInstall)
	}

	/// Where the updater is.
	private(set) var state = State.noUpdate
	/// How long an update waits before the person is asked, and again after each answer: Sparkle's impatient interval.
	let patience: Duration
	/// The number of the last question asked; none asked yet: 0.
	private var questions = 0

	/// A machine whose reminder waits `patience`.
	init(patience: Duration) {
		self.patience = patience
	}

	/// Takes `event`: the state it leads to, and what the updater does for it.
	///
	/// An event the state does not wait for changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (state, event) {
		case (.noUpdate, .startFailed):
			state = .unavailable
			return []
		case (.noUpdate, .downloaded(let version, let install)):
			state = .ready(WaitingUpdate(version: version, install: install, reminder: .scheduled))
			return [.remind(after: patience)]
		case (.ready(var update), .downloaded(let version, let install)) where version == update.version:
			update.install = install
			state = .ready(update)
			return []
		case (.ready, .downloaded(let version, let install)):
			state = .ready(WaitingUpdate(version: version, install: install, reminder: .scheduled))
			return [.withdraw, .remind(after: patience)]
		case (.ready, .aborted):
			state = .noUpdate
			return [.withdraw]
		case (.ready(let update), .restartAsked):
			return [.install(update.install)]
		case (.ready(var update), .reminderDue):
			guard update.reminder == .scheduled else { return [] }
			questions += 1
			update.reminder = .asking(question: questions)
			state = .ready(update)
			return [.ask(question: questions)]
		case (.ready(var update), .answered(let answer, let question)):
			// An answer to a question taken back counts for nothing.
			guard update.reminder == .asking(question: question) else { return [] }
			update.reminder = .scheduled
			state = .ready(update)
			let next = Effect.remind(after: patience)
			return answer == .restart ? [next, .install(update.install)] : [next]
		default:
			return []
		}
	}
}
