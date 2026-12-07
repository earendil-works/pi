// A desktop app's window as one explicit state machine (ERNDL-1474, "The window's states", with the recovery rows of
// ERNDL-1185, owner 2026-12-04), against which the fixture's window traces (`conformance.ts`) are checked: the window's
// state and the effects it asks for at each event. The bridge's numbers and the cover's rules for page messages are
// `reference-host.ts`'s; here a `ready` is one that uncovers by them. Both apps implement this table in their own
// language and run the same traces (`conformance.json`, `windowTraces`); this one is their reference.

/** The window's state, by name (the debug string's subject). */
export type WindowStateName =
	| "connecting"
	| "waitingForPi"
	| "opening"
	| "checking"
	| "redeeming"
	| "signedOut"
	| "measuring"
	| "loading"
	| "shown"
	| "fallback";

/** Why the window shows the fallback. */
export type FallbackReason = "crashed" | "unreachable" | "signInRefused" | "notReady";

/** What happens to the window: its web view's, its channel's and its effects' results, and the person's actions. */
export type WindowEvent =
	| { readonly kind: "connected" }
	| { readonly kind: "noPi" }
	| { readonly kind: "waited" }
	| { readonly kind: "navigationStarted" }
	| { readonly kind: "committed"; readonly document: boolean; readonly settled: boolean }
	| { readonly kind: "navigationEnded"; readonly settled: boolean }
	| { readonly kind: "checked"; readonly result: "valid" | "none" | "refused" | "failed"; readonly measured: boolean }
	| { readonly kind: "redeemed"; readonly result: "kept" | "refused" | "failed"; readonly measured: boolean }
	| { readonly kind: "measured" }
	| { readonly kind: "ready" }
	// The app's `hello` script ran without error. Not `said`: that comes at the send, before the script ran, since a
	// page's `ready` may arrive before the script's completion and is compared with the number said.
	| { readonly kind: "delivered" }
	// The page says it has no sign-in (the bridge's `signedOut`, capability `signIn`): one that counts by the bridge's
	// numbers (`reference-host.ts`), as a `ready` here is.
	| { readonly kind: "signedOut" }
	| { readonly kind: "signInStarted"; readonly route?: string }
	| { readonly kind: "crashed" }
	| { readonly kind: "browserGone"; readonly route?: string }
	// The macOS app's window task started again (SwiftUI), the model and its page surviving: a sign-in step under way
	// starts over; anything else is left as it is (the app reschedules what its run held).
	| { readonly kind: "runStarted" }
	| { readonly kind: "lost"; readonly route?: string }
	| { readonly kind: "scriptFailed" }
	| { readonly kind: "slow" }
	| { readonly kind: "showAnyway" };

/** What the window asks its app to do. `load` loads the Pi's origin with `route`. */
export type WindowEffect =
	| {
			readonly kind: "ask" | "wait" | "open" | "check" | "redeem" | "reload" | "recreate" | "hello" | "giveAgain";
	  }
	| { readonly kind: "load"; readonly route: string };

/** What a trace checks after each event: the state, and the fields recovery reads. */
export type WindowView = {
	readonly state: WindowStateName;
	readonly recovered: boolean;
	readonly reason?: FallbackReason;
	readonly slow?: true;
};

/** A window just opened: `connecting`, its `ask` under way, its route a restored window's (or none). */
export class ReferenceWindow {
	#state: WindowStateName = "connecting";
	/** An automatic recovery since the last page shown (ERNDL-1185, rule 2). */
	#recovered = false;
	/** The last known route: path, query and fragment of the Pi's page, outside `/_p4/`. */
	#route: string | undefined;
	/** A document of the Pi committed in this state and is there (`opening`, `loading`, `fallback`). */
	#document = false;
	/** A navigation is under way that may still commit (`loading`, `shown`). */
	#navigating = false;
	#refusedOnce = false;
	#helloOwed = false;
	/** A failed script's fresh `hello` (D1): none owed, owed until no navigation is under way, or asked. */
	#retry: "clear" | "owed" | "asking" = "clear";
	#slow = false;
	/**
	 * A `signedOut` heard while a navigation was under way, kept until it ends (as a `ready` meanwhile is): a commit
	 * drops it (the next document speaks for itself), an end without one applies it.
	 */
	#signedOutMeanwhile = false;
	#reason: FallbackReason | undefined;
	/**
	 * WebView2's browser process ended and no new web view was made yet (Windows): one is made when the window needs
	 * one (its Sign in or Reload, its load after `measured`), never eagerly, so a browser that ends at each start
	 * waits for the person instead of looping.
	 */
	#webViewGone = false;

	constructor(route?: string) {
		this.#route = known(route);
	}

	/** The state and its recovery fields. */
	view(): WindowView {
		return {
			state: this.#state,
			recovered: this.#recovered,
			...(this.#state === "fallback" ? { reason: this.#reason } : {}),
			...(this.#state === "loading" && this.#slow ? { slow: true as const } : {}),
		};
	}

	/** Takes `event`; the effects the app runs for it. */
	take(event: WindowEvent): WindowEffect[] {
		switch (this.#state) {
			case "connecting":
			case "waitingForPi":
			case "opening":
			case "checking":
			case "redeeming":
				return this.#signingIn(event);
			case "measuring":
				return this.#measuring(event);
			case "loading":
			case "shown":
				return this.#page(event);
			case "signedOut":
			case "fallback":
				return this.#waitingForThePerson(event);
		}
	}

	#signingIn(event: WindowEvent): WindowEffect[] {
		switch (event.kind) {
			case "connected":
				if (this.#state !== "connecting") return [];
				this.#to("opening");
				this.#document = false;
				return [{ kind: "open" }];
			case "noPi":
				if (this.#state !== "connecting") return [];
				// Waiting for the local Pi's socket is not a recovery: it spends nothing and sets nothing.
				this.#to("waitingForPi");
				return [{ kind: "wait" }];
			case "waited":
				if (this.#state !== "waitingForPi") return [];
				this.#to("connecting");
				return [{ kind: "ask" }];
			case "committed":
				if (this.#state === "opening") this.#document = event.document;
				return [];
			case "navigationEnded":
				if (this.#state !== "opening" || !event.settled) return [];
				if (!this.#document) return this.#unreachable([]);
				this.#to("checking");
				return [{ kind: "check" }];
			case "checked":
				if (this.#state !== "checking") return [];
				if (event.result === "valid") return this.#signedIn(event.measured);
				if (event.result === "failed") return this.#unreachable([]);
				return this.#redeem(false);
			case "redeemed":
				if (this.#state !== "redeeming") return [];
				if (event.result === "kept") return this.#signedIn(event.measured);
				if (event.result === "failed") return this.#unreachable([]);
				if (!this.#refusedOnce) return this.#redeem(true);
				return this.#fallback("signInRefused", false, []);
			case "browserGone":
				this.#learn(event.route);
				if (this.#recovered) return this.#gone(this.#fallback("crashed", false, []));
				this.#recovered = true;
				this.#to("connecting");
				return [{ kind: "recreate" }, { kind: "ask" }];
			case "runStarted":
				// The run that held the step is gone: the sign-in starts over, its route and recovery kept.
				this.#to("connecting");
				return [{ kind: "giveAgain" }, { kind: "ask" }];
			default:
				// One sign-in at a time; a crash or a lost Pi reaches a sign-in as its effect's failure.
				return [];
		}
	}

	#measuring(event: WindowEvent): WindowEffect[] {
		switch (event.kind) {
			case "measured": {
				const owed = this.#helloOwed;
				const effects = [...this.#needWebView(), ...this.#load()];
				return owed ? [...effects, { kind: "hello" }] : effects;
			}
			case "committed":
				if (event.document) this.#helloOwed = true;
				return [];
			case "browserGone":
				// Nothing is loaded yet: the load after `measured` makes the new web view. A `hello` owed to the dead web
				// view's document goes with it.
				this.#helloOwed = false;
				return this.#gone([]);
			case "signInStarted":
				return this.#signIn(event.route);
			default:
				return [];
		}
	}

	#page(event: WindowEvent): WindowEffect[] {
		switch (event.kind) {
			case "committed":
				this.#signedOutMeanwhile = false;
				this.#follow(event);
				this.#to("loading");
				return [{ kind: "hello" }];
			case "navigationEnded": {
				const effects = this.#follow(event);
				if (!event.settled || !this.#signedOutMeanwhile) return effects;
				this.#signedOutMeanwhile = false;
				this.#to("signedOut");
				return effects;
			}
			case "navigationStarted":
			case "delivered":
				return this.#follow(event);
			case "ready":
				if (this.#state !== "loading") return [];
				this.#to("shown");
				this.#recovered = false;
				return [];
			case "signedOut":
				// From a document of Pi that is there: one a crash or a reload replaced counts for nothing, and the new
				// document's commit asks it again. During a navigation away it waits for its end.
				if (this.#state !== "shown" && !this.#document) return [];
				if (this.#navigating) this.#signedOutMeanwhile = true;
				else this.#to("signedOut");
				return [];
			case "scriptFailed":
				return this.#scriptFailed();
			case "crashed":
				if (this.#recovered) return this.#fallback("crashed", false, [{ kind: "giveAgain" }]);
				this.#recovered = true;
				this.#loading();
				return [{ kind: "giveAgain" }, { kind: "reload" }];
			case "browserGone":
				this.#learn(event.route);
				if (this.#recovered) return this.#gone(this.#fallback("crashed", false, [{ kind: "giveAgain" }]));
				this.#recovered = true;
				this.#loading();
				return [{ kind: "giveAgain" }, { kind: "recreate" }, { kind: "load", route: this.#route ?? "/" }];
			case "lost":
				this.#learn(event.route);
				return this.#unreachable([{ kind: "giveAgain" }]);
			case "slow":
				if (this.#state === "loading") this.#slow = true;
				return [];
			case "showAnyway":
				if (this.#state !== "loading" || !this.#slow || !this.#document) return [];
				this.#to("shown");
				this.#recovered = false;
				return [];
			case "signInStarted":
				return this.#signIn(event.route);
			default:
				return [];
		}
	}

	#waitingForThePerson(event: WindowEvent): WindowEffect[] {
		switch (event.kind) {
			case "signInStarted":
				return this.#signIn(event.route);
			case "showAnyway":
				if (this.#state !== "fallback" || !this.#document) return [];
				this.#to("shown");
				this.#recovered = false;
				return [];
			case "crashed":
				// The document is gone: Show anyway would show nothing.
				if (this.#state === "fallback") this.#documentLost();
				return [];
			case "committed":
				if (this.#state !== "fallback") return [];
				this.#signedOutMeanwhile = false;
				return this.#follow(event);
			case "navigationEnded": {
				if (this.#state !== "fallback") return [];
				const effects = this.#follow(event);
				// A signedOut kept from before: that document is there and has no sign-in, so Sign in is the offer.
				if (event.settled && this.#signedOutMeanwhile) {
					this.#signedOutMeanwhile = false;
					this.#to("signedOut");
				}
				return effects;
			}
			case "navigationStarted":
			case "delivered":
				// Under the fallback the page goes on: its navigation, retry and document follow it as in `loading`, for
				// Show anyway (a commit sets what it would show: Pi's page, or `about:blank`, an error page).
				return this.#state === "fallback" ? this.#follow(event) : [];
			case "scriptFailed":
				return this.#state === "fallback" ? this.#scriptFailed() : [];
			case "browserGone":
				// The person's Reload or Sign in makes the new web view; until then there is no document to show.
				this.#learn(event.route);
				if (this.#state === "fallback") this.#documentLost();
				return this.#gone([]);
			default:
				return [];
		}
	}

	/** The page's navigation, `retry` and `document` as its events set them: in `loading`, `shown` and the fallback. */
	#follow(
		event: Extract<WindowEvent, { kind: "navigationStarted" | "navigationEnded" | "committed" | "delivered" }>,
	): WindowEffect[] {
		switch (event.kind) {
			case "navigationStarted":
				this.#navigating = true;
				return [];
			case "navigationEnded":
				// Not settled: another navigation may still commit (one whose start went unseen), so one is under way.
				this.#navigating = !event.settled;
				if (!event.settled || this.#retry !== "owed") return [];
				this.#retry = "asking";
				return [{ kind: "hello" }];
			case "committed":
				this.#navigating = this.#navigating && !event.settled;
				this.#document = event.document;
				this.#retry = "clear";
				return [];
			case "delivered":
				if (this.#retry === "asking") this.#retry = "clear";
				return [];
		}
	}

	/** A failed script (D1): aborted by a navigation, owed to its end; else one fresh `hello`; its failure ends it. */
	#scriptFailed(): WindowEffect[] {
		if (this.#navigating) {
			this.#retry = "owed";
			return [];
		}
		if (this.#retry !== "asking") {
			this.#retry = "asking";
			return [{ kind: "hello" }];
		}
		// The fresh `hello` failed too. A shown page stays shown and stays `asking`, asking nothing more: the pointer
		// scripts that follow every `hello` would otherwise fail and ask again without end. `delivered` (a later
		// `hello` ran) or a commit clears it. A covered page gets the fallback; under the fallback already, it keeps
		// its reason and the retry is clear, as a covered page's would be.
		if (this.#state === "shown") return [];
		this.#retry = "clear";
		if (this.#state === "fallback") return [];
		return this.#fallback("notReady", this.#document, []);
	}

	/** The Pi could not be reached: wait for it and sign in again once, else the fallback. */
	#unreachable(before: WindowEffect[]): WindowEffect[] {
		// Show anyway only over the Pi's page: a sign-in's document is the app's own step.
		const page = (this.#state === "loading" || this.#state === "shown") && this.#document;
		if (this.#recovered) return this.#fallback("unreachable", page, before);
		this.#recovered = true;
		this.#to("waitingForPi");
		return [...before, { kind: "wait" }];
	}

	#redeem(refusedOnce: boolean): WindowEffect[] {
		this.#to("redeeming");
		this.#refusedOnce = refusedOnce;
		return [{ kind: "redeem" }];
	}

	#signedIn(measured: boolean): WindowEffect[] {
		if (measured) return this.#load();
		this.#to("measuring");
		this.#helloOwed = false;
		return [];
	}

	/** Loads the last known route (the owner's amendment): `/` only when there is none. */
	#load(): WindowEffect[] {
		this.#loading();
		return [{ kind: "load", route: this.#route ?? "/" }];
	}

	/** The person's Reload or Sign in: a sign-in with the kept sign-in first. */
	#signIn(route: string | undefined): WindowEffect[] {
		this.#learn(route);
		this.#recovered = false;
		this.#signedOutMeanwhile = false;
		this.#to("connecting");
		return [{ kind: "giveAgain" }, ...this.#needWebView(), { kind: "ask" }];
	}

	/** The web view is gone (`#webViewGone`): `effects` stand, and the next need makes a new one. */
	#gone(effects: WindowEffect[]): WindowEffect[] {
		this.#webViewGone = true;
		return effects;
	}

	/** A new web view when the last one's browser ended (Windows), before the window uses one again. */
	#needWebView(): WindowEffect[] {
		if (!this.#webViewGone) return [];
		this.#webViewGone = false;
		return [{ kind: "recreate" }];
	}

	#fallback(reason: FallbackReason, document: boolean, effects: WindowEffect[]): WindowEffect[] {
		// From the page, its navigation and its retry stay, for Show anyway; from a sign-in, there are none.
		if (this.#state !== "loading" && this.#state !== "shown") {
			this.#navigating = false;
			this.#retry = "clear";
		}
		this.#to("fallback");
		this.#reason = reason;
		this.#document = document;
		// A fallback without a document keeps no signedOut: it belonged to a document that is gone.
		if (!document) this.#signedOutMeanwhile = false;
		return effects;
	}

	/** The fallback's document is gone: no Show anyway, and a `signedOut` kept for it goes with it. */
	#documentLost(): void {
		this.#document = false;
		this.#signedOutMeanwhile = false;
	}

	#loading(): void {
		this.#to("loading");
		this.#document = false;
		this.#navigating = true;
		this.#retry = "clear";
		// A load of its own (a crash's reload, a new web view's, a sign-in's): the document that said it is gone.
		this.#signedOutMeanwhile = false;
	}

	#learn(route: string | undefined): void {
		const learned = known(route);
		if (learned !== undefined) this.#route = learned;
	}

	#to(state: WindowStateName): void {
		// The 8 s timer runs while the window stays in `loading`: entering it starts the timer again.
		if (state === "loading" && this.#state !== "loading") this.#slow = false;
		this.#state = state;
	}
}

/** `route` if it is one the window may load after a sign-in: not under `/_p4/`, which only the app's own steps use. */
function known(route: string | undefined): string | undefined {
	return route === undefined || route.startsWith("/_p4/") ? undefined : route;
}
