// The menu bar item's Radius account (ERNDL-1220), as one explicit state machine: a pure function from a state and an
// event to the next state and its effects, as the start's (LocalPiState.swift). The model (RadiusAccountSignIn.swift)
// runs the effects and tells their results as events.
//
// Radius sign-in is per Pi: the menu bar item acts on the default Pi (other Pis sign in from their own window's
// Settings → Radius). What its menu shows is the default Pi's account (`account`), read with `radius-status` as the
// default Pi comes up (the app attached to it or started it), as the app becomes active (the person coming back from
// the browser's sign-in) and as a menu opens: Sign In to Radius… while it is signed out (also while a sign-in is under
// way, or the Pi must sign in again), "Signed in to Radius · <organization>" with Sign Out of Radius while it is signed
// in, both disabled while the default Pi does not answer or has no Radius commands (an older Pi Roam), or before the
// first answer. Sign In to Radius… is the browser's (BrowserSignIn.swift), no part of the table; Sign Out of Radius
// runs `radius-logout` once the person confirmed it (the model's), its answer the account.
//
// One read of the status at a time: a menu opening during one changes nothing, the read's answer is the latest anyway.

/// What a command of the sign-in's gave.
enum RadiusAccountAnswer: Equatable {
	/// The default Pi's sign-in as it answered it.
	case state(RadiusAccountState)
	/// No answer the app can use: the default Pi does not run, starts or does not answer, has no Radius commands, or
	/// answered what the app does not read.
	case failed
}

/// The table of the default Pi's account as the menu shows it.
struct RadiusAccountSignInMachine: Equatable {
	/// The default Pi's account as the menu shows it.
	enum Account: Equatable {
		/// Not read yet.
		case unknown
		/// The default Pi cannot say: it does not run or answer, or has no Radius commands.
		case unavailable
		/// Signed out, or to sign in again: Sign In to Radius….
		case signedOut
		/// Signed in to `organization`: Sign Out of Radius.
		case signedIn(organization: String)
	}

	/// What happened, as the model tells it.
	enum Event: Equatable {
		/// The status is to be read: a menu opened, the app became active, or the default Pi came up.
		case statusAsked
		/// The status was read.
		case read(RadiusAccountAnswer)
		/// The person confirmed the sign-out.
		case signOutConfirmed
		/// `radius-logout` answered.
		case logoutAnswered(RadiusAccountAnswer)
	}

	/// What the model does for a transition; each brings its result back as an event.
	enum Effect: Equatable {
		/// Read the status: `read`.
		case read
		/// Sign out: `logoutAnswered`.
		case logout
	}

	/// The default Pi's account as the menu shows it.
	private(set) var account = Account.unknown
	/// Whether a read of the status runs.
	private(set) var reading = false

	/// Takes `event`: the state it leads to, and what the model does for it.
	mutating func take(_ event: Event) -> [Effect] {
		switch event {
		case .statusAsked:
			guard !reading else { return [] }
			reading = true
			return [.read]
		case .read(let answer):
			reading = false
			update(answer)
			return []
		case .signOutConfirmed:
			return [.logout]
		case .logoutAnswered(let answer):
			update(answer)
			return []
		}
	}

	/// The account as `answer` says it; one that is no answer leaves it unavailable.
	private mutating func update(_ answer: RadiusAccountAnswer) {
		switch answer {
		case .state(.signedIn(let organization)): account = .signedIn(organization: organization)
		case .state(.signedOut): account = .signedOut
		case .failed: account = .unavailable
		}
	}
}
