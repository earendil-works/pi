// The commands' Radius sign-in (`radius-login`, for `p4` and the desktop apps, which have no page): pi-ai's Radius flow
// run on the server by device code, the same flow a Radius account signs in with, its interaction answering the method
// question with the device code. Its code shows in `state` (in memory: a restart forgets it); once the owner approved
// it at Radius, its credential is handed on to sign the Pi in (held for the owner, a new Radius account), as the choice
// it started as (a sign-out or another sign-in meanwhile wins: its claim is checked before the credential is held and
// before an account is made). One at a time: a new start ends the one under way, and so do a sign-out, a sign-in on the
// page and the object's end; once the object ended, nothing of it is written any more. What pi-ai's flow throws may
// carry what the gateway answered (an `error_description`, a whole body): none of it is shown or logged, only a fixed
// message and its kind (`nameOf`).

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
	Problem,
	reportError,
	type Static,
	str,
	union,
	type Writable,
} from "@earendil-works/p4/v1";
import { loadProvider } from "@earendil-works/p4/v1/server";
import type { Claim } from "./account-sign-in.ts";
import { messages } from "./messages.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { isRadiusError, nameOf, problemOf } from "./problems.ts";

/**
 * The commands' sign-in: none (why the last one failed, `null`: it didn't, or none ran), or its device code, entered at
 * `uri` before `expiresAt` (`NO_TIME`: Radius named no lifetime).
 */
export const CommandSignInState = union([
	obj({ kind: lit("none"), problem: union([Problem, nul()]) }),
	obj({ kind: lit("code"), code: str(), uri: str(), expiresAt: EpochMs }),
]);

/** The commands' sign-in (see `CommandSignInState`). */
export type CommandSignInState = Static<typeof CommandSignInState>;

/**
 * What the sign-in works with: its state, the object's own context once live (its end stops the sign-in), a new
 * choice's claim, and signing the Pi in with the credential it got as that claim allows.
 */
type CommandSignInParts = {
	readonly state: Writable<CommandSignInState>;
	readonly live: Promise<Context>;
	readonly begin: () => Claim;
	readonly signIn: (credential: JsonValue, claim: Claim, context: Context) => Promise<void>;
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

	/** Starts a sign-in, ending the one under way; answers once its code shows, or why it didn't start. */
	async start(context: Context): Promise<void> {
		this.stop();
		const controller = new AbortController();
		this.#running = controller;
		const claim = this.#parts.begin();
		const life = (await this.#parts.live).abortSignal;
		// Its lifetime: ended by a stop, another start or the object's end (after which nothing is written).
		const signal = life === undefined ? controller.signal : AbortSignal.any([controller.signal, life]);
		const current = () => this.#running === controller && !signal.aborted;
		const code = Promise.withResolvers<CommandSignInState>();
		const notify = (event: AuthEvent) => {
			if (event.type !== "device_code") return;
			const expiresAt =
				event.expiresInSeconds === undefined
					? NO_TIME
					: epochPlus(epochNow(), Math.round(event.expiresInSeconds * 1000));
			code.resolve({ kind: "code", code: event.userCode, uri: event.verificationUri, expiresAt });
		};
		const credential = signIn(signal, notify);
		try {
			// The flow ending before it showed a code is a failure too.
			const shown = await Promise.race([code.promise, credential.then(() => undefined)]);
			if (shown === undefined) throw new Error("radius: the Radius sign-in showed no device code");
			if (!current()) return;
			this.state.set(shown);
			void this.#finish(credential, claim, current);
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
	async #finish(credential: Promise<JsonValue>, claim: Claim, current: () => boolean): Promise<void> {
		try {
			const approved = await credential;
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

/** Runs pi-ai's Radius flow by device code until `signal` aborts, its steps told to `notify`: its credential. */
async function signIn(signal: AbortSignal, notify: (event: AuthEvent) => void): Promise<JsonValue> {
	const oauth = (await loadProvider(RADIUS_PROVIDER))?.auth.oauth;
	if (oauth === undefined) throw new Error("radius: pi-ai has no Radius sign-in");
	signal.throwIfAborted();
	const credential = await oauth.login({ signal, prompt: deviceCode, notify });
	// pi-ai's credentials are JSON (its stores write them as files).
	return credential as unknown as JsonValue;
}

/** Answers the flow's method question with the device code; a command can answer nothing else. */
async function deviceCode(prompt: AuthPrompt): Promise<string> {
	if (prompt.type === "select" && prompt.options.some(({ id }) => id === DEVICE_CODE)) return DEVICE_CODE;
	throw new Error("radius: the Radius sign-in asked what a command can't answer");
}
