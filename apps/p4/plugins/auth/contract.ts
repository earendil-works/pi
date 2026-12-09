// External sign-ins: a person's attempt and the flow's questions and notices. Only the attempt id leaves the server
// for adoption by the consumer; the resulting credential never reaches the page.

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
	union,
} from "@earendil-works/p4/v1";
import { authPlugin } from "./plugin.ts";

/** A sign-in attempt's id: made when the attempt starts (or is held for server code's make). */
export type AttemptId = Brand<string, "pi.auth.attempt">;
export const AttemptId = str<AttemptId>();

/** A sign-in flow's name (a kind's flow may be named as the kind): made where the flow is contributed. */
export type FlowName = Brand<string, "pi.auth.flow">;
export const FlowName = str<FlowName>();

/** A convenience for kind-named sign-in flows: the flow's name is made here. */
export function flowOf(Kind: { readonly name: KindName }): FlowName {
	return Kind.name as string as FlowName;
}

/** A sign-in's question's id: made when the sign-in asks it. */
export type PromptId = Brand<string, "pi.auth.prompt">;
export const PromptId = str<PromptId>();

/** A question a sign-in waits for: text, a secret, one of some options, or a code pasted from the provider's page. */
export const Prompt = union([
	obj({ prompt: PromptId, type: lit("text"), message: str(), placeholder: opt(str()) }),
	obj({ prompt: PromptId, type: lit("secret"), message: str(), placeholder: opt(str()) }),
	obj({
		prompt: PromptId,
		type: lit("select"),
		message: str(),
		// An option's `option` is what an answer to it sends (pi-ai's option id).
		options: arr(obj({ option: str(), label: str(), description: opt(str()) })),
	}),
	obj({ prompt: PromptId, type: lit("manual_code"), message: str(), placeholder: opt(str()) }),
]);

/** A question a sign-in waits for (see `Prompt`). */
export type Prompt = Static<typeof Prompt>;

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
 * while), or `ended` (failed, expired, interrupted), with its message.
 */
export const Attempt = union([
	obj({
		status: lit("working"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		prompt: union([Prompt, nul()]),
		notices: arr(Notice),
	}),
	obj({ status: lit("done"), attempt: AttemptId, flow: FlowName, method: str(), notices: arr(Notice) }),
	obj({
		status: lit("ended"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		message: MessageSchema,
		notices: arr(Notice),
	}),
]);

/** A person's sign-in (see `Attempt`). */
export type Attempt = Static<typeof Attempt>;

/** A sign-in flow a person may start, and how it signs in (a kind's flow may be named as the kind). */
export const FlowChoice = obj({ flow: FlowName, methods: arr(obj({ method: str(), label: MessageSchema })) });

/** A sign-in flow a person may start (see `FlowChoice`). */
export type FlowChoice = Static<typeof FlowChoice>;

/**
 * Signing in, on the person's own page, for any person: the flows there are, the caller's current sign-in and its
 * steps. A finished sign-in's attempt id is what a make or a sign-in again hands over (Make is checked there); the
 * credential stays on the server, with the person who signed in, until then.
 */
export const CredentialSignIn = authPlugin.remote("credential-sign-in", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { flows: arr(FlowChoice), attempt: union([Attempt, nul()]) },
	methods: {
		/** Starts a sign-in of `flow` by `method`, ending the caller's unfinished one; answers its id. */
		start: method(obj({ flow: FlowName, method: str() }), AttemptId),
		/** Answers the current sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends the caller's sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
	},
});
