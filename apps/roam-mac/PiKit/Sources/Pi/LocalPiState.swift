// How the app gets a Pi of this Mac running (ERNDL-1198, part A; every Pi of This Mac since ERNDL-1220), as one
// explicit state machine per Pi: a pure function from a state and an event to the next state and its effects, as the
// window's (WindowState.swift). The model (LocalPi.swift) runs the effects and tells their results as events.
//
// A start asks the Pi's socket; a running Pi is used as it is (Q8); otherwise the app copies its runtime out of the
// bundle (`copyRuntime`) while it reads the login shell's environment, runs the copy's Node once (ERNDL-1375, decision
// 6: macOS checks a new executable at its first run, 1.6 s, so the start after it takes 0.8 s), and runs the copy's
// `pi-roam start` in that environment, which waits for a Pi that is starting, leaves a supervisor that still runs in
// charge, and starts one only when there is none. A start runs at launch (the Pis the person left switched on,
// LocalPis.swift) and when the person asks (a pick of a Pi in a menu, its switch, the cover's Start Pi or Try Again),
// never by itself later (owner, 2026-12-09, decision 1: over the socket a stop looks like a crash, and a stop must stay
// a stop). One at a time: an ask while one runs is the same start. A bundle without a payload (a Debug build) starts
// nothing. Where the app runs (the move to Applications) is the app's, before its first start (AppMove.swift), not the
// Pi's.
//
// The start is beside the window's table, not in it: that table is shared with the Windows app and pinned by the host
// bridge's conformance traces, and a start is the Pi's, which every window showing it shares (one start, one Try
// Again).
//
// The person also stops a Pi of this Mac from the app (ERNDL-1220: its switch in the menu bar item's menu, the Stop
// answer to the question whether to keep the Pis running, BackgroundState.swift): the copy's `pi-roam [--pi <name>]
// stop` (`stopAsked`, `stopping`), after which the Pi is `stopped` whatever the stop said (a failed stop is logged, and
// the directory of Pis says whether the Pi still runs). A stop is asked of a settled start only, and a start of a
// stopping Pi waits for the person's next ask; a bundle without a payload stops nothing, as it starts nothing. A Pi the
// person left switched off is `stopped` from the app's launch (`leftOff`), so its cover offers Start Pi.
//
// An update of the app leaves the Pi running from the runtime before it (Updater.swift), so a running Pi used as it is
// is compared with the bundle's build (`compare`): one the app started from an older build is `outdated`. It is used all
// the same, and restarted only when the person says so (`restartAsked`; ServerUpdate.swift asks): the copy's `pi-roam
// restart`, through the start's steps, which stops the old one only once the new one is copied and its Node ran, and only
// if the one that runs by then is still an older build's (LocalPi.swift; `gone` when none runs: it stays stopped).
//
// The directory of Pis tells each Pi it lists (`seen`), and a running one is compared again: so a named Pi the app was
// never asked to start is found too, an older one `pi-roam start` waited for, one a failed restart left running, and an
// outdated one someone else restarted or stopped is outdated no more. A stopped Pi is not compared: its listing may be
// from before the stop.

import Foundation

/// Where the start is.
enum LocalPiState: Equatable {
	/// No start asked yet: the app is launching, or first decides or makes its move to Applications (AppMove.swift).
	case idle
	/// The Pi's socket is asked.
	case checking
	/// A running Pi answered: used as it is; nothing was started.
	case attached
	/// A running Pi is used as it is, and it runs an older build than the app's: it waits for the person's restart.
	case outdated
	/// The runtime is copied out of the bundle (or found copied), and the login shell's environment read.
	case copying
	/// The copy's Node runs once; `pi-roam start` runs in `environment` next.
	case warming(RuntimeCopy, environment: [String: String])
	/// The copy's `pi-roam start` runs, or its `pi-roam restart`.
	case starting
	/// `pi-roam start` or `pi-roam restart` ended: the Pi runs.
	case started
	/// The start failed.
	case failed(LocalPiFailure)
	/// No Pi answered and the app carries no runtime (a Debug build): nothing to start.
	case unavailable
	/// The copy's `pi-roam stop` runs.
	case stopping
	/// The person stopped the Pi (`pi-roam stop` ended, or failed: logged), or left it switched off at the app's
	/// launch.
	case stopped

	/// Whether a start is under way: an ask for one now is the same start.
	var isStarting: Bool {
		switch self {
		case .checking, .copying, .warming, .starting: true
		case .idle, .attached, .outdated, .started, .failed, .unavailable, .stopping, .stopped: false
		}
	}

	/// Whether a running Pi is compared with the app's build in it: a settled state of a Pi the person did not stop.
	var isCompared: Bool {
		switch self {
		case .idle, .attached, .outdated, .started, .failed: true
		case .checking, .copying, .warming, .starting, .unavailable, .stopping, .stopped: false
		}
	}

	/// Whether a start or a stop is under way: the menu bar item's switch waits for it.
	var isBusy: Bool { isStarting || self == .stopping }
}

/// Why a start failed: the app's own reasons, which the cover says in its words (the details are in the app's log),
/// or Pi Roam's, which it shows as Pi Roam said it.
enum LocalPiFailure: Equatable {
	/// The runtime could not be copied out of the bundle.
	case copy
	/// The copy's Node did not run.
	case node
	/// The copy's `pi-roam start` could not be run at all: the system did not start its process.
	case notSpawned
	/// `pi-roam start` did not end in time.
	case timedOut
	/// The Pi to restart did not say who runs it: it is left as it is.
	case notAnswering
	/// `pi-roam start` failed: its last line on standard error, if any, and the log that line names, if any.
	case roam(line: String?, log: URL?)
}

extension LocalPiFailure {
	/// Why the start failed, as the cover says it: the app's own reasons in its words, Pi Roam's as Pi Roam said it.
	var reason: String {
		switch self {
		case .copy: String(localized: "Pi's files couldn't be set up.", bundle: .module)
		case .node: String(localized: "Pi's Node couldn't run.", bundle: .module)
		case .notSpawned: String(localized: "Pi's start command couldn't be run.", bundle: .module)
		case .timedOut: String(localized: "Pi took too long to start.", bundle: .module)
		case .notAnswering: String(localized: "Pi isn't answering.", bundle: .module)
		case .roam(let line?, _): line
		case .roam(nil, _): String(localized: "Pi stopped while starting, without saying why.", bundle: .module)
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
		case .outdated: "outdated"
		case .copying: "copying"
		case .warming(let copy, _): "warming \(copy.key)"
		case .starting: "starting"
		case .started: "started"
		case .failed(let failure): "failed: \(failure)"
		case .unavailable: "unavailable"
		case .stopping: "stopping"
		case .stopped: "stopped"
		}
	}
}

/// The start's table: its state and the payload it starts from.
struct LocalPiMachine: Equatable {
	/// Where the start is.
	private(set) var state = LocalPiState.idle
	/// The bundle's payload (`Contents/Resources/runtime/`): a Release build carries one, a Debug build none.
	let payload: URL?
	/// Whether the start under way replaces a running Pi: `pi-roam restart` then, not `pi-roam start`.
	private var restarts = false

	init(payload: URL?) {
		self.payload = payload
	}

	/// What happened, as the model tells it.
	enum Event: Equatable {
		/// A start is asked for: the app's launch, or the person's pick, switch, Start Pi or Try Again.
		case startAsked
		/// The socket was asked: `answered`, a running Pi answered.
		case asked(answered: Bool)
		/// The directory of Pis listed the Pi: `running`, or stopped.
		case seen(running: Bool)
		/// The running Pi was compared with the bundle's build: `older`, the app started it from an older one.
		case compared(older: Bool)
		/// A restart of an outdated Pi is asked for: the person's Restart Now, or the menus' item.
		case restartAsked
		/// The runtime's copy is there, and the login shell's environment read.
		case copied(RuntimeCopy, environment: [String: String])
		/// The copy's Node ran once.
		case warmed
		/// `pi-roam start` or `pi-roam restart` ended, or there was nothing older left to restart: the Pi runs.
		case startEnded
		/// The Pi to restart runs no more.
		case gone
		/// A step failed.
		case failed(LocalPiFailure)
		/// A stop is asked for: the person's switch, or their Stop answer.
		case stopAsked
		/// `pi-roam stop` ended, or failed (logged).
		case stopEnded
		/// The app launched with the Pi left switched off: it is not started.
		case leftOff
	}

	/// What the model does for a transition; each brings its result back as an event.
	enum Effect: Equatable {
		/// Ask the Pi's socket: `asked`.
		case ask
		/// Compare the running Pi's build with `payload`'s: `compared`, or nothing once none runs.
		case compare(payload: URL)
		/// Copy the runtime at `payload` out of the bundle and read the login shell's environment: `copied` or
		/// `failed`.
		case copy(payload: URL)
		/// Run the copy's Node once: `warmed` or `failed`.
		case warm(RuntimeCopy)
		/// Run the copy's `pi-roam start` in `environment`: `startEnded` or `failed`.
		case start(RuntimeCopy, environment: [String: String])
		/// Run the copy's `pi-roam restart` in `environment` if an older build still runs: `startEnded`, `gone` or
		/// `failed`.
		case restart(RuntimeCopy, environment: [String: String])
		/// Run the copy of the runtime at `payload`'s `pi-roam stop`: `stopEnded`.
		case stop(payload: URL)
	}

	/// Takes `event`: the state it leads to, and what the model does for it.
	///
	/// An event the state does not wait for changes nothing.
	mutating func take(_ event: Event) -> [Effect] {
		switch (state, event) {
		case (_, .startAsked) where !state.isBusy:
			state = .checking
			return [.ask]
		case (.checking, .asked(let answered)):
			if answered {
				state = .attached
				return payload.map { [.compare(payload: $0)] } ?? []
			}
			guard let payload else {
				state = .unavailable
				return []
			}
			state = .copying
			restarts = false
			return [.copy(payload: payload)]
		case (_, .seen(running: true)) where state.isCompared:
			return payload.map { [.compare(payload: $0)] } ?? []
		case (.outdated, .seen(running: false)), (.starting, .gone):
			state = .stopped
			return []
		case (_, .compared(older: true)) where state.isCompared:
			state = .outdated
			return []
		case (.outdated, .compared(older: false)):
			state = .attached
			return []
		case (.outdated, .restartAsked):
			guard let payload else { return [] }
			state = .copying
			restarts = true
			return [.copy(payload: payload)]
		case (.copying, .copied(let copy, let environment)):
			state = .warming(copy, environment: environment)
			return [.warm(copy)]
		case (.warming(let copy, let environment), .warmed):
			state = .starting
			return [restarts ? .restart(copy, environment: environment) : .start(copy, environment: environment)]
		case (.starting, .startEnded):
			state = .started
			return []
		case (.copying, .failed(let failure)), (.warming, .failed(let failure)), (.starting, .failed(let failure)):
			state = .failed(failure)
			return []
		case (_, .stopAsked) where !state.isBusy:
			guard let payload else { return [] }
			state = .stopping
			return [.stop(payload: payload)]
		case (.stopping, .stopEnded), (.idle, .leftOff):
			state = .stopped
			return []
		default:
			return []
		}
	}
}
