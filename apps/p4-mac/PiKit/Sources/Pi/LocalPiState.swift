// How the app gets this Mac's Pi running (ERNDL-1198, part A), as one explicit state machine: a pure function from a
// state and an event to the next state and its effects, as the window's (WindowState.swift). The model (LocalPi.swift)
// runs the effects and tells their results as events.
//
// A start asks the Pi's socket; a running Pi is used as it is (Q8); otherwise the app copies its runtime out of the
// bundle (`copyRuntime`) while it reads the login shell's environment, runs the copy's Node once (ERNDL-1375, decision
// 6: macOS checks a new executable at its first run, 1.6 s, so the start after it takes 0.8 s), and runs the copy's
// `p4 start` in that environment, which waits for a Pi that is starting, leaves a supervisor that still runs in
// charge, and starts one only when there is none. A start runs at launch and when the person asks (the cover's Start
// Pi or Try Again), never by itself later (owner, 2026-12-09, decision 1: over the socket a stop looks like a crash,
// and a stop must stay a stop). One at a time: an ask while one runs is the same start. A bundle without a payload (a
// Debug build) starts nothing. Where the app runs (the move to Applications) is the app's, before its first start
// (AppMove.swift), not the Pi's.
//
// The start is beside the window's table, not in it: that table is shared with the Windows app and pinned by the host
// bridge's conformance traces, and a start is the Pi's, which every window showing it shares (one start, one Try
// Again).

import Foundation

/// Where the start is.
enum LocalPiState: Equatable {
	/// No start asked yet: the app is launching, or first decides or makes its move to Applications (AppMove.swift).
	case idle
	/// The Pi's socket is asked.
	case checking
	/// A running Pi answered: used as it is; nothing was started.
	case attached
	/// The runtime is copied out of the bundle (or found copied), and the login shell's environment read.
	case copying
	/// The copy's Node runs once; `p4 start` runs in `environment` next.
	case warming(RuntimeCopy, environment: [String: String])
	/// The copy's `p4 start` runs.
	case starting
	/// `p4 start` ended: the Pi runs.
	case started
	/// The start failed.
	case failed(LocalPiFailure)
	/// No Pi answered and the app carries no runtime (a Debug build): nothing to start.
	case unavailable

	/// Whether a start is under way: an ask for one now is the same start.
	var isStarting: Bool {
		switch self {
		case .checking, .copying, .warming, .starting: true
		case .idle, .attached, .started, .failed, .unavailable: false
		}
	}
}

/// Why a start failed: the app's own reasons, which the cover says in its words (the details are in the app's log),
/// or p4's, which it shows as p4 said it.
enum LocalPiFailure: Equatable {
	/// The runtime could not be copied out of the bundle.
	case copy
	/// The copy's Node did not run.
	case node
	/// The copy's `p4 start` could not be run at all: the system did not start its process.
	case notSpawned
	/// `p4 start` did not end in time.
	case timedOut
	/// `p4 start` failed: its last line on standard error, if any, and the log that line names, if any.
	case p4(line: String?, log: URL?)
}

extension LocalPiFailure {
	/// Why the start failed, as the cover says it: the app's own reasons in its words, p4's as p4 said it.
	var reason: String {
		switch self {
		case .copy: String(localized: "Pi's files couldn't be set up.", bundle: .module)
		case .node: String(localized: "Pi's Node couldn't run.", bundle: .module)
		case .notSpawned: String(localized: "Pi's start command couldn't be run.", bundle: .module)
		case .timedOut: String(localized: "Pi took too long to start.", bundle: .module)
		case .p4(let line?, _): line
		case .p4(nil, _): String(localized: "Pi stopped while starting, without saying why.", bundle: .module)
		}
	}
}

extension LocalPiState: CustomStringConvertible {
	/// The state as the app's log says it, for whoever develops the app: plain words, not localized.
	var description: String {
		switch self {
		case .idle: "idle"
		case .checking: "checking"
		case .attached: "attached"
		case .copying: "copying"
		case .warming(let copy, _): "warming \(copy.key)"
		case .starting: "starting"
		case .started: "started"
		case .failed(let failure): "failed: \(failure)"
		case .unavailable: "unavailable"
		}
	}
}

/// The start's table: its state and the payload it starts from.
struct LocalPiMachine: Equatable {
	/// Where the start is.
	private(set) var state = LocalPiState.idle
	/// The bundle's payload (`Contents/Resources/runtime/`): a Release build carries one, a Debug build none.
	let payload: URL?

	init(payload: URL?) {
		self.payload = payload
	}

	/// What happened, as the model tells it.
	enum Event: Equatable {
		/// A start is asked for: the app's launch, or the person's Start Pi or Try Again.
		case startAsked
		/// The socket was asked: `answered`, a running Pi answered.
		case asked(answered: Bool)
		/// The runtime's copy is there, and the login shell's environment read.
		case copied(RuntimeCopy, environment: [String: String])
		/// The copy's Node ran once.
		case warmed
		/// `p4 start` ended: the Pi runs.
		case startEnded
		/// A step failed.
		case failed(LocalPiFailure)
	}

	/// What the model does for a transition; each brings its result back as an event.
	enum Effect: Equatable {
		/// Ask the Pi's socket: `asked`.
		case ask
		/// Copy the runtime at `payload` out of the bundle and read the login shell's environment: `copied` or
		/// `failed`.
		case copy(payload: URL)
		/// Run the copy's Node once: `warmed` or `failed`.
		case warm(RuntimeCopy)
		/// Run the copy's `p4 start` in `environment`: `startEnded` or `failed`.
		case start(RuntimeCopy, environment: [String: String])
	}

	/// Takes `event`: the state it leads to, and what the model does for it.
	///
	/// An event the state does not wait for changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (state, event) {
		case (_, .startAsked) where !state.isStarting:
			state = .checking
			return [.ask]
		case (.checking, .asked(let answered)):
			if answered {
				state = .attached
				return []
			}
			guard let payload else {
				state = .unavailable
				return []
			}
			state = .copying
			return [.copy(payload: payload)]
		case (.copying, .copied(let copy, let environment)):
			state = .warming(copy, environment: environment)
			return [.warm(copy)]
		case (.warming(let copy, let environment), .warmed):
			state = .starting
			return [.start(copy, environment: environment)]
		case (.starting, .startEnded):
			state = .started
			return []
		case (.copying, .failed(let failure)), (.warming, .failed(let failure)), (.starting, .failed(let failure)):
			state = .failed(failure)
			return []
		default:
			return []
		}
	}
}
