// The commands' Radius sign-in (`radius-login`, for `pi-roam` and the desktop apps, which have no page), by device code
// or by the system browser. The device code runs the page form's flow (`RADIUS_SIGN_IN`) on the server; the browser way
// is the owner's attempt through Auth, as a page's (Auth's callback on the Pi's own origin finishes it, its deadline
// ends it), handed over once like a page's. What it shows (the code, or Radius's address to open) is kept in memory: a
// restart forgets it. Once approved, it signs the Pi in as the choice it started as: a sign-out or another sign-in
// meanwhile wins. One at a time: a new start, a sign-out, a sign-in on the page and the object's end each end the one
// under way; once the object ended, nothing of it is written. What pi-ai's flow throws may carry the gateway's answer:
// none of it is shown or logged, only a fixed message and its kind.

import {
	type AuthEvent,
	type AuthPrompt,
	BACKGROUND_CONTEXT,
	type Context,
	EpochMs,
	epochNow,
	epochPlus,
	type JsonValue,
	lit,
	NO_TIME,
	nul,
	obj,
	type PersonId,
	Problem,
	reportError,
	type Static,
	str,
	union,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import type { Claim } from "./account-sign-in.ts";
import { messages } from "./messages.ts";
import { isRadiusError, nameOf, problemOf } from "./problems.ts";

/**
 * The commands' sign-in: none (why the last one failed, `null`: it didn't, or none ran), its device code, entered at
 * `uri` before `expiresAt` (`NO_TIME`: Radius named no lifetime), or Radius's address the browser opens (`url`).
 */
export const CommandSignInState = union([
	obj({ kind: lit("none"), problem: union([Problem, nul()]) }),
	obj({ kind: lit("code"), code: str(), uri: str(), expiresAt: EpochMs }),
	obj({ kind: lit("browser"), url: str() }),
]);

/** The commands' sign-in (see `CommandSignInState`). */
export type CommandSignInState = Static<typeof CommandSignInState>;

/** How the commands sign in: by device code, or by the system browser, which Radius returns to the Pi's callback. */
export const CommandWay = union([lit("code"), lit("browser")]);

/** How the commands sign in (see `CommandWay`). */
export type CommandWay = Static<typeof CommandWay>;

/**
 * What a sign-in finished with: pi-ai's credential (the device code's flow, run here), or the owner's finished attempt
 * (the browser's, run by Auth).
 */
export type CommandFinished =
	| { readonly kind: "credential"; readonly credential: JsonValue }
	| { readonly kind: "attempt"; readonly person: PersonId; readonly attempt: AttemptId };

/**
 * What the sign-in works with: its state, the object's own context once live (its end stops the sign-in), running the
 * Pi's Radius sign-in its way with an interaction under that context (the browser's tells only its step and ends with
 * its signal), a new choice's claim, and signing the Pi in with what it finished with as that claim allows.
 */
type CommandSignInParts = {
	readonly state: Writable<CommandSignInState>;
	readonly live: Promise<Context>;
	readonly run: (interaction: CredentialInteraction, way: CommandWay, context: Context) => Promise<CommandFinished>;
	readonly begin: () => Claim;
	readonly signIn: (finished: CommandFinished, claim: Claim, context: Context) => Promise<void>;
};

/** No sign-in under way, and nothing to say. */
const NONE: CommandSignInState = { kind: "none", problem: null };

/** pi-ai's Radius flow's option for a device code (its method question's). */
const DEVICE_CODE = "device-code";

/** What a failure of the sign-in that is no problem of the plugin's says. */
const FAILED = messages.message("radiusFailed");

/** The commands' sign-in: see the file's head. */
export class CommandSignIn {
	readonly state: Writable<CommandSignInState>;
	readonly #parts: CommandSignInParts;
	#running: AbortController | undefined;

	constructor(parts: CommandSignInParts) {
		this.state = parts.state;
		this.#parts = parts;
	}

	/**
	 * Starts a sign-in `way`, ending the one under way; answers once its code or Radius's address shows, or why it didn't
	 * start.
	 */
	async start(way: CommandWay, context: Context): Promise<void> {
		this.stop();
		const controller = new AbortController();
		this.#running = controller;
		const claim = this.#parts.begin();
		const live = await this.#parts.live;
		const life = live.abortSignal;
		// Its lifetime: ended by a stop, another start or the object's end (after which nothing is written).
		const signal = life === undefined ? controller.signal : AbortSignal.any([controller.signal, life]);
		const current = () => this.#running === controller && !signal.aborted;
		const step = Promise.withResolvers<CommandSignInState>();
		const notify = (event: AuthEvent) => {
			const shown = stepOf(event);
			if (shown !== undefined) step.resolve(shown);
		};
		const finished = this.#parts.run({ signal, prompt: deviceCode, notify }, way, live);
		try {
			// The flow ending before it showed its step is a failure too.
			const shown = await Promise.race([step.promise, finished.then(() => undefined)]);
			if (shown === undefined) throw new Error("radius: the Radius sign-in showed no device code or address");
			if (!current()) return;
			this.state.set(shown);
			void this.#finish(finished, claim, current);
		} catch (error) {
			if (!current()) return;
			this.#running = undefined;
			controller.abort();
			this.state.set(failed(error));
			reportError("radius: a sign-in did not start", nameOf(error), context);
		}
	}

	/** Ends the sign-in under way, if any (a sign-out). */
	stop(): void {
		this.#running?.abort();
		this.#running = undefined;
		this.state.set(NONE);
	}

	/**
	 * Waits for the owner's approval and signs the Pi in with what it gave as `claim` allows, while it is `current`
	 * (the one under way, not ended).
	 */
	async #finish(finished: Promise<CommandFinished>, claim: Claim, current: () => boolean): Promise<void> {
		try {
			const approved = await finished;
			if (!current()) return;
			// The caller's call ended when the code showed: the sign-in is the object's own.
			await this.#parts.signIn(approved, claim, BACKGROUND_CONTEXT);
			if (current()) this.stop();
		} catch (error) {
			if (!current()) return;
			this.#running = undefined;
			this.state.set(failed(error));
			reportError("radius: a sign-in did not finish", nameOf(error), BACKGROUND_CONTEXT);
		}
	}
}

/** What a failed sign-in shows: the plugin's own problem as it is (fixed words), anything else as the fixed failure. */
function failed(error: unknown): CommandSignInState {
	const problem = isRadiusError(error) ? problemOf(error, FAILED) : { message: FAILED, details: nameOf(error) };
	return { kind: "none", problem };
}

/** What the command shows of the flow's step `event`: its device code, or Radius's address to open; none for others. */
function stepOf(event: AuthEvent): CommandSignInState | undefined {
	switch (event.type) {
		case "device_code": {
			const expiresAt =
				event.expiresInSeconds === undefined
					? NO_TIME
					: epochPlus(epochNow(), Math.round(event.expiresInSeconds * 1000));
			return { kind: "code", code: event.userCode, uri: event.verificationUri, expiresAt };
		}
		case "auth_url":
			return { kind: "browser", url: event.url };
		default:
			return undefined;
	}
}

/** Answers the flow's method question with the device code; a command can answer nothing else. */
async function deviceCode(prompt: AuthPrompt): Promise<string> {
	if (prompt.type === "select" && prompt.options.some(({ id }) => id === DEVICE_CODE)) return DEVICE_CODE;
	throw new Error("radius: the Radius sign-in asked what a command can't answer");
}
