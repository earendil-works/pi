// How the app gets this Mac's Pi running (ERNDL-1198, part A), as one explicit state machine: a pure function from a
// state and an event to the next state and its effects, as the window's (WindowState.swift). The model (LocalPi.swift)
// runs the effects and tells their results as events.
//
// At launch the app first looks where it runs: from a read-only volume (its mounted disk image, or a path macOS
// translocated it to) it offers to move itself to Applications and relaunch from there, before it copies anything
// (owner, 2026-12-05). Then a start: the Pi's socket is asked; a running Pi is used as it is (Q8); otherwise the app
// copies its runtime out of the bundle (`copyRuntime`), runs the copy's Node once (ERNDL-1375, decision 6: macOS checks
// a new executable at its first run, 1.6 s, so the start after it takes 0.8 s), and runs the copy's `p4 start`, which
// waits for a Pi that is starting, leaves a supervisor that still runs in charge, and starts one only when there is
// none. A start runs at launch and when the person asks (the cover's Start Pi or Try Again), never by itself later
// (owner, 2026-12-09, decision 1: over the socket a stop looks like a crash, and a stop must stay a stop). One at a
// time: an ask while one runs is the same start. A bundle without a payload (a Debug build) starts nothing.
//
// The start is beside the window's table, not in it: that table is shared with the Windows app and pinned by the host
// bridge's conformance traces, and a start is the Pi's, which every window showing it shares (one start, one Try Again).
import Foundation

/// Where the start is.
enum LocalPiState: Equatable {
	/// Nothing asked yet: the app has not launched.
	case idle
	/// The app asks the person whether to move it to Applications.
	case offeringMove
	/// The app copies itself to Applications.
	case moving
	/// The app was moved: it quits, and the moved one starts.
	case moved
	/// The Pi's socket is asked.
	case checking
	/// A running Pi answered: used as it is; nothing was started.
	case attached
	/// The runtime is copied out of the bundle (or found copied).
	case copying
	/// The copy's Node runs once.
	case warming(RuntimeCopy)
	/// The copy's `p4 start` runs.
	case starting
	/// `p4 start` ended: the Pi runs.
	case started
	/// The start failed: `reason` is one line to show, `log` the log p4 named, if any.
	case failed(reason: String, log: URL?)
	/// No Pi answered and the app carries no runtime (a Debug build): nothing to start.
	case unavailable

	/// Whether a start is under way: an ask for one now is the same start.
	var isStarting: Bool {
		switch self {
		case .offeringMove, .moving, .moved, .checking, .copying, .warming, .starting: true
		case .idle, .attached, .started, .failed, .unavailable: false
		}
	}
}

extension LocalPiState: CustomStringConvertible {
	/// The state as the app's log says it, for whoever develops the app: plain words, not localized.
	var description: String {
		switch self {
		case .idle: "idle"
		case .offeringMove: "offering the move"
		case .moving: "moving"
		case .moved: "moved"
		case .checking: "checking"
		case .attached: "attached"
		case .copying: "copying"
		case .warming(let copy): "warming \(copy.key)"
		case .starting: "starting"
		case .started: "started"
		case .failed(let reason, _): "failed: \(reason)"
		case .unavailable: "unavailable"
		}
	}
}

/// The start's table: its state and the facts it keeps.
struct LocalPiMachine: Equatable {
	/// Where the start is.
	private(set) var state = LocalPiState.idle
	/// Whether the app carries a runtime (`Contents/Resources/runtime/`): a Release build does, a Debug build does not.
	let hasRuntime: Bool

	init(hasRuntime: Bool) {
		self.hasRuntime = hasRuntime
	}

	/// What happened, as the model tells it.
	enum Event: Equatable {
		/// The app launched; `readOnly`: its bundle is on a read-only volume.
		case launched(readOnly: Bool)
		/// The person asked for a start: the cover's Start Pi or Try Again.
		case startAsked
		/// The person's answer to the move: `accepted` to move.
		case moveAnswered(accepted: Bool)
		/// The app was copied to Applications, and its start after this one's end is arranged.
		case moved
		/// The move failed; the app goes on from where it is.
		case moveFailed(reason: String)
		/// The socket was asked: `answered`, a running Pi answered.
		case asked(answered: Bool)
		/// The runtime's copy is there.
		case copied(RuntimeCopy)
		/// The copy's Node ran once.
		case warmed
		/// `p4 start` ended: the Pi runs.
		case startEnded
		/// A step failed: `reason` to show, `log` the log p4 named, if any.
		case failed(reason: String, log: URL?)
	}

	/// What the model does for a transition; each but `quit` and `tellMoveFailed` brings its result back as an event.
	enum Effect: Equatable {
		/// Ask the person whether to move the app to Applications: `moveAnswered`.
		case offerMove
		/// Copy the app to Applications and arrange its start once this one quit: `moved` or `moveFailed`.
		case move
		/// Quit: the moved app starts then.
		case quit
		/// Tell the person why the move failed.
		case tellMoveFailed(reason: String)
		/// Ask the Pi's socket: `asked`.
		case ask
		/// Copy the runtime out of the bundle: `copied` or `failed`.
		case copy
		/// Run the copy's Node once: `warmed` or `failed`.
		case warm(RuntimeCopy)
		/// Run the copy's `p4 start`: `startEnded` or `failed`.
		case start(RuntimeCopy)
	}

	/// Takes `event`: the state it leads to, and what the model does for it. An event the state does not wait for
	/// changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (state, event) {
		case (.idle, .launched(let readOnly)):
			if readOnly {
				state = .offeringMove
				return [.offerMove]
			}
			return check()
		case (.offeringMove, .moveAnswered(let accepted)):
			guard accepted else { return check() }
			state = .moving
			return [.move]
		case (.moving, .moved):
			state = .moved
			return [.quit]
		case (.moving, .moveFailed(let reason)):
			return [.tellMoveFailed(reason: reason)] + check()
		case (.attached, .startAsked), (.started, .startAsked), (.failed, .startAsked), (.unavailable, .startAsked):
			return check()
		case (.checking, .asked(let answered)):
			if answered {
				state = .attached
				return []
			}
			guard hasRuntime else {
				state = .unavailable
				return []
			}
			state = .copying
			return [.copy]
		case (.copying, .copied(let copy)):
			state = .warming(copy)
			return [.warm(copy)]
		case (.warming(let copy), .warmed):
			state = .starting
			return [.start(copy)]
		case (.starting, .startEnded):
			state = .started
			return []
		case (.copying, .failed(let reason, let log)), (.warming, .failed(let reason, let log)),
			(.starting, .failed(let reason, let log)):
			state = .failed(reason: reason, log: log)
			return []
		default:
			return []
		}
	}

	/// A start's first step: the socket is asked.
	private mutating func check() -> [Effect] {
		state = .checking
		return [.ask]
	}
}
