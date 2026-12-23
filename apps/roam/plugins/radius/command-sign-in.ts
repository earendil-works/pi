// The commands' Radius sign-in (`radius-login`, for `pi-roam` and the desktop apps, which have no page), by device code
// or by the system browser. The device code runs the page form's flow (`RADIUS_SIGN_IN`) on the server; the browser way
// is the owner's attempt through Auth, as a page's (Auth's callback on the Pi's own origin finishes it, its deadline
// ends it), handed over once like a page's. What it shows (the code, or Radius's address to open) is kept in memory: a
// restart forgets it. Once approved, it signs the Pi in as the choice it started as: a sign-out or another sign-in
// meanwhile wins. One at a time: a new start, a sign-out, a sign-in on the page and the object's end each end the one
// under way; once the object ended, nothing of it is written. What pi-ai's flow throws may carry the gateway's answer:
// none of it is shown or logged, only a fixed message and its kind.
// A sign-in started with `remote` also turns remote access on once it signed the Pi in, here and not in the command
// that asked: a person who approved it and closed their terminal still gets a Pi they can open.
// A command that follows its sign-in gives it an id and reads how that one ended (`CommandAttempt`), never the account:
// the account from before stays signed in while a new sign-in waits, and when it fails or another takes its place.

import {
	type AuthEvent,
	type AuthPrompt,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	EpochMs,
	epochNow,
	epochPlus,
	type JsonValue,
	lit,
	NO_TIME,
	nul,
	obj,
	oneOf,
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
 * `uri` before `expiresAt` (`NO_TIME`: Radius named no lifetime; `link`: `uri` with the code filled in, `null` when
 * Radius named none), or Radius's address the browser opens (`url`).
 */
export const CommandSignInState = union([
	obj({ kind: lit("none"), problem: union([Problem, nul()]) }),
	obj({ kind: lit("code"), code: str(), uri: str(), link: union([str(), nul()]), expiresAt: EpochMs }),
	obj({ kind: lit("browser"), url: str() }),
]);

/** The commands' sign-in (see `CommandSignInState`). */
export type CommandSignInState = Static<typeof CommandSignInState>;

/** How the commands sign in: by device code, or by the system browser, which Radius returns to the Pi's callback. */
export const CommandWay = union([lit("code"), lit("browser")]);

/** How the commands sign in (see `CommandWay`). */
export type CommandWay = Static<typeof CommandWay>;

/**
 * A commands' sign-in to start: its way, whether it turns remote access on once it signed the Pi in, and the id its
 * command follows it by (`null`: none does).
 */
export const CommandStart = obj({ way: CommandWay, remote: bool(), attempt: union([str(), nul()]) });

/** A commands' sign-in to start (see `CommandStart`). */
export type CommandStart = Static<typeof CommandStart>;

/**
 * The last sign-in started with an id: `waiting` from its start until it signed the Pi in (`done`; `reason`: why
 * remote access stayed off, when it was asked for), its code ran out (`expired`) or it failed (`reason`: the plugin's
 * own words where it has some). In English, for a terminal. `null`: none, or another sign-in or a sign-out took its
 * place, or the plugin started anew.
 */
export const CommandAttempt = union([
	obj({ id: str(), outcome: oneOf("waiting", "done", "expired", "failed"), reason: union([str(), nul()]) }),
	nul(),
]);

/** The last sign-in started with an id (see `CommandAttempt`). */
export type CommandAttempt = Static<typeof CommandAttempt>;

/**
 * What a sign-in finished with: pi-ai's credential (the device code's flow, run here), or the owner's finished attempt
 * (the browser's, run by Auth).
 */
export type CommandFinished =
	| { readonly kind: "credential"; readonly credential: JsonValue }
	| { readonly kind: "attempt"; readonly person: PersonId; readonly attempt: AttemptId };

/**
 * What the sign-in works with: its state and its attempt's, the object's own context once live (its end stops the
 * sign-in), running the Pi's Radius sign-in its way with an interaction under that context (the browser's tells only its
 * step and ends with its signal), a new choice's claim, signing the Pi in with what it finished with as that claim allows, and turning
 * remote access on while that claim's sign-in is the Pi's.
 */
type CommandSignInParts = {
	readonly state: Writable<CommandSignInState>;
	readonly attempt: Writable<CommandAttempt>;
	readonly live: Promise<Context>;
	readonly run: (interaction: CredentialInteraction, way: CommandWay, context: Context) => Promise<CommandFinished>;
	readonly begin: () => Claim;
	readonly signIn: (finished: CommandFinished, claim: Claim, context: Context) => Promise<void>;
	readonly turnOnRemote: (claim: Claim, context: Context) => Promise<void>;
};

/** No sign-in under way, and nothing to say. */
const NONE: CommandSignInState = { kind: "none", problem: null };

/** pi-ai's Radius flow's option for a device code (its method question's). */
const DEVICE_CODE = "device-code";

/** What a failure of the sign-in that is no problem of the plugin's says. */
const FAILED = messages.message("radiusFailed");

/** How close to its code's end a failed sign-in counts as run out: Radius may refuse the last poll as expired. */
const EXPIRY_SLACK_MS = 5000;

/** The commands' sign-in: see the file's head. */
export class CommandSignIn {
	readonly state: Writable<CommandSignInState>;
	readonly attempt: Writable<CommandAttempt>;
	readonly #parts: CommandSignInParts;
	#running: AbortController | undefined;

	constructor(parts: CommandSignInParts) {
		this.state = parts.state;
		this.attempt = parts.attempt;
		this.#parts = parts;
	}

	/**
	 * Starts a sign-in as `start` says, ending the one under way; answers once its code or Radius's address shows, or why
	 * it didn't start.
	 */
	async start({ way, remote, attempt }: CommandStart, context: Context): Promise<void> {
		this.stop();
		const tell = (outcome: Outcome, reason: string | null) => {
			if (attempt !== null) this.attempt.set({ id: attempt, outcome, reason });
		};
		tell("waiting", null);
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
			void this.#finish(finished, { claim, remote, shown, tell, current });
		} catch (error) {
			if (!current()) return;
			this.#running = undefined;
			controller.abort();
			this.state.set(failed(error));
			tell("failed", ownWords(error));
			reportError("radius: a sign-in did not start", nameOf(error), context);
		}
	}

	/** Ends the sign-in under way, if any, and forgets the last one (a sign-out, another start, a page's sign-in). */
	stop(): void {
		this.#running?.abort();
		this.#running = undefined;
		this.state.set(NONE);
		this.attempt.set(null);
	}

	/**
	 * Waits for the owner's approval and signs the Pi in with what it gave as its claim allows, while it is the one under
	 * way, then turns remote access on when it was asked to. It shows as under way until both are done.
	 */
	async #finish(finished: Promise<CommandFinished>, { claim, remote, shown, tell, current }: Running): Promise<void> {
		let waiting = true;
		try {
			const approved = await finished;
			waiting = false;
			if (!current()) return;
			// The caller's call ended when the code showed: the sign-in is the object's own.
			await this.#parts.signIn(approved, claim, BACKGROUND_CONTEXT);
			const refused = remote && current() ? await this.#turnOnRemote(claim) : null;
			if (!current()) return;
			this.#running = undefined;
			this.state.set(NONE);
			tell("done", refused);
		} catch (error) {
			if (!current()) return;
			this.#running = undefined;
			this.state.set(failed(error));
			tell(waiting && ranOut(shown) ? "expired" : "failed", ownWords(error));
			reportError("radius: a sign-in did not finish", nameOf(error), BACKGROUND_CONTEXT);
		}
	}

	/** Turns remote access on for `claim`'s sign-in, which stands also when that is refused (a lock's): why, else `null`. */
	async #turnOnRemote(claim: Claim): Promise<string | null> {
		try {
			await this.#parts.turnOnRemote(claim, BACKGROUND_CONTEXT);
			return null;
		} catch (error) {
			reportError("radius: remote access did not turn on after the sign-in", error, BACKGROUND_CONTEXT);
			return error instanceof Error ? error.message : String(error);
		}
	}
}

/** How an attempt stands. */
type Outcome = NonNullable<CommandAttempt>["outcome"];

/** A sign-in under way: its claim, whether it turns remote access on, what it shows, and whether it is still the one. */
type Running = {
	readonly claim: Claim;
	readonly remote: boolean;
	readonly shown: CommandSignInState;
	/** Says how its attempt stands. */
	readonly tell: (outcome: Outcome, reason: string | null) => void;
	readonly current: () => boolean;
};

/** Whether the device code `shown` has run out, or is about to. */
function ranOut(shown: CommandSignInState): boolean {
	return shown.kind === "code" && shown.expiresAt !== NO_TIME && epochNow() >= shown.expiresAt - EXPIRY_SLACK_MS;
}

/** The plugin's own words for `error`, in English; `null` for another's, which may carry the gateway's answer. */
function ownWords(error: unknown): string | null {
	return isRadiusError(error) ? messages.render(problemOf(error, FAILED).message) : null;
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
			return {
				kind: "code",
				code: event.userCode,
				uri: event.verificationUri,
				link: event.verificationUriComplete ?? null,
				expiresAt,
			};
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
