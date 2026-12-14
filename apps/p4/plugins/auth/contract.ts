// The shared sign-in contract (`@earendil-works/p4/v1/auth`): attempt ids and the steps a person sees. A finished
// attempt's credential stays on the server until its consumer adopts it.

import {
	arr,
	type Brand,
	type KindName,
	lit,
	MessageSchema,
	method,
	nul,
	num,
	obj,
	opt,
	Server,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { authPlugin } from "./plugin.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** A sign-in attempt's id: made when the attempt starts (or is held for server code's make). */
export type AttemptId = Brand<string, "pi.auth.attempt">;
export const AttemptId = str<AttemptId>();

/**
 * A sign-in flow's name (a kind's flow is named as the kind: a model provider kind's, the MCP server's): made where the
 * flow is contributed.
 */
export type FlowName = Brand<string, "pi.auth.flow">;
export const FlowName = str<FlowName>();

/**
 * The sign-in flow of kind `Kind` (a model provider kind, the MCP server): named as the kind (the name is made here).
 */
export function flowOf(Kind: { readonly name: KindName }): FlowName {
	return Kind.name as string as FlowName;
}

/** A sign-in's question's id: made when the sign-in asks it. */
export type PromptId = Brand<string, "pi.auth.prompt">;
export const PromptId = str<PromptId>();

/** The source attached to a held login: stored as is, or a key the caller follows from an environment variable. */
export const LoginSource = union([obj({ kind: lit("stored") }), obj({ kind: lit("env"), variable: str({ min: 1 }) })]);

/** The source attached to a held login (see `LoginSource`). */
export type LoginSource = Static<typeof LoginSource>;

/**
 * A question a sign-in waits for: text, a secret, one of some options (perhaps with the one to pick without asking), or
 * a code pasted from the provider's page.
 */
export const Prompt = union([
	obj({ prompt: PromptId, type: lit("text"), message: str(), placeholder: opt(str()) }),
	obj({ prompt: PromptId, type: lit("secret"), message: str(), placeholder: opt(str()) }),
	obj({
		prompt: PromptId,
		type: lit("select"),
		message: str(),
		// An option's `option` is what an answer to it sends (pi-ai's option id).
		options: arr(obj({ option: str(), label: str(), description: opt(str()) })),
		// The option the form picks without asking (pi-ai's `default`); the others stay offered under "Doesn't work?".
		default: opt(str()),
	}),
	obj({ prompt: PromptId, type: lit("manual_code"), message: str(), placeholder: opt(str()) }),
]);

/** A question a sign-in waits for (see `Prompt`). */
export type Prompt = Static<typeof Prompt>;

/**
 * How a start answers the flow's choice of way (pi-ai's "browser or a code"), should the flow ask one: by its default,
 * by `option` where the choice offers it (else its default), or by asking the person (`ask`). Answered on the server
 * as the flow asks it, so no page answers it, however many show the attempt.
 */
export const SignInWay = union([
	obj({ kind: lit("default") }),
	obj({ kind: lit("option"), option: str() }),
	obj({ kind: lit("ask") }),
]);

/** How a start answers the flow's choice of way (see `SignInWay`). */
export type SignInWay = Static<typeof SignInWay>;

/**
 * The flow's choice of way as an attempt answered it (by its start's way, or by the person): the option, the choice's
 * default (if it had one) and its other options, for Try again the same way and "Doesn't work?"'s other ways.
 */
export const Chose = obj({
	option: str(),
	default: opt(str()),
	others: arr(obj({ option: str(), label: str() })),
});

/** The flow's choice of way as an attempt answered it (see `Chose`). */
export type Chose = Static<typeof Chose>;

/** What a sign-in told the person so far: information, an address to open, a device code, progress. */
export const Notice = union([
	obj({ type: lit("info"), message: str(), links: opt(arr(obj({ url: str(), label: opt(str()) }))) }),
	obj({ type: lit("auth_url"), url: str(), instructions: opt(str()) }),
	obj({
		type: lit("device_code"),
		userCode: str(),
		verificationUri: str(),
		intervalSeconds: opt(num()),
		expiresInSeconds: opt(num()),
	}),
	obj({ type: lit("progress"), message: str() }),
]);

/** What a sign-in told the person so far (see `Notice`). */
export type Notice = Static<typeof Notice>;

/**
 * A person's sign-in (one per person at a time), tagged by `status`: `working` (perhaps waiting for an answer to
 * `prompt`), `done` (its credential waits on the server for the make or sign-in again that hands over `attempt`, for a
 * while), or `ended` (failed, expired, interrupted), with its message. `thing` is the thing it signs in for, when its
 * kind started it for one (an MCP server's), else `null`; `chose`, the flow's choice of way as it was answered (`null`:
 * none asked yet).
 */
export const Attempt = union([
	obj({
		status: lit("working"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		chose: union([Chose, nul()]),
		prompt: union([Prompt, nul()]),
		notices: arr(Notice),
	}),
	obj({
		status: lit("done"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		chose: union([Chose, nul()]),
		notices: arr(Notice),
	}),
	obj({
		status: lit("ended"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		chose: union([Chose, nul()]),
		message: MessageSchema,
		notices: arr(Notice),
	}),
]);

/** A person's sign-in (see `Attempt`). */
export type Attempt = Static<typeof Attempt>;

/** A sign-in flow a person may start, and how it signs in (`browser`: by the provider's page first). */
const FlowChoice = obj({
	flow: FlowName,
	methods: arr(obj({ method: str(), label: MessageSchema, browser: opt(lit(true)) })),
});

/**
 * Signing in, on the person's own page, for any person: the flows there are, the caller's current sign-in and its
 * steps. A finished sign-in's attempt id is what a make or a sign-in again hands over (Make is checked there); the
 * credential stays on the server, with the person who signed in, until then.
 */
export const CredentialSignIn = authPlugin.remote("credential-sign-in", {
	// 2: an attempt's `thing` (a sign-in its kind started for it); 3: a choice's `default`, a method's `browser`; 4:
	// `start`'s `way`, an attempt's `chose`. A page from before reloads.
	version: 4,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { flows: arr(FlowChoice), attempt: union([Attempt, nul()]) },
	methods: {
		/**
		 * Starts a sign-in of `flow` by `method`, for no thing (one for a thing starts through the thing), ending the
		 * caller's unfinished one, the flow's choice of way answered by `way` (left out: by its default); answers its id.
		 * The attempt returns the browser to Pi on the origin Chord admitted the caller's link from
		 * (`ctx.admittedOrigin`), where the flow's provider accepts that address.
		 */
		start: method(obj({ flow: FlowName, method: str(), way: opt(SignInWay) }), AttemptId),
		/** Answers the current sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends the caller's sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
	},
});
